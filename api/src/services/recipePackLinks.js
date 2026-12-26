// src/services/recipePackLinks.js
//
// The wall between two groups for recipe packs (inventory.franchisor-recipes,
// migration 421; docs/INVENTORY.md 5.7). Every query here that crosses it runs
// in system mode and is held to a link the taking group accepted, between two
// groups that are both active and neither for practice. Nothing else in the
// feature uses system mode: keep it so.
//
//   packKey(id)               what a pack, recipe or item of one group is called outside it (one way)
//   newCode(), codeHash(code)
//   liveLinks(takerId)        [{ link_id, pack_id, from_tenant, from_name, accepted_at }]
//   liveLink(takerId, linkId) one of those, or null: an unknown, unaccepted, ended or another group's link alike
//   offerByCode(takerId, code) the same shape for a code not used yet, or null
//   acceptCode(takerId, code) the link id, or null (nothing was accepted), or 'has' (they get this pack already)
//   endLink(takerId, linkId)  whether it ended just now
//   readOffer(link)           { pack_key, from_name, number, published_at, content, photos } the latest
//                             version's kept copy, checked and cleaned, or null
//
// link_id is the one id both sides have. from_tenant and pack_id never leave the API.

import crypto from 'node:crypto'
import { z } from 'zod'
import { systemSql, withTenant } from '../config/db.js'
import { cleanText, PACK_MAX_RECIPES } from '../../../shared/recipePacks.js'
import { YIELD_UNITS } from '../../../shared/costing.js'

export const packKey = id => crypto.createHash('sha256').update('recipe-pack:' + String(id).toLowerCase()).digest('hex').slice(0, 32)

// 32 letters and figures nobody mixes up: 16 of them are 80 bits.
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
export function newCode() {
  const s = [...crypto.randomBytes(16)].map(b => ALPHABET[b % 32]).join('')
  return s.match(/.{4}/g).join('-')
}
export const codeHash = code => crypto.createHash('sha256').update('recipe-pack-code:' + String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '')).digest('hex')

/** Both groups open, neither for practice: `them` is the franchisor. */
const bothOpen = takerId => systemSql`
  them.is_active AND NOT them.is_practice
  AND EXISTS (SELECT 1 FROM tenants us WHERE us.id = ${takerId} AND us.is_active AND NOT us.is_practice)`

const live = (takerId, linkId = null) => systemSql`
  SELECT l.id AS link_id, l.pack_id, l.tenant_id AS from_tenant, them.name AS from_name, l.accepted_at
    FROM recipe_pack_links l JOIN tenants them ON them.id = l.tenant_id
   WHERE l.taker_tenant_id = ${takerId} AND l.accepted_at IS NOT NULL AND l.ended_at IS NULL
     AND ${bothOpen(takerId)} ${linkId ? systemSql`AND l.id = ${linkId}` : systemSql``}
   ORDER BY l.accepted_at, l.id`

const usable = (takerId, code) => systemSql`
  l.code_hash = ${codeHash(code)} AND l.taker_tenant_id IS NULL AND l.ended_at IS NULL
  AND l.code_expires_at > now() AND l.tenant_id <> ${takerId} AND ${bothOpen(takerId)}`

export const liveLinks = takerId => live(takerId)

export async function liveLink(takerId, linkId) {
  const [l] = await live(takerId, linkId)
  return l || null
}

export async function offerByCode(takerId, code) {
  const [l] = await systemSql`
    SELECT l.id AS link_id, l.pack_id, l.tenant_id AS from_tenant, them.name AS from_name
      FROM recipe_pack_links l JOIN tenants them ON them.id = l.tenant_id WHERE ${usable(takerId, code)}`
  return l || null
}

/** One update that must change one row: two groups with the same code can't both have it. */
export async function acceptCode(takerId, code) {
  try {
    const [l] = await systemSql`
      UPDATE recipe_pack_links l SET taker_tenant_id = ${takerId}, accepted_at = now(),
             taker_name = (SELECT name FROM tenants WHERE id = ${takerId})
        FROM tenants them WHERE them.id = l.tenant_id AND ${usable(takerId, code)}
      RETURNING l.id`
    return l?.id ?? null
  } catch (err) {
    if (err.code === '23505' && err.constraint_name === 'recipe_pack_links_live') return 'has'
    throw err
  }
}

export async function endLink(takerId, linkId) {
  const rows = await systemSql`
    UPDATE recipe_pack_links SET ended_at = now(), ended_by = 'them'
     WHERE id = ${linkId} AND taker_tenant_id = ${takerId} AND ended_at IS NULL RETURNING id`
  return rows.length === 1
}

// ── The kept copy, checked again on this side ─────────────────

const text = max => z.string().max(max).transform(v => cleanText(v)).refine(v => v, 'Empty')
const maybe = (max, lines = false) => z.string().max(max).nullable().transform(v => cleanText(v, { lines }))
const Key = z.string().regex(/^[0-9a-f]{32}$/)
const Hash = z.string().regex(/^[0-9a-f]{64}$/)
const Qty = z.number().positive().max(10000000)
const PackLine = z.object({
  item: Key.optional(), prep: Key.optional(), qty: Qty, unit: text(30), base_qty: z.number().positive().nullable(),
  yield_pct: z.number().min(1).max(100).nullable(), note: maybe(500),
}).strict().refine(l => !!l.item !== !!l.prep && (!l.item || l.base_qty != null), 'Not a line')
const PackRecipe = z.object({
  key: Key, name: text(200), kind: z.enum(['dish', 'prep']), category: maybe(100),
  yield_qty: Qty.nullable(), yield_unit: z.enum(YIELD_UNITS).nullable(), portions: z.number().positive().max(100000).nullable(),
  loss_pct: z.number().min(0).max(99.99), shelf_life_hours: z.number().int().min(1).max(8760).nullable(),
  method: maybe(20000, true), photo: Hash.nullable(), lines: z.array(PackLine).min(1).max(200),
}).strict()
const PackItem = z.object({
  key: Key, name: text(200), base_unit: z.enum(['g', 'ml', 'each']), yield_pct: z.number().min(1).max(100), each_weight_g: z.number().positive().nullable(),
}).strict()
export const PackContent = z.object({
  name: text(100), about: maybe(1000, true), recipes: z.array(PackRecipe).min(1).max(PACK_MAX_RECIPES), items: z.array(PackItem).max(5000),
}).strict().superRefine((c, ctx) => {
  const items = new Set(c.items.map(i => i.key)), preps = new Set(c.recipes.filter(r => r.kind === 'prep').map(r => r.key))
  for (const r of c.recipes) for (const l of r.lines) if (l.item ? !items.has(l.item) : !preps.has(l.prep)) ctx.addIssue({ code: 'custom', message: 'A line names nothing in the pack' })
})

export async function readOffer(link) {
  const [v] = await withTenant(link.from_tenant, tx => tx`
    SELECT number, published_at, content, photos FROM recipe_pack_versions
     WHERE pack_id = ${link.pack_id} AND tenant_id = ${link.from_tenant} ORDER BY number DESC LIMIT 1`)
  if (!v) return null
  return { pack_key: packKey(link.pack_id), from_name: cleanText(link.from_name) || 'Another group', number: v.number, published_at: v.published_at, content: PackContent.parse(v.content), photos: v.photos }
}
