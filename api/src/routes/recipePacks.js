// src/routes/recipePacks.js
//
// Recipe packs from a franchisor to its franchisees (inventory.franchisor-recipes,
// migration 422; docs/INVENTORY.md 5.7 is the rule), mounted at /api/recipe-packs.
//
//   GET    /                      this group's packs, and the packs it gets from others
//   POST   /                      { name, about, recipe_ids } a pack (owner or admin)
//   GET    /:packId               one of its own: what a publish would send, what stands in the
//                                 way, what to read first, its versions and who gets it
//   PUT    /:packId               the whole pack: name, about, recipe_ids
//   DELETE /:packId               refused while anyone gets it
//   POST   /:packId/publish       { stamp, read } the next version, as shown
//   POST   /:packId/links         { label } a code for one group, told once
//   POST   /links/:packLinkId/end the franchisor's end of it (a code not used yet: gone)
//
//   POST   /code                  { code } who it is from, before accepting
//   POST   /accept                { code }
//   GET    /from/:packLinkId      the latest version against this group's recipes and items
//   PUT    /from/:packLinkId/items { matches: [{ key, stamp, item_id, own_name, yield_from }] }
//   POST   /from/:packLinkId/take { version, live, recipes: [{ key, stamp }] }
//   POST   /from/:packLinkId/end  the franchisee's end of it
//
// Reading needs Recipes View; matching and taking Recipes Manage; everything about
// sharing an owner or admin with it. A code is only ever in a body, never an address
// (addresses are logged). Nobody limited to certain venues (venueAccess/recipes.js).

import { z } from 'zod'
import { withTenant } from '../config/db.js'
import { requireAuth, requirePermission, permissionLevels, hasRole } from '../middleware/auth.js'
import { permissionAtLeast } from '../config/modules.js'
import { httpError } from '../middleware/error.js'
import { isPracticeGroup } from '../services/practice.js'
import { marksUsageOnChange } from '../services/stockUsageSvc.js'
import { firesCostAlerts } from '../services/priceCreepSvc.js'
import { acceptCode, codeHash, endLink, liveLink, liveLinks, newCode, offerByCode, readOffer } from '../services/recipePackLinks.js'
import { draftChanges, latestVersion, offerView, ownPack, packDraft, publishPack, samePack, saveMatches, takeRecipes } from '../services/recipePackSvc.js'
import { CODE_DAYS, PACK_MAX_RECIPES } from '../../../shared/recipePacks.js'

const uuid = z.string().uuid()
const Key = z.string().regex(/^[0-9a-f]{32}$/)
const PackBody = z.object({
  name: z.string().trim().min(1).max(100),
  about: z.string().trim().max(1000).nullable().transform(v => v || null),
  recipe_ids: z.array(uuid).max(PACK_MAX_RECIPES).transform(l => [...new Set(l)]),
}).strict()
const PublishBody = z.object({ stamp: Key, read: z.boolean() }).strict()
const LinkBody = z.object({ label: z.string().trim().min(1).max(100) }).strict()
const CodeBody = z.object({ code: z.string().trim().min(1).max(60) }).strict()
const MatchBody = z.object({
  matches: z.array(z.object({ key: Key, stamp: Key, item_id: uuid, own_name: z.string().max(200), yield_from: z.enum(['pack', 'mine']).nullable() }).strict()).min(1).max(5000),
}).strict()
const TakeBody = z.object({
  version: z.number().int().positive(), live: z.boolean(),
  recipes: z.array(z.object({ key: Key, stamp: Key }).strict()).min(1).max(PACK_MAX_RECIPES),
}).strict()

const canView = requirePermission('recipes', 'view')
const canManage = requirePermission('recipes', 'manage')
const NO_CODE = () => httpError(404, 'That code doesn\'t work. It may be mistyped, used already or too old: ask whoever sent it for a new one', { code: 'pack_code' })
const NOT_SHARED = () => httpError(404, 'This pack isn\'t shared with you', { code: 'ended' })
const LIMIT = { rateLimit: { max: 10, timeWindow: '1 minute' } }

/**
 * Sharing is a group's own decision: an owner or admin of it. A platform admin
 * passes every role check, so one who has no such login in the group is refused.
 */
async function canShare(req, reply) {
  if (!hasRole(req, 'owner', 'admin')) return reply.code(403).send({ error: 'Only an owner or admin can share recipe packs or get them' })
  if (req.isPlatformAdmin) {
    const [own] = await withTenant(req.tenantId, tx => tx`
      SELECT 1 FROM users WHERE tenant_id = ${req.tenantId} AND auth0_user_id = ${req.user.sub} AND is_active AND role IN ('owner', 'admin')`)
    if (!own) return reply.code(403).send({ error: 'One of this group\'s own owners or admins has to do this' })
  }
  if (await isPracticeGroup(req.tenantId)) return reply.code(422).send({ error: 'A practice group neither shares recipe packs nor gets them', code: 'practice' })
}
const SHARE = { preHandler: [canManage, canShare] }

async function writeRecipes(tx, tenantId, packId, ids) {
  const found = ids.length ? await tx`SELECT id FROM recipes WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])` : []
  if (found.length !== ids.length) throw httpError(404, 'Recipe not found')
  await tx`DELETE FROM recipe_pack_recipes WHERE pack_id = ${packId} AND tenant_id = ${tenantId}`
  if (ids.length) await tx`INSERT INTO recipe_pack_recipes ${tx(ids.map(recipe_id => ({ pack_id: packId, tenant_id: tenantId, recipe_id })))}`
}

/** The link and its latest version, or the one answer for every link that isn't this group's now. */
async function theirs(req) {
  if (!uuid.safeParse(req.params.packLinkId).success) throw NOT_SHARED()
  const link = await liveLink(req.tenantId, req.params.packLinkId)
  const offer = link && await readOffer(link)
  if (!offer) throw NOT_SHARED()
  return { link, offer }
}

export default async function recipePackRoutes(app) {
  app.addHook('preHandler', requireAuth)
  // Taking is a recipe save: its price alerts and allergen checks tell the rules, and usage is worked out again.
  firesCostAlerts(app)
  marksUsageOnChange(app, { only: ['POST /from/:packLinkId/take'] })

  app.get('/', { preHandler: canView }, async req => {
    const lv = await permissionLevels(req, ['recipes', 'purchasing_setup'])
    const can = {
      share: hasRole(req, 'owner', 'admin') && permissionAtLeast(lv.recipes, 'manage'), take: permissionAtLeast(lv.recipes, 'manage'),
      add_items: permissionAtLeast(lv.purchasing_setup, 'manage'), practice: await isPracticeGroup(req.tenantId),
    }
    const links = await liveLinks(req.tenantId)
    const offers = []
    for (const link of links) { const o = await readOffer(link); if (o) offers.push({ link, o }) }
    return withTenant(req.tenantId, async tx => {
      const packs = await tx`
        SELECT p.id, p.name, (SELECT count(*) FROM recipe_pack_recipes r WHERE r.pack_id = p.id)::int AS recipes,
               (SELECT max(number) FROM recipe_pack_versions v WHERE v.pack_id = p.id) AS version,
               (SELECT count(*) FROM recipe_pack_links l WHERE l.pack_id = p.id AND l.accepted_at IS NOT NULL AND l.ended_at IS NULL)::int AS groups
          FROM recipe_packs p WHERE p.tenant_id = ${req.tenantId} ORDER BY lower(p.name), p.id`
      const from = []
      for (const { link, o } of offers) {
        const v = await offerView(tx, req.tenantId, o)
        const n = s => v.recipes.filter(r => r.state === s).length
        from.push({ link_id: link.link_id, name: v.pack.name, from: v.pack.from, version: v.pack.version, published_at: v.pack.published_at, recipes: v.recipes.length, new: n('new'), changed: n('changed'), taken: v.recipes.filter(r => r.own).length })
      }
      // Packs no longer shared: only what this group itself kept of them.
      const past = await tx`
        SELECT t.pack_key, max(t.pack_name) AS name, max(t.from_name) AS "from", count(*)::int AS recipes
          FROM recipe_pack_taken t WHERE t.tenant_id = ${req.tenantId} AND t.recipe_id IS NOT NULL AND NOT (t.pack_key = ANY(${offers.map(x => x.o.pack_key)}))
         GROUP BY t.pack_key ORDER BY 2, 1`
      return { packs, from, past: past.map(({ pack_key: _k, ...p }) => p), can }
    })
  })

  // ── The franchisor ──────────────────────────────────────────

  app.post('/', SHARE, async (req, reply) => {
    const b = PackBody.parse(req.body || {})
    const row = await withTenant(req.tenantId, async tx => {
      const [p] = await tx`INSERT INTO recipe_packs (tenant_id, name, about, created_by) VALUES (${req.tenantId}, ${b.name}, ${b.about}, ${req.user?.email ?? null}) RETURNING id, name`
      await writeRecipes(tx, req.tenantId, p.id, b.recipe_ids)
      return p
    })
    return reply.code(201).send(row)
  })

  app.get('/:packId', { preHandler: canView }, async req => {
    const share = hasRole(req, 'owner', 'admin')
    return withTenant(req.tenantId, async tx => {
      const p = await ownPack(tx, req.tenantId, req.params.packId)
      const d = await packDraft(tx, req.tenantId, p)
      const last = await latestVersion(tx, req.tenantId, p.id)
      const versions = await tx`
        SELECT number, published_at, jsonb_array_length(content->'recipes') AS recipes FROM recipe_pack_versions
         WHERE tenant_id = ${req.tenantId} AND pack_id = ${p.id} ORDER BY number DESC LIMIT 50`
      // The name a group had when it accepted, never one it takes later.
      const links = share ? await tx`
        SELECT l.id, l.label, l.code_expires_at, l.accepted_at, l.ended_at, l.ended_by, l.taker_name AS "group"
          FROM recipe_pack_links l
         WHERE l.tenant_id = ${req.tenantId} AND l.pack_id = ${p.id} ORDER BY l.created_at, l.id` : []
      return {
        id: p.id, name: p.name, about: p.about, recipe_ids: d.picked, recipes: d.recipes, problems: d.problems, flags: d.flags, stamp: d.stamp,
        goes: d.content && {
          name: d.content.name, about: d.content.about, items: d.content.items.map(({ key: _k, ...i }) => i),
          recipes: d.content.recipes.map(r => ({
            name: r.name, kind: r.kind, category: r.category, method: r.method, has_photo: !!r.photo, shelf_life_hours: r.shelf_life_hours,
            makes: r.kind === 'prep' ? { qty: r.yield_qty, unit: r.yield_unit, loss_pct: r.loss_pct } : { qty: r.portions, unit: 'portion', loss_pct: 0 },
            lines: r.lines.map(l => ({ amount: l.qty + ' ' + l.unit, name: (l.item ? d.content.items : d.content.recipes).find(x => x.key === (l.item || l.prep)).name, note: l.note, yield_pct: l.yield_pct, prep: !!l.prep })),
          })),
        },
        changes: draftChanges(last?.content, d.content), changed: !samePack(last?.content, d.content), versions, links,
      }
    })
  })

  app.put('/:packId', SHARE, async req => {
    const b = PackBody.parse(req.body || {})
    return withTenant(req.tenantId, async tx => {
      const p = await ownPack(tx, req.tenantId, req.params.packId)
      await tx`UPDATE recipe_packs SET name = ${b.name}, about = ${b.about}, updated_at = now() WHERE id = ${p.id} AND tenant_id = ${req.tenantId}`
      await writeRecipes(tx, req.tenantId, p.id, b.recipe_ids)
      return { id: p.id, name: b.name }
    })
  })

  app.delete('/:packId', SHARE, async req => withTenant(req.tenantId, async tx => {
    const p = await ownPack(tx, req.tenantId, req.params.packId)
    await tx`SELECT 1 FROM recipe_packs WHERE id = ${p.id} FOR UPDATE`
    const [used] = await tx`SELECT count(*)::int AS n FROM recipe_pack_links WHERE tenant_id = ${req.tenantId} AND pack_id = ${p.id} AND accepted_at IS NOT NULL AND ended_at IS NULL`
    if (used.n) throw httpError(409, used.n + (used.n === 1 ? ' group gets' : ' groups get') + ' this pack: stop sharing it with ' + (used.n === 1 ? 'it' : 'them') + ' first', { code: 'shared' })
    await tx`DELETE FROM recipe_packs WHERE id = ${p.id} AND tenant_id = ${req.tenantId}`
    return { deleted: true }
  }))

  app.post('/:packId/publish', SHARE, async req => {
    const b = PublishBody.parse(req.body || {})
    return publishPack(req, req.params.packId, b)
  })

  app.post('/:packId/links', SHARE, async (req, reply) => {
    const b = LinkBody.parse(req.body || {})
    const code = newCode()
    const row = await withTenant(req.tenantId, async tx => {
      const p = await ownPack(tx, req.tenantId, req.params.packId)
      if (!await latestVersion(tx, req.tenantId, p.id)) throw httpError(422, 'Publish the pack first: there is nothing to share yet', { code: 'unpublished' })
      const [l] = await tx`
        INSERT INTO recipe_pack_links (tenant_id, pack_id, label, code_hash, code_expires_at)
        VALUES (${req.tenantId}, ${p.id}, ${b.label}, ${codeHash(code)}, now() + make_interval(days => ${CODE_DAYS})) RETURNING id, label, code_expires_at`
      return l
    })
    return reply.code(201).send({ ...row, code })
  })

  app.post('/links/:packLinkId/end', SHARE, async req => withTenant(req.tenantId, async tx => {
    // A code nobody used goes; one that was used says when it ended. Both in one statement each, so a code used this moment ends.
    const gone = await tx`DELETE FROM recipe_pack_links WHERE id = ${req.params.packLinkId} AND tenant_id = ${req.tenantId} AND accepted_at IS NULL RETURNING id`
    if (gone.length) return { ended: true }
    const [l] = await tx`
      UPDATE recipe_pack_links SET ended_at = COALESCE(ended_at, now()), ended_by = COALESCE(ended_by, 'us')
       WHERE id = ${req.params.packLinkId} AND tenant_id = ${req.tenantId} RETURNING id`
    if (!l) throw httpError(404, 'Link not found')
    return { ended: true }
  }))

  // ── The franchisee ──────────────────────────────────────────

  app.post('/code', { ...SHARE, config: LIMIT }, async req => {
    const { code } = CodeBody.parse(req.body || {})
    const link = await offerByCode(req.tenantId, code)
    const offer = link && await readOffer(link)
    if (!offer) throw NO_CODE()
    return { from: offer.from_name, name: offer.content.name, about: offer.content.about, recipes: offer.content.recipes.length, version: offer.number }
  })

  app.post('/accept', { ...SHARE, config: LIMIT }, async req => {
    const { code } = CodeBody.parse(req.body || {})
    const id = await acceptCode(req.tenantId, code)
    if (id === 'has') throw httpError(409, 'You get this pack already. The code wasn\'t used', { code: 'has' })
    if (!id) throw NO_CODE()
    return { link_id: id }
  })

  app.get('/from/:packLinkId', { preHandler: canView }, async req => {
    const { link, offer } = await theirs(req)
    return withTenant(req.tenantId, async tx => ({ link_id: link.link_id, accepted_at: link.accepted_at, ...await offerView(tx, req.tenantId, offer) }))
  })

  app.put('/from/:packLinkId/items', { preHandler: canManage }, async req => {
    const b = MatchBody.parse(req.body || {})
    const { link, offer } = await theirs(req)
    return withTenant(req.tenantId, async tx => {
      await saveMatches(tx, req.tenantId, offer, b.matches)
      return { link_id: link.link_id, accepted_at: link.accepted_at, ...await offerView(tx, req.tenantId, offer) }
    })
  })

  app.post('/from/:packLinkId/take', { preHandler: canManage }, async req => {
    const b = TakeBody.parse(req.body || {})
    const { link, offer } = await theirs(req)
    return takeRecipes(req, link, offer, b)
  })

  app.post('/from/:packLinkId/end', SHARE, async req => {
    if (!uuid.safeParse(req.params.packLinkId).success || !await endLink(req.tenantId, req.params.packLinkId)) throw NOT_SHARED()
    return { ended: true }
  })
}
