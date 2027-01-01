// src/ai/tools/kitchen.js
//
// Kitchen flows for Pepper (the Kitchen flow designer, /pos/kitchen-flow;
// migrations 169 to 265): which dishes go to which station, and so to which
// kitchen screen. Everything goes through the page's own routes (callApi to
// /api/pos), so the checks, the locks and what tells the screens are the page's.
//
//   kitchen_flows         the flows, the one in use, one of them step by step
//                         in words, and where a dish goes        pos_setup, view
//   switch_kitchen_flow   put another flow in use                reversible
//   make_kitchen_flow     a new flow, or a copy of one           reversible
//   change_kitchen_flow   who takes which link, links added and
//                         taken out, stations in and out, a name  reversible
//   delete_kitchen_flow   one that isn't in use                  destructive
//
// A wrong link sends dishes to the wrong screen, so a card never shows the
// links alone: it says which dishes end up somewhere else, from where to where
// (flowChanges(), shared/pos/flowChange.js, worked out as the kitchen does
// it), which would show on no screen, and whether the flow is in use. That is
// worked out at every venue the flow is in use at (effect()), with that
// venue's stations, screens and live menu: a shared flow can be harmless at
// one and empty the kitchen of another. A card is held to what it showed by
// one stamp: the flow as it was and as it would be, by id, with every line and
// warning on the card, so whatever changed since that the card depends on
// refuses it. A change to the flow in use counts for the next dish sent;
// dishes on the screens stay where they are. Neither a change, a switch nor an
// Undo leaves a kitchen with no dish coming in. The model is given names,
// never ids.

import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import { GROUP_WORDS, currentLimit } from '../../config/venueLimit.js'
import { loadMenuVersions } from '../../services/menuReleases.js'
import { callApi, requireStaffPermission, ToolError } from '../context.js'
import { PinnedId, SeenPin, VenueText, audited, cardStamp, localParts, longDate, pickByName, plural, sameAsCard, venueFor } from './util.js'
import { KIND_LABELS, NAMED_TARGET_KINDS, START, flowName, flowProblems, flowWarnings, isBumpKind, isExcept } from '../../../../shared/pos/kitchen.js'
import { boxWords, flowSentence, flowSteps, listWords, targetWords } from '../../../../shared/pos/flowWords.js'
import { timerLabel, timerProblems } from '../../../../shared/pos/kitchenTimers.js'
import { changeLine, dishWords, flowChanges, flowReaches, lookupsOf, screensOf, sendersOf, tooManyKinds, waysOf, withSoldMenu } from '../../../../shared/pos/flowChange.js'

export const order = 61
export const sections = {
  kitchen: { label: 'The kitchen: what is on its screens now, stations closed and opened, lost tickets, and which station each dish goes to', modules: ['pos_setup'] },
}
export const promptLines = [
  'Kitchen flows (/pos/kitchen-flow), which station each dish goes to: kitchen_flows (the flows, the one in use, one in words, ' +
    'where a dish goes), switch_kitchen_flow (put another in use: the grill is down), make_kitchen_flow (a new one or a copy), ' +
    'change_kitchen_flow (send desserts to the cold station), delete_kitchen_flow.',
]
export const promptNotes = [
  'Kitchen flows: read kitchen_flows before changing one. Out of each box a dish takes the link whose filter names it most closely: the ' +
    'dish itself, then its section, the till it was sent from, its revenue stream, its order type, all but some, then every dish. So to send ' +
    'some dishes another way, add a link that names them; the link for every dish then no longer takes them. An "always" link takes its ' +
    'dishes as well, and printers are judged on their own. The stations here are the kitchen screens\' own; the stations on How we work ' +
    '(change_stations) are names for written steps and send no ticket anywhere.',
]

const PAGE = '/pos/kitchen-flow'
const IN = 'Orders in'

// ── Reading ───────────────────────────────────────────────

export const loadSetup = (ctx, venue) => callApi(ctx, 'GET', '/api/pos/venues/' + venue.id + '/setup')
export const activeOf = setup => setup.kds_flows.find(f => f.id === setup.kds_active_flow_id) || setup.kds_flows[0]
const flowTitle = f => f.name + (f.shared ? ' (shared by every venue)' : '')

/** The venue, its setup and the flow meant: the one named, else the one in use. */
async function find(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const setup = await loadSetup(ctx, venue)
  const flow = input.id ? setup.kds_flows.find(f => f.id === input.id) : input.flow ? pickByName(setup.kds_flows, input.flow, f => f.name, 'kitchen flow') : activeOf(setup)
  if (!flow) throw new ToolError('That kitchen flow isn\'t there any more.', 404)
  return { venue, setup, flow }
}

/** A flow's boxes: the venue's stations in it, or a shared flow's named boxes, each with the station it is here. */
function boxesOf(flow, setup) {
  if (!flow.shared) { const off = new Set(flow.off_station_ids); return setup.kds_stations.filter(s => !off.has(s.id)) }
  return flow.boxes.map(b => { const here = setup.kds_stations.find(s => flowName(s.name) === flowName(b.name)); return { ...b, settings: here?.settings, is_active: here?.is_active, here: !!here } })
}

/** The venues a flow is in use at: [{ id, name }], this one included. */
const usedAt = (flow, setup) => (flow.shared ? (setup.kds_locations || []).filter(v => v.active_flow_id === flow.id).map(v => ({ id: v.id, name: v.name }))
  : activeOf(setup)?.id === flow.id ? [{ id: setup.venue.id, name: setup.venue.name }] : [])
const namesOf = venues => listWords(venues.map(v => v.name))

/** The live menus of every venue; menusAt() a venue's own, as its tills get them. */
export const liveMenus = ctx => withTenant(ctx.tenantId, tx => loadMenuVersions(tx, ctx.tenantId))
export const soldAt = (setup, menus) => withSoldMenu(setup, menus.filter(m => !m.venue_id || m.venue_id === setup.venue.id))

function steps(flow, setup) {
  const boxes = boxesOf(flow, setup), lk = lookupsOf(setup)
  return flowSteps(boxes, flow.links, { lk, words: b => boxWords(b, { here: b.here !== false, printer: setup.printers.find(p => p.id === b.settings?.printer_id)?.name }) })
    .map(s => ({ at: s.name, ...(s.kind === 'start' ? {} : { kind: KIND_LABELS[s.kind], does: s.does }), ...(s.goes.length ? { then: s.goes } : {}) }))
}

// ── A flow as it is saved ─────────────────────────────────

const bare = l => ({ from: l.from || null, to: l.to, targets: l.targets || [], exclude: isExcept(l), always: !!l.always })
/** What a save sends: every field, also the ones Pepper doesn't change (the layout, the timers). */
const bodyOf = f => (f.shared
  ? { boxes: f.boxes.map(({ id, name, kind }) => ({ id, name, kind })), links: f.links.map(bare), layout: f.layout, timers: f.timers }
  : { links: f.links.map(bare), layout: f.layout, off_station_ids: f.off_station_ids, timers: f.timers })
/** What a flow does, to compare by: without the places in the picture. */
const stateOf = f => [f.name, f.links.map(bare).map(l => [l.from, l.to, l.targets.map(t => [t.kind, t.id ?? null, t.name ?? null]), l.exclude, l.always]),
  [...(f.off_station_ids || [])].sort(), (f.boxes || []).map(b => [b.id, b.name, b.kind]), f.timers.map(t => [t.from, t.from_when, t.to, t.per, t.target_mins, t.name])]

/**
 * A flow without what it still names that is gone: a station left out and
 * deleted, a dish, section, till, stream or order type a link names, a timer
 * at a box that isn't there. The save refuses them, and the designer drops
 * them as it opens a flow (seedDraft()). As dropFlowTarget() (posSetup.js): a
 * link that named only those goes, an Except link then takes every dish.
 * { flow, said: [words] }.
 */
async function tidied(ctx, flow, setup) {
  const known = { order_type: setup.order_types, device: sendersOf(setup), revenue_stream: setup.revenue_streams, item: setup.items, section: setup.sections }
  const ids = Object.fromEntries(Object.entries(known).map(([kind, rows]) => [kind, new Set(rows.map(r => r.id))]))
  const unknown = flow.links.flatMap(l => l.targets || []).filter(t => ids[t.kind] && !ids[t.kind].has(t.id) && !(flow.shared && NAMED_TARGET_KINDS.includes(t.kind)))
  // A dish or a section can be on another venue's menu: it is gone only when no menu has it.
  const menu = unknown.filter(t => t.kind === 'item' || t.kind === 'section').map(t => t.id)
  const there = new Set(menu.length ? (await withTenant(ctx.tenantId, tx => tx`
    SELECT id FROM menu_items WHERE tenant_id = ${ctx.tenantId} AND id = ANY(${menu}::uuid[])
    UNION SELECT id FROM menu_sections WHERE tenant_id = ${ctx.tenantId} AND id = ANY(${menu}::uuid[])`)).map(r => r.id) : [])
  const gone = new Set(unknown.filter(t => !there.has(t.id)).map(t => t.id))
  const boxes = boxesOf(flow, setup), nameOf = id => (id ? boxes.find(b => b.id === id)?.name || 'a station' : IN), said = []
  const links = flow.links.flatMap(l => {
    const left = (l.targets || []).filter(t => !gone.has(t.id))
    if (left.length === (l.targets || []).length) return [l]
    const goes = !left.length && !isExcept(l)
    said.push('Tidied: the link ' + nameOf(l.from) + ' to ' + nameOf(l.to) + (goes ? ' named only things that are gone, so it goes' : ' no longer names something that is gone'))
    return goes ? [] : [{ ...l, targets: left, exclude: isExcept(l) && left.length > 0 }]
  })
  const has = new Set(boxes.map(b => b.id)), timers = flow.timers.filter(t => (t.from === START || has.has(t.from)) && has.has(t.to))
  if (timers.length < flow.timers.length) said.push('Tidied: a timer at a station that is gone')
  return { flow: { ...flow, links, timers, off_station_ids: (flow.off_station_ids || []).filter(id => setup.kds_stations.some(s => s.id === id)) }, said }
}

// ── What a change does, and where ─────────────────────────

const MAX_LINES = 14, MAX_GROUPS = 4, AT_ONCE = 4
/** Venues with the same words together: [{ venues: [name], words }]. */
function alike(places, wordsOf) {
  const out = new Map()
  for (const p of places) { const w = wordsOf(p), k = JSON.stringify(w); if (!out.has(k)) out.set(k, { venues: [], words: w }); out.get(k).venues.push(p.name) }
  return [...out.values()].filter(g => g.words.length)
}

/**
 * What `after` does in place of `before` at each venue that follows the flow
 * (the one asked about when none does): { used, lines, warnings, stops },
 * worked out with that venue's own stations, screens and live menu. stops:
 * the venues that follow it where dishes came in and none would any more.
 */
async function effect(ctx, { setup, before, after, used }) {
  const menus = await liveMenus(ctx), venues = used.length ? used : [setup.venue], places = []
  for (let i = 0; i < venues.length; i += AT_ONCE) {
    places.push(...await Promise.all(venues.slice(i, i + AT_ONCE).map(async v => {
      const at = soldAt(v.id === setup.venue.id ? setup : await loadSetup(ctx, v), menus), changes = flowChanges(before, after, at)
      const names = new Set([...before.links, ...after.links].flatMap(l => l.targets || []).filter(t => t.kind === 'section').map(t => t.id))
      return {
        name: v.name,
        lines: [...changes.slice(0, MAX_LINES).map(c => changeLine(c, at)), ...(changes.length > MAX_LINES ? ['and ' + plural(changes.length - MAX_LINES, 'more change')] : [])],
        lost: changes.filter(c => c.lost).map(c => dishWords(c.dishes, at) + (c.when ? ' (' + c.when + ')' : '')),
        dark: [...new Set(changes.flatMap(c => c.dark))],
        moved: [...new Set(at.moved.filter(m => names.has(m.from) || names.has(m.to)).map(m => m.name))],
        many: tooManyKinds([before, after], at) ? ['x'] : [],
        stops: used.length > 0 && flowReaches(before, at) && !flowReaches(after, at),
      }
    })))
  }
  const shared = before.shared || after.shared, at = g => (shared ? ' at ' + listWords(g.venues) : '')
  const warn = (key, words) => alike(places, p => p[key]).map(g => words(g))
  const groups = alike(places, p => p.lines), still = places.filter(p => !p.lines.length)
  return {
    stops: places.filter(p => p.stops).map(p => p.name),
    lines: [
      ...groups.slice(0, MAX_GROUPS).flatMap(g => ['Dishes that go another way' + at(g) + ':', ...g.words]),
      ...(groups.length > MAX_GROUPS ? ['Dishes go another way at ' + listWords(groups.slice(MAX_GROUPS).flatMap(g => g.venues)) + ' too: ask about one of them to see how.'] : []),
      ...(still.length ? ['No dish goes another way' + at({ venues: still.map(p => p.name) }) + '.'] : []),
    ],
    warnings: [
      ...warn('lost', g => 'On no kitchen screen' + at(g) + ' from then on: ' + g.words.join('; ') + '.'),
      ...warn('dark', g => 'No kitchen screen' + at(g) + ' shows ' + listWords(g.words, 'or') + ': set that on Kitchen screens, or nobody sees its tickets.'),
      ...warn('moved', g => listWords(g.words.length > 5 ? [...g.words.slice(0, 5), g.words.length - 5 + ' more'] : g.words) + (g.words.length > 1 ? ' are' : ' is') +
        ' in another section in the menu\'s draft. This goes by the published menu, which the tills use, and changes once the draft is published.'),
      ...warn('many', g => 'The links tell very many kinds of order apart' + at(g) + ', so not every mix of them was looked at. Try it in the test kitchen first.'),
    ],
  }
}

/** The venues a shared flow's boxes don't fit: no station of the name, one switched off, or one of another kind. only: these boxes. */
function misfits(flow, setup, only = null) {
  const out = []
  for (const v of setup.kds_locations.filter(x => x.stations.length)) {
    const none = []
    for (const b of flow.boxes.filter(x => !only || only.has(x.id))) {
      const named = v.stations.filter(s => flowName(s.name) === flowName(b.name)), s = named.find(x => x.is_active) || named[0]
      if (!s) none.push(b.name)
      else if (!s.is_active) out.push(b.name + ' is switched off at ' + v.name + ', so dishes skip it there.')
      else if (s.kind !== b.kind) out.push('At ' + v.name + ', ' + b.name + ' is set up as ' + KIND_LABELS[s.kind] + ', not ' + KIND_LABELS[b.kind] + ', and works as that.')
    }
    if (none.length) out.push(v.name + ' has no ' + listWords(none, 'or') + ', so no dish goes there at ' + v.name + '.')
  }
  return out
}

export const NOW = 'It counts for the next dish sent. Dishes already on the screens stay where they are.'
/** The one mistake that stops a kitchen: refused, not only said. */
function refuseStop(stops, flow, then) {
  if (stops.length) throw new ToolError('No dish would reach any station at ' + listWords(stops) + ', and ' + flow.name + ' is in use there. ' + then, 422)
}

/** A shared flow is every venue's: a login limited to some can't change it (the route refuses it too). */
function mayShare(flow) {
  if (flow.shared && currentLimit()) throw new ToolError(GROUP_WORDS, 403)
}

// ── Names, as what a link is saved with ───────────────────

const Names = what => z.array(z.string().trim().min(1).max(200)).min(1).max(100).optional().describe(what)
const Filters = {
  dishes: Names('Dishes by name, a meal deal too'),
  sections: Names('Menu sections by name: every dish in them, also ones added later'),
  order_types: Names('Order types by name, such as Delivery'),
  tills: Names('Tills and kiosks by name: the orders sent from them'),
  revenue_streams: Names('Revenue streams by name'),
}

/** Every row of that name: one dish can stand on two menus. */
function allNamed(rows, text, nameOf, what) {
  const t = text.trim().toLowerCase(), same = rows.filter(r => nameOf(r).toLowerCase() === t)
  if (same.length) return same
  const one = pickByName([...new Map(rows.map(r => [nameOf(r).toLowerCase(), r])).values()], text, nameOf, what)
  return rows.filter(r => nameOf(r).toLowerCase() === nameOf(one).toLowerCase())
}

function targetsOf(c, flow, setup) {
  const out = []
  const ids = (names, kind, rows, nameOf, what) => { for (const n of names || []) for (const r of allNamed(rows, n, nameOf, what)) out.push({ kind, id: r.id }) }
  /** A shared flow names tills and streams: each venue has its own of that name. */
  const named = (names, kind, rows, what) => {
    if (!flow.shared) return ids(names, kind, rows, r => r.name, what)
    for (const n of names || []) out.push({ kind, name: pickByName((setup.kds_shared_names[kind] || []).map(name => ({ name })), n, r => r.name, what).name })
  }
  ids(c.dishes, 'item', setup.items, r => r.name, 'dish')
  ids(c.sections, 'section', setup.sections, r => r.title, 'menu section')
  ids(c.order_types, 'order_type', setup.order_types.filter(t => t.is_active !== false), r => r.name, 'order type')
  named(c.tills, 'device', sendersOf(setup), 'till or kiosk')
  named(c.revenue_streams, 'revenue_stream', setup.revenue_streams, 'revenue stream')
  const key = t => t.kind + ':' + (t.id || flowName(t.name))
  return out.filter((t, i) => out.findIndex(x => key(x) === key(t)) === i)
}

/** "every dish", "only Fries and dishes from Desserts", "everything but Fries". */
function takesWords(l, setup) {
  const lk = lookupsOf(setup), what = [...new Set((l.targets || []).map(t => targetWords(t, lk)))]
  return (l.always ? 'always ' : '') + (!what.length ? 'every dish' : (isExcept(l) ? 'everything but ' : 'only ') + listWords(what))
}

// ── change_kitchen_flow ───────────────────────────────────

const CHANGES = ['add_link', 'change_link', 'remove_link', 'put_in_station', 'take_out_station']
const FILTER_KEYS = Object.keys(Filters)
const TAKES = {
  add_link: ['from', 'to', 'takes', 'always', ...FILTER_KEYS], change_link: ['from', 'to', 'takes', 'always', ...FILTER_KEYS], remove_link: ['from', 'to'],
  put_in_station: ['station'], take_out_station: ['station'],
}
const Box = what => z.string().trim().min(1).max(60).optional().describe(what)
const ChangeIn = z.object({
  do: z.enum(CHANGES),
  from: Box('add_link, change_link, remove_link: the station the dishes come from. Left out: Orders in, where every order starts'),
  to: Box('add_link, change_link, remove_link: the station they go on to'),
  station: Box('put_in_station, take_out_station: the station. Taken out, its links go too'),
  takes: z.enum(['every_dish', 'only', 'all_but', 'also', 'no_longer']).optional()
    .describe('Which dishes take the link. only and all_but: the ones listed, in place of what was there. change_link: also adds the ones listed to an "only" link, no_longer takes them off it'),
  always: z.boolean().optional().describe('True: its dishes take this link as well as the way they go otherwise, so they go two ways'),
  ...Filters,
})

function onlyWhatItTakes(c) {
  const extra = Object.keys(c).filter(k => k !== 'do' && c[k] != null && !TAKES[c.do].includes(k))
  if (extra.length) throw new ToolError(c.do + ' has no place for ' + extra.join(', ') + ', so nothing was done. It takes: ' + TAKES[c.do].join(', ') + '.', 422)
}

/** What a link takes after a change, said out and checked. */
function filterOf(c, was, flow, setup) {
  const list = targetsOf(c, flow, setup), takes = c.takes || (list.length ? (was ? null : 'only') : was ? 'same' : 'every_dish')
  if (!takes) throw new ToolError('Say with takes whether the link takes only the ones listed, all but them, also them, or no longer them.', 422)
  if (['only', 'all_but', 'also', 'no_longer'].includes(takes) && !list.length) throw new ToolError('Say which dishes, sections, order types, tills or revenue streams.', 422)
  if (takes === 'every_dish' && list.length) throw new ToolError('A link for every dish has no list. Use only or all_but with a list.', 422)
  if (takes === 'same') return { targets: was.targets, exclude: was.exclude }
  if (takes === 'every_dish') return { targets: [], exclude: false }
  if (takes === 'only' || takes === 'all_but') return { targets: list, exclude: takes === 'all_but' }
  if (!was) throw new ToolError('also and no_longer change a link that is there: use change_link.', 422)
  if (isExcept(was) || !was.targets.length) throw new ToolError('That link takes ' + takesWords(was, setup) + ': say the whole list with only or all_but.', 422)
  const same = (a, b) => a.kind === b.kind && (a.id || flowName(a.name)) === (b.id || flowName(b.name))
  if (takes === 'also') return { targets: [...was.targets, ...list.filter(t => !was.targets.some(x => same(x, t)))], exclude: false }
  const miss = list.filter(t => !was.targets.some(x => same(x, t)))
  if (miss.length) throw new ToolError('The link doesn\'t name ' + listWords([...new Set(miss.map(t => targetWords(t, lookupsOf(setup))))], 'or') + '. It takes ' + takesWords(was, setup) + '.', 422)
  const left = was.targets.filter(t => !list.some(x => same(x, t)))
  if (!left.length) throw new ToolError('Nothing would be left on that link, and a link with no list takes every dish: take the link out with remove_link.', 422)
  return { targets: left, exclude: false }
}

async function changePlan(ctx, input) {
  const { venue, setup, flow } = await find(ctx, input)
  mayShare(flow)
  const tidy = input.rename ? { flow, said: [] } : await tidied(ctx, flow, setup)
  const after = structuredClone({ ...tidy.flow, links: tidy.flow.links.map(l => ({ ...l, ...bare(l) })) })
  const touched = new Set()
  const said = []
  const boxAt = text => {
    if (!text || /^orders? in$/i.test(text.trim())) return null
    const named = s => s.name.toLowerCase() === text.trim().toLowerCase(), out = flow.shared ? [] : setup.kds_stations.filter(s => after.off_station_ids.includes(s.id))
    if (out.some(named) && !boxesOf(after, setup).some(named)) throw new ToolError(text + ' is out of this flow: put it in first (put_in_station).', 422)
    return pickByName(boxesOf(after, setup), text, b => b.name, 'station in ' + flow.name, 'This flow has no stations yet.')
  }
  const say = id => (id ? boxesOf(after, setup).find(b => b.id === id)?.name || 'a station' : IN)
  const arrow = l => say(l.from) + ' to ' + say(l.to)
  for (const c of input.changes || []) {
    onlyWhatItTakes(c)
    if (c.do === 'put_in_station' || c.do === 'take_out_station') {
      if (!c.station) throw new ToolError('Say which station.', 422)
      if (c.do === 'take_out_station') {
        const b = boxAt(c.station)
        if (!b) throw new ToolError(IN + ' is where every order starts: it can\'t be taken out.', 422)
        const links = after.links.filter(l => l.from === b.id || l.to === b.id), timers = after.timers.filter(t => t.from === b.id || t.to === b.id)
        said.push(b.name + ' is out of this flow' + (links.length ? ', and so is what led to and from it: ' + links.map(arrow).join('; ') : '') + (timers.length ? '. Its timers go too: ' + timers.map(t => timerLabel(t, Object.fromEntries(boxesOf(after, setup).map(x => [x.id, x.name])))).join(', ') : ''))
        after.links = after.links.filter(l => !links.includes(l))
        after.timers = after.timers.filter(t => !timers.includes(t))
        if (flow.shared) after.boxes = after.boxes.filter(x => x.id !== b.id)
        else after.off_station_ids = [...after.off_station_ids, b.id]
      } else if (flow.shared) {
        const has = new Set(after.boxes.map(b => flowName(b.name)))
        // Of one name at several venues, this venue's own says what kind it is (misfits() says where it is another).
        const all = [...setup.kds_locations.filter(v => v.id !== venue.id).flatMap(v => v.stations), ...setup.kds_stations]
        const every = [...new Map(all.map(s => [flowName(s.name), s])).values()].filter(s => !has.has(flowName(s.name)))
        const s = pickByName(every, c.station, x => x.name, 'station at any venue that isn\'t in this flow'), id = randomUUID()
        after.boxes = [...after.boxes, { id, name: s.name, kind: s.kind }]
        touched.add(id)
        said.push(s.name + ' (' + KIND_LABELS[s.kind] + ') is in this flow')
      } else {
        const s = pickByName(setup.kds_stations.filter(x => after.off_station_ids.includes(x.id)), c.station, x => x.name, 'station that is out of this flow', 'Every station is in it. A new one is added on Kitchen screens, Stations.')
        after.off_station_ids = after.off_station_ids.filter(id => id !== s.id)
        said.push(s.name + ' is in this flow again')
      }
      continue
    }
    if (!c.to) throw new ToolError('Say which station the link goes to.', 422)
    const from = boxAt(c.from), to = boxAt(c.to)
    if (!to) throw new ToolError('Nothing goes back to ' + IN + '.', 422)
    const had = after.links.find(l => l.from === (from?.id || null) && l.to === to.id)
    for (const b of [from, to]) if (b) touched.add(b.id)
    if (c.do === 'add_link') {
      if (had) throw new ToolError('There is a link from ' + arrow(had) + ' already, for ' + takesWords(had, setup) + ': use change_link.', 409)
      const l = { from: from?.id || null, to: to.id, always: !!c.always, ...filterOf(c, null, flow, setup) }
      after.links = [...after.links, l]
      said.push('New link, ' + arrow(l) + ': ' + takesWords(l, setup))
    } else {
      if (!had) throw new ToolError('There is no link from ' + (from?.name || IN) + ' to ' + to.name + '. ' + (c.do === 'change_link' ? 'Add one with add_link.' : ''), 404)
      if (c.do === 'remove_link') {
        after.links = after.links.filter(l => l !== had)
        said.push('Link taken out, ' + arrow(had) + ' (it took ' + takesWords(had, setup) + ')')
      } else {
        const l = { ...had, ...filterOf(c, had, flow, setup), always: c.always ?? had.always }
        if (cardStamp(bare(l)) === cardStamp(bare(had))) throw new ToolError('The link from ' + arrow(had) + ' takes ' + takesWords(had, setup) + ' already.', 409)
        after.links = after.links.map(x => (x === had ? l : x))
        said.push('Link ' + arrow(l) + ': ' + takesWords(l, setup) + ', was ' + takesWords(had, setup))
      }
    }
  }
  if (input.rename) {
    if (said.length) throw new ToolError('Rename it in a call of its own.', 422)
    if (setup.kds_flows.some(f => f.id !== flow.id && flowName(f.name) === flowName(input.rename))) throw new ToolError('There is a kitchen flow called ' + input.rename + ' already.', 409)
    after.name = input.rename
    said.push('Called ' + input.rename + ' from now on, was ' + flow.name)
  }
  if (!said.length) throw new ToolError('Say what to change.', 422)
  const boxes = boxesOf(after, setup), used = usedAt(flow, setup)
  const problems = [...flowProblems(boxes, after.links), ...timerProblems(after.timers, Object.fromEntries(boxes.map(b => [b.id, b])))]
  if (problems.length) throw new ToolError(problems.join('. ').replace(/\.*$/, '.'), 422)
  const e = input.rename ? { lines: [], warnings: [], stops: [] } : await effect(ctx, { setup, before: flow, after, used })
  refuseStop(e.stops, flow, 'Link ' + IN + ' to a station ' + listWords(e.stops) + (e.stops.length > 1 ? ' have' : ' has') + ', in the same call.')
  const was = flowWarnings(boxesOf(flow, setup), flow.links)
  const lines = input.rename ? said : [...said, ...tidy.said, ...e.lines,
    used.length ? 'It is the flow in use at ' + namesOf(used) + '. ' + NOW : 'It isn\'t in use: nothing changes in the kitchen until it is.']
  if (flow.shared) lines.push('Every venue shares this flow.')
  const warnings = input.rename ? [] : [...e.warnings, ...flowWarnings(boxes, after.links).filter(w => !was.includes(w)), ...(flow.shared ? misfits(after, setup, touched) : [])]
  // A box put in a shared flow gets an id of its own each time: in the stamp it goes by its name.
  const made = new Map((after.boxes || []).filter(b => !flow.boxes.some(x => x.id === b.id)).map(b => [b.id, 'new ' + b.name])), ref = id => made.get(id) || id
  const shape = { ...after, boxes: after.boxes?.map(b => ({ ...b, id: ref(b.id) })), links: after.links.map(l => ({ ...l, from: ref(l.from), to: ref(l.to) })) }
  return { venue, setup, flow: tidy.flow, after, said: [...said, ...tidy.said], used, effect: e, lines, warnings, seen: cardStamp([stateOf(flow), stateOf(shape), used.map(v => v.id), lines, warnings]) }
}

const undoOf = ({ venue, flow, used }, now) => ({ venue_id: venue.id, flow_id: flow.id, name: flow.name, used: used.map(v => v.id), before: { ...bodyOf(flow), name: flow.name }, after: cardStamp(stateOf(now)) })

/** The flow as it is now, for an Undo: gone, or changed since, and nothing is put back over it. */
async function asLeft(ctx, undo) {
  await requireStaffPermission(ctx, 'pos_setup', 'manage')
  const setup = await callApi(ctx, 'GET', '/api/pos/venues/' + undo.venue_id + '/setup')
  const flow = setup.kds_flows.find(f => f.id === undo.flow_id)
  if (!flow) throw new ToolError('That kitchen flow was deleted since, so this can\'t be undone.', 409)
  if (undo.after && cardStamp(stateOf(flow)) !== undo.after) throw new ToolError('The kitchen flow ' + flow.name + ' was changed again since, so this can\'t be undone.', 409)
  return { setup, flow }
}

const FlowText = z.string().trim().min(1).max(60)
const canChange = ctx => requireStaffPermission(ctx, 'pos_setup', 'manage')

export const kitchenTools = [
  {
    name: 'kitchen_flows',
    activity: 'Looked at the kitchen flow',
    section: 'kitchen',
    title: 'Kitchen flows',
    description: 'A venue\'s kitchen flows: their names, the one in use and who switched to it last, and one of them (the one in use unless flow is ' +
      'given) step by step from Orders in: which dishes each station gets and where they go next, which kitchen screens show each station, ' +
      'the stations left out, and what looks wrong in it. With dish: the way that dish takes, for each kind of order the flow tells apart. ' +
      'How fast the kitchen was is kitchen_report.',
    input: z.object({
      venue: VenueText,
      flow: FlowText.optional().describe('The flow to read, by name. Left out: the one in use'),
      dish: z.string().trim().min(1).max(200).optional().describe('Where does this dish go?'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'pos_setup', 'view')
      const { venue, setup, flow } = await find(ctx, input)
      const active = activeOf(setup), boxes = boxesOf(flow, setup)
      const at = setup.kds_flow_switched_at && localParts(setup.kds_flow_switched_at, venue.timezone)
      const sold = input.dish && soldAt(setup, await liveMenus(ctx)), dishes = sold && allNamed(sold.items, input.dish, r => r.name, 'dish')
      return {
        venue: venue.name,
        in_use: active?.name,
        ...(at ? { last_switched: longDate(at.date) + ' at ' + at.time + (setup.kds_flow_switched_by ? ' by ' + setup.kds_flow_switched_by : '') } : {}),
        flows: setup.kds_flows.map(f => ({ name: f.name, ...(f.id === active?.id ? { in_use: true } : {}), ...(f.shared ? { shared_by_every_venue: true, in_use_at: usedAt(f, setup).map(v => v.name) } : {}) })),
        flow: flow.name, in_short: flowSentence(boxes, flow.links), steps: steps(flow, setup),
        ...(dishes ? {
          the_dish: dishes.map(d => ({
            name: d.name, section: sold.sections.find(s => s.id === d.section_id)?.title,
            goes: waysOf(d, flow, sold).map(w => (w.when ? w.when + ': ' : '') + (w.way || 'no station') + (w.seen ? '' : ' (on no kitchen screen)')),
          })),
        } : {}),
        kitchen_screens: setup.kds_stations.filter(s => isBumpKind(s.kind)).map(s => s.name + ': ' + (s.is_active === false ? 'switched off, so dishes skip it' : listWords(screensOf(s, setup)) || 'on no screen')),
        ...(flow.shared ? {} : { left_out: setup.kds_stations.filter(s => flow.off_station_ids.includes(s.id)).map(s => s.name) }),
        to_look_at: [...flowWarnings(boxes, flow.links), ...(flow.shared ? misfits(flow, setup) : [])],
        page: PAGE,
      }
    },
  },

  {
    name: 'switch_kitchen_flow',
    class: 'reversible',
    activity: 'Switched the kitchen flow',
    busy: 'Switching the kitchen flow...',
    section: 'kitchen',
    title: 'Switch the kitchen flow',
    description: 'Puts another kitchen flow in use at a venue, for the whole kitchen and online orders too, from the next dish sent: the grill is down, one ' +
      'cook tonight. Dishes already on the screens stay. It is the switch a kitchen screen\'s own flow button makes. To change what a flow does, ' +
      'use change_kitchen_flow.',
    input: z.object({ venue: VenueText, flow: FlowText.describe('The flow to put in use, by name'), id: PinnedId, seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      await canChange(ctx)
      const p = await switchPlan(ctx, input)
      return {
        title: 'Switch ' + p.venue.name + '\'s kitchen to ' + p.flow.name + '?',
        lines: p.lines,
        ...(p.effect.warnings.length ? { warningTitle: 'Check', warnings: p.effect.warnings } : {}),
        confirmLabel: 'Switch',
        pin: { id: p.flow.id, seen: p.seen, venue: p.venue.id },
      }
    },
    async run(ctx, input) {
      await canChange(ctx)
      const p = await switchPlan(ctx, input)
      sameAsCard(input, p.seen, 'The kitchen flows, the stations or the menu')
      return audited(ctx, 'switch_kitchen_flow', { venue: p.venue.name, from: p.active.name, to: p.flow.name }, async () => {
        await callApi(ctx, 'PUT', '/api/pos/venues/' + p.venue.id + '/kds-flows/active', { body: { flow_id: p.flow.id } })
        return {
          in_use: p.flow.name, was: p.active.name, message: p.venue.name + '\'s kitchen follows ' + p.flow.name + ' now.', page: PAGE,
          _undo: { venue_id: p.venue.id, venue: p.venue.name, to: p.active.id, from: p.flow.id },
        }
      })
    },
    async inverse(ctx, undo) {
      await canChange(ctx)
      const setup = await callApi(ctx, 'GET', '/api/pos/venues/' + undo.venue_id + '/setup')
      if (activeOf(setup)?.id !== undo.from) throw new ToolError('The kitchen was switched again since, to ' + activeOf(setup)?.name + ', so this can\'t be undone.', 409)
      const back = setup.kds_flows.find(f => f.id === undo.to)
      if (!back) throw new ToolError('The flow it was on was deleted since, so this can\'t be undone.', 409)
      if (!flowReaches(back, soldAt(setup, await liveMenus(ctx)))) throw new ToolError(back.name + ' sends dishes nowhere at ' + undo.venue + ' now, so this can\'t be undone.', 409)
      await callApi(ctx, 'PUT', '/api/pos/venues/' + undo.venue_id + '/kds-flows/active', { body: { flow_id: back.id } })
      return { message: undo.venue + '\'s kitchen follows ' + back.name + ' again.' }
    },
  },

  {
    name: 'make_kitchen_flow',
    class: 'reversible',
    activity: 'Made a kitchen flow',
    section: 'kitchen',
    title: 'Make a kitchen flow',
    description: 'Makes a new kitchen flow at a venue, a copy of one or empty. It changes nothing in the kitchen until it is put in use ' +
      '(switch_kitchen_flow), so a copy is the safe way to prepare a change: copy, change the copy, then switch.',
    input: z.object({
      venue: VenueText, name: z.string().trim().min(1).max(40),
      copy_of: FlowText.optional().describe('The flow to copy, by name. Left out: an empty one'),
      for_every_venue: z.boolean().optional().describe('True: shared, each venue\'s stations found by their names'),
      id: PinnedId,
    }),
    confirm: true,
    async describe(ctx, input) {
      await canChange(ctx)
      const p = await makePlan(ctx, input)
      return {
        title: 'Make the kitchen flow ' + input.name + '?',
        lines: [(p.from ? 'A copy of ' + flowTitle(p.from) + '.' : 'Empty: no dish goes anywhere in it until it is linked.'), input.for_every_venue ? 'Every venue can use it.' : 'For ' + p.venue.name + '.', 'Nothing changes in the kitchen until it is put in use.'],
        confirmLabel: 'Make it', pin: { venue: p.venue.id, ...(p.from ? { id: p.from.id } : {}) },
      }
    },
    async run(ctx, input) {
      await canChange(ctx)
      const p = await makePlan(ctx, input)
      return audited(ctx, 'make_kitchen_flow', { venue: p.venue.name, name: input.name, copy_of: p.from?.name }, async () => {
        const made = await callApi(ctx, 'POST', '/api/pos/venues/' + p.venue.id + '/kds-flows', { body: { name: input.name, copy_from: p.from?.id ?? null, shared: !!input.for_every_venue } })
        return { made: made.name, in_use: false, message: made.name + ' is there, not in use yet.', page: PAGE, _undo: { venue_id: p.venue.id, flow_id: made.id, after: cardStamp(stateOf(made)) } }
      })
    },
    async inverse(ctx, undo) {
      const { setup, flow } = await asLeft(ctx, undo)
      if (usedAt(flow, setup).length) throw new ToolError(flow.name + ' is in use now, so it stays.', 409)
      await callApi(ctx, 'DELETE', '/api/pos/kds-flows/' + flow.id)
      return { message: flow.name + ' is gone again.' }
    },
  },

  {
    name: 'change_kitchen_flow',
    class: 'reversible',
    activity: 'Changed the kitchen flow',
    busy: 'Working out where the dishes go...',
    section: 'kitchen',
    title: 'Change a kitchen flow',
    description: 'Changes which dishes go to which station in a kitchen flow: a link added, changed or taken out (from a station, or from Orders in, to a ' +
      'station), and which dishes take it; a station put in or taken out of the flow; or the flow renamed. Read kitchen_flows first, and ' +
      'kitchen_flows with the dish when one dish is meant. All changes of one call are made together: to send desserts to Cold instead of Grill, ' +
      'add_link to Cold with takes only and sections Desserts, a link from Cold to the Pass if there is none, and, where the link to Grill names desserts too, no_longer on that one. The card shows which dishes go ' +
      'another way. It can\'t add a station that isn\'t there, change which screen shows a station, or change timers: those are on the page.',
    input: z.object({
      venue: VenueText,
      flow: FlowText.optional().describe('The flow to change, by name. Left out: the one in use'),
      changes: z.array(ChangeIn).max(30).optional(),
      rename: z.string().trim().min(1).max(40).optional().describe('Its new name, in a call of its own'),
      id: PinnedId, seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await canChange(ctx)
      const p = await changePlan(ctx, input)
      return {
        title: 'Change the kitchen flow ' + p.flow.name + '?',
        lines: p.lines,
        ...(p.warnings.length ? { warningTitle: 'Check', warnings: p.warnings } : {}),
        confirmLabel: 'Change it',
        pin: { venue: p.venue.id, id: p.flow.id, seen: p.seen },
      }
    },
    async run(ctx, input) {
      await canChange(ctx)
      const p = await changePlan(ctx, input)
      sameAsCard(input, p.seen, 'The kitchen flow, the stations, the screens or the menu')
      return audited(ctx, 'change_kitchen_flow', { venue: p.venue.name, flow: p.flow.name, changes: p.said }, async () => {
        if (input.rename) await callApi(ctx, 'PATCH', '/api/pos/kds-flows/' + p.flow.id, { body: { name: input.rename } })
        else await callApi(ctx, 'PUT', '/api/pos/kds-flows/' + p.flow.id, { body: bodyOf(p.after) })
        const now = (await loadSetup(ctx, p.venue)).kds_flows.find(f => f.id === p.flow.id)
        return {
          changed: p.after.name, what: p.said, dishes_that_go_another_way: p.effect.lines, to_look_at: p.warnings, in_use: p.used.length > 0,
          message: p.used.length ? 'Changed. The next dish sent follows it.' : 'Changed. It isn\'t in use yet.', page: PAGE, _undo: undoOf(p, now),
        }
      })
    },
    async inverse(ctx, undo) {
      const { setup, flow } = await asLeft(ctx, undo)
      const { name, ...before } = undo.before
      if (name !== flow.name) await callApi(ctx, 'PATCH', '/api/pos/kds-flows/' + flow.id, { body: { name } })
      else {
        // Back to how it was is a change too: never one that nobody has looked at, and never one that stops a kitchen.
        const used = usedAt(flow, setup), since = used.filter(v => !undo.used.includes(v.id))
        if (since.length) throw new ToolError(flow.name + ' was put in use at ' + namesOf(since) + ' since, so undoing this would send dishes another way there with nobody having seen how. Ask for the change back, and the card says which.', 409)
        const ids = new Set((flow.shared ? before.boxes : setup.kds_stations).map(b => b.id))
        if (before.links.some(l => !ids.has(l.to) || (l.from && !ids.has(l.from)))) throw new ToolError('A station it went to was deleted since, so this can\'t be undone.', 409)
        const back = (await tidied(ctx, { ...flow, ...before }, setup)).flow
        const { stops } = await effect(ctx, { setup, before: flow, after: back, used })
        if (stops.length) throw new ToolError('Undone, no dish would reach any station at ' + listWords(stops) + ', so it stays as it is.', 409)
        // The picture stays as it stands now: someone may have tidied it since.
        await callApi(ctx, 'PUT', '/api/pos/kds-flows/' + flow.id, { body: { ...bodyOf(back), layout: { ...before.layout, ...flow.layout } } })
      }
      return { message: 'The kitchen flow ' + name + ' is as it was.' }
    },
  },

  {
    name: 'delete_kitchen_flow',
    class: 'destructive',
    destructive: true,
    activity: 'Deleted a kitchen flow',
    section: 'kitchen',
    title: 'Delete a kitchen flow',
    description: 'Deletes a kitchen flow that isn\'t in use, with its links and timers. The one in use can\'t go: switch first.',
    input: z.object({ venue: VenueText, flow: FlowText.describe('The flow, by name'), id: PinnedId, seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      await canChange(ctx)
      const p = await deletePlan(ctx, input)
      return {
        title: 'Delete the kitchen flow ' + p.flow.name + '?',
        lines: [plural(p.flow.links.length, 'link') + (p.flow.timers.length ? ' and ' + plural(p.flow.timers.length, 'timer') : '') + ' go with it.', ...(p.flow.shared ? ['Every venue shares it, so it goes everywhere.'] : []), 'The kitchen stays on ' + activeOf(p.setup).name + '.', 'This can\'t be undone.'],
        confirmLabel: 'Delete', pin: { venue: p.venue.id, id: p.flow.id, seen: p.seen },
      }
    },
    async run(ctx, input) {
      await canChange(ctx)
      const p = await deletePlan(ctx, input)
      sameAsCard(input, p.seen, 'The kitchen flow')
      return audited(ctx, 'delete_kitchen_flow', { venue: p.venue.name, flow: p.flow.name }, async () => {
        await callApi(ctx, 'DELETE', '/api/pos/kds-flows/' + p.flow.id)
        return { deleted: p.flow.name, message: 'The kitchen flow ' + p.flow.name + ' is deleted.' }
      })
    },
  },
]

async function switchPlan(ctx, input) {
  const { venue, setup, flow } = await find(ctx, input)
  const active = activeOf(setup)
  if (active.id === flow.id) throw new ToolError(venue.name + '\'s kitchen is on ' + flow.name + ' already.', 409)
  // A flow that sends nothing anywhere would stop the kitchen. A person can still do it on the page, where they see it.
  if (!flowReaches(flow, soldAt(setup, await liveMenus(ctx)))) throw new ToolError(flow.name + ' sends dishes nowhere at ' + venue.name + ', so the kitchen would get no tickets. Link ' + IN + ' to a station that is switched on first (change_kitchen_flow).', 422)
  const e = await effect(ctx, { setup, before: active, after: flow, used: [setup.venue] })
  const lines = ['In use now: ' + active.name + '.', ...e.lines, NOW]
  return { venue, setup, flow, active, effect: e, lines, seen: cardStamp([active.id, stateOf(active), stateOf(flow), lines, e.warnings]) }
}

async function makePlan(ctx, input) {
  const venue = await venueFor(ctx, input.venue)
  const setup = await loadSetup(ctx, venue)
  if (input.for_every_venue) mayShare({ shared: true })
  const from = input.copy_of ? (input.id ? setup.kds_flows.find(f => f.id === input.id) : pickByName(setup.kds_flows, input.copy_of, f => f.name, 'kitchen flow')) : null
  if (input.copy_of && !from) throw new ToolError('The flow to copy isn\'t there any more.', 404)
  if (setup.kds_flows.some(f => flowName(f.name) === flowName(input.name))) throw new ToolError('There is a kitchen flow called ' + input.name + ' already.', 409)
  return { venue, setup, from }
}

async function deletePlan(ctx, input) {
  const { venue, setup, flow } = await find(ctx, input)
  mayShare(flow)
  const used = usedAt(flow, setup)
  if (used.length) throw new ToolError(flow.name + ' is in use at ' + namesOf(used) + ': switch to another flow there first.', 409)
  return { venue, setup, flow, seen: cardStamp(stateOf(flow)) }
}

export const tools = kitchenTools
