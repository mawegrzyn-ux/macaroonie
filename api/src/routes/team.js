// src/routes/team.js
//
// In-app user/team management within a tenant.
// Mounted at /api/team (api/src/areas/core.js).
//
// RBAC: only owner + platform_admin can invite, change roles, remove.
// Admin can view the team list.
//
// Full lifecycle is driven from this UI — operators never need the
// Auth0 dashboard. Auth0 Management API integration handles:
//   - Invitation emails (POST /invite)
//   - Role sync to Auth0 app_metadata (PATCH role)
//   - Org membership removal on deactivate (DELETE)
//   - Password reset emails (POST /:userId/reset-password)
//
// If AUTH0_MGMT_CLIENT_ID/SECRET are unset, every Auth0 step degrades
// gracefully (logged warning, local op still runs) — useful for local
// dev. In production these env vars MUST be set.
//
//   GET    /api/team                          — list members
//   POST   /api/team/invite                   — invite a new user
//   PATCH  /api/team/:userId                  — update role / active status
//   PUT    /api/team/:userId/venues           — which venues they have (docs/VENUE_ACCESS.md)
//   DELETE /api/team/:userId                  — deactivate + remove from Auth0 org
//   POST   /api/team/:userId/reset-password   — send password reset email
//   GET    /api/team/roles                    — list available roles
//   GET    /api/team/auth0-status             — feature flags for the UI

import { z } from 'zod'
import { withTenant, sql } from '../config/db.js'
import { requireAuth, requireRole, hasRole } from '../middleware/auth.js'
import { httpError } from '../middleware/error.js'
import {
  isConfigured     as auth0IsConfigured,
  canInvite        as auth0CanInvite,
  inviteUserToOrg,
  removeUserFromOrg,
  updateUserAppMetadata,
  sendPasswordResetEmail,
} from '../services/auth0MgmtSvc.js'

const ROLES = ['viewer', 'operator', 'admin', 'owner']
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const InviteBody = z.object({
  email:     z.string().email(),
  full_name: z.string().min(1).max(200).optional(),
  role:      z.string().default('operator'), // built-in enum value OR custom role UUID
  venue_ids: z.array(z.string().uuid()).min(1, 'Tick at least one venue').max(500).nullable().optional(), // null: every venue. Asked of anyone who can be limited
})

const UpdateBody = z.object({
  role:      z.string().optional(), // built-in enum value OR custom role UUID
  full_name: z.string().max(200).nullable().optional(),
  is_active: z.boolean().optional(),
})

// Which venues a login has: null for every venue, else the ones ticked
// (docs/VENUE_ACCESS.md). None ticked is refused: stop the login instead.
const Venues = z.array(z.string().uuid()).min(1, 'Tick at least one venue').max(500).nullable()
// The most they have on Stock at a venue, below what their role gives (migration 418); none: as the role.
const StockLevels = z.record(z.string().uuid(), z.enum(['view', 'use', 'manage']).nullable())
const VenuesBody = z.object({ venue_ids: Venues, stock: StockLevels.optional() })
  // Left out, every level would go and the person be back up at their role's: say so instead.
  .refine(b => b.venue_ids === null || b.stock, { path: ['stock'], message: 'Send the Stock level of each venue too ({} for none)' })

/** Saves the list whole. Every id is one of the group's venues, or nothing is saved. */
async function saveVenues(tx, tenantId, userId, venueIds, stock = {}) {
  const ids = [...new Set(venueIds || [])]
  if (ids.length) {
    const own = await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
    if (own.length !== ids.length) throw httpError(404, 'Venue not found')
  }
  const [u] = await tx`
    UPDATE users SET venues_limited = ${venueIds !== null}, updated_at = now()
     WHERE id = ${userId} AND tenant_id = ${tenantId} RETURNING id, venues_limited`
  if (!u) throw httpError(404, 'User not found')
  await tx`DELETE FROM user_venues WHERE user_id = ${userId} AND tenant_id = ${tenantId}`
  for (const id of ids) await tx`INSERT INTO user_venues (tenant_id, user_id, venue_id, stock_level) VALUES (${tenantId}, ${userId}, ${id}, ${stock[id] ?? null})`
  return { ...u, venue_ids: ids, stock: Object.fromEntries(ids.filter(id => stock[id]).map(id => [id, stock[id]])) }
}

// Fetches the tenant's own auth0_org_id from the DB.
// Must NOT use req.auth0OrgId — that reflects the calling user's JWT org
// (e.g. the platform admin's macaroonie org), not the target tenant's org.
async function getTenantAuth0OrgId(tenantId) {
  const [row] = await sql`SELECT auth0_org_id FROM tenants WHERE id = ${tenantId} LIMIT 1`
  return row?.auth0_org_id ?? null
}

// Refusals an owner reads beside the button (Logins, Invite someone).
const NO_SIGN_IN = 'Your group\'s sign-in isn\'t set up yet, so nobody can be added. Ask Macaroonie support.'
const HAS_LOGIN = 'There is a login with that email here already.'
const WAS_STOPPED = 'That person\'s login was stopped. Let them back in under Can\'t sign in, in place of inviting them again.'

export default async function teamRoutes(app) {

  app.addHook('preHandler', requireAuth)

  // ── GET /team/roles ─────────────────────────────────────
  app.get('/roles', async (req) => {
    const builtins = ROLES.map(r => ({
      value: r,
      label: r.charAt(0).toUpperCase() + r.slice(1),
      is_builtin: true, is_active: true,
      description: {
        owner:    'Full access. Can manage team, billing, and all settings.',
        admin:    'Can manage venues, rules, website, emails. Cannot manage team.',
        operator: 'Front-of-house. Can manage bookings and view the timeline.',
        viewer:   'Read-only access to bookings and timeline.',
      }[r],
    }))
    if (!req.tenantId) return builtins
    const customs = await withTenant(req.tenantId, tx => tx`
      SELECT id, label, is_active FROM tenant_roles
       WHERE tenant_id = ${req.tenantId} AND NOT is_builtin
       ORDER BY label
    `)
    return [
      ...builtins,
      ...customs.map(r => ({ value: r.id, label: r.label, is_builtin: false, is_active: r.is_active, description: null })),
    ]
  })

  // ── GET /team/auth0-status ──────────────────────────────
  // Lets the UI decide whether to show "send invite via email" vs
  // "create local row, invite manually in Auth0".
  // group_ready: the group has its own sign-in; without one nobody can be added.
  app.get('/auth0-status', async (req) => ({
    mgmt_configured:   auth0IsConfigured(),
    invitations_ready: auth0CanInvite(),
    group_ready:       !!(req.tenantId && await getTenantAuth0OrgId(req.tenantId)),
  }))

  // ── GET /team ───────────────────────────────────────────
  app.get('/', {
    preHandler: requireRole('admin', 'owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context — select a tenant first')
    return withTenant(req.tenantId, tx => tx`
      SELECT u.id, u.email, u.full_name, u.role,
             CASE WHEN tr.is_builtin = false THEN u.custom_role_id ELSE NULL END AS custom_role_id,
             CASE WHEN tr.is_builtin = false THEN tr.label        ELSE NULL END AS custom_role_name,
             u.is_active, u.auth0_user_id, u.last_login_at,
             u.invited_at, u.invited_by, u.created_at, u.venues_limited,
             ARRAY(SELECT uv.venue_id FROM user_venues uv WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id) AS venue_ids,
             (SELECT COALESCE(jsonb_object_agg(uv.venue_id, uv.stock_level) FILTER (WHERE uv.stock_level IS NOT NULL), '{}'::jsonb)
                FROM user_venues uv WHERE uv.user_id = u.id AND uv.tenant_id = u.tenant_id) AS stock
        FROM users u
   LEFT JOIN tenant_roles tr ON tr.id = u.custom_role_id
       WHERE u.tenant_id = ${req.tenantId}
       ORDER BY
         CASE u.role
           WHEN 'owner'    THEN 1
           WHEN 'admin'    THEN 2
           WHEN 'operator' THEN 3
           WHEN 'viewer'   THEN 4
         END,
         u.full_name, u.email
    `)
  })

  // ── POST /team/invite ───────────────────────────────────
  // Sends an Auth0 organization invitation email AND creates the
  // local users row. If Auth0 fails the local row is rolled back.
  // Falls back to a "local-only" invite if Auth0 mgmt creds are
  // missing (dev convenience).
  app.post('/invite', {
    preHandler: requireRole('owner'),
  }, async (req, reply) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')
    const tenantAuth0OrgId = await getTenantAuth0OrgId(req.tenantId)
    if (!tenantAuth0OrgId) throw httpError(400, NO_SIGN_IN)
    const body = InviteBody.parse(req.body)
    const email = body.email.trim().toLowerCase()

    // Prevent inviting someone who's already a member
    const [existing] = await withTenant(req.tenantId, tx => tx`
      SELECT id, is_active FROM users
       WHERE tenant_id = ${req.tenantId} AND email = ${email}
    `)
    if (existing) throw httpError(409, existing.is_active ? HAS_LOGIN : WAS_STOPPED)

    // Only owners can invite other owners: on a shared device the person
    // switched in too, never the account alone (hasRole()).
    if (body.role === 'owner' && !hasRole(req, 'owner')) {
      throw httpError(403, 'Only owners can invite other owners')
    }

    // Custom role? (UUID value means it's a tenant_roles row, not an enum)
    const isCustomRole = UUID_RE.test(body.role)
    if (isCustomRole) {
      const [cr] = await withTenant(req.tenantId, tx => tx`
        SELECT id FROM tenant_roles WHERE id = ${body.role} AND tenant_id = ${req.tenantId} AND NOT is_builtin
      `)
      if (!cr) throw httpError(404, 'Custom role not found')
    }

    // Find the inviting user's local ID (best effort — used for audit only)
    let invitedBy = null
    let inviterName = null
    if (req.user.sub) {
      const [me] = await withTenant(req.tenantId, tx => tx`
        SELECT id, full_name, email FROM users WHERE auth0_user_id = ${req.user.sub} AND tenant_id = ${req.tenantId}
      `)
      invitedBy   = me?.id ?? null
      inviterName = me?.full_name || me?.email || null
    }

    // Insert local row first so a unique-conflict surfaces before we
    // hit Auth0. If Auth0 fails we DELETE this row before returning.
    // Custom roles: store 'operator' as the base enum + set custom_role_id.
    if (body.venue_ids === undefined && !['owner', 'admin'].includes(body.role)) throw httpError(422, 'Say which venues they have: every venue, or the ones you tick')
    const limited = !!body.venue_ids && !['owner', 'admin'].includes(body.role)
    const user = await withTenant(req.tenantId, async tx => {
      const [u] = await tx`
      INSERT INTO users (tenant_id, email, full_name, role, custom_role_id, invited_at, invited_by)
      VALUES (
        ${req.tenantId}, ${email}, ${body.full_name ?? null},
        ${isCustomRole ? 'operator' : body.role}::user_role,
        ${isCustomRole ? body.role : null},
        now(), ${invitedBy}
      )
      RETURNING *
    `
      return limited ? { ...u, ...await saveVenues(tx, req.tenantId, u.id, body.venue_ids) } : u
    })

    // Send Auth0 invitation if configured. The Login Action reads
    // app_metadata.role and injects it as a JWT claim, so seeding it
    // at invitation time means the role is correct on first login.
    // For custom roles use 'operator' as the base Auth0 claim — the real
    // permissions are resolved from tenant_roles on every request.
    let invitation = null
    if (auth0CanInvite()) {
      try {
        invitation = await inviteUserToOrg({
          orgId:       tenantAuth0OrgId,
          email,
          role:        isCustomRole ? 'operator' : body.role,
          inviterName,
        })
      } catch (err) {
        // Roll back the local insert so the operator can retry cleanly.
        await withTenant(req.tenantId, tx => tx`
          DELETE FROM users WHERE id = ${user.id}
        `).catch(() => {})
        req.log.warn({ err: err.message, auth0Detail: err.auth0Detail }, 'Auth0 invitation failed')
        // err.message already starts with "Auth0 invitation failed:" — pass through verbatim.
        // 422 (not 502) so Nginx doesn't replace our JSON body with its default Bad Gateway page.
        throw httpError(422, err.message)
      }
    } else {
      req.log.warn({ email }, 'Auth0 mgmt API not configured — local row created, no email sent')
    }

    return reply.code(201).send({
      ...user,
      auth0_invitation: invitation
        ? { id: invitation.id, url: invitation.invitation_url, expires_at: invitation.expires_at }
        : null,
      auth0_skipped: !auth0CanInvite(),
    })
  })

  // ── PATCH /team/:userId ─────────────────────────────────
  // Updates role / active / name. A role the group made replaces the
  // built-in one: 'operator' is stored underneath, as an invite does, so an
  // owner or admin given one can no longer pass requireRole() (outstanding
  // core 752). If the built-in role changes AND the user has an Auth0
  // account linked, syncs app_metadata.role to Auth0 so the next JWT issued
  // reflects the new role.
  app.patch('/:userId', {
    preHandler: requireRole('owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')
    const body   = UpdateBody.parse(req.body)
    const fields = Object.keys(body)
    if (!fields.length) throw httpError(400, 'No fields to update')

    const [target] = await withTenant(req.tenantId, tx => tx`
      SELECT * FROM users WHERE id = ${req.params.userId}
    `)
    if (!target) throw httpError(404, 'User not found')

    if (target.auth0_user_id === req.user.sub && body.role !== undefined) {
      throw httpError(422, 'Cannot change your own role')
    }
    if (target.auth0_user_id === req.user.sub && body.is_active === false) {
      throw httpError(422, 'Cannot deactivate yourself')
    }

    const isCustomRole = body.role && UUID_RE.test(body.role)

    if (!isCustomRole && body.role && !ROLES.includes(body.role)) {
      throw httpError(400, 'Invalid role')
    }
    if (!isCustomRole && body.role === 'owner' && !hasRole(req, 'owner')) {
      throw httpError(403, 'Only owners can promote to owner')
    }

    if (isCustomRole) {
      const [customRole] = await withTenant(req.tenantId, tx => tx`
        SELECT id FROM tenant_roles WHERE id = ${body.role} AND tenant_id = ${req.tenantId} AND NOT is_builtin
      `)
      if (!customRole) throw httpError(404, 'Custom role not found')
    }

    // What users.role holds: the role itself, or 'operator' under one the group made.
    const baseRole = isCustomRole ? 'operator' : body.role
    const dbBody   = body.role ? { ...body, role: baseRole, custom_role_id: isCustomRole ? body.role : null } : body
    const [updated] = await withTenant(req.tenantId, tx => tx`
      UPDATE users
         SET ${tx(dbBody, ...Object.keys(dbBody))}, updated_at = now()
       WHERE id = ${req.params.userId} AND tenant_id = ${req.tenantId}
      RETURNING *
    `)
    if (!updated) throw httpError(404, 'User not found')

    // Sync the built-in role to Auth0 app_metadata (the auth middleware
    // resolves permissions from the database on every request).
    if (baseRole && baseRole !== target.role && updated.auth0_user_id && auth0IsConfigured()) {
      try {
        await updateUserAppMetadata({
          auth0UserId: updated.auth0_user_id,
          appMetadata: { role: baseRole },
        })
      } catch (err) {
        req.log.warn({ err: err.message, userId: updated.id }, 'Auth0 role sync failed')
      }
    }

    return updated
  })

  // ── PUT /team/:userId/venues ────────────────────────────
  // Which venues the login has: { venue_ids: null | [ids], stock: { [venue id]:
  // level } }, saved whole. Held from its
  // next request on. Owners only, so nobody gives a venue they don't have.
  app.put('/:userId/venues', {
    preHandler: requireRole('owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')
    const { venue_ids: venueIds, stock } = VenuesBody.parse(req.body)
    return withTenant(req.tenantId, async tx => {
      const [target] = await tx`SELECT id, role, auth0_user_id FROM users WHERE id = ${req.params.userId} AND tenant_id = ${req.tenantId}`
      if (!target) throw httpError(404, 'User not found')
      if (target.auth0_user_id && target.auth0_user_id === req.user.sub) throw httpError(422, 'Cannot change your own venues')
      if (venueIds && ['owner', 'admin'].includes(target.role)) throw httpError(422, 'An owner or admin always has every venue. Change their role first')
      return saveVenues(tx, req.tenantId, target.id, venueIds, stock)
    })
  })

  // ── DELETE /team/:userId ────────────────────────────────
  // Soft-deactivate locally + remove from Auth0 org so they can no
  // longer get a JWT for this tenant. The Auth0 user itself is NOT
  // deleted — only their org membership.
  app.delete('/:userId', {
    preHandler: requireRole('owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')

    const [target] = await withTenant(req.tenantId, tx => tx`
      SELECT id, auth0_user_id FROM users WHERE id = ${req.params.userId}
    `)
    if (!target) throw httpError(404, 'User not found')
    if (target.auth0_user_id === req.user.sub) {
      throw httpError(422, 'Cannot remove yourself')
    }

    await withTenant(req.tenantId, tx => tx`
      UPDATE users SET is_active = false, updated_at = now()
       WHERE id = ${req.params.userId} AND tenant_id = ${req.tenantId}
    `)

    if (target.auth0_user_id && auth0IsConfigured()) {
      const orgId = await getTenantAuth0OrgId(req.tenantId)
      if (orgId) {
        try {
          await removeUserFromOrg({ orgId, auth0UserId: target.auth0_user_id })
        } catch (err) {
          req.log.warn({ err: err.message, userId: target.id }, 'Auth0 org-removal failed')
        }
      }
    }

    return { ok: true }
  })

  // ── DELETE /team/:userId/permanent ──────────────────────
  // Hard-delete: removes the users row entirely + removes from Auth0 org.
  // Use for cleaning up pending invites or test accounts.
  // Cannot delete yourself.
  app.delete('/:userId/permanent', {
    preHandler: requireRole('owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')

    const [target] = await withTenant(req.tenantId, tx => tx`
      SELECT id, auth0_user_id FROM users WHERE id = ${req.params.userId}
    `)
    if (!target) throw httpError(404, 'User not found')
    if (target.auth0_user_id === req.user.sub) {
      throw httpError(422, 'Cannot delete yourself')
    }

    await withTenant(req.tenantId, async tx => {
      await tx`DELETE FROM users WHERE id = ${req.params.userId} AND tenant_id = ${req.tenantId}`
      // Their own reminders go with the login (migration 453): private, and nobody else can open them.
      if (target.auth0_user_id) await tx`DELETE FROM reminders WHERE tenant_id = ${req.tenantId} AND user_sub = ${target.auth0_user_id}`
    })

    if (target.auth0_user_id && auth0IsConfigured()) {
      const orgId = await getTenantAuth0OrgId(req.tenantId)
      if (orgId) {
        try {
          await removeUserFromOrg({ orgId, auth0UserId: target.auth0_user_id })
        } catch (err) {
          req.log.warn({ err: err.message, userId: target.id }, 'Auth0 org-removal failed on hard delete')
        }
      }
    }

    return { ok: true }
  })

  // ── POST /team/:userId/resend-invite ────────────────────
  // Creates a fresh Auth0 org invitation for a pending user
  // (auth0_user_id IS NULL). Returns the invitation URL so the
  // admin can copy-paste it if email delivery is unreliable.
  app.post('/:userId/resend-invite', {
    preHandler: requireRole('owner'),
  }, async (req, reply) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')
    if (!auth0CanInvite()) throw httpError(503, 'Auth0 invitations not configured')
    const tenantAuth0OrgId = await getTenantAuth0OrgId(req.tenantId)
    if (!tenantAuth0OrgId) throw httpError(400, NO_SIGN_IN)

    const [target] = await withTenant(req.tenantId, tx => tx`
      SELECT email, full_name, role FROM users
       WHERE id = ${req.params.userId} AND tenant_id = ${req.tenantId}
         AND auth0_user_id IS NULL
    `)
    if (!target) throw httpError(404, 'User not found or already accepted invite')

    let inviterName = null
    if (req.user.sub) {
      const [me] = await withTenant(req.tenantId, tx => tx`
        SELECT full_name, email FROM users WHERE auth0_user_id = ${req.user.sub} AND tenant_id = ${req.tenantId}
      `)
      inviterName = me?.full_name || me?.email || null
    }

    try {
      const invitation = await inviteUserToOrg({
        orgId:       tenantAuth0OrgId,
        email:       target.email,
        role:        target.role,
        inviterName,
      })
      return reply.send({
        ok: true,
        invitation: { id: invitation.id, url: invitation.invitation_url, expires_at: invitation.expires_at },
      })
    } catch (err) {
      req.log.warn({ err: err.message }, 'Auth0 resend invitation failed')
      throw httpError(422, err.message)
    }
  })

  // ── POST /team/:userId/reset-password ───────────────────
  // Operator-triggered password reset. Auth0 emails the user a
  // one-time link to set a new password. The user does not need
  // to remember their old one.
  app.post('/:userId/reset-password', {
    preHandler: requireRole('owner'),
  }, async (req) => {
    if (!req.tenantId) throw httpError(400, 'No tenant context')

    const [target] = await withTenant(req.tenantId, tx => tx`
      SELECT email FROM users WHERE id = ${req.params.userId}
       AND tenant_id = ${req.tenantId}
    `)
    if (!target) throw httpError(404, 'User not found')
    if (!auth0IsConfigured() || !auth0CanInvite()) {
      throw httpError(503, 'Auth0 password reset not configured')
    }

    try {
      await sendPasswordResetEmail({ email: target.email })
    } catch (err) {
      req.log.warn({ err: err.message }, 'Auth0 password reset email failed')
      throw httpError(422, `Password reset failed: ${err.message}`)
    }

    return { ok: true, sent_to: target.email }
  })
}
