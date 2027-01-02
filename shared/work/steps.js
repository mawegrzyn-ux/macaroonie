// shared/work/steps.js
//
// How we work: the steps of a process (docs/PROCESS_FLOWS.md 4.2 and 12.1).
// The one place that says what a process holds, how long it takes and what is
// missing in it. The API checks and saves with it, the How we work page draws
// with it and Pepper's tools read and change with it.
//
//   STATION_TYPES, STATION_COLOURS, STEP_KINDS   what may be picked
//   LIMITS                    the most a process may hold
//   newId(taken)              an id for a new part or step
//   emptyDoc()                a process with one part and nothing in it
//   docShape(doc)             what makes it no process at all (ids twice, too much), or null
//   docProblems(doc, known)   what is still missing: [{ text, part_id, step_id, stops }].
//                             One that `stops` keeps it a draft
//   timesOf(doc)              hands, clock, whether every time is known, by part and by station
//   clockOf(doc)              each step on the clock, the short parts of a run starting late
//   linesLeftOut(doc, lines)  the recipe's ingredients no step takes yet
//   takesGone(doc, lines)     what a step takes that the recipe no longer has
//   moveStep(), movePart()    the doc with a step or a part somewhere else
//   stepTimeText(), parseStepTime()   a time as people read and type it
//   timeWords(secs)           the same in words: "6 min 15 sec", for a total or a sentence
//   timeSays(t)               "6 min 15 sec", "at least" before it while a time is missing, "not known" with none
//   untimedSteps(doc)         the steps a time is still missing from
//   statusNow(status, problems)   a draft again while something that stops it is missing
//   workMatches(row, asked)   whether a row of the list is what was searched or filtered for
//   startingWait(kind)        a new step's waiting time: nothing, or not known where there always is some
//
// A process (never a variable called `process`: that is Node's own):
//   { parts: [{ id, name, together, steps: [{ id, kind, station_id, words,
//                                             hands_secs, wait_secs, takes,
//                                             picture }] }] }
// Parts follow one another. One marked `together` is made at the same time as
// the part above it, to be ready with it. hands_secs is somebody's hands,
// wait_secs the time it needs nobody: both null while nobody knows, never 0.
// takes names ingredients, 'i:<item id>' or 'r:<prep recipe id>', never an
// amount (the recipe's) and never a recipe line (a save makes those anew).
// picture is the address of one in Media, or null.
//
// What someone reads beside the steps (amounts, a station's own page) is
// shared/work/book.js.

import { parsePrepTime, prepTimeText } from '../pos/kitchen.js'

export const STATION_TYPES = [
  { key: 'door', label: 'Deliveries' },
  { key: 'store', label: 'Storage' },
  { key: 'work', label: 'Kitchen work' },
  { key: 'hold', label: 'Kept hot or cold' },
  { key: 'pass', label: 'Pass' },
  { key: 'service', label: 'With guests' },
]
export const STATION_TYPE_KEYS = STATION_TYPES.map(t => t.key)

// Families that don't mean late, due or done (docs/OFFICE_UI.md 6), dark enough for white words.
export const STATION_COLOURS = [
  { key: 'teal', label: 'Teal', hex: '#12525c' },
  { key: 'blue', label: 'Blue', hex: '#1f4e8c' },
  { key: 'violet', label: 'Violet', hex: '#5b3a91' },
  { key: 'plum', label: 'Plum', hex: '#86305f' },
  { key: 'brown', label: 'Brown', hex: '#6b4a2f' },
  { key: 'slate', label: 'Slate', hex: '#46525e' },
]
export const STATION_COLOUR_KEYS = STATION_COLOURS.map(c => c.key)
export const stationHex = key => (STATION_COLOURS.find(c => c.key === key) || STATION_COLOURS[STATION_COLOURS.length - 1]).hex

/** A set to start from. People rename, add and take away: nothing leans on these names. */
export const STARTER_STATIONS = [
  { name: 'Receiving', type: 'door', colour: 'slate' },
  { name: 'Freezer', type: 'store', colour: 'blue' },
  { name: 'Fridge', type: 'store', colour: 'blue' },
  { name: 'Dry store', type: 'store', colour: 'brown' },
  { name: 'Prep', type: 'work', colour: 'violet' },
  { name: 'Cook', type: 'work', colour: 'teal' },
  { name: 'Build', type: 'work', colour: 'plum' },
  { name: 'Pass', type: 'pass', colour: 'slate' },
]

export const STEP_KINDS = [
  { key: 'take_out', label: 'Take out' },
  { key: 'wash', label: 'Wash' },
  { key: 'cut', label: 'Cut' },
  { key: 'mix', label: 'Mix' },
  { key: 'cook', label: 'Cook' },
  { key: 'rest', label: 'Rest or drain' },
  { key: 'cool', label: 'Cool' },
  { key: 'portion', label: 'Portion' },
  { key: 'assemble', label: 'Put together' },
  { key: 'label', label: 'Label' },
  { key: 'put_away', label: 'Put away' },
  { key: 'pass', label: 'Check and pass on' },
  { key: 'clean', label: 'Clean' },
  { key: 'other', label: 'Something else' },
]
export const STEP_KIND_KEYS = STEP_KINDS.map(k => k.key)
export const kindLabel = key => STEP_KINDS.find(k => k.key === key)?.label ?? 'Something else'

/** Work that always takes some waiting. Until somebody says how long, it isn't known; any other step waits for nothing. */
const WAITS = new Set(['cook', 'rest', 'cool'])
export const startingWait = kind => (WAITS.has(kind) ? null : 0)

export const LIMITS = { parts: 12, steps: 60, stations: 60, takes: 40, words: 300, partName: 60, stationName: 60, processName: 120, secs: 7 * 86400 }

const ID = /^[a-z0-9]{1,24}$/
const TAKES = /^[ir]:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
export const isStepId = v => typeof v === 'string' && ID.test(v)
export const isTakesKey = v => typeof v === 'string' && TAKES.test(v)
export const takesKey = line => (line.item_id ? 'i:' + line.item_id : 'r:' + line.sub_recipe_id)

const partsOf = doc => doc?.parts || []
const stepsOf = part => part?.steps || []
export const allSteps = doc => partsOf(doc).flatMap(stepsOf)
const idsOf = doc => partsOf(doc).flatMap(p => [p.id, ...stepsOf(p).map(s => s.id)])

/** An id no part or step of these has: short, and the same on a phone as on the server. */
export function newId(taken = []) {
  const has = new Set(taken?.parts ? idsOf(taken) : taken)
  for (;;) {
    const id = Math.random().toString(36).slice(2, 10)
    if (isStepId(id) && !has.has(id)) return id
  }
}

export const emptyDoc = () => ({ parts: [{ id: newId(), name: '', together: false, steps: [] }] })

/** Why this can't be kept as a process whatever it says, in words, or null. The fields' own shapes are the API's body. */
export function docShape(doc) {
  const ids = idsOf(doc)
  if (new Set(ids).size !== ids.length) return 'Two steps have the same id'
  if (partsOf(doc).length > LIMITS.parts) return 'A process has at most ' + LIMITS.parts + ' parts'
  if (allSteps(doc).length > LIMITS.steps) return 'A process has at most ' + LIMITS.steps + ' steps'
  return null
}

// ── Time ──────────────────────────────────────────────────

const UNIT_SECS = { s: 1, sec: 1, secs: 1, second: 1, seconds: 1, m: 60, min: 60, mins: 60, minute: 60, minutes: 60, h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600, d: 86400, day: 86400, days: 86400 }

/** A time as people read it: 0:10, 5:00, 1 h 30 min, 24 h, 2 days 4 h. Nothing known: ''. */
export function stepTimeText(secs) {
  if (secs == null || !Number.isFinite(Number(secs))) return ''
  const s = Math.max(0, Math.round(Number(secs)))
  if (s < 3600) return prepTimeText(s)
  const days = s >= 48 * 3600 ? Math.floor(s / 86400) : 0
  const h = Math.floor((s - days * 86400) / 3600), m = Math.floor((s % 3600) / 60), rest = s % 60
  return [days && days + ' days', h && h + ' h', m && m + ' min', rest && rest + ' sec'].filter(Boolean).join(' ')
}

/** The same in words, where "36:10" could be read as hours: 36 min 10 sec. parseStepTime() reads it back. */
export function timeWords(secs) {
  if (secs == null || !Number.isFinite(Number(secs))) return ''
  const s = Math.max(0, Math.round(Number(secs)))
  if (s >= 3600) return stepTimeText(s)
  const m = Math.floor(s / 60), rest = s % 60
  return [(m || !rest) && m + ' min', rest && rest + ' sec'].filter(Boolean).join(' ')
}

/**
 * A time as people type it, in seconds: "4:30", "4.5" or "4" (minutes, as
 * the kitchen's prep times), or with words: "10 sec", "90s", "24 h",
 * "1 h 30 min", "2 days". Empty: null, nobody knows. Anything else, or over
 * seven days: NaN.
 */
export function parseStepTime(text) {
  const t = String(text ?? '').trim().toLowerCase()
  if (!t) return null
  const plain = parsePrepTime(t)
  if (plain != null && !Number.isNaN(plain)) return plain
  let rest = t.replace(/,/g, '.'), secs = 0
  while (rest) {
    const m = /^(\d{1,7}(?:\.\d{1,2})?) ?([a-z]{1,7})(?: |$)/.exec(rest)
    if (!m || !UNIT_SECS[m[2]]) return NaN
    secs += Number(m[1]) * UNIT_SECS[m[2]]
    rest = rest.slice(m[0].length).trim()
  }
  secs = Math.round(secs)
  return secs <= LIMITS.secs ? secs : NaN
}

/** "6 min 15 sec", "at least 6 min 15 sec" while a time in it is missing, "not known" with none at all. t: { secs, known }. */
export const timeSays = t => (t.known ? timeWords(t.secs) : t.secs ? 'at least ' + timeWords(t.secs) : 'not known')

const sum = (list, f) => list.reduce((t, x) => t + (Number(f(x)) || 0), 0)
const stepSecs = s => (s.hands_secs || 0) + (s.wait_secs || 0)
const stepKnown = s => s.hands_secs != null && s.wait_secs != null
/** The steps a time is missing from: nobody can say how long it all takes until they have one. */
export const untimedSteps = doc => allSteps(doc).filter(s => !stepKnown(s))

/** The parts as runs: each run's parts are made side by side. The first part has nothing above it, whatever it says. */
export function runsOf(doc) {
  const runs = []
  for (const p of partsOf(doc)) {
    if (p.together && runs.length) runs[runs.length - 1].push(p)
    else runs.push([p])
  }
  return runs
}

/**
 * How long it takes. Steps of a part add up; of parts side by side the
 * longest counts. A missing time counts as 0 and makes `known` false; so does
 * having no steps at all.
 *   { hands: { secs, known }, clock: { secs, known },
 *     parts: [{ id, secs, hands, known }],
 *     stations: [{ station_id, hands, hands_known, secs, steps, known }] }
 */
export function timesOf(doc) {
  const steps = allSteps(doc)
  const parts = partsOf(doc).map(p => ({ id: p.id, secs: sum(stepsOf(p), stepSecs), hands: sum(stepsOf(p), s => s.hands_secs), known: stepsOf(p).length > 0 && stepsOf(p).every(stepKnown) }))
  const by = new Map(parts.map(p => [p.id, p]))
  const stations = new Map()
  for (const s of steps) {
    const at = stations.get(s.station_id ?? null) || { station_id: s.station_id ?? null, hands: 0, hands_known: true, secs: 0, steps: 0, known: true }
    at.hands += s.hands_secs || 0
    at.hands_known = at.hands_known && s.hands_secs != null
    at.secs += stepSecs(s)
    at.steps += 1
    at.known = at.known && stepKnown(s)
    stations.set(at.station_id, at)
  }
  return {
    hands: { secs: sum(steps, s => s.hands_secs), known: steps.length > 0 && steps.every(s => s.hands_secs != null) },
    clock: { secs: sum(runsOf(doc), run => Math.max(...run.map(p => by.get(p.id).secs))), known: steps.length > 0 && steps.every(stepKnown) },
    parts, stations: [...stations.values()],
  }
}

/**
 * Each step on the clock: { bars: [{ part_id, step_id, station_id, start,
 * sure, hands, wait, end, known }], secs }. Parts side by side end together, so
 * the short ones start late. Where a time in a run is missing nobody can say
 * when they end, so all of its parts are drawn starting at once. sure: every
 * time its start leans on is known; else it starts no earlier than `start`.
 */
export function clockOf(doc) {
  const bars = []
  let at = 0, before = true   // before: every time in the runs so far is known
  for (const run of runsOf(doc)) {
    const secs = run.map(p => sum(stepsOf(p), stepSecs))
    const long = Math.max(...secs)
    const sure = run.every(p => stepsOf(p).every(stepKnown))
    run.forEach((p, i) => {
      let t = sure ? at + long - secs[i] : at, known = before && (sure || run.length === 1)
      for (const s of stepsOf(p)) {
        const end = t + stepSecs(s)
        bars.push({ part_id: p.id, step_id: s.id, station_id: s.station_id ?? null, start: t, sure: known, hands: s.hands_secs || 0, wait: s.wait_secs || 0, end, known: stepKnown(s) })
        t = end
        known = known && stepKnown(s)
      }
    })
    at += long
    before = before && sure
  }
  return { bars, secs: at }
}

// ── What is missing ───────────────────────────────────────

const taken = doc => new Set(allSteps(doc).flatMap(s => s.takes || []))

/** The recipe's ingredients no step takes yet. lines: [{ key, name }]; one in two lines is said once. */
export function linesLeftOut(doc, lines = []) {
  const has = taken(doc), seen = new Set()
  return lines.filter(l => !has.has(l.key) && !seen.has(l.key) && seen.add(l.key))
}

/** What steps take that the recipe no longer has: [{ step_id, key }]. */
export function takesGone(doc, lines = []) {
  const keys = new Set(lines.map(l => l.key))
  return allSteps(doc).flatMap(s => (s.takes || []).filter(k => !keys.has(k)).map(key => ({ step_id: s.id, key })))
}

const quote = (s, max = 40) => '"' + (s.length > max ? s.slice(0, max - 1).trimEnd() + '...' : s) + '"'
/** A step's number: counted through every part, as the page, the clock and Pepper show it. */
export const stepNo = (doc, stepId) => allSteps(doc).findIndex(s => s.id === stepId) + 1
/** A step by its words, or by its number while it has none. */
export function stepName(doc, stepId) {
  const words = allSteps(doc).find(s => s.id === stepId)?.words?.trim()
  return words ? quote(words) : 'Step ' + stepNo(doc, stepId)
}
export const partName = (doc, partId) => {
  const i = partsOf(doc).findIndex(p => p.id === partId)
  return partsOf(doc)[i]?.name?.trim() || 'Part ' + (i + 1)
}

/**
 * What is still missing, in words. `stops`: it can't be marked as checked yet.
 *   stations   ids of the group's stations (a Set)
 *   lines      the recipe's ingredients ([{ key, name }]), null for a process of its own
 *   names      { key: name } of everything a step takes
 */
export function docProblems(doc, { stations = new Set(), lines = null, names = {} } = {}) {
  const out = []
  const add = (text, stops, part_id = null, step_id = null) => out.push({ text, stops, part_id, step_id })
  if (!allSteps(doc).length) add('There are no steps yet.', true)
  else for (const p of partsOf(doc)) if (!stepsOf(p).length) add(partName(doc, p.id) + ' has no steps.', true, p.id)
  for (const p of partsOf(doc)) {
    for (const s of stepsOf(p)) {
      if (!s.words?.trim()) add(stepName(doc, s.id) + ' has no words.', true, p.id, s.id)
      if (!s.station_id || !stations.has(s.station_id)) add(stepName(doc, s.id) + ' has no station.', true, p.id, s.id)
    }
  }
  if (lines) {
    for (const g of takesGone(doc, lines)) add(stepName(doc, g.step_id) + ' takes ' + (names[g.key] || 'something') + ', which isn\'t in the recipe any more.', false, null, g.step_id)
    const left = linesLeftOut(doc, lines)
    if (left.length && allSteps(doc).length) add('In no step yet: ' + left.map(l => l.name).join(', ') + '.', false)
  }
  return out
}

/** Where it stands now: checked says that all of it is there, so with something missing that stops it, it is a draft. */
export const statusNow = (status, problems) => (problems.some(p => p.stops) ? 'draft' : status)

/** A row of GET /api/work: words in its name or category, a kind, a state, a station. The page's list and Pepper's find_processes. */
export function workMatches(w, { q = '', kind = '', state = '', station = '' }) {
  const words = q.toLowerCase().split(/\s+/).filter(Boolean)
  return words.every(x => (w.name + ' ' + (w.category || '')).toLowerCase().includes(x))
    && (!kind || w.kind === kind)
    && (!state || (state === 'with' ? w.status !== 'none' : state === 'without' ? w.status === 'none' : state === 'missing' ? w.problems > 0 : w.status === state))
    && (!station || w.stations.includes(station))
}

// ── Moving ────────────────────────────────────────────────

const put = (list, item, index) => { const next = [...list]; next.splice(Math.max(0, Math.min(index, next.length)), 0, item); return next }

/** The doc with a step at `index` of a part (its own or another), counted with the step taken out first. */
export function moveStep(doc, stepId, toPartId, index) {
  const step = allSteps(doc).find(s => s.id === stepId)
  if (!step || !partsOf(doc).some(p => p.id === toPartId)) return doc
  return {
    ...doc,
    parts: doc.parts.map(p => {
      const rest = p.steps.some(s => s.id === stepId) ? p.steps.filter(s => s.id !== stepId) : p.steps
      return p.id === toPartId ? { ...p, steps: put(rest, step, index) } : rest === p.steps ? p : { ...p, steps: rest }
    }),
  }
}

/** The doc with a part at `index`, counted with the part taken out first. */
export function movePart(doc, partId, index) {
  const part = partsOf(doc).find(p => p.id === partId)
  return part ? { ...doc, parts: put(doc.parts.filter(p => p.id !== partId), part, index) } : doc
}

/** The step one place up or down, into the part above or below at a part's edge. */
export function nudgeStep(doc, stepId, by) {
  const at = partsOf(doc).findIndex(p => p.steps.some(s => s.id === stepId))
  if (at < 0) return doc
  const i = doc.parts[at].steps.findIndex(s => s.id === stepId), to = i + by
  if (to >= 0 && to < doc.parts[at].steps.length) return moveStep(doc, stepId, doc.parts[at].id, to)
  const next = doc.parts[at + by]
  return next ? moveStep(doc, stepId, next.id, by < 0 ? next.steps.length : 0) : doc
}

/** Another copy of a process with ids of its own (a variation that starts from its head recipe's steps). */
export const copyDoc = doc => {
  const ids = []
  const id = () => { const n = newId(ids); ids.push(n); return n }
  return { parts: partsOf(doc).map(p => ({ ...p, id: id(), steps: stepsOf(p).map(s => ({ ...s, id: id(), takes: [...(s.takes || [])] })) })) }
}
