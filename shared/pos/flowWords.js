// shared/pos/flowWords.js
//
// A kitchen flow in words: what a box does, which dishes take a link, where a
// box's dishes go on to, the whole flow in a sentence and step by step. The
// Kitchen flow designer draws them and Pepper says them
// (api/src/ai/tools/kitchen.js). The rules are kitchen.js; which dishes take
// which link is said in the order linkRank() has there.

import { START, isExcept } from './kitchen.js'

export { isExcept }
export const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const minutes = n => count(Number(n) || 0, 'minute')

/** "Grill", "Grill and Fryer", "Grill, Fryer and Bar". */
export function listWords(names, joiner = 'and') {
  const w = (names || []).filter(Boolean)
  return w.length < 2 ? w[0] || '' : w.slice(0, -1).join(', ') + ' ' + joiner + ' ' + w[w.length - 1]
}

// ── Boxes ─────────────────────────────────────────────────────

/** What switching a station off (In use off) does, by its kind. */
export function offWords(kind) {
  switch (kind) {
    case 'board': return 'no numbers show on it'
    case 'printer': return 'nothing prints here'
    case 'sleeper': return 'dishes go straight on'
    case 'setter': return 'dishes go on and guests aren\'t told'
    case 'balance': return 'every ticket goes to one station, the first of its own on the Stations list'
    case 'prep': return 'dishes skip it, and nobody is asked to make them'
    default: return 'dishes skip it'
  }
}

/**
 * What a box does, in the few words that fit on it. printer: as in
 * stationLine(); here: false for a shared flow's box this venue has no
 * station for.
 */
export function boxWords(box, { printer, here = true } = {}) {
  const s = box.settings || {}
  if (box.kind === 'start') return 'From the till, kiosks and online'
  if (!here) return 'This venue has no ' + box.name
  if (box.is_active === false) return 'Switched off: ' + offWords(box.kind)
  switch (box.kind) {
    case 'prep': return 'Cooks make dishes here'
    case 'expo': return 'Checks the whole order'
    case 'runner': return 'Takes the order out'
    case 'board': return 'Shows guests their number'
    case 'balance': return 'Shares tickets between stations'
    case 'printer': return printer ? 'Prints on ' + printer : 'No printer picked yet'
    case 'sleeper': return s.hold_mode === 'together' ? 'Holds dishes so they finish together' : 'Holds dishes for ' + minutes(s.delay_mins ?? 5)
    case 'setter': return 'Tells guests: ' + (s.status_text || box.name)
    default: return ''
  }
}

/** The mark on a dish that skipped closed stations (skippedBy()): "Grill is off", "Grill was off" once it is on again. '' for none. */
export function skipWords(skipped) {
  const say = (list, one, many) => (list.length ? [listWords(list.map(s => s.name)) + (list.length > 1 ? many : one) + ' off'] : [])
  const list = skipped || []
  return [...say(list.filter(s => s.off), ' is', ' are'), ...say(list.filter(s => !s.off), ' was', ' were')].join(', ')
}

// ── Links ─────────────────────────────────────────────────────

/** One filter entry's name. lk: { items, sections, streams, types, devices } by id; a shared flow names streams and tills. */
export function targetName(t, lk = {}) {
  if (t.name != null && t.kind !== 'default') return t.name
  switch (t.kind) {
    case 'item': return lk.items?.[t.id]?.name || 'A removed dish'
    case 'section': return lk.sections?.[t.id]?.title || 'A removed section'
    case 'revenue_stream': return lk.streams?.[t.id]?.name || 'A removed revenue stream'
    case 'order_type': return lk.types?.[t.id]?.name || 'A removed order type'
    case 'device': return lk.devices?.[t.id]?.name || 'A removed till or kiosk'
    default: return 'Every dish'
  }
}

/** One filter entry in a sentence: "Pad Thai", "dishes from Noodles", "Delivery orders". */
export function targetWords(t, lk) {
  const name = targetName(t, lk)
  switch (t.kind) {
    case 'item': return name
    case 'section': return 'dishes from ' + name
    case 'device': return 'dishes sent from ' + name
    case 'revenue_stream': return name + ' orders'
    case 'order_type': return name + ' orders'
    default: return 'every dish'
  }
}

const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s)
const RANK = { item: 0, section: 1, device: 2, revenue_stream: 3, order_type: 4 }
const REST = 6
export const everything = link => !link.targets.length || (!link.exclude && link.targets.some(t => t.kind === 'default'))

/**
 * Where a box's dishes go on to, in sentences, the closest filter first (as
 * nextStations() picks: the dish itself, its section, the till it was sent
 * from, its revenue stream, its order type, all but some, everything else;
 * links to printers are judged on their own, and an Always link takes its
 * dishes as well).
 *   links   the links out of the box; box { kind }; nameOf(id); kindOf(id); lk
 */
export function goesWords(links, { box, nameOf, kindOf, lk }) {
  if (!links.length) return []
  if (box?.kind === 'balance') return [(box.is_active === false ? 'Every ticket goes to one of ' : 'Each ticket goes to ') + listWords(links.map(l => nameOf(l.to)), 'or') + '.']
  const out = []
  const said = [] // Always links, after the others
  for (const printing of [false, true]) {
    const mine = links.filter(l => (kindOf(l.to) === 'printer') === printing)
    const on = box && box.kind !== 'start' ? ' on to' : ' to'
    const verb = (one, also) => (also ? 'also ' : '') + (printing ? (one ? 'prints at' : 'print at') : (one ? 'goes' : 'go') + on)
    // { rank, who, one (a single dish: "goes"), to: [names] }, the same dishes to several boxes in one sentence.
    const lines = []
    const add = (list, rank, who, one, l) => {
      const had = list.find(x => x.rank === rank && x.who === who)
      if (had) had.to.push(nameOf(l.to))
      else list.push({ rank, who, one, to: [nameOf(l.to)] })
    }
    const read = (list, l) => {
      if (everything(l)) return add(list, REST, 'every dish', true, l)
      if (isExcept(l)) return add(list, 5, 'everything but ' + listWords(l.targets.map(t => targetWords(t, lk))), true, l)
      for (const rank of [...new Set(l.targets.map(t => RANK[t.kind] ?? 4))].sort()) {
        const at = l.targets.filter(t => (RANK[t.kind] ?? 4) === rank)
        add(list, rank, listWords(at.map(t => targetWords(t, lk))), at.length === 1 && rank === 0, l)
      }
      return null
    }
    mine.filter(l => !l.always).forEach(l => read(lines, l))
    lines.sort((a, b) => a.rank - b.rank)
    // The next closest filter going the same way is one sentence with the one before it.
    const told = []
    for (const x of lines) {
      const last = told[told.length - 1]
      if (last && x.rank < 5 && last.rank < x.rank && String(last.to) === String(x.to)) Object.assign(last, { names: [...last.names, x.who], rank: x.rank, one: false })
      else told.push({ ...x, names: [x.who], first: !told.some(y => y.rank < x.rank) })
    }
    for (const x of told) {
      const who = listWords(x.names)
      out.push((x.first ? cap(who) : x.rank === REST ? 'Everything else' : 'Of the rest, ' + who) + ' ' + verb(x.one) + ' ' + listWords(x.to) + '.')
    }
    const always = []
    mine.filter(l => l.always).forEach(l => read(always, l))
    for (const x of always) said.push(cap(x.who) + ' ' + verb(x.one, lines.length > 0) + ' ' + listWords(x.to) + '.')
  }
  return [...out, ...said]
}

// ── The whole flow ────────────────────────────────────────────

/** Each box's distance from Orders in, the longest way: { [id]: n }; a box on no way has none. */
export function flowDepths(boxes, links) {
  const depth = { [START]: 0 }
  for (let k = 0; k <= boxes.length; k++) {
    let changed = false
    for (const l of links) {
      const from = depth[l.from || START]
      if (from == null) continue
      const d = from + 1
      if ((depth[l.to] ?? -1) < d && d <= boxes.length) { depth[l.to] = d; changed = true }
    }
    if (!changed) break
  }
  return depth
}

/** The whole flow in a sentence or two: where dishes are made, checked and taken out. */
export function flowSentence(boxes, links) {
  const depth = flowDepths(boxes, links)
  const on = boxes.filter(b => depth[b.id] != null && b.is_active !== false)
    .sort((a, b) => depth[a.id] - depth[b.id])
  const at = kind => listWords(on.filter(b => b.kind === kind).map(b => b.name || 'a box with no name'))
  const ways = [['prep', 'made at '], ['expo', 'checked at '], ['runner', 'taken out by ']]
    .filter(([kind]) => at(kind)).map(([kind, words]) => words + at(kind))
  const more = []
  if (ways.length) more.push('Dishes are ' + listWords(ways) + '.')
  if (at('printer')) more.push('Tickets print at ' + at('printer') + '.')
  if (at('board')) more.push('Guests see their number on ' + at('board') + '.')
  return more.join(' ') || 'Nothing comes in yet: link Orders in to the stations that make the dishes.'
}

/**
 * The flow step by step, from Orders in: [{ id, name, kind, does, goes }]
 * for each box on some dish's way. words(box): what the box does.
 */
export function flowSteps(boxes, links, { lk, words = b => boxWords(b) } = {}) {
  const depth = flowDepths(boxes, links)
  const byId = Object.fromEntries(boxes.map(b => [b.id, b]))
  const nameOf = id => byId[id]?.name || 'a box with no name'
  const steps = [{ id: START, name: 'Orders in', kind: 'start' }, ...boxes.filter(b => depth[b.id] != null)
    .sort((a, b) => depth[a.id] - depth[b.id])]
  return steps.map(b => ({
    id: b.id, name: b.name || 'A box with no name', kind: b.kind, does: words(b),
    goes: goesWords(links.filter(l => (l.from || START) === b.id && byId[l.to]), { box: b, nameOf, kindOf: id => byId[id]?.kind, lk }),
  }))
}
