// src/ai/tools/kitchenNow.js
//
// The kitchen while it is working, for Pepper: what is on the screens now, a
// station closed when something breaks, and a ticket that was lost.
//
//   kitchen_now         the tickets at every station as its screen has them, how
//                       many are late, what is on order, what is for later
//                                                            pos_setup, view
//   switch_station      a station closed (In use off) or opened  reversible
//   print_ticket_again  tickets that didn't print        pos_setup, manage
//                                                  (and pos_reports to list them)
//
// What a screen shows is worked out by the screens' own rules
// (shared/pos/kitchen.js: stationTickets(), ageTone(), onOrderCounts(),
// laterOrders(), readyOrders()), from the same orders they get (kitchenSync()).
// Closing a station sends its dishes on to the next one, so the card says which
// dishes that is and where they go (flowChanges(), with the station off), and
// never leaves a kitchen with no dish coming in. Changing what a flow does is
// tools/kitchen.js.

import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import { kitchenConfigNow, kitchenSync } from '../../services/kitchenSvc.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { PinnedId, VenueText, audited, localParts, pickByName, plural, shortDate, venueFor } from './util.js'
import { activeOf, liveMenus, loadSetup, soldAt } from './kitchen.js'
import { ageTone, isBumpKind, laterOrders, onOrderCounts, readyOrders, stationTickets } from '../../../../shared/pos/kitchen.js'
import { changeLine, dishWords, flowChanges, flowReaches } from '../../../../shared/pos/flowChange.js'
import { listWords, offWords, skipWords } from '../../../../shared/pos/flowWords.js'
import { agoWords, printerNow } from '../../../../shared/deviceWords.js'

export const order = 61.5
export const sections = {}
export const promptLines = [
  'The kitchen now: kitchen_now (what is on each station\'s screen, which tickets are late, how many of each dish are on order, orders for later), ' +
    'switch_station (close a station when the fryer breaks, open it again), print_ticket_again (tickets that didn\'t print: out of paper, printer off).',
]

const mins = (since, now) => Math.max(0, Math.round((Date.parse(now) - Date.parse(since)) / 60000))
const SOURCE = { online: 'online', gloriafood: 'GloriaFood' }
/** What a ticket is called out as: "#105, table 4, Sam". */
const callIt = o => [o.number && '#' + o.number, o.table && 'table ' + o.table, o.tent && 'tent ' + o.tent, o.tab || o.guest, SOURCE[o.source]].filter(Boolean).join(', ') || 'an order with no number'
const dishOf = i => i.qty + ' x ' + i.name + (i.options?.length ? ' (' + i.options.map(x => x.label).filter(Boolean).join(', ') + ')' : '') + (i.note ? ', "' + i.note + '"' : '') + (i.skipped?.length ? ', ' + skipWords(i.skipped) : '')

/** The venue's kitchen as its screens have it now. */
async function kitchenOf(ctx, venue) {
  const [cfg, sync] = await withTenant(ctx.tenantId, async tx => [await kitchenConfigNow(tx, ctx.tenantId, venue.id), await kitchenSync(tx, ctx.tenantId, venue.id, 0)])
  return { cfg, orders: Object.fromEntries(sync.orders.map(o => [o.id, o])), now: sync.server_time }
}

// ── switch_station ────────────────────────────────────────

const MAX_LINES = 8
async function stationPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const setup = await loadSetup(ctx, venue)
  const s = input.id ? setup.kds_stations.find(x => x.id === input.id) : pickByName(setup.kds_stations, input.station, x => x.name, 'station', venue.name + ' has no kitchen stations.')
  if (!s) throw new ToolError('That station isn\'t there any more.', 404)
  if ((s.is_active !== false) === input.in_use) throw new ToolError(s.name + ' is ' + (input.in_use ? 'open' : 'closed') + ' already.', 422)
  return { venue, setup, s }
}
/** No change here leaves a kitchen where no dish reaches a station: said on the card, and asked again at Confirm, by a connected AI app and by Undo. */
function refuseLast({ venue, setup, s }, in_use, sold = setup) {
  const flow = activeOf(setup), then = { ...sold, kds_stations: sold.kds_stations.map(x => (x.id === s.id ? { ...x, is_active: in_use } : x)) }
  if (!in_use && flow && flowReaches(flow, sold) && !flowReaches(flow, then)) throw new ToolError('With ' + s.name + ' closed no dish would reach any station at ' + venue.name + '. Open another one first, or switch to another kitchen flow.', 422)
  return { flow, then }
}
/** What a save of a station sends: every field, with only In use changed (left out, a setting goes back to its default). */
const stationBody = (s, in_use) => ({ name: s.name, kind: s.kind, colour: s.colour, settings: s.settings, is_active: in_use })

// ── print_ticket_again ────────────────────────────────────

const OLD_MINS = 15, MOST = 20
// What the kitchen cooks from: a receipt, a food label or a drawer isn't made twice.
const COOKED_FROM = ['kitchen', 'fire', 'void', 'allergy']
async function ticketPlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const [jobs, setup] = await Promise.all([callApi(ctx, 'GET', '/api/pos/venues/' + venue.id + '/print-jobs?lost=true'), loadSetup(ctx, venue)])
  // A cash drawer that didn't open is a job too, and is never opened from here; a test print is no ticket.
  const open = jobs.filter(j => !['drawer', 'test'].includes(j.kind))
  if (input.ids) {
    const mine = open.filter(j => input.ids.includes(j.id))
    if (!mine.length) throw new ToolError('Those tickets have printed since.', 409)
    return { venue, setup, jobs: mine }
  }
  if (!open.length) throw new ToolError('Every ticket of the last day at ' + venue.name + ' printed, or is still waiting to. One that printed is printed again on the till or the kitchen screen.', 404)
  const printer = input.printer ? pickByName([...new Map(open.map(j => [j.printer_id, { id: j.printer_id, name: j.printer_name || 'a printer that is gone' }])).values()], input.printer, p => p.name, 'printer with a ticket that didn\'t print') : null
  const words = input.ticket?.toLowerCase().replace(/^#/, '')
  const list = open.filter(j => (!printer || j.printer_id === printer.id) && (!words || (j.title || '').toLowerCase().includes(words)))
  if (!list.length) throw new ToolError('No ticket like "' + input.ticket + '" is waiting to be printed again. There ' + (open.length === 1 ? 'is ' : 'are ') + listWords(open.slice(0, 6).map(j => '"' + (j.title || 'a ticket') + '"')) + '.', 404)
  return { venue, setup, jobs: list.slice(0, MOST), more: list.length - MOST }
}

export const tools = [
  {
    name: 'kitchen_now',
    title: 'What is in the kitchen now',
    activity: 'Looked at the kitchen screens',
    section: 'kitchen',
    readOnly: true,
    description:
      'What a venue\'s kitchen is working on this minute, as its screens have it: at every station how many tickets, how many are late or ' +
      'getting late, the longest wait and how many of each dish are on order; the late tickets with their dishes; orders ready to collect, ' +
      'and orders for later. With station: every ticket there. How fast the kitchen was over a day is kitchen_report.',
    input: z.object({ venue: VenueText, station: z.string().trim().min(1).max(60).optional().describe('Every ticket at this station') }),
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'view')
      const venue = await venueFor(ctx, input.venue)
      const { cfg, orders, now } = await kitchenOf(ctx, venue)
      const all = Object.values(cfg.stations).filter(s => isBumpKind(s.kind)).sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))
      if (!all.length) throw new ToolError(venue.name + ' has no kitchen station in use.', 404)
      const one = input.station ? pickByName(all, input.station, s => s.name, 'station in use') : null
      const ticket = (t, s) => ({
        order: callIt(t.order), ...(t.order.type_name ? { for: t.order.type_name } : {}), waiting: plural(mins(t.since, now), 'minute'),
        ...(t.sleeping_until ? { not_yet: 'its dishes are held back for now' } : ageTone(t.since, now, s) === 'late' ? { late: true } : {}),
        dishes: t.items.filter(i => i.state === 'active' || i.state === 'upcoming').map(i => dishOf(i) + (i.state === 'upcoming' ? ' (not here yet)' : '')),
        ...(t.order.allergy ? { allergy: t.order.allergy } : {}), ...(t.order.note ? { note: t.order.note } : {}),
      })
      const seen = (one ? [one] : all).map(s => ({ s, tickets: stationTickets(orders, s, now, cfg) }))
      const tone = (t, s) => (t.sleeping_until ? 'ok' : ageTone(t.since, now, s))
      const late = seen.flatMap(({ s, tickets }) => tickets.filter(t => tone(t, s) === 'late').map(t => ({ at: s.name, ...ticket(t, s) })))
      const later = laterOrders(orders, now), ready = readyOrders(orders, null, now)
      const working = new Set(seen.flatMap(x => x.tickets.map(t => t.order.id)))
      return {
        venue: venue.name,
        in_short: (one ? one.name + ': ' : '') + plural(working.size, 'order') + ' in hand, ' + (late.length ? plural(late.length, 'ticket') + ' late' : 'none late') + '.',
        stations: seen.map(({ s, tickets }) => ({
          station: s.name, tickets: tickets.length,
          late: tickets.filter(t => tone(t, s) === 'late').length, getting_late: tickets.filter(t => tone(t, s) === 'warn').length,
          ...(tickets.length ? { longest_wait: plural(Math.max(...tickets.map(t => mins(t.since, now))), 'minute') } : {}),
          on_order: onOrderCounts(orders, s, now, cfg).filter(x => x.count).slice(0, 15).map(x => x.count + ' x ' + x.name),
        })),
        ...(one ? { tickets: seen[0].tickets.slice(0, 40).map(t => ticket(t, one)) } : late.length ? { late_tickets: late.slice(0, 15) } : {}),
        ...(ready.length ? { ready_to_collect: ready.slice(0, 15).map(o => callIt(o)) } : {}),
        ...(later.length ? { for_later: later.slice(0, 15).map(x => { const l = localParts(x.fire_at, venue.timezone); return callIt(x.order) + ', starts ' + (l.date === localParts(now, venue.timezone).date ? 'at ' : shortDate(l.date) + ' at ') + l.time }) } : {}),
        ...(Object.keys(cfg.off_names || {}).length ? { closed: Object.values(cfg.off_names) } : {}),
      }
    },
  },

  {
    name: 'switch_station',
    class: 'reversible',
    title: 'Close or open a kitchen station',
    activity: 'Looked at the station',
    busy: 'Switching the station...',
    section: 'kitchen',
    description:
      'Closes a kitchen station for a while (in_use false: the fryer is broken, nobody is on the grill) or opens it again. Dishes sent from then ' +
      'on skip it and go on to the next station, marked as not made there, so somebody has to know. To send its dishes to another station ' +
      'instead, switch_kitchen_flow or change_kitchen_flow; to stop selling them, set_sold_out.',
    input: z.object({ venue: VenueText, station: z.string().trim().min(1).max(60).describe('The station, by name'), in_use: z.boolean(), id: PinnedId }),
    confirm: true,
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const p = await stationPlan(ctx, { venue: undo.venue_id, id: undo.station_id, in_use: !undo.in_use }), { venue, s } = p
      refuseLast(p, !undo.in_use)
      await callApi(ctx, 'PATCH', '/api/pos/kds-stations/' + s.id, { body: stationBody(s, !undo.in_use) })
      return { message: s.name + ' at ' + venue.name + ' is ' + (undo.in_use ? 'closed' : 'open') + ' again.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const p = await stationPlan(ctx, input), { venue, setup, s } = p
      const sold = soldAt(setup, await liveMenus(ctx)), { flow, then } = refuseLast(p, input.in_use, sold)
      const changes = flow ? flowChanges(flow, flow, sold, then) : []
      const lost = changes.filter(c => c.lost).map(c => dishWords(c.dishes, sold) + (c.when ? ' (' + c.when + ')' : ''))
      const dark = [...new Set(changes.flatMap(c => c.dark))]
      const { cfg, orders, now } = input.in_use ? {} : await kitchenOf(ctx, venue)
      const here = cfg?.stations[s.id] ? stationTickets(orders, cfg.stations[s.id], now, cfg).length : 0
      const warnings = [
        ...(here ? [plural(here, 'ticket') + (here === 1 ? ' is' : ' are') + ' on its screen now and ' + (here === 1 ? 'goes' : 'go') + ' on to the next station, whether made or not. Tell the kitchen.'] : []),
        ...(lost.length ? ['On no kitchen screen from then on: ' + lost.join('; ') + '.'] : []),
        ...(dark.length ? ['No kitchen screen shows ' + listWords(dark, 'or') + ', so nobody sees its tickets.'] : []),
      ]
      return {
        title: (input.in_use ? 'Open ' : 'Close ') + s.name + ' at ' + venue.name + '?',
        lines: [
          ...(input.in_use ? [] : ['While it is closed ' + offWords(s.kind)]),
          ...(changes.length ? ['Dishes that go another way:', ...changes.slice(0, MAX_LINES).map(c => changeLine(c, sold)), ...(changes.length > MAX_LINES ? ['and ' + plural(changes.length - MAX_LINES, 'more change')] : [])] : ['No dish goes another way.']),
          'It counts for the next dish sent.' + (input.in_use ? ' Dishes on the screens that nobody has made yet come back to it.' : ''),
        ],
        before: [s.name + ': ' + (input.in_use ? 'closed' : 'open')], after: [s.name + ': ' + (input.in_use ? 'open' : 'closed')],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: input.in_use ? 'Open it' : 'Close it', pin: { venue: venue.id, id: s.id },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      return audited(ctx, 'switch_station', input, async () => {
        const p = await stationPlan(ctx, input), { venue, s } = p
        refuseLast(p, input.in_use)
        await callApi(ctx, 'PATCH', '/api/pos/kds-stations/' + s.id, { body: stationBody(s, input.in_use) })
        return { venue: venue.name, station: s.name, message: s.name + ' is ' + (input.in_use ? 'open.' : 'closed: ' + offWords(s.kind) + '.'), _undo: { venue_id: venue.id, station_id: s.id, in_use: input.in_use } }
      })
    },
  },

  {
    name: 'print_ticket_again',
    class: 'consequential',
    title: 'Print lost tickets again',
    activity: 'Looked at the printers\' tickets',
    section: 'kitchen',
    description:
      'Prints again the tickets of the last day that didn\'t print (the printer was off or out of paper): all of them at a venue, those of one ' +
      'printer, or one by some of its words (an order number). Put the printer right first: devices_status says what is wrong with it.',
    input: z.object({
      venue: VenueText, printer: z.string().trim().min(1).max(60).optional().describe('Only this printer\'s'),
      ticket: z.string().trim().min(1).max(60).optional().describe('Only the ones with these words, such as an order number'),
      ids: z.array(z.string().uuid()).max(MOST).optional().describe('Leave out: the card fills it in'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const { venue, setup, jobs, more } = await ticketPlan(ctx, input)
      const old = jobs.filter(j => COOKED_FROM.includes(j.kind) && Date.now() - Date.parse(j.created_at) > OLD_MINS * 60000)
      const stuck = [...new Set(jobs.map(j => j.printer_id))].map(id => setup.printers.find(p => p.id === id)).filter(Boolean)
        .map(p => ({ p, at: printerNow(p, setup) })).filter(x => x.at.tone === 'late' || (x.at.tone === 'due' && x.at.todo))
      const warnings = [
        ...(old.length ? [(old.length === 1 ? 'One kitchen ticket is' : old.length + ' kitchen tickets are') + ' more than ' + OLD_MINS + ' minutes old: check nobody has made ' + (old.length === 1 ? 'it' : 'them') + ' already.'] : []),
        ...stuck.map(({ p, at }) => p.name + ': ' + at.word + '. ' + at.todo),
      ]
      return {
        title: 'Print ' + (jobs.length === 1 ? 'this ticket' : 'these ' + jobs.length + ' tickets') + ' again at ' + venue.name + '?',
        lines: [...jobs.map(j => (j.title || (j.kind === 'receipt' ? 'Receipt' : 'Ticket')) + ', ' + (j.printer_name || 'a printer that is gone') + ', sent ' + agoWords(j.created_at) + (j.error ? ': ' + j.error : '')), ...(more > 0 ? ['and ' + more + ' more after these'] : [])],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Print again', pin: { venue: venue.id, ids: jobs.map(j => j.id) },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      return audited(ctx, 'print_ticket_again', input, async () => {
        const { venue, jobs } = await ticketPlan(ctx, input)
        let sent = 0
        for (const j of jobs) {
          try { await callApi(ctx, 'POST', '/api/pos/print-jobs/' + j.id + '/again', { body: {} }); sent++ } catch (err) { if (err?.status !== 422) throw err }
        }
        return { venue: venue.name, printed_again: sent, message: sent ? plural(sent, 'ticket') + (sent === 1 ? ' is' : ' are') + ' on the way to the printer.' : 'They have printed since, so nothing was sent.' }
      })
    },
  },
]
