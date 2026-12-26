// src/routes/platform.js
//
// Platform admin routes + /api/me endpoint.
// Mounted at /api (api/src/areas/core.js; mixed prefixes).
//
//   GET  /api/me                          — current user info + available tenants
//   GET  /api/platform/tenants            — list all tenants (platform admin)
//   POST /api/platform/tenants            — create tenant (platform admin)
//   PATCH /api/platform/tenants/:id       — update tenant (platform admin)
//   PUT  /api/platform/tenants/:id/stripe-mode — { mode: connect | own }: how the group takes card payments (migration 332)
//   GET  /api/platform/tenants/:id/stats  — tenant stats (platform admin)
//   GET  /api/platform/interest           — register-interest forms (platform admin, migration 138)
//   PATCH /api/platform/interest/:id      — { status?, notes? }
//   DELETE /api/platform/interest/:id
//   GET    /api/platform/weather-key  — whether an Open-Meteo key is saved (its last four), 22 Nov 2026
//   PUT    /api/platform/weather-key  — { api_key } checked with Open-Meteo, then saved sealed
//   DELETE /api/platform/weather-key  — back to Open-Meteo's free (non-commercial) API
//   GET    /api/platform/status       — whether the platform is up, in full (platform admin):
//                                       database, Redis, processes, jobs, machine (services/platformStatus.js)
//   GET    /api/status/light          — { state: up | degraded | down, checked_at }: the one
//                                       light on a venue's Tech board (anyone signed in)

import { mostFor } from '../venueAccess/modules.js'
import { z } from 'zod'
import { groupWordFor } from '../services/menuReleases.js'
import { renameMenusLinks } from '../../../shared/catalogue.js'
import { sql, withTenant, systemSql } from '../config/db.js'
import { requireAuth, requirePlatformAdmin, platformAdminInPerson } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import {
  isConfigured as auth0IsConfigured,
  provisionTenantOrg,
} from '../services/auth0MgmtSvc.js'
import { MODULES, MODULE_KEYS, resolvePermission, seedBuiltinRoles } from '../config/modules.js'
import { listMemberships } from '../services/membershipSvc.js'
import { navItemVisible, buildNavTree, pruneNavTree } from '../services/navTree.js'
import { TILE_MODULE } from './dashboardTiles.js'
import { seedDefaultNav } from '../config/defaultNav.js'
import { seedDefaultDashboardTiles } from '../config/defaultDashboardTiles.js'
import { ensureStandardAllergens } from '../services/menuSeeds.js'
import { ensureTaxDefaults } from '../services/taxSvc.js'
import { seedPosDefaults } from '../services/posSvc.js'
import { seedInventoryCategories } from '../services/purchasingSvc.js'
import { BRAND_DEFAULTS, themeColours } from '../services/themeColours.js'
import { weatherKeyInfo, checkWeatherKey, saveWeatherKey, removeWeatherKey } from '../services/weatherKey.js'
import { platformStatus, lightStatus } from '../services/platformStatus.js'
import { practiceSources, copyToPractice } from '../services/practiceCopy.js'
import { STRIPE_MODES, setStripeMode } from '../services/stripeConnect.js'

const TenantBody = z.object({
  name:              z.string().min(1).max(200),
  slug:              z.string().min(1).max(100).regex(/^[a-z0-9-]+$/),
  plan:              z.enum(['starter', 'pro', 'enterprise']).default('starter'),
  auth0_org_id:      z.string().optional(),
  stripe_account_id: z.string().nullable().optional(),
  is_active:         z.boolean().default(true),
  // When true (default), creates the Auth0 organization automatically
  // and enables Username-Password + Google connections on it.
  auto_provision:    z.boolean().default(true),
  // For practice (migration 414, services/practice.js): emails and real payments don't go out.
  is_practice:       z.boolean().default(false),
})

const InterestPatch = z.object({
  status: z.enum(['new', 'contacted', 'closed']).optional(),
  notes:  z.string().max(4000).nullable().optional(),
})

const TenantPatch = z.object({
  name:              z.string().min(1).max(200).optional(),
  slug:              z.string().min(1).max(100).regex(/^[a-z0-9-]+$/).optional(),
  plan:              z.enum(['starter', 'pro', 'enterprise']).optional(),
  auth0_org_id:      z.string().nullable().optional(),
  stripe_account_id: z.string().nullable().optional(),
  is_active:         z.boolean().optional(),
  is_practice:       z.boolean().optional(),
  // Platform fee on web orders, % of the order subtotal (migration 122).
  ordering_fee_percent: z.number().min(0).max(20).optional(),
})

// How the group takes card payments (migration 332): its own route, since
// switching back to Connect clears the group's own keys at Stripe too.
const StripeModeBody = z.object({ mode: z.enum(STRIPE_MODES) })

// A tenant row as a route may send it: never a stored secret (the group's own
// Stripe keys and webhook signing secret, sealed, migration 332) nor the hash
// that finds its webhook. The hints and the account's name stay.
const NEVER_SENT = ['stripe_own_secret', 'stripe_own_webhook_secret', 'stripe_own_webhook_hash', 'stripe_own_publishable']
function safeTenant(t) {
  if (!t) return t
  const out = { ...t }
  for (const k of NEVER_SENT) delete out[k]
  return out
}

// The nav tree helpers (navItemVisible, buildNavTree, pruneNavTree) live in
// services/navTree.js, shared with Pepper's menu search.

export default async function platformRoutes(app) {

  // ── GET /api/me ─────────────────────────────────────────
  // Returns the current user's profile + available tenants +
  // effective module permissions (for the frontend to gate nav).
  app.get('/me', { preHandler: requireAuth }, async (req) => {
    const { sub, email, role, isPlatformAdmin } = req.user

    // Current tenant info (if in a tenant context)
    let currentTenant = null
    if (req.tenantId) {
      [currentTenant] = await sql`
        SELECT id, name, slug, plan, is_active FROM tenants WHERE id = ${req.tenantId}
      `
    }

    // Local user + custom_role (if any). Fall back to a built-in
    // role keyed by users.role enum when custom_role_id is NULL.
    // Must use withTenant() — users and tenant_roles both have RLS.
    let localUser = null
    let effectiveRole = null
    if (req.tenantId) {
      [localUser] = await withTenant(req.tenantId, tx => tx`
        SELECT u.id, u.full_name, u.role, u.is_active, u.custom_role_id,
               r_custom.id          AS r_id,
               r_custom.key         AS r_key,
               r_custom.label       AS r_label,
               r_custom.permissions AS r_permissions,
               r_builtin.id          AS rb_id,
               r_builtin.key         AS rb_key,
               r_builtin.label       AS rb_label,
               r_builtin.permissions AS rb_permissions
          FROM users u
     LEFT JOIN tenant_roles r_custom  ON r_custom.id  = u.custom_role_id
     LEFT JOIN tenant_roles r_builtin ON r_builtin.tenant_id = u.tenant_id
                                     AND r_builtin.key       = u.role::text
                                     AND r_builtin.is_builtin = true
         WHERE u.auth0_user_id = ${sub} AND u.tenant_id = ${req.tenantId}
      `)
      if (localUser) {
        if (localUser.r_id) {
          effectiveRole = { id: localUser.r_id, key: localUser.r_key, label: localUser.r_label, permissions: localUser.r_permissions }
        } else if (localUser.rb_id) {
          effectiveRole = { id: localUser.rb_id, key: localUser.rb_key, label: localUser.rb_label, permissions: localUser.rb_permissions }
        } else {
          // No built-in role rows for this tenant: the module defaults for
          // users.role apply (same fallback as permissionLevel()).
          effectiveRole = { id: null, key: localUser.role, label: null, permissions: {} }
        }
      }
    }

    // Tenant module enablement — must use withTenant() (tenant_modules has RLS)
    let enabledModules = MODULE_KEYS
    if (req.tenantId) {
      const rows = await withTenant(req.tenantId, tx => tx`
        SELECT module_key, is_enabled FROM tenant_modules WHERE tenant_id = ${req.tenantId}
      `)
      const map = Object.fromEntries(rows.map(r => [r.module_key, r.is_enabled]))
      enabledModules = MODULE_KEYS.filter(k => map[k] !== false)
    }

    // Effective permissions = role permissions intersected with module enablement.
    // Disabled modules are 'none' for everyone (including platform admins) so the
    // Access → Modules toggles actually hide nav entries. Platform admins still
    // bypass requirePermission on the API for support work via is_platform_admin.
    const permissions = {}
    for (const k of MODULE_KEYS) {
      if (!enabledModules.includes(k)) { permissions[k] = 'none'; continue }
      if (isPlatformAdmin) {
        permissions[k] = 'manage'
        continue
      }
      permissions[k] = mostFor(req.venueLimit ?? null, k, resolvePermission(k, effectiveRole?.permissions, effectiveRole?.key))
    }

    // Available tenants — for platform admins, all active tenants; for
    // someone switched in on a platform admin's shared tablet, the device's
    // own group only (never the platform's list).
    // For everyone else, every restaurant they have a users row in
    // (matched by Auth0 sub and/or email). Bypasses RLS via 071.
    let availableTenants
    if (isPlatformAdmin) {
      availableTenants = await sql`
        SELECT id, name, slug, plan, auth0_org_id, is_active FROM tenants
         WHERE is_active = true ${platformAdminInPerson(req) ? sql`` : sql`AND id = ${req.tenantId}`}
         ORDER BY name
      `
    } else {
      availableTenants = await listMemberships(sub, email)
    }

    // Effective nav tree for this user's role.
    let navTree = []
    if (req.tenantId) {
      const [items, words] = await withTenant(req.tenantId, async tx => [
        await tx`SELECT * FROM nav_items WHERE tenant_id = ${req.tenantId} AND is_active = true`,
        await groupWordFor(tx, req.tenantId),
      ])
      const fullTree = buildNavTree(items)
      // The Menus link and section say the group's word (migration 269): Catalogues for a shop.
      navTree = renameMenusLinks(pruneNavTree(fullTree, permissions, effectiveRole?.id ?? null, isPlatformAdmin), words.word)
    }

    // Overview page tiles, filtered to this user's role (same visibility
    // rule as nav items: the tile type's module, TILE_MODULE, then the
    // hidden_role_ids check).
    let dashboardTiles = []
    if (req.tenantId) {
      const tiles = await withTenant(req.tenantId, tx => tx`
        SELECT * FROM dashboard_tiles WHERE tenant_id = ${req.tenantId} ORDER BY sort_order
      `)
      dashboardTiles = tiles.filter(t => navItemVisible({ ...t, module: TILE_MODULE[t.tile_type] ?? null },
        permissions, effectiveRole?.id ?? null, isPlatformAdmin))
    }

    // Website brand-theme colours — exposed so the ADMIN portal itself
    // (not just the public site) can use the tenant's own brand colours
    // for visual structure (e.g. Cash Recon's section header/footer
    // bars). Same default fallbacks as head.eta's theme resolution, so
    // every tenant gets a sensible accent even before touching the
    // Website builder. `/api/me` is fetched on every admin page load, so
    // this piggybacks on an existing round-trip rather than adding one.
    let siteTheme = { ...BRAND_DEFAULTS }
    if (req.tenantId) {
      const [ts] = await withTenant(req.tenantId, tx => tx`
        SELECT theme, primary_colour, secondary_colour FROM tenant_site WHERE tenant_id = ${req.tenantId}
      `)
      if (ts) siteTheme = themeColours(ts.theme, ts.primary_colour, ts.secondary_colour)
    }

    // The office's own look for the group (migration 402, routes/officeLook.js).
    const [officeLook] = req.tenantId
      ? await sql`SELECT office_colour AS colour, office_rail AS rail FROM tenants WHERE id = ${req.tenantId}`
      : []

    return {
      auth0_sub:        sub,
      email,
      role,
      // The platform's pages and views (the menu's Platform section, Backlog,
      // every group's issues): in person only, never someone switched in on a
      // shared device. The group's own menu and levels above stay the
      // account's, as for any account; the API holds the person to theirs.
      is_platform_admin: platformAdminInPerson(req),
      full_name:         localUser?.full_name || null,
      current_tenant:    currentTenant,
      available_tenants: availableTenants,
      effective_role:    effectiveRole,
      // Limited to certain venues (docs/VENUE_ACCESS.md): every venue list is theirs only.
      venues_limited:    req.tenantId ? req.venueLimit !== null : false,
      stock_at:          req.venueStock ?? {},   // { [venue id]: level }, below the role's
      enabled_modules:   enabledModules,
      permissions,
      nav_tree:          navTree,
      dashboard_tiles:   dashboardTiles,
      site_theme:        siteTheme,
      office_look:       officeLook ?? { colour: null, rail: 'colour' },
    }
  })

  // ── Platform admin routes ───────────────────────────────

  // GET /api/platform/tenants
  app.get('/platform/tenants', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req, reply) => {
    const t0 = Date.now()

    // Hard 8s timeout on the whole route — return [] rather than hang.
    const timeoutPromise = new Promise((_, rej) =>
      setTimeout(() => rej(new Error('listTenants total timeout')), 8000)
    )

    const queryPromise = (async () => {
      const tenants = await sql`
        SELECT id, name, slug, plan, auth0_org_id, stripe_account_id,
               ordering_fee_percent, is_active, is_practice, created_at, updated_at,
               stripe_mode, stripe_own_account_id, stripe_own_account_name, stripe_own_livemode,
               (stripe_own_webhook_id IS NOT NULL AND stripe_own_secret IS NOT NULL) AS stripe_own_ready
          FROM tenants
         ORDER BY name
      `

      // Now enrich with counts in parallel — each as its own short-timeout
      // call so a slow one can't take down the whole response.
      const enriched = await Promise.all(tenants.map(async (t) => {
        const safeCount = async (q) => {
          try {
            const [{ c }] = await Promise.race([
              q,
              new Promise((_, r) => setTimeout(() => r(new Error('count timeout')), 1500)),
            ])
            return Number(c) || 0
          } catch {
            return 0
          }
        }
        const [venue_count, user_count] = await Promise.all([
          safeCount(systemSql`SELECT COUNT(*)::int AS c FROM venues WHERE tenant_id = ${t.id} AND is_active = true`),
          safeCount(systemSql`SELECT COUNT(*)::int AS c FROM users  WHERE tenant_id = ${t.id} AND is_active = true`),
        ])
        return { ...t, venue_count, user_count }
      }))
      return enriched
    })()

    try {
      return await Promise.race([queryPromise, timeoutPromise])
    } catch (err) {
      req.log.error({ err: err.message, ms: Date.now() - t0 }, 'listTenants: failed')
      // Final fallback — always respond with valid JSON, never hang.
      return reply.code(200).send([])
    }
  })

  // POST /api/platform/tenants
  // When `auto_provision` is true (default) AND Auth0 mgmt is configured AND
  // no auth0_org_id was supplied, this also:
  //   1. Creates an Auth0 organization (display_name = name, name = slug)
  //   2. Enables Username-Password + Google connections with auto-membership
  //   3. Stores the resulting org_... id on the tenant row
  //
  // The tenant is created in the DB FIRST so a partial Auth0 failure leaves
  // the platform admin a clear path forward (edit the tenant, paste an existing
  // org id, or click "Retry provision"). The Auth0 work is best-effort but
  // failures are surfaced in the response under `auth0_provisioning_error`.
  app.post('/platform/tenants', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req, reply) => {
    const body = TenantBody.parse(req.body)

    let auth0OrgId = body.auth0_org_id ?? null
    let auth0ProvisioningError = null
    let enabledConnections = []

    if (body.auto_provision && !auth0OrgId && auth0IsConfigured()) {
      try {
        const result = await provisionTenantOrg({
          name:        body.slug,        // Auth0 org "name" must be slug-shaped
          displayName: body.name,
          log:         req.log,
        })
        auth0OrgId         = result.org.id
        enabledConnections = result.enabled
      } catch (err) {
        req.log.warn({ err: err.message }, 'Auto-provision Auth0 org failed')
        auth0ProvisioningError = err.message
      }
    }

    const [tenant] = await sql`
      INSERT INTO tenants (name, slug, plan, auth0_org_id, stripe_account_id, is_active, is_practice)
      VALUES (${body.name}, ${body.slug}, ${body.plan},
              ${auth0OrgId},
              ${body.stripe_account_id ?? null},
              ${body.is_active}, ${body.is_practice})
      RETURNING *
    `

    // New tenants start from the same default nav tree existing tenants
    // were seeded with — otherwise they'd open to an empty menu.
    await withTenant(tenant.id, tx => seedBuiltinRoles(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to add built-in roles for new tenant'))
    await withTenant(tenant.id, tx => seedDefaultNav(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to seed default nav for new tenant'))
    await withTenant(tenant.id, tx => seedDefaultDashboardTiles(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to seed default dashboard tiles for new tenant'))
    await withTenant(tenant.id, tx => ensureStandardAllergens(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to add standard allergens for new tenant'))
    await withTenant(tenant.id, tx => ensureTaxDefaults(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to add tax rates and order types for new tenant'))
    await withTenant(tenant.id, tx => seedInventoryCategories(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to add inventory categories for new tenant'))
    await withTenant(tenant.id, tx => seedPosDefaults(tx, tenant.id))
      .catch(err => req.log.warn({ err: err.message, tenantId: tenant.id }, 'Failed to add till roles and courses for new tenant'))

    return reply.code(201).send({
      ...safeTenant(tenant),
      auth0_provisioning: {
        attempted: body.auto_provision && auth0IsConfigured(),
        org_created: !!(body.auto_provision && auth0OrgId && !body.auth0_org_id),
        enabled_connections: enabledConnections,
        error: auth0ProvisioningError,
      },
    })
  })

  // PATCH /api/platform/tenants/:id
  app.patch('/platform/tenants/:id', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req) => {
    const body   = TenantPatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')
    const [tenant] = await sql`
      UPDATE tenants
         SET ${sql(body, ...fields)}, updated_at = now()
       WHERE id = ${req.params.id}
      RETURNING *
    `
    if (!tenant) throw httpError(404, 'Tenant not found')
    return safeTenant(tenant)
  })

  // PUT /api/platform/tenants/:id/stripe-mode { mode: 'connect' | 'own' }
  // (migration 332): how the group takes card payments: through Macaroonie's
  // Stripe Connect (the default) or its own Stripe account, whose keys the
  // group's owner or admin then saves in Your Stripe account. Platform
  // admins only. Back to connect clears the own keys and removes their
  // webhook endpoint (services/stripeConnect.js setStripeMode()).
  app.put('/platform/tenants/:id/stripe-mode', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req) => {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw httpError(404, 'Tenant not found')
    const { mode } = StripeModeBody.parse(req.body || {})
    return setStripeMode(id.data, mode, { by: req.user?.email || null, log: req.log })
  })

  // GET /api/platform/practice-sources: the real groups and their venues, to copy one from.
  app.get('/platform/practice-sources', { preHandler: [requireAuth, requirePlatformAdmin] }, async () => ({ groups: await practiceSources() }))

  // POST /api/platform/tenants/:id/copy-venue { copy: <venue id> }: a real group's
  // venue, with its menus, devices and floor plan, copied into the practice
  // group :id (services/practiceCopy.js). Again: what was copied is put as it
  // is in the real one now. Answers what it copied and, the first time, the PIN
  // of the person made to sign in to its tills. The venue is another group's on
  // purpose, so it isn't called venue_id (refuseOtherTenantsVenues): the copy checks it.
  app.post('/platform/tenants/:id/copy-venue', { preHandler: [requireAuth, requirePlatformAdmin] }, async req => {
    const id = z.string().uuid().safeParse(req.params.id)
    if (!id.success) throw httpError(404, 'Tenant not found')
    const { copy } = z.object({ copy: z.string().uuid() }).parse(req.body)
    return copyToPractice({ to: id.data, venueId: copy, by: req.user?.email || null, log: req.log })
  })

  // GET /api/platform/tenants/:id/stats
  app.get('/platform/tenants/:id/stats', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req) => {
    const tid = req.params.id
    const [found] = await sql`SELECT * FROM tenants WHERE id = ${tid}`
    if (!found) throw httpError(404, 'Tenant not found')
    const tenant = safeTenant(found)

    const [counts] = await systemSql`
      SELECT
        (SELECT COUNT(*) FROM venues    WHERE tenant_id = ${tid} AND is_active = true)::int AS venues,
        (SELECT COUNT(*) FROM users     WHERE tenant_id = ${tid} AND is_active = true)::int AS users,
        (SELECT COUNT(*) FROM bookings  WHERE tenant_id = ${tid})::int AS bookings,
        (SELECT COUNT(*) FROM customers WHERE tenant_id = ${tid})::int AS customers,
        (SELECT COUNT(*) FROM website_config WHERE tenant_id = ${tid})::int AS websites
    `

    return { tenant, stats: counts }
  })

  // ── Register interest (platform page, migration 138) ─────
  // platform_interest is global (no RLS), like backlog_items.

  app.get('/platform/interest', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async () => {
    return sql`
      SELECT id, name, email, company, phone, sites, message, status, notes,
             consent_at, created_at, updated_at
        FROM platform_interest
       ORDER BY created_at DESC
       LIMIT 500
    `
  })

  app.patch('/platform/interest/:id', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req) => {
    const body = InterestPatch.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'Nothing to update')
    const [row] = await sql`
      UPDATE platform_interest SET ${sql(body, ...fields)}, updated_at = now()
       WHERE id = ${req.params.id}
      RETURNING id, name, email, company, phone, sites, message, status, notes, consent_at, created_at, updated_at
    `
    if (!row) throw httpError(404, 'Not found')
    return row
  })

  app.delete('/platform/interest/:id', {
    preHandler: [requireAuth, requirePlatformAdmin],
  }, async (req) => {
    const [row] = await sql`DELETE FROM platform_interest WHERE id = ${req.params.id} RETURNING id`
    if (!row) throw httpError(404, 'Not found')
    return { ok: true }
  })

  // ── Whether the platform is up ────────────────────────────────
  app.get('/platform/status', { preHandler: [requireAuth, requirePlatformAdmin] }, async () => platformStatus())
  app.get('/status/light', { preHandler: requireAuth }, async () => lightStatus())

  // ── Open-Meteo key (the weather captures' paid plan) ─────────
  app.get('/platform/weather-key', { preHandler: [requireAuth, requirePlatformAdmin] }, async () => weatherKeyInfo())

  app.put('/platform/weather-key', { preHandler: [requireAuth, requirePlatformAdmin] }, async req => {
    const parsed = z.object({
      api_key: z.string().trim().min(8, 'That doesn\'t look like a whole key.').max(200, 'That\'s too long for a key.')
        .regex(/^\S+$/, 'A key has no spaces in it.'),
    }).safeParse(req.body)
    if (!parsed.success) throw httpError(422, parsed.error.issues[0].message)
    const check = await checkWeatherKey(parsed.data.api_key)
    if (!check.ok) throw httpError(422, check.message)
    await saveWeatherKey(parsed.data.api_key, req.user?.email || null)
    req.log.info({ by: req.user?.email }, 'Open-Meteo key saved')
    return weatherKeyInfo()
  })

  app.delete('/platform/weather-key', { preHandler: [requireAuth, requirePlatformAdmin] }, async req => {
    await removeWeatherKey()
    req.log.info({ by: req.user?.email }, 'Open-Meteo key removed')
    return weatherKeyInfo()
  })
}
