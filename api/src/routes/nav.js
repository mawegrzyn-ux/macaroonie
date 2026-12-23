// src/routes/nav.js
//
// Admin-configurable navigation. GET /api/me returns the *effective* tree
// for the caller's own role (see platform.js) — everything here is the
// designer's own CRUD surface, gated on the nav_designer module (owner
// only by default, see migration 091).
//
// The tree editor is an outline (indent/outdent/move-up/move-down)
// rather than free-form drag-and-drop reparenting — reorder() handles
// "move up/down among siblings", reparent() handles "indent" (become a
// child of the previous sibling) and "outdent" (become a sibling of the
// current parent), both from the frontend computing the right
// parent_id/index and calling the one endpoint that fits.
//
// Mounted at /api/nav (api/src/areas/shell.js). The tenant-wide Sidebar /
// Launcher switch (PATCH /style, tenants.nav_style, nav_items.show_in_launcher)
// went with Pepper-first step 2d (migration 274): the menu is the only menu.

import { z } from 'zod'
import { withTenant, sql } from '../config/db.js'
import { requireAuth, requirePermission } from '../middleware/auth.js'
import { ownRoleIds } from '../services/roles.js'
import { httpError } from '../middleware/error.js'
import { seedDefaultNav } from '../config/defaultNav.js'
import { NAV_DESCRIPTIONS, DESCRIPTION_MAX } from '../../../shared/navSearch.js'
import { ROUTE_CATALOG } from '../../../shared/nav/index.js'
import { sameOriginPath } from '../../../shared/links.js'

// Every route the admin portal actually has, so the designer can only
// point nav items at real pages — never an arbitrary URL. `module`, where
// set, is just a suggestion pre-fill; the admin can still leave it unset
// or pick a different one (e.g. to gate an item more/less strictly than
// its page's own default guard).
//
// Designers have their own entries (12 Nov 2026, migration 241): the kiosk
// designer, the kitchen flow designer, the screen board designer (with the
// playlists and walls), the receipt & ticket designer, the menu print
// designer, the website's page builder and the reservations widget each
// have a page of their own, so the menu search finds them by name.
//
// The list is built from each area's pages (shared/nav/<area>.js, gathered
// by shared/nav/index.js, 22 Nov 2026): a new page is a record in its area's
// file, with its search words and description (api/test/nav-default.test.mjs
// and shared/test/navPages.test.mjs check).
export { ROUTE_CATALOG }

// A very brief description of the entry (migration 241): what the page is
// for, in the group's own words. Empty = none of its own, and the page's
// standard description is used (navDescription() in shared/navSearch.js).
const Description = z.string().trim()
  .max(DESCRIPTION_MAX, 'Keep the description to ' + DESCRIPTION_MAX + ' characters')
  .nullable().optional()
  .transform(v => (v === undefined ? undefined : (v || null)))

// A link's page: a path of the admin's own (/rota). The designer offers only
// the route catalogue; a request sending anything else is refused, above all
// another site's address (https://..., //host or /\host, which the menu
// would follow off the site: sameOriginPath() in shared/links.js).
const Route = z.string().max(200)
  .refine(r => r.startsWith('/') && sameOriginPath(r, 'https://office.invalid') !== null,
    { message: 'A menu link must be a page of the app, such as /rota' })
  .nullable().optional()

const NavItemBody = z.object({
  parent_id:          z.string().uuid().nullable().optional(),
  kind:               z.enum(['section', 'link']).default('link'),
  label:              z.string().min(1).max(100),
  description:        Description,
  icon:               z.string().max(60).nullable().optional(),
  route:              Route,
  module:             z.string().max(60).nullable().optional(),
  hidden_role_ids:    z.array(z.string().uuid()).optional(),
  sort_order:         z.number().int().optional(),
}).refine(b => b.kind === 'section' || !!b.route, { message: 'route is required for a link item' })

// Where it sits is PATCH /items/:id/reparent's alone, which checks it.
const NavItemPatch = z.object({
  label:              z.string().min(1).max(100).optional(),
  description:        Description,
  icon:               z.string().max(60).nullable().optional(),
  route:              Route,
  module:             z.string().max(60).nullable().optional(),
  hidden_role_ids:    z.array(z.string().uuid()).optional(),
  is_active:          z.boolean().optional(),
})

export default async function navRoutes(app) {
  app.addHook('preHandler', requireAuth)

  // Each page with its standard description, which an entry uses until the
  // group writes its own.
  app.get('/route-catalog', { preHandler: requirePermission('nav_designer', 'view') }, async () =>
    ROUTE_CATALOG.map(r => ({ ...r, description: NAV_DESCRIPTIONS[r.route] || '' })))

  app.get('/items', { preHandler: requirePermission('nav_designer', 'view') }, async (req) => {
    return withTenant(req.tenantId, tx => tx`
      SELECT * FROM nav_items WHERE tenant_id = ${req.tenantId} AND is_active = true
       ORDER BY parent_id NULLS FIRST, sort_order
    `)
  })

  app.post('/items', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    const body = NavItemBody.parse(req.body)

    return withTenant(req.tenantId, async tx => {
      if (body.parent_id) {
        const [parent] = await tx`SELECT id FROM nav_items WHERE id = ${body.parent_id} AND tenant_id = ${req.tenantId}`
        if (!parent) throw httpError(404, 'Parent nav item not found')
      }
      body.hidden_role_ids = await ownRoleIds(tx, req.tenantId, body.hidden_role_ids)
      // New items land at the end of their sibling list.
      const [{ max_sort }] = await tx`
        SELECT COALESCE(MAX(sort_order), -1) AS max_sort FROM nav_items
         WHERE tenant_id = ${req.tenantId} AND parent_id IS NOT DISTINCT FROM ${body.parent_id ?? null}
      `
      const [row] = await tx`
        INSERT INTO nav_items (tenant_id, parent_id, kind, label, description, icon, route, module, hidden_role_ids, sort_order)
        VALUES (${req.tenantId}, ${body.parent_id ?? null}, ${body.kind}, ${body.label}, ${body.description ?? null}, ${body.icon ?? null},
                ${body.kind === 'section' ? null : body.route}, ${body.module ?? null},
                ${body.hidden_role_ids ?? []}, ${max_sort + 1})
        RETURNING *
      `
      return row
    })
  })

  app.patch('/items/reorder', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    const { parent_id, ids } = z.object({
      parent_id: z.string().uuid().nullable(),
      ids: z.array(z.string().uuid()).min(1),
    }).parse(req.body)

    await withTenant(req.tenantId, async tx => {
      const owned = await tx`
        SELECT id FROM nav_items
         WHERE id = ANY(${ids}::uuid[]) AND tenant_id = ${req.tenantId}
           AND parent_id IS NOT DISTINCT FROM ${parent_id}
      `
      if (owned.length !== ids.length) throw httpError(404, 'One or more nav items not found under that parent')
      for (let i = 0; i < ids.length; i++) {
        await tx`UPDATE nav_items SET sort_order = ${i}, updated_at = now() WHERE id = ${ids[i]} AND tenant_id = ${req.tenantId}`
      }
    })
    return { ok: true }
  })

  // Move an item to a new parent at a specific position among that
  // parent's children — used for indent (new parent = previous sibling)
  // and outdent (new parent = current grandparent). Re-sequences both the
  // source and destination sibling lists so sort_order stays gap-free.
  app.patch('/items/:id/reparent', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    const { parent_id, index } = z.object({
      parent_id: z.string().uuid().nullable(),
      index: z.number().int().min(0),
    }).parse(req.body)

    await withTenant(req.tenantId, async tx => {
      const [item] = await tx`SELECT * FROM nav_items WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}`
      if (!item) throw httpError(404, 'Nav item not found')
      if (parent_id) {
        if (parent_id === item.id) throw httpError(400, 'An item cannot be its own parent')
        const [parent] = await tx`SELECT id, kind FROM nav_items WHERE id = ${parent_id} AND tenant_id = ${req.tenantId}`
        if (!parent) throw httpError(404, 'Parent nav item not found')
        // Under one of its own: the whole branch would hang from itself and leave the menu.
        const [loop] = await tx`
          WITH RECURSIVE up AS (
            SELECT id, parent_id FROM nav_items WHERE id = ${parent_id} AND tenant_id = ${req.tenantId}
            UNION
            SELECT n.id, n.parent_id FROM nav_items n JOIN up ON n.id = up.parent_id WHERE n.tenant_id = ${req.tenantId}
          ) SELECT 1 AS yes FROM up WHERE id = ${item.id}`
        if (loop) throw httpError(400, 'A section can\'t go inside one of its own')
      }

      const oldParentId = item.parent_id
      const oldSiblings = (await tx`
        SELECT id FROM nav_items WHERE tenant_id = ${req.tenantId}
         AND parent_id IS NOT DISTINCT FROM ${oldParentId} AND id != ${item.id}
         ORDER BY sort_order
      `).map(r => r.id)

      const newSiblings = oldParentId === parent_id
        ? oldSiblings
        : (await tx`
            SELECT id FROM nav_items WHERE tenant_id = ${req.tenantId}
             AND parent_id IS NOT DISTINCT FROM ${parent_id}
             ORDER BY sort_order
          `).map(r => r.id)

      const insertAt = Math.min(index, newSiblings.length)
      newSiblings.splice(insertAt, 0, item.id)

      await tx`UPDATE nav_items SET parent_id = ${parent_id}, updated_at = now() WHERE id = ${item.id} AND tenant_id = ${req.tenantId}`
      for (let i = 0; i < newSiblings.length; i++) {
        await tx`UPDATE nav_items SET sort_order = ${i}, updated_at = now() WHERE id = ${newSiblings[i]} AND tenant_id = ${req.tenantId}`
      }
      if (oldParentId !== parent_id) {
        for (let i = 0; i < oldSiblings.length; i++) {
          await tx`UPDATE nav_items SET sort_order = ${i}, updated_at = now() WHERE id = ${oldSiblings[i]} AND tenant_id = ${req.tenantId}`
        }
      }
    })
    return { ok: true }
  })

  app.patch('/items/:id', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    const body = NavItemPatch.parse(req.body)
    const fields = Object.keys(body).filter(k => body[k] !== undefined)
    if (!fields.length) throw httpError(400, 'No fields to update')

    return withTenant(req.tenantId, async tx => {
      if (body.hidden_role_ids) body.hidden_role_ids = await ownRoleIds(tx, req.tenantId, body.hidden_role_ids)
      const [row] = await tx`
        UPDATE nav_items
           SET ${tx(Object.fromEntries(fields.map(k => [k, body[k]])), ...fields)}
         WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId}
         RETURNING *
      `
      if (!row) throw httpError(404, 'Nav item not found')
      return row
    })
  })

  app.delete('/items/:id', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    const [row] = await withTenant(req.tenantId, tx => tx`
      DELETE FROM nav_items WHERE id = ${req.params.id} AND tenant_id = ${req.tenantId} RETURNING id
    `)
    if (!row) throw httpError(404, 'Nav item not found')
    return { ok: true }
  })

  app.post('/reset', { preHandler: requirePermission('nav_designer', 'manage') }, async (req) => {
    await withTenant(req.tenantId, async tx => {
      await tx`DELETE FROM nav_items WHERE tenant_id = ${req.tenantId}`
      await seedDefaultNav(tx, req.tenantId)
    })
    return { ok: true }
  })
}
