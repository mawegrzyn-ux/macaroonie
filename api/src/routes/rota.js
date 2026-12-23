// src/routes/rota.js
//
// Staff, roles, rota setup, the weekly rota, and rota pay / tips.
// Mounted at /api/rota (api/src/areas/rota.js). Maths lives in services/rotaCalc.js.
//
// Rules by week (migration 342, services/rotaRules.js): tip rounding, a
// shift's points, times and On, a role's points multiplier, a tip pot's
// sharing, surcharges, payout and On, which pot a service charge source
// feeds, and a person's role and pay apply from a week: that week and the
// weeks after it change, earlier weeks keep theirs. Every write of them
// goes through setRules(). Their bodies (the deletes' query) take
//   from_week  'start' (every week), a day (its week), none (this week);
//              a later week is refused (422)
//   dry_run    say what would change and write nothing
// and their replies carry the impact: from_week, every_week, this_week,
// changes, replaces, past_weeks, wage_weeks, this_week_changes. A save
// writes only the fields it changes: a field given the value it already has
// in every week from the week named writes nothing (the same value from an
// earlier week than a later change of it moves that change back), and a
// pot's sources are compared with how they are now. A person's pay (pay
// type, paid per, rate and own shift rates) is one: a change of any of it
// from a week sets the rest from that week too (RULE_GROUPS), and the
// shift_rates list is their own rates from the week. Names, sort orders and
// the rest apply to every week. Something
// already used on a rota is switched off from the week instead of deleted,
// so earlier weeks keep it.
//
// Setup (tenant-wide; `staff` module):
//   GET    /setup                               settings, shifts, roles, pots as set up this week
//                                                (each pot line with has_amounts), changes: the
//                                                group-wide rules' changes by week (never a
//                                                person's), and this_week (staff view)
//   PATCH  /settings                             { mode, slot_minutes, hide_closed_*; tip_round_to,
//                                                tip_round_mode from a week }
//   POST   /shifts   PATCH /shifts/:id   DELETE /shifts/:id?from_week=   PUT /shifts/reorder { ids }
//          a new shift is on the rota from its week; points, times and is_active are dated;
//          a shift used on a rota (ticked, or an hourly period in a week it was on) is
//          switched off rather than deleted
//   POST   /roles    PATCH /roles/:id    DELETE /roles/:id    PUT /roles/reorder  { ids }
//          points_multiplier is dated; a role someone has or had can't be deleted (422)
//   Tip pots (migration 108):
//   POST   /pots     PATCH /pots/:id     DELETE /pots/:id?from_week=   PUT /pots/reorder   { ids }
//          a pot carries payout_method cash | bank and payout_to shares | people (migration 143);
//          source_ids (the Cash Recon SC sources feeding the pot) are saved with it, from the week;
//          a pot that has held money or was fed by a source before this week is switched off
//          rather than deleted; either way its sources are taken out of it from the week
//          (withoutPot(): one moved into it then goes back to the pot it fed before, unless
//          that pot is off then); a switch-off that takes source money out of a week whose
//          shares were typed by hand is refused (422; the dry run's typed_weeks, blocked)
//   POST   /pots/:id/lines             { name, kind: amount | percent }  manual line (value entered weekly, may be negative)
//   PATCH  /pot-lines/:id  DELETE /pot-lines/:id  PUT /pots/:id/lines/reorder { ids }
//          a line's kind is fixed once it has amounts; deleting one with amounts switches it off
//   GET    /sc-sources                 every venue's SC sources with their pot (this week)
//   DELETE /rule-changes/:changeId     undo a change: its weeks take the value before it (a
//                                       person's pay: that week's whole pay); ?dry_run=true; a
//                                       pot's On or Off can't be removed, nor can one that moves
//                                       no week (422; the dry run's blocked says why and how)
//
// Staff (per venue; `staff` module):
//   GET    /venues/:venueId/staff               with role, per-shift rates, changes (their role
//                                                and pay changes by week) and this_week (the
//                                                venue's)
//   POST   /venues/:venueId/staff
//   PATCH  /venues/:venueId/staff/:id           incl. shift_rates [{ shift_id, rate }]; role, pay and
//                                                per-shift rates from a week (from_week, dry_run);
//                                                the pay as one (RULE_GROUPS)
//   DELETE /venues/:venueId/staff/:id           soft (is_active=false) if used on any week, else hard
//   PUT    /venues/:venueId/staff/reorder       { ids }
//   Leaving and off-rota periods (migration 164); both take the person's rota
//   entries in those days off the rota, so dry_run first says how many:
//   PUT    /venues/:venueId/staff/:id/leaving   { left_on: date | null, note?, dry_run? }  last working day
//   POST   /venues/:venueId/staff/:id/off-periods  { from_date, to_date, note?, dry_run? }
//   DELETE /venues/:venueId/staff/:id/off-periods/:periodId
//
// Rota (per venue + ISO week; `rota` module):
//   GET    /venues/:venueId/weeks/:week         settings, shifts (as they were that week), staff (each
//                                                with off_days), entries, open_dates, removed_staff,
//                                                away_staff (off the rota all week)
//   PUT    /venues/:venueId/weeks/:week/entries  { entries, removed_staff_ids? } whole-week replace
//          removed_staff_ids (migration 155): people taken off this week only; sent = the full list
//          a tick of a shift not on the rota that week is refused, unless it is already stored
//   POST   /venues/:venueId/weeks/:week/copy     { from_week }  skips people removed from this week
//          and shifts not on the rota this week (both counted in skipped)
//
// Pay (`rota_pay` module) and tips (`rota_tips` module, migration 118); GET .../pay
// needs either and strips the half the caller can't view (redactWeek):
//   GET    /venues/:venueId/weeks/:week/pay
//   PUT    /venues/:venueId/weeks/:week/pot-lines       { amounts: [{ line_id, amount }] }
//   PUT    /venues/:venueId/weeks/:week/pots/:potId/manual  { amounts: [{ staff_id, amount }] }  a pot shared by hand that week
//   PUT    /venues/:venueId/weeks/:week/pots/:potId/payees  { staff_ids }  who a 'people' pot is paid to (carries forward)
//   PATCH  /venues/:venueId/weeks/:week/staff/:staffId  { pay_override }
//   POST   /venues/:venueId/weeks/:week/pay-adjustments { staff_id, kind: extra|deduction|advance, amount, note }
//   PATCH  /venues/:venueId/weeks/:week/pay-adjustments/:id { amount?, note? }
//   DELETE /venues/:venueId/weeks/:week/pay-adjustments/:id
//   POST   /venues/:venueId/weeks/:week/tip-moves       { kind: points | money, action: move | add | remove, from_staff_id (move only), lines: [{ to_staff_id, amount }], note (required for add/remove) }
//   DELETE /venues/:venueId/weeks/:week/tip-moves/:id
//   POST   /venues/:venueId/weeks/:week/reset-moves     { kind: points | money | all }
//   POST   /venues/:venueId/weeks/:week/tip-nudge       { staff_id, direction: plus | minus }  0.50 to / from the unallocated pot
//   POST   /venues/:venueId/weeks/:week/reset-unallocated  hand the unallocated pot back (every nudge to 0)
//   POST   /venues/:venueId/weeks/:week/points-nudge    { staff_id, direction: plus | minus }  half a point to / from the spare points (migration 151)
//   POST   /venues/:venueId/weeks/:week/reset-points-nudges  every point tap back to 0
//   Whatever is left unallocated (£ and what spare points are worth) carries into the next week (carriedInFor() in services/rotaWeeks.js).
//   Every week is worked out with the rules in force that week (loadRotaWeeks(), loadRuleBook()).
//   POST   /venues/:venueId/weeks/:week/fill-wages      writes Cash Recon wages

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, requireAnyPermission, permissionLevel } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import { periodsOverlap } from '../services/rotaCalc.js'
import {
  addDays, weekDates, loadOffDays, offAll, loadSettings, loadShifts, loadPots, loadRoles, loadEntries,
  loadVenueStaff, computeWeek, rulesAt, loadRuleBook,
} from '../services/rotaWeeks.js'
import {
  cleanSurcharges, setRules, removeRuleChange, fromWeekFor, thisWeekFor, ruleImpact, insertChange, subjectKey,
  timelines, valueIn, withoutPot, potsOn, wcText,
} from '../services/rotaRules.js'
import { whoDid } from '../middleware/sharedDevice.js'
import { openDatesOrNull } from '../services/openDays.js'
import { CustomInput, customValues, writeCustom } from '../services/customFields.js'

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$|^24:00(:00)?$/
const UUID = z.string().uuid()
const Money = z.coerce.number().min(0).max(1_000_000)
const Day = z.string().regex(DATE_RE)

// A rule changed from a week (migration 342): 'start' = every week, a day =
// the week it is in, none = this week. dry_run says what would change.
const FromWeek = z.union([z.literal('start'), Day]).optional()
const Dated = { from_week: FromWeek, dry_run: z.boolean().default(false) }
// The same in a delete's query string.
const DatedQuery = z.object({
  from_week: FromWeek,
  dry_run:   z.preprocess(v => v === true || v === 'true' || v === '1', z.boolean()),
})
// A change's removal: only dry_run.
const RemoveQuery = DatedQuery.pick({ dry_run: true })

const SettingsBody = z.object({
  mode:           z.enum(['day_parts', 'hourly']).optional(),
  slot_minutes:   z.union([z.literal(15), z.literal(30), z.literal(60)]).optional(),
  tip_round_to:   z.coerce.number().positive().max(1000).nullable().optional(),
  tip_round_mode: z.enum(['nearest', 'up', 'down']).optional(),
  hide_closed_on_rota:  z.boolean().optional(),
  hide_closed_on_print: z.boolean().optional(),
  ...Dated,
})

const ShiftBody = z.object({
  name:       z.string().trim().min(1).max(100),
  start_time: z.string().regex(TIME_RE),
  end_time:   z.string().regex(TIME_RE),
  points:     z.coerce.number().min(0).max(100).default(1),
})
const ShiftCreate = ShiftBody.extend(Dated)
const ShiftPatch = ShiftBody.partial().extend({ is_active: z.boolean().optional(), ...Dated })

const RoleBody = z.object({
  name:              z.string().trim().min(1).max(100),
  points_multiplier: z.coerce.number().min(0).max(100).default(1),
})
const RolePatch = RoleBody.partial().extend({ is_active: z.boolean().optional(), ...Dated })

const PotBody = z.object({
  name:           z.string().trim().min(1).max(100),
  distribution:   z.enum(['house', 'points', 'manual']).default('points'),
  // How it is paid out (migration 143): cash or bank, to each person's
  // share or to the people picked for the week.
  payout_method:  z.enum(['cash', 'bank']).default('cash'),
  payout_to:      z.enum(['shares', 'people']).default('shares'),
  // Applied in this order, each on what is left after the ones before it.
  surcharges: z.array(z.object({
    name: z.string().trim().max(60).nullable().optional(),
    pct:  z.coerce.number().min(0).max(100),
  })).max(10).optional(),
})
// source_ids: every Cash Recon SC source feeding the pot (a source feeds at
// most one pot, so listing it here moves it from any other).
const SourceIds = z.array(UUID).max(500).optional()
const PotCreate = PotBody.extend({ source_ids: SourceIds, ...Dated })
const PotPatch = PotBody.partial().extend({ is_active: z.boolean().optional(), source_ids: SourceIds, ...Dated })
const LineBody = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(['amount', 'percent']).default('amount'),
})
const LinePatch = z.object({
  name:      z.string().trim().min(1).max(100).optional(),
  kind:      z.enum(['amount', 'percent']).optional(),
  is_active: z.boolean().optional(),
})
const AmountRow = key => z.object({ [key]: UUID, amount: Money.nullable() })

export const StaffBody = z.object({
  name:         z.string().trim().min(1).max(200),
  role_id:      UUID.nullable().optional(),
  pay_type:     z.enum(['hourly', 'fixed']).default('fixed'),
  pay_basis:    z.enum(['week', 'day', 'shift']).default('week'),
  default_rate: Money.nullable().optional(),
  pay_method:   z.enum(['cash', 'bank', 'split']).default('cash'),
  bank_amount:  Money.nullable().optional(),
  is_active:    z.boolean().optional(),
  shift_rates:  z.array(z.object({ shift_id: UUID, rate: Money })).optional(),
  // The group's own fields (migration 285), checked against their definitions.
  custom:       CustomInput.optional(),
})
// StaffBody is the Add staff form's too (forms/rota.js): the dated fields
// are the PATCH's alone.
const StaffPatch = StaffBody.partial().extend(Dated)

const LeavingBody = z.object({
  left_on: Day.nullable(),
  note:    z.string().trim().max(500).nullable().optional(),
  dry_run: z.boolean().default(false),
})
const OffPeriodBody = z.object({
  from_date: Day,
  to_date:   Day,
  note:      z.string().trim().max(200).nullable().optional(),
  dry_run:   z.boolean().default(false),
})
const MAX_OFF_DAYS = 731

// Working, or a kind of time off (migration 129). See rotaCalc.js for pay rules.
const ENTRY_STATUSES = ['on', 'sick', 'pto', 'uto', 'abs']

const EntryBody = z.object({
  staff_id:   UUID,
  work_date:  z.string().regex(DATE_RE),
  shift_id:   UUID.nullable().optional(),
  start_time: z.string().regex(TIME_RE).nullable().optional(),
  end_time:   z.string().regex(TIME_RE).nullable().optional(),
  status:     z.enum(ENTRY_STATUSES).default('on'),
}).refine(e => (e.shift_id ? !e.start_time && !e.end_time : !!e.start_time && !!e.end_time), {
  message: 'An entry is either a shift (shift_id) or a period (start_time and end_time)',
})

// ── helpers ──────────────────────────────────────────────────

function mondayOf(dateStr) {
  if (!DATE_RE.test(dateStr)) throw httpError(400, `Invalid date: ${dateStr}`)
  const d = new Date(dateStr + 'T00:00:00Z')
  if (isNaN(d)) throw httpError(400, `Invalid date: ${dateStr}`)
  const day = d.getUTCDay()
  d.setUTCDate(d.getUTCDate() + (day === 0 ? -6 : 1 - day))
  return d.toISOString().slice(0, 10)
}

const dayLabel = d => new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
  .format(new Date(d + 'T12:00:00Z'))

async function assertVenue(tx, tenantId, venueId) {
  const [v] = await tx`SELECT id FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
}

async function assertRole(tx, tenantId, roleId) {
  if (!roleId) return
  const [r] = await tx`SELECT id FROM staff_roles WHERE id = ${roleId} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Role not found')
}

async function assertPot(tx, tenantId, potId) {
  if (!UUID.safeParse(potId).success) throw httpError(404, 'Tip pot not found')
  const [p] = await tx`SELECT id, name FROM tip_pots WHERE id = ${potId} AND tenant_id = ${tenantId}`
  if (!p) throw httpError(404, 'Tip pot not found')
  return p
}

async function ownShift(tx, tenantId, shiftId) {
  if (!UUID.safeParse(shiftId).success) throw httpError(404, 'Shift not found')
  const [s] = await tx`SELECT id, name FROM rota_shifts WHERE id = ${shiftId} AND tenant_id = ${tenantId}`
  if (!s) throw httpError(404, 'Shift not found')
  return s
}

async function ownRole(tx, tenantId, roleId) {
  if (!UUID.safeParse(roleId).success) throw httpError(404, 'Role not found')
  const [r] = await tx`SELECT id, name FROM staff_roles WHERE id = ${roleId} AND tenant_id = ${tenantId}`
  if (!r) throw httpError(404, 'Role not found')
  return r
}

/** Every one of these SC sources is the tenant's, or 400. */
async function assertSources(tx, tenantId, ids) {
  const unique = [...new Set(ids)]
  if (!unique.length) return unique
  const ok = await tx`SELECT id FROM cash_sc_sources WHERE tenant_id = ${tenantId} AND id = ANY(${unique}::uuid[])`
  if (ok.length !== unique.length) throw httpError(400, 'Unknown service charge source')
  return unique
}

/** A tip pot line of the tenant's, or 404. */
async function ownLine(tx, tenantId, lineId) {
  if (!UUID.safeParse(lineId).success) throw httpError(404, 'Line not found')
  const [l] = await tx`SELECT id, name, kind FROM tip_pot_lines WHERE id = ${lineId} AND tenant_id = ${tenantId}`
  if (!l) throw httpError(404, 'Line not found')
  return l
}

/** Has any week an amount on this line? */
async function lineHasAmounts(tx, tenantId, lineId) {
  const [{ has }] = await tx`
    SELECT EXISTS (SELECT 1 FROM rota_week_pot_lines WHERE tenant_id = ${tenantId} AND line_id = ${lineId}) AS has
  `
  return has
}

const defined = o => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

// Body fields that are rules by week (migration 342), and their rule names.
const SHIFT_RULES = [['points', 'shift.points'], ['start_time', 'shift.start_time'], ['end_time', 'shift.end_time'], ['is_active', 'shift.active']]
const POT_RULES = [['distribution', 'pot.distribution'], ['surcharges', 'pot.surcharges'], ['payout_method', 'pot.payout_method'],
  ['payout_to', 'pot.payout_to'], ['is_active', 'pot.active']]
const STAFF_RULES = [['role_id', 'staff.role_id'], ['pay_type', 'staff.pay_type'], ['pay_basis', 'staff.pay_basis'],
  ['default_rate', 'staff.default_rate'], ['pay_method', 'staff.pay_method'], ['bank_amount', 'staff.bank_amount']]

/** The changes a body makes to rules by week: one per field it gives. */
const ruleChanges = (body, list, subj) =>
  list.filter(([k]) => body[k] !== undefined).map(([k, rule]) => ({ rule, subj, value: body[k] }))

// A dry run of a write that makes rows: done in a savepoint that is then
// rolled back, so its impact is exactly what the write would do.
const DRY_RUN = Symbol('dry run')
async function dryRunIn(tx, dryRun, fn) {
  if (!dryRun) return fn(tx)
  let out
  try {
    await tx.savepoint(async sp => { out = await fn(sp); throw DRY_RUN })
  } catch (err) {
    if (err !== DRY_RUN) throw err
  }
  return out
}

/** Two impacts' past_weeks as one: a venue in both spans both. */
function mergePastWeeks(a, b) {
  const out = new Map(a.map(p => [p.venue_id, { ...p }]))
  for (const p of b) {
    const q = out.get(p.venue_id)
    if (!q) { out.set(p.venue_id, { ...p }); continue }
    q.from = p.from < q.from ? p.from : q.from
    q.to = p.to > q.to ? p.to : q.to
    q.weeks = Math.max(q.weeks, p.weeks)
  }
  return [...out.values()].sort((x, y) => x.venue_name.localeCompare(y.venue_name) || (x.venue_id < y.venue_id ? -1 : 1))
}

/**
 * A shift or tip pot just made, on the rota from a week (migration 342):
 * off before it, on from it (rule shift.active / pot.active), unless the
 * rota holds nothing before that week (then every week, and no rows). The
 * impact, as setRules() gives it.
 */
async function datedCreate(tx, req, rule, subj, fromWeek) {
  const week = await fromWeekFor(tx, req.tenantId, fromWeek)
  if (week.from !== 'start') {
    const by = whoDid(req)
    await insertChange(tx, req.tenantId, rule, subj, '', false, by)
    await insertChange(tx, req.tenantId, rule, subj, week.from, true, by)
  }
  return {
    from_week: week.from_week, every_week: week.every_week, this_week: week.this_week,
    changes: [{ rule, subj, from: week.from === 'start' ? null : false, to: true, kept: week.from === 'start' ? null : false }],
    replaces: [],
    ...(await ruleImpact(tx, req.tenantId, week, { planned: [{ rule, subj }] })),
  }
}

/**
 * A shift or pot's On (rule shift.active / pot.active) for a delete's
 * switch-off: already_off, whether there is nothing to do from the week
 * picked (the impact plans no change at all: it is off in every week from
 * then to this week, and for a pot no source feeds it in any of them), and
 * off_from, when its On has no change planned, the week it went off and has
 * stayed off since (null when it is off in every week, or its On changes).
 * A pot off from the week picked whose sources still feed it in some week
 * from then plans their source.pot changes: already_off false, off_from set.
 */
async function offState(tx, tenantId, rule, id, impact) {
  if (impact.changes.some(c => c.rule === rule)) return { already_off: false, off_from: null }
  const col = rule === 'shift.active' ? 'shift_id' : 'pot_id'
  const rows = await tx`
    SELECT from_week::text AS from_week, value FROM rota_rule_changes
     WHERE tenant_id = ${tenantId} AND rule = ${rule} AND ${tx(col)} = ${id}
     ORDER BY rota_rule_changes.from_week
  `
  let since = null
  for (const r of rows) {
    if (r.from_week !== '-infinity' && r.from_week > impact.this_week) break
    if (r.value === false) since ??= r.from_week
    else since = null
  }
  return { already_off: impact.changes.length === 0, off_from: since === '-infinity' ? null : since }
}

/**
 * The venue weeks from `start` ('' = every week) in which switching a pot
 * off would leave it paying out more than it holds: shares of it typed by
 * hand (an amount other than 0, the pot shared by hand that week), and
 * service charge of a source at that venue that week which the switch-off
 * takes out of it (the source feeds the pot that week now, and not after
 * withoutPot()). Money lines need no such check: they are money the pot
 * holds, so a points pot shares them and a pot shared by hand pays what is
 * typed. [{ venue_id, venue, monday }], by venue name and week.
 */
async function typedShareWeeks(tx, tenantId, pot, sourceIds, start, on) {
  if (!sourceIds.length) return []
  const from = start || '-infinity'
  const typed = await tx`
    SELECT DISTINCT m.venue_id, v.name AS venue, m.week_start::text AS monday
      FROM rota_week_pot_manual m
      JOIN venues v ON v.id = m.venue_id AND v.tenant_id = m.tenant_id
     WHERE m.tenant_id = ${tenantId} AND m.pot_id = ${pot.id} AND m.amount <> 0
       AND m.week_start >= ${from}::text::date
     ORDER BY v.name, m.venue_id, monday
  `
  if (!typed.length) return []
  const [sources, rows, money, [live]] = await Promise.all([
    tx`SELECT id, venue_id, tip_pot_id FROM cash_sc_sources WHERE tenant_id = ${tenantId} AND id = ANY(${sourceIds}::uuid[])`,
    tx`SELECT id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week::text AS from_week, value
         FROM rota_rule_changes
        WHERE tenant_id = ${tenantId}
          AND ((rule = 'source.pot' AND source_id = ANY(${sourceIds}::uuid[])) OR (rule = 'pot.distribution' AND pot_id = ${pot.id}))
        ORDER BY rota_rule_changes.from_week, id`,
    tx`SELECT e.source_id, (r.report_date - (EXTRACT(ISODOW FROM r.report_date)::int - 1))::date::text AS monday
         FROM cash_sc_entries e
         JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = e.tenant_id
         JOIN cash_sc_sources s ON s.id = e.source_id AND s.tenant_id = e.tenant_id AND s.venue_id = r.venue_id
        WHERE e.tenant_id = ${tenantId} AND e.source_id = ANY(${sourceIds}::uuid[]) AND r.report_date >= ${from}::text::date
        GROUP BY 1, 2 HAVING SUM(e.amount) <> 0`,
    tx`SELECT distribution FROM tip_pots WHERE id = ${pot.id} AND tenant_id = ${tenantId}`,
  ])
  const tl = timelines(rows)
  const sharing = tl.get('pot.distribution|' + subjectKey({ pot_id: pot.id }))
  const paid = new Set(money.map(m => m.source_id + '|' + m.monday))
  const fed = sources.map(s => {
    const list = tl.get('source.pot|' + subjectKey({ source_id: s.id })) ?? []
    const full = list.length ? list : [{ from: '', value: s.tip_pot_id }]
    return { ...s, full, next: withoutPot(pot.id, { on })(full, start) }
  })
  return typed
    .filter(t => valueIn(sharing, t.monday, live.distribution) === 'manual' && fed.some(s =>
      s.venue_id === t.venue_id && paid.has(s.id + '|' + t.monday)
      && valueIn(s.full, t.monday) === pot.id && valueIn(s.next, t.monday) !== pot.id))
    .map(t => ({ venue_id: t.venue_id, venue: t.venue, monday: t.monday }))
}

/**
 * Why a switch-off is refused (typedShareWeeks()), in plain words, with the
 * way out that can be taken. Whether a week refuses doesn't depend on the
 * week picked (only weeks from it count), so the week after the latest one
 * typed can be picked; when that is after this week (a share typed this
 * week), no week can be, and only clearing the shares helps.
 */
function typedShareText(pot, typed, thisWeek) {
  const and = list => (list.length > 1 ? list.slice(0, -1).join(', ') + ' and ' + list.at(-1) : list[0])
  const byVenue = new Map()
  for (const t of typed) byVenue.set(t.venue, [...(byVenue.get(t.venue) ?? []), t.monday])
  const where = [...byVenue].map(([venue, weeks]) => and(weeks.map(wcText)) + ' at ' + venue)
  const last = typed.map(t => t.monday).sort().at(-1)
  return `${pot.name} has shares typed by hand in ${where.join('; ')}. ` + (last >= thisWeek
    ? 'Clear those shares on the Rota page first, then switch it off.'
    : `Switch it off from ${wcText(addDays(last, 7))} or later, or clear those shares on the Rota page first.`)
}

/**
 * Changes of rules by week as the setup pages list them, oldest first per
 * field, newest first overall: [{ id, rule, shift_id, role_id, staff_id,
 * pot_id, source_id, from_week, value, before, changed_by, changed_at }],
 * before = the value of the field's row before it ('-infinity' rows have
 * none). Without staffIds the group-wide rules (never a person's: /setup
 * needs only Staff view, and those rows hold pay); with them, those
 * people's role and pay.
 */
async function ruleChangeRows(tx, tenantId, { staffIds = null } = {}) {
  if (staffIds && !staffIds.length) return []
  const rows = await tx`
    SELECT id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week::text AS from_week, value,
           changed_by, changed_at
      FROM rota_rule_changes
     WHERE tenant_id = ${tenantId}
       AND ${staffIds ? tx`rule LIKE 'staff.%' AND staff_id = ANY(${staffIds}::uuid[])` : tx`rule NOT LIKE 'staff.%'`}
     ORDER BY rota_rule_changes.from_week, rule, id
  `
  const last = new Map()
  return rows.map(r => {
    const key = r.rule + '|' + subjectKey(r)
    const before = last.has(key) ? last.get(key) : null
    last.set(key, r.value)
    return { ...r, before }
  }).reverse()
}

/** Why a shift can't be ticked in the week of `monday` (it isn't on the rota that week). */
async function shiftOffText(tx, tenantId, shift, monday) {
  const rows = await tx`
    SELECT from_week::text AS from_week, value FROM rota_rule_changes
     WHERE tenant_id = ${tenantId} AND rule = 'shift.active' AND shift_id = ${shift.id}
     ORDER BY rota_rule_changes.from_week
  `
  const later = rows.find(r => r.from_week !== '-infinity' && r.from_week > monday && r.value === true)
  if (later) return `${shift.name} is on the rota from ${wcText(later.from_week)} (Rota setup)`
  const since = rows.filter(r => r.from_week !== '-infinity' && r.from_week <= monday && r.value === false).pop()
  return since
    ? `${shift.name} is off the rota from ${wcText(since.from_week)} (Rota setup)`
    : `${shift.name} is switched off (Rota setup)`
}

/** Staff with role + per-shift rates; `alsoIds` keeps inactive staff that have rota entries.
 *  `withPeriods` adds each person's off-rota periods (Staff page). */
async function loadStaff(tx, tenantId, venueId, { activeOnly = false, alsoIds = [], withPeriods = false } = {}) {
  const also = new Set(alsoIds)
  const rows = (await loadVenueStaff(tx, tenantId, [venueId]))
    .filter(s => !activeOnly || s.is_active || also.has(s.id))
    .map(({ venue_id, ...s }) => s)
  if (!rows.length || !withPeriods) return rows
  const periods = {}
  const list = await tx`
    SELECT id, staff_id, from_date::text AS from_date, to_date::text AS to_date, note
      FROM staff_rota_off
     WHERE tenant_id = ${tenantId} AND staff_id = ANY(${rows.map(r => r.id)}::uuid[])
     ORDER BY from_date
  `
  for (const p of list) (periods[p.staff_id] ??= []).push({ id: p.id, from_date: p.from_date, to_date: p.to_date, note: p.note })
  // The group's own fields (migration 285), for the Staff page.
  const custom = Object.fromEntries((await tx`
    SELECT id, custom FROM cash_staff WHERE tenant_id = ${tenantId} AND id = ANY(${rows.map(r => r.id)}::uuid[])`).map(r => [r.id, r.custom]))
  return rows.map(r => ({ ...r, off_periods: periods[r.id] ?? [], custom: custom[r.id] ?? {} }))
}

/** A staff member of this venue, or 404. */
async function ownStaff(tx, tenantId, venueId, staffId) {
  if (!UUID.safeParse(staffId).success) throw httpError(404, 'Staff member not found')
  const [s] = await tx`
    SELECT id, name, left_on::text AS left_on FROM cash_staff
     WHERE id = ${staffId} AND tenant_id = ${tenantId} AND venue_id = ${venueId}
  `
  if (!s) throw httpError(404, 'Staff member not found')
  return s
}

/** Staff ids taken off this venue week (migration 155). */
async function loadRemoved(tx, tenantId, venueId, monday) {
  const rows = await tx`
    SELECT staff_id FROM rota_week_staff
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND week_start = ${monday}::date AND removed
  `
  return rows.map(r => r.staff_id)
}

// The pay payload covers two permissions: `rota_pay` (hours and pay) and
// `rota_tips` (pots, points, shares, moves). Strip whichever the caller
// can't view, so a role can be given one without the other.
export const PAY_ROW_FIELDS = ['pay_type', 'pay_basis', 'computed_pay', 'pay_override', 'pay', 'base_pay', 'adjustments',
  'extra_pay', 'deductions', 'advance', 'advance_repay', 'carried_owed', 'pay_shortfall',
  'pay_method', 'bank_pay', 'cash_pay']
export const TIP_ROW_FIELDS = ['base_points', 'points_adjustment', 'points_nudge', 'tip_adjustment', 'tip_unallocated', 'points',
  'pot_shares', 'pot_shares_exact', 'tip_share', 'tip_share_from_pots', 'tip_balance', 'tip_cash', 'tip_bank']
export const TIP_TOTAL_FIELDS = ['points', 'tips_gross', 'surcharges', 'tips_in', 'tips_shared',
  'kept_by_house', 'tips_added', 'tips_taken_out', 'tips_unallocated', 'tips_bank', 'tips_cash', 'tips_handed_on',
  'tips_carried_in', 'points_unallocated', 'tips_unallocated_points', 'tips_carry_out',
  // What stays in the cash or bank after paying out, and its reasons (RR2).
  'tips_cash_in', 'tips_bank_in', 'tips_cash_left', 'tips_bank_left', 'tips_left_over', 'tips_paid_over',
  'tips_not_shared', 'tips_typed_over', 'tips_set_aside', 'tips_floored']

export function redactWeek(week, { pay, tips }) {
  const out = { ...week, access: { pay, tips } }
  const seePay = pay !== 'none'
  const seeTips = tips !== 'none'
  out.rows = week.rows.map(r => {
    const row = { ...r }
    if (!seePay) for (const f of PAY_ROW_FIELDS) delete row[f]
    if (!seeTips) for (const f of TIP_ROW_FIELDS) delete row[f]
    return row
  })
  out.totals = { ...week.totals }
  if (!seePay) { delete out.totals.pay; delete out.totals.pay_bank; delete out.totals.pay_cash }
  if (!seeTips) {
    for (const f of TIP_TOTAL_FIELDS) delete out.totals[f]
    out.pots = []
    out.moves = []
    out.tip_rounding = null
    out.tip_settled_in = null
    delete out.no_pots
  }
  return out
}

/**
 * With no pot on a week's pay (buildWeek() keeps the pots on that week and
 * any holding money, so none means every pot is off that week and holds
 * nothing): { pots, sc_total }. pots: how many tip pots the group has (0:
 * none set up yet); sc_total: the venue's service charge and tips entered
 * in Cash Recon that week, which then feeds no pot. The Rota page's Tips
 * panel says which.
 */
async function noPotsWeek(tx, tenantId, venueId, monday) {
  const [row] = await tx`
    SELECT (SELECT COUNT(*) FROM tip_pots WHERE tenant_id = ${tenantId})::int AS pots,
           COALESCE((SELECT SUM(e.amount)
                       FROM cash_sc_entries e
                       JOIN cash_sc_sources s ON s.id = e.source_id AND s.tenant_id = ${tenantId} AND s.venue_id = ${venueId}
                       JOIN cash_daily_reports r ON r.id = e.report_id AND r.tenant_id = ${tenantId}
                      WHERE e.tenant_id = ${tenantId} AND r.venue_id = ${venueId}
                        AND r.report_date BETWEEN ${monday}::date AND ${monday}::date + 6), 0)::float8 AS sc_total
  `
  return row
}

async function weekFor(req, tx, monday) {
  const [pay, tips] = await Promise.all([permissionLevel(req, 'rota_pay'), permissionLevel(req, 'rota_tips')])
  const week = await computeWeek(tx, req.tenantId, req.params.venueId, monday)
  if (!week.pots.length && tips !== 'none') week.no_pots = await noPotsWeek(tx, req.tenantId, req.params.venueId, monday)
  return redactWeek(week, { pay, tips })
}

async function ensureWeekStaff(tx, tenantId, venueId, monday, staffId) {
  await tx`
    INSERT INTO rota_week_staff (tenant_id, venue_id, week_start, staff_id)
    VALUES (${tenantId}, ${venueId}, ${monday}::date, ${staffId})
    ON CONFLICT (venue_id, week_start, staff_id) DO NOTHING
  `
}

async function reorder(tx, table, tenantId, ids, extraWhere) {
  for (let i = 0; i < ids.length; i++) {
    await tx`
      UPDATE ${tx(table)} SET sort_order = ${i}
       WHERE id = ${ids[i]} AND tenant_id = ${tenantId} ${extraWhere ?? tx``}
    `
  }
}

/**
 * A person's whole shift_rates list as staff.shift_rate changes: their own
 * rates from the week, part of their pay (RULE_GROUPS), so a shift_rates
 * body is a change to the pay. Each listed shift of the group's at its
 * rate, and each shift they hold a rate for now or have changes of that the
 * list leaves out at null (no own rate). setRules() writes only what moves
 * some week (a rate the week already has and keeps is no change), and sets
 * the rest of the pay (pay type, paid per, rate) from the week with it.
 */
async function shiftRateChanges(tx, tenantId, staffId, rates) {
  const listed = new Map(rates.map(r => [r.shift_id, r.rate]))
  const valid = listed.size
    ? await tx`SELECT id FROM rota_shifts WHERE tenant_id = ${tenantId} AND id = ANY(${[...listed.keys()]}::uuid[])`
    : []
  const ok = new Set(valid.map(v => v.id))
  const held = await tx`
    SELECT shift_id FROM staff_shift_rates WHERE tenant_id = ${tenantId} AND staff_id = ${staffId}
    UNION SELECT shift_id FROM rota_rule_changes
     WHERE tenant_id = ${tenantId} AND rule = 'staff.shift_rate' AND staff_id = ${staffId}
  `
  const change = (shiftId, value) => ({ rule: 'staff.shift_rate', subj: { staff_id: staffId, shift_id: shiftId }, value })
  return [
    ...[...ok].map(id => change(id, listed.get(id))),
    ...[...new Set(held.map(r => r.shift_id))].filter(id => !ok.has(id)).sort().map(id => change(id, null)),
  ]
}

async function replaceShiftRates(tx, tenantId, staffId, rates) {
  await tx`DELETE FROM staff_shift_rates WHERE staff_id = ${staffId} AND tenant_id = ${tenantId}`
  if (rates.length) {
    const valid = await tx`
      SELECT id FROM rota_shifts WHERE tenant_id = ${tenantId} AND id = ANY(${rates.map(r => r.shift_id)}::uuid[])
    `
    const ok = new Set(valid.map(v => v.id))
    const rows = rates.filter(r => ok.has(r.shift_id))
      .map(r => ({ tenant_id: tenantId, staff_id: staffId, shift_id: r.shift_id, rate: r.rate }))
    if (rows.length) await tx`INSERT INTO staff_shift_rates ${tx(rows)}`
  }
}

// ── routes ───────────────────────────────────────────────────

export default async function rotaRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // ── Setup ──────────────────────────────────────────────────

  // The rules as set up this week, and the group-wide rules' changes by week.
  // Each pot line says whether any week has an amount on it (has_amounts):
  // such a line is switched off rather than deleted, and keeps its kind.
  // this_week is the Monday a change with no week starts from (the first
  // venue's time zone, as fromWeekFor() takes it for the group's rules).
  app.get('/setup', { preHandler: requirePermission('staff', 'view') }, async (req) => withTenant(req.tenantId, async tx => {
    const [settings, shifts, roles, pots, changes, filled, thisWeek] = await Promise.all([
      loadSettings(tx, req.tenantId), loadShifts(tx, req.tenantId), loadRoles(tx, req.tenantId),
      loadPots(tx, req.tenantId), ruleChangeRows(tx, req.tenantId),
      tx`SELECT DISTINCT line_id FROM rota_week_pot_lines WHERE tenant_id = ${req.tenantId}`,
      thisWeekFor(tx, req.tenantId),
    ])
    const hasAmounts = new Set(filled.map(r => r.line_id))
    return {
      settings, shifts, roles, changes, this_week: thisWeek,
      pots: pots.map(p => ({ ...p, lines: p.lines.map(l => ({ ...l, has_amounts: hasAmounts.has(l.id) })) })),
    }
  }))

  // mode, slot_minutes and hide_closed_* apply to every week; tip rounding
  // (tip_round_to, tip_round_mode) from a week.
  app.patch('/settings', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { from_week, dry_run, tip_round_to, tip_round_mode, ...rest } = SettingsBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const impact = await setRules(tx, req, ruleChanges({ tip_round_to, tip_round_mode }, [
        ['tip_round_to', 'tip_round_to'], ['tip_round_mode', 'tip_round_mode'],
      ], {}), { fromWeek: from_week, dryRun: dry_run })
      if (dry_run) return impact
      // After setRules, which writes the tip rounding columns itself.
      const next = { ...(await loadSettings(tx, req.tenantId)), ...defined(rest) }
      const [row] = await tx`
        INSERT INTO rota_settings (tenant_id, mode, slot_minutes, hide_closed_on_rota, hide_closed_on_print)
        VALUES (${req.tenantId}, ${next.mode}, ${next.slot_minutes}, ${next.hide_closed_on_rota}, ${next.hide_closed_on_print})
        ON CONFLICT (tenant_id) DO UPDATE
          SET mode = EXCLUDED.mode, slot_minutes = EXCLUDED.slot_minutes,
              hide_closed_on_rota = EXCLUDED.hide_closed_on_rota,
              hide_closed_on_print = EXCLUDED.hide_closed_on_print,
              updated_at = now()
        RETURNING mode, slot_minutes, tip_round_to::float8 AS tip_round_to, tip_round_mode,
                  hide_closed_on_rota, hide_closed_on_print
      `
      return { ...row, ...impact }
    })
  })

  // Shifts. A new shift is on the rota from its week (from_week).
  app.post('/shifts', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { from_week, dry_run, ...b } = ShiftCreate.parse(req.body)
    if (b.start_time.slice(0, 5) === b.end_time.slice(0, 5)) throw httpError(400, 'A shift must have a length')
    const out = await withTenant(req.tenantId, tx => dryRunIn(tx, dry_run, async t => {
      const [{ n }] = await t`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM rota_shifts WHERE tenant_id = ${req.tenantId}`
      const [row] = await t`
        INSERT INTO rota_shifts (tenant_id, name, start_time, end_time, points, sort_order)
        VALUES (${req.tenantId}, ${b.name}, ${b.start_time}, ${b.end_time}, ${b.points}, ${n})
        RETURNING id
      `
      return { id: row.id, ...(await datedCreate(t, req, 'shift.active', { shift_id: row.id }, from_week)) }
    }))
    return dry_run ? { ...out, id: null } : out
  })

  app.put('/shifts/reorder', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { ids } = z.object({ ids: z.array(UUID) }).parse(req.body)
    await withTenant(req.tenantId, tx => reorder(tx, 'rota_shifts', req.tenantId, ids))
    return { ok: true }
  })

  // name applies to every week; points, times and is_active from a week.
  app.patch('/shifts/:id', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { name, from_week, dry_run, ...dated } = ShiftPatch.parse(req.body)
    if (name === undefined && !Object.values(dated).some(v => v !== undefined)) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      const shift = await ownShift(tx, req.tenantId, req.params.id)
      const impact = await setRules(tx, req, ruleChanges(dated, SHIFT_RULES, { shift_id: shift.id }),
        { fromWeek: from_week, dryRun: dry_run })
      if (!dry_run && name !== undefined) {
        await tx`UPDATE rota_shifts SET name = ${name} WHERE id = ${shift.id} AND tenant_id = ${req.tenantId}`
      }
      return { id: shift.id, ...impact }
    })
  })

  // A shift used on a rota is switched off from the week (from_week), so
  // earlier weeks keep it and their pay: used = ticked on any week, or an
  // hourly period in a week it was on (every period is split by the shifts
  // on its week; a shift off that week splits none: rotaCalc's
  // entryPieces()). Its own changes by week (On, points, times) are not use:
  // a shift nobody worked changed no figure, and its rows go with it (ON
  // DELETE CASCADE). So a shift made this week, or one off in every week
  // with periods, is deleted. ?dry_run=true says which, and the impact; a
  // switch-off says what it found (used: 'rota'), whether there is nothing
  // to do from the week picked (already_off) and the week it went off
  // (off_from, null when it is off in every week).
  app.delete('/shifts/:id', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    const q = DatedQuery.parse(req.query ?? {})
    const out = await withTenant(req.tenantId, async tx => {
      const shift = await ownShift(tx, req.tenantId, req.params.id)
      const [{ ticked }] = await tx`
        SELECT EXISTS (SELECT 1 FROM rota_entries WHERE tenant_id = ${req.tenantId} AND shift_id = ${shift.id}) AS ticked
      `
      let used = ticked
      if (!used) {
        // The weeks with an hourly period, against the shift's On by week
        // (its rows, else the live column in every week).
        const [periods, rows, [live]] = await Promise.all([
          tx`SELECT DISTINCT (work_date - (EXTRACT(ISODOW FROM work_date)::int - 1))::date::text AS monday
               FROM rota_entries WHERE tenant_id = ${req.tenantId} AND shift_id IS NULL`,
          tx`SELECT id, rule, shift_id, role_id, staff_id, pot_id, source_id, from_week::text AS from_week, value
               FROM rota_rule_changes WHERE tenant_id = ${req.tenantId} AND rule = 'shift.active' AND shift_id = ${shift.id}`,
          tx`SELECT is_active FROM rota_shifts WHERE id = ${shift.id} AND tenant_id = ${req.tenantId}`,
        ])
        const on = timelines(rows).get('shift.active|' + subjectKey({ shift_id: shift.id }))
        used = periods.some(p => valueIn(on, p.monday, live.is_active) !== false)
      }
      if (!used) {
        if (!q.dry_run) await tx`DELETE FROM rota_shifts WHERE id = ${shift.id} AND tenant_id = ${req.tenantId}`
        return { action: 'delete' }
      }
      const impact = await setRules(tx, req, [{ rule: 'shift.active', subj: { shift_id: shift.id }, value: false }],
        { fromWeek: q.from_week, dryRun: q.dry_run })
      return { action: 'switch_off', used: 'rota', ...impact, ...(await offState(tx, req.tenantId, 'shift.active', shift.id, impact)) }
    })
    return q.dry_run ? out : reply.code(204).send()
  })

  // Roles
  app.post('/roles', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = RoleBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM staff_roles WHERE tenant_id = ${req.tenantId}`
      return tx`
        INSERT INTO staff_roles (tenant_id, name, points_multiplier, sort_order)
        VALUES (${req.tenantId}, ${b.name}, ${b.points_multiplier}, ${n})
        RETURNING id
      `
    })
    return row
  })

  app.put('/roles/reorder', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { ids } = z.object({ ids: z.array(UUID) }).parse(req.body)
    await withTenant(req.tenantId, tx => reorder(tx, 'staff_roles', req.tenantId, ids))
    return { ok: true }
  })

  // name and is_active (a picker flag) apply to every week; the points
  // multiplier from a week.
  app.patch('/roles/:id', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { from_week, dry_run, points_multiplier, ...direct } = RolePatch.parse(req.body)
    const fields = Object.keys(defined(direct))
    if (!fields.length && points_multiplier === undefined) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      const role = await ownRole(tx, req.tenantId, req.params.id)
      const impact = await setRules(tx, req, ruleChanges({ points_multiplier }, [['points_multiplier', 'role.points_multiplier']], { role_id: role.id }),
        { fromWeek: from_week, dryRun: dry_run })
      if (!dry_run && fields.length) {
        await tx`UPDATE staff_roles SET ${tx(defined(direct), ...fields)} WHERE id = ${role.id} AND tenant_id = ${req.tenantId}`
      }
      return { id: role.id, ...impact }
    })
  })

  // Only a role nobody has, or had in an earlier week, can be deleted; one
  // in use is hidden by unticking Active (is_active), so past weeks keep it.
  app.delete('/roles/:id', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const role = await ownRole(tx, req.tenantId, req.params.id)
      const [{ held }] = await tx`
        SELECT EXISTS (SELECT 1 FROM cash_staff WHERE tenant_id = ${req.tenantId} AND role_id = ${role.id})
            OR EXISTS (SELECT 1 FROM rota_rule_changes
                        WHERE tenant_id = ${req.tenantId} AND rule = 'staff.role_id' AND value #>> '{}' = ${role.id}) AS held
      `
      if (held) throw httpError(422, "Someone has this job role, or had it in an earlier week, so it can't be deleted. Take its In use tick off instead.")
      await tx`DELETE FROM staff_roles WHERE id = ${role.id} AND tenant_id = ${req.tenantId}`
    })
    return reply.code(204).send()
  })

  // Tip pots
  app.get('/sc-sources', { preHandler: requirePermission('staff', 'view') }, async (req) =>
    withTenant(req.tenantId, tx => tx`
      SELECT s.id, s.name, s.type, s.is_active, s.tip_pot_id, s.venue_id, v.name AS venue_name
        FROM cash_sc_sources s
        JOIN venues v ON v.id = s.venue_id
       WHERE s.tenant_id = ${req.tenantId}
       ORDER BY v.name, s.sort_order, s.name
    `))

  // A new pot is on from its week (from_week), and the sources listed feed
  // it from that week, in one transaction.
  app.post('/pots', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { source_ids, from_week, dry_run, ...b } = PotCreate.parse(req.body)
    const out = await withTenant(req.tenantId, tx => dryRunIn(tx, dry_run, async t => {
      const sources = await assertSources(t, req.tenantId, source_ids ?? [])
      const [{ n }] = await t`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM tip_pots WHERE tenant_id = ${req.tenantId}`
      const [row] = await t`
        INSERT INTO tip_pots (tenant_id, name, distribution, payout_method, payout_to, surcharges, sort_order)
        VALUES (${req.tenantId}, ${b.name}, ${b.distribution}, ${b.payout_method}, ${b.payout_to},
                ${t.json(cleanSurcharges(b.surcharges))}, ${n})
        RETURNING id
      `
      const made = await datedCreate(t, req, 'pot.active', { pot_id: row.id }, from_week)
      const fed = await setRules(t, req, sources.map(id => ({ rule: 'source.pot', subj: { source_id: id }, value: row.id, derived: true })),
        { fromWeek: from_week })
      return {
        id: row.id, ...made,
        changes: [...made.changes, ...fed.changes], replaces: fed.replaces,
        past_weeks: mergePastWeeks(made.past_weeks, fed.past_weeks),
        wage_weeks: [], this_week_changes: made.this_week_changes || fed.this_week_changes,
      }
    }))
    return dry_run ? { ...out, id: null } : out
  })

  app.put('/pots/reorder', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { ids } = z.object({ ids: z.array(UUID) }).parse(req.body)
    await withTenant(req.tenantId, tx => reorder(tx, 'tip_pots', req.tenantId, ids))
    return { ok: true }
  })

  // name applies to every week; how the pot is shared and paid, is_active
  // and its sources (source_ids, the whole list: listed sources feed this
  // pot, its sources left out feed none) from a week.
  app.patch('/pots/:id', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { name, source_ids, from_week, dry_run, ...dated } = PotPatch.parse(req.body)
    if (name === undefined && source_ids === undefined && !Object.values(dated).some(v => v !== undefined)) {
      throw httpError(400, 'No fields to update')
    }
    return withTenant(req.tenantId, async tx => {
      const pot = await assertPot(tx, req.tenantId, req.params.id)
      const changes = ruleChanges(dated, POT_RULES, { pot_id: pot.id })
      if (source_ids) {
        // Only the sources the list moves: listed ones not feeding this pot
        // now, and ones feeding it that the list leaves out. A source the
        // list leaves as it is makes no change (its earlier weeks stay).
        const listed = new Set(await assertSources(tx, req.tenantId, source_ids))
        const live = await tx`
          SELECT id, tip_pot_id FROM cash_sc_sources
           WHERE tenant_id = ${req.tenantId} AND (tip_pot_id = ${pot.id} OR id = ANY(${[...listed]}::uuid[]))
        `
        changes.push(
          ...live.filter(s => listed.has(s.id) && s.tip_pot_id !== pot.id)
            .map(s => ({ rule: 'source.pot', subj: { source_id: s.id }, value: pot.id, derived: true })),
          ...live.filter(s => !listed.has(s.id) && s.tip_pot_id === pot.id)
            .map(s => ({ rule: 'source.pot', subj: { source_id: s.id }, value: null, derived: true })),
        )
      }
      const impact = await setRules(tx, req, changes, { fromWeek: from_week, dryRun: dry_run })
      if (!dry_run && name !== undefined) {
        await tx`UPDATE tip_pots SET name = ${name}, updated_at = now() WHERE id = ${pot.id} AND tenant_id = ${req.tenantId}`
      }
      return { id: pot.id, ...impact }
    })
  })

  // The bin deletes a pot only from this week (no from_week, this week's
  // Monday, or any week in a group with nothing on the rota before this
  // week, where every save is for every week), and only one that has never
  // held money (amounts on its lines, manual shares, payees) and that no
  // source fed before this week (a source.pot row naming it from before
  // this week, or a source feeding it through the live column with no rows,
  // which is every week: counted only when the rota holds something before
  // this week). Its own changes by week (On, sharing, payout), and the
  // source.pot rows its making wrote this week, are not use. From an earlier
  // week it is always switched off from that week, whatever it held: the
  // test reads money and source rows as they are now, and an earlier
  // switch-off has deleted the rows that ticked sources into the pot from
  // its week, so a pot judged never used from a past week may have shared
  // tips then, and a delete would lose those weeks (and trap the undo steps
  // of a switch-off, potSwitchSteps() in shared/tipPots.js: RR2 fix 3). A
  // switch-off keeps earlier weeks and their amounts. A pot off in a week
  // still collects that week's source money (buildWeek() keeps it), so
  // every source naming it is taken out of it from that week too
  // (withoutPot(): a source moved into it from then goes back to the pot it
  // fed before, unless that pot is off then too, one feeding it then feeds
  // no pot until its next change, a later move to another pot stays). A
  // switch-off has no Remove: the pot is switched on again in its editor
  // from that week, its sources ticked. A delete gives its sources back the
  // same way first, and its own rows go with it (ON DELETE CASCADE). A
  // switch-off that would take source money out of a week whose shares
  // were typed by hand leaves that week paying out more than the pot holds,
  // so it is refused (422; the dry run lists typed_weeks and says why in
  // blocked). ?dry_run=true says which: { action: 'delete', changes,
  // every_week } (each source given back; one going back to a pot that is
  // off from a later week has none_from, the week it feeds no pot from;
  // every_week: no earlier week to pick, so the bin deletes it from any),
  // or the switch-off's impact with what it found (used: 'money', 'source',
  // or 'none' from an earlier week for a pot this week's bin would delete),
  // typed_weeks and blocked, whether there is nothing to do from the week
  // picked (already_off) and, when its On is off from then already, since
  // when (off_from, null when it is off in every week).
  app.delete('/pots/:id', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    const q = DatedQuery.parse(req.query ?? {})
    const out = await withTenant(req.tenantId, async tx => {
      const pot = await assertPot(tx, req.tenantId, req.params.id)
      // This week, and whether the rota holds anything before it.
      const now = await fromWeekFor(tx, req.tenantId, null)
      const [{ money, source }] = await tx`
        SELECT EXISTS (SELECT 1 FROM rota_week_pot_lines wl
                         JOIN tip_pot_lines l ON l.id = wl.line_id AND l.tenant_id = wl.tenant_id
                        WHERE wl.tenant_id = ${req.tenantId} AND l.pot_id = ${pot.id})
            OR EXISTS (SELECT 1 FROM rota_week_pot_manual WHERE tenant_id = ${req.tenantId} AND pot_id = ${pot.id})
            OR EXISTS (SELECT 1 FROM rota_week_pot_payees WHERE tenant_id = ${req.tenantId} AND pot_id = ${pot.id}) AS money,
               ${now.every_week ? tx`false` : tx`EXISTS (SELECT 1 FROM cash_sc_sources s
                        WHERE s.tenant_id = ${req.tenantId} AND s.tip_pot_id = ${pot.id}
                          AND NOT EXISTS (SELECT 1 FROM rota_rule_changes h
                                           WHERE h.tenant_id = ${req.tenantId} AND h.rule = 'source.pot' AND h.source_id = s.id))`}
            OR EXISTS (SELECT 1 FROM rota_rule_changes
                        WHERE tenant_id = ${req.tenantId} AND rule = 'source.pot' AND value #>> '{}' = ${pot.id}
                          AND from_week < ${now.this_week}::text::date) AS source
      `
      // Every source naming the pot, now or in a week's row, taken out of
      // it; none falls back to a pot that is off (every pot's On).
      const named = await tx`
        SELECT s.id FROM cash_sc_sources s
         WHERE s.tenant_id = ${req.tenantId}
           AND (s.tip_pot_id = ${pot.id} OR EXISTS (SELECT 1 FROM rota_rule_changes h
                 WHERE h.tenant_id = ${req.tenantId} AND h.rule = 'source.pot' AND h.source_id = s.id
                   AND h.value #>> '{}' = ${pot.id}))
      `
      const on = await potsOn(tx, req.tenantId)
      const unhook = named.map(s => ({ rule: 'source.pot', subj: { source_id: s.id }, timeline: withoutPot(pot.id, { on }) }))
      // The week picked: a delete only from this week (above).
      const week = await fromWeekFor(tx, req.tenantId, q.from_week)
      const thisWeekBin = now.every_week || week.from_week === now.this_week
      if (thisWeekBin && !money && !source) {
        const given = await setRules(tx, req, unhook, { fromWeek: q.from_week, dryRun: q.dry_run })
        if (!q.dry_run) await tx`DELETE FROM tip_pots WHERE id = ${pot.id} AND tenant_id = ${req.tenantId}`
        return { action: 'delete', changes: given.changes, every_week: now.every_week }
      }
      // Shares typed by hand in a week the switch-off takes source money
      // out of: refused before anything is written.
      const typed = await typedShareWeeks(tx, req.tenantId, pot, named.map(s => s.id), week.from === 'start' ? '' : week.from, on)
      const blocked = typed.length ? typedShareText(pot, typed, week.this_week) : null
      if (blocked && !q.dry_run) throw httpError(422, blocked)
      const impact = await setRules(tx, req, [{ rule: 'pot.active', subj: { pot_id: pot.id }, value: false }, ...unhook],
        { fromWeek: q.from_week, dryRun: q.dry_run })
      return {
        action: 'switch_off', used: money ? 'money' : source ? 'source' : 'none', ...impact,
        ...(await offState(tx, req.tenantId, 'pot.active', pot.id, impact)),
        typed_weeks: typed, blocked,
      }
    })
    return q.dry_run ? out : reply.code(204).send()
  })

  app.post('/pots/:id/lines', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = LineBody.parse(req.body)
    const [row] = await withTenant(req.tenantId, async tx => {
      await assertPot(tx, req.tenantId, req.params.id)
      const [{ n }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM tip_pot_lines WHERE pot_id = ${req.params.id}`
      return tx`
        INSERT INTO tip_pot_lines (tenant_id, pot_id, name, kind, sort_order)
        VALUES (${req.tenantId}, ${req.params.id}, ${b.name}, ${b.kind}, ${n})
        RETURNING id
      `
    })
    return row
  })

  app.put('/pots/:id/lines/reorder', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { ids } = z.object({ ids: z.array(UUID) }).parse(req.body)
    await withTenant(req.tenantId, tx =>
      reorder(tx, 'tip_pot_lines', req.tenantId, ids, tx`AND pot_id = ${req.params.id}`))
    return { ok: true }
  })

  // Lines aren't rules by week: a line's kind is fixed once it has amounts
  // (they were entered as £ or as %), so past weeks never change with it.
  app.patch('/pot-lines/:id', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = LinePatch.parse(req.body)
    const fields = Object.keys(b).filter(k => b[k] !== undefined)
    if (!fields.length) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      const line = await ownLine(tx, req.tenantId, req.params.id)
      if (b.kind !== undefined && b.kind !== line.kind && await lineHasAmounts(tx, req.tenantId, line.id)) {
        throw httpError(422, `${line.name} already has amounts entered: add a new line instead`)
      }
      await tx`UPDATE tip_pot_lines SET ${tx(defined(b), ...fields)} WHERE id = ${line.id} AND tenant_id = ${req.tenantId}`
      return { id: line.id }
    })
  })

  // A line with amounts is switched off (kept for the weeks it has them);
  // one without is deleted.
  app.delete('/pot-lines/:id', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const line = await ownLine(tx, req.tenantId, req.params.id)
      if (await lineHasAmounts(tx, req.tenantId, line.id)) {
        await tx`UPDATE tip_pot_lines SET is_active = false WHERE id = ${line.id} AND tenant_id = ${req.tenantId}`
      } else {
        await tx`DELETE FROM tip_pot_lines WHERE id = ${line.id} AND tenant_id = ${req.tenantId}`
      }
    })
    return reply.code(204).send()
  })

  // Undo a change of a rule by week (migration 342): the weeks it covered
  // take the value before it. A change of a person's pay takes their whole
  // pay changed that week with it (pay type, paid per, rate, own rates). A
  // pot's On or Off can't be removed: it is switched back from the same week
  // with the bin or the pot editor, and the refusal says how
  // (potSwitchText()). ?dry_run=true (or dry_run in the body) changes
  // nothing and says what it would do (removeRuleChange()'s reply, each
  // change from the week it moves); a pot's On or Off, or one that would move
  // no week, says why in blocked and is refused (422). A person's change
  // needs the same permission.
  app.delete('/rule-changes/:changeId', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {}
    const q = RemoveQuery.parse({ ...(req.query ?? {}), ...('dry_run' in body ? { dry_run: body.dry_run } : {}) })
    return withTenant(req.tenantId, tx => removeRuleChange(tx, req, req.params.changeId, { dryRun: q.dry_run }))
  })

  // ── Staff ──────────────────────────────────────────────────

  // Each person with their changes of role and pay by week (changes, as
  // GET /setup gives the group's) and this week's Monday (this_week).
  app.get('/venues/:venueId/staff', { preHandler: requirePermission('staff', 'view') }, async (req) =>
    withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const staff = await loadStaff(tx, req.tenantId, req.params.venueId, { withPeriods: true })
      const changes = {}
      for (const c of await ruleChangeRows(tx, req.tenantId, { staffIds: staff.map(s => s.id) })) {
        (changes[c.staff_id] ??= []).push(c)
      }
      // this_week: the Monday a change with no week starts from, in the
      // venue's time zone (fromWeekFor()); on each person, as the reply is a list.
      const thisWeek = await thisWeekFor(tx, req.tenantId, req.params.venueId)
      return staff.map(s => ({ ...s, changes: changes[s.id] ?? [], this_week: thisWeek }))
    }))

  app.post('/venues/:venueId/staff', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = StaffBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await assertRole(tx, req.tenantId, b.role_id)
      const values = await customValues(tx, req.tenantId, 'staff.people', b.custom, { create: true })
      const [{ n }] = await tx`
        SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM cash_staff
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
      `
      const [row] = await tx`
        INSERT INTO cash_staff (tenant_id, venue_id, name, role_id, pay_type, pay_basis, default_rate,
                                pay_method, bank_amount, is_active, sort_order)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${b.name}, ${b.role_id ?? null}, ${b.pay_type}, ${b.pay_basis},
                ${b.default_rate ?? null}, ${b.pay_method}, ${b.pay_method === 'split' ? (b.bank_amount ?? null) : null},
                ${b.is_active ?? true}, ${n})
        RETURNING id
      `
      if (b.shift_rates) await replaceShiftRates(tx, req.tenantId, row.id, b.shift_rates)
      await writeCustom(tx, req.tenantId, 'staff.people', row.id, values)
      return row
    })
  })

  app.put('/venues/:venueId/staff/reorder', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { ids } = z.object({ ids: z.array(UUID) }).parse(req.body)
    await withTenant(req.tenantId, tx =>
      reorder(tx, 'cash_staff', req.tenantId, ids, tx`AND venue_id = ${req.params.venueId}`))
    return { ok: true }
  })

  // name, is_active and the group's own fields apply to every week. Role
  // and pay apply from a week (from_week, default this week): each field,
  // and each shift's own rate, is one change; pay type, paid per, rate and
  // own shift rates are one pay and move together (setRules() fills in the
  // ones not sent at their value that week, RULE_GROUPS), so a rate or an
  // own rate from an earlier week also replaces a later switch to fixed
  // pay and its own rates, listed in replaces. shift_rates is the whole
  // list of own rates from the week: a shift left out has no own rate from
  // then; shifts not the group's are dropped. dry_run says what would change.
  app.patch('/venues/:venueId/staff/:id', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const { shift_rates, custom, name, is_active, from_week, dry_run, ...dated } = StaffPatch.parse(req.body)
    if (name === undefined && is_active === undefined && !shift_rates && !custom
        && !Object.values(dated).some(v => v !== undefined)) throw httpError(400, 'No fields to update')
    return withTenant(req.tenantId, async tx => {
      const s = await ownStaff(tx, req.tenantId, req.params.venueId, req.params.id)
      await assertRole(tx, req.tenantId, dated.role_id)
      const changes = ruleChanges(dated, STAFF_RULES, { staff_id: s.id })
      if (shift_rates) changes.push(...await shiftRateChanges(tx, req.tenantId, s.id, shift_rates))
      const values = custom ? await customValues(tx, req.tenantId, 'staff.people', custom) : null
      const impact = await setRules(tx, req, changes, { fromWeek: from_week, dryRun: dry_run, venueId: req.params.venueId })
      if (!dry_run) {
        const direct = defined({ name, is_active })
        if (Object.keys(direct).length) {
          await tx`UPDATE cash_staff SET ${tx(direct, ...Object.keys(direct))} WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
        }
        if (values) await writeCustom(tx, req.tenantId, 'staff.people', s.id, values)
      }
      return { id: s.id, ...impact }
    })
  })

  // Staff with wages, rota history or tips in any week are switched off
  // rather than deleted: deleting them would take their part out of past
  // weeks (other people's tips with it).
  app.delete('/venues/:venueId/staff/:id', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const s = await ownStaff(tx, req.tenantId, req.params.venueId, req.params.id)
      const [{ used }] = await tx`
        SELECT EXISTS (SELECT 1 FROM cash_wage_entries WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_entries WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_week_staff WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_tip_moves WHERE tenant_id = ${req.tenantId} AND from_staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_tip_move_lines WHERE tenant_id = ${req.tenantId} AND to_staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_week_pot_manual WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id})
            OR EXISTS (SELECT 1 FROM rota_week_pot_payees WHERE tenant_id = ${req.tenantId} AND ${s.id} = ANY(staff_ids))
            OR EXISTS (SELECT 1 FROM rota_pay_adjustments WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id}) AS used
      `
      if (used) await tx`UPDATE cash_staff SET is_active = false WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
      else await tx`DELETE FROM cash_staff WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
    })
    return reply.code(204).send()
  })

  // Leaving (migration 164): left_on is the last working day. Their rota
  // entries after it come off the rota; dry_run says how many first. null
  // takes the date away (entries already taken off aren't put back).
  app.put('/venues/:venueId/staff/:id/leaving', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = LeavingBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const s = await ownStaff(tx, req.tenantId, req.params.venueId, req.params.id)
      if (b.left_on == null) {
        if (b.dry_run) return { entries: 0 }
        await tx`UPDATE cash_staff SET left_on = NULL, left_note = NULL WHERE id = ${s.id} AND tenant_id = ${req.tenantId}`
        return { left_on: null, removed_entries: 0 }
      }
      const [{ n }] = await tx`
        SELECT count(*)::int AS n FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id} AND work_date > ${b.left_on}::date
      `
      if (b.dry_run) return { entries: n }
      await tx`
        UPDATE cash_staff SET left_on = ${b.left_on}::date, left_note = ${b.note || null}
         WHERE id = ${s.id} AND tenant_id = ${req.tenantId}
      `
      await tx`
        DELETE FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id} AND work_date > ${b.left_on}::date
      `
      return { left_on: b.left_on, removed_entries: n }
    })
  })

  // Off-rota periods (migration 164): days the person isn't on the rota.
  // Adding one takes their rota entries in it off the rota (dry_run says how
  // many). Periods for one person don't overlap.
  app.post('/venues/:venueId/staff/:id/off-periods', { preHandler: requirePermission('staff', 'manage') }, async (req) => {
    const b = OffPeriodBody.parse(req.body)
    if (b.to_date < b.from_date) throw httpError(400, 'The end date is before the start date')
    const days = Math.round((new Date(b.to_date) - new Date(b.from_date)) / 86_400_000) + 1
    if (days > MAX_OFF_DAYS) throw httpError(400, 'Pick a period of two years or less')
    return withTenant(req.tenantId, async tx => {
      const s = await ownStaff(tx, req.tenantId, req.params.venueId, req.params.id)
      const [clash] = await tx`
        SELECT from_date::text AS from_date, to_date::text AS to_date FROM staff_rota_off
         WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id}
           AND from_date <= ${b.to_date}::date AND to_date >= ${b.from_date}::date
         LIMIT 1
      `
      if (clash) throw httpError(422, `${s.name} is already off the rota from ${dayLabel(clash.from_date)} to ${dayLabel(clash.to_date)}. Remove that period first, or pick dates outside it.`)
      const [{ n }] = await tx`
        SELECT count(*)::int AS n FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id}
           AND work_date BETWEEN ${b.from_date}::date AND ${b.to_date}::date
      `
      if (b.dry_run) return { entries: n }
      const [row] = await tx`
        INSERT INTO staff_rota_off (tenant_id, staff_id, from_date, to_date, note, created_by)
        VALUES (${req.tenantId}, ${s.id}, ${b.from_date}::date, ${b.to_date}::date, ${b.note || null}, ${req.user?.email ?? null})
        RETURNING id, from_date::text AS from_date, to_date::text AS to_date, note
      `
      await tx`
        DELETE FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND staff_id = ${s.id}
           AND work_date BETWEEN ${b.from_date}::date AND ${b.to_date}::date
      `
      return { ...row, removed_entries: n }
    })
  })

  app.delete('/venues/:venueId/staff/:id/off-periods/:periodId', { preHandler: requirePermission('staff', 'manage') }, async (req, reply) => {
    await withTenant(req.tenantId, async tx => {
      const s = await ownStaff(tx, req.tenantId, req.params.venueId, req.params.id)
      if (!UUID.safeParse(req.params.periodId).success) throw httpError(404, 'Period not found')
      const [row] = await tx`
        DELETE FROM staff_rota_off
         WHERE id = ${req.params.periodId} AND staff_id = ${s.id} AND tenant_id = ${req.tenantId}
        RETURNING id
      `
      if (!row) throw httpError(404, 'Period not found')
    })
    return reply.code(204).send()
  })

  // ── Rota ───────────────────────────────────────────────────

  app.get('/venues/:venueId/weeks/:week', { preHandler: requirePermission('rota', 'view') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      // The shifts as they were that week (times, points, on the rota or
      // not), and each person's role as it was that week.
      const [settings, book, entries, removedIds] = await Promise.all([
        loadSettings(tx, req.tenantId), loadRuleBook(tx, req.tenantId, new Map()),
        loadEntries(tx, req.tenantId, req.params.venueId, monday),
        loadRemoved(tx, req.tenantId, req.params.venueId, monday),
      ])
      const { shifts } = book.at(monday)
      const withEntries = new Set(entries.map(e => e.staff_id))
      const removed = new Set(removedIds)
      const dates = weekDates(monday)
      const offDays = await loadOffDays(tx, req.tenantId, req.params.venueId, dates)
      const all = (await loadStaff(tx, req.tenantId, req.params.venueId, { activeOnly: true, alsoIds: [...withEntries] }))
        .map(s => book.person(s, monday))
        .map(({ id, name, role_name, is_active, sort_order, left_on }) => ({
          id, name, role_name, is_active, sort_order, left_on, off_days: offDays.get(id) ?? {},
        }))
      const awayAll = s => offAll(offDays, s.id, dates) && !withEntries.has(s.id)
      // A person with entries this week always shows, removed or not.
      const staff = all.filter(s => !awayAll(s) && (!removed.has(s.id) || withEntries.has(s.id)))
      // Active people taken off this week (inactive ones aren't on the rota anyway).
      const removedStaff = all.filter(s => removed.has(s.id) && !withEntries.has(s.id) && s.is_active && !awayAll(s))
      // Off the rota all week through an off-rota period, or leaving during it.
      // People who left before the week don't show at all.
      const awayStaff = all
        .filter(s => awayAll(s) && s.is_active && !(s.left_on && s.left_on < monday))
        .map(s => ({ id: s.id, name: s.name, sort_order: s.sort_order, ...s.off_days[dates[0]] }))
      // open_dates is null when the venue has no weekly schedule at all, so
      // "hide closed days" never hides a whole week of an unscheduled venue.
      const openDates = await openDatesOrNull(tx, req.tenantId, req.params.venueId, dates)
      return {
        week_start: monday, dates, open_dates: openDates, settings, shifts, staff, entries,
        removed_staff: removedStaff, away_staff: awayStaff,
      }
    })
  })

  app.put('/venues/:venueId/weeks/:week/entries', { preHandler: requirePermission('rota', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const dates = new Set(weekDates(monday))
    const { entries, removed_staff_ids: removedIds } = z.object({
      entries: z.array(EntryBody).max(5000),
      // Who is off this week's rota (migration 155). Absent = leave as it is;
      // sent = the whole list, so anyone not in it is back on.
      removed_staff_ids: z.array(UUID).max(1000).optional(),
    }).parse(req.body)

    for (const e of entries) {
      if (!dates.has(e.work_date)) throw httpError(400, `${e.work_date} is not in the week of ${monday}`)
      if (!e.shift_id && e.start_time.slice(0, 5) === e.end_time.slice(0, 5)) {
        throw httpError(400, 'A worked period must have a length')
      }
    }
    // Hourly periods for one person on one day must not overlap.
    const periods = {}
    for (const e of entries.filter(e => !e.shift_id)) {
      (periods[`${e.staff_id}|${e.work_date}`] ??= []).push(e)
    }
    for (const [key, list] of Object.entries(periods)) {
      if (periodsOverlap(list)) throw httpError(422, `Overlapping times for one person on ${key.split('|')[1]}`)
    }

    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const staffIds = [...new Set([...entries.map(e => e.staff_id), ...(removedIds ?? [])])]
      if (staffIds.length) {
        const ok = await tx`
          SELECT id, name FROM cash_staff
           WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId} AND id = ANY(${staffIds}::uuid[])
        `
        if (ok.length !== staffIds.length) throw httpError(400, 'Unknown staff member for this venue')
        // Someone off this week's rota can't have shifts or time off in it.
        const onRota = new Set(entries.map(e => e.staff_id))
        const clash = ok.find(s => removedIds?.includes(s.id) && onRota.has(s.id))
        if (clash) throw httpError(422, `${clash.name} is off this week's rota but has entries in it. Put them back on the rota or clear their entries.`)
        // Nor on a day they're off the rota: left, or in an off-rota period.
        const offDays = await loadOffDays(tx, req.tenantId, req.params.venueId, [...dates])
        const nameOf = new Map(ok.map(s => [s.id, s.name]))
        for (const e of entries) {
          const off = offDays.get(e.staff_id)?.[e.work_date]
          if (!off) continue
          throw httpError(422, off.kind === 'left'
            ? `${nameOf.get(e.staff_id)} left on ${dayLabel(off.left_on)}, so can't be on the rota on ${dayLabel(e.work_date)}. Clear that day.`
            : `${nameOf.get(e.staff_id)} is off the rota from ${dayLabel(off.from)} to ${dayLabel(off.until)}${off.note ? ` (${off.note})` : ''}, so can't be on it on ${dayLabel(e.work_date)}. Clear that day.`)
        }
      }
      const shiftIds = [...new Set(entries.map(e => e.shift_id).filter(Boolean))]
      if (shiftIds.length) {
        const ok = await tx`SELECT id FROM rota_shifts WHERE tenant_id = ${req.tenantId} AND id = ANY(${shiftIds}::uuid[])`
        if (ok.length !== shiftIds.length) throw httpError(400, 'Unknown shift')
        // A shift that isn't on the rota this week (Rota setup) can't be
        // ticked; a tick already stored is kept as it is.
        const { shifts } = await rulesAt(tx, req.tenantId, monday)
        const off = new Map(shifts.filter(s => !s.is_active && shiftIds.includes(s.id)).map(s => [s.id, s]))
        if (off.size) {
          const stored = new Set((await loadEntries(tx, req.tenantId, req.params.venueId, monday))
            .filter(e => e.shift_id).map(e => `${e.staff_id}|${e.work_date}|${e.shift_id}`))
          const added = entries.find(e => off.has(e.shift_id) && !stored.has(`${e.staff_id}|${e.work_date}|${e.shift_id}`))
          if (added) throw httpError(422, await shiftOffText(tx, req.tenantId, off.get(added.shift_id), monday))
        }
      }

      await tx`
        DELETE FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
           AND work_date BETWEEN ${monday}::date AND ${addDays(monday, 6)}::date
      `
      // Drop exact duplicate shift ticks rather than failing the unique index.
      const seen = new Set()
      const rows = []
      for (const e of entries) {
        const key = e.shift_id ? `${e.staff_id}|${e.work_date}|${e.shift_id}` : null
        if (key && seen.has(key)) continue
        if (key) seen.add(key)
        rows.push({
          tenant_id: req.tenantId, venue_id: req.params.venueId, staff_id: e.staff_id,
          work_date: e.work_date, shift_id: e.shift_id ?? null,
          start_time: e.shift_id ? null : e.start_time, end_time: e.shift_id ? null : e.end_time,
          status: e.status,
        })
      }
      if (rows.length) await tx`INSERT INTO rota_entries ${tx(rows)}`

      if (removedIds) {
        await tx`
          UPDATE rota_week_staff SET removed = false, updated_at = now()
           WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
             AND week_start = ${monday}::date AND removed
             AND NOT (staff_id = ANY(${removedIds}::uuid[]))
        `
        for (const staffId of new Set(removedIds)) {
          await tx`
            INSERT INTO rota_week_staff (tenant_id, venue_id, week_start, staff_id, removed)
            VALUES (${req.tenantId}, ${req.params.venueId}, ${monday}::date, ${staffId}, true)
            ON CONFLICT (venue_id, week_start, staff_id) DO UPDATE SET removed = true, updated_at = now()
          `
        }
      }
      return { saved: rows.length, removed: removedIds?.length ?? null }
    })
  })

  app.post('/venues/:venueId/weeks/:week/copy', { preHandler: requirePermission('rota', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const { from_week } = z.object({ from_week: z.string().regex(DATE_RE) }).parse(req.body)
    const source = mondayOf(from_week)
    if (source === monday) throw httpError(400, 'Pick a different week to copy from')
    const offsetDays = Math.round((new Date(monday) - new Date(source)) / 86_400_000)

    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      // Only worked shifts are copied: sickness and time off are one-offs.
      // People taken off this week stay off, and nobody lands on a day
      // they're off the rota (left, or an off-rota period).
      const removed = new Set(await loadRemoved(tx, req.tenantId, req.params.venueId, monday))
      const offDays = await loadOffDays(tx, req.tenantId, req.params.venueId, weekDates(monday))
      const worked = (await loadEntries(tx, req.tenantId, req.params.venueId, source)).filter(e => e.status === 'on')
      if (!worked.length) throw httpError(422, 'Nobody was on the rota in the week of ' + dayLabel(source) + '. Pick another week.')
      const onRota = worked.filter(e => !removed.has(e.staff_id) && !offDays.get(e.staff_id)?.[addDays(e.work_date, offsetDays)])
      if (!onRota.length) throw httpError(422, 'Everyone working that week is off this week\'s rota')
      // Nor on a shift that isn't on the rota this week (Rota setup).
      const { shifts } = await rulesAt(tx, req.tenantId, monday)
      const shiftOff = new Set(shifts.filter(s => !s.is_active).map(s => s.id))
      const src = onRota.filter(e => !e.shift_id || !shiftOff.has(e.shift_id))
      if (!src.length) throw httpError(422, 'None of those shifts is on the rota this week (Rota setup)')
      await tx`
        DELETE FROM rota_entries
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
           AND work_date BETWEEN ${monday}::date AND ${addDays(monday, 6)}::date
      `
      const rows = src.map(e => ({
        tenant_id: req.tenantId, venue_id: req.params.venueId, staff_id: e.staff_id,
        work_date: addDays(e.work_date, offsetDays), shift_id: e.shift_id,
        start_time: e.start_time, end_time: e.end_time,
      }))
      await tx`INSERT INTO rota_entries ${tx(rows)}`
      return { copied: rows.length, skipped: worked.length - src.length }
    })
  })

  // ── Pay, points, tips ──────────────────────────────────────

  app.get('/venues/:venueId/weeks/:week/pay', { preHandler: requireAnyPermission(['rota_pay', 'rota_tips'], 'view') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      return weekFor(req, tx, monday)
    })
  })

  // This week's amounts for the pots' manual lines (blank / null clears one).
  app.put('/venues/:venueId/weeks/:week/pot-lines', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    // Values may be negative (a deduction). £ for amount lines, % for percent lines.
    const { amounts } = z.object({
      amounts: z.array(z.object({
        line_id: UUID,
        amount:  z.coerce.number().min(-1_000_000).max(1_000_000).nullable(),
      })).max(500),
    }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const ids = amounts.map(a => a.line_id)
      if (ids.length) {
        const ok = await tx`SELECT id, name, kind FROM tip_pot_lines WHERE tenant_id = ${req.tenantId} AND id = ANY(${ids}::uuid[])`
        if (ok.length !== new Set(ids).size) throw httpError(400, 'Unknown pot line')
        const kindOf = new Map(ok.map(l => [l.id, l]))
        for (const a of amounts) {
          const l = kindOf.get(a.line_id)
          if (a.amount != null && l.kind === 'percent' && (a.amount < -100 || a.amount > 100)) {
            throw httpError(400, `${l.name}: enter a percentage between -100 and 100`)
          }
        }
      }
      for (const a of amounts) {
        if (a.amount == null) {
          await tx`
            DELETE FROM rota_week_pot_lines
             WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
               AND week_start = ${monday}::date AND line_id = ${a.line_id}
          `
        } else {
          await tx`
            INSERT INTO rota_week_pot_lines (tenant_id, venue_id, week_start, line_id, amount)
            VALUES (${req.tenantId}, ${req.params.venueId}, ${monday}::date, ${a.line_id}, ${a.amount})
            ON CONFLICT (venue_id, week_start, line_id) DO UPDATE SET amount = EXCLUDED.amount, updated_at = now()
          `
        }
      }
      return weekFor(req, tx, monday)
    })
  })

  // Manual distribution: replaces this week's per-person amounts for one pot.
  app.put('/venues/:venueId/weeks/:week/pots/:potId/manual', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const { amounts } = z.object({ amounts: z.array(AmountRow('staff_id')).max(500) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const pot = await assertPot(tx, req.tenantId, req.params.potId)
      // Shared by hand in that week (Rota setup by week).
      const { pots } = await rulesAt(tx, req.tenantId, monday)
      if (pots.find(p => p.id === pot.id)?.distribution !== 'manual') throw httpError(422, 'This pot is not shared manually')
      const rows = amounts.filter(a => a.amount != null && a.amount > 0)
      if (rows.length) {
        const ok = await tx`
          SELECT id FROM cash_staff
           WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
             AND id = ANY(${rows.map(r => r.staff_id)}::uuid[])
        `
        if (ok.length !== new Set(rows.map(r => r.staff_id)).size) throw httpError(400, 'Unknown staff member for this venue')
      }
      await tx`
        DELETE FROM rota_week_pot_manual
         WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
           AND week_start = ${monday}::date AND pot_id = ${req.params.potId}
      `
      if (rows.length) {
        await tx`INSERT INTO rota_week_pot_manual ${tx(rows.map(r => ({
          tenant_id: req.tenantId, venue_id: req.params.venueId, week_start: monday,
          pot_id: req.params.potId, staff_id: r.staff_id, amount: r.amount,
        })))}`
      }
      return weekFor(req, tx, monday)
    })
  })

  // Who a 'people' pot is paid to this week (migration 143). Carries forward
  // to later weeks until changed; an empty list means nobody (paid as shares).
  app.put('/venues/:venueId/weeks/:week/pots/:potId/payees', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const { staff_ids } = z.object({ staff_ids: z.array(UUID).max(50) }).parse(req.body)
    const ids = [...new Set(staff_ids)]
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await assertPot(tx, req.tenantId, req.params.potId)
      if (ids.length) {
        const ok = await tx`
          SELECT id FROM cash_staff
           WHERE tenant_id = ${req.tenantId} AND venue_id = ${req.params.venueId}
             AND id = ANY(${ids}::uuid[])
        `
        if (ok.length !== ids.length) throw httpError(400, 'Unknown staff member for this venue')
      }
      await tx`
        INSERT INTO rota_week_pot_payees (tenant_id, venue_id, week_start, pot_id, staff_ids)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${monday}::date, ${req.params.potId}, ${ids}::uuid[])
        ON CONFLICT (venue_id, week_start, pot_id) DO UPDATE SET staff_ids = EXCLUDED.staff_ids, updated_at = now()
      `
      return weekFor(req, tx, monday)
    })
  })

  app.patch('/venues/:venueId/weeks/:week/staff/:staffId', { preHandler: requirePermission('rota_pay', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const { pay_override } = z.object({ pay_override: Money.nullable() }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await ensureWeekStaff(tx, req.tenantId, req.params.venueId, monday, req.params.staffId)
      await tx`
        UPDATE rota_week_staff SET pay_override = ${pay_override}, updated_at = now()
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND staff_id = ${req.params.staffId} AND tenant_id = ${req.tenantId}
      `
      return weekFor(req, tx, monday)
    })
  })

  // Pay adjustments (migration 137): extra pay, a deduction, or a cash
  // advance. An advance also books its repayment (advance_repay) in the
  // next week, linked by source_id, so it comes off next week's pay;
  // deleting the advance deletes the repayment. A repayment can be edited
  // (e.g. to spread it) or deleted on its own.
  app.post('/venues/:venueId/weeks/:week/pay-adjustments', { preHandler: requirePermission('rota_pay', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const body = z.object({
      staff_id: z.string().uuid(),
      kind:     z.enum(['extra', 'deduction', 'advance']),
      amount:   z.coerce.number().positive().max(1_000_000),
      note:     z.string().trim().max(500).nullable().optional(),
    }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const [st] = await tx`
        SELECT id FROM cash_staff WHERE id = ${body.staff_id} AND venue_id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
      `
      if (!st) throw httpError(404, 'Staff member not found')
      const amount = Math.round(body.amount * 100) / 100
      const [adj] = await tx`
        INSERT INTO rota_pay_adjustments (tenant_id, venue_id, staff_id, week_start, kind, amount, note, created_by)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${body.staff_id}, ${monday}::date, ${body.kind},
                ${amount}, ${body.note || null}, ${req.user?.email ?? null})
        RETURNING id
      `
      if (body.kind === 'advance') {
        await tx`
          INSERT INTO rota_pay_adjustments (tenant_id, venue_id, staff_id, week_start, kind, amount, note, source_id, created_by)
          VALUES (${req.tenantId}, ${req.params.venueId}, ${body.staff_id}, ${addDays(monday, 7)}::date, 'advance_repay',
                  ${amount}, ${body.note || null}, ${adj.id}, ${req.user?.email ?? null})
        `
      }
      return weekFor(req, tx, monday)
    })
  })

  app.patch('/venues/:venueId/weeks/:week/pay-adjustments/:id', { preHandler: requirePermission('rota_pay', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const body = z.object({
      amount: z.coerce.number().positive().max(1_000_000).optional(),
      note:   z.string().trim().max(500).nullable().optional(),
    }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const [adj] = await tx`
        SELECT id, kind, amount::float8 AS amount FROM rota_pay_adjustments
         WHERE id = ${req.params.id} AND venue_id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
           AND week_start = ${monday}::date
      `
      if (!adj) throw httpError(404, 'Adjustment not found')
      const amount = body.amount != null ? Math.round(body.amount * 100) / 100 : adj.amount
      await tx`
        UPDATE rota_pay_adjustments SET amount = ${amount}, updated_at = now()
         WHERE id = ${adj.id} AND tenant_id = ${req.tenantId}
      `
      if (body.note !== undefined) {
        await tx`UPDATE rota_pay_adjustments SET note = ${body.note || null} WHERE id = ${adj.id} AND tenant_id = ${req.tenantId}`
      }
      // Changing an advance changes what comes off next week, unless next
      // week's repayment was already changed by hand.
      if (adj.kind === 'advance' && body.amount != null) {
        await tx`
          UPDATE rota_pay_adjustments SET amount = ${amount}, updated_at = now()
           WHERE source_id = ${adj.id} AND tenant_id = ${req.tenantId} AND amount = ${adj.amount}
        `
      }
      return weekFor(req, tx, monday)
    })
  })

  app.delete('/venues/:venueId/weeks/:week/pay-adjustments/:id', { preHandler: requirePermission('rota_pay', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const [row] = await tx`
        DELETE FROM rota_pay_adjustments
         WHERE id = ${req.params.id} AND venue_id = ${req.params.venueId} AND tenant_id = ${req.tenantId}
           AND week_start = ${monday}::date
        RETURNING id
      `
      if (!row) throw httpError(404, 'Adjustment not found')
      return weekFor(req, tx, monday)
    })
  })

  // A tip move takes points or £ from one person and gives it to one or more
  // others. Zero-sum: the lines add up to exactly what the giver loses. The
  // UI works out an equal / by amount / by % split; the API stores the final
  // amount per recipient (2 decimals).
  app.post('/venues/:venueId/weeks/:week/tip-moves', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const b = z.object({
      kind:          z.enum(['points', 'money']),
      action:        z.enum(['move', 'add', 'remove']).default('move'),
      from_staff_id: UUID.nullable().optional(),
      lines: z.array(z.object({
        to_staff_id: UUID,
        amount:      z.coerce.number().positive().max(100_000),
      })).min(1).max(100),
      note: z.string().trim().max(300).nullable().optional(),
    }).parse(req.body)
    const lines = b.lines.map(l => ({ ...l, amount: Math.round(l.amount * 100) / 100 }))
    if (lines.some(l => l.amount <= 0)) throw httpError(400, 'Each amount must be at least 0.01')
    if (new Set(lines.map(l => l.to_staff_id)).size !== lines.length) throw httpError(400, 'Each person can only be picked once')
    const isMove = b.action === 'move'
    if (isMove && !b.from_staff_id) throw httpError(400, 'Pick who to take from')
    if (!isMove && b.from_staff_id) throw httpError(400, 'Only a move has someone to take from')
    if (!isMove && !b.note) throw httpError(400, 'Enter a reason')
    if (isMove && lines.some(l => l.to_staff_id === b.from_staff_id)) throw httpError(400, 'Cannot move to the same person')
    const total = Math.round(lines.reduce((s, l) => s + l.amount, 0) * 100) / 100
    const unit = (kind, v) => (kind === 'money' ? `£${v.toFixed(2)} in tips` : `${v} points`)

    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const before = await computeWeek(tx, req.tenantId, req.params.venueId, monday, { carry: false })
      const rowOf = id => before.rows.find(r => r.staff_id === id)
      const balance = r => (b.kind === 'money' ? r.tip_share : r.points)
      const from = isMove ? rowOf(b.from_staff_id) : null
      if ((isMove && !from) || lines.some(l => !rowOf(l.to_staff_id))) {
        throw httpError(404, 'Staff member not on this week')
      }
      if (isMove && total > balance(from) + 1e-9) {
        throw httpError(422, `${from.name} only has ${unit(b.kind, balance(from))} this week`)
      }
      if (b.action === 'remove') {
        const short = lines.map(l => rowOf(l.to_staff_id)).find((r, i) => lines[i].amount > balance(r) + 1e-9)
        if (short) throw httpError(422, `${short.name} only has ${unit(b.kind, balance(short))} this week`)
      }
      const [move] = await tx`
        INSERT INTO rota_tip_moves (tenant_id, venue_id, week_start, kind, action, from_staff_id, note, created_by)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${monday}::date, ${b.kind}, ${b.action}, ${isMove ? b.from_staff_id : null},
                ${b.note || null}, ${req.user?.email ?? null})
        RETURNING id
      `
      await tx`
        INSERT INTO rota_tip_move_lines ${tx(lines.map(l => ({
          move_id: move.id, tenant_id: req.tenantId, to_staff_id: l.to_staff_id, amount: l.amount,
        })))}
      `
      return weekFor(req, tx, monday)
    })
  })

  app.delete('/venues/:venueId/weeks/:week/tip-moves/:id', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const [row] = await tx`
        DELETE FROM rota_tip_moves
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
           AND venue_id = ${req.params.venueId} AND week_start = ${monday}::date
        RETURNING id
      `
      if (!row) throw httpError(404, 'Move not found')
      return weekFor(req, tx, monday)
    })
  })

  // Undo point moves, £ moves, or both for the week.
  app.post('/venues/:venueId/weeks/:week/reset-moves', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const { kind } = z.object({ kind: z.enum(['points', 'money', 'all']).default('all') }).parse(req.body ?? {})
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const kinds = kind === 'all' ? ['points', 'money'] : [kind]
      await tx`
        DELETE FROM rota_tip_moves
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND tenant_id = ${req.tenantId} AND kind = ANY(${kinds})
      `
      return weekFor(req, tx, monday)
    })
  })

  // +/- nudge: moves NUDGE_STEP between one person's tip total and the
  // week's unallocated pot. Minus needs the person to have at least the step;
  // plus needs the pot to hold at least the step. The advisory lock
  // serialises rapid taps on the same venue week so two can't both pass the
  // balance check.
  const NUDGE_STEP = 0.5
  app.post('/venues/:venueId/weeks/:week/tip-nudge', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const b = z.object({ staff_id: UUID, direction: z.enum(['plus', 'minus']) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'tip-nudge:' + req.params.venueId + ':' + monday}))`
      const before = await computeWeek(tx, req.tenantId, req.params.venueId, monday)
      const row = before.rows.find(r => r.staff_id === b.staff_id)
      if (!row) throw httpError(404, 'Staff member not on this week')
      if (b.direction === 'minus' && row.tip_share < NUDGE_STEP - 1e-9) {
        throw httpError(422, `${row.name} only has £${row.tip_share.toFixed(2)} in tips`)
      }
      if (b.direction === 'plus' && before.totals.tips_unallocated < NUDGE_STEP - 1e-9) {
        throw httpError(422, `Only £${before.totals.tips_unallocated.toFixed(2)} left unallocated`)
      }
      const delta = b.direction === 'plus' ? NUDGE_STEP : -NUDGE_STEP
      await ensureWeekStaff(tx, req.tenantId, req.params.venueId, monday, b.staff_id)
      await tx`
        UPDATE rota_week_staff SET tip_unallocated = tip_unallocated + ${delta}, updated_at = now()
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND staff_id = ${b.staff_id} AND tenant_id = ${req.tenantId}
      `
      return weekFor(req, tx, monday)
    })
  })

  // Puts every nudge back to 0, so the unallocated pot is handed back to
  // the people it came from.
  app.post('/venues/:venueId/weeks/:week/reset-unallocated', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await tx`
        UPDATE rota_week_staff SET tip_unallocated = 0, updated_at = now()
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND tenant_id = ${req.tenantId} AND tip_unallocated <> 0
      `
      return weekFor(req, tx, monday)
    })
  })

  // +/- point tap (migration 151): moves half a point between one person's
  // points and the week's spare points, like the £ taps. Minus needs the
  // person to have half a point; plus needs half a spare point. Same lock as
  // the £ taps so rapid taps can't both pass the check.
  const POINTS_STEP = 0.5
  app.post('/venues/:venueId/weeks/:week/points-nudge', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    const b = z.object({ staff_id: UUID, direction: z.enum(['plus', 'minus']) }).parse(req.body)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'tip-nudge:' + req.params.venueId + ':' + monday}))`
      const before = await computeWeek(tx, req.tenantId, req.params.venueId, monday, { carry: false })
      const row = before.rows.find(r => r.staff_id === b.staff_id)
      if (!row) throw httpError(404, 'Staff member not on this week')
      if (b.direction === 'minus' && row.points < POINTS_STEP - 1e-9) {
        throw httpError(422, `${row.name} only has ${row.points} points`)
      }
      if (b.direction === 'plus' && before.totals.points_unallocated < POINTS_STEP - 1e-9) {
        throw httpError(422, `Only ${before.totals.points_unallocated} spare points. Take half a point off someone first.`)
      }
      const delta = b.direction === 'plus' ? POINTS_STEP : -POINTS_STEP
      await ensureWeekStaff(tx, req.tenantId, req.params.venueId, monday, b.staff_id)
      await tx`
        UPDATE rota_week_staff SET points_nudge = points_nudge + ${delta}, updated_at = now()
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND staff_id = ${b.staff_id} AND tenant_id = ${req.tenantId}
      `
      return weekFor(req, tx, monday)
    })
  })

  app.post('/venues/:venueId/weeks/:week/reset-points-nudges', { preHandler: requirePermission('rota_tips', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      await tx`
        UPDATE rota_week_staff SET points_nudge = 0, updated_at = now()
         WHERE venue_id = ${req.params.venueId} AND week_start = ${monday}::date
           AND tenant_id = ${req.tenantId} AND points_nudge <> 0
      `
      return weekFor(req, tx, monday)
    })
  })

  // Writes each rostered person's pay into the week's Cash Recon wages.
  // People already on the wages keep their row (and Paid tick: someone
  // fully paid stays fully paid at the new amount); others are added;
  // wage rows for people not on the rota are left alone.
  app.post('/venues/:venueId/weeks/:week/fill-wages', { preHandler: requirePermission('rota_pay', 'manage') }, async (req) => {
    const monday = mondayOf(req.params.week)
    return withTenant(req.tenantId, async tx => {
      await assertVenue(tx, req.tenantId, req.params.venueId)
      const week = await computeWeek(tx, req.tenantId, req.params.venueId, monday, { carry: false })
      const rostered = week.rows.filter(r => r.entry_count > 0 || r.pay_override != null || r.adjustments.length > 0 || r.carried_owed > 0)
      if (!rostered.length) throw httpError(422, 'Nobody is on the rota this week')

      const [report] = await tx`
        INSERT INTO cash_wage_reports (tenant_id, venue_id, week_start)
        VALUES (${req.tenantId}, ${req.params.venueId}, ${monday}::date)
        ON CONFLICT (tenant_id, venue_id, week_start) DO UPDATE SET updated_at = now()
        RETURNING id
      `

      const existing = await tx`
        SELECT id, staff_id, total::float8 AS total, bank_amount::float8 AS bank_amount,
               cash_amount::float8 AS cash_amount, notes
          FROM cash_wage_entries WHERE wage_report_id = ${report.id} AND tenant_id = ${req.tenantId}
      `
      const byStaff = new Map(existing.filter(e => e.staff_id).map(e => [e.staff_id, e]))
      let updated = 0, added = 0
      for (const r of rostered) {
        // paid_hours = worked + paid time off (PTO), so rate = pay / paid hours.
        const hourly = r.pay_type === 'hourly' && r.paid_hours > 0
        const values = {
          entry_type: hourly ? 'hourly' : 'fixed',
          hours:      hourly ? r.paid_hours : null,
          rate:       hourly ? Math.round((r.base_pay / r.paid_hours) * 100) / 100 : null,
          total:      r.pay,
          bank:       r.bank_pay,
        }
        // Adjustments behind the total, for the wage row's notes.
        const why = [
          r.extra_pay > 0 && `extra ${r.extra_pay.toFixed(2)}`,
          r.deductions > 0 && `deduction ${r.deductions.toFixed(2)}`,
          r.advance > 0 && `advance ${r.advance.toFixed(2)}`,
          r.advance_repay > 0 && `advance repaid ${r.advance_repay.toFixed(2)}`,
          r.carried_owed > 0 && `owed from last week ${r.carried_owed.toFixed(2)}`,
        ].filter(Boolean).join(', ') || null
        const prev = byStaff.get(r.staff_id)
        if (prev) {
          // Cash paid in full stays paid in full at the new cash figure.
          const fullyPaid = prev.cash_amount > 0 && Math.abs(prev.cash_amount - (prev.total - prev.bank_amount)) < 0.005
          await tx`
            UPDATE cash_wage_entries
               SET entry_type = ${values.entry_type}, hours = ${values.hours}, rate = ${values.rate},
                   total = ${values.total}, bank_amount = ${values.bank}, name = ${r.name},
                   cash_amount = ${fullyPaid ? r.cash_pay : prev.cash_amount},
                   notes = ${prev.notes || why}
             WHERE id = ${prev.id}
          `
          updated++
        } else {
          await tx`
            INSERT INTO cash_wage_entries (tenant_id, wage_report_id, staff_id, name, entry_type, hours, rate,
                                           total, bank_amount, cash_amount, notes)
            VALUES (${req.tenantId}, ${report.id}, ${r.staff_id}, ${r.name}, ${values.entry_type},
                    ${values.hours}, ${values.rate}, ${values.total}, ${values.bank}, 0, ${why})
          `
          added++
        }
      }
      return { updated, added, total_pay: week.totals.pay }
    })
  })
}
