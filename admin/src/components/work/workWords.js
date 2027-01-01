// What the How we work page says, with no React in it, so that it can be
// tested (api/test/work-page-words.test.mjs). The times themselves are
// shared/work/steps.js.

import { kindLabel, stepTimeText, timeSays, timeWords } from '../../../../shared/work/steps.js'

const count = (n, one, many = one + 's') => n + ' ' + (n === 1 ? one : many)

/** What the page says under its name. */
export function listSentence({ works, stations }) {
  const recipes = works.filter(w => w.kind !== 'own'), own = works.length - recipes.length
  const withSteps = recipes.filter(w => w.status !== 'none').length
  const drafts = works.filter(w => w.status === 'draft').length
  if (!stations.length) return 'Name your stations first. Then write how each dish is made, step by step.'
  if (!withSteps && !own) return recipes.length ? (recipes.length === 1 ? 'Your recipe has no steps yet. Open it to write them.' : 'None of your ' + recipes.length + ' recipes has its steps yet. Open one to write them.') : 'Write how each dish is made, step by step.'
  return [
    recipes.length ? withSteps + ' of ' + count(recipes.length, 'recipe') + (withSteps === 1 ? ' has its steps.' : ' have their steps.') : '',
    own ? count(own, 'process', 'processes') + ' of your own.' : '',
    drafts ? count(drafts, 'draft') + ' to check.' : '',
  ].filter(Boolean).join(' ')
}

/** "6 min 15 sec, with 1 min 15 sec of hands"; '' with no steps. Parts made side by side can take
 *  more hands than the clock says, so it is never "of which". */
export function timeLine(w) {
  if (!w.clock || !w.steps) return ''
  const clock = timeSays(w.clock), hands = timeSays(w.hands)
  if (clock === 'not known' && hands === 'not known') return 'No times yet'
  return clock + (hands === 'not known' ? ', hands not known' : ', with ' + hands + ' of hands')
}
/** The same on the process's own page: { clock, rest }, clock '' while nobody has given a time. */
export function totalSays(times) {
  const clock = timeSays(times.clock), hands = timeSays(times.hands)
  if (clock === 'not known' && hands === 'not known') return { clock: '', rest: '' }
  return { clock, rest: hands === 'not known' ? ". Nobody has said how much of it is somebody's hands." : ', with ' + hands + " of somebody's hands." }
}

export const STATUS = {
  none: { tone: 'plain', text: () => 'No steps yet' },
  draft: { tone: 'due', text: () => 'Draft' },
  live: { tone: 'done', text: () => 'Checked' },
  head: { tone: 'plain', text: w => 'As ' + w.head },
}
export const KIND_WORDS = { dish: 'Dish', prep: 'Prep', own: 'Process' }

/** A step's time in its row: "5:00", "0:30 + 4:00 wait", and which of the two nobody knows. */
export function stepTime(s) {
  const hands = stepTimeText(s.hands_secs), wait = s.wait_secs ? stepTimeText(s.wait_secs) + ' wait' : ''
  if (s.hands_secs == null) return wait ? wait + ', hands not known' : 'no time yet'
  if (s.wait_secs == null) return s.hands_secs ? hands + ', wait not known' : 'wait not known'
  return s.hands_secs && wait ? hands + ' + ' + wait : wait || hands
}

/** Under a part's name: when it is made, and how long it takes. above: the name of the part above it. */
export function partHint({ together, above, time }) {
  const long = timeSays(time)
  return [together && above ? 'At the same time as ' + above + ', to be ready together' : '', long === 'not known' ? '' : long].filter(Boolean).join(' · ')
}

/** What a station does in it: "5 min 30 sec, 30 sec of it hands". */
export function stationTime(s) {
  const all = timeSays({ secs: s.secs, known: s.known })
  if (!s.hands || (s.hands === s.secs && s.hands_known)) return all
  return all + ', ' + timeSays({ secs: s.hands, known: s.hands_known }) + ' of it hands'
}

/** When a step starts and how long it takes, for the clock's table. */
export const startSays = b => (b.sure ? stepTimeText(b.start) : b.start ? 'not before ' + stepTimeText(b.start) : 'not known')
export const takesSays = b => (b.known ? stepTimeText(b.end - b.start) : b.end > b.start ? 'at least ' + stepTimeText(b.end - b.start) : 'not known')

/** Bars of one station in lanes, so that two at once are never drawn over each other: { bar, lane }[] and how many lanes. */
export function lanesOf(bars, least = 0) {
  const ends = []
  const placed = [...bars].sort((a, b) => a.start - b.start).map(bar => {
    // A bar too short to read is drawn wider than it is: it takes that room.
    const end = Math.max(bar.end, bar.start + least)
    let lane = ends.findIndex(e => e <= bar.start)
    if (lane < 0) lane = ends.length
    ends[lane] = end
    return { bar, lane }
  })
  return { placed, lanes: Math.max(1, ends.length) }
}
/** How many of them go on at the same moment. Those nobody can place on the clock don't count. */
export function atOnce(bars) {
  const sure = bars.filter(b => b.sure)
  return Math.max(0, ...sure.map(b => sure.filter(x => x.start <= b.start && (x.end > b.start || x === b)).length))
}

/** One step as facts to read, for someone who can't change it: [label, words]. */
export function stepFacts(step, { station, names }) {
  return [
    ['What happens', step.words || 'Nobody has written it yet'],
    ['Station', station || 'No station'],
    ['Kind of work', kindLabel(step.kind)],
    ["Somebody's hands", step.hands_secs == null ? 'Not known' : step.hands_secs ? timeWords(step.hands_secs) : 'None'],
    ['Waiting, nobody needed', step.wait_secs == null ? 'Not known' : step.wait_secs ? timeWords(step.wait_secs) : 'None'],
    ...(step.takes.length ? [['What goes in', step.takes.map(k => names[k] || 'Something deleted since').join(', ')]] : []),
  ]
}

/** What to ask Pepper from the page. */
export const askWrite = name => 'Write the steps of ' + name + ', from its ingredients and its method. Leave out any time nobody has told you.'
export const askChange = name => 'I want to change the steps of ' + name + '. Show me the steps first.'
export const askAny = 'Help me write down how we work. Which dishes have no steps yet?'

/** Rows that match what is asked: words in the name or category, a kind, a state. */
export function matches(w, { q = '', kind = '', state = '', station = '' }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return words.every(x => (w.name + ' ' + (w.category || '')).toLowerCase().includes(x))
    && (!kind || w.kind === kind)
    && (!state || (state === 'with' ? w.status !== 'none' : state === 'without' ? w.status === 'none' : state === 'missing' ? w.problems > 0 : w.status === state))
    && (!station || w.stations.includes(station))
}
