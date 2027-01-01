// The words of Kitchen screens (/pos/kitchen) and the Kitchen flow designer
// (/pos/kitchen-flow): the sentence each page opens with, a screen and a
// station in a line, and a link in the picture. What a box does and a flow in
// words are shared/pos/flowWords.js.
// No React and relative imports only: api/test/kitchen-office-pages.test.mjs
// reads this file. The rules are shared/pos/kitchen.js; which dishes take
// which link is said in the order linkRank() has there.

import { STATUS_LOOKS, flowName, isBumpKind } from '../../../../shared/pos/kitchen.js'
import { count, everything, isExcept, listWords, targetName } from '../../../../shared/pos/flowWords.js'
import { devicesSentence } from '../../../../shared/deviceWords.js'

// A box, a link and a whole flow in words: Pepper says them the same way.
export { boxWords, count, flowDepths, flowSentence, flowSteps, goesWords, isExcept, listWords, offWords, targetName, targetWords } from '../../../../shared/pos/flowWords.js'

const minutes = n => count(Number(n) || 0, 'minute')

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

// ── The flow designer ───────────────────────────────────────────

/** The words on a link in the picture. siblings: the other links out of the same box; shared: out of a Splitter. */
export function linkLabel(link, lk, { siblings = [], shared = false } = {}) {
  if (shared) return 'One of these'
  const names = link.targets.map(t => targetName(t, lk))
  const list = names.length <= 2 ? names.join(', ') : names[0] + ' and ' + (names.length - 1) + ' more'
  const always = link.always ? 'Always ' : ''
  if (everything(link)) return always ? 'Always every dish' : siblings.some(l => !everything(l) && !l.always) ? 'Everything else' : 'Every dish'
  return isExcept(link) ? (always ? 'Always all but ' : 'All but ') + list : always + list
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
