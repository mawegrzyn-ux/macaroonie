// shared/cashExpenses.js: petty cash expenses made several at a time: one
// receipt split between categories, and the rows of a card statement. Sums
// are in pence. The reader (api/src/services/receiptReadAi.js,
// statementReadAi.js), the routes and the screens all ask here.
//
//   receiptParts(parts, { total, vat })   what was read as parts, checked: []
//                                         unless they are two or more kinds of
//                                         thing that make up the total
//   splitState({ total, vat, parts })     what is left to share out, and
//                                         whether the split can be saved
//   matchStatement(rows, expenses)        which rows are in the cash-up already

/** The most expenses saved in one go, and the most rows read off one statement. */
export const MAX_AT_ONCE = 100
/** How far, in pence, parts as read may be from the receipt's total. */
export const PARTS_SLACK = 2
/** How many days a statement's date and the expense's may be apart. */
export const STATEMENT_DAYS = 3

const pence = n => Math.round((Number(n) || 0) * 100)
const isMoney = n => typeof n === 'number' && Number.isFinite(n)
const sum = (list, key) => list.reduce((s, x) => s + pence(x[key]), 0)

/**
 * parts: [{ description, amount, vat_amount, category_id }] as read (undefined
 * where a figure couldn't be). Parts of one category become one. A penny or
 * two between them and the total goes on the biggest, so what is handed on
 * adds up exactly. The VAT is kept only when it fits the receipt's too.
 */
export function receiptParts(parts, { total, vat } = {}) {
  if (!isMoney(total) || total <= 0 || !Array.isArray(parts)) return []
  if (parts.some(p => !isMoney(p?.amount) || p.amount < 0)) return []
  const by = new Map()
  for (const p of parts) {
    if (!pence(p.amount)) continue
    const key = p.category_id ?? null
    const had = by.get(key)
    const vatOf = isMoney(p.vat_amount) ? pence(p.vat_amount) : null
    if (!had) { by.set(key, { description: p.description || '', p: pence(p.amount), v: vatOf, category_id: key }); continue }
    had.p += pence(p.amount)
    had.v = had.v === null || vatOf === null ? null : had.v + vatOf
    had.description = [had.description, p.description].filter(Boolean).join(', ')
  }
  const out = [...by.values()]
  const off = pence(total) - out.reduce((s, x) => s + x.p, 0)
  if (out.length < 2 || Math.abs(off) > PARTS_SLACK) return []
  const most = out.reduce((a, b) => (b.p > a.p ? b : a))
  most.p += off
  if (isMoney(vat) && !pence(vat)) for (const x of out) x.v = 0
  const known = out.every(x => x.v !== null && x.v <= x.p)
  const vatOff = isMoney(vat) ? pence(vat) - out.reduce((s, x) => s + (x.v || 0), 0) : 0
  const fits = known && Math.abs(vatOff) <= PARTS_SLACK
  if (fits && vatOff) {
    const top = out.reduce((a, b) => (b.v > a.v ? b : a))
    top.v = Math.min(top.p, Math.max(0, top.v + vatOff))
  }
  return out.map(x => ({
    description: x.description.slice(0, 500), amount: x.p / 100, vat_amount: fits ? x.v / 100 : null, category_id: x.category_id,
  }))
}

/**
 * Where a split stands. parts: [{ description, amount, vat_amount }] (numbers).
 * left and vat_left are pounds, below 0 when too much is given out. why: null
 * when it can be saved, else 'few', 'description', 'amount', 'vat' or 'left'.
 * The VAT is a note on each expense, so VAT left over is said and holds nothing.
 */
export function splitState({ total, vat = 0, parts }) {
  const left = pence(total) - sum(parts, 'amount')
  const vatLeft = pence(vat) - sum(parts, 'vat_amount')
  const why = parts.length < 2 ? 'few'
    : parts.some(p => pence(p.amount) <= 0) ? 'amount'
      : left ? 'left'
        : parts.some(p => pence(p.vat_amount) < 0 || pence(p.vat_amount) > pence(p.amount)) ? 'vat'
          : parts.some(p => !String(p.description ?? '').trim()) ? 'description' : null
  return { left: left / 100, vat_left: vatLeft / 100, ok: !why, why }
}

const dayNo = d => Date.parse(d + 'T00:00:00Z') / 86_400_000

/**
 * rows: [{ date, amount }] off a statement, expenses: [{ date, amount, ... }]
 * of the venue. Gives a list as long as rows: the expense each one is already,
 * or null. Same amount, at most STATEMENT_DAYS apart, the nearest pairs first,
 * and an expense is only ever one row's: two coffees and one expense leave one.
 */
export function matchStatement(rows, expenses, days = STATEMENT_DAYS) {
  const out = rows.map(() => null)
  const pairs = []
  rows.forEach((r, i) => {
    if (!r.date) return
    expenses.forEach((e, j) => {
      if (pence(e.amount) !== pence(r.amount)) return
      const apart = Math.abs(dayNo(r.date) - dayNo(e.date))
      if (apart <= days) pairs.push({ i, j, apart })
    })
  })
  pairs.sort((a, b) => a.apart - b.apart || a.i - b.i || a.j - b.j)
  const used = new Set()
  for (const { i, j } of pairs) {
    if (out[i] || used.has(j)) continue
    out[i] = expenses[j]
    used.add(j)
  }
  return out
}

/** Several expenses split off one receipt are one payment: they share its photo. Gives one line per payment. */
export function payments(expenses) {
  const by = new Map()
  const out = []
  for (const e of expenses) {
    const key = e.receipt_url ? e.date + '|' + e.receipt_url : null
    const had = key && by.get(key)
    if (had) {
      had.amount = (pence(had.amount) + pence(e.amount)) / 100
      had.description += ', ' + e.description
      continue
    }
    const row = { date: e.date, amount: Number(e.amount), description: e.description }
    out.push(row)
    if (key) by.set(key, row)
  }
  return out
}
