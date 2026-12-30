// src/services/displaySvc.js
//
// Customer displays on the server (migration 440, docs/CUSTOMER_DISPLAY.md;
// the rules are shared/customerDisplay.js).
//
//   displayConfig()        what a display is given: its design, the venue, the
//                          words for joining the newsletter, what it follows
//   displaysOf()           the displays linked to a till or kiosk (its config
//                          says how many, so one with none sends nothing)
//   show(), nowFor()       a till's or kiosk's order as its guest sees it, kept
//                          and pushed (room 'display:<display id>')
//   askGuest(), endAsk()   what staff put on the display
//   takeEntry()            what a guest entered
//   checkEntries(), removeEntry(), eraseEntriesOfCustomer(), cleanUpEntries()
//
// A display has no say in anything but its own guest's entries, and only for the
// order its till or kiosk is showing at that moment.

import crypto from 'node:crypto'
import { withTenant } from '../config/db.js'
import { broadcast } from '../config/ws.js'
import { httpError } from '../middleware/error.js'
import {
  normaliseDisplay, templateDisplay, cleanSignature, ENTRY_KEEP_DAYS, viewOver,
} from '../../../shared/customerDisplay.js'
import { isEmail, emailHint } from '../../../shared/kiosk.js'
import { ulid } from '../../../shared/pos/ids.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { guestReceipt } from './receiptSvc.js'
import { loadBrandFonts } from './brandFontsSvc.js'
import { atPracticeLocation, findAnywhere } from './practice.js'
import { displayFonts } from '../../../shared/customerDisplayHtml.js'
import { displayFromKit, kitFromBrand } from '../../../shared/themeKit.js'

const sha = v => crypto.createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)

export const designView = d => ({ id: d.id, name: d.name, design: normaliseDisplay(d.design), updated_at: d.updated_at })

/** A built-in design in the group's brand (Brand & theme); as it is while the brand has no colours. */
export async function brandedTemplate(tx, tenantId, key) {
  const design = templateDisplay(key)
  const [site] = await tx`SELECT theme FROM tenant_site WHERE tenant_id = ${tenantId}`
  return site?.theme?.colors ? normaliseDisplay(displayFromKit(kitFromBrand(site), design)) : design
}

/** The design a display shows: its own pick, else the group's first, else the built-in one. */
export async function designFor(tx, tenantId, settings) {
  const [d] = await tx`
    SELECT id, name, design FROM display_designs WHERE tenant_id = ${tenantId}
     ORDER BY (id::text = ${settings?.display_design_id || ''}) DESC, created_at, id LIMIT 1`
  return d ? { id: d.id, name: d.name, design: normaliseDisplay(d.design) } : { id: null, name: 'Standard', design: await brandedTemplate(tx, tenantId, 'tablet') }
}

/** The till or kiosk a display follows: { id, name, kind }, or null (none, or taken off since). Its settings as they are now. */
export async function sourceOf(tx, device) {
  const [s] = await tx`
    SELECT s.id, s.name, s.kind FROM pos_devices d JOIN pos_devices s ON s.id::text = d.settings->>'source_id' AND s.tenant_id = d.tenant_id AND s.venue_id = d.venue_id
     WHERE d.id = ${device.id} AND d.tenant_id = ${device.tenant_id} AND s.kind IN ('terminal', 'kiosk') AND s.revoked_at IS NULL`
  return s || null
}

/** Ids of the displays that follow a till or kiosk. */
export async function displaysOf(tx, tenantId, venueId, sourceId) {
  const rows = await tx`
    SELECT id FROM pos_devices
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND kind = 'display' AND revoked_at IS NULL AND settings->>'source_id' = ${sourceId}
     ORDER BY created_at, id`
  return rows.map(r => r.id)
}

/** What a linked till is told about its displays (GET /pos-api/config): null with none. */
export async function displaysForTill(tx, tenantId, venueId, sourceId) {
  const ids = await displaysOf(tx, tenantId, venueId, sourceId)
  if (!ids.length) return null
  const [first] = await tx`SELECT settings FROM pos_devices WHERE id = ${ids[0]} AND tenant_id = ${tenantId}`
  const { design } = await designFor(tx, tenantId, first?.settings)
  return { count: ids.length, questions: design.questions.map(q => ({ id: q.id, text: q.text })) }
}

export async function displayConfig(tx, tenantId, venueId, device) {
  const [[venue], { id, design }, names, own] = await Promise.all([
    tx`SELECT id, name, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`,
    designFor(tx, tenantId, device.settings),
    loadBusinessNames(tx, tenantId, { venueId }),
    loadBrandFonts(tx, tenantId),
  ])
  const source = await sourceOf(tx, { ...device, tenant_id: tenantId, venue_id: venueId })
  const out = {
    device, venue: { id: venue.id, name: venue.name, timezone: venue.timezone || 'Europe/London' },
    design_id: id, design, source,
    // The group's own fonts the design names (shared/brandFonts.js): their @font-face rules are the display's.
    fonts: own.filter(f => displayFonts(design).includes(f.family)),
    newsletter_text: names?.newsletter?.filled || '',
  }
  return { ...out, version: sha(out) }
}

// ── What is shown ──────────────────────────────────────────────────

const IDLE = { stage: 'idle' }
const openAsk = r => (r?.ask?.state === 'waiting' ? r.ask : null)

/** As a display is given it. A till that went quiet long ago shows nothing. */
function nowView(r) {
  if (!r || viewOver(r.view, r.shown_at)) return { view: IDLE, ask: null, n: Number(r?.n || 0) }
  const a = openAsk(r)
  return { view: r.view, ask: a ? { id: a.id, kind: a.kind, question: a.question ?? null, answers: a.answers ?? null } : null, n: Number(r.n) }
}
const push = (ids, r) => { for (const id of ids) broadcast('display:' + id, { type: 'display.now', now: nowView(r) }) }
const tellSource = d => broadcast('pos:' + d.venue_id, { type: 'pos.display', device_id: d.id })

/** A till or kiosk says what its guest sees now. n: its own count, so an older one never goes over a newer. */
export async function show(device, { view, n }) {
  const out = await withTenant(device.tenant_id, async tx => {
    const ids = await displaysOf(tx, device.tenant_id, device.venue_id, device.id)
    if (!ids.length) return { ids }
    const checkId = view.check_id || null
    // Another order: what was asked about the one before is over.
    const [r] = await tx`
      INSERT INTO display_now (source_id, tenant_id, venue_id, check_id, view, n)
      VALUES (${device.id}, ${device.tenant_id}, ${device.venue_id}, ${checkId}, ${tx.json(view)}, ${n})
      ON CONFLICT (source_id) DO UPDATE
         SET check_id = EXCLUDED.check_id, view = EXCLUDED.view, n = EXCLUDED.n, shown_at = now(), venue_id = EXCLUDED.venue_id,
             ask = CASE WHEN display_now.check_id IS NOT DISTINCT FROM EXCLUDED.check_id THEN display_now.ask ELSE NULL END
       WHERE display_now.n < EXCLUDED.n AND display_now.tenant_id = EXCLUDED.tenant_id
      RETURNING *`
    // Behind the count kept here (its clock was put back): it is told, and goes on from there.
    const [kept] = r ? [] : await tx`SELECT n FROM display_now WHERE source_id = ${device.id} AND tenant_id = ${device.tenant_id}`
    return { ids, r, behind: kept ? Number(kept.n) : null }
  })
  if (out.r) push(out.ids, out.r)
  return { ok: true, displays: out.ids.length, ...(out.behind ? { behind: out.behind } : {}) }
}

async function nowRow(tx, d, sourceId, { lock = false } = {}) {
  const [r] = await tx`
    SELECT * FROM display_now WHERE source_id = ${sourceId} AND tenant_id = ${d.tenant_id} AND venue_id = ${d.venue_id} ${lock ? tx`FOR UPDATE` : tx``}`
  return r || null
}

/** What a display shows now: its till's or kiosk's order, or nothing. */
export async function nowFor(display) {
  return withTenant(display.tenant_id, async tx => {
    const source = await sourceOf(tx, display)
    return nowView(source ? await nowRow(tx, display, source.id) : null)
  })
}

// ── What staff ask for ─────────────────────────────────────────────

const askView = a => (a ? { id: a.id, kind: a.kind, check_id: a.check_id, question: a.question ?? null, state: a.state, answer: a.answer ?? null, sent: a.sent ?? null } : null)

/** The till puts something on its display for the guest to do, for the order it is showing. */
export async function askGuest(till, { kind, check_id, question_id = null }) {
  const out = await withTenant(till.tenant_id, async tx => {
    const ids = await displaysOf(tx, till.tenant_id, till.venue_id, till.id)
    if (!ids.length) throw httpError(422, 'This till has no customer display', { code: 'no_display' })
    const r = await nowRow(tx, till, till.id, { lock: true })
    if (!r || r.check_id !== check_id) throw httpError(409, 'The display isn\'t showing this order yet: try again', { code: 'not_shown' })
    const ask = { id: ulid(), kind, check_id, state: 'waiting' }
    if (kind === 'question') {
      const [first] = await tx`SELECT settings FROM pos_devices WHERE id = ${ids[0]} AND tenant_id = ${till.tenant_id}`
      const q = (await designFor(tx, till.tenant_id, first?.settings)).design.questions.find(x => x.id === question_id)
      if (!q) throw httpError(422, 'That question isn\'t on the display\'s design any more')
      Object.assign(ask, { question: q.text, answers: q.answers })
    }
    const [saved] = await tx`UPDATE display_now SET ask = ${tx.json(ask)}, shown_at = now() WHERE source_id = ${till.id} AND tenant_id = ${till.tenant_id} RETURNING *`
    return { ids, r: saved }
  })
  push(out.ids, out.r)
  return { ask: askView(out.r.ask) }
}

/** How it stands: the till asks while its window is open. */
export async function askNow(till) {
  const r = await withTenant(till.tenant_id, tx => nowRow(tx, till, till.id))
  return { ask: askView(r?.ask) }
}

export async function endAsk(till) {
  const out = await withTenant(till.tenant_id, async tx => {
    const ids = await displaysOf(tx, till.tenant_id, till.venue_id, till.id)
    const [r] = await tx`UPDATE display_now SET ask = NULL WHERE source_id = ${till.id} AND tenant_id = ${till.tenant_id} RETURNING *`
    return { ids, r }
  })
  if (out.r) push(out.ids, out.r)
  return { ok: true }
}

// ── What a guest entered ───────────────────────────────────────────

/** The newsletter: only with the guest's agreement, and the words they agreed to are kept. */
async function joinNewsletter(tx, display, email) {
  const { tenant_id: tenantId, venue_id: venueId } = display
  if (await atPracticeLocation(tenantId)) return null
  const words = (await loadBusinessNames(tx, tenantId, { venueId }))?.newsletter?.filled || ''
  if (!words) throw httpError(422, 'The newsletter isn\'t set up here')
  const { upsertCustomer } = await import('../routes/customers.js')
  // Someone on the list already keeps their name: a guest at a display gives none.
  const [known] = await tx`SELECT name FROM customers WHERE tenant_id = ${tenantId} AND lower(email) = lower(${email}) AND is_anonymised = false LIMIT 1`
  const customerId = await upsertCustomer(tx, tenantId, { name: known?.name || 'Newsletter guest', email, marketing: true, source: 'customer_display' })
  return { customerId, agreed: words }
}

/**
 * What a guest entered on a display. submit(event) hands the check's event to the
 * venue's sequencer (routes/posApi.js takeEvents()): answered { ok, error }.
 * An entry for an order counts only for the one its till or kiosk is showing.
 */
export async function takeEntry(display, body, submit) {
  const { kind } = body
  const email = body.email == null ? null : String(body.email).trim()
  if (['receipt', 'newsletter'].includes(kind) && !isEmail(email)) throw httpError(400, 'That isn\'t an email address')
  if (kind === 'newsletter' && body.agreed !== true) throw httpError(400, 'Tick the box to agree first')
  const signature = kind === 'signature' ? cleanSignature(body.signature) : null
  if (kind === 'signature' && !signature) throw httpError(400, 'Please sign in the box')

  const at = await withTenant(display.tenant_id, async tx => {
    const source = await sourceOf(tx, display)
    const r = source ? await nowRow(tx, display, source.id) : null
    const [own] = await tx`SELECT settings FROM pos_devices WHERE id = ${display.id} AND tenant_id = ${display.tenant_id}`
    return { source, r, design: (await designFor(tx, display.tenant_id, own?.settings)).design }
  })
  const ask = openAsk(at.r)
  const answersAsk = !!body.ask_id
  if (answersAsk && ask?.id !== body.ask_id) throw httpError(409, 'The till isn\'t asking for this any more', { code: 'over' })
  const checkId = at.r?.check_id || null
  if (kind !== 'newsletter' && (!checkId || body.check_id !== checkId || viewOver(at.r.view, at.r.shown_at))) {
    throw httpError(409, 'That order isn\'t on the till any more', { code: 'over' })
  }
  if (kind === 'signature' && ask?.kind !== 'signature') throw httpError(409, 'The till isn\'t asking for this any more', { code: 'over' })

  let answer = null
  if (kind === 'answer') {
    const q = answersAsk ? { text: ask.question, answers: ask.answers } : at.design.questions.find(x => x.id === body.question_id)
    if (!q || !q.answers?.includes(body.answer)) throw httpError(422, 'Pick one of the answers')
    answer = { question: q.text, answer: body.answer }
  }

  let done = { ok: true }
  if (kind !== 'none') {
    const id = crypto.randomUUID()
    // Sent first: an address that doesn't work is typed again, and nothing says otherwise.
    if (kind === 'receipt') {
      const r = await guestReceipt(display, { check_id: checkId, email })
      done = { ok: true, sent_to: r.sent_to || null, will_send_to: r.will_send_to || null }
    }
    // Then on the check: an entry the check refuses (cancelled meanwhile) is not kept.
    if (kind !== 'newsletter') {
      const r = await submit({
        id: ulid(), type: 'check.guest_entry', check_id: checkId, client_at: new Date().toISOString(),
        payload: { entry_id: id, kind, ...(answer || {}) },
      })
      if (!r.ok) throw httpError(r.code === 'missing' ? 409 : 422, r.code === 'missing' ? 'The till hasn\'t sent this order yet: try again in a moment' : r.error, { code: r.code })
    }
    const news = kind === 'newsletter' || (kind === 'receipt' && body.agreed === true)
    await withTenant(display.tenant_id, async tx => {
      const row = (k, value, customerId = null, rowId = crypto.randomUUID()) => tx`
        INSERT INTO display_entries (id, tenant_id, venue_id, display_id, source_id, check_id, kind, value, customer_id)
        VALUES (${rowId}, ${display.tenant_id}, ${display.venue_id}, ${display.id}, ${at.source?.id ?? null}, ${k === 'newsletter' && kind === 'newsletter' ? null : checkId}, ${k}, ${tx.json(value)}, ${customerId})`
      if (kind !== 'newsletter') await row(kind, kind === 'signature' ? signature : answer || {}, null, id)
      if (news) {
        const joined = await joinNewsletter(tx, display, email)
        if (joined) await row('newsletter', { agreed: joined.agreed }, joined.customerId)
      }
    })
    if (kind === 'newsletter') done = { ok: true, joined: emailHint(email) }
  }

  // The till's question is answered: it hears at once, and the display goes back to the order.
  if (answersAsk && at.source) {
    const out = await withTenant(display.tenant_id, async tx => {
      const r = await nowRow(tx, display, at.source.id, { lock: true })
      if (openAsk(r)?.id !== body.ask_id) return null
      const next = { ...r.ask, state: kind === 'none' ? 'declined' : 'done', answer: answer?.answer ?? null, sent: done.sent_to || done.will_send_to || null }
      const [saved] = await tx`UPDATE display_now SET ask = ${tx.json(next)} WHERE source_id = ${at.source.id} AND tenant_id = ${display.tenant_id} RETURNING *`
      return { r: saved, ids: await displaysOf(tx, display.tenant_id, display.venue_id, at.source.id) }
    })
    if (out) {
      push(out.ids, out.r)
      tellSource({ id: at.source.id, venue_id: display.venue_id })
    }
  }
  return done
}

// ── Kept, shown and forgotten ──────────────────────────────────────

/** What guests entered for a check, newest last. */
export async function checkEntries(tx, tenantId, checkId) {
  return tx`
    SELECT e.id, e.kind, e.value, e.created_at, d.name AS display_name
      FROM display_entries e LEFT JOIN pos_devices d ON d.id = e.display_id AND d.tenant_id = e.tenant_id
     WHERE e.tenant_id = ${tenantId} AND e.check_id = ${checkId}
     ORDER BY e.created_at, e.id`
}

/** Erasing a guest (Customers, Anonymise): what they entered, and what was entered on their loyalty checks. */
export async function eraseEntriesOfCustomer(tx, tenantId, customerId, emails = []) {
  // The same memberships as eraseMembersOfCustomer() is about to erase.
  const { emailHash } = await import('./loyaltySvc.js')
  const hashes = emails.filter(Boolean).map(emailHash)
  const rows = await tx`
    DELETE FROM display_entries e
     WHERE e.tenant_id = ${tenantId}
       AND (e.customer_id = ${customerId}
            OR e.check_id IN (SELECT check_id FROM display_entries WHERE tenant_id = ${tenantId} AND customer_id = ${customerId} AND check_id IS NOT NULL)
            OR EXISTS (
              SELECT 1 FROM pos_checks c JOIN loyalty_members m ON m.tenant_id = c.tenant_id AND m.id::text = c.state->'loyalty'->>'member_id'
               WHERE c.id = e.check_id AND c.tenant_id = ${tenantId} AND (m.customer_id = ${customerId} OR m.email_hash = ANY(${hashes}::text[]))))
    RETURNING e.id`
  return rows.length
}

/** Hourly (jobs/ai-cleanup.js): each kind after its days. */
export async function cleanUpEntries() {
  let removed = 0
  for (const [kind, days] of Object.entries(ENTRY_KEEP_DAYS)) {
    removed += (await findAnywhere('old entries go at every venue', tx => tx`
      DELETE FROM display_entries WHERE kind = ${kind} AND created_at < now() - make_interval(days => ${days}) RETURNING id`)).length
  }
  return { removed }
}
