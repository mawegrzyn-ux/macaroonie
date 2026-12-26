// src/services/cashExpenseSvc.js
//
// Saving petty cash expenses, one or several: the one way an expense is made
// (POST .../cash-recon/expenses and .../expenses/several).
//
//   saveExpenses(tx, tenantId, venueId, list)  -> { expenses, already }
//       list: [{ id?, date, description, category?, category_id, amount,
//       vat_amount, paid_by_card, notes, items }]. All or nothing, in the caller's
//       transaction. An id is the page's own, made once for what it holds:
//       a second go after an answer that got lost finds the expenses there
//       and gives them back (already: true) instead of adding them twice.
//   deleteUnusedReceipts(tenantId, rows)   [{ receipt_url, receipt_small_url }]
//       Deletes receipt photos (and their small pictures) no expense shows any more. Parts split off one
//       receipt share its photo, so one of them letting go of it mustn't take
//       it from the others. Call it once the change is committed.

import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { getStorage } from './storageSvc.js'
import { cleanItems } from '../../../shared/cashExpenses.js'

const pence = n => Math.round((Number(n) || 0) * 100)
const dayWords = d => new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).replace(',', '')
const listWords = a => (a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1])

const same = (row, e) => row.date === e.date && row.description === e.description && (row.category_id ?? null) === (e.category_id ?? null) &&
  pence(row.amount) === pence(e.amount) && pence(row.vat_amount) === pence(e.vat_amount) &&
  row.paid_by_card === !!e.paid_by_card && (row.notes || null) === (e.notes || null) &&
  JSON.stringify(cleanItems(row.items)) === JSON.stringify(cleanItems(e.items))

/** The categories are this venue's own. */
export async function assertExpenseCategories(tx, tenantId, venueId, ids) {
  const want = [...new Set(ids.filter(Boolean))]
  if (!want.length) return
  const own = await tx`
    SELECT id FROM cash_expense_categories WHERE id = ANY(${want}::uuid[]) AND tenant_id = ${tenantId} AND venue_id = ${venueId}
  `
  if (own.length !== want.length) throw httpError(404, 'Expense category not found')
}

export async function saveExpenses(tx, tenantId, venueId, list) {
  await assertExpenseCategories(tx, tenantId, venueId, list.map(e => e.category_id))

  // Each day's report, made when there is none. Taken in date order and held
  // until the commit, so two saves of the same expenses wait for each other.
  const days = {}
  for (const date of [...new Set(list.map(e => e.date))].sort()) {
    const [report] = await tx`
      INSERT INTO cash_daily_reports (tenant_id, venue_id, report_date)
      VALUES (${tenantId}, ${venueId}, ${date}::date)
      ON CONFLICT (tenant_id, venue_id, report_date) DO UPDATE
        SET updated_at = now()
      RETURNING id, status
    `
    days[date] = report
  }

  // Before anything is refused: a first try that got there may have been
  // followed by its day being sent in.
  const ids = list.map(e => e.id).filter(Boolean)
  if (ids.length) {
    const had = await tx`
      SELECT e.*, r.report_date::text AS date
        FROM cash_expenses e
        JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = ${tenantId}
       WHERE e.id = ANY(${ids}::uuid[]) AND e.tenant_id = ${tenantId} AND r.venue_id = ${venueId}
    `
    if (had.length) {
      const byId = Object.fromEntries(had.map(r => [r.id, r]))
      if (list.every(e => byId[e.id] && same(byId[e.id], e))) return { expenses: list.map(e => byId[e.id]), already: true }
      throw httpError(409, 'Your last try did get there, and what it saved isn\'t what is here now. Nothing more was saved: look at the day\'s expenses first.', { code: 'changed_meanwhile' })
    }
  }

  const sentIn = Object.keys(days).filter(d => days[d].status === 'submitted')
  if (sentIn.length) {
    throw httpError(422, Object.keys(days).length === 1
      ? 'This day is sent in, so it takes no more expenses. An owner or admin can open it again.'
      : `${listWords(sentIn.map(dayWords))} ${sentIn.length === 1 ? 'is' : 'are'} sent in and ${sentIn.length === 1 ? 'takes' : 'take'} no more expenses, so nothing was saved. Leave ${sentIn.length === 1 ? 'that day' : 'those days'} out, or ask an owner or admin to open ${sentIn.length === 1 ? 'it' : 'them'} again.`,
    { code: 'day_sent_in' })
  }

  const expenses = []
  for (const e of list) {
    // The clock's own time, not the transaction's: a day lists its expenses by
    // created_at, and parts saved together would tie and swap places.
    const [row] = await tx`
      INSERT INTO cash_expenses
             (id, tenant_id, report_id, description, category, category_id, amount, vat_amount, paid_by_card, notes, items, created_at)
      VALUES (COALESCE(${e.id ?? null}::uuid, gen_random_uuid()), ${tenantId}, ${days[e.date].id}, ${e.description},
              ${e.category ?? null}, ${e.category_id ?? null}, ${e.amount}, ${e.vat_amount ?? 0}, ${!!e.paid_by_card}, ${e.notes ?? null}, ${tx.json(cleanItems(e.items))}, clock_timestamp())
      RETURNING *
    `
    expenses.push({ ...row, date: e.date })
  }
  return { expenses, already: false }
}

export async function deleteUnusedReceipts(tenantId, rows) {
  const small = new Map(rows.filter(r => r?.receipt_url).map(r => [r.receipt_url, r.receipt_small_url]))
  if (!small.size) return
  const kept = await withTenant(tenantId, tx => tx`
    SELECT DISTINCT receipt_url FROM cash_expenses WHERE tenant_id = ${tenantId} AND receipt_url = ANY(${[...small.keys()]}::text[])
  `)
  const used = new Set(kept.map(r => r.receipt_url))
  for (const [url, its] of small) {
    if (used.has(url)) continue
    for (const u of [url, its]) if (u) await getStorage().delete(u).catch(() => null)
  }
}
