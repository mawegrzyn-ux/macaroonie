// src/ai/tools/stockManage.js
//
// What a stock manager decides, for Pepper (inventory.pepper-stock-manage,
// wave 10): each through the Stock page's own route as the person, so Stock
// Manage, the second person rule and the history are the page's.
//
//   stock_counts         the counts waiting for approval (or being counted) at a
//                        venue, one with its differences                      read
//   approve_count        a count waiting for approval: the card shows what was
//                        counted against what was expected              consequential
//   adjust_stock         an item put right by a figure, with a reason; Undo
//                        reverses it, dated as the adjustment was          reversible
//   change_storage_areas a venue's storage areas: new ones, renamed, their items
//                        and their order. Taking one away stays on the page  consequential
//   close_stock_period   an open stock period closed: its figures freeze consequential
//
// Each card pins a stamp of what it showed (`seen`, sameAsCard()): Confirm
// works the plan out again and refuses when it is another. Approve and Close
// send the route's own stamp too, checked under its lock. Blind counts: a
// count still being counted shows nothing expected here either.

import { z } from 'zod'
import { callApi, requireStaffPermission, ToolError } from '../context.js'
import { VenueText, RealDate, TimeStr, venueFor, pickByName, plural, audited, localParts, longDate, SeenPin, PinnedId, cardStamp, sameAsCard } from './util.js'
import { pickItem, stockList, at, varianceWords } from './stock.js'
import { formatBase, UNITS } from '../../../../shared/procurement.js'
import { entriesToBase, entriesText, unitChoice, signedBase } from '../../../../shared/stock.js'
import { pounds } from '../../../../shared/costing.js'

const MAX_LINES = 15
const manage = ctx => requireStaffPermission(ctx, 'stock', 'manage')
const tzOf = venue => venue.timezone || 'Europe/London'
const more = (list, max = MAX_LINES) => (list.length > max ? [...list.slice(0, max), 'and ' + (list.length - max) + ' more on the Stock page'] : list)
const countName = c => (c.kind === 'full' ? 'full count' : c.key_list_name ? c.key_list_name + ' count' : 'count of a few items')

export const order = 83
export const promptLines = [
  'Stock, for a manager: stock_counts (counts waiting for approval, with what was counted against what was expected), ' +
    'approve_count, adjust_stock (an item put right by a figure, with a reason), change_storage_areas (add, rename, order and ' +
    'fill a venue\'s storage areas), close_stock_period (a period between two full counts closed, its figures frozen).',
]
export const promptNotes = [
  'Approving a count, adjusting stock and closing a period are the person\'s decisions: show what stock_counts or ' +
    'variance_summary says when they ask, never suggest that a count is right. adjust_stock takes only the figure and the ' +
    'reason they give; when they say how much there is now, that is a count (count_stock), never an adjustment you work out. ' +
    'Sending a count back, undoing an approval, taking a storage area away and reopening a period are done on the Stock page.',
]

/** The count waiting for approval that is meant: the one the card pinned, else by its kind, its list, its day and time. */
async function pickCount(ctx, venue, input) {
  const all = await callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/counts`)
  if (input.count_id) {
    const c = all.find(x => x.id === input.count_id)
    if (c?.status === 'submitted') return c
    throw new ToolError('That count changed since this card was made: it isn\'t waiting for approval any more, so nothing was done.', 409)
  }
  const list = all.filter(c => c.status === 'submitted')
  if (!list.length) throw new ToolError('No count is waiting for approval at ' + venue.name + '.', 404)
  let hits = list
  if (input.kind) hits = hits.filter(c => (input.kind === 'full' ? c.kind === 'full' : c.kind !== 'full'))
  if (input.list) hits = hits.filter(c => (c.key_list_name || '').toLowerCase().includes(input.list.toLowerCase()))
  if (input.counted_on) hits = hits.filter(c => localParts(c.counted_at, tzOf(venue)).date === input.counted_on)
  if (input.counted_time) hits = hits.filter(c => localParts(c.counted_at, tzOf(venue)).time === input.counted_time)
  if (hits.length === 1) return hits[0]
  const say = cs => cs.map(c => countName(c) + ', ' + at(c.counted_at, tzOf(venue)) + (c.submitted_by || c.started_by ? ' by ' + (c.submitted_by || c.started_by) : '')).join('; ')
  throw new ToolError((hits.length ? 'More than one count is' : 'No count like that is') + ' waiting for approval at ' + venue.name + ': ' + say(hits.length ? hits : list) + '. Which one?', hits.length ? 409 : 404)
}

/**
 * One count's differences in words, the biggest first: by value when every one
 * has a value this person may see, else by how much of the item it is (a
 * manager with no Costing view signs a count off too). "Rice: 17.5 kg counted, 20 kg expected (-2.5 kg, -£3.00)".
 */
function differences(c) {
  const rows = (c.review?.rows || []).filter(r => r.diff || r.expected == null)
  const share = r => (r.expected == null ? 1 : Math.abs(r.diff) / Math.max(Math.abs(r.expected), Math.abs(r.counted)))
  const size = rows.every(r => r.value != null) ? r => Math.abs(r.value) : share
  return [...rows].sort((a, b) => size(b) - size(a) || a.name.localeCompare(b.name)).map(r => r.name + ': ' + formatBase(r.counted, r.base_unit) + ' counted, ' +
    (r.expected == null ? 'never counted here before' : formatBase(r.expected, r.base_unit) + ' expected (' + signedBase(r.diff, r.base_unit) +
      (r.value != null ? ', ' + pounds(r.value) : '') + ')'))
}
const totalsText = c => (c.sees_values && c.review?.totals.valued
  ? 'Together ' + pounds(c.review.totals.net) + ' (' + pounds(c.review.totals.loss) + ' missing, ' + pounds(c.review.totals.gain) + ' found)' : null)
const zerosOf = c => c.lines.filter(l => l.confirmed_zero).map(l => c.items[l.item_id]?.name).filter(Boolean)
const laterText = (c, venue) => (c.later_count
  ? 'A later count is approved already (' + countName(c.later_count) + ', ' + at(c.later_count.counted_at, tzOf(venue)) + '): what that one counted keeps its figures' : null)

/** What approving a full count does to the stock periods, in words (periodsForCount()), or null. */
async function periodSays(ctx, venue, c) {
  if (c.kind !== 'full') return null
  const { current, periods } = await callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/periods`)
  const t = new Date(c.counted_at).getTime()
  const inside = periods.find(p => new Date(p.from_at).getTime() < t && new Date(p.to_at).getTime() > t)
  if (inside) return inside.status === 'closed' ? 'It is inside a closed stock period, whose figures stand' : 'The open stock period it falls in is split in two here'
  return current && new Date(current.from_at).getTime() < t ? 'The stock period since the last full count ends here' : null
}
const onHandSays = c => (c.later_count ? 'On hand changes only for items the later count didn\'t have' : 'On hand becomes what was counted')

async function approvePlan(ctx, input) {
  await manage(ctx)
  const venue = await venueFor(ctx, input.venue)
  const row = await pickCount(ctx, venue, input)
  const c = await callApi(ctx, 'GET', '/api/stock/counts/' + row.id)
  if (!c.can_approve) throw new ToolError((c.approve_problem || 'You can\'t approve this count') + '.', 403)
  return { venue, c, seen: c.stamp }
}

async function adjustPlan(ctx, input) {
  await manage(ctx)
  const venue = await venueFor(ctx, input.venue)
  const st = await stockList(ctx, venue)
  const item = pickItem(st.items, input.item)
  const unit = unitChoice(item.units, input.unit || item.base_unit)
  if (!unit) throw new ToolError(item.name + ' has no size for ' + input.unit + ': use ' + item.units.map(u => u.key).join(', ') + '.', 422)
  const r = entriesToBase([{ qty: input.qty, unit: unit.key }], item.units, item)
  if (r.problem) throw new ToolError(r.problem + '.', 422)
  const sign = input.change === 'take_off' ? -1 : 1
  const text = entriesText(r.entries) + (UNITS[unit.key] ? '' : ' = ' + formatBase(r.qty_base, item.base_unit))
  // Counted again since the card: the count found what is there, so this would put it wrong. On hand itself moves with every sale.
  const seen = cardStamp([venue.id, item.id, item.counted_at ? new Date(item.counted_at).toISOString() : null, sign * r.qty_base, input.reason])
  return { venue, item, unit, sign, qty_base: r.qty_base, text, seen }
}

const lower = s => String(s).trim().toLowerCase()

/** The storage areas as they will be: what each named one becomes, and the order. */
async function areasPlan(ctx, input) {
  await manage(ctx)
  if (!input.areas?.length && !input.order?.length) throw new ToolError('Say which areas to add or change, or their order.', 422)
  const venue = await venueFor(ctx, input.venue)
  const [have, st] = await Promise.all([callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/areas`), stockList(ctx, venue)])
  const steps = []
  const lines = []
  const warnings = []
  const names = new Map(have.map(a => [a.id, a.name]))
  for (const a of input.areas || []) {
    const old = have.find(x => lower(x.name) === lower(a.name)) || null
    if (steps.some(s => lower(s.said) === lower(a.name))) throw new ToolError(a.name + ' is said twice.', 422)
    if (!old && (a.rename_to || a.take_out_items?.length)) throw new ToolError('No storage area called "' + a.name + '" at ' + venue.name + '. There is: ' + (have.map(x => x.name).join(', ') || 'none yet') + '.', 404)
    const name = a.rename_to || old?.name || a.name
    const taken = a.rename_to && have.find(x => x.id !== old.id && lower(x.name) === lower(name))
    if (taken) throw new ToolError(taken.name + ' is another area\'s name now: rename that one first, then ' + old.name + '.', 409)
    const adds = (a.add_items || []).map(t => pickItem(st.items, t))
    const outs = (a.take_out_items || []).map(t => pickByName(old.items.map(i => ({ ...i, id: i.item_id })), t, i => i.name, 'item in ' + old.name, old.name + ' has no items.'))
    const now = old ? old.items.map(i => i.item_id) : []
    const fresh = [...new Map(adds.map(i => [i.id, i])).values()].filter(i => !now.includes(i.id))
    if (outs.some(o => adds.some(i => i.id === o.id))) throw new ToolError('An item is both put in and taken out of ' + name + '.', 422)
    const ids = [...now.filter(id => !outs.some(o => o.id === id)), ...fresh.map(i => i.id)]
    if (!old) {
      lines.push('New area: ' + name + (fresh.length ? ', with ' + fresh.map(i => i.name).join(', ') : ', no items in it yet'))
      const near = have.find(x => lower(x.name).replace(/[^a-z0-9]/g, '') === lower(a.name).replace(/[^a-z0-9]/g, ''))
      if (near) warnings.push(venue.name + ' has an area called ' + near.name + ' already')
    } else {
      if (name !== old.name) lines.push(old.name + ' renamed to ' + name)
      if (fresh.length) lines.push(name + ': put in ' + fresh.map(i => i.name).join(', '))
      if (outs.length) lines.push(name + ': taken out ' + outs.map(i => i.name).join(', '))
    }
    steps.push({ said: a.name, id: old?.id ?? null, name, renamed: !!old && name !== old.name, items: !old ? (ids.length ? ids : null) : fresh.length || outs.length ? ids : null, was: now })
    if (old) names.set(old.id, name)
  }
  const after = [...have.map(a => names.get(a.id)), ...steps.filter(s => !s.id).map(s => s.name)]
  const twice = after.find((n, i) => after.findIndex(x => lower(x) === lower(n)) !== i)
  if (twice) throw new ToolError(venue.name + ' would have two areas called ' + twice + '.', 409)
  let sorted = null
  if (input.order?.length) {
    const rows = after.map(n => ({ id: null, name: n }))
    const first = input.order.map(t => pickByName(rows, t, r => r.name, 'storage area').name)
    if (new Set(first).size !== first.length) throw new ToolError('An area is in the order twice.', 422)
    sorted = [...first, ...after.filter(n => !first.includes(n))]
    if (sorted.join('|') === after.join('|')) sorted = null
    else lines.push('In this order: ' + sorted.join(', '))
  }
  if (!lines.length) throw new ToolError('Nothing to change: ' + venue.name + '\'s storage areas are like that already.', 422)
  return { venue, have, steps, sorted, lines, warnings, seen: cardStamp([venue.id, have.map(a => [a.id, a.name, a.items.map(i => i.item_id)]), steps, sorted]) }
}

async function closePlan(ctx, input) {
  await manage(ctx)
  const venue = await venueFor(ctx, input.venue)
  const { periods } = await callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/periods`)
  const open = periods.filter(p => p.status === 'open')
  if (!open.length) {
    throw new ToolError(periods.length ? venue.name + ' has no open stock period: every one is closed.' : venue.name + ' has no stock period yet: one runs between two approved full counts.', 404)
  }
  const end = p => localParts(p.to_at, tzOf(venue))
  const hits = input.period_id ? open.filter(p => p.id === input.period_id)
    : open.filter(p => (!input.ended_on || end(p).date === input.ended_on) && (!input.ended_time || end(p).time === input.ended_time))
  if (input.period_id && !hits.length) throw new ToolError('That period changed since this card was made: it isn\'t open any more, so nothing was done.', 409)
  if (hits.length !== 1) {
    throw new ToolError((hits.length ? 'More than one period is open at ' : 'No open period ended then at ') + venue.name + ', ended ' + open.map(p => at(p.to_at, tzOf(venue))).join('; ') + '. Which one, by when it ended?', hits.length ? 409 : 404)
  }
  const v = await callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/variance?period=${hits[0].id}`)
  if (!v.can_close) throw new ToolError('This period can\'t be closed now.', 409)
  // The days on the venue's own clock: a count after midnight ended it that day.
  const words = longDate(localParts(v.period.from_at, tzOf(venue)).date) + ' to ' + longDate(end(v.period).date)
  return { venue, v, words, seen: v.stamp }
}

const CountPick = {
  venue: VenueText,
  kind: z.enum(['full', 'key']).optional().describe('full: a count of everything; key: a key-item list\'s, or a few items'),
  list: z.string().trim().min(1).max(60).optional().describe('The key-item list it counted'),
  counted_on: RealDate.optional().describe('The day it was counted'),
  counted_time: TimeStr.optional().describe('The time it was counted, when two were counted that day'),
}

export const tools = [
  {
    name: 'stock_counts',
    section: 'stock',
    title: 'Stock counts',
    activity: 'Looked at stock counts',
    description:
      'A venue\'s stock counts still open: waiting for approval, and being counted. When one is waiting (or one is named by ' +
      'kind, list, day or time) it gives each difference between what was counted and what was expected, the biggest first, with ' +
      'its value for people with Costing view, and whether this person may approve it. Nothing expected is given for a count ' +
      'still being counted. For "what is waiting for me to approve?" or "how did last night\'s count look?".',
    input: z.object(CountPick),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'stock', 'view')
      const venue = await venueFor(ctx, input.venue)
      const tz = tzOf(venue)
      const list = await callApi(ctx, 'GET', `/api/stock/venues/${venue.id}/counts`)
      const row = c => ({ count: countName(c), counted: at(c.counted_at, tz), items: c.items, ...(c.submitted_by ? { sent_in_by: c.submitted_by } : { started_by: c.started_by }), ...(c.note ? { note: c.note } : {}) })
      const waiting = list.filter(c => c.status === 'submitted')
      const drafts = list.filter(c => c.status === 'draft')
      const out = { venue: venue.name, waiting_for_approval: waiting.map(row), being_counted: drafts.map(row), page: '/stock?tab=counts' }
      const named = input.kind || input.list || input.counted_on
      if (!waiting.length || (waiting.length > 1 && !named)) {
        return { ...out, ...(waiting.length ? { note: 'Name one by its kind, list or day for its differences.' } : { message: 'No count is waiting for approval at ' + venue.name + '.' }) }
      }
      const c = await callApi(ctx, 'GET', '/api/stock/counts/' + (await pickCount(ctx, venue, input)).id)
      const diffs = differences(c)
      return {
        ...out,
        differences: diffs.length ? diffs.slice(0, 40) : ['None: every item counted is what was expected.'],
        ...(diffs.length > 40 ? { showing: 40, of: diffs.length } : {}),
        ...(totalsText(c) ? { together: totalsText(c) } : {}),
        ...(zerosOf(c).length ? { confirmed_as_none: zerosOf(c).slice(0, 40) } : {}),
        ...(laterText(c, venue) ? { later_count: laterText(c, venue) } : {}),
        you_can_approve: c.can_approve, ...(c.approve_problem ? { why_not: c.approve_problem } : {}),
      }
    },
  },

  {
    name: 'approve_count',
    section: 'stock',
    class: 'consequential',
    title: 'Approve a stock count',
    description:
      'Approves a stock count that was sent in: on hand becomes what was counted, and a full count ends the stock period ' +
      'since the one before. The card shows each difference from what was expected. Name the count by kind, list, day or time when ' +
      'more than one waits. Only when the person asks for it to be approved. Needs Stock manage.',
    preconditions: ['The count was sent in and waits for approval.', 'Where a second person has to approve, the person didn\'t count it.'],
    input: z.object({ ...CountPick, count_id: PinnedId, seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      const { venue, c, seen } = await approvePlan(ctx, input)
      const diffs = differences(c)
      const zeros = zerosOf(c)
      const period = await periodSays(ctx, venue, c)
      const warnings = [
        ...(zeros.length ? ['Counted as none left: ' + more(zeros).join(', ')] : []),
        ...(laterText(c, venue) ? [laterText(c, venue)] : []),
        ...(c.note ? ['Note: ' + c.note] : []),
      ]
      return {
        title: 'Approve the ' + countName(c) + ' at ' + venue.name + '?',
        lines: [
          'Counted ' + at(c.counted_at, tzOf(venue)) + (c.submitted_by ? ', sent in by ' + c.submitted_by : '') + ': ' + plural(c.review.rows.length, 'item'),
          ...(diffs.length ? more(diffs) : ['Every item is what was expected']),
          ...(totalsText(c) ? [totalsText(c)] : []),
          onHandSays(c),
          ...(period ? [period] : []),
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Approve count',
        pin: { count_id: c.id, seen },
      }
    },
    async run(ctx, input) {
      const { venue, c, seen } = await approvePlan(ctx, input)
      sameAsCard(input, seen, 'The count')
      return audited(ctx, 'approve_count', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/stock/counts/' + c.id + '/approve', { body: { stamp: seen } })
        return {
          venue: venue.name, count: countName(c), items: c.review.rows.length,
          message: 'Approved. ' + onHandSays(c).replace('becomes', 'is').replace('changes', 'changed') + '.' + (r.periods_made?.length ? ' It ended a stock period, which can be closed now.' : '') + (r.period_note ? ' ' + r.period_note : ''),
          page: '/stock?tab=counts',
        }
      })
    },
  },

  {
    name: 'adjust_stock',
    section: 'stock',
    class: 'reversible',
    title: 'Adjust stock',
    description:
      'Puts an item\'s stock at a venue right by a figure: add (a case was found) or take_off (it was written off, given ' +
      'away), in the person\'s units, with their reason. Not for what was thrown away (log_waste), sent to another venue ' +
      '(send_transfer), returned to a supplier (start_return) or counted ("there are 12": count_stock). Undo on the card ' +
      'reverses it for 10 minutes; after that it is reversed on the Stock page, Adjustments. Needs Stock manage.',
    input: z.object({
      venue: VenueText,
      item: z.string().trim().min(1).max(200).describe('Name, code or barcode'),
      change: z.enum(['add', 'take_off']),
      qty: z.number().positive().max(100000000).describe('Always above zero: change says which way'),
      unit: z.string().trim().min(1).max(80).optional().describe('Leave out for the item\'s own unit'),
      reason: z.string().trim().min(1).max(300).describe('Why, in the person\'s words: ask when they don\'t say'),
      note: z.string().trim().max(500).optional(),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const p = await adjustPlan(ctx, input)
      const now = p.item.on_hand
      const after = now == null ? null : now + p.sign * p.qty_base
      return {
        title: (p.sign > 0 ? 'Add ' : 'Take ') + p.text + ' of ' + p.item.name + (p.sign > 0 ? ' to' : ' off') + ' the stock at ' + p.venue.name + '?',
        lines: ['Why: ' + input.reason, ...(input.note ? ['Note: ' + input.note] : [])],
        ...(now != null ? { before: ['On hand: ' + formatBase(now, p.item.base_unit)], after: ['On hand: ' + formatBase(after, p.item.base_unit)] } : {}),
        ...(now == null || after < 0 ? { warningTitle: 'Check', warnings: [now == null ? p.item.name + ' was never counted at ' + p.venue.name + ', so on hand stays unknown until it is' : 'That leaves less than nothing: is a count what you want?'] } : {}),
        confirmLabel: 'Adjust stock',
        pin: { seen: p.seen },
      }
    },
    async run(ctx, input) {
      const p = await adjustPlan(ctx, input)
      sameAsCard(input, p.seen, 'The last count of ' + p.item.name)
      return audited(ctx, 'adjust_stock', input, async () => {
        const a = await callApi(ctx, 'POST', `/api/stock/venues/${p.venue.id}/adjustments`, {
          body: { item_id: p.item.id, qty: p.sign * input.qty, unit: p.unit.key, reason: input.reason, ...(input.note ? { note: input.note } : {}) },
        })
        return {
          venue: p.venue.name, item: a.item_name, change: signedBase(a.qty_base, a.base_unit), reason: a.reason,
          message: 'Adjusted: ' + signedBase(a.qty_base, a.base_unit) + ' of ' + a.item_name + ' at ' + p.venue.name + '.',
          page: '/stock?tab=adjustments',
          _undo: { adjustment_id: a.id },
        }
      })
    },
    async inverse(ctx, undo) {
      await callApi(ctx, 'POST', `/api/stock/adjustments/${undo.adjustment_id}/reverse`, { body: {} })
      return { message: 'Reversed: the adjustment no longer counts.' }
    },
  },

  {
    name: 'change_storage_areas',
    section: 'stock',
    class: 'consequential',
    title: 'Set up storage areas',
    description:
      'Sets up where a venue keeps its stock (Walk-in, Dry store), which is the order it is counted in: areas adds an area ' +
      'by a name the venue doesn\'t have, renames one (rename_to), and puts items in or takes them out; order puts the areas ' +
      'in the order they are walked round (those left out go after). Everything not named stays as it is. An area is taken ' +
      'away on the Stock page, Settings. Needs Stock manage.',
    input: z.object({
      venue: VenueText,
      areas: z.array(z.object({
        name: z.string().trim().min(1).max(60).describe('Its name now, or the new area\'s name'),
        rename_to: z.string().trim().min(1).max(60).optional(),
        add_items: z.array(z.string().trim().min(1).max(200)).max(100).optional().describe('Items kept there, by name or code, in shelf order'),
        take_out_items: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
      })).max(20).optional(),
      order: z.array(z.string().trim().min(1).max(60)).max(50).optional().describe('Area names, first to last'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const p = await areasPlan(ctx, input)
      return {
        title: 'Change the storage areas at ' + p.venue.name + '?',
        lines: p.lines,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Save areas',
        pin: { seen: p.seen },
      }
    },
    async run(ctx, input) {
      const p = await areasPlan(ctx, input)
      sameAsCard(input, p.seen, 'The storage areas')
      return audited(ctx, 'change_storage_areas', input, async () => {
        const done = []
        const ids = new Map(p.have.map(a => [p.steps.find(s => s.id === a.id)?.name ?? a.name, a.id]))
        try {
          for (const s of p.steps) {
            let id = s.id
            if (!id) {
              id = (await callApi(ctx, 'POST', `/api/stock/venues/${p.venue.id}/areas`, { body: { name: s.name } })).id
              ids.set(s.name, id)
              done.push(s.name + (s.items ? ', with no items yet' : ''))
            }
            else if (s.renamed) await callApi(ctx, 'PATCH', '/api/stock/areas/' + id, { body: { name: s.name } })
            if (s.items) await callApi(ctx, 'PUT', '/api/stock/areas/' + id + '/items', { body: { item_ids: s.items } })
            if (s.id) done.push(s.name)
            else done[done.length - 1] = s.name
          }
          if (p.sorted) await callApi(ctx, 'PUT', `/api/stock/venues/${p.venue.id}/areas/order`, { body: { ids: p.sorted.map(n => ids.get(n)) } })
        } catch (err) {
          throw new ToolError(err.message + (done.length ? ' (saved before that: ' + done.join(', ') + ')' : ''), err.status || 422)
        }
        return { venue: p.venue.name, changed: p.lines, message: 'Saved. The next count at ' + p.venue.name + ' follows these areas.', page: '/stock?tab=settings' }
      })
    },
  },

  {
    name: 'close_stock_period',
    section: 'stock',
    class: 'consequential',
    title: 'Close a stock period',
    description:
      'Closes a venue\'s open stock period (between two approved full counts): its figures freeze, and a sale that turns up ' +
      'late for its days goes to the next period. The card shows its food cost and what isn\'t explained, as far as the person may see them. ended_on: the day ' +
      'of its last count, when more than one is open. Look with variance_summary first when the person wants to go through ' +
      'it. Only when they ask for it to be closed. Reopening is on the Stock page, with a note. Needs Stock manage.',
    preconditions: ['The period runs between two approved full counts and is still open.'],
    input: z.object({
      venue: VenueText, ended_on: RealDate.optional(),
      ended_time: TimeStr.optional().describe('The time of that count, when two periods ended that day'),
      period_id: PinnedId, seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const { venue, v, words, seen } = await closePlan(ctx, input)
      const w = varianceWords(venue, v)
      const fc = v.food_cost ? w.food_cost : null
      const lossOf = r => r.item + ': ' + r.unexplained + ' not explained' + (r.value ? ' (' + r.value + ')' : '')
      const warnings = [
        ...(v.totals?.not_counted ? [plural(v.totals.not_counted, 'item') + ' not counted at both ends: nothing is known about ' + (v.totals.not_counted === 1 ? 'it' : 'them')] : []),
        ...(v.unreviewed ? [plural(v.unreviewed, 'item') + ' over the limit and not reviewed yet'] : []),
      ]
      return {
        title: 'Close the stock period ' + words + ' at ' + venue.name + '?',
        lines: [
          ...(fc ? ['Food cost by the recipes: ' + (fc.theoretical ?? 'not known'), 'Actual food cost: ' + (fc.actual ?? 'not known')] : ['Its food cost is for people who see costs and till reports']),
          ...(w.unexplained_total ? ['Not explained: ' + w.unexplained_total + ', wasted ' + w.waste_total] : []),
          ...(v.flagged ? [...w.flagged.slice(0, 10).map(lossOf), ...(v.flagged > 10 ? ['and ' + (v.flagged - 10) + ' more over the limit on the Stock page'] : [])] : ['No item is over the limit']),
          'Its figures freeze as they are now',
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Close period',
        pin: { period_id: v.period.id, seen },
      }
    },
    async run(ctx, input) {
      const { venue, v, words, seen } = await closePlan(ctx, input)
      sameAsCard(input, seen, 'The period\'s figures')
      return audited(ctx, 'close_stock_period', input, async () => {
        const r = await callApi(ctx, 'POST', '/api/stock/periods/' + v.period.id + '/close', { body: { stamp: seen } })
        return {
          venue: venue.name, period: words, flagged: r.flagged,
          message: 'Closed.' + (r.unreviewed ? ' ' + plural(r.unreviewed, 'item') + ' over the limit to review on the Stock page, Variance.' : ''),
          page: '/stock?tab=variance',
        }
      })
    },
  },
]
