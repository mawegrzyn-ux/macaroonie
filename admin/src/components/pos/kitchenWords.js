// The words of Kitchen screens (/pos/kitchen) and the Kitchen flow designer
// (/pos/kitchen-flow): the sentence each page opens with, a screen and a
// station in a line, what each box of a flow does, and a whole flow in words.
// No React and relative imports only: api/test/kitchen-office-pages.test.mjs
// reads this file. The rules are shared/pos/kitchen.js; which dishes take
// which link is said in the order linkRank() has there.

import { STATUS_LOOKS, START, flowName, isBumpKind } from '../../../../shared/pos/kitchen.js'
import { devicesSentence } from './deviceWords.js'

export const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)
const minutes = n => count(Number(n) || 0, 'minute')

/** "Grill", "Grill and Fryer", "Grill, Fryer and Bar". */
export function listWords(names, joiner = 'and') {
  const w = (names || []).filter(Boolean)
  return w.length < 2 ? w[0] || '' : w.slice(0, -1).join(', ') + ' ' + joiner + ' ' + w[w.length - 1]
}

/**
 * Which dishes a link's panel says it takes: 'every', 'only' some or all
 * 'except' some. The link says it. While nothing is picked it takes every dish
 * whichever was tapped, so then it is the one `tapped`, for as long as the link
 * is still as that tap left it: Undo and Redo change a link under its panel.
 */
export function linkMode(link, tapped = null) {
  const said = link.exclude ? 'except' : 'only'
  return link.targets.length || tapped === said ? said : 'every'
}

/** The kinds of box, as they are picked: what each is for in a line. The names are KIND_LABELS. */
export const KIND_DOES = {
  prep: 'Cooks make dishes here: Grill, Fryer, Bar.',
  expo: 'Someone checks the whole order here before it goes out.',
  runner: 'Someone takes the order out to the table or the counter.',
  board: 'Shows guests their order numbers, on a signage screen.',
  balance: 'Shares tickets between stations that make the same dishes.',
  printer: 'Prints a paper ticket for the dishes that reach it.',
  sleeper: 'Holds dishes, then sends them on by itself.',
  setter: 'Changes the status guests see on the order ready board.',
}

/** What each kind does in full, for the station's window. */
export const KIND_MORE = {
  prep: 'Tapping a dish done sends it on to the next station in the kitchen flow.',
  expo: 'READY marks the order ready, and finishes any of its dishes still at an earlier station.',
  runner: 'When the runner is last on a dish\'s way, DONE hands the order over.',
  board: 'It has no kitchen screen of its own. An order is ready on it once every dish on its way there has arrived.',
  balance: 'It has no screen and nothing to tap. Link it to two or more stations in the kitchen flow.',
  printer: 'Nothing to tap. It prints a dish each time a link in the kitchen flow brings it here: when it is sent, when a screen taps it done, or when a Sleeper sends it on.',
  sleeper: 'It has no screen and nothing to tap. The links into it in the kitchen flow say which dishes it holds. READY at the pass sends them on at once.',
  setter: 'Its name is the status, like Cooking or Bagging. Dishes go straight on. An order\'s status is the last Setter its dishes reached.',
}

// ── Kitchen screens ─────────────────────────────────────────────

/** The page's sentence: are the screens working (as every device page says it), and which flow the dishes follow. */
export function kitchenSentence({ screens = [], stations = [], flow = '' }, now = Date.now()) {
  const taps = stations.filter(s => isBumpKind(s.kind))
  if (!taps.length) return 'Nothing set up yet. Start with your stations, then add a screen for each.'
  return (screens.length ? devicesSentence(screens, 'kds', now) : count(taps.length, 'station') + ' and no kitchen screen yet.')
    + (flow ? ' Dishes follow ' + flow + '.' : '')
}

/** What a screen shows, in a line. designs: the group's (useScreenDesigns). */
export function screenLine(d, stations = [], designs = []) {
  const s = d.settings || {}
  const names = (s.station_ids || []).map(id => stations.find(x => x.id === id)?.name).filter(Boolean)
  const design = designs.find(x => x.id === s.kds_design_id)
  return 'Shows ' + (names.length ? listWords(names) : 'every station') + ' and opens on '
    + (s.view === 'on_order' ? 'the On order counts' : 'the tickets') + '.'
    + (design ? ' Its design is ' + design.name + '.' : '')
}

// ── Stations ────────────────────────────────────────────────────

/** A Splitter's busy order type rule, or ''. setup: { order_types, kds_stations }. */
export function busyRule(s = {}, setup = {}) {
  if (!s.rush_type_id) return ''
  const type = (setup.order_types || []).find(t => t.id === s.rush_type_id)?.name || 'one order type\'s'
  const to = (setup.kds_stations || []).find(x => x.id === s.rush_station_id)?.name || 'its station'
  return 'From ' + (s.rush_count || 5) + ' waiting ' + type + ' orders, those go to ' + to + ' and every other order to the other stations.'
}

/** How a Splitter picks, said the same everywhere. */
export function balanceRule(s = {}) {
  return s.share_mode === 'speed'
    ? 'the station that should be done soonest, by how fast each has been lately'
    : 'the station with the fewest pieces still to cook'
}

/**
 * What a station does with its settings, in sentences, for the list and for
 * its panel. printer: the name of the printer it prints on; design: { name,
 * prints } its own ticket design.
 */
export function stationLine(st, setup = {}, { printer, design } = {}) {
  const s = st.settings || {}
  const out = []
  if (isBumpKind(st.kind)) {
    out.push('Tickets turn amber after ' + minutes(s.target_mins) + ' and red after ' + (s.late_mins ?? '') + '.')
    if (st.kind === 'prep' && s.extra_mins) out.push(minutes(s.extra_mins) + ' extra for every dish.')
    if (st.kind !== 'prep') out.push(s.bump_when_checked ? 'Ticking off the last dish finishes the ticket.' : 'Ticked dishes wait for ' + (st.kind === 'runner' ? 'DONE' : 'READY') + '.')
    if (s.summary_groups?.length) out.push('Counts ' + listWords(s.summary_groups.map(g => g.name)) + '.')
  } else if (st.kind === 'balance') {
    out.push('Each ticket goes to ' + balanceRule(s) + '.')
    if (s.pieces?.length) out.push('Counts ' + listWords(s.pieces.map(m => m.label + ' as ' + m.qty)) + '.')
    out.push(s.split_above != null ? 'Tickets over ' + count(s.split_above, 'piece') + ' are shared out.' : 'A ticket stays on one station.')
    const busy = busyRule(s, setup)
    if (busy) out.push(busy)
  } else if (st.kind === 'sleeper') {
    out.push(s.hold_mode === 'together'
      ? 'Holds the quicker dishes back so an order finishes together, ' + minutes(s.delay_mins) + ' at most.'
      : 'Holds every dish that reaches it for ' + minutes(s.delay_mins) + '.')
  } else if (st.kind === 'setter') {
    out.push('Guests see "' + (s.status_text || st.name) + '" once a dish passes it, shown as ' + lookWord(s.status_look) + '.')
  } else if (st.kind === 'printer') {
    out.push(printer ? 'Prints on ' + printer + '.' : 'No printer picked, so nothing prints yet.')
    if (design) out.push('Its own ticket design, ' + design.name + ': ' + design.prints + '.')
  } else if (st.kind === 'board') out.push('Shows the order numbers wherever a signage screen has an Order status part for ' + st.name + '.')
  return out.join(' ')
}
const LOOK_WORDS = { text: 'words', flag: 'a flag', border: 'a coloured border', light: 'a traffic light', square: 'a square', circle: 'a dot' }
const lookWord = k => LOOK_WORDS[STATUS_LOOKS.some(x => x.key === k) ? k : 'text']

// ── The flow designer: boxes ────────────────────────────────────

/**
 * What a box does, in the few words that fit on it. printer: as in
 * stationLine(); here: false for a shared flow's box this venue has no
 * station for.
 */
export function boxWords(box, { printer, here = true } = {}) {
  const s = box.settings || {}
  if (box.kind === 'start') return 'From the till, kiosks and online'
  if (!here) return 'This venue has no ' + box.name
  if (box.is_active === false) return 'Not in use: dishes pass straight through'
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

// ── The flow designer: links ────────────────────────────────────

/** Set to all but some, with something listed (with nothing it is every dish). */
export const isExcept = link => !!link.exclude && link.targets.length > 0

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
const everything = link => !link.targets.length || (!link.exclude && link.targets.some(t => t.kind === 'default'))

/** The words on a link in the picture. siblings: the other links out of the same box; shared: out of a Splitter. */
export function linkLabel(link, lk, { siblings = [], shared = false } = {}) {
  if (shared) return 'One of these'
  const names = link.targets.map(t => targetName(t, lk))
  const list = names.length <= 2 ? names.join(', ') : names[0] + ' and ' + (names.length - 1) + ' more'
  const always = link.always ? 'Always ' : ''
  if (everything(link)) return always ? 'Always every dish' : siblings.some(l => !everything(l) && !l.always) ? 'Everything else' : 'Every dish'
  return isExcept(link) ? (always ? 'Always all but ' : 'All but ') + list : always + list
}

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
  if (box?.kind === 'balance') return ['Each ticket goes to ' + listWords(links.map(l => nameOf(l.to)), 'or') + '.']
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

// ── The flow designer: the whole flow ───────────────────────────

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

/** The designer's sentence: which flow the kitchen follows. */
export function flowPageSentence({ flows = [], activeId }) {
  const active = flows.find(f => f.id === activeId)
  if (active) return 'The kitchen follows ' + active.name + '.'
  return flows.length ? 'The kitchen follows none of these flows yet.' : 'How dishes travel from the order to the pass.'
}

/** The first name of the kind nobody has: "Grill", "Grill 2". */
export function freeName(base, boxes) {
  const taken = new Set((boxes || []).map(b => flowName(b.name)))
  for (let n = 1; n < 100; n++) {
    const name = n === 1 ? base : base + ' ' + n
    if (!taken.has(flowName(name))) return name
  }
  return base
}

/** "2 screens at 1 venue" (used_on of a kitchen screen design), or that none uses it. */
export function usedOnWords(used) {
  const n = used?.screens?.length || 0
  return n ? 'Used on ' + count(n, 'kitchen screen') + ' at ' + count(used.venues || 1, 'venue') + '.' : 'Not on any kitchen screen yet.'
}
