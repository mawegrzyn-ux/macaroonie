// src/ai/tools/work.js
//
// How we work (migration 444, docs/PROCESS_FLOWS.md) for Pepper: the steps of
// each recipe and of the group's own processes, and the stations they happen
// at. Everything goes through the page's own routes (callApi to /api/work),
// so what can be read and changed, and the checks, are the page's.
//
//   find_processes    which dishes, prep recipes and own processes have steps,
//                     how long each takes, which are drafts         recipes, view
//   process_steps     one: every step with its number, station and times,
//                     what is missing, the typed method, the stations  recipes, view
//   write_process     all the steps of a recipe (or of a process of the group's
//                     own), written or replaced; always a draft       reversible
//   change_process    single changes by step number: words, station, times,
//                     what goes in, add, move, take out, checked      reversible
//   change_stations   add, rename, change, reorder and take away      reversible
//   station_page      one station's own page: what it is for, its kit, always
//                     and never, and what is done there              recipes, view
//   change_station_page   that page                                   reversible
//   delete_process    a recipe's steps, or a process of the group's own  destructive
//
// The model is given names and step numbers, never ids (rule 19). A time it
// isn't told stays empty: the tools say so, and a card shows it. Each
// card is held to what it showed by one stamp: the version it was worked out
// from and the stations, ingredients and words it came to, so a Confirm never
// writes over a save made in between, nor takes a station named since for the
// one on the card. Undo puts the earlier steps back the same way.
//
// A picture is named, as on Brand & theme (ai/tools/brand.js): one attached in
// the chat or one in Media. In a plan an attached one is 'attached:<its id>'
// until Confirm puts it into Media (withPictures()).

import { z } from 'zod'
import { withTenant } from '../../config/db.js'
import { permissionAtLeast } from '../../config/modules.js'
import { callApi, requireStaffPermission, staffPermissionLevel, ToolError } from '../context.js'
import { PinnedId, SeenPin, attachedPictures, audited, cardStamp, mediaPictures, pickByName, pictureUrl, plural, sameAsCard } from './util.js'
import {
  LIMITS, STATION_COLOUR_KEYS, STATION_COLOURS, STATION_TYPES, STATION_TYPE_KEYS, STEP_KIND_KEYS, allSteps, docProblems, kindLabel, linesLeftOut,
  movePart, moveStep, newId, parseStepTime, partName, startingWait, statusNow, stepNo, timeSays, timeWords, timesOf, untimedSteps, workMatches,
} from '../../../../shared/work/steps.js'
import { PAGE_LIMITS, kitLine, photosOf, stepsWords } from '../../../../shared/work/book.js'

export const order = 86
export const sections = {
  work: { label: 'How we work: the steps of each dish and prep recipe, and the stations they happen at', modules: ['recipes'] },
}
export const promptLines = [
  'How we work (/how-we-work), the steps each dish, prep recipe or process of the group\'s own is made by: find_processes ' +
    '(which have steps, how long each takes, which are drafts), process_steps (one in full, by step number, with what is ' +
    'missing), write_process (all the steps of one, as a draft for a person to check), change_process (single changes by ' +
    'step number: a time, a station, the words, a step added, moved or taken out, or marked as checked), change_stations ' +
    '(the places steps happen at, such as Fry or Fridge), station_page and change_station_page (one station\'s own page: what it ' +
    'is for, its tools, what is always and never done there), delete_process. A picture sent in the chat can go on a step or a ' +
    'station\'s page. For many recipes at once, give the link /how-we-work?tab=draft (in the office): there the person ticks the ' +
    'recipes, you draft their steps in one go, and they look at each before it is kept.',
]

const KIND = { dish: 'dish', prep: 'prep recipe', own: 'process of your own' }
const TYPE = Object.fromEntries(STATION_TYPES.map(t => [t.key, t.label]))
const pageOf = name => '/how-we-work?name=' + encodeURIComponent(name)
const pathOf = w => (w.recipe_id ? '/api/work/recipes/' + w.recipe_id : '/api/work/own/' + w.work_id)
const NO_GUESS = 'Never make up a time: leave it out when nobody said it, and it shows as not known.'

// ── Reading ───────────────────────────────────────────────

const loadList = ctx => callApi(ctx, 'GET', '/api/work')
const NameText = z.string().trim().min(1).max(200)

/** A row's name; one of the group's own that a recipe was named after since says which it is. */
const callOf = works => w => (w.kind === 'own' && works.some(x => x !== w && x.name.toLowerCase() === w.name.toLowerCase()) ? w.name + ' (process of your own)' : w.name)

/** The recipe or process of that name, with its steps: { w: its row in the list, one }. */
async function find(ctx, input) {
  const list = await loadList(ctx)
  const w = input.id ? list.works.find(x => (x.recipe_id || x.work_id) === input.id) : pickByName(list.works, input.name, callOf(list.works), 'recipe or process')
  if (!w) throw new ToolError(input.name + ' isn\'t there any more.', 404)
  return { w, one: await callApi(ctx, 'GET', pathOf(w)) }
}

const stationName = (one, id) => one.stations.find(s => s.id === id)?.name || 'no station'
const takesNames = (one, s) => s.takes.map(k => one.names[k] || 'something deleted since')
const timesSaid = s => {
  if (s.hands_secs == null && s.wait_secs == null) return 'no time known'
  const part = (secs, word) => (secs == null ? word + ' not known' : secs ? timeWords(secs) + ' ' + word : '')
  return [part(s.hands_secs, 'hands'), part(s.wait_secs, 'waiting')].filter(Boolean).join(', ') || 'no time needed'
}
const goesIn = (one, s) => takesNames(one, s).join(', ') || 'nothing'
/** A step's picture by its name on a card; one that was there before the card only as "a picture". */
const pictureSays = (one, url) => (url ? (one.pictures?.get(url)?.name || 'a picture') : 'none')
/** A step in words: "Fry: Fry the fillet (5 min waiting; goes in: Fish fillet; picture: fillet.jpg)". */
const stepSays = (one, s) => stationName(one, s.station_id) + ': ' + (s.words || 'no words yet') + ' (' + timesSaid(s) + (s.takes.length ? '; goes in: ' + goesIn(one, s) : '') + (s.picture ? '; picture: ' + pictureSays(one, s.picture) : '') + ')'
const stepLine = (doc, one, s) => stepNo(doc, s.id) + '. ' + stepSays(one, s)
const partLine = (doc, p, i) => partName(doc, p.id) + (p.together && i ? ', at the same time as ' + partName(doc, doc.parts[i - 1].id) : '')

const MAX_LINES = 40
function docLines(doc, one) {
  const named = doc.parts.length > 1 || doc.parts[0]?.name
  const lines = doc.parts.flatMap((p, i) => [...(named ? [partLine(doc, p, i) + ':'] : []), ...p.steps.map(s => stepLine(doc, one, s))])
  return lines.length > MAX_LINES ? [...lines.slice(0, MAX_LINES), 'and ' + (lines.length - MAX_LINES) + ' more lines'] : lines
}
const totals = doc => { const t = timesOf(doc); return { clock: timeSays(t.clock), hands: timeSays(t.hands) } }
const problemsIn = (one, doc) => docProblems(doc, { stations: new Set(one.stations.map(s => s.id)), lines: one.lines, names: one.names })

function shown(one) {
  const doc = one.work?.doc || one.head_doc
  const base = {
    name: one.name, what: KIND[one.kind],
    ingredients: one.lines ? one.lines.map(l => l.name) : undefined,
    typed_method: one.recipe?.method || undefined,
    stations: one.stations.map(s => s.name + ' (' + TYPE[s.type] + ')'),
    page: pageOf(one.name),
  }
  if (!doc) return { ...base, steps: [], note: 'It has no steps yet.' + (one.stations.length ? '' : ' There are no stations either: name those first (change_stations).') }
  const t = totals(doc)
  return {
    ...base,
    status: one.work ? (one.draft ? 'a draft, not checked yet' : 'checked') : 'it follows the steps of ' + one.recipe.head.name + ', which it varies' + (one.draft ? '. They are a draft, not checked yet' : ''),
    from_start_to_ready: t.clock, somebodys_hands: t.hands,
    parts: doc.parts.map((p, i) => ({
      part: i + 1, name: p.name || undefined, ...(p.together && i ? { at_the_same_time_as: partName(doc, doc.parts[i - 1].id) } : {}),
      steps: p.steps.map(s => ({
        step: stepNo(doc, s.id), what: s.words, station: stationName(one, s.station_id),
        kind: kindLabel(s.kind), hands: s.hands_secs == null ? 'not known' : timeWords(s.hands_secs), waiting: s.wait_secs == null ? 'not known' : timeWords(s.wait_secs),
        ...(s.takes.length ? { goes_in: takesNames(one, s) } : {}), ...(s.picture ? { has_a_picture: true } : {}),
      })),
    })),
    still_missing: problemsIn(one, doc).map(p => p.text),
  }
}

// ── What a person said, as steps ──────────────────────────

function secsOf(text, what) {
  if (text == null || /^(not known|unknown)$/i.test(text.trim())) return null
  const secs = parseStepTime(text)
  if (Number.isNaN(secs)) throw new ToolError(what + ': "' + text + '" isn\'t a time. Say it as 0:10, 5 min, 1 h 30 min or 2 days.', 422)
  return secs
}
function stationOf(one, text) {
  if (text == null) return null
  return pickByName(one.stations, text, s => s.name, 'station', 'None are named yet: add them with change_stations first.').id
}

/** Ingredient names as what a step takes: the recipe's own; for a process with no recipe, any item or prep recipe. */
async function takesOf(ctx, one, names) {
  if (!names?.length) return []
  let rows = one.lines
  if (!rows) {
    const p = await callApi(ctx, 'GET', '/api/recipes/pickers')
    rows = [...p.items.map(i => ({ key: 'i:' + i.id, name: i.name })), ...p.recipes.map(r => ({ key: 'r:' + r.id, name: r.name }))]
  }
  const own = rows.filter((r, i) => rows.findIndex(x => x.key === r.key) === i)
  const keys = names.map(n => pickByName(own, n, r => r.name, one.lines ? 'ingredient of ' + one.name : 'item or prep recipe', 'The recipe has no ingredients.').key)
  for (const r of own) if (keys.includes(r.key)) one.names[r.key] = r.name
  return [...new Set(keys)]
}

/** A picture by its name: which one goes there, or none. */
const PictureIn = z.object({
  attached: z.string().trim().min(1).max(200).optional().describe('The name of a picture attached in this chat'),
  media: z.string().trim().min(1).max(200).optional().describe('The name of a picture in the Media library'),
  remove: z.boolean().optional().describe('True: take the picture off'),
}).refine(p => [p.attached, p.media, p.remove].filter(Boolean).length === 1, 'Give one of attached, media or remove')

/** What a plan keeps of it: its address, 'attached:<id>' until it is in Media, or null. `names` learns what it is called. */
async function pictureOf(ctx, names, input) {
  if (!input || input.remove) return null
  const [p] = input.attached ? await attachedPictures(ctx, [input.attached]) : await mediaPictures(ctx, [input.media])
  const at = p.kind === 'media' ? p.url : 'attached:' + p.id
  names.set(at, p)
  return at
}
/** The address to save: one attached in the chat goes into Media now. */
const savedPicture = async (ctx, names, at) => (at?.startsWith('attached:') ? pictureUrl(ctx, names.get(at), 'recipes') : at)
async function withPictures(ctx, one, doc) {
  const urls = new Map()
  for (const at of photosOf(doc)) urls.set(at, await savedPicture(ctx, one.pictures, at))
  return { parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(s => ({ ...s, picture: s.picture ? urls.get(s.picture) : null })) })) }
}

const StepFields = {
  what: z.string().trim().max(LIMITS.words).optional().describe('What happens, as a short instruction: Fry the fillet until golden'),
  station: NameText.optional().describe('One of the stations, by name'),
  kind: z.enum(STEP_KIND_KEYS).optional().describe('The kind of work: always say it'),
  hands: z.string().trim().max(40).optional().describe('How long somebody\'s hands are busy: 0:10, 2 min. ' + NO_GUESS),
  waiting: z.string().trim().max(40).optional().describe('How long it then needs nobody (frying, resting, setting): 5 min, 24 h. Left out: not known, but nothing to wait for when kind is given and isn\'t cook, rest or cool. ' + NO_GUESS),
  goes_in: z.array(NameText).max(LIMITS.takes).optional().describe('Ingredients of the recipe that go in at this step, by name'),
  picture: PictureIn.optional().describe('A picture of this step: one attached in this chat, or one in the Media library, by name'),
}
const StepIn = z.object({ ...StepFields, what: z.string().trim().min(1).max(LIMITS.words).describe('What happens, as a short instruction: Fry the fillet until golden') })

async function stepFrom(ctx, one, s, id) {
  const what = s.what || 'Step'
  return {
    id, kind: s.kind || 'other', station_id: stationOf(one, s.station), words: s.what || '', hands_secs: secsOf(s.hands, what),
    // Nothing said about waiting: the kind of work tells whether there is any. With no kind either, nobody knows.
    wait_secs: s.waiting != null ? secsOf(s.waiting, what) : s.kind ? startingWait(s.kind) : null, takes: await takesOf(ctx, one, s.goes_in),
    picture: await pictureOf(ctx, one.pictures ??= new Map(), s.picture),
  }
}

/** What a card showed: the version it came from and every station, ingredient, word and time it would save. New parts' and steps' own ids are made up each time. */
const stampOf = (one, doc = null, more = []) => cardStamp([
  one.work?.version || 'none', one.name, ...more,
  (doc?.parts || []).map(p => [p.name, p.together, p.steps.map(s => [s.kind, s.station_id, s.words, s.hands_secs, s.wait_secs, s.takes, s.picture])]),
])
const pins = (w, seen) => ({ ...(w ? { id: w.recipe_id || w.work_id } : {}), seen })
const stepsOf = one => 'The steps of ' + one.name + ', your stations or what goes in'
/** The doc without what is gone altogether (a prep recipe deleted since): a save would refuse to bring it back. */
const withoutGone = (one, doc) => ({ parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(s => ({ ...s, takes: s.takes.filter(k => one.names[k]) })) })) })
const undoOf = (one, saved) => ({
  recipe_id: one.recipe?.id ?? null, work_id: one.recipe ? null : saved.work.id, name: one.name,
  before: one.work ? { doc: withoutGone(one, one.work.doc), status: one.work.status, name: one.name } : null, version: saved.work.version,
})
const saveBody = (one, doc, status, name = one.name) => ({ doc, status, version: one.work?.version ?? null, ...(one.recipe ? {} : { name }) })

/** Which of these pictures an Undo can put back: still in Media, or on the steps or the page now (`there`). */
async function keptPictures(ctx, urls, there = []) {
  const wanted = urls.filter(Boolean)
  const rows = wanted.length ? await withTenant(ctx.tenantId, tx => tx`SELECT url FROM media_items WHERE tenant_id = ${ctx.tenantId} AND url = ANY(${wanted})`) : []
  return new Set([...there, ...rows.map(r => r.url)])
}
const lostSays = lost => (lost ? ' Only a picture that has left Media since isn\'t back.' : '')
/** A station's page saved over what it says now; false when its picture can't come back. */
async function putPageBack(ctx, id, page, version = null) {
  const now = await callApi(ctx, 'GET', stationPath(id))
  const kept = !page.picture || (await keptPictures(ctx, [page.picture], [now.page.picture])).has(page.picture)
  await callApi(ctx, 'PUT', stationPath(id), { body: { ...page, picture: kept ? page.picture : null, version: version ?? now.version } })
  return kept
}

/** Undo: the earlier steps back, or gone where there were none. Only while nobody has changed them since. */
async function undoWork(ctx, undo) {
  await requireStaffPermission(ctx, 'recipes', 'manage')
  const path = undo.recipe_id ? '/api/work/recipes/' + undo.recipe_id : '/api/work/own/' + undo.work_id
  const now = await callApi(ctx, 'GET', path)
  if (now.work?.version !== undo.version) throw new ToolError('The steps of ' + undo.name + ' were changed again since, so this can\'t be undone.', 409)
  if (!undo.before) {
    await callApi(ctx, 'DELETE', path)
    return { message: 'The steps of ' + undo.name + ' are gone again.' }
  }
  const { status, name } = undo.before
  const kept = await keptPictures(ctx, photosOf(undo.before.doc), now.work.doc ? photosOf(now.work.doc) : [])
  const doc = { parts: undo.before.doc.parts.map(p => ({ ...p, steps: p.steps.map(s => ({ ...s, picture: kept.has(s.picture) ? s.picture : null })) })) }
  await callApi(ctx, 'PUT', path, { body: { doc, status, version: undo.version, ...(undo.recipe_id ? {} : { name }) } })
  return { message: 'The steps of ' + name + ' are as they were.' + lostSays(photosOf(undo.before.doc).some(u => !kept.has(u))) }
}

// ── write_process ─────────────────────────────────────────

const BLANK = { lines: null, names: {}, work: null, recipe: null, kind: 'own' }

async function writePlan(ctx, input) {
  const list = await loadList(ctx)
  let w = null, one
  if (input.new_process) {
    if (list.works.some(x => x.name.toLowerCase() === input.name.toLowerCase())) throw new ToolError('There is a ' + KIND[list.works.find(x => x.name.toLowerCase() === input.name.toLowerCase()).kind] + ' called ' + input.name + ' already: leave new_process out to write its steps.', 409)
    one = { ...BLANK, names: {}, name: input.name, stations: list.stations }
  } else ({ w, one } = await find(ctx, input))
  const doc = { parts: [] }
  for (const p of input.parts) {
    const part = { id: newId(doc), name: p.name || '', together: !!p.at_the_same_time && doc.parts.length > 0, steps: [] }
    doc.parts.push(part)
    for (const s of p.steps) part.steps.push(await stepFrom(ctx, one, s, newId(doc)))
  }
  if (allSteps(doc).length > LIMITS.steps) throw new ToolError('A process has at most ' + LIMITS.steps + ' steps.', 422)
  return { w, one, doc, seen: stampOf(one, doc) }
}

// ── change_process ────────────────────────────────────────

const CHANGES = ['change_step', 'add_step', 'move_step', 'remove_step', 'change_part', 'add_part', 'move_part', 'remove_part']
const ChangeIn = z.object({
  do: z.enum(CHANGES),
  step: z.number().int().min(1).max(LIMITS.steps).optional().describe('The step\'s number as process_steps shows it now (change_step, move_step, remove_step)'),
  after: z.number().int().min(0).max(LIMITS.steps).optional().describe('add_step, move_step: the number of the step it comes after, 0 for first. Left out with part: last in that part'),
  part: z.number().int().min(1).max(LIMITS.parts).optional().describe('The part\'s number as process_steps shows it now'),
  after_part: z.number().int().min(0).max(LIMITS.parts).optional().describe('move_part: the number of the part it comes after, 0 for first'),
  name: z.string().trim().max(LIMITS.partName).optional().describe('change_part, add_part: its name'),
  at_the_same_time: z.boolean().optional().describe('change_part, add_part: made at the same time as the part above, to be ready together'),
  ...StepFields,
})

// What each change has a place for. Anything else with it is refused by name, as calledWith() does for a whole
// call: a station said along with a move would be dropped, and the person told it was done.
const IN_STEP = Object.keys(StepFields)
const TAKES = {
  change_step: ['step', ...IN_STEP], add_step: ['after', 'part', ...IN_STEP], move_step: ['step', 'after', 'part'], remove_step: ['step'],
  change_part: ['part', 'name', 'at_the_same_time'], add_part: ['part', 'name', 'at_the_same_time'], move_part: ['part', 'after_part'], remove_part: ['part'],
}
function onlyWhatItTakes(c) {
  const extra = Object.keys(c).filter(k => k !== 'do' && c[k] != null && !TAKES[c.do].includes(k))
  if (extra.length) throw new ToolError(c.do + ' has no place for ' + extra.join(', ') + ', so nothing was done. It takes: ' + TAKES[c.do].join(', ') + '. Make that a change of its own.', 422)
}

/** Every change in turn. Numbers mean the steps and parts as they were before the first one. */
async function changePlan(ctx, input) {
  const { w, one } = await find(ctx, input)
  if (!one.work) {
    throw new ToolError(one.head_doc ? one.name + ' follows the steps of ' + one.recipe.head.name + '. Change those, or give it steps of its own with write_process.'
      : one.name + ' has no steps yet: write them with write_process.', 409)
  }
  const was = one.work.doc
  const steps = allSteps(was)
  const stepAt = n => { const s = steps[n - 1]; if (!s) throw new ToolError('There is no step ' + n + ': ' + one.name + ' has ' + plural(steps.length, 'step') + '.', 404); return s }
  const partAt = n => { const p = was.parts[n - 1]; if (!p) throw new ToolError('There is no part ' + n + ': ' + one.name + ' has ' + plural(was.parts.length, 'part') + '.', 404); return p }
  const need = (c, key) => { if (c[key] == null) throw new ToolError(c.do + ' needs the ' + key + ' number.', 422); return c[key] }
  let doc = was
  const said = []
  const label = s => 'Step ' + stepNo(was, s.id) + ' (' + (s.words || 'no words') + ')'
  const withStep = (id, fn) => ({ ...doc, parts: doc.parts.map(p => (p.steps.some(s => s.id === id) ? { ...p, steps: fn(p.steps) } : p)) })
  const still = s => { if (!allSteps(doc).some(x => x.id === s.id)) throw new ToolError(label(s) + ' is taken out by another of these changes.', 422); return s }
  // Two steps put after the same one stay in the order they were said: each goes behind the last one put there.
  const behind = new Map()   // a step's id, or a part's for its start -> the steps put there
  const lastBehind = id => {
    const seen = new Set()
    for (let at = id; ;) {
      seen.add(at)
      const next = (behind.get(at) || []).filter(x => !seen.has(x) && allSteps(doc).some(y => y.id === x)).at(-1)
      if (!next) return at
      at = next
    }
  }
  const partNow = id => { const p = doc.parts.find(x => x.id === id); if (!p) throw new ToolError('That part is taken out by another of these changes.', 422); return p }
  /** " of The fish", or nothing to say where there is only one part and it has no name. */
  const ofPart = id => (doc.parts.length > 1 || partNow(id).name ? ' of ' + partName(doc, id) : '')
  /** Where "after step n", first or last in a part is now: { part_id, index, at: the step or part it goes behind, says }. */
  const place = c => {
    if (c.after == null) { const p = partNow(c.part ? partAt(c.part).id : doc.parts.at(-1).id); return { part_id: p.id, index: p.steps.length, says: 'at the end' + ofPart(p.id) } }
    const at = c.after === 0 ? partNow(c.part ? partAt(c.part).id : doc.parts[0].id).id : still(stepAt(c.after)).id
    const last = lastBehind(at), p = doc.parts.find(x => x.id === last || x.steps.some(y => y.id === last))
    if (c.part && partNow(partAt(c.part).id).id !== p.id) throw new ToolError('Step ' + c.after + ' isn\'t in part ' + c.part + '. Say one of the two.', 422)
    return { part_id: p.id, index: p.steps.findIndex(y => y.id === last) + 1, at, says: c.after === 0 ? 'at the start' + ofPart(p.id) : 'after step ' + c.after }
  }
  const put = (to, id) => { if (to.at) behind.set(to.at, [...(behind.get(to.at) || []), id]) }
  const moved = new Set()
  for (const c of input.changes || []) {
    onlyWhatItTakes(c)
    if (c.do === 'change_step') {
      const s = still(stepAt(need(c, 'step'))), patch = {}, words = []
      if (c.what != null) { patch.words = c.what; words.push('now says "' + c.what + '"') }
      if (c.station != null) { patch.station_id = stationOf(one, c.station); words.push('at ' + stationName(one, patch.station_id) + ', was ' + stationName(one, s.station_id)) }
      if (c.kind != null && c.kind !== s.kind) { patch.kind = c.kind; words.push('kind of work ' + kindLabel(c.kind) + ', was ' + kindLabel(s.kind)) }
      const time = secs => (secs == null ? 'not known' : timeWords(secs))
      if (c.hands != null) { patch.hands_secs = secsOf(c.hands, label(s)); words.push('hands ' + time(patch.hands_secs) + ', was ' + time(s.hands_secs)) }
      if (c.waiting != null) { patch.wait_secs = secsOf(c.waiting, label(s)); words.push('waiting ' + time(patch.wait_secs) + ', was ' + time(s.wait_secs)) }
      if (c.goes_in != null) { patch.takes = await takesOf(ctx, one, c.goes_in); words.push('goes in: ' + goesIn(one, patch) + ', was ' + goesIn(one, s)) }
      if (c.picture != null) {
        if (c.picture.remove && !s.picture) throw new ToolError(label(s) + ' has no picture to take off.', 422)
        patch.picture = await pictureOf(ctx, one.pictures ??= new Map(), c.picture)
        if (patch.picture === s.picture) throw new ToolError(label(s) + ' has that picture already.', 422)
        words.push(patch.picture ? (s.picture ? 'picture: ' + pictureSays(one, patch.picture) + ', in place of the one there' : 'picture: ' + pictureSays(one, patch.picture)) : 'its picture goes')
      }
      if (!words.length) throw new ToolError('Say what changes in step ' + c.step + '.', 422)
      doc = withStep(s.id, list => list.map(x => (x.id === s.id ? { ...x, ...patch } : x)))
      said.push(label(s) + ': ' + words.join('; '))
    } else if (c.do === 'add_step') {
      if (!c.what) throw new ToolError('Say what happens in the new step.', 422)
      const to = place(c), s = await stepFrom(ctx, one, c, newId(doc))
      doc = { ...doc, parts: doc.parts.map(p => (p.id === to.part_id ? { ...p, steps: [...p.steps.slice(0, to.index), s, ...p.steps.slice(to.index)] } : p)) }
      put(to, s.id)
      said.push('New step ' + to.says + ': ' + stepSays(one, s))
    } else if (c.do === 'move_step') {
      const s = still(stepAt(need(c, 'step')))
      if (c.after === c.step) throw new ToolError('A step can\'t come after itself.', 422)
      if (c.after == null && c.part == null) throw new ToolError('Say where step ' + c.step + ' goes: after which step, or into which part.', 422)
      if (moved.has(s.id)) throw new ToolError('Step ' + c.step + ' is moved twice. Say once where it goes.', 422)
      moved.add(s.id)
      const to = place(c), from = doc.parts.find(p => p.steps.some(x => x.id === s.id)), at = from.steps.findIndex(x => x.id === s.id)
      doc = moveStep(doc, s.id, to.part_id, to.part_id === from.id && at < to.index ? to.index - 1 : to.index)
      put(to, s.id)
      said.push(label(s) + ' moves ' + to.says.replace(/^at /, 'to '))
    } else if (c.do === 'remove_step') {
      const s = still(stepAt(need(c, 'step')))
      doc = withStep(s.id, list => list.filter(x => x.id !== s.id))
      said.push(label(s) + ' goes')
    } else if (c.do === 'add_part') {
      if (doc.parts.length >= LIMITS.parts) throw new ToolError('A process has at most ' + LIMITS.parts + ' parts.', 422)
      const part = { id: newId(doc), name: c.name || '', together: !!c.at_the_same_time, steps: [] }
      const i = c.part ? doc.parts.findIndex(p => p.id === partAt(c.part).id) + 1 : doc.parts.length
      doc = { ...doc, parts: [...doc.parts.slice(0, i), part, ...doc.parts.slice(i)] }
      said.push('New part: ' + (c.name || 'no name') + (part.together ? ', at the same time as ' + partName(doc, doc.parts[i - 1].id) : ''))
    } else {
      const p = partAt(need(c, 'part'))
      if (!doc.parts.some(x => x.id === p.id)) throw new ToolError('Part ' + c.part + ' is taken out by another of these changes.', 422)
      if (c.do === 'move_part') {
        if (c.after_part == null || c.after_part === c.part) throw new ToolError('Say which part ' + partName(was, p.id) + ' comes after (after_part), 0 for first.', 422)
        const after = c.after_part && partNow(partAt(c.after_part).id)
        doc = movePart(doc, p.id, after ? doc.parts.filter(x => x.id !== p.id).findIndex(x => x.id === after.id) + 1 : 0)
        said.push(partName(was, p.id) + ' moves ' + (after ? 'after ' + partName(doc, after.id) : 'to the top'))
      } else if (c.do === 'remove_part') {
        if (doc.parts.length < 2) throw new ToolError('A process needs at least one part.', 422)
        const goes = partNow(p.id)   // with what was put into it by an earlier change
        doc = { ...doc, parts: doc.parts.filter(x => x.id !== p.id) }
        said.push(partName(was, p.id) + ' goes, with its ' + plural(goes.steps.length, 'step') + (goes.steps.length ? ': ' + goes.steps.map(s => s.words || 'no words').join('; ') : ''))
      } else {
        const patch = { ...(c.name != null ? { name: c.name } : {}), ...(c.at_the_same_time != null ? { together: c.at_the_same_time } : {}) }
        if (!Object.keys(patch).length) throw new ToolError('Say what changes in part ' + c.part + '.', 422)
        doc = { ...doc, parts: doc.parts.map(x => (x.id === p.id ? { ...x, ...patch } : x)) }
        const i = doc.parts.findIndex(x => x.id === p.id), up = i > 0 ? partName(doc, doc.parts[i - 1].id) : ''
        said.push(partName(was, p.id) + ': ' + [
          c.name != null && 'is called ' + (c.name || 'nothing') + ' from now on',
          c.at_the_same_time != null && (!up ? 'has no part above it to be made beside' : c.at_the_same_time ? 'is made at the same time as ' + up : 'starts when ' + up + ' is done'),
        ].filter(Boolean).join(', and '))
      }
    }
  }
  if (allSteps(doc).length > LIMITS.steps) throw new ToolError('A process has at most ' + LIMITS.steps + ' steps.', 422)
  const stops = problemsIn(one, doc).filter(p => p.stops)
  const asked = input.checked == null ? one.work.status : input.checked ? 'live' : 'draft'
  if (input.checked && stops.length) throw new ToolError('It can\'t be marked as checked yet: ' + stops.map(p => p.text).join(' '), 422)
  const status = statusNow(asked, stops), back = status !== asked   // something is missing again
  if (input.checked != null && status !== one.work.status) said.push(input.checked ? 'Marked as checked: this is how we do it' : 'Back to a draft')
  let name = one.name
  if (input.rename) {
    if (one.recipe) throw new ToolError(one.name + ' is a recipe: its name is changed on the Recipes page.', 422)
    name = input.rename
    said.push('Called ' + name + ' from now on')
  }
  if (!said.length) throw new ToolError('Say what to change.', 422)
  return { w, one, doc, said, status, name, back, stops, seen: stampOf(one, doc, [status, name]) }
}

// ── change_stations ───────────────────────────────────────

async function stationsPlan(ctx, input) {
  const now = await callApi(ctx, 'GET', '/api/work/stations')
  if (input.seen && input.seen !== now.version) throw new ToolError('Someone changed the stations after this card was made. Look at them again, then make the change.', 409)
  let list = now.stations.map(({ id, name, type, colour, used_by, has_page }) => ({ id, name, type, colour, used_by, has_page }))
  const at = text => pickByName(list, text, s => s.name, 'station')
  const said = [], gone = []
  for (const c of input.change || []) {
    const s = at(c.station), patch = { ...(c.name ? { name: c.name } : {}), ...(c.type ? { type: c.type } : {}), ...(c.colour ? { colour: c.colour } : {}) }
    if (!Object.keys(patch).length) throw new ToolError('Say what changes about ' + s.name + '.', 422)
    list = list.map(x => (x === s ? { ...x, ...patch } : x))
    said.push(s.name + ':' + [c.name && ' is called ' + c.name, c.type && ' is for ' + TYPE[c.type].toLowerCase(), c.colour && ' is ' + c.colour].filter(Boolean).join(','))
  }
  for (const text of input.remove || []) {
    const s = at(text)
    if (s.used_by) throw new ToolError(s.name + ' is used in ' + plural(s.used_by, 'process', 'processes') + ', so it stays. Give those steps another station first.', 409)
    list = list.filter(x => x !== s)
    gone.push(s)
    said.push(s.name + ' goes' + (s.has_page ? ', with what its own page says' : ''))
  }
  for (const a of input.add || []) {
    if (list.some(s => s.name.toLowerCase() === a.name.toLowerCase())) throw new ToolError('There is a station called ' + a.name + ' already.', 409)
    list.push({ name: a.name, type: a.type, colour: a.colour || STATION_COLOURS[list.length % STATION_COLOURS.length].key })
    said.push('New: ' + a.name + ' (' + TYPE[a.type].toLowerCase() + ')')
  }
  if (input.order) {
    const first = input.order.map(at)
    list = [...new Set([...first, ...list])]
    said.push('In this order: ' + list.map(s => s.name).join(', '))
  }
  if (!said.length) throw new ToolError('Say what to change about the stations.', 422)
  return { now, said, gone, body: { version: now.version, stations: list.map(({ id, name, type, colour }) => ({ ...(id ? { id } : {}), name, type, colour })) } }
}

// ── A station's own page ──────────────────────────────────

const stationPageLink = name => '/how-we-work?tab=stations&name=' + encodeURIComponent(name)
const stationPath = id => '/api/work/stations/' + id

/** One station with its page, by its name, or by the id its card pinned. */
async function findStation(ctx, input) {
  const { stations } = await callApi(ctx, 'GET', '/api/work/stations')
  const s = input.id ? stations.find(x => x.id === input.id) : pickByName(stations, input.station, x => x.name, 'station', 'None are named yet: add them with change_stations first.')
  if (!s) throw new ToolError(input.station + ' isn\'t one of the stations any more.', 404)
  return callApi(ctx, 'GET', stationPath(s.id))
}

/** The lines of a that b hasn't, one for one: a line twice in a and once in b is there once. */
const without = (a, b) => { const left = [...b]; return a.filter(x => { const i = left.indexOf(x); if (i >= 0) left.splice(i, 1); return i < 0 }) }
/** What a list on the page gets and loses, and its order when the lines that stay aren't in their old one, in words. */
function listSays(what, was, now) {
  const added = without(now, was), gone = without(was, now)
  const turned = without(now, added).join('\n') !== without(was, gone).join('\n')
  return [added.length && what + ', new: ' + added.join('; '), gone.length && what + ', goes: ' + gone.join('; '), turned && what + ', in this order: ' + now.join('; ')].filter(Boolean)
}

async function pagePlan(ctx, input) {
  const one = await findStation(ctx, input), was = one.page, names = new Map()
  const page = {
    about: input.about ?? was.about, picture: input.picture ? await pictureOf(ctx, names, input.picture) : was.picture,
    kit: input.kit?.map(k => ({ name: k.name, note: k.note || '' })) ?? was.kit, always: input.always ?? was.always, never: input.never ?? was.never,
  }
  if (input.picture?.remove && !was.picture) throw new ToolError(one.station.name + ' has no picture to take off.', 422)
  const said = [
    page.about !== was.about && (page.about ? 'What it is for: ' + page.about : 'What it is for goes') + (was.about ? ' (was: ' + was.about + ')' : ''),
    page.picture !== was.picture && (page.picture ? 'Picture: ' + names.get(page.picture).name + (was.picture ? ', in place of the one there' : '') : 'Its picture goes'),
    ...listSays('Its kit', was.kit.map(kitLine), page.kit.map(kitLine)), ...listSays('Always', was.always, page.always), ...listSays('Never', was.never, page.never),
  ].filter(Boolean)
  if (!said.length) throw new ToolError('That is what the page of ' + one.station.name + ' says already.', 422)
  return { one, page, names, said, seen: cardStamp([one.version, one.station.name, page]) }
}

const RuleLines = z.array(z.string().trim().min(1).max(PAGE_LIMITS.rule)).max(PAGE_LIMITS.rules).optional()

// ── The tools ─────────────────────────────────────────────

const Parts = z.array(z.object({
  name: z.string().trim().max(LIMITS.partName).optional().describe('Such as The fish, The bun, Together. Leave out when there is one part'),
  at_the_same_time: z.boolean().optional().describe('Made at the same time as the part above, to be ready together'),
  steps: z.array(StepIn).min(1).max(LIMITS.steps),
})).min(1).max(LIMITS.parts)

export const workTools = [
  {
    name: 'find_processes',
    activity: 'Looked at how things are made',
    section: 'work',
    title: 'Find processes',
    description: 'Every dish, prep recipe and process of the group\'s own with whether its steps are written (How we work, /how-we-work): how ' +
      'long it takes from start to ready, how much of that is somebody\'s hands, the stations it goes through, and whether someone has checked it.',
    input: z.object({
      words: z.string().trim().max(200).optional().describe('Words in its name or category'),
      only: z.enum(['without_steps', 'drafts', 'checked', 'something_missing']).optional(),
      station: NameText.optional().describe('Only what goes through this station'),
    }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'view')
      const { works, stations } = await loadList(ctx)
      const at = input.station && pickByName(stations, input.station, s => s.name, 'station').id
      const state = { without_steps: 'without', drafts: 'draft', checked: 'live', something_missing: 'missing' }[input.only]
      const hits = works.filter(w => workMatches(w, { q: input.words, state, station: at }))
      return {
        found: hits.length, with_steps: works.filter(w => w.status !== 'none').length, of: works.length,
        stations: stations.map(s => s.name),
        processes: hits.slice(0, 40).map(w => ({
          name: callOf(works)(w), what: KIND[w.kind],
          status: { none: 'no steps yet', draft: 'a draft to check', live: 'checked', head: 'follows ' + w.head + (w.draft ? ', whose steps are a draft' : '') }[w.status],
          ...(w.steps ? { steps: w.steps, from_start_to_ready: timeSays(w.clock), somebodys_hands: timeSays(w.hands), stations: w.stations.map(id => stations.find(s => s.id === id)?.name).filter(Boolean) } : {}),
          ...(w.problems ? { things_missing: w.problems } : {}),
        })),
        ...(hits.length > 40 ? { note: 'The first 40 by name. Ask for words in the name to see others.' } : {}),
        page: '/how-we-work',
        // The page that drafts them all in one go, for a person to look at and keep.
        ...(stations.length && works.filter(w => w.status === 'none' && (w.has_method || w.ingredients)).length > 1 && permissionAtLeast(await staffPermissionLevel(ctx, 'recipes'), 'manage') ? { draft_many_at_once: '/how-we-work?tab=draft' } : {}),
      }
    },
  },

  {
    name: 'process_steps',
    activity: 'Read how it is made',
    section: 'work',
    title: 'The steps of one process',
    description: 'How one dish, prep recipe or process of the group\'s own is made: every step with its number, station, hands and waiting time and ' +
      'what goes in, the totals, what is still missing, the typed method and the ingredients, and the group\'s stations. Read it before ' +
      'write_process or change_process.',
    input: z.object({ name: NameText.describe('The recipe\'s or process\'s name') }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'view')
      return shown((await find(ctx, input)).one)
    },
  },

  {
    name: 'write_process',
    class: 'reversible',
    activity: 'Wrote the steps of a process',
    busy: 'Writing the steps...',
    section: 'work',
    title: 'Write the steps of a process',
    description: 'Writes all the steps of a recipe, or of a process of the group\'s own (new_process: taking in a delivery, closing the bar), in ' +
      'place of any there are. Read process_steps first: use its stations and its ingredients by name, and its typed method for what ' +
      'happens. One step is one thing one person or machine does at one station. Work that goes on side by side (the bun while the fish ' +
      'fries) is a part of its own with at_the_same_time. ' + NO_GUESS + ' It is always a draft: a person checks it. To change a few ' +
      'things in steps that are there, use change_process.',
    input: z.object({
      name: NameText.describe('The recipe\'s name, or the name of the process'),
      new_process: z.boolean().optional().describe('True for a process that belongs to no recipe and isn\'t there yet'),
      parts: Parts,
      id: PinnedId, seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const { w, one, doc, seen } = await writePlan(ctx, input)
      const t = totals(doc), left = linesLeftOut(doc, one.lines || [])
      const there = one.work ? allSteps(one.work.doc).length : 0
      const open = untimedSteps(doc).length
      const noStation = allSteps(doc).filter(s => !s.station_id).length
      const lost = one.work ? photosOf(one.work.doc).filter(u => !photosOf(doc).includes(u)).length : 0
      const warnings = [
        ...(!one.work && one.head_doc ? ['It follows the steps of ' + one.recipe.head.name + ' now. After this it has its own, and a change there no longer reaches it.'] : []),
        ...(there ? ['This takes the place of the ' + plural(there, 'step') + ' there now' + (one.work.status === 'live' ? ', which someone has checked' : '') + '.'] : []),
        ...(lost ? ['The ' + plural(lost, 'picture') + ' on the steps there now ' + (lost === 1 ? 'goes' : 'go') + ' with them. To keep them, change single steps instead.'] : []),
        ...(left.length ? ['In no step yet: ' + left.map(l => l.name).join(', ') + '.'] : []),
        ...(noStation ? [plural(noStation, 'step') + ' with no station.'] : []),
        ...(open ? ['Nobody has said how long ' + (open === 1 ? 'one step takes' : open + ' steps take') + ': it will show as not known.'] : []),
      ]
      return {
        title: 'Write the steps of ' + one.name + '?',
        lines: [...docLines(doc, one), 'From start to ready: ' + t.clock + '. Somebody\'s hands: ' + t.hands + '.', 'It is a draft until someone checks it on How we work.'],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Write them',
        pin: pins(w, seen),
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const { w, one, doc, seen } = await writePlan(ctx, input)
      sameAsCard(input, seen, stepsOf(one))
      return audited(ctx, 'write_process', { name: one.name, steps: allSteps(doc).length }, async () => {
        const body = await withPictures(ctx, one, doc)
        const saved = w ? await callApi(ctx, 'PUT', pathOf(w), { body: saveBody(one, body, 'draft') }) : await callApi(ctx, 'POST', '/api/work/own', { body: { name: one.name, doc: body, status: 'draft' } })
        const t = totals(doc)
        return {
          written: one.name, steps: allSteps(doc).length, from_start_to_ready: t.clock, somebodys_hands: t.hands, still_missing: saved.problems.map(p => p.text),
          message: 'The steps of ' + one.name + ' are written, as a draft. Someone should read them on How we work and tick Checked.',
          page: pageOf(one.name), _undo: undoOf(one, saved),
        }
      })
    },
    inverse: undoWork,
  },

  {
    name: 'change_process',
    class: 'reversible',
    activity: 'Changed the steps of a process',
    section: 'work',
    title: 'Change the steps of a process',
    description: 'Changes single things in a recipe\'s steps or a process of the group\'s own: a step\'s words, station, times, picture or what goes in; a step ' +
      'added, moved or taken out; a part named, added, moved, taken out or made at the same time as the one above; marked as checked or back to a ' +
      'draft; a process of the group\'s own renamed. Read process_steps first. Step and part numbers are as it shows them, before any of these ' +
      'changes, also when several are made in one call. A checked process stays checked unless something is then missing. Mark one as checked ' +
      'only when the person says they have checked it. ' + NO_GUESS,
    input: z.object({
      name: NameText.describe('The recipe\'s or process\'s name'),
      changes: z.array(ChangeIn).max(30).optional(),
      checked: z.boolean().optional().describe('True: the person has checked it and this is how it is done. False: back to a draft'),
      rename: z.string().trim().min(1).max(LIMITS.processName).optional().describe('A process of the group\'s own: its new name'),
      id: PinnedId, seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await changePlan(ctx, input)
      const a = totals(p.one.work.doc), b = totals(p.doc)
      const warnings = [...(p.back ? ['It goes back to a draft until this is put right: ' + p.stops.map(x => x.text).join(' ')] : []), ...problemsIn(p.one, p.doc).filter(x => !x.stops).map(x => x.text)]
      return {
        title: 'Change the steps of ' + p.one.name + '?',
        lines: [...p.said, ...(a.clock !== b.clock ? ['From start to ready: ' + b.clock + ', was ' + a.clock] : []), ...(a.hands !== b.hands ? ['Somebody\'s hands: ' + b.hands + ', was ' + a.hands] : [])],
        ...(warnings.length ? { warningTitle: 'Check', warnings } : {}),
        confirmLabel: 'Change it',
        pin: pins(p.w, p.seen),
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await changePlan(ctx, input)
      sameAsCard(input, p.seen, stepsOf(p.one))
      return audited(ctx, 'change_process', { name: p.one.name, changes: p.said }, async () => {
        const saved = await callApi(ctx, 'PUT', pathOf(p.w), { body: saveBody(p.one, await withPictures(ctx, p.one, p.doc), p.status, p.name) })
        const t = totals(p.doc)
        return {
          changed: p.name, what: p.said, status: p.status === 'live' ? 'checked' : 'a draft', from_start_to_ready: t.clock, somebodys_hands: t.hands,
          still_missing: saved.problems.map(x => x.text), message: 'The steps of ' + p.name + ' are changed, for every venue.', page: pageOf(p.name), _undo: undoOf(p.one, saved),
        }
      })
    },
    inverse: undoWork,
  },

  {
    name: 'change_stations',
    class: 'reversible',
    activity: 'Changed the stations',
    section: 'work',
    title: 'Change the stations',
    description: 'The group\'s stations: the places where steps happen or things are kept (Fry, Prep, Fridge, Pass), the same for every venue. Adds, ' +
      'renames, changes what one is for or its colour, puts them in order and takes away one no step uses. In a group with none, suggest a ' +
      'short list from what the person says their kitchen has, and add them in one call.',
    input: z.object({
      add: z.array(z.object({
        name: z.string().trim().min(1).max(LIMITS.stationName),
        type: z.enum(STATION_TYPE_KEYS).describe('door: deliveries; store: storage; work: kitchen work; hold: kept hot or cold; pass; service: with guests'),
        colour: z.enum(STATION_COLOUR_KEYS).optional(),
      })).max(30).optional(),
      change: z.array(z.object({
        station: NameText, name: z.string().trim().min(1).max(LIMITS.stationName).optional().describe('Its new name'),
        type: z.enum(STATION_TYPE_KEYS).optional(), colour: z.enum(STATION_COLOUR_KEYS).optional(),
      })).max(30).optional(),
      remove: z.array(NameText).max(30).optional(),
      order: z.array(NameText).max(LIMITS.stations).optional().describe('The stations in the order the work goes through them; any left out come after'),
      seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await stationsPlan(ctx, input)
      return { title: 'Change your stations?', lines: p.said, confirmLabel: 'Change them', pin: { seen: p.now.version } }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await stationsPlan(ctx, input)
      return audited(ctx, 'change_stations', { changes: p.said }, async () => {
        const pages = []
        for (const s of p.gone) if (s.has_page) pages.push({ id: s.id, page: (await callApi(ctx, 'GET', stationPath(s.id))).page })
        const saved = await callApi(ctx, 'PUT', '/api/work/stations', { body: p.body })
        return {
          stations: saved.stations.map(s => s.name + ' (' + TYPE[s.type] + ')'), what: p.said, message: 'The stations are changed, for every venue.', page: '/how-we-work?tab=stations',
          _undo: { version: saved.version, stations: p.now.stations.map(({ id, name, type, colour }) => ({ id, name, type, colour })), pages },
        }
      })
    },
    // Undo: the list as it was. One taken away comes back as a new one, with what its page said: no step used it.
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const now = await callApi(ctx, 'GET', '/api/work/stations')
      if (now.version !== undo.version) throw new ToolError('The stations were changed again since, so this can\'t be undone.', 409)
      const have = new Set(now.stations.map(s => s.id))
      const back = await callApi(ctx, 'PUT', '/api/work/stations', { body: { version: now.version, stations: undo.stations.map(({ id, ...s }) => (have.has(id) ? { id, ...s } : s)) } })
      // The list comes back in the order it was sent, so each old station is found at its place.
      let lost = false
      for (const { id, page } of undo.pages || []) if (!await putPageBack(ctx, back.stations[undo.stations.findIndex(s => s.id === id)].id, page)) lost = true
      return { message: 'The stations are as they were.' + lostSays(lost) }
    },
  },

  {
    name: 'station_page',
    activity: 'Read a station\'s page',
    section: 'work',
    title: 'A station\'s page',
    description: 'One station\'s own page: what it is for, its kit (the tools there and what each is for), what is always and never done there, and ' +
      'every dish, prep recipe and process with a step at it, by step number. For "what do I need at the fry station?" and for showing ' +
      'someone new around.',
    input: z.object({ station: NameText }),
    readOnly: true,
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'view')
      const { station, page, here } = await findStation(ctx, input)
      return {
        station: station.name, kind: TYPE[station.type], what_it_is_for: page.about || 'nobody has written it yet', kit: page.kit.map(kitLine), always: page.always, never: page.never,
        ...(page.picture ? { has_a_picture: true } : {}),
        done_here: here.slice(0, 40).map(w => ({ name: w.name, what: KIND[w.kind], ...(w.draft ? { status: 'a draft, not checked yet' } : {}), at: stepsWords(w.steps.map(s => s.no)), steps: w.steps.map(s => s.words || 'no words yet') })),
        ...(here.length > 40 ? { note: 'The first 40 by name, of ' + here.length + '.' } : {}),
        page: stationPageLink(station.name),
      }
    },
  },

  {
    name: 'change_station_page',
    class: 'reversible',
    activity: 'Changed a station\'s page',
    section: 'work',
    title: 'Change a station\'s page',
    description: 'Changes what one station\'s own page says, for every venue: what it is for, its picture, its kit (each tool, with its colour in its ' +
      'name and what it is for), what is always done there and what never. Read station_page first. kit, always and never take the place of the ' +
      'whole list: send every line that stays as it is now, in order. Write down only what the person says: never make up a food safety rule or ' +
      'a figure. Its name, colour and place in the list are change_stations.',
    input: z.object({
      station: NameText,
      about: z.string().trim().max(PAGE_LIMITS.about).optional().describe('What it is for, in a sentence or two. Empty: nothing'),
      picture: PictureIn.optional().describe('How it should look when it is ready for work'),
      kit: z.array(z.object({
        name: z.string().trim().min(1).max(PAGE_LIMITS.kitName).describe('Red chopping board'), note: z.string().trim().max(PAGE_LIMITS.kitNote).optional().describe('What it is for: raw meat only'),
      })).max(PAGE_LIMITS.kit).optional(),
      always: RuleLines, never: RuleLines,
      id: PinnedId, seen: SeenPin,
    }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await pagePlan(ctx, input)
      return { title: 'Change the page of ' + p.one.station.name + '?', lines: p.said, confirmLabel: 'Change it', pin: { id: p.one.station.id, seen: p.seen } }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const p = await pagePlan(ctx, input), { station, version } = p.one
      sameAsCard(input, p.seen, 'The page of ' + station.name)
      return audited(ctx, 'change_station_page', { station: station.name, changes: p.said }, async () => {
        const saved = await callApi(ctx, 'PUT', stationPath(station.id), { body: { ...p.page, picture: await savedPicture(ctx, p.names, p.page.picture), version } })
        return {
          station: station.name, what: p.said, message: 'The page of ' + station.name + ' is changed, for every venue.', page: stationPageLink(station.name),
          _undo: { id: station.id, name: station.name, page: p.one.page, version: saved.version },
        }
      })
    },
    async inverse(ctx, undo) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const now = await callApi(ctx, 'GET', stationPath(undo.id))
      if (now.version !== undo.version) throw new ToolError('The page of ' + undo.name + ' was changed again since, so this can\'t be undone.', 409)
      const kept = await putPageBack(ctx, undo.id, undo.page, undo.version)
      return { message: 'The page of ' + undo.name + ' is as it was.' + lostSays(!kept) }
    },
  },

  {
    name: 'delete_process',
    class: 'destructive',
    destructive: true,
    activity: 'Deleted the steps of a process',
    section: 'work',
    title: 'Delete a process',
    description: 'Deletes the steps of a recipe (the recipe stays), or a process of the group\'s own, for every venue. To change or replace steps, use ' +
      'change_process or write_process.',
    input: z.object({ name: NameText.describe('The recipe\'s or process\'s name'), id: PinnedId, seen: SeenPin }),
    confirm: true,
    async describe(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const { w, one } = await find(ctx, input)
      if (!one.work) throw new ToolError(one.name + ' has no steps of its own to delete.', 409)
      return {
        title: 'Delete the steps of ' + one.name + '?',
        lines: [plural(allSteps(one.work.doc).length, 'step') + (one.work.status === 'live' ? ', checked' : ', a draft') + '.', one.recipe ? 'The recipe stays.' : 'The process goes too.', 'This can\'t be undone.'],
        confirmLabel: 'Delete', pin: pins(w, stampOf(one)),
      }
    },
    async run(ctx, input) {
      await requireStaffPermission(ctx, 'recipes', 'manage')
      const { w, one } = await find(ctx, input)
      if (!one.work) throw new ToolError(one.name + ' has no steps of its own to delete.', 409)
      sameAsCard(input, stampOf(one), 'The steps of ' + one.name)
      return audited(ctx, 'delete_process', { name: one.name }, async () => {
        await callApi(ctx, 'DELETE', pathOf(w))
        return { deleted: one.name, message: one.recipe ? 'The steps of ' + one.name + ' are deleted. The recipe is still there.' : one.name + ' is deleted.' }
      })
    },
  },
]

export const tools = workTools
