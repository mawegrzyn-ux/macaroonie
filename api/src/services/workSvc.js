// src/services/workSvc.js
//
// How we work (migration 444, docs/PROCESS_FLOWS.md): the group's stations and
// the steps of its recipes and of its own processes. Every reader and writer of
// work_stations and work_processes goes through this file, so that publishing
// can go in behind it later. The rules (times, what is missing) are
// shared/work/steps.js.
//
//   loadStations(tx, tenantId)          the stations in their order, each with how many use it, the list's version
//   saveStations(tx, tenantId, body, by)   the whole list: keeps, adds, renames, reorders, takes away
//   loadWorks(tx, tenantId)             every recipe and own process, with its times and what is missing
//   loadWork(tx, tenantId, which)       one: { recipeId } or { workId }
//   saveWork(tx, tenantId, which, body, by)   the whole process. 409 stale, 422 what is wrong
//   deleteWork(tx, tenantId, which)
//
// A variation of a recipe with no steps of its own shows its head recipe's.
// Steps name items through itemMerges: one merged into another reads as what
// it became.

import { createHash } from 'node:crypto'
import { httpError } from '../middleware/error.js'
import { loadRecipes } from './costingSvc.js'
import { itemMerges, nowItem } from './itemMerges.js'
import { allSteps, docShape, docProblems, takesKey, timesOf } from '../../../shared/work/steps.js'

/** One change to a group's stations or steps at a time: a station can't go while a step that uses it is being saved. */
export const lockWork = (tx, tenantId) => tx`SELECT pg_advisory_xact_lock(hashtext(${'work:' + tenantId}))`

// ── Stations ──────────────────────────────────────────────

const stationRows = (tx, tenantId) => tx`
  SELECT id, name, type, colour, updated_at, updated_by FROM work_stations
   WHERE tenant_id = ${tenantId} ORDER BY sort_order, lower(name), id`
const listVersion = rows => createHash('sha256').update(JSON.stringify(rows.map(r => [r.id, r.name, r.type, r.colour]))).digest('hex').slice(0, 16)

/** Station id -> the names of what uses it. */
async function usesOf(tx, tenantId) {
  const rows = await tx`
    SELECT p.doc, COALESCE(r.name, p.name) AS name FROM work_processes p
      LEFT JOIN recipes r ON r.id = p.recipe_id AND r.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId} ORDER BY lower(COALESCE(r.name, p.name))`
  const uses = new Map()
  for (const r of rows) for (const id of new Set(allSteps(r.doc).map(s => s.station_id).filter(Boolean))) uses.set(id, [...(uses.get(id) || []), r.name])
  return uses
}

export async function loadStations(tx, tenantId) {
  const rows = await stationRows(tx, tenantId)
  const uses = await usesOf(tx, tenantId)
  return { stations: rows.map(r => ({ id: r.id, name: r.name, type: r.type, colour: r.colour, used_by: uses.get(r.id)?.length || 0 })), version: listVersion(rows) }
}

/** The kitchen screens' own station names at any venue, so that a group can use the words its kitchens have. */
export async function kitchenNames(tx, tenantId) {
  return (await tx`
    SELECT min(btrim(name)) AS name FROM kds_stations
     WHERE tenant_id = ${tenantId} AND kind IN ('prep', 'expo', 'runner') AND is_active AND btrim(name) <> ''
     GROUP BY lower(btrim(name)) ORDER BY lower(btrim(name)) LIMIT 30`).map(r => r.name)
}

const few = (names, n = 5) => names.slice(0, n).join(', ') + (names.length > n ? ' and ' + (names.length - n) + ' more' : '')

export async function saveStations(tx, tenantId, { stations, version }, by) {
  await lockWork(tx, tenantId)
  const was = await stationRows(tx, tenantId)
  if (version !== listVersion(was)) throw httpError(409, 'Someone else saved the stations first.', { code: 'stale' })
  const had = new Map(was.map(s => [s.id, s]))
  const unknown = stations.find(s => s.id && !had.has(s.id))
  if (unknown) throw httpError(422, unknown.name + ' isn\'t one of your stations any more. Take it off your list, or discard your changes.', { code: 'unknown_station' })
  const names = stations.map(s => s.name.toLowerCase()), twice = stations.find((s, i) => names.indexOf(s.name.toLowerCase()) !== i)
  if (twice) throw httpError(422, 'Two stations are called ' + twice.name + '. Give each its own name.', { code: 'name_twice' })
  const kept = new Set(stations.map(s => s.id).filter(Boolean))
  const gone = was.filter(s => !kept.has(s.id))
  if (gone.length) {
    const uses = await usesOf(tx, tenantId)
    const inUse = gone.find(s => uses.get(s.id)?.length)
    if (inUse) {
      const by = uses.get(inUse.id)
      throw httpError(409, inUse.name + ' is in the steps of ' + few(by) + '. Give those steps another station first.', { code: 'in_use', station: inUse.name, used_by: by })
    }
    await tx`DELETE FROM work_stations WHERE tenant_id = ${tenantId} AND id = ANY(${gone.map(s => s.id)}::uuid[])`
  }
  // Out of the way first, so that two stations can swap names.
  const renamed = stations.filter(s => s.id && had.get(s.id).name !== s.name)
  for (const s of renamed) await tx`UPDATE work_stations SET name = id::text WHERE id = ${s.id} AND tenant_id = ${tenantId}`
  for (const [i, s] of stations.entries()) {
    const before = s.id && had.get(s.id)
    const row = { name: s.name, type: s.type, colour: s.colour ?? before?.colour ?? 'slate', sort_order: i }
    if (!before) await tx`INSERT INTO work_stations ${tx({ ...row, tenant_id: tenantId, updated_by: by })}`
    else if (before.name !== row.name || before.type !== row.type || before.colour !== row.colour) await tx`UPDATE work_stations SET ${tx(row)}, updated_at = now(), updated_by = ${by} WHERE id = ${s.id} AND tenant_id = ${tenantId}`
    else await tx`UPDATE work_stations SET sort_order = ${i} WHERE id = ${s.id} AND tenant_id = ${tenantId}`
  }
  return loadStations(tx, tenantId)
}

// ── Processes ─────────────────────────────────────────────

const linesOf = (recipe, recipes, items) => recipe.lines.map(l => ({
  key: takesKey(l), kind: l.item_id ? 'item' : 'prep', qty: l.qty, unit: l.unit,
  name: (l.item_id ? items.get(l.item_id) : recipes.get(l.sub_recipe_id)?.name) || 'An ingredient',
}))

/** The doc with items as what they became since (merged), each once in a step. */
function freshDoc(doc, merges) {
  if (!merges.length) return doc
  const now = key => (key.startsWith('i:') ? 'i:' + nowItem(merges, key.slice(2)) : key)
  return { ...doc, parts: doc.parts.map(p => ({ ...p, steps: p.steps.map(s => ({ ...s, takes: [...new Set((s.takes || []).map(now))] })) })) }
}

async function itemNames(tx, tenantId) {
  return new Map((await tx`SELECT id, name FROM inv_items WHERE tenant_id = ${tenantId}`).map(r => [r.id, r.name]))
}

/** Everything a view is made from, read once. */
async function book(tx, tenantId) {
  const recipes = await loadRecipes(tx, tenantId)
  const items = await itemNames(tx, tenantId)
  const merges = await itemMerges(tx, tenantId)
  const { stations } = await loadStations(tx, tenantId)
  const rows = await tx`
    SELECT id, recipe_id, name, doc, status, version, created_at, updated_at, updated_by FROM work_processes WHERE tenant_id = ${tenantId}`
  const works = rows.map(r => ({ ...r, doc: freshDoc(r.doc, merges) }))
  return { recipes, items, stations, stationIds: new Set(stations.map(s => s.id)), works, byRecipe: new Map(works.filter(w => w.recipe_id).map(w => [w.recipe_id, w])) }
}

const nameOfKey = (b, key) => (key.startsWith('i:') ? b.items.get(key.slice(2)) : b.recipes.get(key.slice(2))?.name) || null

/** What is missing in a process, in words; lines null: a process of its own. */
function problemsOf(b, doc, lines) {
  const names = Object.fromEntries([...new Set(allSteps(doc).flatMap(s => s.takes || []))].map(k => [k, nameOfKey(b, k)]))
  return { names, problems: docProblems(doc, { stations: b.stationIds, lines, names }) }
}

const kindOf = recipe => (recipe ? recipe.kind : 'own')

export async function loadWorks(tx, tenantId) {
  const b = await book(tx, tenantId)
  const row = (recipe, work, head = null) => {
    const doc = work?.doc
    const t = doc ? timesOf(doc) : null
    const problems = doc ? problemsOf(b, doc, recipe ? linesOf(recipe, b.recipes, b.items) : null).problems : []
    return {
      recipe_id: recipe?.id ?? null, work_id: !recipe ? work.id : null, name: recipe?.name ?? work.name, kind: kindOf(recipe), category: recipe?.category ?? null,
      status: work && !head ? work.status : head ? 'head' : 'none', head: head?.name ?? null,
      steps: doc ? allSteps(doc).length : 0, parts: doc ? doc.parts.length : 0, hands: t?.hands ?? null, clock: t?.clock ?? null,
      stations: t ? [...new Set(t.stations.map(s => s.station_id).filter(Boolean))] : [],
      problems: problems.length, updated_at: work && !head ? work.updated_at : null, updated_by: work && !head ? work.updated_by : null,
    }
  }
  const list = [...b.recipes.values()].filter(r => r.is_active || b.byRecipe.has(r.id)).map(r => {
    const own = b.byRecipe.get(r.id)
    const head = !own && r.variant_of && b.byRecipe.get(r.variant_of) ? b.recipes.get(r.variant_of) : null
    return row(r, own || (head && b.byRecipe.get(head.id)), head)
  })
  return { works: [...list, ...b.works.filter(w => !w.recipe_id).map(w => row(null, w))].sort((x, y) => x.name.localeCompare(y.name)), stations: b.stations }
}

const whichRow = (tx, tenantId, { recipeId, workId }) => tx`
  SELECT * FROM work_processes WHERE tenant_id = ${tenantId} AND ${recipeId ? tx`recipe_id = ${recipeId}` : tx`id = ${workId} AND recipe_id IS NULL`}`

/**
 * One, as the page and Pepper see it:
 *   { name, kind, recipe: { id, name, kind, method, head } | null, work: { id, doc, status, version, updated_at, updated_by } | null,
 *     head_doc (a variation's, until it has its own), lines, names, problems, stations }
 */
export async function loadWork(tx, tenantId, { recipeId = null, workId = null }) {
  const b = await book(tx, tenantId)
  const recipe = recipeId ? b.recipes.get(recipeId) : null
  if (recipeId && !recipe) throw httpError(404, 'Recipe not found')
  const work = recipe ? b.byRecipe.get(recipe.id) || null : b.works.find(w => w.id === workId && !w.recipe_id)
  if (!recipe && !work) throw httpError(404, 'Process not found')
  const head = recipe?.variant_of ? b.recipes.get(recipe.variant_of) : null
  const headWork = !work && head ? b.byRecipe.get(head.id) : null
  const lines = recipe ? linesOf(recipe, b.recipes, b.items) : null
  const doc = work?.doc || headWork?.doc || null
  const { names, problems } = doc ? problemsOf(b, doc, lines) : { names: {}, problems: [] }
  return {
    name: recipe?.name ?? work.name, kind: kindOf(recipe),
    recipe: recipe && { id: recipe.id, name: recipe.name, kind: recipe.kind, method: recipe.method || null, is_active: recipe.is_active, head: head && { id: head.id, name: head.name } },
    work: work && { id: work.id, doc: work.doc, status: work.status, version: work.version, updated_at: work.updated_at, updated_by: work.updated_by },
    head_doc: headWork?.doc ?? null,
    lines, names: { ...names, ...Object.fromEntries((lines || []).map(l => [l.key, l.name])) }, problems, stations: b.stations,
  }
}

const MAX_OWN = 300

/** Ids in a doc are the group's own. A thing an earlier save named that is gone since is dropped; any other is refused. */
async function checkedDoc(tx, tenantId, b, doc, before, recipe) {
  const shape = docShape(doc)
  if (shape) throw httpError(422, shape, { code: 'shape' })
  if (allSteps(doc).some(s => s.station_id && !b.stationIds.has(s.station_id))) throw httpError(422, 'A station in these steps isn\'t there any more. Load the page again.', { code: 'unknown_station' })
  const old = new Set(before ? allSteps(before).flatMap(s => s.takes || []) : [])
  const ok = key => (key.startsWith('i:') ? b.items.has(key.slice(2)) : b.recipes.get(key.slice(2))?.kind === 'prep' && key.slice(2) !== recipe?.id)
  for (const s of allSteps(doc)) for (const k of s.takes) if (!ok(k) && !old.has(k)) throw httpError(422, 'A step takes something that isn\'t one of your items or prep recipes.', { code: 'unknown_takes' })
  return { parts: doc.parts.map(p => ({ id: p.id, name: p.name, together: p.together, steps: p.steps.map(s => ({ ...s, takes: [...new Set(s.takes.filter(ok))] })) })) }
}

/**
 * Saves a whole process. body: { doc, status, version, name }: version is the
 * one it was made from, null for the first save. A process of its own has a
 * name; a new one has neither id.
 */
export async function saveWork(tx, tenantId, which, body, by) {
  await lockWork(tx, tenantId)
  const b = await book(tx, tenantId)
  const recipe = which.recipeId ? b.recipes.get(which.recipeId) : null
  if (which.recipeId && !recipe) throw httpError(404, 'Recipe not found')
  const fresh = !which.recipeId && !which.workId
  const [row] = fresh ? [] : await whichRow(tx, tenantId, which)
  if (which.workId && !row) throw httpError(404, 'Process not found')
  if ((row?.version ?? null) !== (body.version ?? null)) throw httpError(409, 'Someone else saved these steps first.', { code: 'stale' })
  const doc = await checkedDoc(tx, tenantId, b, body.doc, row?.doc, recipe)
  if (body.status === 'live') {
    const stops = problemsOf(b, doc, recipe ? linesOf(recipe, b.recipes, b.items) : null).problems.filter(p => p.stops)
    if (stops.length) throw httpError(422, stops[0].text + ' Put it right, or keep it a draft.', { code: 'not_ready', problems: stops.map(p => p.text) })
  }
  const values = { doc: tx.json(doc), status: body.status, updated_by: by }
  if (!recipe) {
    const [same] = await tx`SELECT id FROM work_processes WHERE tenant_id = ${tenantId} AND lower(btrim(name)) = lower(${body.name}) AND id IS DISTINCT FROM ${row?.id ?? null}`
    if (same) throw httpError(409, 'You have a process called ' + body.name + ' already.', { code: 'name_taken' })
    // A recipe's steps are the recipe's: two of one name, and nobody could ask for the right one.
    if (row?.name.toLowerCase() !== body.name.toLowerCase() && [...b.recipes.values()].some(r => r.name.trim().toLowerCase() === body.name.toLowerCase())) {
      throw httpError(409, body.name + ' is one of your recipes. Write its steps there, or give this another name.', { code: 'name_taken' })
    }
    if (fresh && b.works.filter(w => !w.recipe_id).length >= MAX_OWN) throw httpError(422, 'A group can have up to ' + MAX_OWN + ' processes of its own', { code: 'too_many' })
    values.name = body.name
  }
  const [saved] = row
    ? await tx`UPDATE work_processes SET ${tx(values)}, version = gen_random_uuid(), updated_at = now() WHERE id = ${row.id} AND tenant_id = ${tenantId} RETURNING id`
    : await tx`INSERT INTO work_processes ${tx({ ...values, tenant_id: tenantId, recipe_id: recipe?.id ?? null, created_by: by })} RETURNING id`
  return loadWork(tx, tenantId, recipe ? { recipeId: recipe.id } : { workId: saved.id })
}

export async function deleteWork(tx, tenantId, which) {
  await lockWork(tx, tenantId)
  const [row] = await whichRow(tx, tenantId, which)
  if (!row) throw httpError(404, 'There are no steps to delete')
  await tx`DELETE FROM work_processes WHERE id = ${row.id} AND tenant_id = ${tenantId}`
  return { deleted: true }
}

