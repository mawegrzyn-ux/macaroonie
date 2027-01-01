// src/services/opsToday.js
//
// The ops task feed (docs/CHAT_FIRST.md: P1, H2, H3, C1, C2, S1, S7): what
// needs doing at a venue today, worked out from the data and its rules, never
// by the AI. With the model down the person still sees every task.
//
// Each source reads through the admin routes in-process as the person
// (callApi), so every part keeps its own permission check and tenant filter;
// a part the person can't see is left out and named (not_included), as the
// day briefing does. Tasks are worked out on every request and each has a
// stable key, so one thing to do is one card (C6). What people decided about
// a task (its owner, a snooze, a skip with its reason, done by hand) is kept
// by that key in the task store (services/opsTasks.js, migration 278) and
// applied here: a set-aside task leaves `tasks` for `aside`. A source may
// also note a gap in the set-up it can see (`gaps`: no fridges at the venue),
// which Home's suggestions offer to whoever manages it (services/suggestions.js).
//
// Groups, against the venue's time now:
//   late   due more than GRACE_MINS ago, or overdue by nature (a reading out
//          of range with no corrective action, yesterday's cash-up)
//   now    due within GRACE_MINS either side, or due today with no set time
//   next   due within NEXT_MINS
//   later  due later today, or this week / month

import { withTenant } from '../config/db.js'
import { permissionAtLeast, workLevel } from '../config/modules.js'
import { callApi, ToolError } from '../ai/context.js'
import { localParts, longDate, shortDate, mondayOf, money } from '../ai/tools/util.js'
import { staffTools } from '../ai/tools/staff.js'
import { rotaTools } from '../ai/tools/rota.js'
import { openDatesOrNull } from './openDays.js'
import { formatBase, orderNo, deadlinePassed } from '../../../shared/procurement.js'
import { SHORT_TOLD_HOURS } from '../../../shared/centralKitchen.js'
import { weekAhead } from '../../../shared/localInfo.js'
import { doByWords } from '../../../shared/checklistDue.js'
import { loadStates, applyStates, canChange } from './opsTasks.js'
import { deviceOnline } from '../../../shared/techBoard.js'
import { pageLink } from '../../../shared/nav/links.js'

export const GRACE_MINS = 30
export const NEXT_MINS = 120
export const GROUPS = ['late', 'now', 'next', 'later']
const BIG_PARTY = 8
// The week ahead (local info): this many days from the feed's day, and at
// most this many headlines (the rest are counted, and on the Local info page).
const WEEK_DAYS = 7
const HEADLINES = 5
// Cash-ups: the day's own and the days before it that aren't submitted, this
// many days back (earlier days only once the venue uses Cash Recon these weeks).
const CASH_DAYS_BACK = 7

const hhmm = t => (t ? String(t).slice(0, 5) : null)
const mins = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m }
const num = v => (v === null || v === undefined || v === '') ? null : Number(v)
const fmtTemp = t => (t === null || t === undefined) ? '' : Number(t).toFixed(1) + '°C'
const dayOnly = d => (d ? String(d).slice(0, 10) : null)
const plural = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
// How long a transfer has been in transit, in words: "30 hours", "3 days".
const transitText = h => (h < 48 ? plural(h, 'hour') : plural(Math.floor(h / 24), 'day'))
const addDays = (date, n) => { const d = new Date(date + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const weekday = date => new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', weekday: 'long' }).format(new Date(date + 'T12:00:00Z'))

/** Which group a task due at `due` (HH:MM, or null = some time today) falls in at `now`. */
export function groupFor(due, now, { overdue = false } = {}) {
  if (overdue) return 'late'
  if (!due) return 'now'
  const d = mins(due) - mins(now)
  if (d < -GRACE_MINS) return 'late'
  if (d <= GRACE_MINS) return 'now'
  if (d <= NEXT_MINS) return 'next'
  return 'later'
}

/** S1: overdue first, then by group; compliance before the rest; then by time. */
export function sortTasks(tasks) {
  const rank = t => GROUPS.indexOf(t.group)
  return [...tasks].sort((a, b) =>
    rank(a) - rank(b) ||
    (b.compliance ? 1 : 0) - (a.compliance ? 1 : 0) ||
    (a.due || '99:99').localeCompare(b.due || '99:99') ||
    a.title.localeCompare(b.title))
}

// Areas, the module each needs, and how it is read. A source returns tasks
// or throws; a 403 means the person can't see that area.
export const AREAS = {
  food_safety: 'food_safety',
  checklists: 'checklists',
  hs_actions: 'hs_action_log',
  purchasing: 'purchasing',
  cash: 'cash_recon',
  wages: 'cash_recon',
  online_orders: 'web_orders',
  report_alerts: 'reports',
  // Pepper-first step 5d: six more sources.
  failed_emails: 'email_templates',
  reviews: 'website',
  screens: 'screens',
  devices: 'pos_setup',
  sold_out: 'web_orders',
  rota: 'rota',
  // Inventory phase 4a: a count due on the count day, counts to approve; 4b: transfers to receive.
  stock: 'stock',
  // Inventory phase 6b: dishes over their cost target.
  costing: 'costing',
  // Inventory phase 8b: allergen checks a change opened again (and calorie figures, migration 318).
  allergen_checks: 'recipes',
  // Gift vouchers step P2: expiring, emails not sent, disputes, Other voucher payments to settle.
  vouchers: 'vouchers',
}

// Tasks whose work is Order approval's, whatever their area: orders to approve, and credit
// notes to chase (inventory phase 9b: recording a credit note is an approver's).
const APPROVE_KINDS = new Set(['orders_to_approve', 'credit_overdue'])

/** The module a task belongs to: its area's, or Order approval for orders to approve and credits to chase. */
export const moduleOf = t => (APPROVE_KINDS.has(t.kind) ? 'purchasing_approve' : AREAS[t.area])

// Tasks that need Manage on their module even where the module offers Use: Purchasing's Use fills in
// orders, sends them for approval and starts returns (inventory phase 9b; orders since 29 Nov 2026),
// while sending purchase orders and booking deliveries in stay Manage.
// Gift vouchers step P2: extending an expiring voucher, a dispute's hold and settling a payment (an
// adjust) are Manage; the last two also owner or admin (the source marks them act: false for anyone
// else). The vouchers module offers Use for re-sending an email.
const MANAGE_KINDS = new Set(['po_to_send', 'delivery_due', 'delivery_not_booked', 'voucher_dispute', 'voucher_payment_to_settle', 'vouchers_expiring'])

/**
 * The level a task's work needs on moduleOf(t), when it isn't the module's
 * own (workLevel() to act, stateLevel() to assign, snooze or skip): Manage
 * for MANAGE_KINDS, else null.
 */
export const taskLevel = t => (MANAGE_KINDS.has(t.kind) ? 'manage' : null)

/**
 * When a venue closes on a day, from the booking schedule's sittings
 * (doors close, else last orders): the latest of them. A sitting closing
 * after midnight counts as 23:59. Null when the day has no sittings.
 */
export function closingTime(sittings) {
  let last = null
  for (const x of sittings || []) {
    let close = hhmm(x.doors_close_time) || hhmm(x.closes_at)
    if (!close) continue
    const opens = hhmm(x.opens_at)
    if (opens && close < opens) close = '23:59'
    if (!last || close > last) last = close
  }
  return last
}

/** Units (fridges or hold stations) against their check times. */
function checkRounds({ kind, form, label, units, times, readings, key }, s) {
  const live = units.filter(u => u.is_active !== false)
  if (!live.length) return []
  return times.filter(t => t.is_active !== false).flatMap(t => {
    const logged = live.filter(u => readings.some(r => r[key] === u.id && r.capture_time_id === t.id)).length
    if (logged >= live.length) return []
    const due = hhmm(t.time_of_day)
    return [{
      key: kind + ':' + t.id, area: 'food_safety', kind, compliance: true,
      title: label + (t.label ? ': ' + t.label : ''),
      detail: logged + ' of ' + live.length + ' logged',
      due, group: groupFor(due, s.now),
      action: { form, label: 'Log temperatures', ref: { capture_time_id: t.id } },
    }]
  })
}

// A source's reads shared with another source on the same feed (the tech
// board, the day's sittings): worked out once per feed.
const once = (s, key, fn) => (s.memo[key] ||= fn())

/** The day's sittings (the booking schedule), or null when they can't be read. */
const sittingsOf = (ctx, v, s) => once(s, 'sittings', () =>
  callApi(ctx, 'GET', `/api/venues/${v.id}/schedule/sittings-for-date?date=${s.date}`).then(r => r.sittings || []).catch(() => null))

const SEEN_TODAY_MS = 24 * 3600_000
const SEEN_LATELY_MS = 3 * 3600_000
/**
 * Whether kit that isn't answering is worth a task now (screens, devices):
 * only on today's feed; while the venue trades (its first sitting less
 * OPEN_EARLY_MINS to its closing time) for kit seen in the last day; when the
 * day has no sittings to go by, only kit seen in the last three hours (it
 * dropped, rather than was switched off at close).
 */
const OPEN_EARLY_MINS = 30
async function offlineMatters(ctx, v, s, lastSeenAt) {
  if (s.date !== s.today || !lastSeenAt) return false
  const age = Date.now() - new Date(lastSeenAt).getTime()
  const sittings = await sittingsOf(ctx, v, s)
  const close = sittings?.length ? closingTime(sittings) : null
  const opens = (sittings || []).map(x => hhmm(x.opens_at)).filter(Boolean).sort()[0]
  if (!close || !opens) return age < SEEN_LATELY_MS
  const from = Math.max(0, mins(opens) - OPEN_EARLY_MINS)
  return mins(s.now) >= from && s.now <= close && age < SEEN_TODAY_MS
}
const lastSeenText = (at, tz) => 'Last seen ' + localParts(at, tz).time

const SOURCES = {
  async food_safety(ctx, v, s) {
    const q = path => callApi(ctx, 'GET', `/api/food-safety/${path}${path.includes('?') ? '&' : '?'}venue_id=${v.id}`)
    const [equipment, times, temps, stations, holdTimes, holds, sessions, cooking, deliveries] = await Promise.all([
      q('equipment'), q('capture-times'), q('temp-logs?date=' + s.date),
      q('hold-stations'), q('hold-capture-times'), q('holds?date=' + s.date),
      q('cooking-sessions'), q('cooking?date=' + s.date), q('deliveries?date=' + s.date),
    ])
    const tasks = []
    // Gaps in the set-up the feed can see (Home's suggestions, step 7a): no
    // fridges means no fridge checks will ever be due; fridges with no check
    // times, the same. Set up from Food safety's H&S settings.
    const fridges = equipment.filter(u => u.is_active !== false)
    if (!fridges.length) {
      s.gaps.push({ key: 'no_fridges', module: 'food_safety', path: '/food-safety', reason: 'No fridges set up at ' + v.name + ' yet' })
    } else if (!times.some(t => t.is_active !== false)) {
      s.gaps.push({ key: 'no_check_times', module: 'food_safety', path: '/food-safety', reason: 'No fridge check times set at ' + v.name })
    }
    // A closed day expects no checks (R4); readings already out of range still need an action.
    if (!s.closed) {
      tasks.push(...checkRounds({ kind: 'fridge_check', form: 'temps', label: 'Fridge and freezer check', units: equipment, times, readings: temps, key: 'equipment_id' }, s))
      tasks.push(...checkRounds({ kind: 'hold_check', form: 'holds', label: 'Hot and cold hold check', units: stations, times: holdTimes, readings: holds, key: 'station_id' }, s))
      for (const x of sessions.filter(x => x.is_active !== false)) {
        const need = num(x.required_items_count) || 0
        const logged = cooking.filter(c => c.session_id === x.id).length
        if (!need || logged >= need) continue
        const due = hhmm(x.time_of_day)
        tasks.push({
          key: 'cooking:' + x.id, area: 'food_safety', kind: 'cooking_check', compliance: true,
          title: 'Cooking checks' + (x.label ? ': ' + x.label : ''),
          detail: logged + ' of ' + need + ' logged',
          due, group: due ? groupFor(due, s.now) : 'now',
          action: { form: 'cooking', label: 'Log cooking checks', ref: { session_id: x.id } },
        })
      }
    }
    const nameOf = (list, id) => list.find(u => u.id === id)?.name || 'A reading'
    const fix = (kind, form, r, what) => ({
      key: 'fix:' + kind + ':' + r.id, area: 'food_safety', kind: 'corrective_action', compliance: true,
      title: 'Corrective action needed: ' + what,
      detail: 'Out of range with no corrective action',
      due: null, group: 'late',
      action: form ? { form, label: 'Add the action' } : { path: '/food-safety', label: 'Open food safety' },
    })
    for (const r of temps) if (r.is_within_range === false && !r.corrective_action) tasks.push(fix('fridge', 'temps', r, nameOf(equipment, r.equipment_id) + ' ' + fmtTemp(r.temperature_c)))
    for (const r of holds) if (r.is_within_range === false && !r.corrective_action) tasks.push(fix('hold', 'holds', r, nameOf(stations, r.station_id) + ' ' + fmtTemp(r.temperature_c)))
    for (const c of cooking) if (c.is_within_range === false && !c.corrective_action) tasks.push(fix('cooking', 'cooking', c, c.dish_name + ' ' + fmtTemp(c.core_temp_c)))
    for (const d of deliveries) {
      const passed = d.packaging_ok && d.damage_ok && d.quality_ok && d.temp_ok && d.accepted
      if (!passed && !d.corrective_action) tasks.push(fix('delivery', null, d, 'delivery from ' + d.vendor_name))
    }
    return tasks
  },

  async checklists(ctx, v, s) {
    const due = await callApi(ctx, 'GET', `/api/checklists/due?venue_id=${v.id}&date=${s.date}`)
    // A weekly or monthly one asks from a little before its day (shared/checklistDue.js):
    // later, then now on the day, then late. It can be ticked on its page all along.
    return due.filter(d => !d.not_required && d.instance?.status !== 'completed' && d.due !== 'early').map(d => {
      const ticked = d.instance?.checked_count ?? 0
      return {
        key: 'checklist:' + d.template.id, area: 'checklists', kind: 'checklist', compliance: true,
        title: d.template.name,
        detail: [d.template.department, ticked + ' of ' + d.template.item_count + ' ticked',
          doByWords(d)].filter(Boolean).join(' · '),
        due: null, group: { soon: 'later', late: 'late' }[d.due] ?? 'now',
        action: { form: 'checklist', label: ticked ? 'Carry on' : 'Tick it off', ref: { template: d.template } },
      }
    })
  },

  // Report alerts (phase 5): a schedule whose condition was met today raised
  // a task here (delivery.today). Gone the next day; the report is the action.
  async report_alerts(ctx, v, s) {
    const { alerts } = await callApi(ctx, 'GET', `/api/reports/alerts?venue_id=${v.id}&date=${s.date}`)
    return alerts.map(a => ({
      key: 'report_alert:' + a.schedule_id, area: 'report_alerts', kind: 'report_alert',
      title: a.name,
      detail: a.condition_text === 'Every time' ? 'Sent by its schedule' : a.condition_text.replace(/^Only when /, ''),
      due: null, group: 'now',
      action: { path: '/reports/' + encodeURIComponent(a.report.id), label: 'Open the report' },
    }))
  },

  async hs_actions(ctx, v, s) {
    const rows = await callApi(ctx, 'GET', `/api/hs-action-log/entries?venue_id=${v.id}&status=open`)
    return rows.filter(e => dayOnly(e.due_date) && dayOnly(e.due_date) <= s.date).map(e => ({
      key: 'hs_action:' + e.id, area: 'hs_actions', kind: 'hs_action', compliance: true,
      title: e.task,
      detail: (dayOnly(e.due_date) < s.date ? 'Overdue since ' + shortDate(dayOnly(e.due_date)) : 'Due today') +
        (e.priority && e.priority !== 'medium' ? ' · ' + e.priority + ' priority' : ''),
      due: null, group: dayOnly(e.due_date) < s.date ? 'late' : 'now',
      action: { path: '/hs-action-log', label: 'Open the action log' },
    }))
  },

  // Orders to send (late once the supplier's order deadline for the day has
  // passed, deadlinePassed()), deliveries due today, deliveries sent for an
  // earlier day that nobody booked in (late), and credit notes still not in
  // two weeks after goods went back to the supplier (late). For whoever fills
  // in orders (Purchasing Use): the suppliers whose order goes in today and
  // hasn't been started or sent for approval, and orders sent back to change.
  async purchasing(ctx, v, s) {
    const yesterday = addDays(s.date, -1)
    const [waitingToSend, sent, unbooked, due, drafts, kitchens] = await Promise.all([
      callApi(ctx, 'GET', `/api/purchasing/pos?venue_id=${v.id}&status=to_send&order=asc&limit=60`),
      callApi(ctx, 'GET', `/api/purchasing/pos?venue_id=${v.id}&status=sent&from=${s.date}&to=${s.date}&limit=60`),
      callApi(ctx, 'GET', `/api/purchasing/pos?venue_id=${v.id}&status=sent&to=${yesterday}&limit=60`),
      callApi(ctx, 'GET', `/api/purchasing/venues/${v.id}/orders-due`),
      callApi(ctx, 'GET', `/api/purchasing/orders?venue_id=${v.id}`),
      callApi(ctx, 'GET', `/api/purchasing/venues/${v.id}/kitchens`),
    ])
    // One being emailed right now is nobody's task.
    // One still waiting after a few minutes ('late') is listed again: it may never go by itself in time.
    const toSend = waitingToSend.filter(p => !['waiting', 'sending'].includes(p.email_status))
    const now = { date: s.date, time: s.now }
    // Book it in opens the booking in itself, for whoever may do it (meta's can_order and can_approve); others see the order.
    const mayBook = ['purchasing', 'purchasing_approve'].some(m => permissionAtLeast(s.levels[m] || 'none', 'manage'))
    const lateToSend = p => !!p.delivery_date && deadlinePassed(p, dayOnly(p.delivery_date), now)
    // Late ones first, then the soonest deliveries (the list comes soonest first).
    const ordered = [...toSend.filter(lateToSend), ...toSend.filter(p => !lateToSend(p))]
    // What the central kitchen closed short, or won't send, said for two days (migration 420).
    const cameShort = kitchens.asks.filter(a => a.closed_at && a.lines.some(l => l.to_send_base > 0) && Date.now() - new Date(a.closed_at).getTime() < SHORT_TOLD_HOURS * 3600_000)
    const tasks = [
      ...cameShort.slice(0, 10).map(a => {
        const lines = a.lines.filter(l => l.to_send_base > 0)
        return {
          key: 'kitchen_short:' + a.id, area: 'purchasing', kind: 'kitchen_short', compliance: false,
          title: a.from_name + (a.state === 'not_coming' ? ' isn\'t sending what you asked for' : ' sent less than you asked for'),
          detail: 'For ' + shortDate(a.day) + ': ' + lines.map(l => formatBase(l.to_send_base, l.base_unit) + ' of ' + l.name).join(', ').slice(0, 140) + ' not coming' + (a.closed_note ? '. ' + a.closed_note.slice(0, 100) : ''),
          due: null, group: 'now',
          action: { path: '/purchasing', label: 'Look at it' },
        }
      }),
      ...drafts.filter(o => o.return_note).slice(0, 10).map(o => ({
        key: 'order_back:' + o.id, area: 'purchasing', kind: 'order_sent_back', compliance: false,
        title: 'Change the order sent back: ' + (o.list_name || 'other items'),
        detail: o.return_note.slice(0, 160),
        due: null, group: 'now',
        action: { path: '/purchasing?order=' + o.id, label: 'Open it' },
      })),
      // The deadline is today's: nothing to say on another day's list.
      ...(s.date === s.today ? due : []).slice(0, 10).map(d => ({
        key: 'order_due:' + d.supplier_id + ':' + d.delivery_date, area: 'purchasing', kind: 'order_due', compliance: false,
        title: 'Order from ' + d.supplier_name,
        detail: 'For ' + shortDate(d.delivery_date) + (d.draft ? '. Begun, not finished' : ''),
        due: d.by, group: groupFor(d.by, s.now),
        action: { path: '/purchasing', label: 'Order' },
      })),
      ...ordered.slice(0, 10).map(p => {
        const day = dayOnly(p.delivery_date)
        const late = lateToSend(p)
        const unsure = p.email_status === 'unsure' && !!p.send_error
        return {
          key: 'po_send:' + p.id, area: 'purchasing', kind: 'po_to_send', compliance: false,
          title: (unsure ? 'Check the order reached ' : 'Send the order to ') + p.supplier_name,
          detail: orderNo(p.number) + (day ? ', for ' + shortDate(day) : '') +
            (late ? (day < s.date ? '. The delivery day has passed' : '. It is past the time to order by') : '') +
            (unsure ? '. The email may or may not have gone' : p.email_status === 'late' ? '. Its email hasn\'t gone yet' : p.send_error ? '. Its email didn\'t go' : ''),
          due: null, group: late ? 'late' : 'now',
          action: { path: '/purchasing?po=' + p.id, label: unsure || p.email_status === 'late' ? 'Open it' : 'Send it' },
        }
      }),
      ...sent.filter(p => dayOnly(p.delivery_date) === s.date).slice(0, 10).map(p => ({
        key: 'delivery:' + p.id, area: 'purchasing', kind: 'delivery_due', compliance: false,
        title: 'Book in the delivery from ' + p.supplier_name,
        detail: orderNo(p.number) + ', due today',
        due: null, group: 'now',
        action: { path: '/purchasing?po=' + p.id + (mayBook ? '&book=1' : ''), label: 'Book it in' },
      })),
      ...unbooked.slice(0, 10).map(p => ({
        key: 'delivery:' + p.id, area: 'purchasing', kind: 'delivery_not_booked', compliance: false,
        title: 'Book in the delivery from ' + p.supplier_name,
        detail: orderNo(p.number) + ', was due ' + shortDate(dayOnly(p.delivery_date)) + ', not booked in',
        due: null, group: 'late',
        action: { path: '/purchasing?po=' + p.id + (mayBook ? '&book=1' : ''), label: 'Book it in' },
      })),
    ]
    // Credit notes expected and not received within the supplier's days (14 as a rule) after the goods went back (inventory
    // phase 9b, migration 321): returns open or sent, oldest first. Money only for people who see prices
    // (the route strips it).
    const overdue = await callApi(ctx, 'GET', `/api/purchasing/returns?venue_id=${v.id}&overdue=1&limit=60`)
    for (const r of [...(overdue.returns || [])].reverse().slice(0, 10)) {
      tasks.push({
        key: 'credit:' + r.id, area: 'purchasing', kind: 'credit_overdue', compliance: false,
        title: 'Chase the credit note from ' + r.supplier_name,
        detail: r.label + (r.kind === 'claim' ? ' · asked for ' : ' · returned ') + shortDate(localParts(new Date(r.returned_at), v.timezone).date) + ' · ' +
          (r.status === 'open' ? 'not sent to them yet' : 'waiting ' + plural(r.days_waiting ?? 0, 'day')) +
          (r.credit_expected != null ? ' · ' + money(r.credit_expected) + ' expected' : ''),
        due: null, group: 'late',
        action: { path: '/purchasing?tab=returns&return=' + r.id, label: 'Open the return' },
      })
    }
    if (s.levels.purchasing_approve === 'manage') {
      const waiting = await callApi(ctx, 'GET', `/api/purchasing/orders?status=requested&venue_id=${v.id}`)
      if (waiting.length) tasks.push({
        key: 'approve:' + v.id, area: 'purchasing', kind: 'orders_to_approve', compliance: false,
        title: plural(waiting.length, 'supplier order') + ' waiting for approval',
        detail: 'Asked for by ' + [...new Set(waiting.map(o => o.requested_by).filter(Boolean))].slice(0, 3).join(', '),
        due: null, group: 'now',
        action: { path: '/purchasing', label: 'Look at them' },
      })
    }
    return tasks
  },

  // The cash-ups to do (R2: gone once submitted): the day's own, due when
  // the venue closes; yesterday's; and earlier days of the last week that
  // were never submitted, once the venue uses Cash Recon (a cash-up on any
  // day of these two weeks). Closed days need none. Each opens in place.
  // A venue that submits once a week (migration 259): a day is done once it
  // has figures, and last week's days still to submit are one task, from
  // the Monday (late from the Tuesday).
  async cash(ctx, v, s) {
    const days = Array.from({ length: CASH_DAYS_BACK + 1 }, (_, i) => addDays(s.date, i - CASH_DAYS_BACK))
    const open = await withTenant(ctx.tenantId, tx => openDatesOrNull(tx, ctx.tenantId, v.id, days))
    const isOpen = d => !open || open.includes(d)
    const monday = mondayOf(s.date)
    const weeks = await Promise.all([addDays(monday, -7), monday].map(w =>
      callApi(ctx, 'GET', `/api/venues/${v.id}/cash-recon/week/${w}`)))
    const status = new Map(weeks.flatMap(w => w.days || []).map(x => [x.date, x.status]))
    const inUse = [...status.values()].some(Boolean)
    const weekly = weeks[1]?.submit_mode === 'weekly'
    const yesterday = addDays(s.date, -1)
    const tasks = []
    if (weekly) {
      const lastMonday = addDays(monday, -7)
      const toSubmit = (weeks[0]?.days || []).filter(x => x.status === 'draft')
      if (toSubmit.length && s.date >= monday && monday <= s.today) {
        tasks.push({
          key: 'cash_week:' + lastMonday, area: 'cash', kind: 'cash_week', compliance: false,
          title: 'Send in last week\'s cash-up',
          detail: plural(toSubmit.length, 'day') + ' to send in, week of ' + shortDate(lastMonday),
          due: null, group: s.date > monday ? 'late' : 'now',
          action: { path: '/cash-recon', label: 'Open the week', ref: { week: lastMonday } },
        })
      }
    }
    for (const day of days) {
      if (!isOpen(day) || status.get(day) === 'submitted') continue
      // Weekly: a day with figures is done until the week is submitted.
      if (weekly && status.get(day)) continue
      // A day before the feed's is missed only once it has passed (a feed
      // for tomorrow doesn't count today as missed).
      if (day !== s.date && day >= s.today) continue
      if (day < yesterday && !inUse) continue
      const started = !!status.get(day)
      const action = { form: 'cash_up', label: started ? 'Carry on' : 'Do the cash-up', ref: { date: day } }
      if (day === s.date) {
        const sittings = await callApi(ctx, 'GET', `/api/venues/${v.id}/schedule/sittings-for-date?date=${day}`)
          .then(r => r.sittings).catch(() => [])
        const due = closingTime(sittings)
        const past = s.date < s.today
        tasks.push({
          key: 'cash_up:' + day, area: 'cash', kind: 'cash_up', compliance: false,
          title: s.date === s.today ? 'Today\'s cash-up' : 'Cash-up for ' + weekday(day),
          detail: started ? 'Started, not sent in' : weekly ? 'Not started (the week is sent in on Monday)' : 'Not started',
          due, group: past ? 'late' : due ? groupFor(due, s.now) : 'later',
          action,
        })
      } else {
        tasks.push({
          key: 'cash_up:' + day, area: 'cash', kind: 'cash_up', compliance: false,
          title: 'Cash-up for ' + (day === yesterday ? weekday(day) : shortDate(day)) + (weekly ? ' not done' : ' not sent in'),
          detail: started ? 'Started, not sent in' : 'Not started',
          due: null, group: 'late',
          action,
        })
      }
    }
    return tasks
  },

  // Last week's cash wages not all paid: cash due (total less bank) above
  // what was paid. They are paid in their own week, so by now they are late.
  async wages(ctx, v, s) {
    const week = addDays(mondayOf(s.date), -7)
    const report = await callApi(ctx, 'GET', `/api/venues/${v.id}/cash-recon/wages/${week}`)
    const unpaid = (report?.entries || []).map(e => Math.max(0,
      Math.round((num(e.total) || 0) * 100) - Math.round((num(e.bank_amount) || 0) * 100) - Math.round((num(e.cash_amount) || 0) * 100)))
    const owed = unpaid.filter(p => p > 0)
    if (!owed.length) return []
    const total = owed.reduce((a, b) => a + b, 0) / 100
    return [{
      key: 'wages:' + week, area: 'wages', kind: 'wages_to_pay', compliance: false,
      title: 'Wages to pay for the week of ' + shortDate(week),
      detail: (money(total) || '£' + total.toFixed(2)) + ' cash still to pay · ' + plural(owed.length, 'person', 'people'),
      due: null, group: 'late',
      action: { form: 'wages', label: 'Pay wages', ref: { week } },
    }]
  },

  async online_orders(ctx, v, s) {
    const board = await callApi(ctx, 'GET', `/api/orders?venue_id=${v.id}&date=${s.date}`)
    const waiting = (board?.orders || []).filter(o => o.status === 'placed')
    // New orders for days to come (New Year's Eve, ordered on the 29th) wait too: a task a day.
    const ahead = (board?.later || []).filter(d => d.fresh > 0 && d.date !== s.date).map(d => ({
      key: 'web_orders:' + v.id + ':' + d.date, area: 'online_orders', kind: 'online_orders', compliance: false,
      title: plural(d.fresh, 'online order') + ' for ' + shortDate(d.date) + ' waiting to be accepted',
      detail: null, due: null, group: 'now',
      action: { path: '/orders?venue=' + v.id + '&date=' + d.date, label: 'Open the board' },
    }))
    if (!waiting.length) return ahead
    return [...ahead, {
      key: 'web_orders:' + v.id, area: 'online_orders', kind: 'online_orders', compliance: false,
      title: plural(waiting.length, 'online order') + ' waiting to be accepted',
      detail: waiting.slice(0, 3).map(o => (o.source === 'gloriafood' ? 'GF ' : '#') + (o.order_number ?? '') + (o.guest_name ? ' ' + o.guest_name : '')).join(', '),
      due: null, group: 'now',
      action: { path: '/orders', label: 'Open the board' },
    }]
  },

  // Booking emails that failed or bounced on the feed's day (Email monitor's
  // log, read as the person). A failed email stays failed in the log, so
  // these are done by hand (MANUAL_DONE_KINDS) once someone has dealt with it.
  // The venue's log also holds its online order emails (a row's venue is its
  // booking's, else its order's): only the booking emails are listed here.
  async failed_emails(ctx, v, s) {
    const rows = await callApi(ctx, 'GET', `/api/email-monitoring/log?venue_id=${v.id}&limit=200`)
    return rows
      .filter(e => e.booking_id && ['failed', 'bounced'].includes(e.status) && e.venue_id === v.id && localParts(e.created_at, v.timezone).date === s.date)
      .slice(0, 10)
      .map(e => ({
        key: 'email_failed:' + e.id, area: 'failed_emails', kind: 'failed_email', compliance: false,
        title: 'Booking email ' + (e.status === 'bounced' ? 'bounced' : 'failed') + (e.guest_name ? ' for ' + e.guest_name : ''),
        detail: [e.subject, e.recipient, e.error ? String(e.error).slice(0, 80) : null].filter(Boolean).join(' · '),
        due: null, group: 'now',
        action: { path: '/email-monitoring', label: 'Look at it' },
      }))
  },

  // Reviews waiting in the To check inbox (Reviews): one task each, low
  // ratings now, the rest later. Gone once checked.
  async reviews(ctx, v, s) {
    const rows = await callApi(ctx, 'GET', `/api/reviews?venue_id=${v.id}&to_check=true&limit=10&sort=newest`)
    return rows.slice(0, 10).map(r => ({
      key: 'review:' + r.id, area: 'reviews', kind: 'review_to_check', compliance: false,
      title: 'Review to check: ' + r.rating + (Number(r.rating) === 1 ? ' star' : ' stars') + (r.reviewer_name ? ' from ' + r.reviewer_name : ''),
      detail: [r.platform, r.review_text ? String(r.review_text).replace(/\s+/g, ' ').slice(0, 90) : null].filter(Boolean).join(' · '),
      due: null, group: Number(r.rating) <= 2 ? 'now' : 'later',
      action: { path: '/reviews', label: 'Check it' },
    }))
  },

  // Signage screens that stopped answering while the venue trades (the Tech
  // board's own rule for online, shared/techBoard.js). Done by hand, or gone
  // once it answers again.
  async screens(ctx, v, s) {
    const board = await once(s, 'board', () => callApi(ctx, 'GET', `/api/tech-board/venues/${v.id}`))
    const out = []
    for (const x of board.screens || []) {
      if (!x.paired || x.state !== 'offline' || !(await offlineMatters(ctx, v, s, x.last_seen_at))) continue
      out.push({
        key: 'screen_offline:' + x.id, area: 'screens', kind: 'screen_offline', compliance: false,
        title: 'Signage screen offline: ' + x.name,
        detail: lastSeenText(x.last_seen_at, v.timezone) + ' · it keeps showing what it had; check its power and Wi-Fi',
        due: null, group: 'now',
        action: { path: '/pos/board', label: 'Look at it' },
      })
    }
    return out
  },

  // Tills, kitchen screens, kiosks and the venue hub that stopped answering
  // while the venue trades (the Tech board, shared/techBoard.js deviceOnline()).
  async devices(ctx, v, s) {
    const board = await once(s, 'board', () => callApi(ctx, 'GET', `/api/tech-board/venues/${v.id}`))
    const names = { terminal: 'Till', display: 'Customer display', kds: 'Kitchen screen', kiosk: 'Kiosk', hub: 'Venue hub' }
    const out = []
    for (const d of board.devices || []) {
      if (!d.paired || d.in_picture || deviceOnline(d) || !(await offlineMatters(ctx, v, s, d.last_seen_at))) continue
      out.push({
        key: 'device_offline:' + d.id, area: 'devices', kind: 'device_offline', compliance: false,
        title: (names[d.kind] || 'Device') + ' offline: ' + d.name,
        detail: lastSeenText(d.last_seen_at, v.timezone),
        due: null, group: 'now',
        action: { path: '/pos/board', label: 'Look at it' },
      })
    }
    return out
  },

  // Dishes sold out (on the till, online and signage screens), one task each:
  // put back on when there is more. Later, unless sold out since an earlier day.
  async sold_out(ctx, v, s) {
    const av = await callApi(ctx, 'GET', `/api/orders/availability/${v.id}`)
    const seen = new Map()
    for (const m of av.menus || []) for (const sec of m.sections || []) for (const i of sec.items || []) {
      if (!(i.sold_out || i.sold_out_until)) continue
      const name = String(i.name).trim()
      if (!seen.has(name.toLowerCase())) seen.set(name.toLowerCase(), i)
    }
    return [...seen.values()].slice(0, 10).map(i => ({
      key: 'sold_out:' + i.id, area: 'sold_out', kind: 'sold_out', compliance: false,
      title: i.name + ' is sold out',
      detail: i.sold_out_until ? 'Back on by itself at ' + localParts(i.sold_out_until, v.timezone).time + ' unless put back sooner' : 'Until someone puts it back',
      due: null, group: 'later',
      action: { form: 'sold_out', label: 'Put back on' },
    }))
  },

  // Next week's rota still empty from Thursday (late from Saturday), at a
  // venue with people on its rota. Gone once anyone is on it.
  async rota(ctx, v, s) {
    const day = new Date(s.date + 'T12:00:00Z').getUTCDay()   // 0 Sunday .. 6 Saturday
    if (![4, 5, 6, 0].includes(day)) return []
    const next = addDays(mondayOf(s.date), 7)
    const week = await callApi(ctx, 'GET', `/api/rota/venues/${v.id}/weeks/${next}`)
    if (!(week.staff || []).length || (week.entries || []).length) return []
    return [{
      key: 'rota_next_week:' + next, area: 'rota', kind: 'rota_not_ready', compliance: false,
      title: 'Next week\'s rota is empty',
      detail: 'Week of ' + shortDate(next) + ' · nobody is on it yet',
      due: null, group: day === 6 || day === 0 ? 'late' : 'now',
      action: { path: pageLink('/rota', { venue: v.id, week: next }), label: 'Do the rota' },
    }]
  },

  // Stock (inventory phase 4a): the count due on the venue's count day (a
  // stock setting) until that day's count, of the kind the venue counts, is
  // submitted (never a quick count of a few items), and counts waiting for
  // approval, for whoever may approve them (Stock manage, and not the counter
  // when a second person must approve). Phase 4b: each transfer sent to the
  // venue and not received yet, for whoever may receive it (Stock use). From
  // /api/stock as the person. The phone opens /stock links on its count page,
  // a transfer on the office's Stock page (admin/src/mobile/today.js).
  // Phase 6a: a closed period with flagged items not reviewed yet, for Stock
  // manage (who reviews them), opening the Variance tab at that period.
  async stock(ctx, v, s) {
    const t = await callApi(ctx, 'GET', `/api/stock/venues/${v.id}/today?date=${s.date}`)
    const tasks = []
    if (t.count_due && !s.closed && t.can_count) {
      const key = t.due?.kind === 'key'
      tasks.push({
        key: 'stock_count:' + v.id + ':' + s.date, area: 'stock', kind: 'stock_count_due', compliance: false,
        title: key ? 'Key items count due' + (t.due.key_list_name ? ': ' + t.due.key_list_name : '') : 'Stock count due',
        detail: t.draft ? 'Started: carry on counting, then send it in' : weekday(s.date) + ' is the count day',
        due: null, group: 'now',
        action: { path: '/stock?tab=counts&venue=' + v.id + (t.draft ? '&count=' + t.draft.id : ''), label: t.draft ? 'Carry on' : 'Start the count' },
      })
    }
    // Wave 6 (inventory.count-lists-rota): a count the rota asked for on an earlier day and nobody
    // took is chased, late, until a count that clears it is submitted (also on a closed day).
    if (t.missed && t.can_count) {
      const m = t.missed
      tasks.push({
        key: 'stock_count_missed:' + v.id + ':' + m.day, area: 'stock', kind: 'stock_count_missed', compliance: false,
        title: (m.kind === 'key' ? 'Key items count missed' + (m.key_list_name ? ': ' + m.key_list_name : '') : 'Stock count missed'),
        detail: weekday(m.day) + '\'s count wasn\'t done' + (m.days_ago > 1 ? ' (' + m.days_ago + ' days ago)' : '') + ': count now',
        due: null, group: 'late',
        action: { path: '/stock?tab=counts&venue=' + v.id + (t.draft ? '&count=' + t.draft.id : ''), label: t.draft ? 'Carry on' : 'Count now' },
      })
    }
    for (const c of t.waiting.filter(x => x.can_approve)) {
      tasks.push({
        key: 'stock_approve:' + c.id, area: 'stock', kind: 'stock_count_to_approve', compliance: false,
        title: (c.kind === 'key' ? 'Key items count' : 'Stock count') + ' to approve',
        detail: 'Sent in' + (c.submitted_by ? ' by ' + c.submitted_by : '') + (c.submitted_at ? ' on ' + shortDate(localParts(c.submitted_at, v.timezone).date) : ''),
        due: null, group: 'now',
        action: { path: '/stock?tab=counts&venue=' + v.id + '&count=' + c.id, label: 'Review it' },
      })
    }
    // Phase 6a: a closed period with flagged items nobody has reviewed (Stock manage reviews them on the Variance tab).
    for (const p of t.can_manage ? t.variance || [] : []) {
      tasks.push({
        key: 'stock_variance:' + p.id, area: 'stock', kind: 'stock_variance_to_review', compliance: false,
        title: 'Variance to review',
        detail: plural(p.unreviewed, 'flagged item') + ' not reviewed · period to ' + shortDate(localParts(p.to_at, v.timezone).date),
        due: null, group: 'now',
        action: { path: '/stock?tab=variance&venue=' + v.id + '&period=' + p.id, label: 'Review it' },
      })
    }
    // Wave 6 (inventory.transfer-notices): part of it taken in already; late once in transit past a day.
    for (const x of t.can_count ? t.incoming || [] : []) {
      tasks.push({
        key: 'stock_transfer:' + x.id, area: 'stock', kind: 'stock_transfer_to_receive', compliance: false,
        title: (x.part ? 'Rest of a transfer to receive from ' : 'Transfer to receive from ') + x.from_name,
        detail: 'Transfer ' + x.number + ' · ' + x.lines + (x.lines === 1 ? ' item' : ' items') + ' · sent ' + shortDate(localParts(x.sent_at, v.timezone).date) + (x.sent_by ? ' by ' + x.sent_by : '')
          + (x.late ? ' · on its way for ' + transitText(x.transit_hours) : ''),
        due: null, group: x.late ? 'late' : 'now',
        action: { path: '/stock?tab=transfers&venue=' + v.id + '&transfer=' + x.id, label: 'Receive it' },
      })
    }
    // A central kitchen (migration 420): what the venues asked for, one card for a day.
    const waiting = t.can_count ? t.to_send || [] : []
    for (const day of [...new Set(waiting.map(a => a.day))]) {
      const of = waiting.filter(a => a.day === day)
      tasks.push({
        key: 'kitchen_send:' + v.id + ':' + day, area: 'stock', kind: 'kitchen_to_send', compliance: false,
        title: 'Send ' + (day < s.date ? shortDate(day) + '\'s' : 'today\'s') + ' food to ' + (of.length === 1 ? of[0].to_name : plural(of.length, 'venue')),
        detail: of.map(a => a.to_name + (a.part ? ' (part sent)' : '')).join(', ').slice(0, 160),
        due: null, group: day < s.date ? 'late' : 'now',
        action: { path: '/stock?tab=kitchen&venue=' + v.id + '&date=' + day, label: 'Open the list' },
      })
    }
    // The prep and thaw list (migration 451): one card while anything is left on it, by its first start time.
    if (t.prep?.todo && !s.closed && t.can_count) {
      const by = t.prep.by ? localParts(t.prep.by, v.timezone) : null
      const due = by?.date === s.date ? by.time : null
      tasks.push({
        key: 'prep_list:' + v.id + ':' + t.prep.day, area: 'stock', kind: 'prep_to_do', compliance: false,
        title: plural(t.prep.todo, 'thing') + ' to prep or take out',
        detail: (t.prep.names.slice(0, 4).join(', ') + (t.prep.names.length > 4 ? ' and ' + (t.prep.names.length - 4) + ' more' : '')).slice(0, 160),
        due, group: groupFor(due, s.now, { overdue: t.prep.late > 0 }),
        action: { path: '/stock?tab=prep&venue=' + v.id, label: 'Open the list' },
      })
    }
    // Wave 6: chased at the sender too, once it has been in transit past a day.
    for (const x of t.can_count ? t.outgoing_late || [] : []) {
      tasks.push({
        key: 'stock_transfer_late:' + x.id, area: 'stock', kind: 'stock_transfer_in_transit', compliance: false,
        title: 'Transfer to ' + x.to_name + ' not received yet',
        detail: 'Transfer ' + x.number + ' · on its way for ' + transitText(x.transit_hours) + ' · ask ' + x.to_name + ' to receive it, or cancel it',
        due: null, group: 'late',
        action: { path: '/stock?tab=transfers&venue=' + v.id + '&transfer=' + x.id, label: 'Look at it' },
      })
    }
    // Wave 6: the sender is told a transfer arrived (and whether any of it didn't), for two days.
    for (const x of t.can_count ? t.arrived || [] : []) {
      tasks.push({
        key: 'stock_transfer_arrived:' + x.id, area: 'stock', kind: 'stock_transfer_arrived', compliance: false,
        title: 'Transfer ' + x.number + ' arrived at ' + x.to_name,
        detail: (x.short_lines ? plural(x.short_lines, 'item') + ' short: lost on the way' : 'All of it arrived')
          + ' · received ' + shortDate(localParts(x.received_at, v.timezone).date) + (x.received_by ? ' by ' + x.received_by : ''),
        due: null, group: 'later',
        action: { path: '/stock?tab=transfers&venue=' + v.id + '&transfer=' + x.id, label: 'Look at it' },
      })
    }
    return tasks
  },

  // Costing (inventory phase 6b): the venue's dishes over their cost target now (its live menus at
  // each order type, at today's standard prices, each at its worst), for Costing view; one card a
  // day, opening Menu margins at the venue. From /api/stock/venues/:id/cost-targets as the person.
  // Price creep (inventory phase 7b) extends the same card rather than adding one: the cost alerts
  // at the venue nobody has marked seen ("2 dishes crossed 35% since 1 Dec: Chicken thighs up 12%",
  // /api/cost-alerts/summary) are added to its words, it opens the alerts, and its key carries the
  // newest alert at the venue (seen or not: latest_id), so a crossing after the card was skipped or
  // done brings it back, and marking the alerts seen leaves the card done or skipped.
  async costing(ctx, v, s) {
    const [r, alerts] = await Promise.all([
      callApi(ctx, 'GET', `/api/stock/venues/${v.id}/cost-targets`),
      callApi(ctx, 'GET', `/api/cost-alerts/summary?venue_id=${v.id}`).catch(() => null),
    ])
    const list = r.dishes || []
    if (!list.length) return []
    const over = list.filter(d => d.band === 'over').length
    const crept = alerts?.count > 0 ? alerts : null
    return [{
      key: 'costing_over_target:' + v.id + ':' + s.date + (alerts?.latest_id ? ':' + alerts.latest_id : ''), area: 'costing', kind: 'dishes_over_target', compliance: false,
      title: plural(list.length, 'dish', 'dishes') + ' over the cost target',
      detail: list.slice(0, 3).map(d => d.name + ' ' + d.cost_pct + '%').join(' · ') + (list.length > 3 ? ' · and ' + (list.length - 3) + ' more' : '') +
        (over ? ' · ' + over + ' over the limit' : '') + (crept ? ' · ' + crept.words : ''),
      due: null, group: 'later',
      action: crept
        ? { path: '/menu-margins?venue=' + v.id + '&alerts=1', label: 'See what crossed' }
        : { path: '/menu-margins?venue=' + v.id, label: 'See the margins' },
    }]
  },

  // Allergen checks to review (inventory phase 8b, migration 317): the open checks of dishes sold at
  // the venue that a change opened, opened again or changed (a supplier price, a product's allergens,
  // the usual supplier, a substitute delivered, a recipe, a link or an option rule), and (migration 318)
  // the calorie figures the same changes opened, for whoever may decide them (Recipes manage and Menus
  // manage). From /api/allergen-checks/summary as the person; one card, its key carrying the newest
  // change, so a change after the card was skipped or done brings it back. Opens the Allergens tab.
  async allergen_checks(ctx, v, s) {
    const r = await callApi(ctx, 'GET', `/api/allergen-checks/summary?venue_id=${v.id}`)
    const kcal = r.calories?.count || 0
    if (!r.can_decide || (!r.count && !kcal)) return []
    const latest = [r.latest_at, r.calories?.latest_at].filter(Boolean).map(t => new Date(t).getTime()).sort((a, b) => b - a)[0]
    const dishes = r.dishes.map(d => d.dish)
    const what = [r.count ? plural(r.count, 'dish\'s', 'dishes\'') + ' allergens' : null, kcal ? plural(kcal, 'calorie figure') : null].filter(Boolean).join(' and ')
    return [{
      key: 'allergen_checks:' + v.id + ':' + (latest || 0), area: 'allergen_checks', kind: 'allergen_checks_to_review', compliance: false,
      title: 'Allergen checks to review',
      detail: what + ' to look at again' + (dishes.length ? ': ' + dishes.slice(0, 3).join(', ') + (r.count > 3 ? ' and ' + (r.count - 3) + ' more' : '') : '')
        + ((r.words || r.calories?.words) ? ' · ' + (r.words || r.calories.words) : ''),
      due: null, group: 'now',
      action: { path: '/recipes?tab=allergens&changed=1', label: 'Review them' },
    }]
  },

  // Gift vouchers (step P2): from /api/vouchers/today as the person (vouchers View). Vouchers are the
  // group's, so the group's own matters (emails that couldn't be sent, vouchers on hold for a card
  // dispute, and vouchers Head office sold that are expiring) show at its home venue only, once; a
  // venue's own expiring vouchers and the Other voucher payments taken there show at that venue.
  //   vouchers_expiring          one card a day: value left expiring in the next 7 days (Manage: extending);
  //                              several open the Vouchers tab on that 7-day filter (?expiring=7)
  //   voucher_emails_failed      one card, its key the newest failure, so a new one brings it back (Use: re-send)
  //   voucher_dispute            one card a voucher (Manage plus owner or admin: the hold, the refund)
  //   voucher_payment_to_settle  one card a payment: a till's Other voucher payment naming one of ours
  //                              (Manage plus owner or admin: the adjust)
  async vouchers(ctx, v, s) {
    const r = await callApi(ctx, 'GET', `/api/vouchers/today?venue_id=${v.id}`)
    const tasks = []
    const open = id => '/vouchers?voucher=' + id
    if (r.expiring?.length) {
      const pence = r.expiring.reduce((n, x) => n + x.balance_pence, 0)
      const first = r.expiring[0]
      tasks.push({
        key: 'vouchers_expiring:' + v.id + ':' + s.date, area: 'vouchers', kind: 'vouchers_expiring', compliance: false,
        title: plural(r.expiring.length, 'gift voucher') + ' expiring this week',
        detail: money(pence / 100) + ' left on ' + (r.expiring.length === 1 ? 'it' : 'them') + ' · ' + r.expiring.slice(0, 3).map(x => x.voucher_no).join(', ')
          + (r.expiring.length > 3 ? ' and ' + (r.expiring.length - 3) + ' more' : '') + ' · first on ' + shortDate(localParts(first.expires_at, v.timezone).date),
        due: null, group: 'later',
        action: r.expiring.length === 1 ? { path: open(first.id), label: 'Open it' } : { path: '/vouchers?expiring=' + r.days, label: 'See them' },
      })
    }
    if (r.failed_emails?.length) {
      const e = r.failed_emails[0]
      const vouchers = [...new Set(r.failed_emails.map(x => x.voucher_no))]
      tasks.push({
        key: 'voucher_emails_failed:' + e.id, area: 'vouchers', kind: 'voucher_emails_failed', compliance: false,
        title: plural(r.failed_emails.length, 'gift voucher email') + ' couldn\'t be sent',
        detail: vouchers.slice(0, 3).join(', ') + (vouchers.length > 3 ? ' and ' + (vouchers.length - 3) + ' more' : '') + ' · open the voucher to see why and send it again',
        due: null, group: 'now',
        action: vouchers.length === 1 ? { path: open(e.voucher_id), label: 'Open the voucher' } : { path: '/vouchers', label: 'See the vouchers' },
      })
    }
    for (const d of r.disputed || []) {
      tasks.push({
        key: 'voucher_dispute:' + d.id, area: 'vouchers', kind: 'voucher_dispute', compliance: false,
        title: 'Gift voucher ' + d.voucher_no + ' on hold: card payment disputed',
        detail: money(d.balance_pence / 100) + ' left on it · on hold since ' + shortDate(localParts(d.frozen_at, v.timezone).date) + ' · answer the dispute in Stripe',
        due: null, group: 'now', act: r.can_settle,
        action: { path: open(d.id), label: 'Open the voucher' },
      })
    }
    for (const p of r.payments || []) {
      tasks.push({
        key: 'voucher_payment:' + p.id, area: 'vouchers', kind: 'voucher_payment_to_settle', compliance: false,
        title: 'Other voucher payment to settle',
        detail: money(p.amount / 100) + (p.check_number != null ? ' on check ' + p.check_number : '') + ' · names gift voucher ' + p.voucher_no
          + (p.at ? ' · ' + shortDate(localParts(p.at, v.timezone).date) : '') + ' · adjust the voucher to take it off',
        due: null, group: 'now', act: r.can_settle,
        action: { path: open(p.voucher_id), label: 'Adjust the voucher' },
      })
    }
    return tasks
  },
}

/**
 * The day's sales so far, by till (sales import phase 4): our till's net
 * sales for its trading day of that date (the till's own day figures) and
 * another till's stored sales (Loyverse: its net sales, after refunds, from
 * GET /api/integrations/venues/:id/day), each through its route as the
 * person. { total_pence, currency, sources: [{ key, label, net_pence,
 * synced }] }, or null when no till has a day for it.
 */
async function daySales(ctx, v, date) {
  const [days, other] = await Promise.all([
    callApi(ctx, 'GET', `/api/pos/venues/${v.id}/days?limit=14`).catch(() => []),
    callApi(ctx, 'GET', `/api/integrations/venues/${v.id}/day?date=${date}`).catch(() => null),
  ])
  const sources = []
  const ours = (days || []).find(d => d.business_date === date)
  if (ours) {
    const r = await callApi(ctx, 'GET', `/api/pos/venues/${v.id}/days/${ours.id}`)
    sources.push({ key: 'macaroonie', label: 'Till', net_pence: Number(r.figures?.sales?.net) || 0, synced: true })
  }
  if (other?.linked && (other.synced || other.figures.receipts)) {
    sources.push({ key: other.system, label: other.label, net_pence: other.figures.net_sales, synced: !!other.covered })
  }
  if (!sources.length) return null
  return { total_pence: sources.reduce((n, x) => n + x.net_pence, 0), currency: v.currency || other?.currency || 'GBP', sources }
}

/**
 * H2: the day at a glance (bookings and who is working, from Pepper's own
 * reading tools) and the week ahead (the weather and local news from Local
 * info, through its own route as the person: weekAhead() in shared/localInfo.js).
 */
async function summary(ctx, v, s) {
  const tool = (list, name) => list.find(t => t.name === name)
  const can = module => (s.levels[module] || 'none') !== 'none'
  const out = {}
  const [bookings, staff, local, sales, cost] = await Promise.allSettled([
    can('bookings') ? tool(staffTools, 'day_overview').run(ctx, { venue_id: v.id, date: s.date }) : null,
    can('rota') ? tool(rotaTools, 'whos_working').run(ctx, { venue: v.id, date: s.date }) : null,
    can('local_info')
      ? callApi(ctx, 'GET', `/api/local-info/items?venue_id=${v.id}&from=${s.date}&to=${addDays(s.date, WEEK_DAYS - 1)}`)
      : null,
    can('pos_reports') ? daySales(ctx, v, s.date) : null,
    // Theoretical food cost of the week the day is in (inventory.sold-margins-more): Costing and Till
    // reports view, as the route asks. Today is left for the route to place: the venue's trading week.
    can('costing') && can('pos_reports')
      ? callApi(ctx, 'GET', `/api/stock/venues/${v.id}/food-cost/week?brief=1${s.date === s.today ? '' : '&start=' + s.date}`)
      : null,
  ])
  if (cost.status === 'fulfilled' && cost.value?.theoretical?.theoretical_pct != null) {
    const c = cost.value
    out.food_cost = {
      week_start: c.week_start, theoretical_pct: c.theoretical.theoretical_pct, drink_pct: c.drink?.theoretical?.theoretical_pct ?? null,
      reads_low: [c.theoretical, c.drink?.theoretical].some(t => t?.uncosted_units > 0 || t?.left_out_units > 0),
    }
  }
  if (sales.status === 'fulfilled' && sales.value) out.sales = sales.value
  if (bookings.status === 'fulfilled' && bookings.value) {
    const d = bookings.value
    const live = d.list.filter(b => !['cancelled', 'no_show'].includes(b.status))
    out.bookings = {
      count: d.bookings, covers: d.covers,
      big_parties: live.filter(b => b.party_size >= BIG_PARTY).slice(0, 5)
        .map(b => ({ time: b.time, guest: b.guest_name, party_size: b.party_size })),
    }
  }
  if (staff.status === 'fulfilled' && staff.value) {
    const w = staff.value
    out.staff = { working: (w.working || []).length, open: w.open !== false }
  }
  if (local.status === 'fulfilled' && local.value) {
    out.local = weekAhead(local.value.items || [], s.date, { days: WEEK_DAYS, headlines: HEADLINES })
  }
  return out
}

/**
 * The feed for one venue and day. `levels` are the person's module levels
 * (permissionLevels()); `time` (HH:MM) is the moment to judge against, and
 * defaults to the venue's time now (a past day = all due, a future one = none yet).
 */
export async function opsToday(ctx, venue, { date, time, levels }) {
  const now = localParts(new Date(), venue.timezone)
  const day = date || now.date
  const at = time || (day < now.date ? '23:59' : day > now.date ? '00:00' : now.time)
  const [closed] = await Promise.all([
    callApi(ctx, 'GET', `/api/hs-settings?venue_id=${venue.id}&date=${day}`).then(r => !!r.closed).catch(() => false),
  ])
  const s = { date: day, now: at, today: now.date, closed, levels, memo: {}, gaps: [] }

  const tasks = []
  const notIncluded = []
  const errors = []
  // Inventory phase 6b: the stock and costing set-up gaps (no storage areas, best sellers with no
  // recipe, items in recipes with no price), for whoever manages any of their modules whatever
  // their Stock level; the route sends only the gaps of the modules the person manages.
  const stockGaps = STOCK_GAP_MODULES.some(m => permissionAtLeast(levels[m], 'manage'))
    ? callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/setup-gaps`).then(r => { for (const g of r.gaps || []) s.gaps.push(g) }).catch(() => {})
    : null
  await Promise.all([stockGaps, ...Object.entries(SOURCES).map(async ([area, fn]) => {
    if ((levels[AREAS[area]] || 'none') === 'none') { notIncluded.push(area); return }
    try {
      for (const t of await fn(ctx, venue, s)) {
        // can_act: the person can do it here, not only look (U1): Use where
        // the module offers it (checks, checklists, H&S actions), else Manage.
        // can_change: the person can assign, snooze or skip it (the task
        // store): Use where the module offers it, else Manage (stateLevel()).
        const module = moduleOf(t)
        const level = taskLevel(t)
        // act: false from a source whose work needs more than a module level (a voucher's adjust
        // and hold are owner or admin too, gift vouchers P2): the person sees it, can't do it here.
        const { act, ...task } = t
        tasks.push({ ...task, can_act: act !== false && permissionAtLeast(levels[module], level || workLevel(module)), can_change: canChange(levels, module, level) })
      }
    } catch (err) {
      if (err instanceof ToolError && err.status === 403) notIncluded.push(area)
      else errors.push({ area, message: err instanceof ToolError ? err.message : 'Couldn\'t load this part' })
    }
  })])

  // C6: one card per key, whichever source found it.
  const byKey = new Map()
  for (const t of tasks) if (!byKey.has(t.key)) byKey.set(t.key, t)
  // The task store: owners shown, snoozed / skipped / done set aside.
  const states = await loadStates(ctx.tenantId, venue.id)
  const applied = applyStates([...byKey.values()], states, {
    date: day, isToday: day === now.date, me: ctx.principal?.sub || null, tz: venue.timezone, today: now.date,
  })
  const list = sortTasks(applied.tasks)
  const counts = Object.fromEntries(GROUPS.map(g => [g, list.filter(t => t.group === g).length]))

  return {
    venue: { id: venue.id, name: venue.name, timezone: venue.timezone },
    date: day, day: longDate(day), now: at, is_today: day === now.date, closed,
    summary: await summary(ctx, venue, s).catch(() => ({})),
    tasks: list, counts, aside: applied.aside,
    ...(s.gaps.length ? { gaps: s.gaps } : {}),
    ...(notIncluded.length ? { not_included: notIncluded.sort() } : {}),
    ...(errors.length ? { errors } : {}),
  }
}

/** The modules the feed reads, for permissionLevels(). */
export const OPS_MODULES = [...new Set([...Object.values(AREAS), 'purchasing_approve', 'bookings', 'rota', 'local_info', 'pos_reports'])]

// The modules the stock and costing set-up gaps are for (setupGaps() in services/stockFoodCostSvc.js,
// read through GET /api/stock/venues/:id/setup-gaps): Home offers each to whoever manages its own.
export const STOCK_GAP_MODULES = ['stock', 'recipes', 'purchasing_setup']

/**
 * What Home (GET /api/ops/today) asks permissionLevels() for: the feed's modules and every module a
 * set-up gap is for, since Home's suggestions offer a gap only to whoever manages its module (a level
 * not asked for reads as none). Not OPS_MODULES itself: Pepper lists its task tools by that.
 */
export const HOME_MODULES = [...new Set([...OPS_MODULES, ...STOCK_GAP_MODULES])]
