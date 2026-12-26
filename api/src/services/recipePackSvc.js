// src/services/recipePackSvc.js
//
// Recipe packs (inventory.franchisor-recipes, migration 422; docs/INVENTORY.md
// 5.7). The franchisor's half makes and publishes a pack; the franchisee's
// half shows an offer and takes from it. The rules are shared/recipePacks.js,
// the wall between the two groups services/recipePackLinks.js: this file is
// handed an offer already read (readOffer()) and works in one group only.
//
//   packDraft(tx, tenantId, pack)   what a publish would send now: { content, problems, flags, auto, photos, stamp }
//   publishPack(req, packId, { stamp, read })
//   offerView(tx, tenantId, offer)  the latest version against what this group has
//   saveMatches(tx, tenantId, offer, matches)
//   takeRecipes(req, link, offer, { version, live, recipes })

import crypto from 'node:crypto'
import { withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { loadRecipes, loadCostItems } from './costingSvc.js'
import { itemMerges, nowItem } from './itemMerges.js'
import { allergensChanged, askAgain } from './allergenCheckSvc.js'
import { creepBefore, priceChanged } from './priceCreepSvc.js'
import { followRecipe } from './stockBatchSvc.js'
import { mediaBytes } from './printDesignSvc.js'
import { getStorage } from './storageSvc.js'
import { newKey, putBuffer, readStream, remove } from './privateStore.js'
import { packKey, liveLink, PackContent } from './recipePackLinks.js'
import { DEFAULTS, checkRecipe, lockRecipes, recipeValues, writeLines } from '../routes/recipes.js'
import { toBase, inRecipeUnit, needsCheck } from '../../../shared/costing.js'
import {
  recipeOf, prepsUnder, packChanges, writtenOf, ownChanges, itemSeen, suggestItem, itemNotes, lineOnItem, textFlags, keptShelfLife, packedName, PACK_MAX_RECIPES,
} from '../../../shared/recipePacks.js'

const sha = s => crypto.createHash('sha256').update(s).digest('hex')
/** The same content reads the same whatever order its keys come back in from jsonb. */
const stable = v => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map(y => [y, x[y]])) : x))
const stampOf = v => sha(stable(v)).slice(0, 32)
const who = req => req.user?.email ?? req.user?.sub ?? null
const byName = (a, b) => a.name.localeCompare(b.name) || (a.key < b.key ? -1 : 1)
const r4 = n => Math.round(n * 1e4) / 1e4

// ── The franchisor ────────────────────────────────────────────

export async function packDraft(tx, tenantId, pack) {
  const picked = (await tx`SELECT recipe_id FROM recipe_pack_recipes WHERE tenant_id = ${tenantId} AND pack_id = ${pack.id}`).map(r => r.recipe_id)
  const all = await loadRecipes(tx, tenantId)
  // The picks, and every prep recipe under them.
  const ids = new Set()
  const add = id => { if (ids.has(id) || !all.has(id)) return; ids.add(id); for (const l of all.get(id).lines) if (l.sub_recipe_id) add(l.sub_recipe_id) }
  picked.forEach(add)
  const recipes = [...ids].map(id => all.get(id))
  const items = await loadCostItems(tx, tenantId, [...new Set(recipes.flatMap(r => r.lines.map(l => l.item_id).filter(Boolean)))])
  const urls = [...new Set(recipes.map(r => r.photo_url).filter(Boolean))]
  // Only a picture of this group's own library: a recipe's photo can be any address.
  const media = new Map((urls.length ? await tx`
    SELECT DISTINCT ON (url) url, hash, mimetype FROM media_items WHERE tenant_id = ${tenantId} AND url = ANY(${urls}) AND mimetype LIKE 'image/%' ORDER BY url, created_at` : []).map(m => [m.url, m]))

  const problems = []
  const photos = new Map()
  const bad = (r, text) => problems.push({ recipe: r.name, text })
  if (!recipes.length) problems.push({ recipe: null, text: 'Pick at least one recipe' })
  if (recipes.length > PACK_MAX_RECIPES) problems.push({ recipe: null, text: 'A pack holds at most ' + PACK_MAX_RECIPES + ' recipes, prep recipes included: this one has ' + recipes.length })
  const lost = []
  const out = recipes.map(r => {
    if (r.pack_from) bad(r, 'came from ' + r.pack_from + ', and a recipe from a pack can\'t go in one of yours')
    if (r.status !== 'live') bad(r, 'is still a draft')
    if (!r.is_active) bad(r, 'is switched off')
    if (!r.lines.length) bad(r, 'has no ingredients')
    if (r.kind === 'prep' && !(r.yield_qty > 0 && r.yield_unit)) bad(r, 'doesn\'t say how much it makes')
    let photo = null
    const m = media.get(r.photo_url)
    if (m) { photo = /^[0-9a-f]{64}$/.test(m.hash || '') ? m.hash : sha(m.url); photos.set(photo, m) }
    else if (r.photo_url) lost.push({ where: r.name + ', photo', what: 'not in your Media library, so it goes without its photo', text: null })
    return {
      key: packKey(r.id), name: r.name, kind: r.kind, category: r.category, yield_qty: r.kind === 'prep' ? r.yield_qty : null, yield_unit: r.kind === 'prep' ? r.yield_unit : null,
      portions: r.kind === 'dish' ? r.portions ?? 1 : null, loss_pct: r.loss_pct || 0, shelf_life_hours: r.shelf_life_hours, method: r.method, photo,
      lines: r.lines.map(l => {
        const line = { qty: l.qty, unit: l.unit, yield_pct: l.yield_pct, note: l.note }
        if (l.sub_recipe_id) {
          const { problem } = inRecipeUnit(l.qty, l.unit, all.get(l.sub_recipe_id))
          if (problem) bad(r, problem)
          return { prep: packKey(l.sub_recipe_id), ...line, base_qty: null }
        }
        const { base, problem } = toBase(l.qty, l.unit, items.get(l.item_id))
        if (problem) bad(r, problem)
        else if (!(base > 0)) bad(r, 'has too small an amount of ' + items.get(l.item_id).name)
        return { item: packKey(l.item_id), ...line, base_qty: base }
      }),
    }
  }).sort(byName)
  const raw = {
    name: pack.name, about: pack.about, recipes: out,
    items: [...items.values()].map(i => ({ key: packKey(i.id), name: i.name, base_unit: i.base_unit, yield_pct: i.yield_pct ?? 100, each_weight_g: i.base_unit === 'each' ? i.each_weight_g : null })).sort(byName),
  }
  // Cleaned as the other side will read it, so what is shown is what goes out.
  const parsed = problems.length ? null : PackContent.safeParse(raw)
  if (parsed && !parsed.success) problems.push({ recipe: null, text: 'Something in the pack can\'t go out: ' + parsed.error.issues[0].message })
  const content = parsed?.success ? parsed.data : null
  const suppliers = (await tx`SELECT name FROM suppliers WHERE tenant_id = ${tenantId}`).map(s => s.name)
  return {
    content, problems, photos, flags: [...(content ? textFlags(content, { suppliers }) : []), ...lost],
    picked, recipes: recipes.map(r => ({ id: r.id, name: r.name, kind: r.kind, picked: picked.includes(r.id) })).sort((a, b) => a.name.localeCompare(b.name)),
    stamp: content ? stampOf(content) : null,
  }
}

export async function latestVersion(tx, tenantId, packId) {
  const [v] = await tx`
    SELECT number, content, photos, published_at FROM recipe_pack_versions WHERE tenant_id = ${tenantId} AND pack_id = ${packId} ORDER BY number DESC LIMIT 1`
  return v || null
}

/** What a publish would change for whoever has the version before: [{ name, text: [] }]. */
export function draftChanges(before, content) {
  if (!before || !content) return []
  const out = []
  for (const r of content.recipes) {
    const was = recipeOf(before, r.key)
    const text = was ? packChanges(was, recipeOf(content, r.key)) : ['New in the pack']
    if (text.length) out.push({ name: r.name, text })
  }
  for (const r of before.recipes) if (!content.recipes.some(x => x.key === r.key)) out.push({ name: r.name, text: ['No longer in the pack'] })
  for (const i of content.items) {
    const was = before.items.find(x => x.key === i.key)
    if (was && stable(was) !== stable(i)) out.push({ name: i.name, text: ['The item\'s name, unit, usable part or weight changed'] })
  }
  for (const r of content.recipes) {
    const was = before.recipes.find(x => x.key === r.key)
    if (was && was.category !== r.category) out.push({ name: r.name, text: ['Its category changed (they keep their own)'] })
  }
  if (before.name !== content.name || before.about !== content.about) out.push({ name: 'The pack', text: ['Its name or what it says about itself changed'] })
  return out
}

export const samePack = (before, content) => !!before && !!content && stable(before) === stable(content)

let sharpLib = null
async function picture(bytes) {
  sharpLib ??= (await import('sharp')).default
  // Drawn again: no camera data (where it was taken, by whose phone), and never the file itself.
  return sharpLib(bytes, { limitInputPixels: 40_000_000 }).rotate().resize({ width: 1600, height: 1600, fit: 'inside', withoutEnlargement: true }).webp({ quality: 82 }).toBuffer()
}

export async function ownPack(tx, tenantId, packId) {
  const [p] = await tx`SELECT id, name, about, created_at, updated_at FROM recipe_packs WHERE id = ${packId} AND tenant_id = ${tenantId}`
  if (!p) throw httpError(404, 'Pack not found')
  return p
}

const MOVED = () => httpError(409, 'Something in the pack has changed since you looked: read it again', { code: 'changed' })

export async function publishPack(req, packId, { stamp, read }) {
  const first = await withTenant(req.tenantId, async tx => {
    const d = await packDraft(tx, req.tenantId, await ownPack(tx, req.tenantId, packId))
    return { ...d, before: await latestVersion(tx, req.tenantId, packId) }
  })
  if (first.problems.length) throw httpError(422, 'Put these right first: ' + first.problems.slice(0, 3).map(p => (p.recipe ? p.recipe + ' ' : '') + p.text).join('; '), { code: 'problems', problems: first.problems })
  if (first.stamp !== stamp) throw MOVED()
  if (first.flags.length && !read) throw httpError(422, 'Read what is pointed out first, and say so', { code: 'read' })
  if (samePack(first.before?.content, first.content)) throw httpError(409, 'Nothing has changed since version ' + first.before.number, { code: 'nothing' })
  // The files outside any transaction: each photo once, those of the version before as they are.
  const photos = {}
  const made = []
  const undo = err => Promise.allSettled(made.map(k => remove(k))).then(() => { throw err })
  return publishWith(req, packId, stamp, first, photos, made).catch(undo)
}

async function publishWith(req, packId, stamp, first, photos, files) {
  for (const [hash, m] of first.photos) {
    if (first.before?.photos?.[hash]) { photos[hash] = first.before.photos[hash]; continue }
    const bytes = await mediaBytes(m).catch(() => null)
    const made = bytes && await picture(bytes).catch(() => null)
    if (!made) throw httpError(422, 'A photo couldn\'t be read: ' + first.content.recipes.find(r => r.photo === hash).name + '. Pick it again on the recipe, or take it off', { code: 'photo' })
    photos[hash] = newKey('recipe-packs', 'webp')
    files.push(photos[hash])
    await putBuffer(photos[hash], made)
  }
  return withTenant(req.tenantId, async tx => {
    await tx`SELECT 1 FROM recipe_packs WHERE id = ${packId} AND tenant_id = ${req.tenantId} FOR UPDATE`
    const d = await packDraft(tx, req.tenantId, await ownPack(tx, req.tenantId, packId))
    const before = await latestVersion(tx, req.tenantId, packId)
    if (d.stamp !== stamp || (before?.number ?? 0) !== (first.before?.number ?? 0)) throw MOVED()
    const number = (before?.number ?? 0) + 1
    await tx`
      INSERT INTO recipe_pack_versions (tenant_id, pack_id, number, content, photos, published_by)
      VALUES (${req.tenantId}, ${packId}, ${number}, ${tx.json(d.content)}, ${tx.json(photos)}, ${who(req)})`
    return { number }
  })
}

// ── The franchisee ────────────────────────────────────────────

/** Everything the page and a take go by, read once: the latest version against what this group has. */
async function compare(tx, tenantId, offer) {
  const { content } = offer
  const [all, items, merges, matches, takenRows] = [
    await loadRecipes(tx, tenantId), await loadCostItems(tx, tenantId), await itemMerges(tx, tenantId),
    await tx`SELECT item_key, item_id, yield_from, seen FROM recipe_pack_items WHERE tenant_id = ${tenantId}`,
    await tx`SELECT * FROM recipe_pack_taken WHERE tenant_id = ${tenantId}`,
  ]
  const merged = new Set(merges.map(m => m.from))
  const usable = [...items.values()].filter(i => i.is_active && !merged.has(i.id))
  const byId = new Map(usable.map(i => [i.id, i]))
  const saved = new Map(matches.map(m => [m.item_key, m]))
  const taken = new Map(takenRows.map(t => [t.recipe_key, t]))

  const itemState = new Map(content.items.map(p => {
    const row = saved.get(p.key)
    const had = row ? byId.get(nowItem(merges, row.item_id)) : null
    if (had && row.seen === itemSeen(p, had)) return [p.key, { state: 'ready', own: had, yield_from: row.yield_from }]
    if (had) return [p.key, { state: 'again', own: had, yield_from: null }]
    const sure = suggestItem(p, usable)
    return [p.key, { state: sure ? 'sure' : 'none', own: sure, yield_from: null }]
  }))

  const state = new Map()
  for (const r of content.recipes) {
    const now = recipeOf(content, r.key)
    const t = taken.get(r.key)
    const own = t?.recipe_id ? all.get(t.recipe_id) : null
    const changes = t ? packChanges(t.content, now) : []
    const s = !t ? 'new' : !own ? 'deleted' : !changes.length ? 'same' : new Date(t.published_at) >= new Date(offer.published_at) ? 'older' : 'changed'
    state.set(r.key, { r, now, t, own, changes, state: s })
  }
  return { content, all, items, merges, itemState, state, taken, byId }
}

const TAKEABLE = new Set(['new', 'deleted', 'changed'])
const needsOf = (c, key) => prepsUnder(c.content, key).filter(k => TAKEABLE.has(c.state.get(k).state))
const itemKeys = r => [...new Set(r.lines.map(l => l.item).filter(Boolean))]

/** What a take of this recipe goes by: another edit, match or version and it is asked again. */
const recipeStamp = (c, key) => {
  const x = c.state.get(key)
  return stampOf([x.now, x.own ? [writtenOf(x.own), x.own.name, x.own.status, x.own.is_active] : null,
    itemKeys(x.now).map(k => { const i = c.itemState.get(k); return [k, i.state, i.own?.id ?? null, i.yield_from ?? null] })])
}

const amount = l => l.qty + ' ' + l.unit
export async function offerView(tx, tenantId, offer) {
  const c = await compare(tx, tenantId, offer)
  const names = { items: new Map([...c.items].map(([id, i]) => [id, i.name])), recipes: new Map([...c.all].map(([id, r]) => [id, r.name])) }
  const used = new Map()
  for (const r of c.all.values()) for (const l of r.lines) if (l.sub_recipe_id) used.set(l.sub_recipe_id, new Set([...(used.get(l.sub_recipe_id) || []), r.name]))
  const allNames = [...c.all.values()].map(r => r.name)
  const recipes = c.content.recipes.map(r => {
    const x = c.state.get(r.key)
    const fresh = x.state === 'new' || x.state === 'deleted'
    const problems = []
    if (x.own && x.own.kind !== r.kind) problems.push(x.own.name + ' is a ' + (x.own.kind === 'prep' ? 'prep recipe' : 'dish') + ' with you and a ' + (r.kind === 'prep' ? 'prep recipe' : 'dish') + ' in the pack now: it can\'t be changed over')
    for (const l of x.now.lines.filter(y => y.item)) {
      const i = c.itemState.get(l.item)
      const p = i.state === 'ready' ? lineOnItem(l, c.content.items.find(y => y.key === l.item), i.own).problem : null
      if (p) problems.push(p)
    }
    const life = x.own && x.state === 'changed' && keptShelfLife(x.own.shelf_life_hours, r.shelf_life_hours) !== (r.shelf_life_hours ?? null)
      ? 'It keeps for ' + x.own.shelf_life_hours + ' hours with you and ' + (r.shelf_life_hours ?? 'an amount not said') + (r.shelf_life_hours ? ' in the pack: yours, the shorter, stays' : ' in the pack: yours stays') : null
    const named = fresh ? packedName(r.name, c.content.name, allNames) : null
    return {
      key: r.key, name: r.name, kind: r.kind, category: r.category, state: x.state,
      makes: r.kind === 'prep' ? { qty: r.yield_qty, unit: r.yield_unit, loss_pct: r.loss_pct } : { qty: r.portions, unit: 'portion', loss_pct: 0 },
      shelf_life_hours: r.shelf_life_hours, method: r.method, has_photo: !!r.photo,
      lines: x.now.lines.map(l => ({ name: l.name, amount: amount(l), note: l.note, yield_pct: l.yield_pct, prep: !!l.prep, item: l.item || null })),
      changes: x.state === 'changed' ? x.changes : [],
      yours: x.own ? ownChanges(x.t.written, x.own, names, id => nowItem(c.merges, id), id => c.items.get(id)?.yield_pct) : [],
      own: x.own ? { id: x.own.id, name: x.own.name, live: x.own.status === 'live' && x.own.is_active, version: x.t.version, pack: x.t.pack_name } : null,
      comes_as: named && named !== r.name ? named : null,
      used_by: x.own && x.state === 'changed' ? [...(used.get(x.own.id) || [])].sort() : [],
      needs: needsOf(c, r.key), waiting: itemKeys(r).filter(k => c.itemState.get(k).state !== 'ready'),
      shelf_life_note: life, problems: [...new Set(problems)], stamp: recipeStamp(c, r.key),
    }
  })
  const goneRows = [...c.taken.values()].filter(t => t.pack_key === offer.pack_key && t.recipe_id && !c.state.has(t.recipe_key))
  return {
    pack: { name: c.content.name, about: c.content.about, from: offer.from_name, version: offer.number, published_at: offer.published_at },
    items: c.content.items.map(p => {
      const i = c.itemState.get(p.key)
      return {
        key: p.key, stamp: stampOf(p), name: p.name, base_unit: p.base_unit, yield_pct: p.yield_pct, each_weight_g: p.each_weight_g, state: i.state, yield_from: i.yield_from,
        own: i.own ? { id: i.own.id, name: i.own.name } : null,
        used_in: c.content.recipes.filter(r => r.lines.some(l => l.item === p.key)).map(r => r.key),
      }
    }),
    recipes, gone: goneRows.map(t => ({ id: t.recipe_id, name: c.all.get(t.recipe_id)?.name })).filter(r => r.name),
  }
}

/** Which of this group's items each of the pack's is: each checked, and what differs must have been answered. */
export async function saveMatches(tx, tenantId, offer, matches) {
  const c = await compare(tx, tenantId, offer)
  const seenKeys = new Set()
  for (const m of matches) {
    const p = c.content.items.find(i => i.key === m.key)
    if (!p || seenKeys.has(m.key)) throw httpError(404, 'Item not in the pack')
    seenKeys.add(m.key)
    const own = c.byId.get(m.item_id)
    if (!own) throw httpError(404, 'Item not found')
    // Both sides as the person saw them: a match says these two are the same.
    if (m.stamp !== stampOf(p) || m.own_name !== own.name) throw httpError(409, (m.stamp !== stampOf(p) ? p.name + ' in the pack' : own.name) + ' has changed since you looked: check it again', { code: 'changed' })
    const { yields } = itemNotes(p, own)
    if (yields && !m.yield_from) throw httpError(422, own.name + ': say which usable part counts, yours (' + yields.mine + '%) or the pack\'s (' + yields.pack + '%)', { code: 'yield' })
    await tx`
      INSERT INTO recipe_pack_items (tenant_id, item_key, item_id, yield_from, seen)
      VALUES (${tenantId}, ${p.key}, ${own.id}, ${yields ? m.yield_from : null}, ${itemSeen(p, own)})
      ON CONFLICT (tenant_id, item_key) DO UPDATE SET item_id = EXCLUDED.item_id, yield_from = EXCLUDED.yield_from, seen = EXCLUDED.seen, updated_at = now()`
  }
}

/** Everything picked as it will be, checked together; throws naming every recipe in the way. */
async function plan(tx, tenantId, offer, b) {
  const c = await compare(tx, tenantId, offer)
  if (offer.number !== b.version) throw httpError(409, 'Version ' + offer.number + ' of the pack has come since you looked: read it again', { code: 'changed' })
  const picked = new Map(b.recipes.map(r => [r.key, r.stamp]))
  const blocked = []
  const block = (name, text) => blocked.push(name + ': ' + text)
  for (const [key, stamp] of picked) {
    const x = c.state.get(key)
    if (!x) throw httpError(404, 'Recipe not in the pack')
    if (!TAKEABLE.has(x.state)) throw httpError(422, x.r.name + ' has nothing new to take', { code: 'nothing' })
    if (recipeStamp(c, key) !== stamp) throw httpError(409, x.r.name + ' or one of its items has changed since you looked: read it again', { code: 'changed' })
    const missing = needsOf(c, key).filter(k => !picked.has(k))
    if (missing.length) block(x.r.name, 'comes with ' + missing.map(k => c.state.get(k).r.name).join(' and '))
    const waiting = itemKeys(x.r).filter(k => c.itemState.get(k).state !== 'ready')
    if (waiting.length) block(x.r.name, 'match ' + waiting.slice(0, 5).map(k => c.content.items.find(i => i.key === k).name).join(', ') + (waiting.length > 5 ? ' and ' + (waiting.length - 5) + ' more' : '') + ' first')
    if (x.own && x.own.kind !== x.r.kind) block(x.r.name, 'is a different kind of recipe in the pack now')
  }
  const refuse = () => { if (blocked.length) throw httpError(422, blocked.slice(0, 6).join('. ') + (blocked.length > 6 ? '. And ' + (blocked.length - 6) + ' more' : ''), { code: 'blocked', blocked }) }
  refuse()

  const ids = new Map([...c.state].map(([key, x]) => [key, x.own?.id ?? crypto.randomUUID()]))
  const names = [...c.all.values()].map(r => r.name)
  const writes = [...picked.keys()].map(key => {
    const { r, own, t } = c.state.get(key)
    const lines = r.lines.map(l => {
      const rest = { yield_pct: l.yield_pct, note: l.note }
      if (l.prep) return { item_id: null, sub_recipe_id: ids.get(l.prep), qty: l.qty, unit: l.unit, ...rest }
      const p = c.content.items.find(i => i.key === l.item)
      const m = c.itemState.get(l.item)
      const a = lineOnItem(l, p, m.own)
      if (a.problem) block(r.name, a.problem)
      else if (!(r4(a.qty) > 0)) block(r.name, 'too small an amount of ' + p.name)
      return { item_id: m.own.id, sub_recipe_id: null, qty: a.qty && r4(a.qty), unit: a.unit, ...rest, yield_pct: l.yield_pct ?? (m.yield_from === 'pack' ? p.yield_pct : null) }
    })
    const what = { yield_qty: r.yield_qty, yield_unit: r.yield_unit, portions: r.portions, loss_pct: r.loss_pct, method: r.method, lines }
    let body
    if (own) body = { ...own, ...what, shelf_life_hours: keptShelfLife(own.shelf_life_hours, r.shelf_life_hours) }
    else {
      const name = packedName(r.name, c.content.name, names)
      names.push(name)
      body = { ...DEFAULTS, ...what, name, kind: r.kind, category: r.category, shelf_life_hours: r.shelf_life_hours, status: b.live ? 'live' : 'draft' }
    }
    // The pack's picture, unless it is the one this recipe still shows. A pack without one leaves theirs.
    const photo = r.photo && !(own && t.content.photo === r.photo && own.photo_url && own.photo_url === t.written.photo_url) ? r.photo : null
    return { key, id: ids.get(key), own, body, photo, now: c.state.get(key).now }
  })
  refuse()

  // Every recipe as it will be, before any is checked: two that swap places aren't a loop on the way.
  const final = new Map(c.all)
  for (const w of writes) final.set(w.id, { ...(w.own || {}), ...recipeValues(w.body), id: w.id, variant_of: w.own?.variant_of ?? null, lines: w.body.lines.map((l, i) => ({ ...l, id: 'pack-' + i, sort_order: i })) })
  for (const w of writes) {
    try { await checkRecipe(tx, tenantId, w.id, w.body, final) } catch (err) {
      if (!err.statusCode || err.statusCode >= 500) throw err
      block(w.body.name, err.message)
    }
  }
  // Their own recipes over a changed prep: what they use of it must still have an amount.
  const changed = new Set(writes.map(w => w.id))
  for (const r of final.values()) {
    for (const l of r.lines.filter(y => y.sub_recipe_id && (changed.has(y.sub_recipe_id) || changed.has(r.id)))) {
      const { problem } = inRecipeUnit(l.qty, l.unit, final.get(l.sub_recipe_id))
      if (problem && (changed.has(r.id) || !inRecipeUnit(l.qty, l.unit, c.all.get(l.sub_recipe_id)).problem)) block(r.name, problem)
    }
  }
  refuse()
  return { c, writes }
}

async function bytesOf(key) {
  const chunks = []
  for await (const x of readStream(key)) chunks.push(x)
  return Buffer.concat(chunks)
}

export async function takeRecipes(req, link, offer, b) {
  const T = req.tenantId
  // Refused before any file is written.
  const wanted = await withTenant(T, async tx => (await plan(tx, T, offer, b)).writes.map(w => w.photo).filter(Boolean))
  const storage = getStorage()
  const files = new Map()
  const drop = () => Promise.allSettled([...files.values()].map(f => storage.delete(f.url)))
  try {
    const noPhoto = []
    for (const hash of new Set(wanted)) {
      const bytes = offer.photos?.[hash] ? await bytesOf(offer.photos[hash]).catch(() => null) : null
      if (!bytes) { noPhoto.push(hash); continue }
      files.set(hash, { ...await storage.put(T, 'media', 'webp', 'image/webp', bytes), hash: sha(bytes) })
    }
    const out = await withTenant(T, async tx => {
      await lockRecipes(tx, T)
      const { c, writes } = await plan(tx, T, offer, b)
      const old = writes.filter(w => w.own)
      const snap = await creepBefore(tx, T, { source: 'recipe', recipeIds: old.map(w => w.id) })
      const by = who(req)
      const label = (c.content.name + ', from ' + offer.from_name).slice(0, 400)
      for (const w of writes) {
        const f = w.photo && files.get(w.photo)
        if (f) {
          w.body.photo_url = f.url
          if (!f.kept) await tx`
            INSERT INTO media_items (tenant_id, scope, filename, url, storage_key, mimetype, bytes, hash)
            VALUES (${T}, 'recipes', ${w.body.name.slice(0, 240) + '.webp'}, ${f.url}, ${f.key}, 'image/webp', ${f.bytes}, ${f.hash})`
          f.kept = true
        }
        if (w.own) await tx`UPDATE recipes SET ${tx(recipeValues(w.body))}, pack_from = ${label}, updated_at = now() WHERE id = ${w.id} AND tenant_id = ${T}`
        else await tx`INSERT INTO recipes ${tx({ id: w.id, ...recipeValues(w.body), source: 'pack', pack_from: label, tenant_id: T, created_by: by })}`
      }
      for (const w of writes) { await writeLines(tx, T, w.id, w.body.lines); await followRecipe(tx, T, w.id) }
      // As the database holds them: what tells later whether somebody changed one.
      const stored = await loadRecipes(tx, T, writes.map(w => w.id))
      const nameOf = l => (l.item_id ? c.items.get(l.item_id)?.name : c.all.get(l.sub_recipe_id)?.name) || 'something since removed'
      for (const w of writes) {
        const was = w.own && { ...writtenOf(w.own), at: new Date().toISOString(), lines: w.own.lines.map(l => amount(l) + ' ' + nameOf(l) + (l.note ? ' (' + l.note + ')' : '')) }
        const row = {
          recipe_id: w.id, pack_key: offer.pack_key, pack_name: c.content.name, from_name: offer.from_name, version: offer.number, published_at: offer.published_at,
          content: tx.json(w.now), written: tx.json(writtenOf(stored.get(w.id))), replaced: was ? tx.json(was) : null, taken_by: by, taken_at: new Date(),
        }
        await tx`INSERT INTO recipe_pack_taken ${tx({ tenant_id: T, recipe_key: w.key, ...row })} ON CONFLICT (tenant_id, recipe_key) DO UPDATE SET ${tx(row)}`
      }
      // Once, after the last write. A take whose allergen checks can't be worked out isn't kept.
      let reopened = []
      if (old.length) {
        const ids = old.map(w => w.id)
        await priceChanged(tx, req, { before: snap, recipeIds: ids, itemIds: [...new Set(writes.flatMap(w => w.body.lines.map(l => l.item_id).filter(Boolean)))], source: 'recipe' })
        const checks = await allergensChanged(tx, req, { kind: 'recipe', recipeIds: ids })
        if (checks.failed) throw httpError(503, 'The allergen checks couldn\'t be worked out, so nothing was taken. Try again', { code: 'allergens' })
        reopened = await askAgain(tx, req, checks.worked, 'Recipes taken from ' + c.content.name + ', version ' + offer.number)
      }
      // Last thing before it is kept: is the link still there?
      if (!await liveLink(T, link.link_id)) throw httpError(404, 'This pack isn\'t shared with you any more', { code: 'ended' })
      return {
        taken: writes.map(w => ({ id: w.id, name: w.body.name, updated: !!w.own, draft: needsCheck(stored.get(w.id)) || stored.get(w.id).status === 'draft' })),
        reopened, no_photo: writes.filter(w => noPhoto.includes(w.photo)).map(w => w.body.name),
      }
    })
    // A picture nobody needed after all.
    await Promise.allSettled([...files.values()].filter(f => !f.kept).map(f => storage.delete(f.url)))
    return out
  } catch (err) {
    await drop()
    throw err
  }
}
