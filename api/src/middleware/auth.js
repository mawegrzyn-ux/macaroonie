// src/middleware/auth.js
//
// Validates Auth0 JWTs using JWKS.
// Identity comes from the JWT (sub / email). The restaurant is chosen in
// the app after login and sent as `X-Tenant-Id` — it is NOT required to
// live in the token as an Auth0 Organization. Membership is checked via
// list_memberships_for_identity() (migration 071).
//
// Auth0 Action (add to Login flow) — still recommended so the access
// token carries email without a userinfo round-trip:
// ─────────────────────────────────
// exports.onExecutePostLogin = async (event, api) => {
//   const ns = 'https://macaroonie.com/claims/'
//   api.idToken.setCustomClaim(ns + 'tenant_id', event.organization?.id ?? null)
//   api.accessToken.setCustomClaim(ns + 'tenant_id', event.organization?.id ?? null)
//   api.accessToken.setCustomClaim(ns + 'role', event.user.app_metadata?.role ?? 'operator')
//   api.accessToken.setCustomClaim(ns + 'email', event.user.email ?? null)
// }
//
// The claim namespace matches AUTH0_CLAIM_NAMESPACE below.

import { createHash, randomBytes } from 'node:crypto'
import jwksClient from 'jwks-rsa'
import { createVerifier } from 'fast-jwt'
import { env, authHost } from '../config/env.js'
import { sql, systemSql, withTenant } from '../config/db.js'
import { resolvePermission, MODULES, PERMISSION_RANK } from '../config/modules.js'
import { currentLimit } from '../config/venueLimit.js'
import { mostNow, mostOfAll } from '../venueAccess/modules.js'
import { isMember } from '../services/membershipSvc.js'
import { sharedDeviceGuard } from './sharedDevice.js'

const CLAIM_NS = 'https://macaroonie.com/claims/'
const UUID_RE  = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Auth0's signing keys, fetched from the tenant's key set and kept (jwks-rsa's
// cache and rate limit). `fetcher` is jwks-rsa's own option for how the key
// set is read: production never sets it; only the API tests do, through
// useKeySetForTests() below, to sign tokens with a key of their own. Read on
// the tenant's own domain: a custom domain serves the same keys.
const JWKS_URI = `https://${env.AUTH0_DOMAIN}/.well-known/jwks.json`
const keySet = fetcher => jwksClient({ jwksUri: JWKS_URI, cache: true, rateLimit: true, ...(fetcher ? { fetcher } : {}) })
let jwks = keySet()

/**
 * The tests' seam (api/test/core-signin.test.mjs): read the key set from
 * `fetcher` (a function returning `{ keys: [jwk] }`) instead of Auth0, with a
 * fresh cache. Refused outside NODE_ENV=test, so production can't be pointed
 * at another key set.
 */
export function useKeySetForTests(fetcher) {
  if (env.NODE_ENV !== 'test') throw new Error('useKeySetForTests() is for the API tests only')
  jwks = keySet(fetcher)
}

/**
 * The issuers a staff token may carry, each 'https://<host>/': the Auth0
 * tenant's own domain, and its custom domain when one is set. One tenant and
 * one key set either way, so a token issued on the tenant domain keeps
 * working through a switch to the custom domain: an access token already
 * held, or one from an app still built for the tenant domain (an Office app
 * not yet updated). Pure: the defaults are the API's own settings.
 */
export function allowedIssuers(domain = env.AUTH0_DOMAIN, customDomain = env.AUTH0_CUSTOM_DOMAIN) {
  const custom = authHost(customDomain)
  return [...new Set([`https://${authHost(domain)}/`, ...(custom ? [`https://${custom}/`] : [])])]
}
const ISSUERS = allowedIssuers()

// RS256 against Auth0's key set. fast-jwt's option names are allowedAud and
// allowedIss: until 13 Dec 2026 this passed `audience` and `issuer`, which
// fast-jwt doesn't read, so neither was checked. An Auth0 access token's aud
// may be an array (the API and the userinfo address): one match passes.
// Given as arrays so an empty AUTH0_AUDIENCE refuses every token (fast-jwt
// skips the check for a plain empty string). An issuer must be one of
// ISSUERS exactly. fast-jwt also skips a claim's check when the claim is
// missing, so these four are required.
const verify = createVerifier({
  algorithms:     ['RS256'],
  allowedAud:     [env.AUTH0_AUDIENCE],
  allowedIss:     ISSUERS,
  requiredClaims: ['iss', 'aud', 'sub', 'exp'],
  key: async ({ header }) => {
    const key = await jwks.getSigningKey(header.kid)
    return key.getPublicKey()
  },
})

/**
 * A staff sign-in token checked (signature, expiry, audience, issuer): its
 * payload, or a throw. The API (requireAuth) and the staff live-updates
 * socket (config/ws.js) both check tokens here.
 */
export async function verifyAccessToken(token) {
  const payload = await verify(token)
  if (typeof payload.sub !== 'string' || !payload.sub) throw new Error('The token names nobody')
  return payload
}

// A sign-in that couldn't be checked because the database didn't answer (a
// timeout, a lost connection) or the person's row couldn't be linked or read:
// 503, never 401 (the token may be fine) and never a guessed role.
const CHECK_FAILED = 'We couldn\'t check your sign-in just now. Try again in a moment.'

// ── Personal access tokens (staff MCP, migration 148) ──────────
// `mcp_` + 40 hex chars, stored as a sha256 hash in ai_access_tokens. A
// token stands for one user in one tenant and goes through the same role
// and module checks as that user's own login. It is accepted only by
// routes that opt in (config.allowAccessToken: the staff MCP endpoint)
// and by the server's own internal calls (app.inject from the AI tools,
// marked with INTERNAL_CALL_SECRET), never by the admin API directly.
export const ACCESS_TOKEN_PREFIX = 'mcp_'
export const INTERNAL_CALL_HEADER = 'x-maca-internal'
export const INTERNAL_CALL_SECRET = randomBytes(24).toString('hex')

/**
 * Who a guest is, for counting what one visitor may do: their address, or for a
 * booking made for them by the chat (an in-process call, whose address is this
 * server's) the visitor the chat names. Null when nobody knows.
 */
export const VISITOR_HEADER = 'x-maca-visitor'
export const visitorOf = req => (req.headers[INTERNAL_CALL_HEADER] === INTERNAL_CALL_SECRET ? req.headers[VISITOR_HEADER] || null : req.ip)
// Background work acting as one person (the task notices, migration 262):
// "Bearer internal-as:<users.id>" with X-Tenant-Id, accepted only on the
// server's own in-process calls (INTERNAL_CALL_SECRET, random per process,
// never sent anywhere), so nothing outside the process can use it.
export const INTERNAL_AS_PREFIX = 'internal-as:'

export function newAccessToken() {
  const token = ACCESS_TOKEN_PREFIX + randomBytes(20).toString('hex')
  return { token, hash: hashAccessToken(token), prefix: token.slice(0, 10) }
}

export function hashAccessToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function accessTokenAllowed(req) {
  if (req.headers[INTERNAL_CALL_HEADER] === INTERNAL_CALL_SECRET) return true
  return req.routeOptions?.config?.allowAccessToken === true
}

async function authenticateAccessToken(req, reply, token) {
  if (!accessTokenAllowed(req)) {
    return reply.code(401).send({ error: 'Access tokens only work with the MCP connector' })
  }
  // System mode: the token is what says which tenant this is.
  const [row] = await systemSql`
    SELECT id, tenant_id, user_id, expires_at, read_only FROM ai_access_tokens
     WHERE token_hash = ${hashAccessToken(token)} AND revoked_at IS NULL
     LIMIT 1
  `
  if (!row) return reply.code(401).send({ error: 'Invalid or revoked access token' })
  // Tokens expire (migration 179): 30 to 365 days after they were made.
  if (row.expires_at && new Date(row.expires_at) <= new Date()) {
    return reply.code(401).send({ error: 'This access token has expired. Make a new one on the Pepper page (Connect).' })
  }
  const [tenant] = await sql`SELECT id FROM tenants WHERE id = ${row.tenant_id} AND is_active = true LIMIT 1`
  if (!tenant) return reply.code(401).send({ error: 'Invalid or revoked access token' })
  const [user] = await withTenant(row.tenant_id, tx => tx`
    SELECT id, auth0_user_id, email, role, is_active FROM users
     WHERE id = ${row.user_id} AND tenant_id = ${row.tenant_id}
     LIMIT 1
  `)
  if (!user || !user.is_active || !user.auth0_user_id) {
    return reply.code(403).send({ error: 'The person this access token belongs to no longer has access' })
  }
  // A platform admin's token passes requirePlatformAdmin() and nothing else
  // of a platform admin's: a token is not a sign-in, so Manage on every
  // module, every requireRole() and the cross-tenant views
  // (req.isPlatformAdmin) stay with the sign-in, and the token has its
  // person's own role and levels in its group. Looked up on every request,
  // never kept on the token row, so taking someone off platform_admins
  // reaches their tokens on the next call.
  const [platformAdmin] = await sql`
    SELECT id FROM platform_admins WHERE auth0_user_id = ${user.auth0_user_id} AND is_active = true LIMIT 1
  `
  req.user = {
    sub: user.auth0_user_id, email: user.email, role: user.role,
    isPlatformAdmin: false, accessTokenId: row.id, accessTokenReadOnly: !!row.read_only,
  }
  req.tenantId           = row.tenant_id
  req.auth0OrgId         = null
  req.isPlatformAdmin    = false
  req.platformAdminToken = !!platformAdmin
  systemSql`UPDATE ai_access_tokens SET last_used_at = now() WHERE id = ${row.id} AND tenant_id = ${row.tenant_id}`.catch(() => {})
}

/** An in-process call acting as one person (INTERNAL_AS_PREFIX). */
async function authenticateInternalAs(req, reply, userId) {
  if (req.headers[INTERNAL_CALL_HEADER] !== INTERNAL_CALL_SECRET) {
    return reply.code(401).send({ error: 'Missing authorization header' })
  }
  const tenantId = requestedTenantHeader(req)
  if (!tenantId || !UUID_RE.test(userId)) return reply.code(401).send({ error: 'Missing authorization header' })
  const [user] = await withTenant(tenantId, tx => tx`
    SELECT auth0_user_id, email, role, is_active FROM users
     WHERE id = ${userId} AND tenant_id = ${tenantId}
     LIMIT 1
  `)
  if (!user || !user.is_active || !user.auth0_user_id) return reply.code(403).send({ error: 'No such person' })
  req.user = { sub: user.auth0_user_id, email: user.email, role: user.role, isPlatformAdmin: false }
  req.tenantId        = tenantId
  req.auth0OrgId      = null
  req.isPlatformAdmin = false
}

function requestedTenantHeader(req) {
  const raw = req.headers['x-tenant-id'] || req.headers['x-platform-tenant']
  if (typeof raw !== 'string' || !UUID_RE.test(raw)) return null
  return raw
}

// Access tokens often omit `email`. Cache userinfo lookups per sub so we
// don't hit Auth0 on every API call after the first.
const emailCache = new Map() // sub -> { email, exp }

// userinfo is asked on the domain that issued the token (its verified iss,
// one of ISSUERS): a token from the custom domain goes to the custom
// domain's userinfo. Anything else falls back to the tenant's own domain,
// so a token is never sent to a host the API doesn't accept.
async function emailFromUserinfo(accessToken, issuer) {
  const base = ISSUERS.includes(issuer) ? issuer : ISSUERS[0]
  const ac = new AbortController()
  const timer = setTimeout(() => ac.abort(), 2000)
  try {
    const res = await fetch(`${base}userinfo`, {
      headers: { Authorization: `Bearer ${accessToken}` },
      signal: ac.signal,
    })
    if (!res.ok) return null
    const body = await res.json()
    return body.email || null
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

async function resolveEmail(sub, tokenEmail, accessToken, issuer) {
  if (tokenEmail) return tokenEmail
  const hit = emailCache.get(sub)
  if (hit && hit.exp > Date.now()) return hit.email
  const email = await emailFromUserinfo(accessToken, issuer)
  emailCache.set(sub, { email, exp: Date.now() + 5 * 60_000 })
  return email
}

/**
 * Fastify preHandler — validates JWT, resolves tenant, attaches to request.
 *
 * Attaches:
 *   req.user            = { sub, email, role, isPlatformAdmin }
 *   req.tenantId        = uuid from our tenants table (null until a restaurant is picked)
 *   req.auth0OrgId      = Auth0 org ID if the token has one (invites / old sessions)
 *   req.isPlatformAdmin = true if the user is in platform_admins (a sign-in;
 *                         always false for an access token)
 *   req.platformAdminToken = an access token's person is in platform_admins
 *                         (honoured by requirePlatformAdmin() alone)
 *
 * A person switched in on a shared device (req.acting, set by
 * sharedDeviceGuard() below) gets none of req.isPlatformAdmin's platform-wide
 * powers: those branches ask platformAdminInPerson(req).
 */
export async function requireAuth(req, reply) {
  const authHeader = req.headers.authorization
  if (!authHeader?.startsWith('Bearer ')) {
    return reply.code(401).send({ error: 'Missing authorization header' })
  }
  const token = authHeader.slice(7)

  // The token itself: a bad, expired or foreign one is 401.
  let payload = null
  if (!token.startsWith(ACCESS_TOKEN_PREFIX) && !token.startsWith(INTERNAL_AS_PREFIX)) {
    try {
      payload = await verifyAccessToken(token)
    } catch (err) {
      req.log.warn({ err: err?.message || err }, 'Auth failed')
      return reply.code(401).send({ error: 'Invalid or expired token' })
    }
  }

  // Everything after is the database: a timeout or a lost connection is 503
  // (try again), never 401 and never a role guessed from the token.
  try {
    if (token.startsWith(ACCESS_TOKEN_PREFIX)) return await authenticateAccessToken(req, reply, token)
    if (token.startsWith(INTERNAL_AS_PREFIX)) return await authenticateInternalAs(req, reply, token.slice(INTERNAL_AS_PREFIX.length))
    const done = await identify(req, reply, payload, token)
    if (done) return done
  } catch (err) {
    req.log.warn({ err: err?.message || err }, 'Sign-in check failed')
    return reply.code(503).send({ error: CHECK_FAILED })
  }
  // A shared device (migration 280): a change needs the person's PIN first.
  return sharedDeviceGuard(req, reply)
}

/**
 * requireAuth's database part for a verified token: platform admin, the
 * group (X-Tenant-Id or the org claim), and the person's row in it. Returns
 * the reply when it refused; throws when the database failed.
 */
async function identify(req, reply, payload, token) {
  // Try the custom claim first (injected by Auth0 Login Action).
  // Fall back to the standard `org_id` claim that Auth0 always includes
  // when a user logs in within an organisation — used for invite
  // acceptance and as a fallback when no X-Tenant-Id header is sent.
  const auth0OrgId = payload[`${CLAIM_NS}tenant_id`] ?? payload.org_id ?? null
  const role       = payload[`${CLAIM_NS}role`] ?? 'operator'
  const auth0Sub   = payload.sub
  let email        = payload[`${CLAIM_NS}email`] ?? payload.email ?? null

  // Check platform admin status (global — not tenant-scoped). 3s race timeout
  // so a stuck DB query can never produce ERR_EMPTY_RESPONSE upstream.
  const [platformAdmin] = await Promise.race([
    sql`
      SELECT id FROM platform_admins
       WHERE auth0_user_id = ${auth0Sub}
         AND is_active = true
       LIMIT 1
    `,
    new Promise((_, rej) => setTimeout(() => rej(new Error('platform_admins lookup timeout')), 3000)),
  ])
  const isPlatformAdmin = !!platformAdmin

  if (!email && auth0Sub && !isPlatformAdmin) {
    email = await resolveEmail(auth0Sub, email, token, payload.iss)
  }

  // Resolve restaurant:
  //   1. X-Tenant-Id (or legacy X-Platform-Tenant) if the caller is a
  //      member of that tenant — or a platform admin.
  //   2. Else Auth0 org claim (invite links / leftover org sessions).
  // A stale/foreign header is ignored rather than 401, so a leftover
  // localStorage pick cannot bounce the user into a login loop.
  let tenantId = null
  const requestedId = requestedTenantHeader(req)

  if (requestedId) {
    const [tenant] = await Promise.race([
      sql`
        SELECT id FROM tenants
         WHERE id = ${requestedId} AND is_active = true
         LIMIT 1
      `,
      new Promise((_, rej) => setTimeout(() => rej(new Error('tenants lookup timeout')), 3000)),
    ])
    if (tenant && (isPlatformAdmin || await isMember(auth0Sub, email, tenant.id))) {
      tenantId = tenant.id
    } else if (tenant && !isPlatformAdmin) {
      req.log.warn({ requestedId, sub: auth0Sub }, 'Ignoring X-Tenant-Id — not a member')
    }
  }

  if (!tenantId && auth0OrgId) {
    const [tenant] = await Promise.race([
      sql`
        SELECT id FROM tenants
         WHERE auth0_org_id = ${auth0OrgId}
           AND is_active = true
        LIMIT 1
      `,
      new Promise((_, rej) => setTimeout(() => rej(new Error('tenants lookup timeout')), 3000)),
    ])
    if (tenant) tenantId = tenant.id
    else if (!isPlatformAdmin) {
      req.log.warn({ auth0OrgId, sub: auth0Sub }, 'Tenant lookup failed for org claim')
    }
  }

  // Reconcile local user row with Auth0 identity.
  //
  // Runs for ALL authenticated users who have a tenant context —
  // including platform admins (they may also have an invited users row
  // in the tenant and need their auth0_user_id linked on first login).
  //
  // For tenant users:
  //   1. Already linked → bump last_login_at, use local role.
  //   2. First login after invite (auth0_user_id NULL, email matches) → link sub.
  //      A sub is unique per group (migration 348), so one person can be
  //      linked in several groups, each with its own row and role.
  //   3. is_active=false locally → deny.
  //   4. No users row found after full reconcile attempt → deny non-platform-admins
  //      (user was never invited). Platform admins operate fine without a row.
  //
  // Both reads use Promise.race timeouts so a stuck DB query can never
  // produce ERR_EMPTY_RESPONSE upstream. A timeout or error throws, and
  // requireAuth answers 503: the role is never guessed from the token.
  // last_login_at is fire-and-forget.
  let dbRole = null
  if (tenantId && auth0Sub) {
    const withTimeout = (p, ms, label) => Promise.race([
      p,
      new Promise((_, rej) => setTimeout(() => rej(new Error(`${label} timeout`)), ms)),
    ])
    const [localUser] = await withTimeout(
      withTenant(tenantId, tx => tx`
        SELECT id, role, is_active FROM users
         WHERE auth0_user_id = ${auth0Sub} AND tenant_id = ${tenantId}
         LIMIT 1`),
      2000, 'user lookup',
    )
    let resolved = localUser
    if (!resolved && email) {
      const [linked] = await withTimeout(
        withTenant(tenantId, tx => tx`
          UPDATE users
             SET auth0_user_id = ${auth0Sub}, last_login_at = now()
           WHERE tenant_id = ${tenantId}
             AND lower(email) = lower(${email})
             AND auth0_user_id IS NULL
          RETURNING id, role, is_active`),
        2000, 'invite link',
      )
      if (linked) resolved = linked
    }
    if (resolved) {
      if (!resolved.is_active) {
        return reply.code(403).send({ error: 'Your account has been deactivated' })
      }
      dbRole = resolved.role
      withTenant(tenantId, tx => tx`UPDATE users SET last_login_at = now() WHERE id = ${resolved.id}`)
        .catch(e => req.log.warn({ err: e }, 'last_login_at update failed'))
    } else if (!isPlatformAdmin) {
      // Block users who logged into the org but were never invited.
      // Platform admins operate without a tenant users row — allow through.
      return reply.code(403).send({ error: 'Your account has not been set up for this organisation. Ask your administrator to invite you.' })
    }
  }

  req.user = {
    sub:             auth0Sub,
    email,
    role:            isPlatformAdmin ? 'owner' : (dbRole ?? role),
    isPlatformAdmin,
  }
  req.tenantId       = tenantId
  req.auth0OrgId     = auth0OrgId
  req.isPlatformAdmin = isPlatformAdmin
  return null
}

/**
 * Whether the caller has one of these roles in the group: the signed-in
 * account (a platform admin has every role) and, with an office PIN person
 * switched in on a shared device, that person too. requireRole() is this as
 * a guard; a role rule inside a route (team.js: only an owner invites or
 * promotes an owner) asks it, never req.user.role alone, which is the
 * account's (18 Dec 2026).
 */
export function hasRole(req, ...roles) {
  // Platform admins pass all role gates, except as someone else on a
  // shared device: an office PIN person's own role must pass too.
  const accountOk = !!req.isPlatformAdmin || roles.includes(req.user?.role)
  const personOk = req.acting?.kind !== 'office' || roles.includes(req.acting.role)
  return accountOk && personOk
}

/**
 * Role guard factory. Checks the RBAC hierarchy (hasRole()).
 * Platform admins bypass all role checks.
 *
 * @example
 *   preHandler: [requireAuth, requireRole('admin', 'owner')]
 *   // allows admin, owner, and platform admins
 */
export function requireRole(...roles) {
  return async function (req, reply) {
    if (!hasRole(req, ...roles)) {
      return reply.code(403).send({ error: 'Insufficient permissions' })
    }
  }
}

/**
 * A platform admin in person: the sign-in is one (req.isPlatformAdmin) and
 * nobody is switched in on a shared device (req.acting, a till or office
 * PIN). Someone switched in on a tablet a platform admin signed in is held
 * to their own place in the group, never the platform's (15 Dec 2026), even
 * when they are a platform admin themselves: a PIN on a venue's tablet is not
 * their sign-in (Pepper's isPlatformAdminPerson() says the same). Every
 * branch that opens something platform-wide (other groups' rows, platform
 * pages, platform-only fields) asks this, never req.isPlatformAdmin alone.
 */
export const platformAdminInPerson = req => !!req.isPlatformAdmin && !req.acting

/**
 * Platform admin guard — only platform admins pass: a sign-in in person
 * (platformAdminInPerson(): never someone switched in on a shared device)
 * or a platform admin's access token (req.platformAdminToken, read here and
 * nowhere else; a token never has a person switched in).
 *
 * So no platform change is made on a shared device at all, not even by the
 * platform admin who signed it in: with nobody switched in a change is
 * refused first for want of a person (sharedDeviceGuard(), person_needed),
 * and anyone switched in, the platform admin by their own PIN included, is
 * refused here. Reads with nobody switched in stay the signed-in account's.
 *
 * MUST be async. A sync hook with no `done` parameter chains
 * unreliably in Fastify v4 preHandler arrays — the next hook
 * (route handler) sometimes never runs.
 */
export async function requirePlatformAdmin(req, reply) {
  if (req.acting) {
    return reply.code(403).send({ error: 'Platform admin access required: not as someone switched in on a shared device' })
  }
  if (!platformAdminInPerson(req) && !req.platformAdminToken) {
    return reply.code(403).send({ error: 'Platform admin access required' })
  }
}

/**
 * Module-level permission gate. Reads tenant_modules + the
 * caller's tenant_roles permissions and rejects with 403 if:
 *   - the module is disabled at the tenant level, OR
 *   - the caller's role permission for that module is below the required level.
 *
 * Platform admins always pass.
 *
 * Required level: 'view' (default), 'use' (the everyday work, on modules that
 * offer it: workLevel() in config/modules.js) or 'manage'.
 *
 * @example
 *   preHandler: [requireAuth, requirePermission('cash_recon', 'manage')]
 */
const MODULE_LABEL = Object.fromEntries(MODULES.map(m => [m.key, m.label]))

/**
 * "Your role can view Cash reconciliation but not change it." Use short of
 * Manage names the level needed, not "set up": on Purchasing, Manage is also
 * sending purchase orders and booking deliveries in (29 Nov 2026).
 */
function permissionMessage(moduleKey, actual, required) {
  const label = MODULE_LABEL[moduleKey] ?? moduleKey
  if (actual === 'use' && required === 'manage') return `Your role can use ${label}, but this needs ${label} at Manage.`
  if (actual === 'view' && (required === 'manage' || required === 'use')) return `Your role can view ${label} but not change it.`
  return `Your role doesn't have access to ${label}.`
}

/**
 * The caller's effective level ('none' | 'view' | 'use' | 'manage') for a module:
 * 'none' when the tenant has the module switched off, else the role's
 * permission (custom role first, then the built-in role for users.role,
 * then the registry default). Platform admins always get 'manage', except
 * as an office PIN person on a shared device (req.acting): then the lower of
 * the account's level and the person's own.
 */
export async function permissionLevel(req, moduleKey) {
  // Someone limited to certain venues has no more than View on what is the group's.
  const own = mostNow(moduleKey, await accountLevel(req, moduleKey))
  // An office PIN person on a shared device (middleware/sharedDevice.js):
  // never more than their own role, nor more than the signed-in account.
  if (req.acting?.kind === 'office' && req.tenantId) {
    const theirs = (await levelsForUser(req.tenantId, req.acting.userId, [moduleKey]))[moduleKey]
    return lowerLevel(own, theirs)
  }
  return own
}

const lowerLevel = (a, b) => ((PERMISSION_RANK[a] ?? 0) <= (PERMISSION_RANK[b] ?? 0) ? a : b)

/** One person's levels by their users.id (the person switched in on a shared device). */
export async function levelsForUser(tenantId, userId, moduleKeys) {
  const keys = [...new Set(moduleKeys)]
  const { off, permRow } = await withTenant(tenantId, async tx => {
    const rows = await tx`
      SELECT module_key FROM tenant_modules
       WHERE tenant_id = ${tenantId} AND module_key = ANY(${keys}::text[]) AND NOT is_enabled`
    const [permRow] = await tx`
      SELECT COALESCE(r_custom.permissions, r_builtin.permissions, '{}'::jsonb) AS permissions,
             COALESCE(r_custom.key, r_builtin.key, u.role::text) AS role_key
        FROM users u
   LEFT JOIN tenant_roles r_custom  ON r_custom.id  = u.custom_role_id
   LEFT JOIN tenant_roles r_builtin ON r_builtin.tenant_id = u.tenant_id
                                   AND r_builtin.key       = u.role::text
                                   AND r_builtin.is_builtin = true
       WHERE u.id = ${userId} AND u.tenant_id = ${tenantId} AND u.is_active = true
       LIMIT 1`
    return { off: new Set(rows.map(r => r.module_key)), permRow }
  })
  if (!permRow) return Object.fromEntries(keys.map(k => [k, 'none']))
  return Object.fromEntries(keys.map(k => [k,
    off.has(k) ? 'none' : resolvePermission(k, permRow.permissions, permRow.role_key)]))
}

/** The signed-in account's own level (permissionLevel() without a shared device's person). */
async function accountLevel(req, moduleKey) {
  if (req.isPlatformAdmin) return 'manage'
  if (!req.tenantId) return 'none'

  const { moduleRow, permRow } = await withTenant(req.tenantId, async tx => {
    const [moduleRow] = await tx`
      SELECT is_enabled FROM tenant_modules
       WHERE tenant_id = ${req.tenantId} AND module_key = ${moduleKey}
       LIMIT 1
    `
    // Default to enabled if no row exists yet (legacy tenants).
    if (moduleRow && !moduleRow.is_enabled) return { moduleRow }

    // Lookup permissions: prefer custom_role_id, fall back to built-in matching users.role.
    const [permRow] = await tx`
      SELECT COALESCE(r_custom.permissions, r_builtin.permissions, '{}'::jsonb) AS permissions,
             -- users.role when the tenant has no built-in role rows: the
             -- module defaults for that role still apply.
             COALESCE(r_custom.key, r_builtin.key, u.role::text) AS role_key
        FROM users u
   LEFT JOIN tenant_roles r_custom  ON r_custom.id  = u.custom_role_id
   LEFT JOIN tenant_roles r_builtin ON r_builtin.tenant_id = u.tenant_id
                                   AND r_builtin.key       = u.role::text
                                   AND r_builtin.is_builtin = true
       WHERE u.auth0_user_id = ${req.user.sub}
         AND u.tenant_id     = ${req.tenantId}
         AND u.is_active     = true
       LIMIT 1
    `
    return { moduleRow, permRow }
  })
  if (moduleRow && !moduleRow.is_enabled) return 'none'
  // Fall back to the module registry default for the role's key when the
  // role has no explicit entry (e.g. a module added after the role existed,
  // before its data migration ran).
  return resolvePermission(moduleKey, permRow?.permissions, permRow?.role_key)
}

/**
 * permissionLevel() for several modules at once (two queries, not two per
 * module): { [moduleKey]: 'none' | 'view' | 'use' | 'manage' }. The MCP connector
 * uses it to list only the tools a person can use.
 */
export async function permissionLevels(req, moduleKeys) {
  const own = mostOfAll(currentLimit(), await accountLevels(req, moduleKeys))
  if (req.acting?.kind === 'office' && req.tenantId) {
    const theirs = await levelsForUser(req.tenantId, req.acting.userId, moduleKeys)
    return Object.fromEntries(Object.entries(own).map(([k, v]) => [k, lowerLevel(v, theirs[k])]))
  }
  return own
}

async function accountLevels(req, moduleKeys) {
  const keys = [...new Set(moduleKeys)]
  if (req.isPlatformAdmin) return Object.fromEntries(keys.map(k => [k, 'manage']))
  if (!req.tenantId) return Object.fromEntries(keys.map(k => [k, 'none']))
  const { off, permRow } = await withTenant(req.tenantId, async tx => {
    const rows = await tx`
      SELECT module_key FROM tenant_modules
       WHERE tenant_id = ${req.tenantId} AND module_key = ANY(${keys}::text[]) AND NOT is_enabled`
    const [permRow] = await tx`
      SELECT COALESCE(r_custom.permissions, r_builtin.permissions, '{}'::jsonb) AS permissions,
             COALESCE(r_custom.key, r_builtin.key, u.role::text) AS role_key
        FROM users u
   LEFT JOIN tenant_roles r_custom  ON r_custom.id  = u.custom_role_id
   LEFT JOIN tenant_roles r_builtin ON r_builtin.tenant_id = u.tenant_id
                                   AND r_builtin.key       = u.role::text
                                   AND r_builtin.is_builtin = true
       WHERE u.auth0_user_id = ${req.user.sub}
         AND u.tenant_id     = ${req.tenantId}
         AND u.is_active     = true
       LIMIT 1`
    return { off: new Set(rows.map(r => r.module_key)), permRow }
  })
  return Object.fromEntries(keys.map(k => [k,
    off.has(k) ? 'none' : resolvePermission(k, permRow?.permissions, permRow?.role_key)]))
}

export function requirePermission(moduleKey, requiredLevel = 'view') {
  const guard = async function (req, reply) {
    if (req.isPlatformAdmin && !req.acting) return
    if (!req.tenantId) return reply.code(400).send({ error: 'No tenant context' })

    const actual = await permissionLevel(req, moduleKey)
    if ((PERMISSION_RANK[actual] ?? 0) < PERMISSION_RANK[requiredLevel]) {
      return reply.code(403).send({ error: permissionMessage(moduleKey, actual, requiredLevel) })
    }
  }
  // What it asks, for app.js to read off a route (a venue's own Stock level, middleware/stockLevel.js).
  guard.needs = { module: moduleKey, level: requiredLevel }
  return guard
}

/** Passes when the caller has `requiredLevel` on at least one of `moduleKeys`. */
export function requireAnyPermission(moduleKeys, requiredLevel = 'view') {
  return async function (req, reply) {
    if (req.isPlatformAdmin && !req.acting) return
    if (!req.tenantId) return reply.code(400).send({ error: 'No tenant context' })

    let used = null
    for (const key of moduleKeys) {
      const actual = await permissionLevel(req, key)
      if ((PERMISSION_RANK[actual] ?? 0) >= PERMISSION_RANK[requiredLevel]) return
      if (actual === 'use' && !used) used = key
    }
    const labels = moduleKeys.map(k => MODULE_LABEL[k] ?? k).join(' or ')
    // Use short of Manage says so, as permissionMessage() does (a supervisor sending a purchase order).
    if (used && requiredLevel === 'manage') {
      return reply.code(403).send({ error: `Your role can use ${MODULE_LABEL[used] ?? used}, but this needs ${labels} at Manage.` })
    }
    return reply.code(403).send({ error: requiredLevel !== 'view'
      ? `Your role can't change this: it needs ${labels}.`
      : `Your role doesn't have access to ${labels}.` })
  }
}
