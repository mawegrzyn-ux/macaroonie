// src/services/loyaltySvc.js
//
// Loyalty (migration 211): the one place members join, points and stamps are
// written, rewards are taken out and put back, and a member's data is
// exported or erased. The rules (what a sale earns, what a reward takes off)
// are shared/loyalty.js; this file only applies them.
//
//   ensureProgramme(tx, tenantId)       the tenant's programme (made on first use)
//   setAccountsOpen(tx, tenantId, on)   guest accounts open with the programme off (Vouchers)
//   joinMember(tx, ...)                 a new account, in the programme or not (or the existing one for that email)
//   joinLoyalty(tx, member, ...)        an account joins the programme later
//   memberView() / memberSummary()      what the web app, tills and the admin show
//   addPoints(tx, ...)                  every points change goes through here
//   settleCheck(tenantId, venueId, id)  a till check's points, stamps and rewards,
//   settleOrder(tenantId, orderId)      an online order's, worked out again (idempotent)
//   reserveReward(tx, ...)              take a reward out for a check or an order
//   releaseRedemption(tx, row, why)     put it back (points returned)
//   sweepLoyalty({ log })               the minute sweep: unused reservations,
//                                       sales to settle, points past their expiry
//   requestSignInCode() / verifySignInCode() / sessionMember()  the web app's sign-in
//   exportMember() / eraseMember()      GDPR
//   linkNetworkIdentity()               the cross-group link: switched off (migration 369), links nothing
//   joiningWords(tx, tenantId, programme)  the joining words with the group's names in
//   tenantSite(tx, tenantId)            the site's address, look and the group's names
//
// Guest accounts (migration 325, docs/VOUCHERS.md section 3): a member row
// is the guest's account. It is in the points programme once
// loyalty_joined_at is set; an account only (made for gift vouchers, or not
// joined yet) earns nothing, holds no rewards and shows no card. Sign-in is
// open while accountsOpen(): the programme on, or accounts_open.
//
// Names (docs/BUSINESS_NAMES.md): the brand on the card, the web app, the
// sign-in email and the wallet passes, and the {brand} and {legal_name} in the
// joining words, come from the names rule through the website area's loader
// (loadBusinessNames()), read live; nothing here works a name out itself.

import crypto from 'node:crypto'
import { withTenant, withSystem, systemSql } from '../config/db.js'
import { atPracticeLocation } from './practice.js'
import { env } from '../config/env.js'
import { httpError } from '../middleware/error.js'
import {
  normaliseProgramme, normaliseReward, normaliseStampCard, pointsFor, stampsFor, stampProgress,
  memberNo, formatMemberNo, parseCardCode, cardCode, channelOn, rewardSummary, earnText, LOYALTY_CHANNELS, cardTheme,
  accountsOpen, inProgramme, signupWords,
} from '../../../shared/loyalty.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { checkTotals, isActiveLine } from '../../../shared/pos/pricing.js'
import { upsertCustomer } from '../routes/customers.js'
import { sendEmail } from './emailSvc.js'
import { buildGuestEmail, renderGuestEmail, mailVenue, mailFrom } from './guestEmails.js'
import { seal, unseal } from './vault.js'
import { makeLink, readLink } from './previewLinks.js'
import { cardColours } from '../../../shared/loyalty.js'
import { CODE_KIND, fieldsFor as codeFields, detailsFor as codeDetails } from '../../../shared/emails/loyalty.js'

export const CODE_MINUTES = 15
const MAX_ATTEMPTS = 5
const MAX_CODES_PER_HOUR = 4
export const SESSION_DAYS = 120
const JOIN_TICKET_HOURS = 0.5

const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')
export const emailHash = email => sha256(String(email || '').trim().toLowerCase())
export const newToken = (bytes = 18) => crypto.randomBytes(bytes).toString('base64url')
const cleanEmail = e => String(e || '').trim().toLowerCase().slice(0, 200)
export const looksLikeEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim())

// ── Programme, rewards, stamp cards ─────────────────────────────────────────

export function programmeView(row) {
  if (!row) return null
  return { id: row.id, enabled: !!row.enabled, accounts_open: !!row.accounts_open, settings: normaliseProgramme(row.settings), updated_at: row.updated_at }
}

/** The tenant's programme row (made switched off on first use). */
export async function ensureProgramme(tx, tenantId) {
  const [row] = await tx`SELECT * FROM loyalty_programmes WHERE tenant_id = ${tenantId} AND scope = 'tenant'`
  if (row) return programmeView(row)
  await tx`
    INSERT INTO loyalty_programmes (tenant_id, scope, enabled, settings)
    VALUES (${tenantId}, 'tenant', false, ${tx.json(normaliseProgramme({}))})
    ON CONFLICT DO NOTHING`
  const [made] = await tx`SELECT * FROM loyalty_programmes WHERE tenant_id = ${tenantId} AND scope = 'tenant'`
  return programmeView(made)
}

/**
 * Open or close guest accounts while the points programme is off (only
 * Vouchers calls this, when its settings offer guest accounts). With the
 * programme on, accounts are open whatever this says. Returns the programme.
 */
export async function setAccountsOpen(tx, tenantId, on) {
  const programme = await ensureProgramme(tx, tenantId)
  const [row] = await tx`
    UPDATE loyalty_programmes SET accounts_open = ${!!on}, updated_at = now()
     WHERE id = ${programme.id} AND tenant_id = ${tenantId} RETURNING *`
  return programmeView(row)
}

export const rewardView = r => ({ id: r.id, ...normaliseReward(r.data), is_active: !!r.is_active, sort_order: r.sort_order })
export const stampCardView = c => ({ id: c.id, ...normaliseStampCard({ ...c.data, reward_id: c.reward_id }), is_active: !!c.is_active, sort_order: c.sort_order })

export async function loadRewards(tx, tenantId, { activeOnly = false } = {}) {
  const rows = await tx`
    SELECT * FROM loyalty_rewards WHERE tenant_id = ${tenantId} ${activeOnly ? tx`AND is_active` : tx``}
     ORDER BY sort_order, created_at`
  return rows.map(rewardView)
}

export async function loadStampCards(tx, tenantId, { activeOnly = false } = {}) {
  const rows = await tx`
    SELECT * FROM loyalty_stamp_cards WHERE tenant_id = ${tenantId} ${activeOnly ? tx`AND is_active` : tx``}
     ORDER BY sort_order, created_at`
  return rows.map(stampCardView)
}

// ── Members ─────────────────────────────────────────────────────────────────

const MEMBER_COLS = ['id', 'member_no', 'card_token', 'status', 'name', 'email', 'phone', 'points', 'points_earned', 'points_spent',
  'joined_at', 'loyalty_joined_at', 'joined_venue_id', 'joined_channel', 'last_activity_at', 'last_visit_at', 'visits', 'spend_pence',
  'marketing_opt_in', 'marketing_opt_in_at', 'consent', 'notes', 'tags', 'customer_id', 'card_theme', 'created_at', 'updated_at']

async function loadMember(tx, tenantId, id, { lock = false } = {}) {
  if (!/^[0-9a-f-]{36}$/i.test(String(id || ''))) return null
  const [m] = lock
    ? await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND id = ${id} FOR UPDATE`
    : await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND id = ${id}`
  return m || null
}
export { loadMember }

/** A member found by a scanned / typed card code (shared/loyalty.js parseCardCode). */
export async function memberByCode(tx, tenantId, raw) {
  const code = parseCardCode(raw)
  if (!code) return null
  const [m] = code.token
    ? await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND card_token = ${code.token} AND status = 'active'`
    : await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND member_no = ${code.member_no} AND status = 'active'`
  return m || null
}

/** Staff look-up by email, phone, member number or name (a few matches). */
export async function searchMembers(tx, tenantId, q, limit = 8) {
  const s = String(q || '').trim().slice(0, 100)
  if (s.length < 2) return []
  const byCode = await memberByCode(tx, tenantId, s)
  if (byCode) return [byCode]
  const digits = s.replace(/\D/g, '')
  const like = '%' + s.replace(/[%_\\]/g, m => '\\' + m) + '%'
  return tx`
    SELECT * FROM loyalty_members
     WHERE tenant_id = ${tenantId} AND status = 'active'
       AND (email_hash = ${emailHash(s)}
            OR (${digits.length >= 6} AND regexp_replace(COALESCE(phone, ''), '\\D', '', 'g') LIKE ${'%' + digits.slice(-9)})
            OR name ILIKE ${like}
            OR member_no LIKE ${digits.length >= 4 ? digits + '%' : '-'})
     ORDER BY last_activity_at DESC
     LIMIT ${limit}`
}

// ── Cross-group loyalty: switched off (migration 369, outstanding 439) ──────

/**
 * The one way a member would be linked across groups (loyalty_identities and
 * loyalty_members.identity_id), for a future Macaroonie-wide programme. The
 * owner switched cross-group loyalty off (19 Dec 2026): this links nothing,
 * nothing calls it, and the schema refuses a link
 * (CHECK loyalty_members_network_off). It is the seam the network step fills,
 * after that step's own migration drops the CHECK. It must then refuse unless
 * every one of these holds:
 *   1 the network programme row is on (loyalty_programmes scope 'network');
 *   2 the group takes part (settings.features.network; PUT /programme forces
 *     it false today);
 *   3 the member is active, in the programme, and agreed to the network
 *     themselves, in their own signed-in web app (consent.network);
 *   4 the platform key it hashes with is there and readable (a missing one
 *     refuses; its existence is not a switch): the identity's email_hmac is an
 *     HMAC-SHA256 of the trimmed, lower-cased email under it, never emailHash().
 * System mode in its own transaction (it crosses groups on purpose), called
 * after the transaction that recorded the guest's consent commits, never
 * inside a join. -> { linked: false, reason }
 */
export async function linkNetworkIdentity(tenantId, memberId) {
  return { linked: false, reason: 'off' }
}

/**
 * A new account, or the active account with that email.
 *   loyalty   the guest agreed to the programme's words (the default): they
 *             join the points programme, with its welcome points, when it is
 *             on. False, or the programme off: an account only, on the
 *             account words. An account only that comes back with loyalty
 *             while the programme is on joins it then, and what the form
 *             gave is kept (joinAnswers()).
 * Refused only while accounts are closed (the programme off and accounts_open
 * off). consent: { terms (the programme's) | account, marketing }; the words
 * agreed to are stored with the time, as the guest saw them (joiningWords():
 * the group's names filled in). policyUrl: the privacy policy the form
 * linked to (the web's join forms), recorded with the words agreed to. A
 * closed membership coming back on the account words is an account only,
 * whatever it was before (D18).
 * -> { member, created, joined } (joined: in the programme from this call)
 */
export async function joinMember(tx, {
  tenantId, programme, name, email, phone = null, marketing = false, channel = 'web', venueId = null, by = null,
  loyalty = true, policyUrl = null,
}) {
  if (!accountsOpen(programme)) throw httpError(422, 'Loyalty isn\'t switched on here')
  const mail = cleanEmail(email)
  if (!looksLikeEmail(mail)) throw httpError(400, 'Enter a valid email address')
  const nm = String(name || '').trim().slice(0, 120)
  if (!nm) throw httpError(400, 'Enter a name')
  const joining = !!programme.enabled && loyalty !== false
  const hash = emailHash(mail)
  const [existing] = await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND email_hash = ${hash}`
  if (existing && existing.status === 'active') {
    if (joining && !inProgramme(existing)) {
      const member = await joinLoyalty(tx, existing, { programme, channel, venueId, by, policyUrl })
      return { member: await joinAnswers(tx, member, { programme, name: nm, phone, marketing }), created: false, joined: true }
    }
    return { member: existing, created: false, joined: false }
  }
  const now = new Date().toISOString()
  const words = await joiningWords(tx, tenantId, programme)
  const agreed = text => ({ text, at: now, ...(policyUrl ? { policy_url: policyUrl } : {}) })
  const [{ member_seq: seq }] = await tx`
    UPDATE loyalty_programmes SET member_seq = member_seq + 1, updated_at = now()
     WHERE id = ${programme.id} AND tenant_id = ${tenantId} RETURNING member_seq`
  const customerId = await upsertCustomer(tx, tenantId, { name: nm, email: mail, phone: phone || null })
  const consent = {
    // A closed membership coming back keeps the account words it agreed to
    // before. The programme's words count only when agreed to now: coming
    // back on the account words, it is an account only.
    ...(existing?.consent?.account ? { account: existing.consent.account } : {}),
    ...(joining ? { terms: agreed(words.terms_text) } : { account: agreed(words.account_terms_text) }),
    marketing: marketing ? { text: words.marketing_text, at: now } : null,
    channel, by: by || null,
  }
  const values = {
    // No cross-group link (migration 369): a membership coming back drops any.
    tenant_id: tenantId, programme_id: programme.id, identity_id: null, customer_id: customerId,
    member_no: memberNo(Number(seq)), card_token: newToken(), status: 'active',
    name: nm, email: mail, email_hash: hash, phone: phone ? String(phone).trim().slice(0, 30) : null,
    joined_venue_id: venueId, joined_channel: channel,
    marketing_opt_in: !!marketing, marketing_opt_in_at: marketing ? now : null, consent: tx.json(consent),
    wallet_token: seal(newToken(24)), loyalty_joined_at: joining ? now : null,
  }
  let member
  if (existing) {
    // A closed membership comes back (same number; Close membership kept
    // its points). Joining the programme again, it keeps its first
    // loyalty_joined_at. On the account words only, it is an account only
    // (loyalty_joined_at NULL): no card, nothing earned, its old points kept
    // hidden until it joins again. Either way a sale of the earlier
    // membership worked out again keeps what it gave, less refunds
    // (settleSource()'s upTo).
    ;[member] = await tx`
      UPDATE loyalty_members SET ${tx(values, 'identity_id', 'customer_id', 'card_token', 'status', 'name', 'email', 'phone',
        'marketing_opt_in', 'marketing_opt_in_at', 'consent', 'wallet_token')}, joined_at = now(),
             loyalty_joined_at = ${joining ? tx`COALESCE(loyalty_joined_at, ${now}::timestamptz)` : tx`NULL`}, updated_at = now()
       WHERE id = ${existing.id} AND tenant_id = ${tenantId} RETURNING *`
  } else {
    ;[member] = await tx`INSERT INTO loyalty_members ${tx(values)} RETURNING *`
  }
  if (customerId && marketing) {
    await tx`
      UPDATE customers SET marketing_opt_in = true, marketing_opt_in_at = now(), marketing_opt_in_source = 'loyalty', updated_at = now()
       WHERE id = ${customerId} AND tenant_id = ${tenantId}`
  }
  if (joining) member = await giveWelcome(tx, member, programme, { venueId, channel })
  return { member, created: true, joined: joining }
}

/**
 * An account joins the points programme later (the guest's Join, the till's
 * or staff's): loyalty_joined_at set, the programme's words recorded as the
 * guest saw them (the group's names filled in) with the time and the
 * privacy policy the form linked to (policyUrl, the web's Join), welcome
 * points given once. Only while the programme is on. Already in it:
 * returned as is.
 */
export async function joinLoyalty(tx, member, { programme, channel = 'web', venueId = null, by = null, policyUrl = null }) {
  if (!programme?.enabled) throw httpError(422, 'Loyalty isn\'t switched on here')
  const m = await loadMember(tx, member.tenant_id, member.id, { lock: true })
  if (!m || m.status !== 'active') throw httpError(404, 'Member not found')
  if (inProgramme(m)) return m
  const words = await joiningWords(tx, m.tenant_id, programme)
  const terms = {
    text: words.terms_text, at: new Date().toISOString(), channel, by: by || null,
    ...(policyUrl ? { policy_url: policyUrl } : {}),
  }
  const [joined] = await tx`
    UPDATE loyalty_members
       SET loyalty_joined_at = now(), consent = jsonb_set(consent, '{terms}', ${tx.json(terms)}),
           last_activity_at = now(), wallet_updated_at = now(), updated_at = now()
     WHERE id = ${m.id} AND tenant_id = ${m.tenant_id} RETURNING *`
  return giveWelcome(tx, joined, programme, { venueId, channel })
}

/**
 * What a join form gave for an account that already exists (the till's
 * Join, staff's Add a member): the name and phone typed, and a newsletter
 * yes, with its words and time, on the account and its customer. A no
 * leaves an earlier yes alone: not ticking the box isn't unsubscribing.
 */
async function joinAnswers(tx, member, { programme, name, phone, marketing }) {
  const nm = String(name || '').trim().slice(0, 120) || member.name
  const typed = phone ? String(phone).trim().slice(0, 30) || null : null
  const ph = typed || member.phone || null
  const optIn = !!marketing && !member.marketing_opt_in
  if (nm === member.name && ph === (member.phone || null) && !optIn) return member
  const words = { text: (await joiningWords(tx, member.tenant_id, programme)).marketing_text, at: new Date().toISOString() }
  const [row] = await tx`
    UPDATE loyalty_members
       SET name = ${nm}, phone = ${ph},
           marketing_opt_in = marketing_opt_in OR ${optIn},
           marketing_opt_in_at = CASE WHEN ${optIn} THEN now() ELSE marketing_opt_in_at END,
           consent = CASE WHEN ${optIn} THEN jsonb_set(consent, '{marketing}', ${tx.json(words)}) ELSE consent END,
           wallet_updated_at = now(), updated_at = now()
     WHERE id = ${member.id} AND tenant_id = ${member.tenant_id} RETURNING *`
  // The customer record follows, as a new join's does (upsertCustomer());
  // a phone left blank keeps the one it has.
  if (row.customer_id) {
    await tx`
      UPDATE customers
         SET name = ${nm}, phone = COALESCE(${typed}, phone),
             marketing_opt_in = marketing_opt_in OR ${optIn},
             marketing_opt_in_at = CASE WHEN ${optIn} AND NOT marketing_opt_in THEN now() ELSE marketing_opt_in_at END,
             marketing_opt_in_source = CASE WHEN ${optIn} AND NOT marketing_opt_in THEN 'loyalty' ELSE marketing_opt_in_source END,
             updated_at = now()
       WHERE id = ${row.customer_id} AND tenant_id = ${member.tenant_id}`
  }
  return row
}

/** The programme's welcome points, once per member (on joining the programme). */
async function giveWelcome(tx, member, programme, { venueId = null, channel = null } = {}) {
  const s = programme.settings
  if (!s.features.points || !(s.points.welcome > 0)) return member
  const [had] = await tx`SELECT 1 FROM loyalty_ledger WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} AND kind = 'welcome' LIMIT 1`
  if (had) return member
  return addPoints(tx, member, { kind: 'welcome', points: s.points.welcome, source_kind: 'join', source_id: member.id, venue_id: venueId, channel, note: 'Welcome' })
}

/**
 * Add (or take) points: a ledger row and the member's balance, together.
 * row: { kind, points, stamps?, stamp_card_id?, source_kind, source_id, venue_id, channel, spend_pence, note, created_by }
 * Returns the member as it is now.
 */
export async function addPoints(tx, member, row) {
  const points = Math.round(Number(row.points) || 0)
  const earned = ['earn', 'welcome', 'adjust'].includes(row.kind) && points > 0 ? points : 0
  const spent = row.kind === 'redeem' ? -points : row.kind === 'release' ? -points : 0
  // Spending can't take the balance below 0 (a sale's points worked out
  // again after a refund can).
  const [m] = await tx`
    UPDATE loyalty_members
       SET points = points + ${points}, points_earned = points_earned + ${earned}, points_spent = points_spent + ${spent},
           last_activity_at = now(), wallet_updated_at = CASE WHEN ${points !== 0 || (row.stamps || 0) !== 0} THEN now() ELSE wallet_updated_at END,
           updated_at = now()
     WHERE id = ${member.id} AND tenant_id = ${member.tenant_id}
       AND (${row.kind !== 'redeem'} OR points + ${points} >= 0)
     RETURNING *`
  if (!m) throw httpError(409, 'Not enough points for this reward')
  await tx`
    INSERT INTO loyalty_ledger (tenant_id, member_id, kind, points, stamps, stamp_card_id, source_kind, source_id, venue_id,
                                channel, spend_pence, note, created_by)
    VALUES (${member.tenant_id}, ${member.id}, ${row.kind}, ${points}, ${row.stamps || 0}, ${row.stamp_card_id || null},
            ${row.source_kind}, ${row.source_id ?? null}, ${row.venue_id || null}, ${row.channel || null},
            ${row.spend_pence ?? null}, ${row.note || null}, ${row.created_by || null})`
  return m
}

/** Stamps on each active card: [{ card, total, count, needed, left }]. */
export async function memberStamps(tx, member, cards) {
  if (!cards.length) return []
  const rows = await tx`
    SELECT stamp_card_id, COALESCE(sum(stamps), 0)::int AS total FROM loyalty_ledger
     WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} AND stamp_card_id IS NOT NULL
     GROUP BY stamp_card_id`
  const by = Object.fromEntries(rows.map(r => [r.stamp_card_id, r.total]))
  return cards.map(c => ({ card: c, total: by[c.id] || 0, ...stampProgress(c, Math.max(0, by[c.id] || 0)) }))
}

/** Rewards a member holds (available, not past their date). */
export async function heldRewards(tx, member) {
  return tx`
    SELECT mr.*, r.data, r.is_active
      FROM loyalty_member_rewards mr
      JOIN loyalty_rewards r ON r.id = mr.reward_id AND r.tenant_id = mr.tenant_id
     WHERE mr.tenant_id = ${member.tenant_id} AND mr.member_id = ${member.id}
       AND mr.status = 'available' AND (mr.expires_at IS NULL OR mr.expires_at > now())
     ORDER BY mr.issued_at`
}

/**
 * What a member can spend now on a channel: rewards they hold, and rewards
 * on offer for points (with can_afford). [{ key, reward, member_reward_id, points_cost, can_afford, expires_at }]
 */
export async function spendableRewards(tx, member, programme, channel = null) {
  // An account only holds no rewards and spends no points.
  if (!inProgramme(member)) return []
  const s = programme.settings
  const rewards = await loadRewards(tx, member.tenant_id, { activeOnly: true })
  const byId = Object.fromEntries(rewards.map(r => [r.id, r]))
  const out = []
  for (const h of await heldRewards(tx, member)) {
    const r = byId[h.reward_id]
    if (!r || (channel && !r.channels.includes(channel))) continue
    out.push({ key: 'held:' + h.id, reward: r, member_reward_id: h.id, points_cost: null, can_afford: true, expires_at: h.expires_at })
  }
  if (s.features.points && s.features.rewards) {
    for (const r of rewards) {
      if (!r.points_cost || (channel && !r.channels.includes(channel))) continue
      out.push({ key: 'points:' + r.id, reward: r, member_reward_id: null, points_cost: r.points_cost, can_afford: member.points >= r.points_cost, expires_at: null })
    }
  }
  return out
}

/**
 * A member in the shape every screen uses (no card token unless asked). An
 * account only has its own shape: who they are, no card token, points,
 * stamps or rewards (account_only: true).
 */
export async function memberSummary(tx, member, programme, { channel = null, withToken = false, names = {} } = {}) {
  if (!inProgramme(member)) {
    return {
      id: member.id, member_no: member.member_no, name: member.name, email: member.email, phone: member.phone,
      status: member.status, joined_at: member.joined_at, marketing_opt_in: member.marketing_opt_in,
      in_programme: false, account_only: true, loyalty_joined_at: null,
    }
  }
  const cards = programme.settings.features.stamps ? await loadStampCards(tx, member.tenant_id, { activeOnly: true }) : []
  const stamps = await memberStamps(tx, member, cards)
  const rewards = await spendableRewards(tx, member, programme, channel)
  return {
    id: member.id,
    member_no: member.member_no,
    name: member.name,
    email: member.email,
    phone: member.phone,
    status: member.status,
    points: member.points,
    joined_at: member.joined_at,
    loyalty_joined_at: member.loyalty_joined_at,
    in_programme: true,
    marketing_opt_in: member.marketing_opt_in,
    // The look they picked for their card, while the programme still offers it (null = the standard look).
    card_theme: cardTheme(programme.settings, member.card_theme)?.id ?? null,
    ...(withToken ? { card_code: cardCode(member.card_token) } : {}),
    stamps: stamps.map(x => ({ card_id: x.card.id, name: x.card.name, description: x.card.description, count: x.count, needed: x.needed, reward_id: x.card.reward_id })),
    rewards: rewards.map(x => ({
      key: x.key, reward_id: x.reward.id, member_reward_id: x.member_reward_id, name: x.reward.name, description: x.reward.description,
      image_url: x.reward.image_url, kind: x.reward.kind, value: x.reward.value, summary: rewardSummary(x.reward, names),
      points_cost: x.points_cost, can_afford: x.can_afford, expires_at: x.expires_at, min_spend_pence: x.reward.min_spend_pence,
      item_ids: x.reward.item_ids, section_ids: x.reward.section_ids,
    })),
  }
}

// ── Taking rewards out and putting them back ────────────────────────────────

/** What a reward lets a check or an order take off, stored on the redemption. */
function allowedDiscount(r) {
  if (r.kind === 'percent_off') return { scope: 'check', type: 'percent', value: r.value }
  if (r.kind === 'amount_off') return { scope: 'check', type: 'amount', value: r.value }
  return { scope: 'line', type: 'amount', value: r.value ?? null, item_ids: r.item_ids, section_ids: r.section_ids }
}

/**
 * Take a reward out for a sale: points taken now (or a held reward
 * reserved). want: { reward_id } (bought with points) or { member_reward_id }.
 * where: { channel, venue_id, check_id, order_id, device_id, staff_id }
 */
export async function reserveReward(tx, { member, programme, want, where }) {
  if (!member || member.status !== 'active') throw httpError(404, 'Member not found')
  if (!inProgramme(member)) throw httpError(422, 'They have an account only: join them to ' + programme.settings.name + ' first')
  if (!channelOn(programme, where.channel, 'redeem', where.venue_id)) throw httpError(422, 'Rewards can\'t be used here')
  const s = programme.settings
  let reward
  let memberRewardId = null
  let points = 0
  if (want.member_reward_id) {
    const [h] = await tx`
      SELECT mr.*, r.data, r.is_active FROM loyalty_member_rewards mr
        JOIN loyalty_rewards r ON r.id = mr.reward_id AND r.tenant_id = mr.tenant_id
       WHERE mr.tenant_id = ${member.tenant_id} AND mr.member_id = ${member.id} AND mr.id = ${want.member_reward_id}
       FOR UPDATE OF mr`
    if (!h || h.status !== 'available' || (h.expires_at && new Date(h.expires_at) <= new Date())) throw httpError(409, 'This reward isn\'t available any more')
    reward = { id: h.reward_id, ...normaliseReward(h.data) }
    if (!h.is_active) throw httpError(409, 'This reward has been switched off')
    memberRewardId = h.id
  } else {
    const [r] = await tx`SELECT * FROM loyalty_rewards WHERE tenant_id = ${member.tenant_id} AND id = ${want.reward_id} AND is_active`
    if (!r) throw httpError(404, 'Reward not found')
    reward = rewardView(r)
    if (!(s.features.points && s.features.rewards) || !reward.points_cost) throw httpError(422, 'This reward isn\'t on offer for points')
    points = reward.points_cost
  }
  if (!reward.channels.includes(where.channel)) throw httpError(422, 'This reward can\'t be used here')
  const [red] = await tx`
    INSERT INTO loyalty_redemptions (tenant_id, member_id, reward_id, member_reward_id, points, venue_id, channel, status, name,
                                     discount, check_id, order_id, device_id, staff_id)
    VALUES (${member.tenant_id}, ${member.id}, ${reward.id}, ${memberRewardId}, ${points}, ${where.venue_id || null}, ${where.channel},
            'reserved', ${reward.name}, ${tx.json(allowedDiscount(reward))}, ${where.check_id || null}, ${where.order_id || null},
            ${where.device_id || null}, ${where.staff_id || null})
    RETURNING *`
  if (points) {
    await addPoints(tx, member, { kind: 'redeem', points: -points, source_kind: 'redemption', source_id: red.id, venue_id: where.venue_id, channel: where.channel, note: reward.name })
  }
  if (memberRewardId) {
    await tx`UPDATE loyalty_member_rewards SET status = 'reserved', updated_at = now() WHERE id = ${memberRewardId} AND tenant_id = ${member.tenant_id}`
  }
  return { redemption: red, reward }
}

export function redemptionView(r) {
  return {
    id: r.id, member_id: r.member_id, reward_id: r.reward_id, member_reward_id: r.member_reward_id, name: r.name, points: r.points,
    channel: r.channel, status: r.status, discount: r.discount, check_id: r.check_id, order_id: r.order_id,
    discount_pence: r.discount_pence, reserved_at: r.reserved_at, expires_at: r.expires_at, used_at: r.used_at,
    released_at: r.released_at, release_reason: r.release_reason,
  }
}

/** Put a reward back: points returned, a held reward available again. */
export async function releaseRedemption(tx, red, reason) {
  if (!red || red.status === 'released') return red
  const [row] = await tx`
    UPDATE loyalty_redemptions SET status = 'released', released_at = now(), release_reason = ${reason}, updated_at = now()
     WHERE id = ${red.id} AND tenant_id = ${red.tenant_id} AND status <> 'released' RETURNING *`
  if (!row) return red
  if (row.points > 0) {
    const member = await loadMember(tx, row.tenant_id, row.member_id, { lock: true })
    if (member) {
      await addPoints(tx, member, { kind: 'release', points: row.points, source_kind: 'redemption', source_id: row.id, venue_id: row.venue_id, channel: row.channel, note: row.name + ' put back' })
    }
  }
  if (row.member_reward_id) {
    await tx`
      UPDATE loyalty_member_rewards SET status = CASE WHEN expires_at IS NOT NULL AND expires_at <= now() THEN 'expired' ELSE 'available' END,
             used_at = NULL, updated_at = now()
       WHERE id = ${row.member_reward_id} AND tenant_id = ${row.tenant_id} AND status IN ('reserved', 'used')`
  }
  return row
}

async function useRedemption(tx, red, { discount_pence = null } = {}) {
  const [row] = await tx`
    UPDATE loyalty_redemptions SET status = 'used', used_at = COALESCE(used_at, now()),
           discount_pence = COALESCE(${discount_pence}, discount_pence), updated_at = now()
     WHERE id = ${red.id} AND tenant_id = ${red.tenant_id} RETURNING *`
  if (row?.member_reward_id) {
    await tx`UPDATE loyalty_member_rewards SET status = 'used', used_at = COALESCE(used_at, now()), updated_at = now()
              WHERE id = ${row.member_reward_id} AND tenant_id = ${row.tenant_id}`
  }
  return row
}

// ── Earning: points and stamps for a sale, worked out again on every change ─

/**
 * Bring a source's points and stamps to `targets` ({ [memberId]: { points,
 * stamps: { [cardId]: n }, spend } }): the difference from what the ledger
 * already holds for the source is added. Members no longer on it go to 0.
 *   upTo  members on the sale who don't earn for it now (an account only, a
 *         sale from before they joined): they keep no more than the ledger
 *         already gave them for it (an earlier membership's sale), so a
 *         refund still takes points back and nothing is ever added.
 */
async function settleSource(tx, tenantId, { sourceKind, sourceId, venueId, channel, targets, upTo = [], programme, cards }) {
  const rows = await tx`
    SELECT member_id, kind, stamp_card_id, COALESCE(sum(points), 0)::int AS points, COALESCE(sum(stamps), 0)::int AS stamps
      FROM loyalty_ledger
     WHERE tenant_id = ${tenantId} AND source_kind = ${sourceKind} AND source_id = ${sourceId} AND kind IN ('earn', 'stamps')
     GROUP BY member_id, kind, stamp_card_id`
  const have = {}
  for (const r of rows) {
    const h = have[r.member_id] ||= { points: 0, stamps: {} }
    if (r.kind === 'earn') h.points += r.points
    else if (r.stamp_card_id) h.stamps[r.stamp_card_id] = (h.stamps[r.stamp_card_id] || 0) + r.stamps
  }
  const memberIds = new Set([...Object.keys(have), ...Object.keys(targets)])
  const capped = new Set(upTo)
  for (const memberId of memberIds) {
    const got = have[memberId] || { points: 0, stamps: {} }
    let want = targets[memberId] || { points: 0, stamps: {}, spend: 0 }
    if (capped.has(memberId)) want = noMoreThan(want, got)
    let member = await loadMember(tx, tenantId, memberId, { lock: true })
    if (!member || member.status === 'erased') continue
    const firstTime = !have[memberId] && targets[memberId] && !capped.has(memberId)
    const dp = want.points - got.points
    if (dp !== 0) {
      member = await addPoints(tx, member, { kind: 'earn', points: dp, source_kind: sourceKind, source_id: sourceId, venue_id: venueId, channel, spend_pence: want.spend ?? null })
    }
    const cardIds = new Set([...Object.keys(got.stamps), ...Object.keys(want.stamps || {})])
    for (const cardId of cardIds) {
      const ds = (want.stamps?.[cardId] || 0) - (got.stamps[cardId] || 0)
      if (!ds) continue
      member = await addPoints(tx, member, { kind: 'stamps', points: 0, stamps: ds, stamp_card_id: cardId, source_kind: sourceKind, source_id: sourceId, venue_id: venueId, channel })
      const card = cards.find(c => c.id === cardId)
      if (card && ds > 0) await fillStampCard(tx, member, card)
    }
    if (firstTime && (want.points > 0 || Object.values(want.stamps || {}).some(n => n > 0) || want.spend > 0)) {
      await tx`
        UPDATE loyalty_members SET visits = visits + 1, last_visit_at = now(), spend_pence = spend_pence + ${Math.max(0, want.spend || 0)}
         WHERE id = ${member.id} AND tenant_id = ${tenantId}`
    }
  }
}

/** A sale's target held to what the ledger already gave for it (settleSource()'s upTo). */
function noMoreThan(want, got) {
  const stamps = {}
  for (const [cardId, n] of Object.entries(got.stamps)) stamps[cardId] = Math.min(Math.max(0, want.stamps?.[cardId] || 0), n)
  return { points: Math.min(Math.max(0, want.points || 0), got.points), stamps, spend: want.spend }
}

/** A full card gives its reward and starts again (the rest carry on). */
async function fillStampCard(tx, member, card) {
  if (!card.reward_id) return
  const [{ total }] = await tx`
    SELECT COALESCE(sum(stamps), 0)::int AS total FROM loyalty_ledger
     WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} AND stamp_card_id = ${card.id}`
  let left = total
  let [{ n }] = await tx`
    SELECT count(*)::int AS n FROM loyalty_ledger
     WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} AND stamp_card_id = ${card.id} AND kind = 'card_full'`
  const [reward] = await tx`SELECT * FROM loyalty_rewards WHERE tenant_id = ${member.tenant_id} AND id = ${card.reward_id}`
  if (!reward) return
  const valid = normaliseReward(reward.data).valid_days
  while (left >= card.stamps_needed && n < 1000) {
    n += 1
    await addPoints(tx, member, { kind: 'card_full', points: 0, stamps: -card.stamps_needed, stamp_card_id: card.id, source_kind: 'stamp_card', source_id: card.id + ':' + n, note: card.name + ' full' })
    await tx`
      INSERT INTO loyalty_member_rewards (tenant_id, member_id, reward_id, source, source_id, expires_at, note)
      VALUES (${member.tenant_id}, ${member.id}, ${card.reward_id}, 'stamp_card', ${card.id + ':' + n},
              ${valid ? new Date(Date.now() + valid * 86400_000) : null}, ${card.name})
      ON CONFLICT DO NOTHING`
    left -= card.stamps_needed
  }
}

/** What a sale earns for its member: { points, stamps: { cardId: n }, spend }. */
function saleTarget(programme, cards, sale, channel, venueId) {
  const s = programme.settings
  if (!channelOn(programme, channel, 'earn', venueId)) return { points: 0, stamps: {}, spend: sale.spend_pence }
  const points = s.features.points ? pointsFor(sale.spend_pence, s) : 0
  const stamps = {}
  if (s.features.stamps) for (const c of cards) {
    const n = stampsFor(c, sale)
    if (n) stamps[c.id] = n
  }
  return { points, stamps, spend: sale.spend_pence }
}

const lockSource = (tx, key) => tx`SELECT pg_advisory_xact_lock(hashtextextended(${'loyalty:' + key}, 0))`

/**
 * Does a sale earn for this member? Only a member in the programme earns,
 * and only for a sale that became theirs after they joined it (migration
 * 325): an account only earns nothing, and a sale worked out again after a
 * late join (a refund, the sweep) gives nothing for the time before. A sale
 * that doesn't earn keeps no more than the ledger already gave for it
 * (settleSource()'s upTo): a sale of an earlier membership, before a closed
 * member came back as an account only, keeps its points less refunds.
 *   countedAt  when the sale became the member's, by the server's clock
 */
function earnsFor(member, countedAt) {
  if (!member || !inProgramme(member)) return false
  return !countedAt || new Date(countedAt) >= new Date(member.loyalty_joined_at)
}

/**
 * When a till check became this member's sale, by the server's clock: the
 * later of its first close and the member being put on it (a guest who
 * shows their card after paying still earns). The till's own clock can be
 * out, so the times the events reached the server are used.
 */
async function checkCountedAt(tx, tenantId, venueId, checkId, memberId, fallback) {
  const [t] = await tx`
    SELECT min(created_at) FILTER (WHERE type = 'check.closed') AS closed_at,
           max(created_at) FILTER (WHERE type = 'check.member_set' AND payload->'member'->>'id' = ${memberId}) AS member_at
      FROM pos_events
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND check_id = ${checkId}
       AND type IN ('check.closed', 'check.member_set')`
  const times = [t?.closed_at || fallback, t?.member_at].filter(Boolean).map(v => new Date(v).getTime())
  return times.length ? new Date(Math.max(...times)) : null
}

/**
 * A till check's loyalty, after any change (and from the sweep): rewards on
 * it marked used, rewards that came off put back, and its member's points
 * and stamps worked out from what was paid (after discounts, without tips
 * or service charge, less refunds). Idempotent.
 */
export async function settleCheck(tenantId, venueId, checkId) {
  return withTenant(tenantId, async tx => {
    await lockSource(tx, 'check:' + checkId)
    const [row] = await tx`
      SELECT id, venue_id, status, state, last_seq, loyalty_member_id, closed_at FROM pos_checks
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ${checkId}`
    if (!row) return null
    const c = row.state || {}
    const programme = await ensureProgramme(tx, tenantId)
    const reds = await tx`SELECT * FROM loyalty_redemptions WHERE tenant_id = ${tenantId} AND check_id = ${checkId} AND status <> 'released'`
    const onCheck = new Map((c.discounts || []).filter(d => d.loyalty_redemption_id).map(d => [d.loyalty_redemption_id, d]))
    const t = checkTotals(c)
    for (const r of reds) {
      const d = onCheck.get(r.id)
      if (d && (row.status === 'void' || row.status === 'merged')) await releaseRedemption(tx, r, 'Check ' + row.status)
      else if (!d) {
        // On the check before and taken off: put back. Taken out but not on
        // the check yet: kept while the check is open (the till is about
        // to send it), put back once it is closed.
        if (r.status === 'used') await releaseRedemption(tx, r, 'Taken off the check')
        else if (row.status !== 'open') await releaseRedemption(tx, r, 'Not used')
      } else {
        const off = (t.discounts || []).find(x => x.id === d.id)?.amount ?? null
        await useRedemption(tx, r, { discount_pence: off })
      }
    }
    let channel = 'till'
    if (c.opened_device_id) {
      const [dev] = await tx`SELECT kind FROM pos_devices WHERE id = ${c.opened_device_id} AND tenant_id = ${tenantId}`
      if (dev?.kind === 'kiosk') channel = 'kiosk'
    }
    const memberId = c.loyalty?.member_id || null
    const targets = {}
    const upTo = []
    let cards = []
    const member = memberId && row.status === 'closed' ? await loadMember(tx, tenantId, memberId) : null
    const earns = member && earnsFor(member, inProgramme(member)
      ? await checkCountedAt(tx, tenantId, venueId, checkId, memberId, row.closed_at || c.closed_at) : null)
    if (member) {
      cards = programme.settings.features.stamps ? await loadStampCards(tx, tenantId, { activeOnly: true }) : []
      const spend = Math.max(0, t.net - (t.refunded || 0))
      const fullyRefunded = t.paid > 0 && t.refunded >= t.paid
      const sale = {
        spend_pence: spend,
        lines: fullyRefunded ? [] : (c.lines || []).filter(isActiveLine).map(l => ({
          item_id: l.item_id, section_id: l.section_id, qty: l.qty,
          parts: (l.combo || []).map(p => ({ item_id: p.item_id || null, section_id: p.section_id || null, qty: p.qty || 1 })),
        })),
      }
      targets[memberId] = saleTarget(programme, cards, sale, channel, venueId)
      // Not earning for it now (an account only, a sale from before they
      // joined): no more than an earlier membership already got for it.
      if (!earns) upTo.push(memberId)
    }
    await settleSource(tx, tenantId, { sourceKind: 'check', sourceId: checkId, venueId, channel, targets, upTo, programme, cards })
    await tx`
      UPDATE pos_checks SET loyalty_settled_key = ${row.status + ':' + row.last_seq}
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ${checkId}`
    return { member_id: memberId, status: row.status }
  })
}

const ORDER_LIVE = ['placed', 'accepted', 'preparing', 'ready', 'completed']

/** An online order's loyalty (same idea as settleCheck). */
export async function settleOrder(tenantId, orderId) {
  return withTenant(tenantId, async tx => {
    await lockSource(tx, 'order:' + orderId)
    const [o] = await tx`
      SELECT id, venue_id, status, payment_status, subtotal_pence, discount_pence, refunded_pence, paid_pence, loyalty_member_id,
             placed_at, created_at
        FROM orders WHERE tenant_id = ${tenantId} AND id = ${orderId}`
    if (!o) return null
    const programme = await ensureProgramme(tx, tenantId)
    const reds = await tx`SELECT * FROM loyalty_redemptions WHERE tenant_id = ${tenantId} AND order_id = ${orderId} AND status <> 'released'`
    const live = ORDER_LIVE.includes(o.status)
    for (const r of reds) {
      if (['rejected', 'cancelled', 'expired'].includes(o.status)) await releaseRedemption(tx, r, 'Order ' + o.status)
      else if (live) await useRedemption(tx, r)
    }
    const counts = live && (['paid', 'partially_refunded'].includes(o.payment_status) || o.status === 'completed')
    const targets = {}
    const upTo = []
    let cards = []
    // The member is fixed when the order is placed (and paid, for an online
    // payment): a member in the programme from before then earns.
    const member = o.loyalty_member_id && counts ? await loadMember(tx, tenantId, o.loyalty_member_id) : null
    if (member) {
      cards = programme.settings.features.stamps ? await loadStampCards(tx, tenantId, { activeOnly: true }) : []
      const items = await tx`
        SELECT menu_item_id, qty, parts, (SELECT section_id FROM menu_items mi WHERE mi.id = oi.menu_item_id AND mi.tenant_id = oi.tenant_id) AS section_id
          FROM order_items oi WHERE oi.tenant_id = ${tenantId} AND oi.order_id = ${orderId}`
      const spend = Math.max(0, o.subtotal_pence - o.discount_pence - (o.refunded_pence || 0))
      const fullyRefunded = o.paid_pence > 0 && o.refunded_pence >= o.paid_pence
      const sale = {
        spend_pence: spend,
        lines: fullyRefunded ? [] : items.map(i => ({
          item_id: i.menu_item_id, section_id: i.section_id, qty: i.qty,
          parts: (Array.isArray(i.parts) ? i.parts : []).map(p => ({ item_id: p.item_id || null, section_id: p.section_id || null, qty: p.qty || 1 })),
        })),
      }
      targets[o.loyalty_member_id] = saleTarget(programme, cards, sale, 'online', o.venue_id)
      // As settleCheck: not earning for it now, no more than it already got.
      if (!earnsFor(member, o.placed_at || o.created_at)) upTo.push(o.loyalty_member_id)
    }
    await settleSource(tx, tenantId, { sourceKind: 'order', sourceId: orderId, venueId: o.venue_id, channel: 'online', targets, upTo, programme, cards })
    await tx`
      UPDATE orders SET loyalty_settled_key = ${o.status + ':' + o.payment_status + ':' + (o.refunded_pence || 0)}
       WHERE tenant_id = ${tenantId} AND id = ${orderId}`
    return { member_id: o.loyalty_member_id, status: o.status }
  })
}

/** After till events: settle each changed check that has loyalty on it. */
export function settleChangedChecks(tenantId, venueId, changed, log) {
  for (const c of Object.values(changed || {})) {
    if (!c?.loyalty?.member_id && !(c?.discounts || []).some(d => d.loyalty_redemption_id)) continue
    settleCheck(tenantId, venueId, c.id).catch(err => log?.warn({ err }, 'loyalty settle after till events failed'))
  }
}

/**
 * The minute sweep: reservations nobody used (past their time) put back,
 * checks and orders that changed since they were last settled settled
 * again, and points of members who haven't earned or spent for the
 * programme's expiry time taken off. Last, cross-group identities no member
 * uses are deleted (none exist while cross-group loyalty is off, migration
 * 369): the one place an identity goes, whatever cleared its last link.
 */
export async function sweepLoyalty({ log } = {}) {
  let done = 0
  try {
    const stale = await systemSql`
      SELECT r.* FROM loyalty_redemptions r
       WHERE r.status = 'reserved' AND r.expires_at < now()
         AND NOT EXISTS (SELECT 1 FROM pos_checks c WHERE c.tenant_id = r.tenant_id AND c.id = r.check_id
                         AND c.state->'discounts' @> jsonb_build_array(jsonb_build_object('loyalty_redemption_id', r.id::text)))
       LIMIT 200`
    for (const r of stale) {
      await withTenant(r.tenant_id, tx => releaseRedemption(tx, r, 'Not used')).then(() => done++).catch(err => log?.warn({ err }, 'loyalty release failed'))
    }
    const checks = await systemSql`
      SELECT tenant_id, venue_id, id FROM pos_checks
       WHERE (loyalty_member_id IS NOT NULL OR state->'discounts' @? '$[*] ? (exists(@.loyalty_redemption_id))')
         AND updated_at > now() - interval '30 days'
         AND loyalty_settled_key IS DISTINCT FROM (status || ':' || last_seq)
       LIMIT 200`
    for (const c of checks) await settleCheck(c.tenant_id, c.venue_id, c.id).then(() => done++).catch(err => log?.warn({ err }, 'loyalty check settle failed'))
    const orders = await systemSql`
      SELECT o.tenant_id, o.id FROM orders o
       WHERE (o.loyalty_member_id IS NOT NULL OR EXISTS (SELECT 1 FROM loyalty_redemptions r WHERE r.tenant_id = o.tenant_id AND r.order_id = o.id))
         AND o.created_at > now() - interval '60 days'
         AND o.loyalty_settled_key IS DISTINCT FROM (o.status || ':' || o.payment_status || ':' || COALESCE(o.refunded_pence, 0))
       LIMIT 200`
    for (const o of orders) await settleOrder(o.tenant_id, o.id).then(() => done++).catch(err => log?.warn({ err }, 'loyalty order settle failed'))
    // Points expiry: whole balance after the programme's months with nothing earned or spent.
    const expiring = await systemSql`
      SELECT m.tenant_id, m.id FROM loyalty_members m
        JOIN loyalty_programmes p ON p.id = m.programme_id AND p.enabled
       WHERE m.status = 'active' AND m.points > 0
         AND (p.settings->'points'->>'expiry_months') ~ '^[0-9]+$'
         AND m.last_activity_at < now() - make_interval(months => (p.settings->'points'->>'expiry_months')::int)
       LIMIT 200`
    for (const e of expiring) {
      await withTenant(e.tenant_id, async tx => {
        const m = await loadMember(tx, e.tenant_id, e.id, { lock: true })
        if (m && m.points > 0) await addPoints(tx, m, { kind: 'expire', points: -m.points, source_kind: 'expiry', source_id: new Date().toISOString().slice(0, 10), note: 'Points expired' })
      }).then(() => done++).catch(err => log?.warn({ err }, 'loyalty expiry failed'))
    }
    await systemSql`DELETE FROM loyalty_codes WHERE expires_at < now() - interval '1 day'`
    await systemSql`DELETE FROM loyalty_sessions WHERE expires_at < now()`
    await systemSql`
      UPDATE loyalty_member_rewards SET status = 'expired', updated_at = now()
       WHERE status = 'available' AND expires_at IS NOT NULL AND expires_at <= now()`
  } catch (err) {
    log?.warn({ err }, 'loyalty sweep failed')
  }
  try {
    // Identities no member uses, 500 at a time: two statements in one
    // system-mode READ COMMITTED transaction. The first locks the unused ones,
    // skipping any a linking transaction holds (its foreign-key check's key
    // share lock); its snapshot can be from before a link that commits while
    // it runs, and that row is then free to lock. The delete takes a fresh
    // snapshot once the locks are held, so it sees such a link and keeps the
    // identity; a link tried after the locks waits, then fails (23503). One
    // statement can't do this: its NOT EXISTS reads the old snapshot and ON
    // DELETE SET NULL clears the new link without an error.
    await withSystem(async tx => {
      await tx`SET TRANSACTION ISOLATION LEVEL READ COMMITTED`
      const unused = await tx`
        SELECT i.id FROM loyalty_identities i
         WHERE NOT EXISTS (SELECT 1 FROM loyalty_members m WHERE m.identity_id = i.id)
         LIMIT 500 FOR UPDATE SKIP LOCKED`
      if (!unused.length) return
      await tx`
        DELETE FROM loyalty_identities i
         WHERE i.id = ANY(${unused.map(r => r.id)}::uuid[])
           AND NOT EXISTS (SELECT 1 FROM loyalty_members m WHERE m.identity_id = i.id)`
    })
  } catch (err) {
    log?.warn({ err }, 'loyalty identities sweep failed')
  }
  return done
}

// ── The web app's sign-in: an emailed 6-digit code ──────────────────────────

/**
 * Email a sign-in code. The reply is the same whether or not the email is a
 * member (joining needs the code too). At most a few codes an hour per address.
 * Open while accounts are (the programme on, or accounts_open for vouchers).
 *
 * The email is the guest email designer's loyalty.code kind
 * (shared/emails/loyalty.js), one design for the group: read and built in
 * the transaction that stores the code (buildGuestEmail(): the group's
 * design, else the built-in, the look and the brand), drawn after it with
 * its plain-text part and sent, not awaited, through the email settings
 * guestEmails.js mailVenue() picks (a venue with settings first, then the
 * booking widget's, then the oldest; none: the platform's sender). From:
 * the settings' From name, else the brand. brandName: the group's Brand name
 * by the names rule (tenantSite().name).
 */
export async function requestSignInCode({ tenantId, brandName, email, log }) {
  const mail = cleanEmail(email)
  if (!looksLikeEmail(mail)) throw httpError(400, 'Enter a valid email address')
  const hash = emailHash(mail)
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0')
  const parts = await withTenant(tenantId, async tx => {
    const programme = await ensureProgramme(tx, tenantId)
    if (!accountsOpen(programme)) throw httpError(422, 'Loyalty isn\'t switched on here')
    const [{ n }] = await tx`
      SELECT count(*)::int AS n FROM loyalty_codes WHERE tenant_id = ${tenantId} AND email_hash = ${hash} AND created_at > now() - interval '1 hour'`
    if (n >= MAX_CODES_PER_HOUR) return null
    await tx`
      INSERT INTO loyalty_codes (tenant_id, email_hash, code_hash, expires_at)
      VALUES (${tenantId}, ${hash}, ${sha256(hash + ':' + code)}, now() + make_interval(mins => ${CODE_MINUTES}))`
    const sender = await mailVenue(tx, tenantId)
    const business = brandName || sender.venue?.name || 'us'
    // With the programme off it is the guest's account (gift vouchers), not loyalty.
    const fields = codeFields({ loyalty: programme.enabled, programmeName: programme.settings.name, business, minutes: CODE_MINUTES, code })
    const built = await buildGuestEmail(tx, { tenantId, kindId: CODE_KIND, fields, details: codeDetails(fields) })
    return { built, mail: mailFrom(sender.settings, business) }
  })
  if (!parts) return { sent: false }
  const { provider, credentials, from, replyTo } = parts.mail
  renderGuestEmail(parts.built)
    .then(({ subject, html, text }) => sendEmail({ tenantId, provider, credentials, from, to: mail, replyTo, subject, html, text }))
    .catch(err => log?.warn({ err: err?.message }, 'loyalty code email failed'))
  return { sent: true }
}

/**
 * Check a code. A member gets a session; an address that isn't a member
 * gets a join ticket (30 minutes) to join with.
 * -> { session, member } | { join_ticket }
 */
export async function verifySignInCode({ tenantId, email, code }) {
  const mail = cleanEmail(email)
  const clean = String(code || '').replace(/\s+/g, '')
  const wrong = () => httpError(422, 'That code is wrong or has run out. Ask for a new one.')
  if (!looksLikeEmail(mail) || !/^\d{6}$/.test(clean)) throw wrong()
  const hash = emailHash(mail)
  const out = await withTenant(tenantId, async tx => {
    const [row] = await tx`
      SELECT id, code_hash, attempts FROM loyalty_codes
       WHERE tenant_id = ${tenantId} AND email_hash = ${hash} AND used_at IS NULL AND expires_at > now()
       ORDER BY created_at DESC LIMIT 1 FOR UPDATE`
    if (!row || row.attempts >= MAX_ATTEMPTS) return { error: true }
    const ok = crypto.timingSafeEqual(Buffer.from(row.code_hash, 'hex'), Buffer.from(sha256(hash + ':' + clean), 'hex'))
    if (!ok) {
      await tx`UPDATE loyalty_codes SET attempts = attempts + 1 WHERE id = ${row.id}`
      return { error: true }
    }
    await tx`UPDATE loyalty_codes SET used_at = now() WHERE id = ${row.id}`
    const [m] = await tx`SELECT * FROM loyalty_members WHERE tenant_id = ${tenantId} AND email_hash = ${hash} AND status = 'active'`
    if (!m) return { join: true }
    return { member: m, session: await newSession(tx, m) }
  })
  if (out.error) throw wrong()
  if (out.join) return { join_ticket: await makeLink('loyalty_join', { t: tenantId, h: hash }, JOIN_TICKET_HOURS) }
  return out
}

/** The email hash a join ticket was made for (this tenant), else null. */
export async function readJoinTicket(tenantId, ticket) {
  const d = await readLink('loyalty_join', ticket)
  return d && d.t === tenantId ? d.h : null
}

export async function newSession(tx, member) {
  const token = 'ls_' + newToken(24)
  await tx`
    INSERT INTO loyalty_sessions (token_hash, tenant_id, member_id, expires_at)
    VALUES (${sha256(token)}, ${member.tenant_id}, ${member.id}, now() + make_interval(days => ${SESSION_DAYS}))`
  return token
}

/** The member a web app session belongs to (this tenant, active), else null. */
export async function sessionMember(tenantId, token) {
  const t = String(token || '')
  if (!/^ls_[A-Za-z0-9_-]{30,40}$/.test(t)) return null
  return withTenant(tenantId, async tx => {
    const [s] = await tx`
      UPDATE loyalty_sessions SET last_used_at = now()
       WHERE token_hash = ${sha256(t)} AND tenant_id = ${tenantId} AND expires_at > now()
       RETURNING member_id`
    if (!s) return null
    const m = await loadMember(tx, tenantId, s.member_id)
    return m && m.status === 'active' ? m : null
  })
}

export async function endSession(tenantId, token) {
  await withTenant(tenantId, tx => tx`DELETE FROM loyalty_sessions WHERE token_hash = ${sha256(String(token || ''))} AND tenant_id = ${tenantId}`)
}

// ── GDPR: export and erasure ────────────────────────────────────────────────

/** Everything kept about a member, as one object (the guest's download, the admin's export). */
export async function exportMember(tx, member) {
  const ledger = await tx`
    SELECT kind, points, stamps, stamp_card_id, source_kind, source_id, venue_id, channel, spend_pence, note, created_at
      FROM loyalty_ledger WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} ORDER BY created_at`
  const rewards = await tx`
    SELECT mr.reward_id, mr.source, mr.status, mr.expires_at, mr.issued_at, mr.used_at, r.data->>'name' AS name
      FROM loyalty_member_rewards mr JOIN loyalty_rewards r ON r.id = mr.reward_id
     WHERE mr.tenant_id = ${member.tenant_id} AND mr.member_id = ${member.id} ORDER BY mr.issued_at`
  const redemptions = await tx`
    SELECT name, points, channel, status, discount_pence, reserved_at, used_at, released_at
      FROM loyalty_redemptions WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id} ORDER BY reserved_at`
  const [{ n: devices }] = await tx`SELECT count(*)::int AS n FROM loyalty_wallet_devices WHERE tenant_id = ${member.tenant_id} AND member_id = ${member.id}`
  return {
    exported_at: new Date().toISOString(),
    member: Object.fromEntries(MEMBER_COLS.filter(k => !['card_token', 'customer_id'].includes(k)).map(k => [k, member[k]])),
    // The account (gift vouchers) and the programme: what was agreed to for each, and when.
    account: {
      in_programme: inProgramme(member),
      joined_programme_at: member.loyalty_joined_at || null,
      account_consent: member.consent?.account || null,
      programme_consent: member.consent?.terms || null,
    },
    points_history: ledger,
    rewards,
    redemptions,
    wallet_devices: devices,
  }
}

// Pepper's tools about one member (ai/tools/loyalty.js): notes, reasons and details are their input.
const MEMBER_TOOLS = ['loyalty_member', 'change_points', 'give_reward', 'take_back_reward', 'add_loyalty_member', 'update_loyalty_member']

/**
 * Erase a member: name, email, phone, notes, tags, consents, the
 * cross-group link and wallet cleared; sessions, codes and wallet devices
 * deleted; the card stops working. The ledger keeps its numbers (no
 * personal data in it). Rewards taken out and not used are put back
 * first. Gift vouchers (step W3): the person's own details on vouchers, as
 * a buyer and as a recipient, found by the account's email and the account
 * itself (voucherSvc
 * forgetVoucherPerson(), D21), so the account's delete, staff's erase and
 * Customers > Anonymise all forget them by role: the other person on each
 * voucher keeps theirs and a gift still works.
 */
export async function eraseMember(tx, tenantId, memberId) {
  const { eraseFromAi, lockErasing } = await import('../ai/erase.js')
  await lockErasing(tx, tenantId)
  const m = await loadMember(tx, tenantId, memberId, { lock: true })
  if (!m) throw httpError(404, 'Member not found')
  if (m.status === 'erased') return m
  // Before the row is anonymised (its email hash goes). A dynamic import:
  // voucherSvc.js imports this file (the same way routes/customers.js reaches both).
  const { forgetVoucherPerson } = await import('./voucherSvc.js')
  for (const role of ['buyer', 'recipient']) {
    await forgetVoucherPerson(tx, tenantId, { role, email_hash: m.email_hash || null, account_id: m.id })
  }
  // Pepper's chats and its record of what it did, where staff looked them up or changed their
  // points: the ones with the email they proved or their member number. Guests press this
  // themselves and can type any name or phone, so those never find a chat, and come out of these
  // only. Their WhatsApp chats are about bookings and orders, and go with the customer
  // (routes/customers.js).
  await eraseFromAi(tx, tenantId, [m.email, m.member_no, formatMemberNo(m.member_no)], { whatsapp: false, also: [m.name, m.phone, m.notes], empty: MEMBER_TOOLS })
  for (const r of await tx`SELECT * FROM loyalty_redemptions WHERE tenant_id = ${tenantId} AND member_id = ${m.id} AND status = 'reserved'`) {
    await releaseRedemption(tx, r, 'Member erased')
  }
  await tx`DELETE FROM loyalty_sessions WHERE tenant_id = ${tenantId} AND member_id = ${m.id}`
  await tx`DELETE FROM loyalty_wallet_devices WHERE tenant_id = ${tenantId} AND member_id = ${m.id}`
  if (m.email_hash) await tx`DELETE FROM loyalty_codes WHERE tenant_id = ${tenantId} AND email_hash = ${m.email_hash}`
  await tx`UPDATE loyalty_member_rewards SET status = 'cancelled', note = NULL, updated_at = now()
            WHERE tenant_id = ${tenantId} AND member_id = ${m.id} AND status IN ('available', 'reserved')`
  await tx`UPDATE loyalty_ledger SET note = NULL, created_by = NULL WHERE tenant_id = ${tenantId} AND member_id = ${m.id} AND source_kind = 'staff'`
  const [erased] = await tx`
    UPDATE loyalty_members
       SET status = 'erased', name = NULL, email = NULL, email_hash = NULL, phone = NULL, notes = NULL, tags = '{}',
           consent = '{}'::jsonb, marketing_opt_in = false, marketing_opt_in_at = NULL, customer_id = NULL, identity_id = NULL,
           card_token = ${newToken(24)}, wallet_token = NULL, points = 0, erased_at = now(), updated_at = now()
     WHERE id = ${m.id} AND tenant_id = ${tenantId} RETURNING *`
  // An identity no member uses any more goes in the minute sweep (sweepLoyalty()).
  return erased
}

/** Erase the loyalty memberships of a customer (Customers > Anonymise). */
export async function eraseMembersOfCustomer(tx, tenantId, customerId, emails = []) {
  const hashes = emails.filter(Boolean).map(emailHash)
  const rows = await tx`
    SELECT id FROM loyalty_members
     WHERE tenant_id = ${tenantId} AND status <> 'erased'
       AND (customer_id = ${customerId} OR email_hash = ANY(${hashes}::text[]))`
  for (const r of rows) await eraseMember(tx, tenantId, r.id)
  return rows.length
}

// ── Wallet token (sealed): the pass web service's key for a member ──────────

export function walletToken(member) {
  return member?.wallet_token ? unseal(member.wallet_token) : null
}

export async function ensureWalletToken(tx, member) {
  if (member.wallet_token) return unseal(member.wallet_token)
  const token = newToken(24)
  await tx`UPDATE loyalty_members SET wallet_token = ${seal(token)} WHERE id = ${member.id} AND tenant_id = ${member.tenant_id}`
  return token
}

export { LOYALTY_CHANNELS }

// ── Addresses and what devices are told ─────────────────────────────────────

/**
 * The tenant's site and names: { slug, origin, name, names, logo_url,
 * favicon_url, colors } (origin = the verified custom domain, else the
 * subdomain). name is the group's Brand name by the names rule (empty: the
 * Account name), what the card, the web app, the sign-in email and the
 * wallet passes show; names is the rule's whole answer (loadBusinessNames():
 * values for {brand} and {legal_name}, the newsletter sentence), read live.
 */
export async function tenantSite(tx, tenantId) {
  const [s] = await tx`
    SELECT ts.subdomain_slug, ts.custom_domain, ts.custom_domain_verified, ts.logo_url, ts.favicon_url, ts.theme
      FROM tenants t LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
     WHERE t.id = ${tenantId}`
  if (!s) return null
  const names = await loadBusinessNames(tx, tenantId)
  const root = env.PUBLIC_ROOT_DOMAIN.toLowerCase()
  const origin = s.custom_domain && s.custom_domain_verified
    ? 'https://' + s.custom_domain
    : s.subdomain_slug ? `${env.PUBLIC_SITE_SCHEME}://${s.subdomain_slug}.${root}` : null
  return {
    slug: s.subdomain_slug || null,
    origin,
    name: names?.brand.name || '',
    names,
    logo_url: s.logo_url || null,
    favicon_url: s.favicon_url || null,
    colors: s.theme?.colors || {},
  }
}

/**
 * What the website's Loyalty block shows (blocks/loyalty_cta.eta, and the
 * builder's canvas through GET /api/loyalty/teaser): the programme's name,
 * how points are earned, the cheapest rewards for points and the stamp cards.
 * null while loyalty or its web app is off (the block then shows nothing).
 */
export async function loyaltyTeaser(tx, tenantId) {
  // Read only (a site render never makes the programme row).
  const [row] = await tx`SELECT * FROM loyalty_programmes WHERE tenant_id = ${tenantId} AND scope = 'tenant'`
  if (!row) return null
  const programme = programmeView(row)
  const s = programme.settings
  if (!programme.enabled || !s.features.web_app) return null
  const [rewards, cards] = await Promise.all([
    s.features.rewards ? loadRewards(tx, tenantId, { activeOnly: true }) : [],
    s.features.stamps ? loadStampCards(tx, tenantId, { activeOnly: true }) : [],
  ])
  const forPoints = rewards.filter(r => r.points_cost).sort((a, b) => a.points_cost - b.points_cost).slice(0, 6)
  const names = forPoints.some(r => r.kind === 'free_item')
    ? Object.fromEntries((await tx`SELECT id, name FROM menu_items WHERE tenant_id = ${tenantId}`).map(r => [r.id, r.name]))
    : {}
  return {
    name: s.name,
    points: s.features.points ? { label: s.points.label, per_pound: s.points.per_pound, welcome: s.points.welcome } : null,
    how: s.features.points ? earnText(s) : '',
    rewards: forPoints.map(r => ({ id: r.id, name: r.name, summary: rewardSummary(r, names), points_cost: r.points_cost })),
    stamp_cards: cards.map(c => ({ id: c.id, name: c.name, stamps_needed: c.stamps_needed })),
    link: '/loyalty',
    // The card's colours, for the Loyalty card block (blocks/loyalty_card.eta).
    card: cardColours(s, (await tenantSite(tx, tenantId))?.colors || {}),
  }
}

/** The loyalty block in a till's or kiosk's config (null when off for the channel). */
export async function deviceLoyalty(tx, tenantId, venueId, channel) {
  if (await atPracticeLocation(tenantId)) return null
  const programme = await ensureProgramme(tx, tenantId)
  if (!programme.enabled) return null
  const earn = channelOn(programme, channel, 'earn', venueId)
  const redeem = channelOn(programme, channel, 'redeem', venueId)
  if (!earn && !redeem) return null
  const s = programme.settings
  const site = await tenantSite(tx, tenantId)
  const { terms_text, marketing_text } = signupWords(s, site?.names)
  return {
    name: s.name,
    points: s.features.points, points_label: s.points.label, per_pound: s.points.per_pound, min_spend_pence: s.points.min_spend_pence,
    stamps: s.features.stamps,
    earn, redeem,
    join_url: s.features.web_app && site?.origin ? site.origin + '/loyalty' : null,
    // What a guest agrees to when they join at the till or on the ordering
    // page, as they see it: the group's names filled in (signupWords()).
    signup: { ask_phone: s.signup.ask_phone, terms_text, marketing_text },
  }
}

/**
 * The joining words as guests see them and agree to them, with the group's
 * names filled in (shared/loyalty.js signupWords(), the names read live by
 * loadBusinessNames()): what joinMember(), joinLoyalty() and the newsletter
 * yes record on the member.
 */
export async function joiningWords(tx, tenantId, programme) {
  return signupWords(programme.settings, await loadBusinessNames(tx, tenantId))
}

// ── Online ordering ─────────────────────────────────────────────────────────

/**
 * The rewards a signed-in guest picked for an online basket, checked: each
 * spendable online at this venue, points rewards affordable together.
 * -> [{ want, reward }] (reward = normaliseReward() + id)
 */
export async function onlineRewardPicks(tx, member, programme, venueId, wants = []) {
  if (!wants.length) return []
  if (!channelOn(programme, 'online', 'redeem', venueId)) throw httpError(422, 'Rewards can\'t be used for online orders here', { code: 'reward_invalid' })
  const spendable = await spendableRewards(tx, member, programme, 'online')
  const out = []
  let points = 0
  const seen = new Set()
  for (const w of wants) {
    const key = w.member_reward_id ? 'held:' + w.member_reward_id : 'points:' + w.reward_id
    if (seen.has(key)) continue
    seen.add(key)
    const s = spendable.find(x => x.key === key)
    if (!s) throw httpError(422, 'That reward isn\'t available any more', { code: 'reward_invalid' })
    points += s.points_cost || 0
    out.push({ want: w.member_reward_id ? { member_reward_id: w.member_reward_id } : { reward_id: w.reward_id }, reward: s.reward })
  }
  if (points > member.points) throw httpError(422, 'Not enough ' + programme.settings.points.label + ' for those rewards', { code: 'reward_invalid' })
  return out
}
