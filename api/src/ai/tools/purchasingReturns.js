// src/ai/tools/purchasingReturns.js
//
// Returns to suppliers after they are made, and Suggest on the order form, for
// Pepper (inventory.pepper-returns-credits and inventory.pepper-suggest, wave
// 10), through the Supplier orders page's own routes as the person:
//
//   supplier_returns      the returns, with what is owed and for how long     read
//   send_return           a return emailed to its supplier, or marked sent
//                         another way (Order approval)                consequential
//   record_credit_note    the supplier's credit note on a return (Order
//                         approval; its amount needs purchasing prices) consequential
//   fill_suggested_order  the order form's Suggest for a supplier on a draft:
//                         each suggestion kept, as on the page, and its
//                         quantities put on the order                 consequential
//
// Credit requests for an invoice (kind 'claim'), chasing credits, refusing and
// cancelling a return stay on the page. Making a return is start_return
// (tools/purchasing.js). Each card pins a stamp of what it showed.

import { z } from 'zod'
import { callApi, requireStaffPermission, staffPermissionLevel, levelAtLeast, ToolError } from '../context.js'
import { VenueText, RealDate, venueFor, tenantVenueList, pickByName, plural, money, audited, localParts, longDate, venueToday, remember, SeenPin, PinnedId, cardStamp, sameAsCard } from './util.js'
import { OrderTarget, openOrder, orderVenue, supplierInfo, requireDraftOrApprove, assertCanEdit } from './purchasing.js'
import { fmtNum, itsNo, deliveryDayProblem } from '../../../../shared/procurement.js'
import { RETURN_SENT_VIA, isClaim, creditDifference } from '../../../../shared/returns.js'

const MAX_ROWS = 40
const approve = ctx => requireStaffPermission(ctx, 'purchasing_approve', 'manage')

export const order = 81
export const promptLines = [
  'Returns to suppliers: supplier_returns (what went back, what credit is owed and how long it has waited), send_return, ' +
    'record_credit_note. fill_suggested_order puts the order form\'s suggested quantities on a draft order.',
]
export const promptNotes = [
  'When the person wants the suggested amounts on their order, use fill_suggested_order, which works them out for that order ' +
    'and keeps each suggestion; suggested_order only answers what it would be. A credit note\'s number, date and amount are ' +
    'the ones the person reads out or attached: ask for the amount before VAT, never work it out from the credit expected.',
]

const STATUS = z.enum(['owed', 'overdue', 'open', 'sent', 'credited', 'refused', 'cancelled'])

async function loadReturnRows(ctx, { venue, status } = {}) {
  const q = new URLSearchParams({ limit: '500', ...(venue ? { venue_id: venue.id } : {}),
    ...(status === 'owed' ? { owed: '1' } : status === 'overdue' ? { overdue: '1' } : status ? { status } : {}) })
  const r = await callApi(ctx, 'GET', '/api/purchasing/returns?' + q)
  return { ...r, claims: r.returns.filter(isClaim), returns: r.returns.filter(x => !isClaim(x)) }
}
const lineText = l => l.item_name + ': ' + fmtNum(l.qty) + ' x ' + l.pack_label + ' (' + l.reason_label.toLowerCase() + (l.note ? ', ' + l.note : '') + ')'
const dayAt = (iso, tz) => longDate(localParts(iso, tz || 'Europe/London').date)

/** The return meant: the one the card pinned, else by its number, else a supplier's only one waiting for it. */
async function pickReturn(ctx, input, flag, doing) {
  await approve(ctx)
  const venue = input.venue ? await venueFor(ctx, input.venue) : null
  const { returns } = await loadReturnRows(ctx, { venue })
  const num = String(input.return ?? '').match(/\d+/)?.[0]
  let r
  if (input.return_id) {
    r = returns.find(x => x.id === input.return_id)
    if (!r) throw new ToolError('That return isn\'t there any more.', 404)
  } else if (num) {
    r = returns.find(x => x.number === Number(num))
    if (!r) throw new ToolError('No return ' + input.return + (venue ? ' at ' + venue.name : '') + '.', 404)
  } else {
    if (!input.supplier) throw new ToolError('Which return? Give its number, or the supplier.', 422)
    // One whose credit is still waited for (a refused or credited one only by its number); to tell the supplier, one not told yet first.
    const owed = returns.filter(x => x[flag] && x.owed)
    const untold = owed.filter(x => x.status === 'open')
    const pool = flag !== 'can_credit' && untold.length ? untold : owed
    const s = pickByName([...new Map(pool.map(x => [x.supplier_id, { id: x.supplier_id, name: x.supplier_name }])).values()], input.supplier, x => x.name,
      'supplier with a return to ' + doing, 'No return is waiting for that.')
    const hits = pool.filter(x => x.supplier_id === s.id)
    if (hits.length > 1) throw new ToolError(s.name + ' has ' + hits.length + ' returns: ' + hits.map(x => x.label + ' at ' + x.venue_name + ', ' + x.status_label.toLowerCase() + ' (' + x.lines.map(l => l.item_name).join(', ') + ')').join('; ') + '. Which one?', 409)
    r = hits[0]
  }
  if (r.sending) throw new ToolError(r.label + ' is being emailed to ' + r.supplier_name + ' right now. Try again in a moment.', 409)
  if (!r[flag]) throw new ToolError(r.label + ' is ' + r.status_label.toLowerCase() + ', so there is nothing to ' + doing + '.', 409)
  const v = (await tenantVenueList(ctx)).find(x => x.id === r.venue_id)
  // Its venue for the audit, also when nobody named one (Done by Pepper by venue).
  remember(ctx, v || { id: r.venue_id, name: r.venue_name })
  return { r, tz: v?.timezone || 'Europe/London', cur: v?.currency }
}
const returnStamp = (r, extra) => cardStamp([r.id, r.status, r.supplier_email, r.sent_at, r.credit_expected ?? null, r.credit_note_number, r.credit_note_date, r.credit_amount ?? null,
  r.lines.map(l => [l.id, l.qty]).sort((a, b) => (a[0] < b[0] ? -1 : 1)), extra])

async function sendPlan(ctx, input) {
  const email = input.how === 'email'
  const p = await pickReturn(ctx, input, email ? 'can_email' : 'can_mark_sent', email ? 'email' : 'mark sent')
  if (email && !p.r.supplier_email) throw new ToolError(p.r.supplier_name + ' has no email address: add it on the Suppliers page, or say how the return went to them.', 422)
  return { ...p, email, seen: returnStamp(p.r, input.how) }
}

async function creditPlan(ctx, input) {
  const p = await pickReturn(ctx, input, 'can_credit', 'record a credit note for')
  if (input.amount != null && !p.r.show_prices) {
    throw new ToolError('Your role doesn\'t see supplier prices, so it can\'t record the amount: record the number, and someone who sees prices adds the amount.', 403)
  }
  if (input.date && input.date > venueToday({ timezone: p.tz })) throw new ToolError('The credit note can\'t be dated after today.', 422)
  // The route's save is whole for the date: one recorded before is sent back when the person doesn't say another.
  const body = {
    credit_note_number: input.credit_note, credit_note_date: input.date ?? p.r.credit_note_date ?? null,
    ...(input.amount != null ? { credit_amount: input.amount } : {}),
  }
  return { ...p, body, seen: returnStamp(p.r, body) }
}

/** What Suggest would put on the order for this supplier: worked out by the order form's own route. */
async function suggestPlan(ctx, input) {
  await requireDraftOrApprove(ctx)
  if (!levelAtLeast(await staffPermissionLevel(ctx, 'stock'), 'view')) throw new ToolError('Suggested amounts need Stock view as well: they come from what is on hand.', 403)
  const venue = await orderVenue(ctx, input)
  const order = await openOrder(ctx, venue, input, { create: true })
  assertCanEdit(order)
  const sups = [...new Map(order.items.filter(i => i.quote).map(i => [i.quote.supplier_id, { id: i.quote.supplier_id, name: i.quote.supplier_name }])).values()]
  const sup = pickByName(sups, input.supplier, s => s.name, 'supplier on this order', 'Nothing on this order has a supplier\'s price yet.')
  const items = input.items?.length ? [...new Set(input.items.map(t => pickByName(order.items.filter(i => i.quote?.supplier_id === sup.id), t, i => i.name, 'item from ' + sup.name + ' on this order').item_id))] : null
  const body = { supplier_id: sup.id, ...(input.delivery_date ? { delivery_date: input.delivery_date } : {}), ...(items ? { item_ids: items } : {}) }
  const url = '/api/purchasing/orders/' + order.id + '/suggest'
  const s = await callApi(ctx, 'POST', url, { body: { ...body, dry_run: true } })
  const kept = s.lines.filter(l => l.kept)
  const changes = kept.filter(l => l.qty !== l.current_qty)
  const info = (await supplierInfo(ctx, venue, [sup.id]))[sup.id]
  const day = deliveryDayProblem(info, s.next_delivery, localParts(new Date(), venue.timezone), sup.name)
  return { venue, order, sup, s, kept, changes, day, url, body, seen: s.stamp }
}

const ReturnPick = {
  return: z.string().trim().min(1).max(60).optional().describe('Its number, e.g. RT-00012'),
  supplier: z.string().trim().min(1).max(200).optional().describe('Or the supplier, when one return of theirs is waiting'),
  venue: VenueText.describe('Only this venue\'s returns'),
  return_id: PinnedId,
}

export const tools = [
  {
    name: 'supplier_returns',
    section: 'purchasing',
    title: 'Returns to suppliers',
    activity: 'Looked at returns to suppliers',
    description:
      'Goods sent back to suppliers (Supplier orders, Returns): what went back and why, whether the supplier has been told, ' +
      'the credit expected and the credit note that came, and how long a credit has been waited for. status: owed (no credit ' +
      'note yet), overdue (waited for longer than the supplier usually takes), or one status. Amounts for people who see ' +
      'supplier prices. For "what credits is Brakes still owing us?".',
    input: z.object({ venue: VenueText.describe('One venue; leave out for every venue'), supplier: z.string().trim().min(1).max(200).optional(), status: STATUS.optional() }),
    readOnly: true,
    async run(ctx, input) {
      const levels = await Promise.all(['purchasing', 'purchasing_approve', 'purchasing_setup'].map(m => staffPermissionLevel(ctx, m)))
      if (!levels.some(l => levelAtLeast(l, 'view'))) throw new ToolError('You don\'t have permission to see supplier orders. Ask an owner or admin.', 403)
      const venue = input.venue ? await venueFor(ctx, input.venue) : null
      const [got, venues] = await Promise.all([loadReturnRows(ctx, { venue, status: input.status }), tenantVenueList(ctx)])
      let rows = got.returns, claims = got.claims
      if (input.supplier && (rows.length || claims.length)) {
        const s = pickByName([...new Map([...rows, ...claims].map(x => [x.supplier_id, { id: x.supplier_id, name: x.supplier_name }])).values()], input.supplier, x => x.name, 'supplier with returns like that')
        rows = rows.filter(x => x.supplier_id === s.id)
        claims = claims.filter(x => x.supplier_id === s.id)
      }
      const at = r => venues.find(v => v.id === r.venue_id) || {}
      return {
        returns: rows.slice(0, MAX_ROWS).map(r => ({
          return: r.label, supplier: r.supplier_name, venue: r.venue_name, status: r.status_label, from: itsNo({ number: r.po_number }),
          went_back: dayAt(r.returned_at, at(r).timezone), items: r.lines.map(lineText),
          ...(r.sent_at ? { told_supplier: dayAt(r.sent_at, at(r).timezone) + ' (' + (r.sent_via_label || '').toLowerCase() + ')' } : r.status === 'open' ? { told_supplier: 'not yet' + (r.send_error ? ': ' + r.send_error : '') } : {}),
          ...(r.show_prices && r.credit_expected != null ? { credit_expected: money(r.credit_expected, at(r).currency) + ' before VAT' } : {}),
          ...(r.credit_note_number ? { credit_note: r.credit_note_number + (r.credit_note_date ? ', ' + longDate(r.credit_note_date) : '') } : {}),
          ...(r.show_prices && r.credit_amount != null ? { credited: money(r.credit_amount, at(r).currency) + ' before VAT' } : {}),
          ...(r.owed ? { waiting: plural(r.days_waiting, 'day') + (r.overdue ? ', longer than usual' : '') } : {}),
          ...(r.refuse_note ? { refused_because: r.refuse_note } : {}),
        })),
        ...(rows.length > MAX_ROWS ? { showing: MAX_ROWS, of: rows.length } : {}),
        ...(!rows.length ? { message: 'No returns like that' + (venue ? ' at ' + venue.name : '') + '.' } : {}),
        ...(claims.length ? { credit_requests: plural(claims.length, 'credit request') + ' for invoices as well, from ' + [...new Set(claims.map(c => c.supplier_name))].join(', ') + ': those are on the Returns tab' } : {}),
        page: '/purchasing?tab=returns',
      }
    },
  },

  {
    name: 'send_return',
    section: 'purchasing',
    modules: ['purchasing_approve'],
    class: 'consequential',
    title: 'Send a return to its supplier',
    description:
      'Tells a supplier about a return that was made (start_return), so they send a credit note: how email sends it to their ' +
      'address with its PDF; driver, phone, website, print or other marks that the person told them that way, and sends ' +
      'nothing. Name the return by its number, or the supplier when one is waiting. Order approval.',
    preconditions: ['The return is made and the supplier hasn\'t credited or refused it.'],
    input: z.object({
      ...ReturnPick,
      how: z.enum(Object.keys(RETURN_SENT_VIA)).default('email').describe('email to send it now; the others only when the person says they told the supplier that way'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const { r, tz, cur, email, seen } = await sendPlan(ctx, input)
      const warnings = [
        ...(email && r.status === 'sent' ? ['The supplier was told already on ' + dayAt(r.sent_at, tz) + ': this emails it again'] : []),
        ...(email && r.send_error ? ['Last try: ' + r.send_error] : []),
      ]
      return {
        title: (email ? 'Email ' + r.label + ' to ' : 'Mark ' + r.label + ' as sent to ') + r.supplier_name + '?',
        lines: [
          ...(email ? ['To ' + r.supplier_email] : [RETURN_SENT_VIA[input.how] + ', nothing is emailed']),
          'From ' + itsNo({ number: r.po_number }) + ', ' + r.venue_name + ', went back ' + dayAt(r.returned_at, tz),
          ...r.lines.map(lineText),
          ...(r.show_prices && r.credit_expected != null ? ['Credit asked for ' + money(r.credit_expected, cur) + ' + VAT ' + money(r.credit_vat, cur)] : []),
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: email ? 'Send email' : 'Mark sent',
        pin: { return_id: r.id, seen },
      }
    },
    async run(ctx, input) {
      const { r, email, seen } = await sendPlan(ctx, input)
      sameAsCard(input, seen, r.label)
      return audited(ctx, 'send_return', input, async () => {
        const out = await callApi(ctx, 'POST', '/api/purchasing/returns/' + r.id + (email ? '/send' : '/mark-sent'), { body: email ? {} : { via: input.how } })
        return {
          return: out.label, supplier: out.supplier_name, status: out.status_label,
          message: email ? 'Emailed to ' + out.sent_to + '. Their credit note can be recorded when it comes.' : 'Marked sent (' + out.sent_via_label.toLowerCase() + ').',
          page: '/purchasing?tab=returns',
        }
      })
    },
  },

  {
    name: 'record_credit_note',
    section: 'purchasing',
    modules: ['purchasing_approve'],
    class: 'consequential',
    title: 'Record a supplier\'s credit note',
    description:
      'Keeps the credit note a supplier sent for a return: its number, its date and its amount before VAT, as they are on the ' +
      'paper. The card shows it beside the credit expected. A return credited already is changed by naming its number (what ' +
      'isn\'t said stays). What was credited goes into what the goods cost. The amount needs supplier prices; without them ' +
      'record the number. Order approval.',
    input: z.object({
      ...ReturnPick,
      credit_note: z.string().trim().min(1).max(100).describe('The credit note\'s number'),
      date: RealDate.optional().describe('The date on it'),
      amount: z.number().min(0).max(10000000).optional().describe('Before VAT, as on the credit note'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const { r, cur, body, seen } = await creditPlan(ctx, input)
      const now = { ...r, ...body }
      const diff = r.show_prices ? creditDifference(now) : null
      const text = x => ['Number: ' + x.credit_note_number, 'Date: ' + (x.credit_note_date ? longDate(x.credit_note_date) : 'not given'),
        ...(r.show_prices ? ['Amount: ' + (x.credit_amount != null ? money(x.credit_amount, cur) + ' before VAT' : 'not given')] : [])]
      const again = r.status === 'credited'
      const warnings = [
        ...(diff ? [money(Math.abs(diff), cur) + (diff < 0 ? ' less' : ' more') + ' than expected'] : []),
        ...(r.status === 'open' ? ['The supplier wasn\'t told about this return yet'] : []),
        ...(r.status === 'refused' ? ['The supplier refused this return: recording a credit note makes it credited'] : []),
        ...(r.show_prices && now.credit_amount == null ? ['No amount: what was credited isn\'t known until it is added'] : []),
      ]
      return {
        title: (again ? 'Change the credit note of ' : 'Record the credit note for ') + r.label + ', ' + r.supplier_name + '?',
        lines: [
          ...(again ? [] : text(now)),
          ...r.lines.map(lineText),
          ...(r.show_prices && r.credit_expected != null ? ['Expected ' + money(r.credit_expected, cur) + ' before VAT'] : []),
        ],
        ...(again ? { before: text(r), after: text(now) } : {}),
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Record credit note',
        pin: { return_id: r.id, seen },
      }
    },
    async run(ctx, input) {
      const { r, body, seen } = await creditPlan(ctx, input)
      sameAsCard(input, seen, r.label)
      return audited(ctx, 'record_credit_note', input, async () => {
        const out = await callApi(ctx, 'POST', '/api/purchasing/returns/' + r.id + '/credit', { body })
        return {
          return: out.label, supplier: out.supplier_name, credit_note: out.credit_note_number,
          message: 'Recorded: ' + out.label + ' is credited.', page: '/purchasing?tab=returns',
        }
      })
    },
  },

  {
    name: 'fill_suggested_order',
    section: 'purchasing',
    needs: 'use',
    modules: ['purchasing', 'purchasing_approve'],
    class: 'consequential',
    title: 'Put the suggested amounts on an order',
    description:
      'The order form\'s Suggest: works out what to order from one supplier for a venue\'s draft order (forecast use until the ' +
      'delivery after this one, plus the buffer, less what is on hand and on its way, in whole packs; an item sales never ' +
      'used up to its usual amount) and puts those amounts on the order, over what is typed on those lines. Each suggestion ' +
      'is kept with the order, so the report Suggested orders can judge it. items: only these. delivery_date: the day it ' +
      'would arrive, when not the supplier\'s next. Nothing goes to the supplier: place_order or request_order does that. ' +
      'To only ask what it would be, suggested_order. Needs Stock view as well.',
    input: z.object({
      ...OrderTarget,
      supplier: z.string().trim().min(1).max(200),
      delivery_date: RealDate.optional(),
      items: z.array(z.string().trim().min(1).max(200)).max(50).optional(),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      const p = await suggestPlan(ctx, input)
      if (!p.changes.length) {
        throw new ToolError(p.kept.length ? 'The order already has what would be suggested from ' + p.sup.name + '.'
          : 'Nothing can be suggested from ' + p.sup.name + ': sales used none of these items lately, and they have no usual amount.', 422)
      }
      const none = p.s.lines.filter(l => !l.kept).map(l => l.name)
      const warnings = [
        ...(p.day ? [p.day.message] : []),
        ...(none.length ? ['No suggestion for ' + none.slice(0, 20).join(', ') + (none.length > 20 ? ' and ' + (none.length - 20) + ' more' : '')] : []),
      ]
      return {
        title: 'Put the suggested amounts from ' + p.sup.name + ' on the order?',
        lines: [
          p.venue.name + ', ' + (p.order.list_name || 'items on no list') + (p.order.status === 'requested' ? ', waiting for approval' : ''),
          'To arrive ' + longDate(p.s.next_delivery) + ' and last until ' + longDate(p.s.after),
          ...p.changes.map(l => l.name + ': ' + (l.current_qty ? fmtNum(l.current_qty) + ' to ' : '') + fmtNum(l.qty) + ' x ' + l.pack_label + (l.summary ? '. ' + l.summary : '')),
          ...(p.kept.length > p.changes.length ? [plural(p.kept.length - p.changes.length, 'line') + ' already as suggested'] : []),
          'Nothing goes to ' + p.sup.name + ' until the order is placed',
        ],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Fill the order',
        pin: { order_id: p.order.id, seen: p.seen },
      }
    },
    async run(ctx, input) {
      const p = await suggestPlan(ctx, input)
      sameAsCard(input, p.seen, 'What would be suggested, or the order,')
      if (!p.changes.length) throw new ToolError('Nothing to change on the order from ' + p.sup.name + '.', 422)
      return audited(ctx, 'fill_suggested_order', input, async () => {
        // Kept first, as the page does, then its quantities; both are what was shown or nothing is put on.
        await callApi(ctx, 'POST', p.url, { body: { ...p.body, stamp: p.seen } })
        await callApi(ctx, 'PUT', '/api/purchasing/orders/' + p.order.id + '/lines', {
          body: {
            lines: p.changes.map(l => ({ item_id: l.item_id, qty: l.qty, quote_id: l.quote_id })),
            shown: p.changes.map(l => ({ item_id: l.item_id, qty: l.current_qty })),
          },
        })
        return {
          venue: p.venue.name, supplier: p.sup.name, lines: p.changes.map(l => l.name + ': ' + fmtNum(l.qty) + ' x ' + l.pack_label),
          message: 'On the order, for delivery ' + longDate(p.s.next_delivery) + '. Nothing has gone to ' + p.sup.name + ' yet.',
          page: '/purchasing',
        }
      })
    },
  },
]
