// shared/pos/flowChange.js
//
// What a change to a kitchen flow does to the dishes: each dish's way before
// and after, worked out as the kitchen does it (dishRoute()), and the ones
// that differ said together. Pepper's cards show it before anyone confirms
// (api/src/ai/tools/kitchen.js). Pure: no I/O.
//
//   setup   GET /api/pos/venues/:venueId/setup: kds_stations, items (a meal
//           deal with its picks), sections, order_types, revenue_streams,
//           devices. Its dishes are the draft's: withSoldMenu() first, for
//           the ones the tills send
//   flow    one of its kds_flows, or a draft in the same shape: a venue's own
//           { links, off_station_ids }, a shared one { shared, boxes, links }

import { START, dealPicks, dishRoute, isBumpKind, offStations, resolveSharedFlow } from './kitchen.js'
import { showsInKitchen } from '../catalogue.js'
import { count, listWords } from './flowWords.js'

const byId = rows => Object.fromEntries((rows || []).map(r => [r.id, r]))
/** The venue's tills and kiosks: what a link's Sent from can name. */
export const sendersOf = setup => (setup.devices || []).filter(d => (d.kind === 'terminal' || d.kind === 'kiosk') && !d.revoked_at)

/** What a filter's names are read from (targetName() in flowWords.js). */
export const lookupsOf = setup => ({
  items: byId(setup.items), sections: byId(setup.sections), streams: byId(setup.revenue_streams),
  types: byId(setup.order_types), devices: byId(sendersOf(setup)),
})

// ── Who sees a station ────────────────────────────────────────

const isScreen = d => d.kind === 'kds' && !d.revoked_at
/** The kitchen screens that show a station: one with none picked shows them all. */
export const screensOf = (station, setup) => (setup.devices || [])
  .filter(d => isScreen(d) && (!d.settings?.station_ids?.length || d.settings.station_ids.includes(station.id))).map(d => d.name)
/** The stations some kitchen screen shows; null at a venue with no kitchen screens yet, where nothing can be said about it. */
const shownAt = setup => ((setup.devices || []).some(isScreen) ? new Set((setup.kds_stations || []).filter(s => screensOf(s, setup).length).map(s => s.id)) : null)

// ── The dishes ────────────────────────────────────────────────

const TYPED = 'typed in'
/**
 * What is looked at: every dish, what is typed in for a meal deal's choice
 * (it goes where the deal itself goes, hidden in the deal's merged way), and
 * a dish with no place on the menu, which only links that name no dish take.
 */
const entriesOf = setup => [
  ...(setup.items || []).flatMap(i => {
    const dish = { item_id: i.id, section_id: i.section_id }
    return [{ ...i, dish }, ...(i.picks?.some(p => !p.item_id) ? [{ id: i.id + ' ' + TYPED, deal: i.id, name: 'what is typed in for ' + i.name, dish }] : [])]
  }),
  { id: TYPED, name: 'dishes typed in by hand' + (setup.gloriafood ? ' or not matched from GloriaFood' : ''), dish: { item_id: null, section_id: null } },
]

/**
 * The setup with the dishes as the tills and online ordering send them: the
 * live menus (loadMenuVersions(), this venue's), and the draft's dishes that
 * aren't live yet. moved: [{ name, from, to }] live dishes the draft has in
 * another section, which go another way once it is published. Retail goods
 * never reach the kitchen.
 */
export function withSoldMenu(setup, menus) {
  const items = new Map(), sections = new Map(), skip = new Set(), inSection = {}
  for (const m of menus || []) {
    for (const s of m.sections || []) {
      sections.set(s.id, { id: s.id, menu_id: m.id, title: s.title })
      for (const i of s.items || []) {
        if (items.has(i.id) || skip.has(i.id)) continue
        if (!showsInKitchen(i.item_type)) { skip.add(i.id); continue }
        items.set(i.id, { ...i, section_id: s.id })
        ;(inSection[s.id] ||= []).push(i.id)
      }
    }
  }
  const ctx = { itemsById: Object.fromEntries(items), sectionItems: inSection }
  const live = [...items.values()].map(i => ({ id: i.id, name: i.name, section_id: i.section_id, ...(i.kind === 'combo' ? { picks: dealPicks(i, ctx) } : {}) }))
  const draft = byId(setup.items)
  return {
    ...setup,
    sections: [...(setup.sections || []), ...[...sections.values()].filter(s => !(setup.sections || []).some(x => x.id === s.id))],
    items: [...live, ...(setup.items || []).filter(i => !items.has(i.id) && !skip.has(i.id))],
    moved: live.filter(i => draft[i.id] && draft[i.id].section_id !== i.section_id).map(i => ({ name: i.name, from: i.section_id, to: draft[i.id].section_id })),
  }
}

// ── A flow here ───────────────────────────────────────────────

/**
 * A flow as the kitchen at this venue follows it, for dishRoute(): { stations:
 * { [id]: station } in use, off: { [id]: kind } the ones switched off, flow:
 * links }. A shared one also says its boxes' stations here: matches.
 */
export function flowHere(flow, setup) {
  const out = new Set(flow.shared ? [] : flow.off_station_ids || []), all = (setup.kds_stations || []).filter(s => !out.has(s.id))
  const live = all.filter(s => s.is_active !== false), at = { stations: byId(live), off: offStations(all) }
  if (!flow.shared) return { ...at, flow: flow.links || [] }
  const { links, matches } = resolveSharedFlow(flow, { stations: all, streams: setup.revenue_streams, devices: sendersOf(setup) })
  return { ...at, flow: links, matches }
}

const MAX_WHEN = 200
const few = (names, max = 3) => listWords(names.length > max + 1 ? [...names.slice(0, max), names.length - max + ' more'] : names)

/**
 * Of each thing a link can name about an order (its type, its revenue
 * stream, where it was sent from), the ones the links tell apart: [{ words,
 * target }]. Two that the same links name go the same way, so they are one.
 */
function orderDims(links, setup) {
  const types = setup.order_types || []
  return [
    // One no longer used counts while a link names it: orders of it can still be open.
    { key: 'order_type_id', kind: 'order_type', all: types, say: n => n + ' orders', rest: named => (types.every(t => t.is_active === false || named.has(t.id)) ? 'orders with no type' : 'other orders') },
    { key: 'revenue_stream_id', kind: 'revenue_stream', all: setup.revenue_streams || [], say: n => 'in ' + n, rest: () => 'anywhere else' },
    { key: 'device_id', kind: 'device', all: sendersOf(setup), say: n => 'sent from ' + n, rest: () => 'sent from anywhere else' },
  ].map(d => {
    const named = new Map()
    for (const x of d.all) {
      const by = links.flatMap((l, n) => ((l.targets || []).some(t => t.kind === d.kind && t.id === x.id) ? [n] : [])).join()
      if (by) named.set(x.id, { name: x.name, by })
    }
    if (!named.size) return [{ words: '', target: {} }]
    const alike = new Map()
    for (const [id, x] of named) alike.set(x.by, [...(alike.get(x.by) || []), { id, name: x.name }])
    return [...[...alike.values()].map(list => ({ words: d.say(few(list.map(x => x.name))), target: { [d.key]: list[0].id } })), { words: d.rest(named), target: {} }]
  })
}

/** Do the links of these flows tell more kinds of order apart than are looked at together? */
export const tooManyKinds = (flows, setup) => orderDims(flows.flatMap(f => flowHere(f, setup).flow), setup).reduce((n, d) => n * d.length, 1) > MAX_WHEN

/**
 * The kinds of order the links tell apart: [{ words, target }]. One with no
 * words when none does. The rest of them is always one of the kinds: an
 * order can have no type, and an online order has no till.
 */
export function ordersToldApart(links, setup) {
  const dims = orderDims(links, setup)
  const join = (a, b) => ({ words: [a.words, b.words].filter(Boolean).join(' '), target: { ...a.target, ...b.target } })
  // Too many together (tooManyKinds()): one thing at a time.
  if (dims.reduce((n, d) => n * d.length, 1) > MAX_WHEN) return dims.flatMap(dim => (dim.length > 1 ? dim : []))
  return dims.reduce((list, dim) => list.flatMap(a => dim.map(b => join(a, b))))
}

/** Two dishes with the same key are named by the same links, so they go the same way. */
function wayKey(links) {
  const named = kind => new Set(links.flatMap(l => (l.targets || []).filter(t => t.kind === kind).map(t => t.id)))
  const items = named('item'), sections = named('section')
  const one = d => (items.has(d.item_id) ? d.item_id : '') + '/' + (sections.has(d.section_id) ? d.section_id : '')
  return e => (e.picks?.length ? [...new Set(e.picks.map(p => one(p.item_id ? p : e.dish)))].sort().join() : one(e.dish))
}

// ── A way in words ────────────────────────────────────────────

const MAX_PATHS = 6
const same = (a, b) => a.length === b.length && a.every(x => b.includes(x))

/**
 * A way in words: "Grill and Fryer, then Pass; prints at Kitchen printer".
 * '' for none. Where the stations aren't simply one row after another it is
 * said path by path: "Grill, then Pass; also Cold". Stations a Splitter
 * shares between are joined with "or", and a printer after a station says so.
 */
export function wayWords(route, stations) {
  const ids = Object.keys(route).filter(id => stations[id])
  const name = id => stations[id].name, isPrinter = id => stations[id].kind === 'printer', shares = id => stations[id]?.kind === 'balance'
  const sorted = list => [...list].sort((a, b) => (stations[a].sort_order ?? 0) - (stations[b].sort_order ?? 0) || name(a).localeCompare(name(b)))
  const works = sorted(ids.filter(id => !isPrinter(id)))
  const before = id => route[id].filter(p => p === START || (stations[p] && !isPrinter(p)))
  const prints = sorted(ids.filter(isPrinter)).map(id => {
    const after = sorted(before(id).filter(p => p !== START)).map(name)
    return name(id) + (after.length ? (route[id].includes(START) ? ' at once and' : '') + ' after ' + listWords(after) : '')
  })

  const depth = {}
  const d = (id, n = 0) => {
    if (depth[id] != null || n > 50) return depth[id] ?? 0
    const from = before(id).filter(p => p !== START)
    return (depth[id] = from.length ? Math.max(...from.map(p => d(p, n + 1))) + 1 : 0)
  }
  const rows = []
  for (const id of works) (rows[d(id)] ||= []).push(id)
  const inRows = rows.map((row, k) => listWords(row.map(name), k && rows[k - 1].length === 1 && shares(rows[k - 1][0]) ? 'or' : 'and')).join(', then ')
  // Row after row says it all when each row takes from the whole row before it, and from nowhere else.
  const plain = rows.every((row, k) => row.every(id => same(before(id), k ? rows[k - 1] : [START])) && !(k && row.length > 1 && rows[k - 1].length > 1 && rows[k - 1].some(shares)))

  const byPaths = () => {
    const paths = []
    const walk = (id, way) => {
      if (paths.length > MAX_PATHS) return
      const next = works.filter(x => before(x).includes(id))
      if (next.length) next.forEach(x => walk(x, [...way, id])); else paths.push([...way, id])
    }
    works.filter(id => before(id).includes(START)).forEach(id => walk(id, []))
    if (paths.length > MAX_PATHS) return inRows + ', by more than one way'
    // Paths that differ only in where they start are one: "Grill and Fryer, then Pass".
    const out = []
    for (const p of paths) {
      const had = p.length > 1 && out.find(x => x.rest.length && same(x.rest, p.slice(1)) && !shares(p[0]) && !x.first.some(shares))
      if (had) had.first.push(p[0]); else out.push({ first: [p[0]], rest: p.slice(1) })
    }
    return out.map((x, k) => {
      const all = [...x.first, ...x.rest], prev = k ? [...out[k - 1].first, ...out[k - 1].rest] : []
      const split = all.findIndex((id, n) => id !== prev[n]) - 1
      const elsewhere = all.length === 1 && out.some(y => y !== x && y.rest.includes(all[0]))
      return (k ? (split >= 0 && shares(all[split]) ? '; or ' : '; also ') : '') + (elsewhere ? 'straight to ' : '') + [listWords(x.first.map(name)), ...x.rest.map(name)].join(', then ')
    }).join('')
  }
  return [works.length ? (plain ? inRows : byPaths()) : '', prints.length ? 'prints at ' + listWords(prints) : ''].filter(Boolean).join('; ')
}

// ── Where dishes go, and what a change does ───────────────────

/** Does someone see it: is there a station on the way whose tickets a kitchen screen shows? */
const seen = (route, stations, shown) => Object.keys(route).some(id => isBumpKind(stations[id]?.kind) && (!shown || shown.has(id)))
const routeKey = route => Object.keys(route).sort().map(id => id + '<' + [...route[id]].sort().join()).join(';')

/** Where one dish goes in a flow: [{ when, way, seen }], one line for the orders that go the same way. */
export function waysOf(item, flow, setup) {
  const at = flowHere(flow, setup), shown = shownAt(setup), out = []
  const whens = ordersToldApart(at.flow, setup)
  for (const w of whens) {
    const route = dishRoute({ item_id: item.id, section_id: item.section_id }, w.target, at, item.picks), way = wayWords(route, at.stations)
    const had = out.find(x => x.way === way)
    if (had) had.when.push(w.words)
    else out.push({ when: [w.words], way, seen: seen(route, at.stations, shown) })
  }
  return out.map(x => ({ ...x, when: x.when.length === whens.length ? '' : listWords(x.when) }))
}

/** Does any dish of any order reach a station where someone works, or a printer, at this venue? */
export function flowReaches(flow, setup) {
  const at = flowHere(flow, setup), whens = ordersToldApart(at.flow, setup), key = wayKey(at.flow), done = new Set()
  return entriesOf(setup).some(e => {
    if (done.has(key(e))) return false
    done.add(key(e))
    return whens.some(w => Object.keys(dishRoute(e.dish, w.target, at, e.picks)).some(id => isBumpKind(at.stations[id].kind) || at.stations[id].kind === 'printer'))
  })
}

/**
 * The dishes that go another way in `after` than in `before`:
 *   [{ dishes, when, was, now, lost, dark }]
 * dishes with the same change together, the biggest group first. Compared by
 * the way itself, not its words: what a station waits for and when a printer
 * prints count too. when: which orders it is for ('' all of them). lost: it
 * was on a kitchen screen and is on none now. dark: the names of stations
 * new on its way that no kitchen screen shows. Both flows at the same venue.
 * then: that venue as it would be, when the change is to it (a station switched
 * off), not to the flow.
 */
export function flowChanges(before, after, setup, then = setup) {
  const a = flowHere(before, setup), b = flowHere(after, then), shown = shownAt(setup)
  const links = [...a.flow, ...b.flow], whens = ordersToldApart(links, setup), key = wayKey(links)
  const look = e => {
    const mine = new Map()
    for (const w of whens) {
      const r1 = dishRoute(e.dish, w.target, a, e.picks), r2 = dishRoute(e.dish, w.target, b, e.picks)
      if (routeKey(r1) === routeKey(r2)) continue
      const was = wayWords(r1, a.stations), now = wayWords(r2, b.stations), k = was + '\n' + now
      if (!mine.has(k)) mine.set(k, { was, now, when: [], lost: false, dark: [] })
      const c = mine.get(k)
      c.when.push(w.words)
      c.lost ||= seen(r1, a.stations, shown) && !seen(r2, b.stations, shown)
      for (const id of Object.keys(r2)) if (shown && !r1[id] && isBumpKind(b.stations[id].kind) && !shown.has(id) && !c.dark.includes(b.stations[id].name)) c.dark.push(b.stations[id].name)
    }
    return [...mine.values()].map(c => ({ ...c, when: c.when.length === whens.length ? '' : listWords(c.when) }))
  }
  const looked = new Map(), groups = new Map()
  for (const e of entriesOf(setup)) {
    const at = key(e)
    if (!looked.has(at)) looked.set(at, look(e))
    for (const c of looked.get(at)) {
      const k = [c.was, c.now, c.when].join('\n')
      if (!groups.has(k)) groups.set(k, { ...c, dishes: [] })
      groups.get(k).dishes.push(e)
    }
  }
  return [...groups.values()].sort((x, y) => y.dishes.length - x.dishes.length)
}

const FEW = 4
/** Who a group is: "Every dish", "Everything in Desserts (6 dishes)", "Fries, Onion rings and 3 more dishes". */
export function dishWords(dishes, setup) {
  const all = setup.items || [], has = new Set(dishes.map(d => d.id)), typed = dishes.find(d => d.id === TYPED)
  if (all.every(i => has.has(i.id))) return typed ? 'Every dish' : 'Every dish on the menu'
  const said = new Set(), whole = []
  for (const s of setup.sections || []) {
    const inIt = all.filter(i => i.section_id === s.id)
    if (inIt.length < 2 || !inIt.every(i => has.has(i.id))) continue
    whole.push('everything in ' + s.title + ' (' + count(inIt.length, 'dish', 'dishes') + ')')
    inIt.forEach(i => said.add(i.id))
  }
  const rest = [...new Set(dishes.filter(d => !d.deal && d !== typed && !said.has(d.id)).map(d => d.name))]
  const left = rest.length - FEW
  const text = listWords([
    ...whole, ...(left > 1 ? [...rest.slice(0, FEW), left + ' more dishes'] : rest),
    ...dishes.filter(d => d.deal && !has.has(d.deal)).map(d => d.name), typed?.name,
  ])
  return text[0].toUpperCase() + text.slice(1)
}

/** One group of flowChanges() as a line: "Cheesecake (Delivery orders): Cold, then Pass. Was: Grill, then Pass." */
export function changeLine(c, setup) {
  const who = dishWords(c.dishes, setup) + (c.when ? ' (' + c.when + ')' : '') + ': '
  return who + (c.was === c.now ? 'still ' + c.now + ', but joined up another way.' : (c.now || 'no station') + '. Was: ' + (c.was || 'no station') + '.')
}
