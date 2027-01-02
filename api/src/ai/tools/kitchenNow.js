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
// dishes that is and where they go (flowChanges(), with the station off), which
// of those on its screen now nobody would see any more (itemWhere()), and never
// leaves a kitchen with no dish coming in. Confirm holds to the ways the card
// showed (seen), and the answer says them again for a connected AI app, which has
// no card. Changing what a flow does is tools/kitchen.js.

import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import { kitchenConfigNow, kitchenSync } from '../../services/kitchenSvc.js'
import { ToolError, callApi, requireStaffPermission } from '../context.js'
import { PinnedId, SeenPin, VenueText, audited, cardStamp, localParts, pickByName, plural, sameAsCard, shortDate, venueFor } from './util.js'
import { activeOf, liveMenus, loadSetup, soldAt } from './kitchen.js'
import { ageTone, isBumpKind, itemWhere, laterOrders, onOrderCounts, partRows, readyOrders, stationTickets } from '../../../../shared/pos/kitchen.js'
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
const withMods = (name, mods) => name + (mods?.length ? ' (' + mods.map(m => m.text).filter(Boolean).join(', ') + ')' : '')
/** A dish as its ticket has it: what was asked for, the dish's own allergies, a meal deal's parts made at this station, the note, a closed station it skipped. */
const dishOf = i => [
  i.qty + ' x ' + withMods(i.name, i.mods),
  i.allergies?.length && 'ALLERGY: ' + i.allergies.join(', '),
  ...partRows(i.parts).map(r => 'with ' + (r.count > 1 ? r.count + ' x ' : '') + withMods(r.part.name, r.part.mods) + (r.part.skipped?.length ? ' [' + skipWords(r.part.skipped) + ']' : '')),
  i.note && '"' + i.note + '"', i.skipped?.length && skipWords(i.skipped),
].filter(Boolean).join(', ')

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
  return { venue, s, ...waysWith({ venue, s, setup: soldAt(setup, await liveMenus(ctx)) }, input.in_use) }
}
/**
 * The station closed or opened: which dishes go another way, which then show on no screen, and which
 * would be lost by putting it back. No change here leaves a kitchen where no dish reaches a station:
 * said on the card, and asked again at Confirm, by a connected AI app and by Undo.
 */
function waysWith({ venue, s, setup }, in_use) {
  const flow = activeOf(setup), then = { ...setup, kds_stations: setup.kds_stations.map(x => (x.id === s.id ? { ...x, is_active: in_use } : x)) }
  if (!in_use && flow && flowReaches(flow, setup) && !flowReaches(flow, then)) throw new ToolError('With ' + s.name + ' closed no dish would reach any station at ' + venue.name + '. Open another one first, or switch to another kitchen flow.', 422)
  const changes = flow ? flowChanges(flow, flow, setup, then) : []
  const lostOf = list => list.filter(c => c.lost).map(c => dishWords(c.dishes, setup) + (c.when ? ' (' + c.when + ')' : ''))
  const ways = changes.map(c => changeLine(c, setup)), lost = lostOf(changes), dark = [...new Set(changes.flatMap(c => c.dark))]
  return { ways, lost, dark, back: flow ? lostOf(flowChanges(flow, flow, then, setup)) : [], seen: cardStamp([s.id, in_use, ways, lost, dark]) }
}
/** What to look at when a station is closed or opened: the dishes on its screen, and those no screen shows from then on. done: said after the change, read before it. */
async function stationWarnings(ctx, { venue, s, lost, dark }, in_use, done = false) {
  const out = []
  const { cfg, orders, now } = in_use ? {} : await kitchenOf(ctx, venue)
  if (cfg?.stations[s.id]) {
    const { [s.id]: _shut, ...stations } = cfg.stations
    const then = { ...cfg, stations, off: { ...cfg.off, [s.id]: s.kind }, off_names: { ...cfg.off_names, [s.id]: s.name } }
    // A closed station counts as done with, so a dish with nothing after it is on no screen at all. A meal deal goes by its parts made here: the deal can still be at another station, which doesn't show them.
    const made = i => (i.parts ? i.parts.filter(p => p.route?.[s.id]).map(p => ({ name: i.name + ': ' + p.name, route: p.route })) : [{ name: i.name, route: i.route }])
    const here = stationTickets(orders, cfg.stations[s.id], now, cfg).map(t => ({ order: t.order, dishes: t.items.filter(i => i.state === 'active').flatMap(i => made(i).map(x => ({ says: i.qty + ' x ' + x.name, on: itemWhere({ ...i, route: x.route }, then, now).length > 0 }))) }))
    const on = here.filter(t => t.dishes.some(d => d.on)).length, gone = here.flatMap(t => t.dishes.filter(d => !d.on).map(d => d.says + ' (' + callIt(t.order) + ')'))
    if (on) out.push(plural(on, 'ticket') + (done ? (on === 1 ? ' was' : ' were') + ' on its screen and ' + (on === 1 ? 'has' : 'have') + ' gone' : (on === 1 ? ' is' : ' are') + ' on its screen now and ' + (on === 1 ? 'goes' : 'go')) + ' on to the next station, whether made or not. Tell the kitchen.')
    if (gone.length) out.push('Off every screen ' + (done ? 'now' : 'at once') + ', made or not, because nothing comes after ' + s.name + ': ' + gone.slice(0, MAX_LINES).join('; ') + (gone.length > MAX_LINES ? '; and ' + (gone.length - MAX_LINES) + ' more' : '') + '. Tell the kitchen.')
  }
  if (lost.length) out.push('On no kitchen screen from ' + (done ? 'now' : 'then') + ' on: ' + lost.join('; ') + '.')
  if (dark.length) out.push('No kitchen screen shows ' + listWords(dark, 'or') + ', so nobody sees its tickets.')
  return out
}
/** What opening a station again does for the dishes already sent: its way is fixed when a dish is sent. */
const comesBack = kind => (!isBumpKind(kind) ? '' : ' Dishes sent before it was closed and not done here yet come back to it. Those sent while it was closed don\'t: '
  + (kind === 'prep' ? 'tell the kitchen who makes them.' : 'check those orders by hand.'))
const waysShown = ways => [...ways.slice(0, MAX_LINES), ...(ways.length > MAX_LINES ? ['and ' + plural(ways.length - MAX_LINES, 'more change')] : [])]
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
    if (!mine.length) throw new ToolError('None of those is waiting to be printed again: they printed, are on their way, or are over a day old.', 409)
    return { venue, setup, jobs: mine, gone: input.ids.length - mine.length, more: 0 }
  }
  if (!open.length) throw new ToolError('Every ticket of the last day at ' + venue.name + ' printed, or is still waiting to. One that printed is printed again on the till or the kitchen screen.', 404)
  const printer = input.printer ? pickByName([...new Map(open.map(j => [j.printer_id, { id: j.printer_id, name: j.printer_name || 'a printer that is gone' }])).values()], input.printer, p => p.name, 'printer with a ticket that didn\'t print') : null
  const words = input.ticket?.toLowerCase().replace(/^#/, '')
  const list = open.filter(j => (!printer || j.printer_id === printer.id) && (!words || (j.title || '').toLowerCase().includes(words)))
  if (!list.length) throw new ToolError('No ticket like "' + input.ticket + '" is waiting to be printed again. There ' + (open.length === 1 ? 'is ' : 'are ') + listWords(open.slice(0, 6).map(j => '"' + (j.title || 'a ticket') + '"')) + '.', 404)
  return { venue, setup, jobs: list.slice(0, MOST), gone: 0, more: Math.max(0, list.length - MOST) }
}
/** Kitchen tickets old enough that somebody may have made them from the till or by word of mouth. */
const oldOnes = jobs => jobs.filter(j => COOKED_FROM.includes(j.kind) && Date.now() - Date.parse(j.created_at) > OLD_MINS * 60000)
const jobTitle = j => j.title || (j.kind === 'receipt' ? 'Receipt' : 'Ticket')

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
      'on skip it and go on to the next station, marked as not made there, or show on no screen when none comes after it, so somebody has to know. To send its dishes to another station ' +
      'instead, switch_kitchen_flow or change_kitchen_flow; to stop selling them, set_sold_out.',
    input: z.object({ venue: VenueText, station: z.string().trim().min(1).max(60).describe('The station, by name'), in_use: z.boolean(), id: PinnedId, seen: SeenPin }),
    confirm: true,
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const p = await stationPlan(ctx, { venue: undo.venue_id, id: undo.station_id, in_use: !undo.in_use }), { venue, s } = p
      // Dishes that had no screen before the change go back to having none; no others.
      const lost = p.lost.filter(x => !undo.back.includes(x))
      if (lost.length) throw new ToolError('The kitchen was changed since, and with ' + s.name + ' ' + (undo.in_use ? 'closed' : 'open') + ' again no kitchen screen would show ' + lost.join('; ') + '. So nothing was put back.', 409)
      await callApi(ctx, 'PATCH', '/api/pos/kds-stations/' + s.id, { body: stationBody(s, !undo.in_use) })
      return { message: s.name + ' at ' + venue.name + ' is ' + (undo.in_use ? 'closed' : 'open') + ' again.' }
    },
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const p = await stationPlan(ctx, input), { venue, s, ways } = p
      const warnings = await stationWarnings(ctx, p, input.in_use)
      return {
        title: (input.in_use ? 'Open ' : 'Close ') + s.name + ' at ' + venue.name + '?',
        lines: [
          ...(input.in_use ? [] : ['While it is closed ' + offWords(s.kind)]),
          ...(ways.length ? ['Dishes that go another way:', ...waysShown(ways)] : ['No dish goes another way.']),
          'It counts for the next dish sent.' + (input.in_use ? comesBack(s.kind) : ''),
        ],
        before: [s.name + ': ' + (input.in_use ? 'closed' : 'open')], after: [s.name + ': ' + (input.in_use ? 'open' : 'closed')],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: input.in_use ? 'Open it' : 'Close it', pin: { venue: venue.id, id: s.id, seen: p.seen },
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      return audited(ctx, 'switch_station', input, async () => {
        const p = await stationPlan(ctx, input), { venue, s, ways, lost } = p
        sameAsCard(input, p.seen, 'The kitchen')
        const look = await stationWarnings(ctx, p, input.in_use, true)
        await callApi(ctx, 'PATCH', '/api/pos/kds-stations/' + s.id, { body: stationBody(s, input.in_use) })
        return {
          venue: venue.name, station: s.name, ...(ways.length ? { dishes_that_go_another_way: waysShown(ways) } : {}), ...(look.length ? { to_look_at: look } : {}),
          message: s.name + ' is ' + (input.in_use ? 'open.' : 'closed: ' + offWords(s.kind) + '.') + (lost.length ? ' On no kitchen screen from now on: ' + lost.join('; ') + '.' : ''),
          _undo: { venue_id: venue.id, station_id: s.id, in_use: input.in_use, back: p.back },
        }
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
      old_too: z.boolean().optional().describe('Only where there is no card: leave it out first, and the kitchen tickets over ' + OLD_MINS + ' minutes old are named, to ask whether anyone has made them. A card lists them with a warning either way; to print only some, name one with ticket'),
      ids: z.array(z.string().uuid()).max(MOST).optional().describe('Leave out: the card fills it in'),
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      const { venue, setup, jobs, more } = await ticketPlan(ctx, input)
      const old = oldOnes(jobs)
      const stuck = [...new Set(jobs.map(j => j.printer_id))].map(id => setup.printers.find(p => p.id === id)).filter(Boolean)
        .map(p => ({ p, at: printerNow(p, setup) })).filter(x => x.at.tone === 'late' || (x.at.tone === 'due' && x.at.todo))
      const warnings = [
        ...(old.length ? [(old.length === 1 ? 'One kitchen ticket is' : old.length + ' kitchen tickets are') + ' more than ' + OLD_MINS + ' minutes old: check nobody has made ' + (old.length === 1 ? 'it' : 'them') + ' already.'] : []),
        ...stuck.map(({ p, at }) => p.name + ': ' + at.word + '. ' + at.todo),
      ]
      return {
        title: 'Print ' + (jobs.length === 1 ? 'this ticket' : 'these ' + jobs.length + ' tickets') + ' again at ' + venue.name + '?',
        lines: [...jobs.map(j => jobTitle(j) + ', ' + (j.printer_name || 'a printer that is gone') + ', sent ' + agoWords(j.created_at) + (j.error ? ': ' + j.error : '')), ...(more > 0 ? ['and ' + more + ' more after these'] : [])],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Print again', pin: { venue: venue.id, ids: jobs.map(j => j.id) },
        // For food being cooked now: a card left for an hour would print what has been made or given up on.
        expiresAt: new Date(Date.now() + OLD_MINS * 60000),
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'manage')
      return audited(ctx, 'print_ticket_again', input, async () => {
        const { venue, jobs, gone, more } = await ticketPlan(ctx, input), old = oldOnes(jobs)
        // With no card (a connected AI app) nobody has read how old they are.
        if (!input.ids && !input.old_too && old.length) throw new ToolError('Somebody may have made these already: ' + old.map(j => jobTitle(j) + ', sent ' + agoWords(j.created_at)).join('; ') + '. Ask whether anyone has, then print them with old_too.', 422)
        const sent = []
        for (const j of jobs) {
          try { await callApi(ctx, 'POST', '/api/pos/print-jobs/' + j.id + '/again', { body: {} }); sent.push(jobTitle(j)) } catch (err) { if (err?.status !== 422) throw err }
        }
        const left = gone + jobs.length - sent.length
        return {
          venue: venue.name, printed_again: sent.length, ...(sent.length ? { tickets: sent } : {}),
          message: [
            sent.length ? plural(sent.length, 'ticket') + (sent.length === 1 ? ' is' : ' are') + ' on the way to the printer.' : 'Nothing was sent.',
            ...(left ? [plural(left, 'ticket') + (left === 1 ? ' wasn\'t' : ' weren\'t') + ' waiting to be printed any more.'] : []),
            ...(more ? [plural(more, 'more ticket') + ' didn\'t print either: ask again for those.'] : []),
          ].join(' '),
        }
      })
    },
  },
]
