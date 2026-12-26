// src/services/stripeConnect.js
//
// The group's Stripe account. Two ways, set per group by a platform admin
// on the Platform page (tenants.stripe_mode, migration 332):
//
//   connect (the default)  linked to the platform with Stripe Connect
//       (migration 215). Standard accounts and direct charges: the group is
//       the merchant of record and sees its payments, payouts and disputes in
//       its own Stripe dashboard; the platform takes its online ordering fee
//       (tenants.ordering_fee_percent) as an application fee. Every call is
//       made with the platform's secret key and the group's account in the
//       Stripe-Account header; one Connect webhook for every group.
//   own  the group's own Stripe account, not related to the platform's: the
//       group's owner or admin saves the account's secret (or restricted) key
//       and publishable key (saveOwnKeys(): checked with Stripe, a webhook
//       endpoint made on the account pointing at
//       /webhooks/payments/stripe-own/<token>, its signing secret kept
//       sealed). Calls use the group's key and no Stripe-Account header; no
//       platform fee (Stripe allows an application fee only through Connect).
//
// stripeFor(tenantId) is the one place every payment path learns which: {
// mode, ready, publishable_key, account (the Stripe-Account header, connect
// only), key (the group's secret, own only), account_id (the account the
// payments go to, stored with each payment as stripe_account), fee_allowed,
// via ({ account, key }, spread into stripeCall()), problem (own mode not
// ready: why) }. A payment already taken is read, cancelled or refunded with
// stripeForAccount(tenantId, the account id and mode stored with it): the
// credentials that reach that account now (reach(): through Connect any
// account the group connected; on its own account, that account with keys of
// the same mode), else null (refused: refund it in that account's Stripe
// dashboard).
//
// Used by online ordering (paymentGateways/stripe.js), booking deposits
// (depositSvc.js), gift vouchers sold on the website (voucherSales.js) and
// Stripe Terminal card machines on tills and kiosks whose card account is in
// connect mode, that is through the group's account in either mode
// (cardMachines/stripe.js, cardSvc.js cardAccount()).
//
// The platform's keys: saved on the Platform page (platform_secrets
// 'stripe_secret_key' / 'stripe_publishable_key' / 'stripe_webhook_secret',
// sealed), else STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY /
// STRIPE_CONNECT_WEBHOOK_SECRET in api/.env. Each API process keeps them
// for KEYS_TTL_MS, like the Anthropic key (ai/apiKey.js).
//
// tenants: stripe_account_id (made by Connect Stripe here, or typed on the
// Platform page) and what Stripe last said about it (charges_enabled,
// details_submitted, account name, checked_at, the site's addresses
// registered for Apple Pay / Google Pay), kept fresh by refreshAccount()
// and the account.updated webhook; stripe_own_* for own mode (migration 332).

import { createHmac, createHash, timingSafeEqual, randomUUID, randomBytes } from 'node:crypto'
import { sql, systemSql as systemPool, withSystem } from '../config/db.js'
import { atPracticeLocation } from './practice.js'
import { asSystem } from '../config/venueLimit.js'
import { env } from '../config/env.js'
import { seal, unseal } from './vault.js'
import { formEncode, providerMessage } from './cardMachines/http.js'
import { httpError } from '../middleware/error.js'
import { officeOrigin } from './platformHost.js'

// The group's own Stripe account (tenants, platform_secrets, tenant_site): nothing here is a
// venue's, so someone limited to certain venues may set it off by a refund or a deposit.
const systemSql = Object.assign((...q) => asSystem('the group\'s Stripe account', () => systemPool(...q)), { json: v => systemPool.json(v) })

const VERSION     = '2024-06-20'
const TIMEOUT_MS  = 20_000
const KEYS_TTL_MS = 15_000
const SIGNATURE_TOLERANCE_S = 300

export const STRIPE_KEYS = {
  secret:      { name: 'stripe_secret_key',      env: 'STRIPE_SECRET_KEY',             label: 'Secret key' },
  publishable: { name: 'stripe_publishable_key', env: 'STRIPE_PUBLISHABLE_KEY',        label: 'Publishable key' },
  webhook:     { name: 'stripe_webhook_secret',  env: 'STRIPE_CONNECT_WEBHOOK_SECRET', label: 'Connect webhook signing secret' },
}

// ── The platform's keys ───────────────────────────────────────

let cached = null   // { keys: { secret, publishable, webhook }, source: {...}, at }

/** The platform's Stripe keys now (saved on the Platform page, else .env). */
export async function platformKeys() {
  if (cached && Date.now() - cached.at < KEYS_TTL_MS) return cached
  let rows = []
  try {
    rows = await sql`SELECT name, value FROM platform_secrets WHERE name IN ${sql(Object.values(STRIPE_KEYS).map(k => k.name))}`
  } catch { rows = [] }
  const saved = Object.fromEntries(rows.map(r => [r.name, r.value]))
  const keys = {}
  const source = {}
  for (const [k, def] of Object.entries(STRIPE_KEYS)) {
    const fromDb = saved[def.name] ? unseal(saved[def.name]) : null
    const fromEnv = env[def.env] || null
    keys[k] = fromDb || fromEnv
    source[k] = fromDb ? 'platform' : fromEnv ? 'env' : null
  }
  cached = { keys, source, at: Date.now() }
  return cached
}

export function forgetPlatformKeys() { cached = null }

/** 'test' | 'live' for a Stripe key by its prefix, else null. */
export const keyMode = key => /_test_/.test(key || '') ? 'test' : /_live_/.test(key || '') ? 'live' : null
const modeOf = keyMode

/** Whether Connect can be used: a real-looking secret key and a publishable key of the same mode. */
export async function platformReady() {
  const { keys } = await platformKeys()
  return !!(keys.secret && keys.publishable && /^(sk|rk)_(test|live)_/.test(keys.secret) &&
    /^pk_(test|live)_/.test(keys.publishable) && modeOf(keys.secret) === modeOf(keys.publishable))
}

/** What the Platform page shows: where each key comes from and its last four, never a key. */
export async function platformKeysInfo() {
  const { keys, source } = await platformKeys()
  const [{ n, own } = { n: 0, own: 0 }] = await sql`
    SELECT count(*) FILTER (WHERE stripe_account_id IS NOT NULL AND stripe_mode = 'connect')::int AS n,
           count(*) FILTER (WHERE stripe_mode = 'own')::int AS own
      FROM tenants`
  const out = {}
  for (const [k, def] of Object.entries(STRIPE_KEYS)) {
    out[k] = { label: def.label, source: source[k], hint: keys[k] ? keys[k].slice(-4) : null, env_var: def.env }
  }
  return {
    keys: out, mode: modeOf(keys.secret), ready: await platformReady(), connected_groups: n, own_groups: own,
    webhook_url: officeOrigin() + '/webhooks/payments/stripe',
  }
}

/** Saves or removes the platform's keys. `values` { secret?, publishable?, webhook? }: a string saves, null removes, missing leaves. */
export async function savePlatformKeys(values, by) {
  if (values.secret) {
    if (!/^(sk|rk)_(test|live)_/.test(values.secret)) throw httpError(400, 'A Stripe secret key starts with sk_test_ or sk_live_ (Developers, API keys)')
    // Ask Stripe whether it works before saving it.
    const r = await stripeCall('/v1/account', { key: values.secret })
    if (!r.ok) throw httpError(422, 'Stripe refused that key: ' + providerMessage(r.json, 'check it in Developers, API keys'))
  }
  if (values.publishable && !/^pk_(test|live)_/.test(values.publishable)) throw httpError(400, 'A Stripe publishable key starts with pk_test_ or pk_live_')
  if (values.webhook && !/^whsec_/.test(values.webhook)) throw httpError(400, 'A webhook signing secret starts with whsec_ (Developers, Webhooks, the endpoint, Signing secret)')
  const now = (await platformKeys()).keys
  const secret = values.secret === undefined ? now.secret : values.secret
  const publishable = values.publishable === undefined ? now.publishable : values.publishable
  if (secret && publishable && modeOf(secret) !== modeOf(publishable)) {
    throw httpError(422, 'The secret key and the publishable key must both be test keys or both live keys')
  }
  for (const [k, def] of Object.entries(STRIPE_KEYS)) {
    const v = values[k]
    if (v === undefined) continue
    if (v === null) await sql`DELETE FROM platform_secrets WHERE name = ${def.name}`
    else {
      await sql`
        INSERT INTO platform_secrets (name, value, hint, updated_by, updated_at)
        VALUES (${def.name}, ${seal(v)}, ${v.slice(-4)}, ${by || null}, now())
        ON CONFLICT (name) DO UPDATE SET value = EXCLUDED.value, hint = EXCLUDED.hint,
               updated_by = EXCLUDED.updated_by, updated_at = now()
      `
    }
  }
  forgetPlatformKeys()
  return platformKeysInfo()
}

// ── Calls to Stripe ───────────────────────────────────────────

/**
 * One call to Stripe's API with the platform's key (or `key`), on the
 * group's account when `account` is given. Returns { status, ok, json,
 * keyed } (keyed: made with a key the caller gave, a group's own, not the
 * platform's). Network trouble and Stripe's 5xx throw a 502 the caller may
 * retry.
 */
export async function stripeCall(path, { method = 'GET', form, query, account, idempotency, key } = {}) {
  const k = key || (await platformKeys()).keys.secret
  if (!k) throw httpError(503, 'Stripe isn\'t set up on this platform yet (Platform page, Payments)')
  const url = new URL(env.STRIPE_API_URL.replace(/\/+$/, '') + path)
  for (const [q, v] of Object.entries(query || {})) if (v != null) url.searchParams.set(q, v)
  const headers = { Accept: 'application/json', Authorization: 'Bearer ' + k, 'Stripe-Version': VERSION }
  if (account) headers['Stripe-Account'] = account
  if (idempotency) headers['Idempotency-Key'] = idempotency
  let body
  if (form) { headers['Content-Type'] = 'application/x-www-form-urlencoded'; body = formEncode(form) }
  let res
  try {
    res = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) })
  } catch {
    throw httpError(502, 'Stripe can\'t be reached just now: try again')
  }
  const text = await res.text()
  let json = null
  try { json = text ? JSON.parse(text) : null } catch { json = null }
  if (res.status >= 500) throw httpError(502, 'Stripe had a problem (' + res.status + '): try again')
  return { status: res.status, ok: res.ok, json, keyed: !!key }
}

/** Stripe refusing a group's own saved key (rolled, or deleted, in its Stripe dashboard): what to do, in the group's words. */
export const OWN_KEY_REFUSED_WORDS = 'Stripe doesn\'t accept your group\'s saved secret key any more (it may have been rolled): add your keys again in Your Stripe account (Online ordering setup, Card machines or Gift vouchers, Settings).'

/**
 * A Stripe reply that must be good, else a 422 with Stripe's words. A 401
 * names the key that was refused: the group's own (keyed) or the platform's.
 */
export function stripeMust(r, what) {
  if (r.ok) return r.json
  if (r.status === 401) {
    if (r.keyed) throw httpError(422, OWN_KEY_REFUSED_WORDS, { code: 'key_refused' })
    throw httpError(422, 'Stripe refused the platform\'s key (Platform page, Payments)')
  }
  throw httpError(422, providerMessage(r.json, 'Stripe refused ' + what + ' (' + r.status + ')'))
}

/**
 * Checks a webhook's Stripe-Signature header ("t=...,v1=...,v1=...") over
 * the exact bytes Stripe sent: HMAC-SHA256 of "t.body" with the endpoint's
 * signing secret, within five minutes. Returns the parsed event or throws.
 */
export function verifySignature(rawBody, header, secret, nowS = Math.floor(Date.now() / 1000)) {
  if (!secret) throw new Error('No webhook signing secret is set')
  const body = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody ?? ''))
  const parts = String(header || '').split(',').map(p => p.trim().split('='))
  const t = Number(parts.find(([k]) => k === 't')?.[1])
  const sigs = parts.filter(([k]) => k === 'v1').map(([, v]) => v || '')
  if (!Number.isFinite(t) || !sigs.length) throw new Error('No signature')
  if (Math.abs(nowS - t) > SIGNATURE_TOLERANCE_S) throw new Error('Signature too old')
  const want = createHmac('sha256', secret).update(t + '.').update(body).digest()
  const ok = sigs.some(s => {
    const got = Buffer.from(s, 'hex')
    return got.length === want.length && timingSafeEqual(got, want)
  })
  if (!ok) throw new Error('Bad signature')
  return JSON.parse(body.toString('utf8'))
}

/** A Stripe-Signature header for `body` (tests and stand-in servers). */
export function signPayload(body, secret, t = Math.floor(Date.now() / 1000)) {
  return 't=' + t + ',v1=' + createHmac('sha256', secret).update(t + '.' + body).digest('hex')
}

// ── The group's account ───────────────────────────────────────

const ACCOUNT_COLS = sql`id, name, stripe_account_id, stripe_charges_enabled, stripe_details_submitted,
  stripe_account_name, stripe_checked_at, stripe_domains, ordering_fee_percent,
  stripe_mode, stripe_own_secret, stripe_own_secret_hint, stripe_own_publishable, stripe_own_account_id,
  stripe_own_account_name, stripe_own_livemode, stripe_own_charges_enabled, stripe_own_checked_at,
  stripe_own_key_refused_at, stripe_own_webhook_id, stripe_own_webhook_secret, stripe_own_domains, stripe_own_set_by, stripe_own_set_at,
  stripe_own_accounts, is_practice`

/** The group's Stripe row, secrets still sealed (system mode). Never sent anywhere as it is: stripeView() is what a route returns. */
export async function tenantStripe(tenantId) {
  const [t] = await systemSql`SELECT ${ACCOUNT_COLS} FROM tenants WHERE id = ${tenantId}`
  // Asked for at the practice location: test payments only, as in a practice group.
  if (t && !t.is_practice && await atPracticeLocation(tenantId)) t.is_practice = true
  return t || null
}

/** The own account's secret key, unsealed; null when none is saved or it can't be read (SECRETS_KEY changed). */
function ownKey(t) {
  if (!t?.stripe_own_secret) return null
  try { return unseal(t.stripe_own_secret) } catch (err) {
    console.warn('[stripe] a group\'s own Stripe key could not be read', t.id, err?.message)
    return null
  }
}

/**
 * Stripe has said the own account can't take charges (activation not
 * finished, or charges turned off later). Live keys then can't take a
 * payment; test keys take test payments whatever Stripe says of live ones.
 * What Stripe says of the account, never of the key: a refused key is
 * stripe_own_key_refused_at.
 */
const ownChargesOff = t => !!(t?.stripe_own_account_id && !t.stripe_own_charges_enabled)

/** Stripe refused the saved secret key on Check again (rolled or deleted at Stripe). */
const ownKeyRefused = t => !!(t?.stripe_own_key_refused_at && t.stripe_own_secret)

/** Both keys saved and checked, the account known and the webhook endpoint made. */
const ownSaved = t => !!(ownKey(t) && t.stripe_own_publishable && t.stripe_own_account_id &&
  t.stripe_own_webhook_id && t.stripe_own_webhook_secret)

/**
 * Own mode is ready: the keys saved (ownSaved()), Stripe not refusing the
 * secret key (ownKeyRefused(), set by Check again on a 401), and, with live
 * keys, Stripe saying the account can take charges (as Connect needs
 * stripe_charges_enabled).
 */
function ownReady(t) {
  return !!(t?.stripe_mode === 'own' && ownSaved(t) && !ownKeyRefused(t) &&
    (t.stripe_own_livemode === false || !ownChargesOff(t)))
}

/**
 * Why own mode isn't ready, as stripeFor()'s `problem`: 'key_refused'
 * (Stripe refused the saved secret key on Check again), 'charges_off' (live
 * keys, and Stripe says the account can't take charges yet), 'keys' (none
 * saved, or not all of them); null when ready.
 */
function ownProblem(t) {
  if (ownReady(t)) return null
  if (ownKeyRefused(t)) return 'key_refused'
  if (ownSaved(t) && ownChargesOff(t)) return 'charges_off'
  return 'keys'
}

/**
 * Own mode not ready, in the office's words, for `problem` (stripeFor()'s):
 * a refused key, Stripe not taking charges on the account yet, or no keys.
 * `where`: the page whose Your Stripe account card the person opens.
 */
export function ownProblemWords(problem, where = 'Online ordering setup, Card machines or Gift vouchers, Settings') {
  if (problem === 'key_refused') return OWN_KEY_REFUSED_WORDS
  if (problem === 'practice') return 'This is a practice group: it takes test payments only'
  if (problem === 'charges_off') {
    return 'Stripe can\'t take payments on your Stripe account yet: finish activating it in your Stripe dashboard, then press Check again (' + where + ', Your Stripe account)'
  }
  return 'Add your Stripe account\'s keys first (' + where + ', Your Stripe account)'
}

/** A 422 in ownProblemWords(), its code the problem ('own_keys' for no keys), for a stripeFor() answer in own mode that isn't ready. */
export function ownNotReadyError(s, where) {
  const code = ['key_refused', 'charges_off', 'practice'].includes(s.problem) ? s.problem : 'own_keys'
  return httpError(422, ownProblemWords(s.problem, where), { code })
}

/** true for live payments, false for test ones, null when the key's mode isn't known. */
const liveOf = key => keyMode(key) === 'live' ? true : keyMode(key) === 'test' ? false : null

async function credentialsOf(t) {
  const s = await groupCredentials(t)
  // A practice group (services/practice.js) takes test payments only.
  if (!t?.is_practice || s.livemode === false) return s
  return { ...s, ready: false, publishable_key: null, key: null, via: null, problem: 'practice' }
}

async function groupCredentials(t) {
  if (t?.stripe_mode === 'own') {
    const ready = ownReady(t)
    const key = ready ? ownKey(t) : null
    return {
      mode: 'own', ready, publishable_key: ready ? t.stripe_own_publishable : null,
      account: null, key, account_id: t.stripe_own_account_id || null,
      livemode: t.stripe_own_livemode ?? null,
      fee_allowed: false, via: ready ? { account: null, key } : null,
      problem: ownProblem(t),
    }
  }
  const account = t?.stripe_account_id || null
  const ready = !!(account && t.stripe_charges_enabled && await platformReady())
  return {
    mode: 'connect', ready, publishable_key: ready ? (await platformKeys()).keys.publishable : null,
    account, key: null, account_id: account,
    livemode: liveOf((await platformKeys()).keys.secret),
    fee_allowed: true, via: account ? { account, key: null } : null,
    problem: null,
  }
}

/**
 * The group's Stripe credentials now: the one source for every payment path
 * (online orders, deposits, voucher sales, card machines through the group's
 * account, Apple Pay / Google Pay domains). Returns
 *   { mode: 'connect' | 'own', ready, publishable_key,
 *     account      the Stripe-Account header (connect only, else null),
 *     key          the group's secret key (own only, while ready, else null),
 *     account_id   the account payments go to (either mode): stored with
 *                  each payment as stripe_account,
 *     livemode     true for live payments, false for test ones (null when
 *                  the key's mode isn't known): stored with each payment
 *                  as stripe_livemode,
 *     fee_allowed  the platform's fee may be taken (connect only),
 *     via          { account, key } to spread into stripeCall(), or null,
 *     problem      own mode not ready: 'key_refused' | 'charges_off' |
 *                  'keys' (ownProblem(); words: ownProblemWords(),
 *                  ownNotReadyError()), else null }
 * ready: connect = linked, Stripe says it can take payments and the
 * platform's keys are set; own = ownReady().
 */
export async function stripeFor(tenantId) {
  return credentialsOf(await tenantStripe(tenantId))
}

/** The refusal when a payment's account isn't one the group can reach now. */
export const ELSEWHERE_WORDS = 'This payment was taken on a Stripe account your group doesn\'t use here any more: refund it in that account\'s Stripe dashboard.'

/**
 * The refusal when a payment was taken in Stripe's other mode (test keys
 * then, live now, or the other way round). `mode` 'own': the group's own keys
 * changed; 'connect': the platform's keys did (a group on Connect has none of
 * its own). Either way the payment is in the group's Stripe dashboard.
 */
export function otherModeWords(livemode, mode) {
  const whose = mode === 'own' ? 'your group\'s Stripe keys' : 'the platform\'s Stripe keys'
  return livemode
    ? 'This payment was taken with live Stripe keys, and ' + whose + ' are test keys now: refund it in your Stripe dashboard, with Test mode off.'
    : 'This was a test payment, and ' + whose + ' are live keys now: refund it in your Stripe dashboard, with Test mode on.'
}

/**
 * Whether a payment already taken can be reached now, from the account id
 * and mode stored with it: { via } (to spread into stripeCall()) or
 * { words } (why not, for the office).
 *   own mode     the group's own key, for a payment on its own account in
 *                the same mode (test or live) as the key saved now.
 *   connect      the platform's key with the payment's account in the
 *                Stripe-Account header: any account the group connected,
 *                the current one or one it unlinked or replaced by
 *                connecting again (Unlink only clears our row; the account
 *                stays connected at Stripe, which refuses the call itself
 *                if the link is gone). Never an account the group used in
 *                own mode (stripe_own_accounts), which the platform's key
 *                can't reach. A payment with no account stored (none
 *                before migration 215) counts as the connected account's.
 * A payment whose mode isn't stored (before migration 332) isn't checked.
 */
async function reach(tenantId, accountId, livemode = null) {
  const t = await tenantStripe(tenantId)
  if (!t) return { words: ELSEWHERE_WORDS }
  const otherMode = now => livemode != null && now != null && livemode !== now
  if (t.stripe_mode === 'own') {
    const key = ownKey(t)
    if (!key || !accountId || accountId !== t.stripe_own_account_id) return { words: ELSEWHERE_WORDS }
    if (otherMode(t.stripe_own_livemode)) return { words: otherModeWords(livemode, 'own') }
    return { via: { account: null, key } }
  }
  const account = accountId || t.stripe_account_id
  if (!account) return { words: ELSEWHERE_WORDS }
  if (account !== t.stripe_account_id && (t.stripe_own_accounts || []).includes(account)) return { words: ELSEWHERE_WORDS }
  if (otherMode(liveOf((await platformKeys()).keys.secret))) return { words: otherModeWords(livemode, 'connect') }
  return { via: { account, key: null } }
}

/**
 * The credentials for a payment already taken (read it, cancel it, refund
 * it), from the account id stored with it (stripe_account, or an order
 * payment's raw.account) and its mode (stripe_livemode, raw.livemode):
 * { account, key } for spreading into stripeCall(), or null when the group
 * can't reach that account any more (see reach(): it moved between Connect
 * and its own account, to another own account, or between test and live
 * keys; the payment is still at Stripe, in that account's dashboard).
 */
export async function stripeForAccount(tenantId, accountId, livemode = null) {
  return (await reach(tenantId, accountId, livemode)).via || null
}

/** Why a payment's account can't be reached now (the office's words, for a page to show in place of Refund), or null when it can. */
export async function stripeRefusal(tenantId, accountId, livemode = null) {
  return (await reach(tenantId, accountId, livemode)).words || null
}

/** stripeForAccount(), or a 409 (code stripe_elsewhere) in words that send the person to that account's Stripe dashboard. */
export async function mustStripeForAccount(tenantId, accountId, livemode = null) {
  const r = await reach(tenantId, accountId, livemode)
  if (!r.via) throw httpError(409, r.words, { code: 'stripe_elsewhere' })
  return r.via
}

/**
 * What the payment gateways and card machines need to know about the group
 * (paymentGateways/index.js checkoutGateways()): { tenant: { id,
 * stripe_account_id, stripe_ready, stripe } }, stripe being stripeFor()'s
 * answer and the other two read from it.
 */
export async function paymentContext(tenantId) {
  const s = await stripeFor(tenantId)
  return { tenant: { id: tenantId, stripe_account_id: s.account_id, stripe_ready: s.ready, stripe: s } }
}

const last4 = v => (v ? String(v).slice(-4) : null)

/** What Ordering setup, Card machines and Gift vouchers > Settings show: hints only, never a key. */
export async function stripeView(t) {
  const s = await credentialsOf(t)
  const own = s.mode === 'own'
  const ownMode = t?.stripe_own_livemode == null ? null : t.stripe_own_livemode ? 'live' : 'test'
  const mode = own ? ownMode : modeOf((await platformKeys()).keys.secret)
  const pct = t?.ordering_fee_percent != null ? Number(t.ordering_fee_percent) : 0
  return {
    stripe_mode:       s.mode,
    platform_ready:    await platformReady(),
    mode,
    connected:         !!t?.stripe_account_id,
    account_id:        t?.stripe_account_id || null,
    account_name:      t?.stripe_account_name || null,
    charges_enabled:   !!t?.stripe_charges_enabled,
    details_submitted: !!t?.stripe_details_submitted,
    checked_at:        t?.stripe_checked_at || null,
    domains:           (own ? t?.stripe_own_domains : t?.stripe_domains) || [],
    // No platform fee on the group's own account: Stripe takes one only through Connect.
    fee_percent:       s.fee_allowed ? pct : 0,
    ready:             s.ready,
    dashboard_url:     'https://dashboard.stripe.com/' + (mode === 'test' ? 'test/' : '') + 'payments',
    own: own ? {
      saved:            !!t.stripe_own_secret,
      account_id:       t.stripe_own_account_id || null,
      account_name:     t.stripe_own_account_name || null,
      mode:             ownMode,
      secret_hint:      t.stripe_own_secret_hint || null,
      publishable_hint: last4(t.stripe_own_publishable),
      webhook_ready:    !!(t.stripe_own_webhook_id && t.stripe_own_webhook_secret),
      charges_enabled:  !!t.stripe_own_charges_enabled,
      // Stripe says the account can't take charges yet: live keys aren't ready (test keys still are).
      charges_off:      ownChargesOff(t),
      // Stripe refused the saved secret key on Check again (rolled or deleted): not ready, add the keys again.
      key_refused:      ownKeyRefused(t),
      key_refused_at:   ownKeyRefused(t) ? t.stripe_own_key_refused_at : null,
      checked_at:       t.stripe_own_checked_at || null,
      set_by:           t.stripe_own_set_by || null,
      set_at:           t.stripe_own_set_at || null,
    } : null,
  }
}

function nameOf(a) {
  return a?.business_profile?.name || a?.settings?.dashboard?.display_name || a?.email || null
}

/** Write what Stripe says about an account onto the group(s) using it. */
async function saveAccount(accountId, a) {
  await systemSql`
    UPDATE tenants
       SET stripe_charges_enabled = ${!!a.charges_enabled},
           stripe_details_submitted = ${!!a.details_submitted},
           stripe_account_name = ${nameOf(a)},
           stripe_checked_at = now()
     WHERE stripe_account_id = ${accountId}
  `
}

/** The account.updated webhook (and account.application.deauthorized: the group cut us off). */
export async function applyAccountEvent(type, account) {
  if (!account?.id) return
  if (type === 'account.application.deauthorized') {
    await systemSql`UPDATE tenants SET stripe_charges_enabled = false, stripe_checked_at = now() WHERE stripe_account_id = ${account.id}`
    return
  }
  await saveAccount(account.id, account)
}

/** The site's addresses, for Apple Pay / Google Pay on the Payment Element. */
async function siteDomains(tenantId) {
  const [s] = await systemSql`
    SELECT subdomain_slug, custom_domain, custom_domain_verified FROM tenant_site WHERE tenant_id = ${tenantId}
  `
  const out = []
  if (s?.subdomain_slug) out.push(s.subdomain_slug + '.' + env.PUBLIC_ROOT_DOMAIN)
  if (s?.custom_domain && s.custom_domain_verified) out.push(s.custom_domain)
  return out
}

/**
 * The site's addresses not registered yet, registered for Apple Pay / Google
 * Pay on the account `via` names (payment_method_domains: the connected
 * account in its header, or the group's own key). Returns the list to keep.
 */
async function registerDomains(tenantId, kept, via) {
  const have = new Set((kept || []).filter(d => d.ok).map(d => d.domain))
  const list = [...(kept || []).filter(d => d.ok)]
  for (const domain of await siteDomains(tenantId)) {
    if (have.has(domain)) continue
    try {
      const d = await stripeCall('/v1/payment_method_domains', { method: 'POST', ...via, form: { domain_name: domain } })
      list.push(d.ok ? { domain, id: d.json?.id || null, ok: true } : { domain, ok: false, error: providerMessage(d.json, 'Refused') })
    } catch (err) {
      list.push({ domain, ok: false, error: err.message })
    }
  }
  return list
}

/** Ask Stripe about the group's account again, and register the site's addresses once it can take payments. */
export async function refreshAccount(tenantId) {
  const t = await tenantStripe(tenantId)
  if (t?.stripe_mode === 'own') return refreshOwn(t)
  if (!t?.stripe_account_id) return stripeView(t)
  const r = await stripeCall('/v1/accounts/' + encodeURIComponent(t.stripe_account_id))
  if (r.status === 404 || r.status === 403) {
    await systemSql`UPDATE tenants SET stripe_charges_enabled = false, stripe_checked_at = now() WHERE id = ${tenantId}`
    throw httpError(422, 'Stripe doesn\'t know that account any more, or it has stopped the link to this platform. Connect Stripe again.')
  }
  const a = stripeMust(r, 'the account')
  await saveAccount(t.stripe_account_id, a)
  if (a.charges_enabled) {
    const list = await registerDomains(tenantId, t.stripe_domains, { account: t.stripe_account_id })
    await systemSql`UPDATE tenants SET stripe_domains = ${systemSql.json(list)} WHERE id = ${tenantId}`
  }
  return stripeView(await tenantStripe(tenantId))
}

/**
 * Connect Stripe: makes the group a Standard account the first time, then a
 * one-use Stripe sign-up link (Stripe hosts the sign-up; the person comes
 * back to `returnUrl`, an expired link to `refreshUrl`).
 */
export async function onboardingLink(tenantId, { email, returnUrl, refreshUrl }) {
  let t = await tenantStripe(tenantId)
  if (!t) throw httpError(404, 'Group not found')
  if (t.stripe_mode === 'own') throw httpError(409, OWN_NOT_CONNECT_WORDS, { code: 'own_mode' })
  if (!await platformReady()) throw httpError(503, 'Stripe isn\'t set up on this platform yet: a platform admin adds the keys on the Platform page, Payments')
  if (!t.stripe_account_id) {
    const a = stripeMust(await stripeCall('/v1/accounts', {
      method: 'POST',
      // A double click makes one account; connecting again later (after
      // Unlink) makes a new one (Stripe keeps a key's answer for 24 hours).
      idempotency: 'mcrn-account-' + tenantId + '-' + Math.floor(Date.now() / 60_000),
      form: {
        type: 'standard', country: 'GB', email: email || undefined,
        business_profile: { name: t.name },
        metadata: { tenant_id: tenantId },
      },
    }), 'a new account')
    await systemSql`
      UPDATE tenants SET stripe_account_id = ${a.id}, stripe_charges_enabled = ${!!a.charges_enabled},
             stripe_details_submitted = ${!!a.details_submitted}, stripe_account_name = ${nameOf(a) || t.name},
             stripe_checked_at = now(), stripe_domains = '[]'::jsonb
       WHERE id = ${tenantId} AND stripe_account_id IS NULL
    `
    t = await tenantStripe(tenantId)
  }
  const link = stripeMust(await stripeCall('/v1/account_links', {
    method: 'POST',
    idempotency: 'mcrn-link-' + randomUUID(),
    form: { account: t.stripe_account_id, refresh_url: refreshUrl, return_url: returnUrl, type: 'account_onboarding' },
  }), 'the sign-up link')
  return { url: link.url, expires_at: link.expires_at ? new Date(link.expires_at * 1000).toISOString() : null }
}

/** Unlink the group's account here (the account itself stays at Stripe). */
export async function forgetAccount(tenantId) {
  await systemSql`
    UPDATE tenants SET stripe_account_id = NULL, stripe_charges_enabled = false, stripe_details_submitted = false,
           stripe_account_name = NULL, stripe_checked_at = NULL, stripe_domains = '[]'::jsonb
     WHERE id = ${tenantId}
  `
  return stripeView(await tenantStripe(tenantId))
}

/**
 * The address Stripe sends the person back to after sign-up: it must be one
 * of ours (the office or ops site on the root domain), or a local admin
 * when not in production.
 */
export function safeReturnUrl(url) {
  let u
  try { u = new URL(url) } catch { return null }
  const root = env.PUBLIC_ROOT_DOMAIN
  const ours = u.protocol === 'https:' && (u.hostname === root || u.hostname.endsWith('.' + root))
  const local = env.NODE_ENV !== 'production' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname)
  return ours || local ? u.toString() : null
}

// ── The group's own Stripe account (own mode, migration 332) ──

export const STRIPE_MODES = ['connect', 'own']

/**
 * The events the own account's webhook endpoint asks Stripe for: exactly
 * what the handlers act on (routes/orderApi.js handleStripeEvent()): an
 * online order's payment succeeded, failed or cancelled; a deposit and a
 * voucher sale paid (or cancelled); a card dispute opened or closed on a
 * voucher sale; a booking's card hold saved (setup_intent.succeeded). An
 * endpoint made before that event was added gets it when the keys are saved
 * again. Connect's account events (account.updated) have no use here.
 */
export const OWN_EVENTS = [
  'payment_intent.succeeded', 'payment_intent.payment_failed', 'payment_intent.canceled',
  'charge.dispute.created', 'charge.dispute.closed',
  // A booking's card hold saved (bookings wave 4: depositSvc.js depositWebhook()).
  'setup_intent.succeeded',
]

export const OWN_NOT_CONNECT_WORDS = 'Your group takes card payments on its own Stripe account (the platform set this): add your Stripe keys in Your Stripe account instead of connecting.'
export const NOT_OWN_WORDS = 'Your group takes card payments through Macaroonie (Stripe Connect): Stripe keys of your own can\'t be added. A platform admin can change this on the Platform page.'
const RESTRICTED_WORDS = 'A restricted key needs: Account read, PaymentIntents write, Refunds write, Webhook endpoints write, Payment method domains write, and Terminal write for card machines.'

const sha256 = text => createHash('sha256').update(String(text)).digest('hex')
const OWN_TOKEN = /^[A-Za-z0-9_-]{32,64}$/

/** The address the own account's endpoint posts to: the token is the only part that finds the group. */
export function ownWebhookUrl(token) {
  return officeOrigin() + '/webhooks/payments/stripe-own/' + token
}

/**
 * What is wrong with a secret key and a publishable key before Stripe is
 * asked, in words; null when nothing is. Both live keys or both test keys.
 */
export function ownKeysProblem(secret, publishable) {
  const s = String(secret || '').trim()
  const p = String(publishable || '').trim()
  if (!/^(sk|rk)_(test|live)_[A-Za-z0-9_]{8,}$/.test(s)) {
    return 'That isn\'t a Stripe secret key: it starts with sk_live_ (or sk_test_ for test payments), or rk_live_ for a restricted key. Stripe dashboard, Developers, API keys.'
  }
  if (!/^pk_(test|live)_[A-Za-z0-9_]{8,}$/.test(p)) {
    return 'That isn\'t a Stripe publishable key: it starts with pk_live_ (or pk_test_ for test payments). Stripe dashboard, Developers, API keys.'
  }
  const sm = keyMode(s)
  const pm = keyMode(p)
  if (sm !== pm) {
    return 'The secret key is a ' + sm + ' key and the publishable key a ' + pm + ' key: both must be live keys, or both test keys, from the same Stripe account.'
  }
  return null
}

/** Stripe's refusal of the key, in words the group can act on. */
function keyRefusal(r, doing) {
  if (r.status === 401) return 'Stripe didn\'t accept that secret key: copy it again from your Stripe dashboard (Developers, API keys). A key that was rolled stops working.'
  if (r.status === 403) return 'Stripe accepted the key but it may not ' + doing + '. ' + RESTRICTED_WORDS
  return 'Stripe refused the key: ' + providerMessage(r.json, 'try again') + '.'
}

/**
 * Takes an endpoint off the account it was made on, with the first of
 * `keys` Stripe accepts for it (a key rolled meanwhile answers 401, and the
 * next is tried). Gone already (404) counts as done. Best effort: a failure
 * is logged, never thrown.
 */
async function removeEndpoint(keys, id, log) {
  const list = (Array.isArray(keys) ? keys : [keys]).filter(Boolean)
  if (!list.length || !id) return
  let last = null
  for (const key of list) {
    try {
      const r = await stripeCall('/v1/webhook_endpoints/' + encodeURIComponent(id), { method: 'DELETE', key })
      if (r.ok || r.status === 404) return
      last = { status: r.status }
    } catch (err) {
      last = { err: err?.message }
    }
  }
  log?.warn?.({ endpoint: id, ...last }, 'Stripe: an old webhook endpoint could not be removed')
}

const PK_REFUSED_WORDS = 'Stripe didn\'t accept that publishable key: copy it again from your Stripe dashboard (Developers, API keys).'
const PK_ELSEWHERE_WORDS = 'That publishable key is from another Stripe account than the secret key (or the other of test and live): copy both keys from the same account, Developers, API keys.'

/**
 * Checks the publishable key opens the same account (and mode) as the
 * secret key, as Stripe.js will use it: a PaymentIntent made with the secret
 * key, read back with the publishable key and its client secret, then
 * cancelled (never paid; it shows in the dashboard as cancelled). Throws a
 * 422 in words; nothing is saved before it passes.
 */
async function checkPublishable(tenantId, secret, publishable, account, log) {
  const made = await stripeCall('/v1/payment_intents', {
    method: 'POST', key: secret,
    form: {
      amount: 100, currency: String(account?.default_currency || 'gbp').toLowerCase(), payment_method_types: ['card'],
      description: 'Macaroonie: checking your publishable key (cancelled at once, never paid)',
      metadata: { kind: 'key_check', tenant_id: tenantId },
    },
  })
  if (!made.ok || !made.json?.id) throw httpError(422, keyRefusal(made, 'take payments (PaymentIntents)'), { code: 'key_refused' })
  try {
    const seen = await stripeCall('/v1/payment_intents/' + encodeURIComponent(made.json.id), {
      key: publishable, query: { client_secret: made.json.client_secret },
    })
    if (seen.status === 401) throw httpError(422, PK_REFUSED_WORDS, { code: 'keys' })
    if (!seen.ok) throw httpError(422, PK_ELSEWHERE_WORDS, { code: 'keys' })
  } finally {
    try {
      const c = await stripeCall('/v1/payment_intents/' + encodeURIComponent(made.json.id) + '/cancel', { method: 'POST', key: secret })
      if (!c.ok) log?.warn?.({ pi: made.json.id, status: c.status }, 'Stripe: the key check PaymentIntent could not be cancelled')
    } catch (err) {
      log?.warn?.({ pi: made.json.id, err: err?.message }, 'Stripe: the key check PaymentIntent could not be cancelled')
    }
  }
}

const OWN_CLEAR = {
  stripe_own_secret: null, stripe_own_secret_hint: null, stripe_own_publishable: null, stripe_own_account_id: null,
  stripe_own_account_name: null, stripe_own_livemode: null, stripe_own_charges_enabled: false, stripe_own_checked_at: null,
  stripe_own_key_refused_at: null,
  stripe_own_webhook_id: null, stripe_own_webhook_secret: null, stripe_own_webhook_hash: null, stripe_own_set_by: null,
  stripe_own_set_at: null,
}

/**
 * Saves the group's own keys (own mode only): checked before Stripe is asked
 * (ownKeysProblem()), then with Stripe (GET /v1/account with the secret key:
 * whose account they open), then a webhook endpoint made on that account
 * (POST /v1/webhook_endpoints, OWN_EVENTS, at ownWebhookUrl() with a new
 * unguessable token; only its hash is kept) whose signing secret is kept.
 * The keys and the signing secret are sealed. The endpoint the old keys had
 * is removed (best effort, logged), and the site's addresses registered for
 * Apple Pay / Google Pay on the account (refreshOwn()). Returns stripeView().
 */
export async function saveOwnKeys(tenantId, { secret, publishable }, { by = null, log = null } = {}) {
  const t = await tenantStripe(tenantId)
  if (!t) throw httpError(404, 'Group not found')
  if (t.stripe_mode !== 'own') throw httpError(409, NOT_OWN_WORDS, { code: 'not_own' })
  secret = String(secret || '').trim()
  publishable = String(publishable || '').trim()
  const problem = ownKeysProblem(secret, publishable)
  if (problem) throw httpError(422, problem, { code: 'keys' })
  if (secret === (await platformKeys()).keys.secret) {
    throw httpError(422, 'That is the platform\'s own Stripe key, not your group\'s: use the keys from your own Stripe account.', { code: 'keys' })
  }
  const r = await stripeCall('/v1/account', { key: secret })
  if (!r.ok) throw httpError(422, keyRefusal(r, 'read your account'), { code: 'key_refused' })
  const account = r.json
  if (!/^acct_/.test(String(account?.id || ''))) throw httpError(422, 'Stripe didn\'t say which account that key is for: check the key and try again.', { code: 'key_refused' })
  // The publishable key must open the same account: Stripe.js can't pay a PaymentIntent of another.
  await checkPublishable(tenantId, secret, publishable, account, log)

  const token = randomBytes(24).toString('base64url')
  const ep = await stripeCall('/v1/webhook_endpoints', {
    method: 'POST', key: secret,
    form: {
      url: ownWebhookUrl(token), enabled_events: OWN_EVENTS, api_version: VERSION,
      description: 'Macaroonie: online orders, deposits and gift vouchers', metadata: { tenant_id: tenantId },
    },
  })
  if (!ep.ok) throw httpError(422, keyRefusal(ep, 'set up payment notices (webhook endpoints)'), { code: 'webhook_refused' })
  if (!/^we_/.test(String(ep.json?.id || '')) || !/^whsec_/.test(String(ep.json?.secret || ''))) {
    await removeEndpoint(secret, ep.json?.id, log)
    throw httpError(422, 'Stripe didn\'t give back the payment notices\' signing secret: try again.', { code: 'webhook_refused' })
  }

  let before
  try {
    before = await withSystem(async tx => {
      const [old] = await tx`
        SELECT stripe_mode, stripe_own_secret, stripe_own_webhook_id, stripe_own_account_id, stripe_own_livemode
          FROM tenants WHERE id = ${tenantId} FOR UPDATE`
      if (old?.stripe_mode !== 'own') throw httpError(409, NOT_OWN_WORDS, { code: 'not_own' })
      await tx`
        UPDATE tenants
           SET stripe_own_secret = ${seal(secret)}, stripe_own_secret_hint = ${secret.slice(-4)},
               stripe_own_publishable = ${publishable}, stripe_own_account_id = ${account.id},
               stripe_own_account_name = ${nameOf(account)}, stripe_own_livemode = ${keyMode(secret) === 'live'},
               stripe_own_charges_enabled = ${!!account.charges_enabled}, stripe_own_checked_at = now(),
               stripe_own_key_refused_at = NULL,
               stripe_own_webhook_id = ${ep.json.id}, stripe_own_webhook_secret = ${seal(ep.json.secret)},
               stripe_own_webhook_hash = ${sha256(token)}, stripe_own_domains = '[]'::jsonb,
               stripe_own_set_by = ${by}, stripe_own_set_at = now(), updated_at = now(),
               -- Kept for good (back on Connect too): the platform's key can't reach this account.
               stripe_own_accounts = CASE WHEN ${account.id} = ANY (stripe_own_accounts) THEN stripe_own_accounts
                                          ELSE array_append(stripe_own_accounts, ${account.id}::text) END
         WHERE id = ${tenantId}`
      return old
    })
  } catch (err) {
    await removeEndpoint(secret, ep.json.id, log)
    throw err
  }
  // The old keys' endpoint goes (on the same account or another). Keys are
  // usually changed because one was rolled, and a key rolled to expire now
  // is refused: on the same account and mode the new key removes it (it has
  // just made one, so it may), the old one only if the new one can't; on
  // another account or mode only the old key can.
  if (before?.stripe_own_webhook_id && before.stripe_own_webhook_id !== ep.json.id) {
    let oldKey = null
    try { oldKey = before.stripe_own_secret ? unseal(before.stripe_own_secret) : null } catch { oldKey = null }
    const same = before.stripe_own_account_id === account.id && before.stripe_own_livemode === (keyMode(secret) === 'live')
    await removeEndpoint(same ? [secret, oldKey] : [oldKey], before.stripe_own_webhook_id, log)
  }
  log?.info?.({ tenant: tenantId, account: account.id, by }, 'Stripe: own account keys saved')
  return refreshAccount(tenantId)
}

/** Clears the group's own keys and removes their webhook endpoint (best effort). The mode stays. */
export async function removeOwnKeys(tenantId, { by = null, log = null } = {}) {
  const t = await tenantStripe(tenantId)
  if (!t) throw httpError(404, 'Group not found')
  await clearOwn(t, log)
  log?.info?.({ tenant: tenantId, by }, 'Stripe: own account keys removed')
  return stripeView(await tenantStripe(tenantId))
}

/** Clears the own keys (and `extra` columns), then removes their endpoint from the account. */
async function clearOwn(t, log, extra = {}) {
  await systemSql`
    UPDATE tenants SET ${systemSql({ ...OWN_CLEAR, ...extra })}, stripe_own_domains = '[]'::jsonb, updated_at = now()
     WHERE id = ${t.id}`
  await removeEndpoint(ownKey(t), t.stripe_own_webhook_id, log)
}

/**
 * Ask Stripe about the own account again with its key, and register the
 * site's addresses on it. A 401 is a refused key (rolled or deleted at
 * Stripe), stored as stripe_own_key_refused_at for that key only (its sealed
 * value compared, so keys saved meanwhile aren't marked) and never as charges
 * off: what Stripe last said of the account stays as it was. A key Stripe
 * takes again clears it.
 */
async function refreshOwn(t) {
  const key = ownKey(t)
  if (!key) return stripeView(t)
  const r = await stripeCall('/v1/account', { key })
  if (r.status === 401) {
    await systemSql`
      UPDATE tenants SET stripe_own_key_refused_at = COALESCE(stripe_own_key_refused_at, now()), stripe_own_checked_at = now()
       WHERE id = ${t.id} AND stripe_own_secret = ${t.stripe_own_secret}`
    throw httpError(422, OWN_KEY_REFUSED_WORDS, { code: 'key_refused' })
  }
  if (!r.ok) throw httpError(422, keyRefusal(r, 'read your account'), { code: 'key_refused' })
  const a = r.json
  await systemSql`
    UPDATE tenants SET stripe_own_account_name = ${nameOf(a)}, stripe_own_charges_enabled = ${!!a.charges_enabled},
           stripe_own_checked_at = now(), stripe_own_key_refused_at = NULL
     WHERE id = ${t.id} AND stripe_own_account_id = ${a.id} AND stripe_own_secret = ${t.stripe_own_secret}`
  if (a.charges_enabled) {
    const list = await registerDomains(t.id, t.stripe_own_domains, { key })
    await systemSql`UPDATE tenants SET stripe_own_domains = ${systemSql.json(list)} WHERE id = ${t.id} AND stripe_own_account_id = ${a.id}`
  }
  return stripeView(await tenantStripe(t.id))
}

/**
 * The Platform page's switch (platform admins only): 'connect' or 'own'.
 * To own: the Connect link stays (unused) until the group switches back.
 * Back to connect: the own keys and signing secret are cleared and the
 * endpoint removed from the own account (best effort, logged). Payments
 * already taken stay where they were; each is refunded with the credentials
 * that reach its account now (stripeForAccount(), reach(): through Connect
 * any account the group connected, never one it used in own mode; on its own
 * account, that account with keys of the same mode), else refused in words
 * (that account's Stripe dashboard). Returns stripeView().
 */
export async function setStripeMode(tenantId, mode, { by = null, log = null } = {}) {
  if (!STRIPE_MODES.includes(mode)) throw httpError(400, 'The mode is connect or own')
  const t = await tenantStripe(tenantId)
  if (!t) throw httpError(404, 'Tenant not found')
  if (t.stripe_mode === mode) return stripeView(t)
  if (mode === 'own') {
    await systemSql`UPDATE tenants SET stripe_mode = 'own', updated_at = now() WHERE id = ${tenantId}`
  } else {
    await clearOwn(t, log, { stripe_mode: 'connect' })
  }
  log?.info?.({ tenant: tenantId, mode, by }, 'Stripe: card payments mode changed')
  return stripeView(await tenantStripe(tenantId))
}

/**
 * The group whose own webhook endpoint a token is (system mode: the token is
 * all the request has), with its signing secret and own account id; null
 * when no group in own mode has it.
 */
export async function ownWebhookTenant(token) {
  if (!OWN_TOKEN.test(String(token || ''))) return null
  const [t] = await systemSql`
    SELECT id, stripe_own_webhook_secret, stripe_own_account_id FROM tenants
     WHERE stripe_own_webhook_hash = ${sha256(token)} AND stripe_mode = 'own'`
  if (!t?.stripe_own_webhook_secret) return null
  let secret
  try { secret = unseal(t.stripe_own_webhook_secret) } catch { return null }
  return { tenantId: t.id, secret, account: t.stripe_own_account_id }
}

/**
 * Whether a webhook event about a payment of `tenantId` may be acted on.
 * `own`: the group whose own endpoint the event came in on (its token), or
 * null for the Connect endpoint. An own endpoint acts only on its own
 * group's payments (another group may share the Stripe account); the
 * Connect endpoint only on a group that uses Connect now: a group in own
 * mode is settled by its own endpoint.
 */
export async function eventAccepted(tenantId, own = null) {
  if (!tenantId) return false
  if (own) return own === tenantId
  const [t] = await systemSql`SELECT stripe_mode FROM tenants WHERE id = ${tenantId}`
  return !!t && t.stripe_mode !== 'own'
}
