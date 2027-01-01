// src/routes/cashRecon.js
//
// Cash Reconciliation module.
//
// Registered at prefix /api/venues so all paths below are relative to
// /:venueId/cash-recon/...
//
// Config (CRUD for lookup tables):
//   GET    /:venueId/cash-recon/config
//   PATCH  /:venueId/cash-recon/settings
//   POST   /:venueId/cash-recon/config/income-sources
//   PUT    /:venueId/cash-recon/config/income-sources/reorder
//   PATCH  /:venueId/cash-recon/config/income-sources/:id
//   PUT    /:venueId/cash-recon/config/income-sources/:id
//   DELETE /:venueId/cash-recon/config/income-sources/:id
//   POST   /:venueId/cash-recon/config/payment-channels
//   PUT    /:venueId/cash-recon/config/payment-channels/reorder
//   PATCH  /:venueId/cash-recon/config/payment-channels/:id
//   PUT    /:venueId/cash-recon/config/payment-channels/:id
//   DELETE /:venueId/cash-recon/config/payment-channels/:id
//   POST   /:venueId/cash-recon/config/sc-sources
//   PUT    /:venueId/cash-recon/config/sc-sources/reorder
//   PATCH  /:venueId/cash-recon/config/sc-sources/:id
//   PUT    /:venueId/cash-recon/config/sc-sources/:id
//   DELETE /:venueId/cash-recon/config/sc-sources/:id
//
// Week summary:
//   GET    /:venueId/cash-recon/week/:week_start
//
// Daily reports:
//   GET    /:venueId/cash-recon/daily/:date
//   PUT    /:venueId/cash-recon/daily/:date
//   POST   /:venueId/cash-recon/daily/:date/submit     (refused when the venue submits weekly)
//   POST   /:venueId/cash-recon/daily/:date/unsubmit
//
// Retrieve from every linked till system (migration 260):
//   GET    /:venueId/cash-recon/retrieve
//   POST   /:venueId/cash-recon/retrieve
//
// Week submission (migration 259):
//   POST   /:venueId/cash-recon/week/:week_start/submit
//   POST   /:venueId/cash-recon/week/:week_start/unsubmit
//
// Individual expenses:
//   POST   /:venueId/cash-recon/expenses
//   POST   /:venueId/cash-recon/expenses/several   (all or nothing: a receipt split, a card statement)
//   PUT    /:venueId/cash-recon/expenses/items     (the lines of a receipt only)
//   PUT    /:venueId/cash-recon/expenses/:expenseId
//   DELETE /:venueId/cash-recon/expenses/:expenseId
//
// Expense receipts:
//   GET    /:venueId/cash-recon/receipts?from=&to=   (a period's expenses, their receipts and totals)
//   POST   /:venueId/cash-recon/expenses/:expenseId/receipt   (?also=id,id: the parts that share it)
//   DELETE /:venueId/cash-recon/expenses/:expenseId/receipt
//
// Weekly wages:
//   GET    /:venueId/cash-recon/wages/:week_start
//   PUT    /:venueId/cash-recon/wages/:week_start
//   POST   /:venueId/cash-recon/wages/:week_start/set-default

import { z }                            from 'zod'
import { withTenant }                   from '../config/db.js'
import { requireAuth, requireRole, requirePermission } from '../middleware/auth.js'
import { httpError }                    from '../middleware/error.js'
import { getStorage }                   from '../services/storageSvc.js'
import path                             from 'node:path'
import { randomUUID }                   from 'node:crypto'
import { openDatesOrNull }              from '../services/openDays.js'
import { reconLinks }                   from '../services/reconLinks.js'
import { linkedSources, retrieveDays, AUTO_FILL_DAYS } from '../services/reconRetrieve.js'
import { loadCashDays }                 from '../services/cashReconSvc.js'
import { saveExpenses, assertExpenseCategories, deleteUnusedReceipts } from '../services/cashExpenseSvc.js'
import { receiptPicture }               from '../services/receiptPictures.js'
import { MAX_AT_ONCE, MAX_ITEMS, cleanItems, expenseTotals } from '../../../shared/cashExpenses.js'
import { cashWeek, dayHasFigures, weekSubmitPlan, DAY_SUBMITTED } from '../../../shared/cashRecon.js'

// Cash reconciliation permission: view reads, manage changes. Settings and
// unsubmitting a day also stay owner / admin (operators have manage by default).
const PERM = {
  view:        requirePermission('cash_recon', 'view'),
  // Use: the everyday work (a day's figures, submitting it, expenses and
  // receipts, the week's wage list and what was paid). Setup needs Manage.
  use:         requirePermission('cash_recon', 'use'),
  manage:      requirePermission('cash_recon', 'manage'),
  adminManage: [requireRole('admin', 'owner'), requirePermission('cash_recon', 'manage')],
}

// ── Schemas ───────────────────────────────────────────────────

const UUID = z.string().uuid()
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

// Config schemas
const IncomeSourceBody = z.object({
  name:                z.string().min(1).max(200),
  type:                z.enum(['pos', 'delivery', 'other']).default('other'),
  vat_rate:            z.coerce.number().min(0).max(100).default(0),
  vat_inclusive:       z.coerce.boolean().default(true),
  exclude_from_recon:  z.coerce.boolean().default(false),
  // False: counts in the cash-up but isn't sales (gift vouchers sold,
  // migration 326): other money in, never income (shared/cashRecon.js).
  counts_as_sales:     z.coerce.boolean().default(true),
  tooltip:             z.string().max(500).nullable().optional(),
})

const IncomeSourcePatch = z.object({
  name:                z.string().min(1).max(200).optional(),
  type:                z.enum(['pos', 'delivery', 'other']).optional(),
  vat_rate:            z.coerce.number().min(0).max(100).optional(),
  vat_inclusive:       z.coerce.boolean().optional(),
  exclude_from_recon:  z.coerce.boolean().optional(),
  counts_as_sales:     z.coerce.boolean().optional(),
  tooltip:             z.string().max(500).nullable().optional(),
  is_active:           z.coerce.boolean().optional(),
  sort_order:          z.coerce.number().int().optional(),
})

const ChannelBody = z.object({
  name:           z.string().min(1).max(200),
  type:           z.enum(['cash', 'card', 'voucher', 'online', 'other']).default('cash'),
  counts_as_cash: z.coerce.boolean().optional(),
  tooltip:        z.string().max(500).nullable().optional(),
})

const ChannelPatch = z.object({
  name:           z.string().min(1).max(200).optional(),
  type:           z.enum(['cash', 'card', 'voucher', 'online', 'other']).optional(),
  counts_as_cash: z.coerce.boolean().optional(),
  tooltip:        z.string().max(500).nullable().optional(),
  is_active:      z.coerce.boolean().optional(),
  sort_order:     z.coerce.number().int().optional(),
})

const ScEffect = z.enum(['none', 'add', 'subtract'])

const ScSourceBody = z.object({
  name:            z.string().min(1).max(200),
  type:            z.enum(['tips', 'service_charge']).default('tips'),
  takings_effect:  ScEffect.default('none'),
  income_effect:   ScEffect.default('none'),
  tooltip:         z.string().max(500).nullable().optional(),
})

const ScSourcePatch = z.object({
  name:            z.string().min(1).max(200).optional(),
  type:            z.enum(['tips', 'service_charge']).optional(),
  takings_effect:  ScEffect.optional(),
  income_effect:   ScEffect.optional(),
  tooltip:         z.string().max(500).nullable().optional(),
  is_active:       z.coerce.boolean().optional(),
  sort_order:      z.coerce.number().int().optional(),
})

const CategoryBody = z.object({
  name:       z.string().min(1).max(100),
  colour:     z.string().max(20).nullable().optional(),
  sort_order: z.coerce.number().int().optional(),
})

const CategoryPatch = z.object({
  name:       z.string().min(1).max(100).optional(),
  colour:     z.string().max(20).nullable().optional(),
  is_active:  z.coerce.boolean().optional(),
  sort_order: z.coerce.number().int().optional(),
})

// Daily report schemas
// Income, takings and SC amounts may be negative: a day where refunds are
// bigger than sales (e.g. filled from Loyverse) is a real figure.
const IncomeEntrySchema = z.object({
  source_id:    UUID,
  gross_amount: z.coerce.number().default(0),
  vat_amount:   z.coerce.number().default(0),
  net_amount:   z.coerce.number().default(0),
  notes:        z.string().max(500).nullable().optional(),
})

const TakingsEntrySchema = z.object({
  channel_id: UUID,
  amount:     z.coerce.number().default(0),
  notes:      z.string().max(500).nullable().optional(),
})

const ScEntrySchema = z.object({
  source_id: UUID,
  amount:    z.coerce.number().default(0),
  notes:     z.string().max(500).nullable().optional(),
})

// The lines of a receipt under an expense's one-line description. Left out of
// a save, an expense keeps the lines it has; [] takes them off.
const ExpenseItems = z.array(z.object({
  what:   z.string().max(500).default(''),
  qty:    z.number().nullable().optional(),
  amount: z.number().nullable().optional(),
})).max(MAX_ITEMS, 'Up to ' + MAX_ITEMS + ' lines on one expense').transform(cleanItems)

// One expense (POST and PUT .../cash-recon/expenses): the form that adds one
// is drawn from this schema too (api/src/forms/cash.js, Pepper-first 8A3).
export const ExpenseBody = z.object({
  date:        z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().min(1).max(500),
  category:    z.string().max(100).nullable().optional(),
  category_id: UUID.nullable().optional(),
  amount:      z.coerce.number().min(0).default(0),
  vat_amount:  z.coerce.number().min(0).default(0),
  paid_by_card: z.boolean().default(false),
  notes:       z.string().max(1000).nullable().optional(),
  items:       ExpenseItems.optional(),
})

// Several in one go. Each brings its own id, made once by the page: a second
// go after a lost answer finds them there (services/cashExpenseSvc.js).
const SeveralExpensesBody = z.object({
  expenses: z.array(ExpenseBody.extend({ id: UUID, amount: z.coerce.number().min(0.01, 'Every expense needs an amount') }))
    .min(1).max(MAX_AT_ONCE, 'Up to ' + MAX_AT_ONCE + ' expenses at a time')
    .refine(list => new Set(list.map(e => e.id)).size === list.length, 'The same expense is there twice'),
})
const ItemsBody = z.object({
  expenses: z.array(z.object({ id: UUID, items: ExpenseItems })).min(1).max(MAX_AT_ONCE)
    .refine(list => new Set(list.map(e => e.id)).size === list.length, 'The same expense is there twice'),
})
const AlsoIds = z.string().max(4000).optional().transform(s => (s ? s.split(',') : [])).pipe(z.array(UUID).max(MAX_AT_ONCE))

const ExpenseEntrySchema = z.object({
  id:          UUID.optional(),
  description: z.string().min(1).max(500),
  category:    z.string().max(100).nullable().optional(),
  category_id: UUID.nullable().optional(),
  amount:      z.coerce.number().min(0).default(0),
  vat_amount:  z.coerce.number().min(0).default(0),
  paid_by_card: z.boolean().default(false),
  notes:       z.string().max(1000).nullable().optional(),
  items:       ExpenseItems.optional(),
})

const DailyReportBody = z.object({
  notes:    z.string().max(2000).nullable().optional(),
  income:   z.array(IncomeEntrySchema).default([]),
  takings:  z.array(TakingsEntrySchema).default([]),
  sc:       z.array(ScEntrySchema).default([]),
  expenses: z.array(ExpenseEntrySchema).default([]),
})

// Wages schemas
const WageEntrySchema = z.object({
  id:          UUID.optional(),
  staff_id:    UUID.nullable().optional(),
  name:        z.string().min(1).max(200),
  entry_type:  z.enum(['hourly', 'fixed']).default('fixed'),
  hours:       z.coerce.number().min(0).nullable().optional(),
  rate:        z.coerce.number().min(0).nullable().optional(),
  total:       z.coerce.number().min(0).default(0),
  bank_amount: z.coerce.number().min(0).default(0),
  cash_amount: z.coerce.number().min(0).default(0),
  paid_date:   z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  notes:       z.string().max(1000).nullable().optional(),
})

const WageReportBody = z.object({
  notes:   z.string().max(2000).nullable().optional(),
  entries: z.array(WageEntrySchema).default([]),
})

// ── Helpers ───────────────────────────────────────────────────

/**
 * Parse a YYYY-MM-DD string and return a JS Date at midnight UTC.
 * Throws httpError(400) if invalid.
 */
function parseDate(str) {
  if (!DATE_RE.test(str)) throw httpError(400, `Invalid date format: ${str} — expected YYYY-MM-DD`)
  const d = new Date(`${str}T00:00:00Z`)
  if (isNaN(d.getTime())) throw httpError(400, `Invalid date: ${str}`)
  return d
}

/**
 * Given any date string, return the ISO date string (YYYY-MM-DD) of the
 * Monday of the same ISO week.
 */
function toMondayStr(dateStr) {
  const d = parseDate(dateStr)
  // JS getDay(): 0=Sun, 1=Mon … 6=Sat
  const day = d.getUTCDay()
  const diff = day === 0 ? -6 : 1 - day   // shift to Monday
  const monday = new Date(d)
  monday.setUTCDate(d.getUTCDate() + diff)
  return monday.toISOString().slice(0, 10)
}

/**
 * Verify that a venue belongs to the current tenant.
 * Must be called from OUTSIDE withTenant (uses the global sql).
 * Returns the venue row or throws 404.
 */
async function assertVenueOwnership(tx, tenantId, venueId) {
  const [venue] = await tx`
    SELECT id, timezone FROM venues
     WHERE id        = ${venueId}
       AND tenant_id = ${tenantId}
  `
  if (!venue) throw httpError(404, 'Venue not found')
  return venue
}

/** The venue's calendar day now, 'YYYY-MM-DD': the last day Submit week sends. */
const venueDay = venue => new Intl.DateTimeFormat('en-CA', { timeZone: venue?.timezone || 'Europe/London' }).format(new Date())

// Per-venue Cash Recon settings (cash_venue_settings), with the defaults for
// a venue that has no row yet.
export const SUBMIT_MODES = ['daily', 'weekly']
const DEFAULT_VENUE_SETTINGS = {
  allow_bulk_submit: false, submit_mode: 'daily',
  retrieve_skip_preview: false, auto_fill: false, auto_fill_at: '06:00',
}
export async function venueSettings(tx, tenantId, venueId) {
  const [row] = await tx`
    SELECT allow_bulk_submit, submit_mode, retrieve_skip_preview, auto_fill,
           to_char(auto_fill_at, 'HH24:MI') AS auto_fill_at
      FROM cash_venue_settings
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  return row ?? { ...DEFAULT_VENUE_SETTINGS }
}

/**
 * Submits a week (Mon-Sun) in one go: every day with a report that isn't
 * submitted, and with allow_bulk_submit also the days with none (an empty
 * day is made and submitted), up to `lastDay` (the venue's today: a day
 * that hasn't happened isn't submitted). Days the venue is closed with no
 * report are left alone. Which days is weekSubmitPlan()'s to say
 * (shared/cashRecon.js): the page asks from the same rule before it calls
 * this. One transaction: all or nothing.
 */
export async function submitWeek(tx, tenantId, venueId, monday, { by, lastDay }) {
  const settings = await venueSettings(tx, tenantId, venueId)
  const dates = weekDatesOf(monday).filter(d => d <= lastDay)
  if (!dates.length) throw httpError(422, 'This week hasn\'t started yet.')
  const rows = await tx`
    SELECT id, report_date::text AS date, status FROM cash_daily_reports
     WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}
       AND report_date BETWEEN ${dates[0]}::date AND ${dates[dates.length - 1]}::date
     FOR UPDATE`
  const byDate = Object.fromEntries(rows.map(r => [r.date, r]))
  const open = settings.allow_bulk_submit ? await openDatesOrNull(tx, tenantId, venueId, dates) : null
  const plan = weekSubmitPlan({
    days: dates.map(date => ({ date, status: byDate[date]?.status ?? null })),
    today: lastDay, bulk: settings.allow_bulk_submit, openDates: open,
  })
  if (!plan.submit.length) {
    throw httpError(422, plan.already.length ? 'Every day of this week with figures is already sent in.' : 'No day of this week has figures to send in yet.')
  }
  for (const date of plan.submit) {
    let id = byDate[date]?.id
    if (!id) {
      ;[{ id }] = await tx`
        INSERT INTO cash_daily_reports (tenant_id, venue_id, report_date)
        VALUES (${tenantId}, ${venueId}, ${date}::date)
        ON CONFLICT (tenant_id, venue_id, report_date) DO UPDATE SET updated_at = now()
        RETURNING id`
    }
    await tx`
      UPDATE cash_daily_reports
         SET status = 'submitted', submitted_at = now(), submitted_by = ${by}, updated_at = now()
       WHERE id = ${id} AND tenant_id = ${tenantId}`
  }
  return { week_start: monday, submitted: plan.submit, already_submitted: plan.already, skipped: plan.skipped }
}

// Ids a day or a wage week points at must be this venue's own: income
// sources, payment channels, SC sources, staff.
async function assertVenueRows(tx, tenantId, venueId, table, ids, what) {
  const want = [...new Set(ids.filter(Boolean))]
  if (!want.length) return
  const own = await tx`
    SELECT id FROM ${tx(table)} WHERE id = ANY(${want}::uuid[]) AND tenant_id = ${tenantId} AND venue_id = ${venueId}
  `
  if (own.length !== want.length) throw httpError(404, what + ' not found')
}

/** The expense, if it is this venue's and its day isn't submitted (a
 *  submitted day's figures only change after an unsubmit). */
async function assertExpenseOpen(tx, tenantId, venueId, expenseId, verb) {
  const [expense] = await tx`
    SELECT e.id, e.receipt_url, r.status
      FROM cash_expenses e
      JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = e.tenant_id
     WHERE e.id        = ${expenseId}
       AND e.tenant_id = ${tenantId}
       AND r.venue_id  = ${venueId}
  `
  if (!expense) throw httpError(404, 'Expense not found')
  if (expense.status === 'submitted') throw httpError(422, 'Cannot ' + verb + ' an expense on a day that is sent in. An owner or admin can open the day again.')
  return expense
}

/** The venue's expenses a receipt goes on or comes off; every id must be one of them. */
async function receiptRows(tx, tenantId, venueId, ids, lock = false) {
  const rows = await tx`
    SELECT e.id, e.receipt_url, e.receipt_small_url
      FROM cash_expenses e
      JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = ${tenantId}
     WHERE e.id        = ANY(${ids}::uuid[])
       AND e.tenant_id = ${tenantId}
       AND r.venue_id  = ${venueId}
     ORDER BY e.id
     ${lock ? tx`FOR UPDATE OF e` : tx``}
  `
  if (rows.length !== ids.length) throw httpError(404, 'Expense not found')
  return rows
}

/**
 * Load a daily report header plus all its child entries.
 * Must be called from inside a withTenant callback.
 */
async function loadDailyReport(tx, tenantId, reportId) {
  const [report] = await tx`
    SELECT * FROM cash_daily_reports
     WHERE id        = ${reportId}
       AND tenant_id = ${tenantId}
  `
  if (!report) return null

  const [income, takings, sc, expenses] = await Promise.all([
    tx`
      SELECT e.*, s.name AS source_name, s.type AS source_type,
             s.vat_rate, s.vat_inclusive
        FROM cash_income_entries e
        JOIN cash_income_sources s ON s.id = e.source_id
       WHERE e.report_id  = ${reportId}
         AND e.tenant_id  = ${tenantId}
       ORDER BY s.sort_order, s.name
    `,
    tx`
      SELECT e.*, c.name AS channel_name, c.type AS channel_type
        FROM cash_takings_entries e
        JOIN cash_payment_channels c ON c.id = e.channel_id
       WHERE e.report_id  = ${reportId}
         AND e.tenant_id  = ${tenantId}
       ORDER BY c.sort_order, c.name
    `,
    tx`
      SELECT e.*, s.name AS source_name, s.type AS source_type,
             s.takings_effect, s.income_effect, s.tip_pot_id
        FROM cash_sc_entries e
        JOIN cash_sc_sources s ON s.id = e.source_id
       WHERE e.report_id  = ${reportId}
         AND e.tenant_id  = ${tenantId}
       ORDER BY s.sort_order, s.name
    `,
    tx`
      SELECT * FROM cash_expenses
       WHERE report_id = ${reportId}
         AND tenant_id = ${tenantId}
       ORDER BY created_at
    `,
  ])

  return { ...report, income_entries: income, takings_entries: takings, sc_entries: sc, expenses }
}

/** A `date` column value (postgres.js gives a Date) as 'YYYY-MM-DD', or null. */
function isoDate(v) {
  if (v == null) return null
  return v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10)
}

/** The seven 'YYYY-MM-DD' dates of the week starting on Monday `mondayStr`. */
function weekDatesOf(mondayStr) {
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(`${mondayStr}T00:00:00Z`)
    d.setUTCDate(d.getUTCDate() + i)
    return d.toISOString().slice(0, 10)
  })
}

/** Cash wages paid out of the till per day for a venue week: { date: amount }. */
async function wagesCashByDate(tx, tenantId, venueId, mondayStr) {
  const rows = await tx`
    SELECT we.paid_date::text AS paid_date, COALESCE(SUM(we.cash_amount), 0)::float8 AS cash
      FROM cash_wage_entries we
      JOIN cash_wage_reports wr ON wr.id = we.wage_report_id
     WHERE wr.tenant_id  = ${tenantId}
       AND wr.venue_id   = ${venueId}
       AND wr.week_start = ${mondayStr}::date
       AND we.paid_date IS NOT NULL
     GROUP BY we.paid_date
  `
  return Object.fromEntries(rows.map(r => [r.paid_date, r.cash]))
}

/**
 * Load a wage report header plus all its entries.
 * Must be called from inside a withTenant callback.
 */
async function loadWageReport(tx, tenantId, wageReportId) {
  const [report] = await tx`
    SELECT * FROM cash_wage_reports
     WHERE id        = ${wageReportId}
       AND tenant_id = ${tenantId}
  `
  if (!report) return null

  const entries = await tx`
    SELECT e.*,
           s.name         AS staff_name,
           s.default_rate AS staff_default_rate
      FROM cash_wage_entries e
      LEFT JOIN cash_staff s ON s.id = e.staff_id
     WHERE e.wage_report_id = ${wageReportId}
       AND e.tenant_id      = ${tenantId}
     ORDER BY e.name
  `
  // paid_date is a plain date: send it as 'YYYY-MM-DD', not a Date object.
  for (const e of entries) e.paid_date = isoDate(e.paid_date)
  return { ...report, entries }
}

// The longest period the receipts page shows: a leap year.
const MAX_RECEIPT_DAYS = 366

// Allowed MIME types for receipt uploads
const ALLOWED_RECEIPT_MIME = new Set([
  'image/jpeg', 'image/png', 'image/webp',
  'application/pdf',
])

// ── Plugin ────────────────────────────────────────────────────

export default async function cashReconRoutes(app) {

  app.addHook('preHandler', requireAuth)

  // ── GET /:venueId/cash-recon/config ────────────────────────
  // Returns all config arrays for the venue in a single call.
  // Which fields other systems fill (tills and kiosks, Loyverse,
  // GloriaFood): services/reconLinks.js. Shown on the settings tabs.
  app.get('/:venueId/cash-recon/links', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId } = req.params
    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return reconLinks(tx, req.tenantId, venueId)
    })
  })

  app.get('/:venueId/cash-recon/config', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId } = req.params

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [income_sources, payment_channels, sc_sources, staff, expense_categories, venueSettingsRows, wage_defaults] = await Promise.all([
        tx`
          SELECT * FROM cash_income_sources
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
           ORDER BY sort_order, name
        `,
        tx`
          SELECT * FROM cash_payment_channels
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
           ORDER BY sort_order, name
        `,
        tx`
          SELECT * FROM cash_sc_sources
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
           ORDER BY sort_order, name
        `,
        tx`
          SELECT * FROM cash_staff
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
           ORDER BY sort_order, name
        `,
        tx`
          SELECT * FROM cash_expense_categories
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
           ORDER BY sort_order, created_at
        `,
        tx`
          SELECT allow_bulk_submit, submit_mode, retrieve_skip_preview, auto_fill,
                 to_char(auto_fill_at, 'HH24:MI') AS auto_fill_at
            FROM cash_venue_settings
           WHERE venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
        `,
        tx`
          SELECT d.staff_id, d.entry_type, d.sort_order,
                 s.name AS staff_name, s.default_rate AS staff_default_rate
            FROM cash_wage_defaults d
            JOIN cash_staff s ON s.id = d.staff_id
           WHERE d.venue_id  = ${venueId}
             AND d.tenant_id = ${req.tenantId}
           ORDER BY d.sort_order
        `,
      ])

      const venue_settings = venueSettingsRows[0] ?? { ...DEFAULT_VENUE_SETTINGS }
      return { income_sources, payment_channels, sc_sources, staff, expense_categories, venue_settings, wage_defaults }
    })
  })

  // ── PATCH /:venueId/cash-recon/settings ───────────────────────────────────
  // Per-venue cash recon settings (allow_bulk_submit, submit_mode): a field
  // left out keeps what the venue has.
  app.patch('/:venueId/cash-recon/settings', {
    preHandler: PERM.adminManage,
  }, async (req) => {
    const { venueId } = req.params
    const body = z.object({
      allow_bulk_submit:     z.boolean().optional(),
      submit_mode:           z.enum(SUBMIT_MODES).optional(),
      retrieve_skip_preview: z.boolean().optional(),
      auto_fill:             z.boolean().optional(),
      auto_fill_at:          z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'A time like 06:00').optional(),
    }).parse(req.body)

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await tx`
        INSERT INTO cash_venue_settings (venue_id, tenant_id)
        VALUES (${venueId}, ${req.tenantId})
        ON CONFLICT (venue_id) DO NOTHING
      `
      return tx`
        UPDATE cash_venue_settings
           SET allow_bulk_submit     = COALESCE(${body.allow_bulk_submit ?? null}::boolean, allow_bulk_submit),
               submit_mode           = COALESCE(${body.submit_mode ?? null}::text, submit_mode),
               retrieve_skip_preview = COALESCE(${body.retrieve_skip_preview ?? null}::boolean, retrieve_skip_preview),
               auto_fill             = COALESCE(${body.auto_fill ?? null}::boolean, auto_fill),
               auto_fill_at          = COALESCE(${body.auto_fill_at ?? null}::time, auto_fill_at),
               -- A new time or switching it on runs again today if the time has come.
               auto_fill_last_on     = CASE WHEN ${body.auto_fill_at ?? null}::time IS NOT NULL OR ${body.auto_fill ?? null}::boolean
                                            THEN NULL ELSE auto_fill_last_on END,
               updated_at            = now()
         WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}
        RETURNING *
      `
    })
    return row
  })

  // ────────────────────────────────────────────────────────────
  // INCOME SOURCES CRUD
  // ────────────────────────────────────────────────────────────

  // POST /:venueId/cash-recon/config/income-sources
  app.post('/:venueId/cash-recon/config/income-sources', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = IncomeSourceBody.parse(req.body)

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return tx`
        INSERT INTO cash_income_sources
               (tenant_id, venue_id, name, type, vat_rate, vat_inclusive, exclude_from_recon, counts_as_sales, tooltip)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.type},
                ${body.vat_rate}, ${body.vat_inclusive}, ${body.exclude_from_recon}, ${body.counts_as_sales}, ${body.tooltip ?? null})
        RETURNING *
      `
    })

    return reply.code(201).send(row)
  })

  // PUT /:venueId/cash-recon/config/income-sources/reorder
  // MUST be registered before /:id to prevent Fastify treating 'reorder' as an id param
  app.put('/:venueId/cash-recon/config/income-sources/reorder', {
    preHandler: PERM.manage,
  }, async (req) => {
    const { venueId } = req.params
    const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body)

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      for (let i = 0; i < ids.length; i++) {
        await tx`
          UPDATE cash_income_sources
             SET sort_order = ${i}
           WHERE id        = ${ids[i]}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
        `
      }
    })

    return { ok: true }
  })

  // PATCH /:venueId/cash-recon/config/income-sources/:id
  // PUT   /:venueId/cash-recon/config/income-sources/:id  (alias)
  const incomeSourceUpdateHandler = async (req) => {
    const { venueId, id } = req.params
    const body = IncomeSourcePatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const result = await tx`
        UPDATE cash_income_sources
           SET ${tx(body, ...fields)}
         WHERE id        = ${id}
           AND venue_id  = ${venueId}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!result.length) throw httpError(404, 'Income source not found')
      return result
    })

    return row
  }
  app.patch('/:venueId/cash-recon/config/income-sources/:id', { preHandler: PERM.manage}, incomeSourceUpdateHandler)
  app.put('/:venueId/cash-recon/config/income-sources/:id',   { preHandler: PERM.manage}, incomeSourceUpdateHandler)

  // DELETE /:venueId/cash-recon/config/income-sources/:id
  app.delete('/:venueId/cash-recon/config/income-sources/:id', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId, id } = req.params

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      // Check whether any entries reference this source
      const [usage] = await tx`
        SELECT 1 FROM cash_income_entries
         WHERE source_id = ${id}
           AND tenant_id = ${req.tenantId}
         LIMIT 1
      `

      if (usage) {
        // Has history — soft-delete instead
        const [updated] = await tx`
          UPDATE cash_income_sources
             SET is_active = false
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!updated) throw httpError(404, 'Income source not found')
      } else {
        const [deleted] = await tx`
          DELETE FROM cash_income_sources
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!deleted) throw httpError(404, 'Income source not found')
      }
    })

    return reply.code(204).send()
  })

  // ────────────────────────────────────────────────────────────
  // PAYMENT CHANNELS CRUD
  // ────────────────────────────────────────────────────────────

  // POST /:venueId/cash-recon/config/payment-channels
  app.post('/:venueId/cash-recon/config/payment-channels', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = ChannelBody.parse(req.body)
    const countsAsCash = body.counts_as_cash ?? (body.type === 'cash')

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return tx`
        INSERT INTO cash_payment_channels (tenant_id, venue_id, name, type, counts_as_cash, tooltip)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.type}, ${countsAsCash}, ${body.tooltip ?? null})
        RETURNING *
      `
    })

    return reply.code(201).send(row)
  })

  // PUT /:venueId/cash-recon/config/payment-channels/reorder
  app.put('/:venueId/cash-recon/config/payment-channels/reorder', {
    preHandler: PERM.manage,
  }, async (req) => {
    const { venueId } = req.params
    const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body)

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      for (let i = 0; i < ids.length; i++) {
        await tx`
          UPDATE cash_payment_channels
             SET sort_order = ${i}
           WHERE id        = ${ids[i]}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
        `
      }
    })

    return { ok: true }
  })

  // PATCH /:venueId/cash-recon/config/payment-channels/:id
  // PUT   /:venueId/cash-recon/config/payment-channels/:id  (alias)
  const channelUpdateHandler = async (req) => {
    const { venueId, id } = req.params
    const body = ChannelPatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const result = await tx`
        UPDATE cash_payment_channels
           SET ${tx(body, ...fields)}
         WHERE id        = ${id}
           AND venue_id  = ${venueId}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!result.length) throw httpError(404, 'Payment channel not found')
      return result
    })

    return row
  }
  app.patch('/:venueId/cash-recon/config/payment-channels/:id', { preHandler: PERM.manage}, channelUpdateHandler)
  app.put('/:venueId/cash-recon/config/payment-channels/:id',   { preHandler: PERM.manage}, channelUpdateHandler)

  // DELETE /:venueId/cash-recon/config/payment-channels/:id
  app.delete('/:venueId/cash-recon/config/payment-channels/:id', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId, id } = req.params

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [usage] = await tx`
        SELECT 1 FROM cash_takings_entries
         WHERE channel_id = ${id}
           AND tenant_id  = ${req.tenantId}
         LIMIT 1
      `

      if (usage) {
        const [updated] = await tx`
          UPDATE cash_payment_channels
             SET is_active = false
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!updated) throw httpError(404, 'Payment channel not found')
      } else {
        const [deleted] = await tx`
          DELETE FROM cash_payment_channels
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!deleted) throw httpError(404, 'Payment channel not found')
      }
    })

    return reply.code(204).send()
  })

  // ────────────────────────────────────────────────────────────
  // SC SOURCES CRUD
  // ────────────────────────────────────────────────────────────

  // POST /:venueId/cash-recon/config/sc-sources
  app.post('/:venueId/cash-recon/config/sc-sources', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = ScSourceBody.parse(req.body)

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return tx`
        INSERT INTO cash_sc_sources
               (tenant_id, venue_id, name, type,
                takings_effect, income_effect, tooltip)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.type},
                ${body.takings_effect}, ${body.income_effect},
                ${body.tooltip ?? null})
        RETURNING *
      `
    })

    return reply.code(201).send(row)
  })

  // PUT /:venueId/cash-recon/config/sc-sources/reorder
  app.put('/:venueId/cash-recon/config/sc-sources/reorder', {
    preHandler: PERM.manage,
  }, async (req) => {
    const { venueId } = req.params
    const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body)

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      for (let i = 0; i < ids.length; i++) {
        await tx`
          UPDATE cash_sc_sources
             SET sort_order = ${i}
           WHERE id        = ${ids[i]}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
        `
      }
    })

    return { ok: true }
  })

  // PATCH /:venueId/cash-recon/config/sc-sources/:id
  // PUT   /:venueId/cash-recon/config/sc-sources/:id  (alias)
  const scSourceUpdateHandler = async (req) => {
    const { venueId, id } = req.params
    const body = ScSourcePatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const result = await tx`
        UPDATE cash_sc_sources
           SET ${tx(body, ...fields)}
         WHERE id        = ${id}
           AND venue_id  = ${venueId}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!result.length) throw httpError(404, 'SC source not found')
      return result
    })

    return row
  }
  app.patch('/:venueId/cash-recon/config/sc-sources/:id', { preHandler: PERM.manage}, scSourceUpdateHandler)
  app.put('/:venueId/cash-recon/config/sc-sources/:id',   { preHandler: PERM.manage}, scSourceUpdateHandler)

  // DELETE /:venueId/cash-recon/config/sc-sources/:id
  app.delete('/:venueId/cash-recon/config/sc-sources/:id', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId, id } = req.params

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [usage] = await tx`
        SELECT 1 FROM cash_sc_entries
         WHERE source_id = ${id}
           AND tenant_id = ${req.tenantId}
         LIMIT 1
      `

      if (usage) {
        const [updated] = await tx`
          UPDATE cash_sc_sources
             SET is_active = false
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!updated) throw httpError(404, 'SC source not found')
      } else {
        const [deleted] = await tx`
          DELETE FROM cash_sc_sources
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!deleted) throw httpError(404, 'SC source not found')
      }
    })

    return reply.code(204).send()
  })

  // Staff CRUD moved to routes/rota.js (/api/rota/venues/:venueId/staff).

  // ────────────────────────────────────────────────────────────
  // EXPENSE CATEGORIES CRUD
  // ────────────────────────────────────────────────────────────

  // ── Expense Categories config ─────────────────────────────────────────────────

  // POST /:venueId/cash-recon/config/expense-categories
  app.post('/:venueId/cash-recon/config/expense-categories', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = CategoryBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return tx`
        INSERT INTO cash_expense_categories (tenant_id, venue_id, name, colour)
        VALUES (${req.tenantId}, ${venueId}, ${body.name}, ${body.colour ?? null})
        RETURNING *
      `
    })
    return reply.code(201).send(row)
  })

  // PUT /:venueId/cash-recon/config/expense-categories/reorder — BEFORE /:id
  app.put('/:venueId/cash-recon/config/expense-categories/reorder', {
    preHandler: PERM.manage,
  }, async (req) => {
    const { venueId } = req.params
    const { ids } = z.object({ ids: z.array(z.string().uuid()) }).parse(req.body)
    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      for (let i = 0; i < ids.length; i++) {
        await tx`
          UPDATE cash_expense_categories
             SET sort_order = ${i}
           WHERE id        = ${ids[i]}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
        `
      }
    })
    return { ok: true }
  })

  // PATCH/PUT /:venueId/cash-recon/config/expense-categories/:id
  const catUpdateHandler = async (req) => {
    const { venueId, id } = req.params
    const body = CategoryPatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')
    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const result = await tx`
        UPDATE cash_expense_categories
           SET ${tx(body, ...fields)}
         WHERE id        = ${id}
           AND venue_id  = ${venueId}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      if (!result.length) throw httpError(404, 'Category not found')
      return result
    })
    return row
  }
  app.patch('/:venueId/cash-recon/config/expense-categories/:id', { preHandler: PERM.manage}, catUpdateHandler)
  app.put('/:venueId/cash-recon/config/expense-categories/:id',   { preHandler: PERM.manage}, catUpdateHandler)

  // DELETE /:venueId/cash-recon/config/expense-categories/:id
  app.delete('/:venueId/cash-recon/config/expense-categories/:id', {
    preHandler: PERM.manage,
  }, async (req, reply) => {
    const { venueId, id } = req.params
    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const [usage] = await tx`
        SELECT 1 FROM cash_expenses WHERE category_id = ${id} AND tenant_id = ${req.tenantId} LIMIT 1
      `
      if (usage) {
        const [upd] = await tx`
          UPDATE cash_expense_categories
             SET is_active = false
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!upd) throw httpError(404, 'Category not found')
      } else {
        const [del] = await tx`
          DELETE FROM cash_expense_categories
           WHERE id        = ${id}
             AND venue_id  = ${venueId}
             AND tenant_id = ${req.tenantId}
          RETURNING id
        `
        if (!del) throw httpError(404, 'Category not found')
      }
    })
    return reply.code(204).send()
  })

  // ────────────────────────────────────────────────────────────
  // WEEK SUMMARY
  // ────────────────────────────────────────────────────────────

  // GET /:venueId/cash-recon/week/:week_start
  app.get('/:venueId/cash-recon/week/:week_start', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId, week_start: rawWeekStart } = req.params

    const mondayStr = toMondayStr(rawWeekStart)

    // Build the 7 dates of the week (Mon–Sun)
    const weekDates = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(`${mondayStr}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() + i)
      weekDates.push(d.toISOString().slice(0, 10))
    }

    return withTenant(req.tenantId, async tx => {
      const venue = await assertVenueOwnership(tx, req.tenantId, venueId)

      // The week's reported days, worked out by the one rule in
      // shared/cashRecon.js (services/cashReconSvc.js): day variance =
      // takings + cash paid out of the till that day (expenses and wages
      // with that paid_date) − (income + other money in + SC adjustment).
      // total_income is sales only; total_other_in is the counted sources
      // that aren't sales (vouchers sold, migration 326). Staff pay these
      // before counting, so the counted takings are already short by them.
      const reported = await loadCashDays(tx, req.tenantId, {
        venueIds: [venueId], ranges: [{ from: weekDates[0], to: weekDates[6] }],
      })
      const reportByDate = Object.fromEntries(reported.map(r => [r.date, r]))
      const days = weekDates.map(date => {
        const r = reportByDate[date]
        if (!r) return { date, status: null }
        return {
          date,
          status:         r.status,
          has_figures:    dayHasFigures(r),
          total_income:   r.income,
          total_other_in: r.other_in,
          total_takings:  r.takings,
          total_expenses: r.expenses,
          wages_cash:     r.wages_paid,
          variance:       r.variance,
        }
      })

      // Fetch wage report for this week
      const [wageReport] = await tx`
        SELECT wr.id,
               COALESCE(SUM(we.total), 0) AS total_wages,
               COALESCE(SUM(we.cash_amount), 0) AS total_cash_wages
          FROM cash_wage_reports wr
          LEFT JOIN cash_wage_entries we ON we.wage_report_id = wr.id AND we.tenant_id = wr.tenant_id
         WHERE wr.venue_id   = ${venueId}
           AND wr.tenant_id  = ${req.tenantId}
           AND wr.week_start = ${mondayStr}::date
         GROUP BY wr.id
      `

      // Wages paid on a day with no daily report yet can't balance any day,
      // so they stay in the week-only figure (cashWeek()'s wages_off_days).
      const wages = wageReport
        ? {
            total_wages: Number(wageReport.total_wages),
            total_cash_wages: Number(wageReport.total_cash_wages),
            unassigned_cash_wages: cashWeek(reported, wageReport.total_cash_wages).wages_off_days,
          }
        : { total_wages: 0, total_cash_wages: 0, unassigned_cash_wages: 0 }

      // How the venue submits (migration 259): the Today feed and the phone's
      // Cash Up list read it here. The rest is what submitWeek() goes by, so
      // the page can say what it will send (weekSubmitPlan()): the bulk
      // setting, the venue's today and its open days (null: no schedule).
      const { submit_mode, allow_bulk_submit } = await venueSettings(tx, req.tenantId, venueId)
      const open_dates = await openDatesOrNull(tx, req.tenantId, venueId, weekDates)
      return { days, wages, submit_mode, allow_bulk_submit, today: venueDay(venue), open_dates }
    })
  })

  // GET /:venueId/cash-recon/week-detail/:week_start
  // Returns full per-source/channel breakdown for all 7 days of the week in one call.
  app.get('/:venueId/cash-recon/week-detail/:week_start', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId, week_start } = req.params
    const weekStart = toMondayStr(week_start)

    const weekBase = parseDate(weekStart)
    const dates = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(weekBase)
      d.setUTCDate(weekBase.getUTCDate() + i)
      return d.toISOString().slice(0, 10)
    })
    const weekEnd = dates[6]

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const headers = await tx`
        SELECT id, report_date::text AS date, status,
               loyverse_filled_at, loyverse_filled_by,
               gloriafood_filled_at, gloriafood_filled_by,
               delivery_apps_filled_at, delivery_apps_filled_by
          FROM cash_daily_reports
         WHERE venue_id    = ${venueId}
           AND tenant_id   = ${req.tenantId}
           AND report_date BETWEEN ${weekStart}::date AND ${weekEnd}::date
      `

      const reportByDate = Object.fromEntries(headers.map(r => [r.date, r]))
      const reportIds    = headers.map(r => r.id)

      const [incomeRows, takingsRows, scRows, expenseRows] = reportIds.length > 0
        ? await Promise.all([
            tx`SELECT report_id, source_id, gross_amount, vat_amount, net_amount, notes
                 FROM cash_income_entries
                WHERE report_id = ANY(${reportIds}::uuid[]) AND tenant_id = ${req.tenantId}`,
            tx`SELECT report_id, channel_id, amount, notes
                 FROM cash_takings_entries
                WHERE report_id = ANY(${reportIds}::uuid[]) AND tenant_id = ${req.tenantId}`,
            tx`SELECT report_id, source_id, amount, notes
                 FROM cash_sc_entries
                WHERE report_id = ANY(${reportIds}::uuid[]) AND tenant_id = ${req.tenantId}`,
            tx`SELECT report_id, id, description, category, category_id, amount, vat_amount, paid_by_card, notes, receipt_url, receipt_small_url, items
                 FROM cash_expenses
                WHERE report_id = ANY(${reportIds}::uuid[]) AND tenant_id = ${req.tenantId}
                ORDER BY created_at`,
          ])
        : [[], [], [], []]

      const groupByReport = rows => rows.reduce((acc, r) => {
        ;(acc[r.report_id] ??= []).push(r)
        return acc
      }, {})

      const incomeByRpt  = groupByReport(incomeRows)
      const takingsByRpt = groupByReport(takingsRows)
      const scByRpt      = groupByReport(scRows)
      const expenseByRpt = groupByReport(expenseRows)

      const [wages] = await tx`
        SELECT wr.id,
               COALESCE(SUM(we.total), 0) AS total_wages,
               COALESCE(SUM(we.cash_amount), 0) AS total_cash_wages
          FROM cash_wage_reports wr
          LEFT JOIN cash_wage_entries we
                 ON we.wage_report_id = wr.id AND we.tenant_id = ${req.tenantId}
         WHERE wr.venue_id   = ${venueId}
           AND wr.tenant_id  = ${req.tenantId}
           AND wr.week_start = ${weekStart}::date
         GROUP BY wr.id
      `

      const days = {}
      for (const date of dates) {
        const hdr = reportByDate[date]
        if (!hdr) { days[date] = null; continue }
        const exps   = expenseByRpt[hdr.id] ?? []
        // Card-paid expenses never left the till, so they're excluded from
        // the cash total that feeds Net Cash / Cash to bank.
        const totExp  = exps.filter(e => !e.paid_by_card).reduce((s, e) => s + parseFloat(e.amount ?? 0), 0)
        const totCard = exps.filter(e =>  e.paid_by_card).reduce((s, e) => s + parseFloat(e.amount ?? 0), 0)
        days[date] = {
          status:         hdr.status,
          report_id:      hdr.id,
          income:         incomeByRpt[hdr.id]  ?? [],
          sc:             scByRpt[hdr.id]      ?? [],
          takings:        takingsByRpt[hdr.id] ?? [],
          expenses:       exps,
          total_expenses: totExp.toFixed(2),
          total_card_expenses: totCard.toFixed(2),
          // When each other system last filled this day (the import widget).
          filled: Object.fromEntries(['loyverse', 'gloriafood', 'delivery_apps'].map(k => [k,
            hdr[k + '_filled_at'] ? { at: hdr[k + '_filled_at'], by: hdr[k + '_filled_by'] ?? null } : null])),
        }
      }

      // Resolve which days the venue is actually open (schedule-aware)
      // A venue with no booking schedule is open every day (null = show all).
      const openDates = await openDatesOrNull(tx, req.tenantId, venueId, dates)

      return {
        dates,
        open_dates:   openDates,
        days,
        wages_total:      wages ? String(wages.total_wages) : null,
        wages_cash_total: wages ? String(wages.total_cash_wages) : null,
        // Cash wages paid out of the till per day (by paid_date).
        wages_cash_by_date: await wagesCashByDate(tx, req.tenantId, venueId, weekStart),
      }
    })
  })

  // ────────────────────────────────────────────────────────────
  // DAILY REPORT
  // ────────────────────────────────────────────────────────────

  // GET /:venueId/cash-recon/daily/:date
  app.get('/:venueId/cash-recon/daily/:date', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId, date } = req.params
    parseDate(date)   // validates format

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [header] = await tx`
        SELECT * FROM cash_daily_reports
         WHERE venue_id    = ${venueId}
           AND tenant_id   = ${req.tenantId}
           AND report_date = ${date}::date
      `
      if (!header) return null

      return loadDailyReport(tx, req.tenantId, header.id)
    })
  })

  // PUT /:venueId/cash-recon/daily/:date
  // Upsert full daily report.
  app.put('/:venueId/cash-recon/daily/:date', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId, date } = req.params
    parseDate(date)
    const body = DailyReportBody.parse(req.body)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await assertVenueRows(tx, req.tenantId, venueId, 'cash_income_sources', body.income.map(e => e.source_id), 'Income source')
      await assertVenueRows(tx, req.tenantId, venueId, 'cash_payment_channels', body.takings.map(e => e.channel_id), 'Payment channel')
      await assertVenueRows(tx, req.tenantId, venueId, 'cash_sc_sources', body.sc.map(e => e.source_id), 'Service charge source')
      await assertExpenseCategories(tx, req.tenantId, venueId, body.expenses.map(e => e.category_id))

      // Upsert the report header. A body without `notes` (the week grid
      // saves a day without loading its note) keeps the note it has.
      const sendsNotes = Object.prototype.hasOwnProperty.call(req.body ?? {}, 'notes')
      const [report] = await tx`
        INSERT INTO cash_daily_reports (tenant_id, venue_id, report_date, notes)
        VALUES (${req.tenantId}, ${venueId}, ${date}::date, ${body.notes ?? null})
        ON CONFLICT (tenant_id, venue_id, report_date) DO UPDATE
          SET notes      = CASE WHEN ${sendsNotes} THEN EXCLUDED.notes ELSE cash_daily_reports.notes END,
              updated_at = now()
        RETURNING *
      `

      const reportId = report.id

      // Block writes to submitted reports
      if (report.status === 'submitted') {
        throw httpError(422, DAY_SUBMITTED)
      }

      // Replace income entries (DELETE + INSERT)
      await tx`
        DELETE FROM cash_income_entries
         WHERE report_id = ${reportId}
           AND tenant_id = ${req.tenantId}
      `
      if (body.income.length > 0) {
        await tx`
          INSERT INTO cash_income_entries ${tx(body.income.map(e => ({
            tenant_id:    req.tenantId,
            report_id:    reportId,
            source_id:    e.source_id,
            gross_amount: e.gross_amount,
            vat_amount:   e.vat_amount,
            net_amount:   e.net_amount,
            notes:        e.notes ?? null,
          })))}
        `
      }

      // Replace takings entries
      await tx`
        DELETE FROM cash_takings_entries
         WHERE report_id = ${reportId}
           AND tenant_id = ${req.tenantId}
      `
      if (body.takings.length > 0) {
        await tx`
          INSERT INTO cash_takings_entries ${tx(body.takings.map(e => ({
            tenant_id:  req.tenantId,
            report_id:  reportId,
            channel_id: e.channel_id,
            amount:     e.amount,
            notes:      e.notes ?? null,
          })))}
        `
      }

      // Replace SC entries
      await tx`
        DELETE FROM cash_sc_entries
         WHERE report_id = ${reportId}
           AND tenant_id = ${req.tenantId}
      `
      if (body.sc.length > 0) {
        await tx`
          INSERT INTO cash_sc_entries ${tx(body.sc.map(e => ({
            tenant_id: req.tenantId,
            report_id: reportId,
            source_id: e.source_id,
            amount:    e.amount,
            notes:     e.notes ?? null,
          })))}
        `
      }

      // Expense handling — more careful: preserve receipt_url rows
      const incomingIds = new Set(body.expenses.filter(e => e.id).map(e => e.id))

      // Fetch current expenses to decide what to delete vs keep
      const existingExpenses = await tx`
        SELECT id, receipt_url FROM cash_expenses
         WHERE report_id = ${reportId}
           AND tenant_id = ${req.tenantId}
      `

      for (const existing of existingExpenses) {
        if (!incomingIds.has(existing.id)) {
          if (existing.receipt_url) {
            // Has a receipt — zero amount but do not delete the row
            await tx`
              UPDATE cash_expenses
                 SET amount = 0,
                     notes  = NULL
               WHERE id        = ${existing.id}
                 AND tenant_id = ${req.tenantId}
            `
          } else {
            // No receipt — safe to delete
            await tx`
              DELETE FROM cash_expenses
               WHERE id        = ${existing.id}
                 AND tenant_id = ${req.tenantId}
            `
          }
        }
      }

      // Upsert each incoming expense
      for (const e of body.expenses) {
        if (e.id) {
          // Update existing
          await tx`
            UPDATE cash_expenses
               SET description = ${e.description},
                   category    = ${e.category ?? null},
                   category_id = ${e.category_id ?? null},
                   amount      = ${e.amount},
                   vat_amount  = ${e.vat_amount ?? 0},
                   paid_by_card = ${e.paid_by_card ?? false},
                   notes       = ${e.notes ?? null},
                   items       = ${e.items ? tx.json(e.items) : tx`items`}
             WHERE id        = ${e.id}
               AND report_id = ${reportId}
               AND tenant_id = ${req.tenantId}
          `
        } else {
          // Insert new
          await tx`
            INSERT INTO cash_expenses
                   (tenant_id, report_id, description, category, category_id, amount, vat_amount, paid_by_card, notes, items)
            VALUES (${req.tenantId}, ${reportId}, ${e.description},
                    ${e.category ?? null}, ${e.category_id ?? null}, ${e.amount}, ${e.vat_amount ?? 0}, ${e.paid_by_card ?? false}, ${e.notes ?? null}, ${tx.json(e.items ?? [])})
          `
        }
      }

      return loadDailyReport(tx, req.tenantId, reportId)
    })
  })

  // POST /:venueId/cash-recon/daily/:date/submit
  app.post('/:venueId/cash-recon/daily/:date/submit', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId, date } = req.params
    parseDate(date)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [report] = await tx`
        SELECT * FROM cash_daily_reports
         WHERE venue_id    = ${venueId}
           AND tenant_id   = ${req.tenantId}
           AND report_date = ${date}::date
      `
      if (!report) throw httpError(404, 'Daily report not found')
      if (report.status === 'submitted') throw httpError(422, 'Report is already submitted')
      if ((await venueSettings(tx, req.tenantId, venueId)).submit_mode === 'weekly') {
        throw httpError(422, 'This venue sends in its cash-up once a week: send in the week instead.')
      }

      await tx`
        UPDATE cash_daily_reports
           SET status       = 'submitted',
               submitted_at = now(),
               submitted_by = ${req.user.sub},
               updated_at   = now()
         WHERE id        = ${report.id}
           AND tenant_id = ${req.tenantId}
      `

      return loadDailyReport(tx, req.tenantId, report.id)
    })
  })

  // POST /:venueId/cash-recon/daily/:date/unsubmit (admin/owner only)
  app.post('/:venueId/cash-recon/daily/:date/unsubmit', {
    preHandler: PERM.adminManage,
  }, async (req) => {
    const { venueId, date } = req.params
    parseDate(date)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [report] = await tx`
        SELECT * FROM cash_daily_reports
         WHERE venue_id    = ${venueId}
           AND tenant_id   = ${req.tenantId}
           AND report_date = ${date}::date
      `
      if (!report) throw httpError(404, 'Daily report not found')
      if (report.status === 'draft') throw httpError(422, 'Report is already in draft')

      await tx`
        UPDATE cash_daily_reports
           SET status       = 'draft',
               submitted_at = NULL,
               submitted_by = NULL,
               updated_at   = now()
         WHERE id        = ${report.id}
           AND tenant_id = ${req.tenantId}
      `

      return loadDailyReport(tx, req.tenantId, report.id)
    })
  })

  // ── Retrieve: every linked till system at once (migration 260) ──────────
  // GET: which systems the venue is linked to, how Retrieve behaves and what
  // the scheduled fill last did. POST { dates }: fills them from each.
  app.get('/:venueId/cash-recon/retrieve', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId } = req.params
    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const settings = await venueSettings(tx, req.tenantId, venueId)
      const [last] = await tx`
        SELECT auto_fill_ran_at, auto_fill_result, auto_fill_error FROM cash_venue_settings
         WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId}`
      return {
        sources: await linkedSources(tx, req.tenantId, venueId),
        skip_preview: settings.retrieve_skip_preview,
        auto_fill: settings.auto_fill, auto_fill_at: settings.auto_fill_at,
        auto_fill_days: AUTO_FILL_DAYS,
        last_auto_fill: last?.auto_fill_ran_at
          ? { at: last.auto_fill_ran_at, result: last.auto_fill_result, error: last.auto_fill_error } : null,
      }
    })
  })

  app.post('/:venueId/cash-recon/retrieve', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId } = req.params
    const body = z.object({ dates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).min(1).max(31) }).parse(req.body)
    for (const d of body.dates) parseDate(d)
    const linked = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return linkedSources(tx, req.tenantId, venueId)
    })
    if (!linked.length) throw httpError(422, 'This venue isn\'t linked to Loyverse, GloriaFood or the delivery apps. Set one up in Cash-up settings.')
    return retrieveDays(req.tenantId, venueId, body.dates, { by: req.user?.email ?? req.user?.sub ?? null })
  })

  // POST /:venueId/cash-recon/week/:week_start/submit (migration 259)
  // The week in one go (submitWeek()): every mode; the only way to submit
  // when the venue submits weekly.
  app.post('/:venueId/cash-recon/week/:week_start/submit', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId } = req.params
    parseDate(req.params.week_start)
    const monday = toMondayStr(req.params.week_start)
    return withTenant(req.tenantId, async tx => {
      const venue = await assertVenueOwnership(tx, req.tenantId, venueId)
      return submitWeek(tx, req.tenantId, venueId, monday, { by: req.user.sub, lastDay: venueDay(venue) })
    })
  })

  // POST /:venueId/cash-recon/week/:week_start/unsubmit (admin/owner only)
  // Every submitted day of the week back to draft.
  app.post('/:venueId/cash-recon/week/:week_start/unsubmit', {
    preHandler: PERM.adminManage,
  }, async (req) => {
    const { venueId } = req.params
    parseDate(req.params.week_start)
    const monday = toMondayStr(req.params.week_start)
    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const rows = await tx`
        UPDATE cash_daily_reports
           SET status = 'draft', submitted_at = NULL, submitted_by = NULL, updated_at = now()
         WHERE venue_id = ${venueId} AND tenant_id = ${req.tenantId} AND status = 'submitted'
           AND report_date BETWEEN ${monday}::date AND (${monday}::date + 6)
        RETURNING report_date::text AS date`
      if (!rows.length) throw httpError(422, 'No day of this week is submitted.')
      return { week_start: monday, unsubmitted: rows.map(r => r.date).sort() }
    })
  })

  // ────────────────────────────────────────────────────────────
  // INDIVIDUAL EXPENSE CRUD
  // ────────────────────────────────────────────────────────────

  // POST /:venueId/cash-recon/expenses
  // Takes `date`, not `report_id` — the daily report for that venue/date
  // is found-or-created here (same upsert the daily PUT handler's header
  // insert does), so callers never need to know a report id up front.
  // This is the endpoint used by both the desktop "Add expense" modal and
  // the mobile Expenses page — a single expense at a time, safe to call
  // without risk of clobbering that day's income/takings/SC entries (unlike
  // PUT daily/:date, which replaces those wholesale from the request body).
  app.post('/:venueId/cash-recon/expenses', {
    preHandler: PERM.use,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = ExpenseBody.parse(req.body)
    parseDate(body.date)

    const { expenses: [{ date, ...row }] } = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return saveExpenses(tx, req.tenantId, venueId, [body])
    })

    return reply.code(201).send(row)
  })

  // POST /:venueId/cash-recon/expenses/several  { expenses: [{ id, date, ... }] }
  // All of them or none, in one transaction: a receipt split into parts, the
  // rows of a card statement (days of their own). Gives { expenses, already }.
  app.post('/:venueId/cash-recon/expenses/several', {
    preHandler: PERM.use,
  }, async (req, reply) => {
    const { venueId } = req.params
    const body = SeveralExpensesBody.parse(req.body)
    body.expenses.forEach(e => parseDate(e.date))

    const saved = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return saveExpenses(tx, req.tenantId, venueId, body.expenses)
    })

    return reply.code(201).send(saved)
  })

  // PUT /:venueId/cash-recon/expenses/items  { expenses: [{ id, items }] }
  // The lines of a receipt and nothing else: they are no figure of the day, so
  // a day that is sent in takes them, as it takes a receipt. All or none (the
  // parts of a split receipt are read together).
  app.put('/:venueId/cash-recon/expenses/items', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId } = req.params
    const { expenses } = ItemsBody.parse(req.body)
    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await receiptRows(tx, req.tenantId, venueId, expenses.map(e => e.id), true)
      for (const e of expenses) await tx`UPDATE cash_expenses SET items = ${tx.json(e.items)} WHERE id = ${e.id} AND tenant_id = ${req.tenantId}`
    })
    return { expenses }
  })

  // PUT /:venueId/cash-recon/expenses/:expenseId
  app.put('/:venueId/cash-recon/expenses/:expenseId', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId, expenseId } = req.params
    const { description, category, category_id, amount, vat_amount, paid_by_card, notes, items } = ExpenseBody.omit({ date: true }).parse(req.body)

    const [row] = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await assertExpenseOpen(tx, req.tenantId, venueId, expenseId, 'change')
      await assertExpenseCategories(tx, req.tenantId, venueId, [category_id])

      const result = await tx`
        UPDATE cash_expenses
           SET description = ${description},
               category    = ${category ?? null},
               category_id = ${category_id ?? null},
               amount      = ${amount},
               vat_amount  = ${vat_amount ?? 0},
               paid_by_card = ${paid_by_card},
               notes       = ${notes ?? null},
               items       = ${items ? tx.json(items) : tx`items`}
         WHERE id        = ${expenseId}
           AND tenant_id = ${req.tenantId}
           AND report_id IN (
             SELECT id FROM cash_daily_reports
              WHERE venue_id  = ${venueId}
                AND tenant_id = ${req.tenantId}
           )
        RETURNING *
      `
      if (!result.length) throw httpError(404, 'Expense not found')
      return result
    })

    return row
  })

  // DELETE /:venueId/cash-recon/expenses/:expenseId
  // Only allowed when no receipt is attached.
  app.delete('/:venueId/cash-recon/expenses/:expenseId', {
    preHandler: PERM.use,
  }, async (req, reply) => {
    const { venueId, expenseId } = req.params

    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const expense = await assertExpenseOpen(tx, req.tenantId, venueId, expenseId, 'delete')
      if (expense.receipt_url) throw httpError(422, 'Cannot delete an expense with a receipt — delete the receipt first')

      await tx`
        DELETE FROM cash_expenses
         WHERE id        = ${expenseId}
           AND tenant_id = ${req.tenantId}
      `
    })

    return reply.code(204).send()
  })

  // ────────────────────────────────────────────────────────────
  // EXPENSE RECEIPTS
  // ────────────────────────────────────────────────────────────

  // GET /:venueId/cash-recon/receipts?from=YYYY-MM-DD&to=YYYY-MM-DD
  // Every expense of the period, day by day, with what its receipt shows, and
  // the period's totals (expenseTotals(): cash and card apart).
  app.get('/:venueId/cash-recon/receipts', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId } = req.params
    const { from, to } = z.object({ from: z.string(), to: z.string() }).parse(req.query)
    const days = (parseDate(to) - parseDate(from)) / 86_400_000
    if (days < 0) throw httpError(422, 'The first day is after the last one.')
    if (days >= MAX_RECEIPT_DAYS) throw httpError(422, 'Pick a year at most.')
    const expenses = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      return tx`
        SELECT e.id, r.report_date::text AS date, r.status AS day_status, e.description, e.category_id,
               COALESCE(c.name, NULLIF(btrim(e.category), '')) AS category_name, c.colour AS category_colour,
               e.amount, e.vat_amount, e.paid_by_card, e.notes, e.items, e.receipt_url, e.receipt_small_url
          FROM cash_expenses e
          JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = ${req.tenantId}
          LEFT JOIN cash_expense_categories c ON c.id = e.category_id AND c.tenant_id = ${req.tenantId}
         WHERE e.tenant_id = ${req.tenantId} AND r.venue_id = ${venueId}
           AND r.report_date BETWEEN ${from}::date AND ${to}::date
         ORDER BY r.report_date, e.created_at, e.id
      `
    })
    return { from, to, expenses, totals: expenseTotals(expenses) }
  })

  // POST /:venueId/cash-recon/expenses/:expenseId/receipt
  // ?also=id,id: the other parts of a receipt that was split, which show the
  // same photo. It is stored once.
  app.post('/:venueId/cash-recon/expenses/:expenseId/receipt', {
    preHandler: PERM.use,
  }, async (req, reply) => {
    const { venueId, expenseId } = req.params
    const ids = [...new Set([UUID.parse(expenseId), ...AlsoIds.parse(req.query?.also)])]

    // Verify the expenses belong to this tenant + venue
    await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await receiptRows(tx, req.tenantId, venueId, ids)
    })

    // Read multipart file
    const data = await req.file()
    if (!data) throw httpError(400, 'No file uploaded')

    const mimetype = data.mimetype
    if (!ALLOWED_RECEIPT_MIME.has(mimetype)) {
      throw httpError(415, 'Unsupported file type — allowed: JPEG, PNG, WebP, PDF')
    }

    const buffer = await data.toBuffer()
    const ext = path.extname(data.filename).replace('.', '') || mimetype.split('/')[1]
    const { url } = await getStorage().put(req.tenantId, 'receipts', ext, mimetype, buffer)
    const small = await receiptPicture(req.tenantId, buffer, mimetype)

    const old = await withTenant(req.tenantId, async tx => {
      const rows = await receiptRows(tx, req.tenantId, venueId, ids, true)
      await tx`UPDATE cash_expenses SET receipt_url = ${url}, receipt_small_url = ${small} WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}`
      return rows
    })
    await deleteUnusedReceipts(req.tenantId, old)

    return reply.code(200).send({ receipt_url: url, receipt_small_url: small })
  })

  // DELETE /:venueId/cash-recon/expenses/:expenseId/receipt
  app.delete('/:venueId/cash-recon/expenses/:expenseId/receipt', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId, expenseId } = req.params

    const { old, updated } = await withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      const [expense] = await receiptRows(tx, req.tenantId, venueId, [expenseId], true)
      if (!expense.receipt_url) throw httpError(422, 'Expense has no receipt')

      const [updated] = await tx`
        UPDATE cash_expenses
           SET receipt_url = NULL, receipt_small_url = NULL
         WHERE id        = ${expenseId}
           AND tenant_id = ${req.tenantId}
        RETURNING *
      `
      return { old: expense, updated }
    })
    // The photo itself goes only when no other part of the receipt shows it.
    await deleteUnusedReceipts(req.tenantId, [old])

    return updated
  })

  // ────────────────────────────────────────────────────────────
  // WEEKLY WAGES
  // ────────────────────────────────────────────────────────────

  // GET /:venueId/cash-recon/wages/:week_start
  app.get('/:venueId/cash-recon/wages/:week_start', {
    preHandler: PERM.view,
  }, async (req) => {
    const { venueId, week_start } = req.params
    const mondayStr = toMondayStr(week_start)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)

      const [header] = await tx`
        SELECT * FROM cash_wage_reports
         WHERE venue_id   = ${venueId}
           AND tenant_id  = ${req.tenantId}
           AND week_start = ${mondayStr}::date
      `
      if (!header) return null

      return loadWageReport(tx, req.tenantId, header.id)
    })
  })

  // PUT /:venueId/cash-recon/wages/:week_start
  app.put('/:venueId/cash-recon/wages/:week_start', {
    preHandler: PERM.use,
  }, async (req) => {
    const { venueId, week_start } = req.params
    const mondayStr = toMondayStr(week_start)
    const body = WageReportBody.parse(req.body)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await assertVenueRows(tx, req.tenantId, venueId, 'cash_staff', body.entries.map(e => e.staff_id), 'Staff member')

      // Upsert wage report header
      const [report] = await tx`
        INSERT INTO cash_wage_reports (tenant_id, venue_id, week_start, notes)
        VALUES (${req.tenantId}, ${venueId}, ${mondayStr}::date, ${body.notes ?? null})
        ON CONFLICT (tenant_id, venue_id, week_start) DO UPDATE
          SET notes      = EXCLUDED.notes,
              updated_at = now()
        RETURNING *
      `

      const inWeek = new Set(weekDatesOf(mondayStr))
      if (body.entries.some(e => e.paid_date && !inWeek.has(e.paid_date))) {
        throw httpError(422, 'Paid on must be a day in this week')
      }

      // Replace all entries (DELETE + INSERT). An entry keeps its id when
      // the client sends one it already had in this week, so ids are stable
      // across saves; any other id (e.g. copied from another week) is new.
      const oldIds = new Set((await tx`
        DELETE FROM cash_wage_entries
         WHERE wage_report_id = ${report.id}
           AND tenant_id      = ${req.tenantId}
        RETURNING id
      `).map(r => r.id))

      if (body.entries.length > 0) {
        await tx`
          INSERT INTO cash_wage_entries ${tx(body.entries.map(e => ({
            id:             e.id && oldIds.has(e.id) ? e.id : randomUUID(),
            tenant_id:      req.tenantId,
            wage_report_id: report.id,
            staff_id:       e.staff_id ?? null,
            name:           e.name,
            entry_type:     e.entry_type,
            hours:          e.hours ?? null,
            rate:           e.rate ?? null,
            total:          e.total,
            bank_amount:    e.bank_amount,
            cash_amount:    e.cash_amount,
            paid_date:      e.paid_date ?? null,
            notes:          e.notes ?? null,
          })))}
        `
      }

      return loadWageReport(tx, req.tenantId, report.id)
    })
  })

  // POST /:venueId/cash-recon/wages/:week_start/set-default
  // Persists the given staff/entry_type list as the venue's default wage list
  // — future weeks with no saved entries auto-populate from this instead of
  // the full active-staff roster. Ad-hoc (staff_id-less) entries are skipped:
  // there's no stable identity to match them against in a future week.
  app.post('/:venueId/cash-recon/wages/:week_start/set-default', {
    preHandler: PERM.manage,
  }, async (req) => {
    const { venueId } = req.params
    const body = z.object({
      entries: z.array(z.object({
        staff_id:   UUID.nullable().optional(),
        entry_type: z.enum(['hourly', 'fixed']).default('fixed'),
      })).default([]),
    }).parse(req.body)

    return withTenant(req.tenantId, async tx => {
      await assertVenueOwnership(tx, req.tenantId, venueId)
      await assertVenueRows(tx, req.tenantId, venueId, 'cash_staff', body.entries.map(e => e.staff_id), 'Staff member')

      await tx`
        DELETE FROM cash_wage_defaults
         WHERE venue_id  = ${venueId}
           AND tenant_id = ${req.tenantId}
      `

      const withStaff = body.entries.filter(e => e.staff_id)
      if (withStaff.length > 0) {
        await tx`
          INSERT INTO cash_wage_defaults ${tx(withStaff.map((e, i) => ({
            tenant_id:  req.tenantId,
            venue_id:   venueId,
            staff_id:   e.staff_id,
            entry_type: e.entry_type ?? 'fixed',
            sort_order: i,
          })))}
          ON CONFLICT (venue_id, staff_id) DO UPDATE
            SET entry_type = EXCLUDED.entry_type,
                sort_order = EXCLUDED.sort_order,
                updated_at = now()
        `
      }

      return tx`
        SELECT d.staff_id, d.entry_type, d.sort_order,
               s.name AS staff_name, s.default_rate AS staff_default_rate
          FROM cash_wage_defaults d
          JOIN cash_staff s ON s.id = d.staff_id
         WHERE d.venue_id  = ${venueId}
           AND d.tenant_id = ${req.tenantId}
         ORDER BY d.sort_order
      `
    })
  })
}
