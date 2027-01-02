// What the How we work page says, with no React in it, so that it can be
// tested (api/test/work-page-words.test.mjs). The times themselves are
// shared/work/steps.js.

import { LIMITS, allSteps, kindLabel, stepTimeText, timeSays, timeWords } from '../../../../shared/work/steps.js'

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
  head: { tone: 'plain', text: w => 'As ' + w.head + (w.draft ? ', a draft' : '') },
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

// ── First drafts by Pepper ─────────────────────────────────

/** The most recipes drafted in one go: about two minutes, and as many as a person can look through. */
export const MOST_DRAFTS = 40
/** The recipes with no steps: what a first draft can be made from (`ready`, those with a typed method first), and those with nothing to go on. */
export function draftable(works) {
  const none = works.filter(w => w.recipe_id && w.status === 'none')
  const ready = none.filter(w => w.has_method || w.ingredients > 0)
  return { ready: [...ready.filter(w => w.has_method), ...ready.filter(w => !w.has_method)], nothing: none.filter(w => !w.has_method && !w.ingredients) }
}
/** What there is to draft one from. */
export const pickSays = w => (w.has_method ? 'A typed method' + (w.ingredients ? ' and ' + count(w.ingredients, 'ingredient') : ', no ingredients') : count(w.ingredients, 'ingredient') + ' and no typed method, so it would be a guess')
/** Where one stands, under its name. */
export function draftSays(at, draft) {
  if (at !== 'here') return { asked: 'Waiting for its turn', left: 'Not written yet', writing: 'Being written', saving: 'Being saved', saved: 'Saved as a draft' }[at] || ''
  const times = Object.values(draft.said).reduce((n, s) => n + (s.hands ? 1 : 0) + (s.wait ? 1 : 0), 0)
  return count(allSteps(draft.doc).length, 'step') + (times ? ', ' + count(times, 'time') + ' from the method' : ', no times read from a method')
}

// ── On the phone ──────────────────────────────────────────

/** A step's two times in words: "30 sec of hands, then 4 min to wait"; what nobody knows is left out, '' with nothing to say. */
export function stepTimeWords(s) {
  const hands = s.hands_secs ? timeWords(s.hands_secs) + ' of hands' : '', wait = s.wait_secs ? timeWords(s.wait_secs) + ' to wait' : ''
  return [hands, wait].filter(Boolean).join(', then ')
}
/** Which of a step's times nobody has given yet, as the stopwatch asks for it; '' when both are there. */
export const timeMissing = s => (s.hands_secs == null ? (s.wait_secs == null ? 'Nobody knows yet how long this takes.' : "Nobody knows yet how long somebody's hands are busy.") : s.wait_secs == null ? 'Nobody knows yet how long this waits.' : '')
/** What a stopwatch says, in whole seconds: never 0, never over what a step may take. */
export const timed = (from, to) => Math.min(LIMITS.secs, Math.max(1, Math.round((to - from) / 1000)))

/** The phone's list: what has steps, by the words searched for, and the names of what matches and has none yet. */
export function phoneList(works, q) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  const hits = works.filter(w => words.every(x => (w.name + ' ' + (w.category || '')).toLowerCase().includes(x)))
  return { shown: hits.filter(w => w.status !== 'none'), without: words.length ? hits.filter(w => w.status === 'none').map(w => w.name) : [] }
}

/** The cached pages a save or a delete may have changed: everything of this page but the process itself
 *  (a variation shows its head recipe's steps, the list its times, the stations what uses them). */
export const othersOf = id => q => q.queryKey[0] === 'work' && !(q.queryKey[1] === 'one' && q.queryKey[2] === id)

/** What to ask Pepper from the page. */
export const askWrite = name => 'Write the steps of ' + name + ', from its ingredients and its method. Leave out any time nobody has told you.'
export const askChange = name => 'I want to change the steps of ' + name + '. Show me the steps first.'
export const askAny = 'Help me write down how we work. Which dishes have no steps yet?'
