// src/services/voucherSvc.js
//
// Gift vouchers, the service (gift vouchers step V1, migration 327;
// docs/VOUCHERS.md). The rules are shared/vouchers.js; this file reads and
// writes the tables. From V2 it is also the only place a balance changes
// (addHistory(), which writes the history row and the balance together, as
// loyalty's addPoints() does).
//
//   ensureSettings(tx, tenantId)        the tenant's row, made on first read (Vouchers off)
//   saveSettings(tx, tenantId, body, by)  { enabled, settings } whole; switching
//                                       on needs the website address (a
//                                       tenant_site row with a subdomain, D29);
//                                       a reply address that isn't one, a box over its
//                                       limit or a misspelt name placeholder is refused
//                                       (422, code the box, voucherSettingsProblems());
//                                       guest accounts follow
//                                       (setAccountsOpen())
//   siteAddress(tx, tenantId)           the tenant's site address, or null
//   loadDesigns / loadDesign / designView
//   saveDesign(tx, tenantId, id, body, by)  whole: name, kind, status, product,
//                                       layout; ids checked as the tenant's; an
//                                       item design's VAT worked out (itemVat());
//                                       the card (layout) refused by layoutProblems()
//                                       and its pictures the tenant's own (V3); a
//                                       kind change swaps the card's headline
//                                       block (layoutForKind())
//   cardPictures(tx, tenantId, layout)  every picture on a card from the tenant's
//                                       Media library, with the library's address
//   libraryPictures(tx, tenantId, ids)  { media_id: url } for the tenant's pictures:
//                                       a design read draws each picture from the
//                                       library by id (a replaced file shows, a
//                                       deleted picture is left off, missing_pictures)
//   brand(tx, tenantId)                 the card designer's "Use the brand": name,
//                                       logo, brandColours(), the site's fonts, the card's look
//                                       in the brand (card_look), the terms
//   orderDesigns(tx, tenantId, ids)     drag order: every design once
//   copyDesign / deleteDesign           delete only with no vouchers, else retire
//   itemVat(tx, tenantId, product)      the VAT rate an item design's dishes pay
//                                       everywhere it can be spent, as the till
//                                       rings them (its menus, streams and posTax())
//   newCode(tx, tenantId)               a code (75 random bits), retried on a hash clash
//   nextVoucherNo(tx, tenantId)         the next voucher number
//   codeHash(code)                      sha256 of a normalised code
//   catalog(tx, tenantId)               dishes, venues and order types for the office's pickers
//
// The voucher record (step V2):
//   addHistory(tx, voucher, row)        the only place a balance changes: history row,
//                                       balance, uses and status together
//   issueVoucher(tx, tenantId, opts)    makeVoucher() then activateVoucher(): code, number,
//                                       rules snapshot, expiry, history issue
//   activateVoucher(tx, tenantId, id, opts)  the only place a voucher becomes active (W1 split
//                                       it out): a pending voucher, its expiry from the later
//                                       of now and its send time, history issue
//   officeIssue(tx, tenantId, body, by) a paid voucher_sales row on channel office, 1 to 50
//                                       vouchers, the codes returned once
//   loadVoucher / findByCode (by hash)  raw rows: never sent; voucherView / listView /
//                                       saleView are what routes send (the hint only)
//   voucherDetail / voucherHistory / searchVouchers / loadSales / loadSale
//   extendVoucher (reinstates a lapsed value), adjustVoucher (past the balance: the rest
//   lost, shortfall; an Other voucher payment once), cancelVoucher, freezeVoucher,
//   unfreezeVoucher, reissueCode (new code, page token gone), changeRecipient
//   forgetVoucherPerson(tx, tenantId, { role, email_hash, account_id, voucher_id })
//   forgetOnVoucher                     the office's forget on one voucher
//   liabilityAt(tx, tenantId, at, by)   the one balance function: gross, SPV VAT, net
//   balancesAt(tx, tenantId, at, opts)  (P1) its rows, one per voucher with value left at `at`:
//                                       the reports' voucher_balances work lists them
//   summary(tx, tenantId)               the Vouchers tab's totals
//   otherVoucherPayments                the tills' Other voucher payments not settled yet
//   homeVenue / emailHash / emailHint
//
// Printed card batches (step V4, migration 328; the print files are
// services/voucherPrint.js):
//   makeCodes(tx, tenantId, n)          the one code maker (newCode() is one of them)
//   makeCards(tx, tenantId, opts)       the one maker of inactive cards: form card, a code
//                                       and number each, face 0 or the batch's value, no history
//   makeBatch / loadBatches / loadBatch / batchView / batchRow
//   cancelBatch(tx, tenantId, id, { reason, by })   unsold cards cancelled, sold ones stay
//   recordBatchDownload(tx, tenantId, id, { what, part, by })
//
// Emails and the guest's page (step V5, migration 329):
//   pageToken(v) / tokenHash(token)     the voucher page's token: worked out from the
//                                       vault's key, the voucher and its code's hash
//                                       (deriveKey()), so only its hash is stored and a
//                                       new code gives a new token; the email job works
//                                       it out again to put the link in an email
//   queueEmail(tx, v, { kind, due_at }) one email in voucher_emails (the address sealed)
//   resendVoucher(tx, tenantId, id)     Use: the voucher again to the address on file,
//                                       RESENDS_A_DAY in 24 hours
//   emailsOf(tx, tenantId, id)          a voucher's emails for the office (hints only)
//   Office issue makes each voucher's page token and queues the recipient's email
//   (at the send hour on its send date, D25, or now) and the buyer's copy if asked;
//   a new code is emailed to the holder on file (shown once when there is none, or
//   when no email can go now: reissueRole()).
//   The emails are sent by services/voucherEmails.js (the minute job).
//
// Holds, issues and tries: the device side (step V6, migration 330):
//   makeVoucher(tx, tenantId, opts)     a voucher row made pending (issueVoucher() makes one and
//                                       activates it; a till's sale stays pending until T1)
//   lookupVoucher / deviceView          a code looked up by a till or kiosk (a kiosk: spendable facts only)
//   reserveHold / releaseHold / keepHold / holdView   a spend reserved under the voucher's row lock
//   deviceVouchers(tx, tenantId, venueId, channel)    (K1) whether a venue's till or kiosk spends money vouchers
//   kioskHeldPence / keepKioskHolds    (K1) a kiosk's holds for an order: cardSvc's amount check, and kept
//                                       to 24 hours when its card is approved
//   reserveIssue / releaseIssue / issueView           a voucher sale reserved on a till check
//   behindTries / deviceTries          wrong codes checked and counted in one step in Postgres (voucher_tries)
//   triesLocked / countFailure          the two halves, for callers that take the key's lock themselves
//                                       (W1's purchase limit, W3's look-up: several keys at once)
//   addressKey(kind, ip) / sweepTries() / TRIES_KEEP_HOURS   (W3 review fixes) a client's address as a
//                                       keyed hash, and spent tries rows swept by the minute job
//   loadForEvent / useForEvent          the sequencer's store (T1 calls them from posSvc.js)
//   tillVoucherConfig(tx, tenantId, venueId)   (T2) the till config's vouchers block: what it sells, the tender's name
//   sweepVouchers({ tenantId, at })     the minute job's: late holds and sales released, vouchers expired
//   Office cancel, freeze and a new code release the voucher's reserved holds first; an adjust
//   does when what is left would no longer cover them.
//
// Selling on the website (step W1, no migration) is services/voucherSales.js:
// it makes the voucher pending (makeVoucher()) and activates it once paid
// (activateVoucher()); a card dispute and a refund cancel or put a voucher on
// hold through cancelVoucher() / freezeVoucher() / unfreezeVoucher() with a
// source of their own ({ source_kind: 'dispute' | 'refund', source_id }).
//
// Every query filters tenant_id itself.

import crypto from 'node:crypto'
import { httpError } from '../middleware/error.js'
import {
  normaliseVoucherSettings, voucherSettingsProblems, normaliseProduct, productProblems, codeFrom, normaliseCode, codeHint, voucherNo,
  KINDS, DESIGN_STATUSES, CODE_ALPHABET, KIND_WORDS, SELL_WORDS, VALUE_KINDS, NOTE_KINDS, FORGET_ROLES,
  rulesAtIssue, expiryFor, voucherState, formatCode, parseVoucherCode, normaliseVoucherNo, itemVatText, money,
  saleAmountProblem, actionProblem, adjustSplit, adjustProblem, extendProblem, lapsedValue, searchText, dayEnd, localDay, monthWindow, dayWords,
  batchProblem, batchParts, partCards,
  holderRole, reissueRole, deliverAt, sendDateProblem, resendProblem, RESENDS_A_DAY, EMAIL_HELD, webRefundProblem, GIVEN_UP_SALES,
  holderAccountIsOwn,
} from '../../../shared/vouchers.js'
import { normaliseVoucherLayout, defaultVoucherLayout, layoutProblems, layoutPictures, mapPictures, layoutForKind, isCardFontName, panelNotes } from '../../../shared/voucherLayout.js'
import { brandKit, voucherLookFromKit } from '../../../shared/themeKit.js'
import { posTax } from '../../../shared/pos/pricing.js'
import { streamMenus, streamTypes } from '../../../shared/pos/streams.js'
import { vatIncluded } from '../../../shared/orderPricing.js'
import { loadTaxRates, loadOrderTypes, loadStreams, ensureTaxDefaults } from './taxSvc.js'
import { tillMenuData } from './posSvc.js'
import { setAccountsOpen, ensureProgramme, emailHash as loyaltyEmailHash } from './loyaltySvc.js'
import { seal, deriveKey } from './vault.js'
import { brandColours, brandSite } from './themeColours.js'
import { loadBusinessNames } from './businessNamesSvc.js'
import { systemSql, withTenant } from '../config/db.js'
import { atPracticeLocation } from './practice.js'
import { spendProblem, available, heldOn, itemCoverProblem, saleProblem, saleDesignProblem } from '../../../shared/vouchers.js'

const toDate = v => (v instanceof Date ? v : new Date(v))

export const MAX_DESIGNS = 100
export const MAX_LAYOUT_BYTES = 200_000
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// ── Settings ────────────────────────────────────────────────────────────────

function settingsView(row) {
  return {
    enabled: !!row.enabled,
    settings: normaliseVoucherSettings(row.settings),
    updated_at: row.updated_at,
    updated_by: row.updated_by || null,
  }
}

export async function ensureSettings(tx, tenantId) {
  const [row] = await tx`SELECT * FROM voucher_settings WHERE tenant_id = ${tenantId}`
  if (row) return settingsView(row)
  await tx`
    INSERT INTO voucher_settings (tenant_id, enabled, settings)
    VALUES (${tenantId}, false, ${tx.json(normaliseVoucherSettings({}))})
    ON CONFLICT (tenant_id) DO NOTHING`
  const [made] = await tx`SELECT * FROM voucher_settings WHERE tenant_id = ${tenantId}`
  return settingsView(made)
}

/** The tenant's website address ({ slug }), or null: Vouchers need it (D29), a published site they don't. */
export async function siteAddress(tx, tenantId) {
  const [s] = await tx`SELECT subdomain_slug FROM tenant_site WHERE tenant_id = ${tenantId}`
  return s?.subdomain_slug ? { slug: s.subdomain_slug } : null
}

/**
 * Save the settings (the whole of them). Switching Vouchers on needs the
 * tenant's website address: the voucher page, the /vouchers page and the
 * guest's account are served from it. Guest accounts stay open while the
 * points programme is off only while Vouchers are on and offer them.
 */
export async function saveSettings(tx, tenantId, { enabled, settings }, by = null) {
  const before = await ensureSettings(tx, tenantId)
  // A value the cleaning would drop (a reply address that isn't one), a box
  // over its limit or a misspelt name in What buyers agree to is refused in
  // words, never stored empty or cut while the office sees Saved; code: the
  // first problem's box (reply_to, consent_text, terms_text...).
  const problems = voucherSettingsProblems(settings)
  if (problems.length) throw httpError(422, problems[0].words, { code: problems[0].field, problems })
  const clean = normaliseVoucherSettings(settings)
  if (enabled && !(await siteAddress(tx, tenantId))) {
    throw httpError(422, 'Gift vouchers need your website address first: set it in Website > Settings', { code: 'site' })
  }
  const [row] = await tx`
    UPDATE voucher_settings SET enabled = ${!!enabled}, settings = ${tx.json(clean)}, updated_by = ${by}, updated_at = now()
     WHERE tenant_id = ${tenantId} RETURNING *`
  const programme = await setAccountsOpen(tx, tenantId, !!enabled && clean.accounts)
  return { ...settingsView(row), accounts_open: !!programme.accounts_open, was_enabled: before.enabled }
}

// ── Designs ─────────────────────────────────────────────────────────────────

/**
 * A design as the office gets it, with what stops it going on sale and how
 * many vouchers it has. pictures ({ media_id: url }, libraryPictures()) draws
 * each picture on the card from the Media library as it is now: a file
 * replaced in the library's editor shows its new address, and a picture
 * deleted from the library is left off the card (missing_pictures counts
 * them), so the card never points at a file that is gone and a save of the
 * design as loaded is never refused for it.
 */
export function designView(row, { vouchers = 0, pictures = null } = {}) {
  const product = normaliseProduct(row.product, row.kind)
  // The card in its full shape: a design made before the designer has the standard card for its kind.
  let layout = normaliseVoucherLayout(row.layout, row.kind)
  let missing = 0
  if (pictures) {
    layout = normaliseVoucherLayout(mapPictures(layout, p => {
      const url = pictures[p.media_id]
      if (!url) { missing++; return null }
      return { media_id: p.media_id, url }
    }), row.kind)
  }
  return {
    id: row.id, name: row.name, kind: row.kind, status: row.status,
    product, layout, sort_order: row.sort_order,
    created_by: row.created_by || null, created_at: row.created_at, updated_at: row.updated_at,
    vouchers: Number(vouchers) || 0,
    missing_pictures: missing,
    // What would stop it going on sale now (an on-sale design has none).
    problems: productProblems(product, row.kind, { status: 'on_sale' }),
  }
}

async function voucherCounts(tx, tenantId, ids = null) {
  const rows = await tx`
    SELECT design_id, count(*)::int AS n FROM vouchers
     WHERE tenant_id = ${tenantId} ${ids ? tx`AND design_id = ANY(${ids}::uuid[])` : tx``}
     GROUP BY design_id`
  return Object.fromEntries(rows.map(r => [r.design_id, r.n]))
}

/**
 * The tenant's own Media library pictures among ids, as { media_id: url }
 * (images only). The one look-up behind a card's pictures: a save refuses an
 * id that isn't here (cardPictures()), a read draws each picture from here
 * (designView()).
 */
export async function libraryPictures(tx, tenantId, ids) {
  const list = [...new Set(ids)].filter(id => typeof id === 'string' && UUID.test(id))
  if (!list.length) return {}
  const rows = await tx`
    SELECT id, url FROM media_items
     WHERE tenant_id = ${tenantId} AND id = ANY(${list}::uuid[]) AND mimetype LIKE 'image/%'`
  return Object.fromEntries(rows.map(r => [r.id, r.url]))
}

const pictureIds = rows => rows.flatMap(r => layoutPictures(r.layout).map(p => p.picture.media_id))

export async function loadDesigns(tx, tenantId) {
  const [rows, counts] = await Promise.all([
    tx`SELECT * FROM voucher_designs WHERE tenant_id = ${tenantId} ORDER BY sort_order, created_at, id`,
    voucherCounts(tx, tenantId),
  ])
  const pictures = await libraryPictures(tx, tenantId, pictureIds(rows))
  return rows.map(r => designView(r, { vouchers: counts[r.id], pictures }))
}

export async function loadDesign(tx, tenantId, id, { lock = false } = {}) {
  const [row] = lock
    ? await tx`SELECT * FROM voucher_designs WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
    : await tx`SELECT * FROM voucher_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!row) return null
  const [counts, pictures] = await Promise.all([
    voucherCounts(tx, tenantId, [id]),
    libraryPictures(tx, tenantId, pictureIds([row])),
  ])
  return designView(row, { vouchers: counts[id], pictures })
}

/**
 * Every id a product names must be the tenant's: dishes, sections, order
 * types and venues. Refused with the first that isn't (never dropped
 * quietly, so the office sees what happened).
 */
export async function checkProductIds(tx, tenantId, product) {
  const own = async (table, ids) => {
    if (!ids.length) return true
    const rows = await tx`SELECT id FROM ${tx(table)} WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
    return rows.length === ids.length
  }
  const item = product.item
  if (item && !(await own('menu_items', item.item_ids))) throw httpError(422, 'A dish wasn\'t found: pick the dishes again', { code: 'item_ids' })
  if (item && !(await own('menu_sections', item.section_ids))) throw httpError(422, 'A menu section wasn\'t found: pick the dishes again', { code: 'section_ids' })
  if (item && !(await own('order_types', item.order_type_ids))) throw httpError(422, 'An order type wasn\'t found', { code: 'order_type_ids' })
  if (product.venue_ids && !(await own('venues', product.venue_ids))) throw httpError(422, 'A venue wasn\'t found', { code: 'venue_ids' })
}

/**
 * The VAT an item design's dishes pay wherever it can be spent (D2), as the
 * till rings them up: for every venue it is spent at (its venue_ids, else
 * every active venue), the menus and dishes the venue's till carries (its
 * config: tillMenuData() on the till channel, the live versions, rule 14),
 * every revenue stream of the venue (none: no stream) with the menus and
 * order types the till offers in it (shared/pos/streams.js, the till's own
 * rule: a stream whose named menus aren't here shows every menu), the order
 * types the design allows, and each covered dish's rate by posTax(), the
 * till's. Returns
 *   { rate, rates: [{ rate, examples: ['Pad Thai, Take out at Ware (Bar)'] }], contexts }
 * rate is the one rate when every context agrees, else null (none found, or
 * more than one: productProblems() words that with itemVatText()).
 */
export async function itemVat(tx, tenantId, product) {
  const item = product.item
  if (!item || (!item.item_ids.length && !item.section_ids.length)) return { rate: null, rates: [], contexts: 0 }
  await ensureTaxDefaults(tx, tenantId)
  const [rates, types, venues] = await Promise.all([
    loadTaxRates(tx, tenantId),
    loadOrderTypes(tx, tenantId),
    tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND is_active
         ${product.venue_ids ? tx`AND id = ANY(${product.venue_ids}::uuid[])` : tx``}
       ORDER BY name, id`,
  ])
  const allowed = t => !item.order_type_ids.length || item.order_type_ids.includes(t.id)
  const byRate = new Map()
  let contexts = 0
  for (const venue of venues) {
    const streams = await loadStreams(tx, tenantId, venue.id, { activeOnly: true })
    const till = await tillMenuData(tx, tenantId, venue.id, streams, { channel: 'till' })
    const config = { venue: { id: venue.id }, tax_rates: rates }
    for (const stream of streams.length ? streams : [null]) {
      const typesHere = streamTypes(types, stream).map(x => x.type).filter(allowed)
      for (const m of streamMenus(till.menus, stream?.menu_ids)) {
        for (const s of m.sections) {
          for (const id of s.item_ids) {
            if (!item.item_ids.includes(id) && !item.section_ids.includes(s.id)) continue
            const it = till.items[id]
            if (!it) continue
            for (const t of typesHere) {
              const r = posTax(it, { order_type_id: t.id, revenue_stream_id: stream?.id || null }, config).vat_rate
              contexts++
              const where = it.name + ', ' + t.name + ' at ' + venue.name + (stream ? ' (' + stream.name + ')' : '')
              const got = byRate.get(r) || { rate: r, examples: [] }
              if (got.examples.length < 3 && !got.examples.includes(where)) got.examples.push(where)
              byRate.set(r, got)
            }
          }
        }
      }
    }
  }
  const list = [...byRate.values()].sort((a, b) => b.rate - a.rate)
  return { rate: list.length === 1 ? list[0].rate : null, rates: list, contexts }
}

/**
 * Every picture on a card (a face's background, an image block) must be one
 * of the tenant's own Media library pictures: refused (422 code picture) when
 * its id isn't, and stored with the library's own address, whatever address
 * was sent with it, so a card never draws a picture from somewhere else.
 */
export async function cardPictures(tx, tenantId, layout) {
  const ids = [...new Set(layoutPictures(layout).map(p => p.picture.media_id))]
  if (!ids.length) return layout
  const urlOf = await libraryPictures(tx, tenantId, ids)
  if (ids.some(id => !urlOf[id])) {
    throw httpError(422, 'A picture on the card isn\'t in your Media library: pick it again', { code: 'picture' })
  }
  return mapPictures(layout, p => ({ media_id: p.media_id, url: urlOf[p.media_id] }))
}

/** The brand as a card's look (withCardLook()), or null when the group has set no colour or font. */
async function brandCardLook(tx, tenantId) {
  const kit = brandKit(await brandSite(tx, tenantId))
  return kit && voucherLookFromKit(kit)
}

/**
 * A design from a request, cleaned and checked: name, kind, status, product
 * (normaliseProduct(), ids the tenant's, an item design's VAT worked out and
 * stored, never typed) and layout (the card: refused by layoutProblems()
 * when a block is outside the card or not whole grid cells, or names
 * something the card doesn't have, as the designer clamps on the same grid;
 * its pictures the tenant's own; stored normalised). fromKind is the kind it
 * had: on a kind change the card's headline block follows the kind
 * (layoutForKind(): the standard money card becomes the standard item card,
 * a designed card's Value block becomes What it buys, and back). A card not
 * designed yet (no layout sent: a new design) is the standard card in the
 * group's brand (CLAUDE.md rule 33). Throws 422 with the first problem.
 */
async function cleanDesign(tx, tenantId, body, { fromKind = null } = {}) {
  const settings = await ensureSettings(tx, tenantId)
  const product = normaliseProduct(body.product, body.kind, { validity: settings.settings.validity_months })
  await checkProductIds(tx, tenantId, product)
  let vat = null
  if (body.kind === 'item') {
    vat = await itemVat(tx, tenantId, product)
    product.item.vat_rate = vat.rate
  }
  const problems = productProblems(product, body.kind, { status: body.status, vat })
  if (problems.length) throw httpError(422, problems[0], { code: 'product', problems })
  if (JSON.stringify(body.layout ?? {}).length > MAX_LAYOUT_BYTES) throw httpError(422, 'The card\'s layout is too big', { code: 'layout' })
  const layoutWrong = layoutProblems(body.layout)
  if (layoutWrong.length) throw httpError(422, layoutWrong[0], { code: 'layout', problems: layoutWrong })
  const sent = body.layout?.front ? body.layout : defaultVoucherLayout(fromKind || body.kind, await brandCardLook(tx, tenantId))
  const card = fromKind && fromKind !== body.kind
    ? layoutForKind(sent, fromKind, body.kind)
    : normaliseVoucherLayout(sent, body.kind)
  const layout = await cardPictures(tx, tenantId, card)
  return { name: body.name, kind: body.kind, status: body.status, product, layout }
}

/** Make (id null) or replace a design: the whole of it. */
export async function saveDesign(tx, tenantId, id, body, by = null) {
  if (!KINDS.includes(body.kind)) throw httpError(422, 'A design is money or item', { code: 'kind' })
  if (!DESIGN_STATUSES.includes(body.status)) throw httpError(422, 'Unknown status', { code: 'status' })
  if (!id) {
    const [{ n }] = await tx`SELECT count(*)::int AS n FROM voucher_designs WHERE tenant_id = ${tenantId}`
    if (n >= MAX_DESIGNS) throw httpError(422, 'A group can have ' + MAX_DESIGNS + ' designs at most: retire or delete one first', { code: 'max' })
    const d = await cleanDesign(tx, tenantId, body)
    const [{ next }] = await tx`SELECT COALESCE(MAX(sort_order), -1) + 1 AS next FROM voucher_designs WHERE tenant_id = ${tenantId}`
    const [row] = await tx`
      INSERT INTO voucher_designs (tenant_id, name, kind, status, product, layout, sort_order, created_by)
      VALUES (${tenantId}, ${d.name}, ${d.kind}, ${d.status}, ${tx.json(d.product)}, ${tx.json(d.layout)}, ${next}, ${by})
      RETURNING id`
    return loadDesign(tx, tenantId, row.id)
  }
  const before = await loadDesign(tx, tenantId, id, { lock: true })
  if (!before) throw httpError(404, 'Design not found')
  if (before.kind !== body.kind && before.vouchers > 0) {
    throw httpError(409, 'This design has vouchers, so it stays a ' + before.kind + ' voucher: copy it to make the other kind', { code: 'kind_locked' })
  }
  const d = await cleanDesign(tx, tenantId, body, { fromKind: before.kind })
  await tx`
    UPDATE voucher_designs
       SET name = ${d.name}, kind = ${d.kind}, status = ${d.status}, product = ${tx.json(d.product)}, layout = ${tx.json(d.layout)}, updated_at = now()
     WHERE id = ${id} AND tenant_id = ${tenantId}`
  return loadDesign(tx, tenantId, id)
}

/** The designs in a new order: every one of the tenant's, once. */
export async function orderDesigns(tx, tenantId, ids) {
  const have = await tx`SELECT id FROM voucher_designs WHERE tenant_id = ${tenantId}`
  const known = new Set(have.map(r => r.id))
  if (ids.length !== have.length || new Set(ids).size !== ids.length || ids.some(id => !known.has(id))) {
    throw httpError(422, 'Send every design once, in the new order', { code: 'order' })
  }
  for (const [i, id] of ids.entries()) {
    await tx`UPDATE voucher_designs SET sort_order = ${i}, updated_at = now() WHERE id = ${id} AND tenant_id = ${tenantId}`
  }
  return loadDesigns(tx, tenantId)
}

/** A copy, as a draft, last in the list. */
export async function copyDesign(tx, tenantId, id, by = null) {
  const src = await loadDesign(tx, tenantId, id)
  if (!src) throw httpError(404, 'Design not found')
  return saveDesign(tx, tenantId, null, {
    name: (src.name + ' (copy)').slice(0, 80), kind: src.kind, status: 'draft', product: src.product, layout: src.layout,
  }, by)
}

/** Delete a design that has no vouchers; one that has is retired instead (409). */
export async function deleteDesign(tx, tenantId, id) {
  const d = await loadDesign(tx, tenantId, id, { lock: true })
  if (!d) throw httpError(404, 'Design not found')
  if (d.vouchers > 0) throw httpError(409, 'This design has vouchers: retire it instead, so they keep working', { code: 'has_vouchers' })
  await tx`DELETE FROM voucher_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  return { ok: true }
}

// ── Codes and numbers ───────────────────────────────────────────────────────

export const codeHash = code => crypto.createHash('sha256').update(String(code)).digest('hex')

/** A voucher page's token: 32 characters of base64url. */
export const PAGE_TOKEN = /^[A-Za-z0-9_-]{32}$/

/**
 * The guest's voucher page token (/v/<token>, V5): worked out from the
 * vault's key, the tenant, the voucher and its code's hash (deriveKey()),
 * so it is the same each time it is worked out and nothing but its hash is
 * stored (page_token_hash); the email job works it out again to put the
 * link and the QR in an email. A new code (reissueCode()) gives a new token:
 * the old link stops with the old code.
 */
export function pageToken(v) {
  return deriveKey('voucher-page:' + v.tenant_id + ':' + v.id + ':' + v.code_hash).slice(0, 32)
}

/** sha256 of a page token: how a page finds its voucher. */
export const tokenHash = token => crypto.createHash('sha256').update(String(token)).digest('hex')

/**
 * n new codes (the one code maker): each 15 random characters (75 bits) and
 * the check character, made again when it is digits only (never made, so a
 * barcode can't pass for one), the same as another in this lot, or its hash
 * is already one of the tenant's (one look-up for the lot). Returns
 * [{ code, hash, hint }]: the caller stores the hash, the hint and seal(code).
 */
export async function makeCodes(tx, tenantId, n) {
  const made = new Map()
  for (let round = 0; round < 8 && made.size < n; round++) {
    const fresh = new Map()
    while (made.size + fresh.size < n) {
      const code = codeFrom([...crypto.randomBytes(15)].map(b => b & 31))
      if (!normaliseCode(code)) continue
      const hash = codeHash(code)
      if (!made.has(hash)) fresh.set(hash, { code, hash, hint: codeHint(code) })
    }
    const taken = await tx`SELECT code_hash FROM vouchers WHERE tenant_id = ${tenantId} AND code_hash = ANY(${[...fresh.keys()]}::text[])`
    for (const t of taken) fresh.delete(t.code_hash)
    for (const [hash, c] of fresh) made.set(hash, c)
  }
  if (made.size < n) throw httpError(500, 'Could not make voucher codes')
  return [...made.values()]
}

/** One new code ({ code, hash, hint }), from the one code maker. */
export async function newCode(tx, tenantId) {
  return (await makeCodes(tx, tenantId, 1))[0]
}

/** The tenant's next voucher number (V + 7 digits + a check digit). */
export async function nextVoucherNo(tx, tenantId) {
  await ensureSettings(tx, tenantId)
  const [row] = await tx`
    UPDATE voucher_settings SET voucher_seq = voucher_seq + 1 WHERE tenant_id = ${tenantId} RETURNING voucher_seq`
  return voucherNo(Number(row.voucher_seq))
}

// ── The office's pickers ────────────────────────────────────────────────────

/** Dishes and sections (DishPicker's shape), active venues and order types. */
export async function catalog(tx, tenantId) {
  await ensureTaxDefaults(tx, tenantId)
  const [menus, sections, items, venues, types] = await Promise.all([
    tx`SELECT id, name FROM menus WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
    tx`SELECT id, menu_id, title FROM menu_sections WHERE tenant_id = ${tenantId} ORDER BY menu_id, sort_order`,
    tx`SELECT id, section_id, name FROM menu_items WHERE tenant_id = ${tenantId} ORDER BY section_id, sort_order`,
    tx`SELECT id, name, currency FROM venues WHERE tenant_id = ${tenantId} AND is_active ORDER BY name`,
    loadOrderTypes(tx, tenantId),
  ])
  const bySection = {}
  for (const i of items) (bySection[i.section_id] ||= []).push({ id: i.id, name: i.name })
  const byMenu = {}
  for (const s of sections) (byMenu[s.menu_id] ||= []).push({ id: s.id, title: s.title, items: bySection[s.id] || [] })
  return {
    menus: menus.map(m => ({ id: m.id, name: m.name, sections: byMenu[m.id] || [] })),
    venues: venues.map(v => ({ id: v.id, name: v.name, currency: String(v.currency || 'GBP').trim() })),
    order_types: types.filter(t => t.is_active !== false).map(t => ({ id: t.id, name: t.name })),
  }
}

/**
 * What the card designer's "Use the brand" and its samples take, and every
 * voucher email, page and print file: the group's Brand name by the names
 * rule (shared/businessNames.js through loadBusinessNames(): Brand & theme's
 * Brand name, else the Account name; business names), its logo
 * (tenant_site), its brand colours (brandColours(), with the defaults), the
 * website's heading and text fonts when the card can load them
 * (shared/fonts.js; else null) and the terms a design without its own shows.
 * card_look: the brand as a card's colours and fonts (voucherLookFromKit()),
 * null when the group has set none.
 * names: the rule's answer (brand, legal, values, newsletter), for the
 * emails' sender and the settings' "Buyers see" line; never the rest of
 * Settings > Your business (its details: privacy email, company number,
 * registered office).
 */
export async function brand(tx, tenantId) {
  const [[row], colours, settings, n, look] = await Promise.all([
    tx`SELECT ts.logo_url,
              ts.theme->'typography'->>'heading_font' AS heading_font,
              ts.theme->'typography'->>'body_font' AS body_font
         FROM tenants t LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
        WHERE t.id = ${tenantId}`,
    brandColours(tx, tenantId),
    ensureSettings(tx, tenantId),
    loadBusinessNames(tx, tenantId),
    brandCardLook(tx, tenantId),
  ])
  const font = f => (isCardFontName(f) ? f : null)
  return {
    name: n?.brand.name || '',
    logo_url: row?.logo_url || null,
    colours,
    fonts: { heading: font(row?.heading_font), body: font(row?.body_font) },
    card_look: look,
    terms: settings.settings.terms_text,
    names: n ? { brand: n.brand, legal: n.legal, values: n.values, newsletter: n.newsletter } : null,
  }
}

/** Whether guest accounts are open now (the programme on, or Vouchers' accounts_open). */
export async function accountsState(tx, tenantId) {
  const p = await ensureProgramme(tx, tenantId)
  return { programme_on: !!p.enabled, accounts_open: !!p.accounts_open }
}

// ── The voucher record (gift vouchers step V2) ──────────────────────────────

/** One hash for an email everywhere (loyalty's identities and accounts too), so vouchers attach to accounts by it. */
export const emailHash = loyaltyEmailHash

/** "s***@example.com": all a list or a detail ever shows of an email. */
export function emailHint(email) {
  const e = String(email || '').trim().toLowerCase()
  const at = e.lastIndexOf('@')
  if (at < 1) return null
  return e[0] + '***' + e.slice(at)
}

/** An email as stored: its hash (look-up), hint (display) and sealed copy; all null without one (W1: the website sale's buyer too). */
export function emailParts(email) {
  const e = String(email || '').trim().toLowerCase()
  if (!e) return { hash: null, hint: null, secret: null }
  return { hash: emailHash(e), hint: emailHint(e), secret: seal(e) }
}

/**
 * The tenant's home venue, for what has no venue of its own (office and
 * website sales: Head office, D12, D25): the default widget venue, else the
 * first active venue. { id, name, timezone, currency } or null.
 */
export async function homeVenue(tx, tenantId) {
  const [v] = await tx`
    SELECT v.id, v.name, v.timezone, v.currency FROM venues v
      LEFT JOIN tenant_site ts ON ts.tenant_id = v.tenant_id
     WHERE v.tenant_id = ${tenantId} AND v.is_active
     ORDER BY (v.id = ts.default_widget_venue_id) DESC NULLS LAST, v.created_at, v.id
     LIMIT 1`
  return v ? { ...v, timezone: v.timezone || 'Europe/London', currency: String(v.currency || 'GBP').trim() } : null
}

const zoneOf = (v, home) => v?.sold_venue_tz || home?.timezone || 'Europe/London'

/**
 * Every column the office reads, with the design's and the selling venue's
 * names, and sent_to_recipient: an email carrying the voucher went to a
 * recipient's address (V5 review fixes), so the gift is theirs for good and
 * never goes to the buyer (holderRole(), D15). Exported for W3's look-up
 * and the guest's account (voucherLookup.js), which read rows for
 * holderRole() and lookupShows() through it (never a select of their own).
 * holder_email_hash (W3 review fixes): the email hash of the guest account
 * holding it, for holderAccountIsOwn(); never sent.
 */
export const selectVoucher = tx => tx`
  SELECT v.*, v.deliver_on::text AS deliver_on_text, d.name AS design_name,
         sv.name AS sold_venue_name, sv.timezone AS sold_venue_tz,
         EXISTS (SELECT 1 FROM voucher_emails ve
                  WHERE ve.tenant_id = v.tenant_id AND ve.voucher_id = v.id AND ve.to_role = 'recipient' AND ve.sent_at IS NOT NULL)
           AS sent_to_recipient,
         (SELECT m.email_hash FROM loyalty_members m WHERE m.tenant_id = v.tenant_id AND m.id = v.holder_account_id)
           AS holder_email_hash
    FROM vouchers v
    LEFT JOIN voucher_designs d ON d.id = v.design_id AND d.tenant_id = v.tenant_id
    LEFT JOIN venues sv ON sv.id = v.sold_venue_id AND sv.tenant_id = v.tenant_id`

/**
 * One voucher row (every column, the code's hash and sealed copy included:
 * never send it, send voucherView()), or null. lock takes the row (FOR
 * UPDATE): every change to a voucher locks it first, the order holds use too.
 */
export async function loadVoucher(tx, tenantId, id, { lock = false } = {}) {
  const [row] = lock
    ? await tx`${selectVoucher(tx)} WHERE v.id = ${id} AND v.tenant_id = ${tenantId} FOR UPDATE OF v`
    : await tx`${selectVoucher(tx)} WHERE v.id = ${id} AND v.tenant_id = ${tenantId}`
  return row || null
}

/** The voucher a typed or scanned code names (by its hash), or null: a raw row, as loadVoucher(). */
export async function findByCode(tx, tenantId, raw, { lock = false } = {}) {
  const code = parseVoucherCode(raw)
  if (!code) return null
  const hash = codeHash(code)
  const [row] = lock
    ? await tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.code_hash = ${hash} FOR UPDATE OF v`
    : await tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.code_hash = ${hash}`
  return row || null
}

/**
 * A voucher as the office sees it: the code's last 4 (code_hint) only,
 * never the code, its hash or the page token; emails as hints only. tz:
 * the home venue's zone, for a voucher sold without a venue (expires_on is
 * the last day it can be spent, on the selling venue's calendar).
 */
export function voucherView(r, { tz = 'Europe/London' } = {}) {
  const zone = r.sold_venue_tz || tz
  return {
    id: r.id, voucher_no: r.voucher_no, code_hint: r.code_hint,
    design_id: r.design_id, design_name: r.design_name ?? null, batch_id: r.batch_id || null, sale_id: r.sale_id || null,
    kind: r.kind, form: r.form, status: r.status, state: voucherState(r),
    face_value_pence: r.face_value_pence, balance_pence: r.balance_pence, uses_left: r.uses_left, currency: r.currency,
    rules: r.rules || {}, vat_kind: r.vat_kind || null, vat_rate: r.vat_rate == null ? null : Number(r.vat_rate),
    sold_channel: r.sold_channel || null, sold_venue_id: r.sold_venue_id || null, sold_venue_name: r.sold_venue_name || null,
    sold_check_id: r.sold_check_id || null, sold_by: r.sold_by || null,
    buyer_name: r.buyer_name || null, from_name: r.from_name || null, buyer_email_hint: r.buyer_email_hint || null,
    recipient_name: r.recipient_name || null, recipient_email_hint: r.recipient_email_hint || null, message: r.message || null,
    // The buyer and the recipient are one person (the same email, or the
    // buyer's account holds it as its holder's own: bought for itself, or its
    // email is the recipient's): forgetting either clears both
    // (forgetOnVoucher()), and the drawer says so. An account that added the
    // gift with the recipient's email isn't that person (W3 review fixes).
    same_person: !!((r.buyer_email_hash && r.buyer_email_hash === r.recipient_email_hash)
      || (r.buyer_account_id && r.buyer_account_id === r.holder_account_id && holderAccountIsOwn(r))),
    deliver_on: r.deliver_on_text || null, deliver_at: r.deliver_at || null, delivered_at: r.delivered_at || null,
    sent_to_recipient: !!r.sent_to_recipient,
    first_viewed_at: r.first_viewed_at || null, views: r.views || 0,
    holder_account_id: r.holder_account_id || null, buyer_account_id: r.buyer_account_id || null,
    activated_at: r.activated_at || null, expires_at: r.expires_at || null,
    expires_on: r.expires_at ? localDay(r.expires_at, zone) : null, time_zone: zone,
    last_used_at: r.last_used_at || null, ended_at: r.ended_at || null, cancel_reason: r.cancel_reason || null,
    created_at: r.created_at, updated_at: r.updated_at,
  }
}

/** A row of the office's list: the hint only. */
export function listView(r, { tz = 'Europe/London' } = {}) {
  const zone = r.sold_venue_tz || tz
  return {
    id: r.id, voucher_no: r.voucher_no, code_hint: r.code_hint, design_id: r.design_id, design_name: r.design_name ?? null,
    kind: r.kind, form: r.form, status: r.status, state: voucherState(r),
    face_value_pence: r.face_value_pence, balance_pence: r.balance_pence, uses_left: r.uses_left, currency: r.currency,
    sold_channel: r.sold_channel || null, sold_venue_id: r.sold_venue_id || null, sold_venue_name: r.sold_venue_name || null,
    buyer_name: r.buyer_name || null, from_name: r.from_name || null, recipient_name: r.recipient_name || null,
    time_zone: zone, last_used_at: r.last_used_at || null,
    activated_at: r.activated_at || null, expires_at: r.expires_at || null,
    expires_on: r.expires_at ? localDay(r.expires_at, zone) : null, created_at: r.created_at,
  }
}

/**
 * A website or office purchase as the office sees it: the buyer's email as a
 * hint. A website sale (W1) also has its card payment (the PaymentIntent's
 * id, which Stripe's dashboard finds), its refunds and card disputes, whether
 * the buyer was signed in to an account, and their own newsletter tick.
 */
export function saleView(s, { vouchers = null, refund_problem } = {}) {
  return {
    id: s.id, channel: s.channel, status: s.status, venue_id: s.venue_id || null, items: s.items || [],
    total_pence: s.total_pence, vat_pence: s.vat_pence, platform_fee_pence: s.platform_fee_pence,
    paid_at: s.paid_at || null, refunded_pence: s.refunded_pence,
    paid_by: s.paid_by || null, reference: s.reference || null,
    buyer_name: s.buyer_name || null, buyer_email_hint: s.buyer_email_hint || null,
    payment_ref: s.gateway_ref || null,
    refunds: (Array.isArray(s.refunds) ? s.refunds : []).map(r => ({
      id: r.id || null, amount_pence: r.amount_pence || 0, at: r.at || null, by: r.by || null, reason: r.reason || null, fee_back: !!r.fee_back,
    })),
    disputes: (Array.isArray(s.disputes) ? s.disputes : []).map(d => ({
      id: d.id || null, status: d.status || null, reason: d.reason || null, amount_pence: d.amount_pence || 0,
      outcome: d.outcome || null, opened_at: d.opened_at || null, closed_at: d.closed_at || null,
    })),
    customer_id: s.customer_id || null, with_account: !!s.account_id, newsletter: !!s.consent?.marketing,
    created_by: s.created_by || null, created_at: s.created_at,
    ...(s.voucher_count != null ? { voucher_count: s.voucher_count } : {}),
    ...(vouchers ? { vouchers } : {}),
    // One sale's page (loadSale()): what stops the office's refund, in the words its 409 would say, or null.
    ...(refund_problem !== undefined ? { refund_problem } : {}),
  }
}

/** One voucher for the office (voucherView with its sale, and a printed card's batch), or null. */
export async function voucherDetail(tx, tenantId, id) {
  const r = await loadVoucher(tx, tenantId, id)
  if (!r) return null
  const [home, [sale], [batch]] = await Promise.all([
    homeVenue(tx, tenantId),
    // No row: [] (a voucher with no sale used to get an empty sale, [[]]'s first element).
    r.sale_id ? tx`SELECT * FROM voucher_sales WHERE id = ${r.sale_id} AND tenant_id = ${tenantId}` : [],
    r.batch_id ? tx`SELECT id, name, status FROM voucher_batches WHERE id = ${r.batch_id} AND tenant_id = ${tenantId}` : [],
  ])
  return { ...voucherView(r, { tz: home?.timezone }), sale: sale ? saleView(sale) : null, batch: batch ? { ...batch } : null }
}

/**
 * The only place a balance changes: the history row and the voucher's
 * balance, uses and status together (as loyalty's addPoints()). row:
 *   { kind, amount_pence, uses, lost_pence, source_kind, source_id, venue_id, channel, created_by, note, status }
 * A value kind moves amount_pence (signed) and uses; a note moves nothing
 * (thrown otherwise). The balance never goes below 0 (409). A row whose
 * source already moved this voucher (the unique index: a hold, check,
 * order, sale, payment, refund or dispute moves it once) changes nothing
 * and returns history null. status sets the status; without it a voucher
 * with nothing left becomes used, and a used one given value is active
 * again. Ending (used, expired, cancelled) stamps ended_at; active clears it.
 */
export async function addHistory(tx, voucher, row) {
  const kind = row.kind
  const amount = Math.round(Number(row.amount_pence) || 0)
  const uses = Math.round(Number(row.uses) || 0)
  const isValue = VALUE_KINDS.includes(kind)
  if (!isValue && !NOTE_KINDS.includes(kind)) throw new Error('Unknown voucher history kind ' + kind)
  if (!isValue && (amount || uses)) throw new Error('A voucher note moves nothing: ' + kind)
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${voucher.id} AND tenant_id = ${voucher.tenant_id} FOR UPDATE`
  if (!v) throw httpError(404, 'Voucher not found')
  const balance = v.balance_pence + amount
  const usesLeft = v.uses_left == null ? null : v.uses_left + uses
  if (balance < 0 || (usesLeft != null && usesLeft < 0)) throw httpError(409, 'Not enough is left on this voucher', { code: 'balance' })
  const [h] = await tx`
    INSERT INTO voucher_history (tenant_id, voucher_id, kind, amount_pence, uses, lost_pence, source_kind, source_id,
                                 venue_id, channel, created_by, note, created_at)
    VALUES (${v.tenant_id}, ${v.id}, ${kind}, ${amount}, ${uses}, ${Math.max(0, Math.round(Number(row.lost_pence) || 0))},
            ${row.source_kind || null}, ${row.source_id == null ? null : String(row.source_id)}, ${row.venue_id || null},
            ${row.channel || null}, ${row.created_by || null}, ${row.note || null}, clock_timestamp())
    ON CONFLICT DO NOTHING
    RETURNING *`
  if (!h) return { voucher: v, history: null }
  let status = row.status || v.status
  if (!row.status && isValue) {
    const left = v.kind === 'item' ? usesLeft : balance
    if (v.status === 'active' && left <= 0) status = 'used'
    else if (v.status === 'used' && left > 0) status = 'active'
  }
  const ENDED = ['used', 'expired', 'cancelled']
  const endsNow = ENDED.includes(status) && !ENDED.includes(v.status)
  const reopens = status === 'active'
  const [after] = await tx`
    UPDATE vouchers
       SET balance_pence = ${balance}, uses_left = ${usesLeft}, status = ${status},
           ended_at = CASE WHEN ${endsNow} THEN now() WHEN ${reopens} THEN NULL ELSE ended_at END,
           last_used_at = CASE WHEN ${kind === 'redeem'} THEN now() ELSE last_used_at END,
           updated_at = now()
     WHERE id = ${v.id} AND tenant_id = ${v.tenant_id}
     RETURNING *`
  return { voucher: after, history: h }
}

/**
 * Value given back to a voucher, once by its source (the till's settle,
 * tillVouchers.js, and an online order's refund, paymentGateways/
 * giftVoucher.js: the one rule for both, T1/O1 review fixes): history credit
 * of amount_pence (and uses) with { source_kind, source_id }. A voucher that
 * has ended meanwhile (expired, cancelled) gets it and loses it again at
 * once, so its status and balance stay as they were: history expire (or
 * cancel) of the same, source_id the credit's history id (source_kind
 * 'expiry' for an expire, none for a cancel: never 'refund', which marks a
 * cancel by a till refund, refund_event_id). An expired voucher's lapse
 * then counts both expiries (lapsedValue()), so the office's Extend puts the
 * whole of it back. In the caller's transaction; the voucher's row is locked
 * here. Returns the credit's history row, or null when this source gave it
 * back already (or there is no such voucher).
 */
export async function creditVoucher(tx, tenantId, voucherId, { amount_pence, uses = 0, source_kind, source_id, venue_id = null, channel = null, by = null, note = null }) {
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} AND tenant_id = ${tenantId} FOR UPDATE`
  if (!v) return null
  const amount = Math.round(Number(amount_pence) || 0)
  const n = Math.round(Number(uses) || 0)
  const { voucher, history } = await addHistory(tx, v, {
    kind: 'credit', amount_pence: amount, uses: n, source_kind, source_id, venue_id, channel, created_by: by, note,
  })
  if (!history) return null
  const ended = v.status === 'expired' ? 'expire' : v.status === 'cancelled' ? 'cancel' : null
  if (ended) {
    await addHistory(tx, voucher, {
      kind: ended, amount_pence: -amount, uses: -n, source_kind: ended === 'expire' ? 'expiry' : null, source_id: history.id, venue_id, channel,
      note: 'Given back after it ' + (ended === 'expire' ? 'expired' : 'was cancelled'), status: v.status,
    })
  }
  return history
}

/**
 * Make a voucher and activate it: the only place a voucher becomes active.
 * A new code (75 bits; the caller shows it once, or the emails carry it),
 * the next number, the design's rules at this moment (rulesAtIssue(): later
 * edits to the design never change it), the page token's hash (pageToken(),
 * V5), a gift's send date and time (deliver_on at the settings' send hour on
 * the selling venue's calendar, deliverAt(), D25), expiry from the later of
 * now and the send time on that calendar, to the end of the day it falls on
 * (expiryFor() with its zone; Head office's for a sale with no venue, D1),
 * the people (emails hashed, hinted and sealed), then history issue (+face;
 * an item voucher +1 use) through addHistory(). Returns { voucher (row), code }.
 *   design    designView() (on sale; the caller checks the amount and the channel)
 *   source    { kind, id }: what sold it (an office sale: { kind: 'sale', id })
 *   venue     the selling venue ({ id, timezone, currency }) or null (Head office)
 *   home      the home venue, for the zone and currency when venue is null
 *   deliver_on  a gift's send date (YYYY-MM-DD) or null (sent at once)
 */
export async function issueVoucher(tx, tenantId, {
  design, amount_pence, form = 'digital', channel, source, venue = null, home = null, sale_id = null, sold_by = null,
  buyer = null, recipient = null, from_name = null, message = null, settings = {}, at = new Date(), deliver_on = null,
}) {
  const { voucher: made, code } = await makeVoucher(tx, tenantId, {
    design, amount_pence, form, channel, venue, home, sale_id, sold_by, buyer, recipient, from_name, message, settings, deliver_on,
  })
  const voucher = await activateVoucher(tx, tenantId, made.id, { source, channel, venue, home, by: sold_by, at })
  return { voucher, code }
}

/**
 * Activate a pending voucher: the only place a voucher becomes active (gift
 * vouchers step W1 split it out of issueVoucher(), which makes a voucher and
 * activates it at once). The office's issue (issueVoucher()), a website sale
 * once it is paid (voucherSales.js settleVoucherSale()) and, from T1, a
 * till's sale at its check's close activate through here. Under the
 * voucher's row lock: refused (409 not_pending) unless it is pending; its
 * expiry from the later of `at` and its send time (deliver_at), on the
 * selling venue's calendar (expiryFor() with the rules it was made with;
 * Head office's zone for a sale with no venue, D1, D25); then history issue
 * (+face; an item voucher +1 use) through addHistory(), status active.
 * Returns the voucher row.
 *   source  { kind, id }: what sold it (a sale: { kind: 'sale', id })
 *   venue   the selling venue ({ id, timezone }) or null (Head office: home's zone)
 */
export async function activateVoucher(tx, tenantId, voucherId, { source = null, channel, venue = null, home = null, by = null, at = new Date() }) {
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${voucherId} AND tenant_id = ${tenantId} FOR UPDATE`
  if (!v) throw httpError(404, 'Voucher not found')
  if (v.status !== 'pending') throw httpError(409, 'Only a voucher waiting for its sale can be activated', { code: 'not_pending' })
  const tz = (venue || home)?.timezone || 'Europe/London'
  const expires = expiryFor(v.rules || {}, at, v.deliver_at, { tz })
  await tx`UPDATE vouchers SET activated_at = ${at}, expires_at = ${expires}, updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  const { voucher, history } = await addHistory(tx, v, {
    kind: 'issue', amount_pence: v.face_value_pence, uses: v.kind === 'item' ? 1 : 0, source_kind: source?.kind || null, source_id: source?.id ?? null,
    venue_id: venue?.id || null, channel, created_by: by, status: 'active',
  })
  // Its sale moved it already (the history's unique index): never twice.
  if (!history) throw httpError(409, 'This voucher was activated already', { code: 'not_pending' })
  return voucher
}

/**
 * Make a voucher row, pending, with nothing on it (gift vouchers step V6
 * split this out of issueVoucher()): a new code (75 bits), the next number,
 * the design's rules at this moment (rulesAtIssue()), the page token's hash
 * (pageToken()), a gift's send date and time (deliverAt() at the settings'
 * send hour on the selling venue's calendar), the people (emails hashed,
 * hinted and sealed), face value and no balance (an item voucher no use
 * yet), and no expiry: activateVoucher() gives it one, from the later of
 * its activation and the send time (W1: makeVoucher() no longer takes
 * activate_at, so a voucher's expiry is set in one place). A till's sale
 * (reserveIssue()) and a website purchase (voucherSales.js) stay pending
 * until their sale activates them. Returns { voucher (row), code }.
 */
export async function makeVoucher(tx, tenantId, {
  design, amount_pence, form = 'digital', channel, venue = null, home = null, sale_id = null, sold_by = null, sold_check_id = null,
  buyer = null, recipient = null, from_name = null, message = null, settings = {}, deliver_on = null,
}) {
  const isItem = design.kind === 'item'
  const face = isItem ? design.product.amounts[0] : amount_pence
  const where = venue || home
  const tz = where?.timezone || 'Europe/London'
  const rules = rulesAtIssue(design, settings, where)
  const sendAt = deliver_on ? deliverAt(deliver_on, normaliseVoucherSettings(settings).send_hour, tz) : null
  const code = await newCode(tx, tenantId)
  const no = await nextVoucherNo(tx, tenantId)
  const id = crypto.randomUUID()
  const token = pageToken({ tenant_id: tenantId, id, code_hash: code.hash })
  const b = emailParts(buyer?.email)
  const r = emailParts(recipient?.email)
  const [made] = await tx`
    INSERT INTO vouchers (id, tenant_id, voucher_no, design_id, sale_id, kind, form, status, code_hash, code_hint, code_secret, page_token_hash,
                          face_value_pence, balance_pence, uses_left, currency, rules, vat_kind, vat_rate,
                          sold_channel, sold_venue_id, sold_check_id, sold_by,
                          buyer_name, from_name, buyer_email_hash, buyer_email_hint, buyer_email_secret,
                          recipient_name, recipient_email_hash, recipient_email_hint, recipient_email_secret, message,
                          deliver_on, deliver_at)
    VALUES (${id}, ${tenantId}, ${no}, ${design.id}, ${sale_id}, ${design.kind}, ${form}, 'pending', ${code.hash}, ${code.hint}, ${seal(code.code)},
            ${tokenHash(token)},
            ${face}, 0, ${isItem ? 0 : null}, ${rules.currency}, ${tx.json(rules)}, ${rules.vat.kind}, ${rules.vat.rate},
            ${channel}, ${venue?.id || null}, ${sold_check_id}, ${sold_by},
            ${buyer?.name || null}, ${from_name || null}, ${b.hash}, ${b.hint}, ${b.secret},
            ${recipient?.name || null}, ${r.hash}, ${r.hint}, ${r.secret}, ${message || null},
            ${deliver_on || null}, ${sendAt})
    RETURNING *`
  return { voucher: made, code: code.code }
}

/**
 * Office issue (D20; docs/VOUCHERS.md 6.9): vouchers paid for outside
 * Macaroonie, recorded as a paid voucher_sales row on channel office (paid_by,
 * reference, the buyer), each voucher active at once, sold at Head office.
 * The design must be on sale and sold from the office, the amount one it
 * sells for (saleAmountProblem()), Vouchers switched on; an item design's VAT
 * is worked out again from the live menus (itemVat()) and refused when it is
 * no longer the rate the design was saved with. A recipient is for one
 * voucher at a time.
 * Emails (V5): a voucher with a recipient email is emailed to them, at the
 * settings' send hour on deliver_on in Head office's time (D25), or at once;
 * copy_to_buyer (one voucher, a buyer's email) sends the buyer a copy now: a
 * receipt with no code when the recipient is emailed (D15), else the voucher
 * itself. Returns { sale, vouchers: [{ id, voucher_no, code, emailed, copy, ... }] }:
 * code is the formatted code, the one time the office sees it, for a
 * voucher that isn't emailed to a recipient ("give me the codes"); an
 * emailed one has code null and emailed { to_hint, due_at }.
 */
export async function officeIssue(tx, tenantId, body, by = null, { at = new Date() } = {}) {
  const settings = await ensureSettings(tx, tenantId)
  if (!settings.enabled) throw httpError(409, 'Gift vouchers are off: switch them on in Settings first', { code: 'off' })
  const design = await loadDesign(tx, tenantId, body.design_id)
  if (!design) throw httpError(404, 'Design not found')
  if (design.status !== 'on_sale') throw httpError(409, 'This design isn\'t on sale: put it on sale first', { code: 'not_on_sale' })
  if (!design.product.sell.office) {
    throw httpError(409, 'This design isn\'t sold from the office: tick Office under where it is sold', { code: 'not_office' })
  }
  const isItem = design.kind === 'item'
  const amount = isItem ? (body.amount_pence ?? design.product.amounts[0]) : body.amount_pence
  const why = saleAmountProblem(design.product, design.kind, amount)
  if (why) throw httpError(422, why, { code: 'amount' })
  const count = body.count
  if (body.recipient && count !== 1) throw httpError(422, 'A recipient is for one voucher at a time', { code: 'recipient' })
  if (body.copy_to_buyer && count !== 1) throw httpError(422, 'A copy to the buyer is for one voucher at a time', { code: 'copy_to_buyer' })
  if (body.copy_to_buyer && !body.buyer?.email) throw httpError(422, 'Add the buyer\'s email to send them a copy', { code: 'copy_to_buyer' })
  if (isItem) {
    // The rate was worked out when the design was saved; a menu or tax rate
    // changed since must not put the wrong VAT on the sale (outstanding 104).
    const vat = await itemVat(tx, tenantId, design.product)
    if (vat.rate == null || vat.rate !== design.product.item.vat_rate) {
      throw httpError(409, itemVatText(vat) || ('The VAT of its dishes has changed since the design was saved'
        + (vat.rate == null ? '' : ' (now ' + vat.rate + '%)') + ': open the design and save it again'), { code: 'vat_changed' })
    }
  }
  const home = await homeVenue(tx, tenantId)
  if (!home) throw httpError(422, 'Add a venue first', { code: 'venue' })
  if (body.deliver_on) {
    if (!body.recipient?.email) throw httpError(422, 'A send date is for a voucher emailed to its recipient: add their email', { code: 'deliver_on' })
    const bad = sendDateProblem(body.deliver_on, { at, tz: home.timezone })
    if (bad) throw httpError(422, bad, { code: 'deliver_on' })
  }
  const vatEach = isItem ? vatIncluded(amount, design.product.item.vat_rate) : 0
  const b = emailParts(body.buyer?.email)
  const [sale] = await tx`
    INSERT INTO voucher_sales (tenant_id, channel, status, venue_id, items, total_pence, vat_pence, paid_at,
                               buyer_name, buyer_email_hash, buyer_email_hint, buyer_email_secret, paid_by, reference, created_by)
    VALUES (${tenantId}, 'office', 'paid', ${home.id},
            ${tx.json([{ design_id: design.id, amount_pence: amount, count, deliver_on: body.deliver_on || null }])},
            ${amount * count}, ${vatEach * count}, now(),
            ${body.buyer?.name || null}, ${b.hash}, ${b.hint}, ${b.secret}, ${body.paid_by}, ${body.reference || null}, ${by})
    RETURNING *`
  const out = []
  for (let i = 0; i < count; i++) {
    const { voucher, code } = await issueVoucher(tx, tenantId, {
      design, amount_pence: amount, channel: 'office', source: { kind: 'sale', id: sale.id }, home, sale_id: sale.id, sold_by: by,
      buyer: body.buyer, recipient: body.recipient, from_name: body.from_name, message: body.message, settings: settings.settings,
      deliver_on: body.deliver_on || null, at,
    })
    const toRecipient = voucher.recipient_email_secret
      ? await queueEmail(tx, voucher, { kind: 'recipient', due_at: voucher.deliver_at, by, at })
      : null
    const copy = body.copy_to_buyer ? await queueEmail(tx, voucher, { kind: 'buyer', by, at }) : null
    out.push({
      id: voucher.id, voucher_no: voucher.voucher_no, code: toRecipient ? null : formatCode(code), code_hint: voucher.code_hint, kind: voucher.kind,
      face_value_pence: voucher.face_value_pence, expires_at: voucher.expires_at, expires_on: localDay(voucher.expires_at, home.timezone),
      emailed: toRecipient ? { to_hint: toRecipient.to_hint, due_at: toRecipient.due_at, deliver_on: body.deliver_on || null } : null,
      copy: copy ? { to_hint: copy.to_hint } : null,
    })
  }
  return { sale: saleView(sale), vouchers: out }
}

const likeText = s => '%' + String(s).replace(/[\\%_]/g, c => '\\' + c) + '%'
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const orAll = (tx, parts) => parts.reduce((acc, f) => (acc ? tx`${acc} OR ${f}` : f), null)

/**
 * The office's list: newest first, `limit` at a time ({ rows, more }). q
 * finds a voucher by its number, its last 4 (a code typed or scanned, whole
 * or with a character wrong, is searched by its last 4 only: the code itself
 * is never looked up from a list), a buyer's, recipient's or from name, or a whole email (by its
 * hash: emails aren't stored in plain text). A q that is none of these finds
 * nothing. status is the state (an active voucher past its expiry is
 * expired), or never_sold (neverSold(): cancelled before it was ever sold;
 * cancelled then lists vouchers that were sold); expiring: value left and
 * ending within that many days. With neither q nor status, vouchers never
 * sold are left out: printed cards not sold (V4: a batch's, on Printed
 * cards) and vouchers cancelled before they were sold (website steps' merge
 * fixes: a purchase given up on the website is one).
 */
export async function searchVouchers(tx, tenantId, { q = '', status, design, kind, form, channel, venue, expiring, limit = 50, offset = 0 } = {}) {
  const conds = [tx`v.tenant_id = ${tenantId}`]
  const text = String(q || '').trim()
  if (text) {
    const ors = []
    // A code, whole or mistyped, is searched by its last 4 only (searchText(), as the Vouchers tab sends it).
    const asked = searchText(text)
    const code = asked.code
    const hint = code ? asked.q : text.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1')
    if (hint.length === 4 && [...hint].every(c => CODE_ALPHABET.includes(c))) ors.push(tx`v.code_hint = ${hint}`)
    if (!code) {
      const no = normaliseVoucherNo(text)
      if (no) ors.push(tx`v.voucher_no = ${no}`)
      else if (/^v?\d{3,8}$/i.test(text)) ors.push(tx`v.voucher_no LIKE ${likeText(text.replace(/^v/i, ''))}`)
      if (EMAIL_RE.test(text)) {
        const h = emailHash(text)
        ors.push(tx`(v.buyer_email_hash = ${h} OR v.recipient_email_hash = ${h})`)
      } else if (/\p{L}/u.test(text) && text.length >= 2 && !text.includes('@')) {
        const like = likeText(text)
        ors.push(tx`(v.buyer_name ILIKE ${like} OR v.recipient_name ILIKE ${like} OR v.from_name ILIKE ${like})`)
      }
    }
    if (!ors.length) return { rows: [], more: false }
    conds.push(tx`(${orAll(tx, ors)})`)
  }
  // Never sold (neverSold(): cancelled before it was ever activated, a website
  // purchase given up, a till's sale taken off, a waiting voucher the office
  // cancelled, a card cancelled with its batch) is a filter of its own, and
  // Cancelled keeps to vouchers that were sold (website steps' merge fixes).
  if (status === 'never_sold') conds.push(tx`v.status = 'cancelled' AND v.activated_at IS NULL`)
  else if (status) {
    conds.push(tx`(CASE WHEN v.status = 'active' AND v.expires_at <= now() THEN 'expired' ELSE v.status END) = ${status}`)
    if (status === 'cancelled') conds.push(tx`v.activated_at IS NOT NULL`)
  }
  // Printed cards never sold (V4: not sold yet, or cancelled with their batch
  // before a sale) are a batch's, listed on Printed cards, and vouchers
  // cancelled before they were sold pile up with every purchase given up on
  // the website (website steps' merge fixes): the list shows them only when
  // searched for or asked for by their status (never_sold).
  else if (!text) conds.push(tx`NOT (v.activated_at IS NULL AND (v.batch_id IS NOT NULL OR v.status = 'cancelled'))`)
  if (design) conds.push(tx`v.design_id = ${design}`)
  if (kind) conds.push(tx`v.kind = ${kind}`)
  if (form) conds.push(tx`v.form = ${form}`)
  if (channel) conds.push(tx`v.sold_channel = ${channel}`)
  if (venue === 'head_office') conds.push(tx`v.sold_venue_id IS NULL AND v.sold_channel IS NOT NULL`)
  else if (venue) conds.push(tx`v.sold_venue_id = ${venue}`)
  if (expiring) conds.push(expiringWithin(tx, new Date(), expiring))
  const where = conds.reduce((acc, f) => tx`${acc} AND ${f}`)
  const [rows, home] = await Promise.all([
    // One issue's vouchers share created_at (one transaction): their numbers keep them in order.
    tx`${selectVoucher(tx)} WHERE ${where} ORDER BY v.created_at DESC, v.voucher_no DESC, v.id DESC LIMIT ${limit + 1} OFFSET ${offset}`,
    homeVenue(tx, tenantId),
  ])
  return { rows: rows.slice(0, limit).map(r => listView(r, { tz: home?.timezone })), more: rows.length > limit }
}

/** A voucher's history, oldest first, with the balance and uses after each row. */
export async function voucherHistory(tx, tenantId, id) {
  const rows = await tx`
    SELECT h.id, h.kind, h.amount_pence, h.uses, h.lost_pence, h.source_kind, h.source_id, h.venue_id, ve.name AS venue_name,
           h.channel, h.created_by, h.note, h.created_at
      FROM voucher_history h
      LEFT JOIN venues ve ON ve.id = h.venue_id AND ve.tenant_id = h.tenant_id
     WHERE h.tenant_id = ${tenantId} AND h.voucher_id = ${id}
     ORDER BY h.created_at, h.id`
  let balance = 0
  let uses = 0
  return rows.map(r => {
    balance += r.amount_pence
    uses += r.uses
    return { ...r, venue_name: r.venue_name || null, balance_after: balance, uses_after: uses }
  })
}

async function lockedForAction(tx, tenantId, id, action, at) {
  const v = await loadVoucher(tx, tenantId, id, { lock: true })
  if (!v) throw httpError(404, 'Voucher not found')
  const why = actionProblem(v, action, at)
  if (why) throw httpError(409, why, { code: 'status' })
  return v
}

async function viewOf(tx, tenantId, id) {
  return voucherDetail(tx, tenantId, id)
}

/** What expiry took off this voucher and hasn't been put back yet (lapsedValue() of its history: every expire row, less the reinstates). */
async function lapsedOn(tx, tenantId, voucherId) {
  const rows = await tx`
    SELECT kind, amount_pence, uses FROM voucher_history
     WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND kind IN ('expire', 'reinstate')
     ORDER BY created_at, id`
  return lapsedValue(rows)
}

/**
 * Extend (Manage; a reason): the voucher can be spent to the end of
 * expires_on (YYYY-MM-DD) on its selling venue's calendar (Head office's
 * for one sold without a venue). An expired voucher also gets back what
 * expired and hasn't been put back since (history reinstate of lapsedValue():
 * a spend found later and adjusted while it was expired came out of that
 * already) and is active again. History extend records it.
 */
export async function extendVoucher(tx, tenantId, id, { expires_on, reason, by = null, at = new Date() }) {
  const v = await lockedForAction(tx, tenantId, id, 'extend', at)
  const tz = zoneOf(v, await homeVenue(tx, tenantId))
  const bad = extendProblem(v, expires_on, { at, tz })
  if (bad) throw httpError(422, bad, { code: 'expires_on' })
  if (v.status === 'expired') {
    const back = await lapsedOn(tx, tenantId, v.id)
    const left = v.kind === 'item' ? (Number(v.uses_left) || 0) + back.uses : v.balance_pence + back.amount
    await addHistory(tx, v, {
      kind: 'reinstate', amount_pence: back.amount, uses: back.uses,
      source_kind: 'staff', created_by: by, note: reason, status: left > 0 ? 'active' : 'used',
    })
  }
  await tx`UPDATE vouchers SET expires_at = ${dayEnd(expires_on, tz)}, updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  await addHistory(tx, v, { kind: 'extend', source_kind: 'staff', created_by: by, note: 'To ' + dayWords(expires_on) + ': ' + reason })
  return viewOf(tx, tenantId, v.id)
}

/**
 * Adjust (Manage plus owner or admin; a signed amount and a reason): an
 * offline spend or a correction. A minus past what is left takes what is
 * left (history adjust) and records the rest as lost (history shortfall,
 * lost_pence). On an expired voucher a minus comes out of what expired
 * first (adjustSplit() with lapsedValue(): history reinstate of that much,
 * then the adjust), so it is neither lost nor given back by a later extend.
 * payment_id names the till's Other voucher payment it
 * settles (a payment of this tenant's tills, tender voucher, not voided):
 * its amount by default (an item voucher: its whole value), and once
 * (source payment: a payment settled on any voucher is refused, 409
 * payment_used). A minus that leaves less than the voucher's reserved holds
 * hold (heldOn()) releases them first (V6 review fixes), so a till's payment
 * waiting on one is refused rather than failing when it is used.
 */
export async function adjustVoucher(tx, tenantId, id, { amount_pence = null, reason, payment_id = null, by = null, at = new Date() }) {
  const v = await lockedForAction(tx, tenantId, id, 'adjust', at)
  let amount = amount_pence
  let payment = null
  if (payment_id) {
    // One adjust at a time per payment, whichever voucher it names.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${'voucher-payment:' + tenantId + ':' + payment_id}))`
    ;[payment] = await tx`
      SELECT id, venue_id, kind, tender, amount, voided FROM pos_payments WHERE id = ${payment_id} AND tenant_id = ${tenantId}`
    if (!payment || payment.kind !== 'payment' || payment.tender !== 'voucher' || payment.voided) {
      throw httpError(422, 'That isn\'t one of your tills\' Other voucher payments', { code: 'payment' })
    }
    const [settled] = await tx`
      SELECT 1 FROM voucher_history
       WHERE tenant_id = ${tenantId} AND source_kind = 'payment' AND source_id = ${payment.id} AND kind = 'adjust' LIMIT 1`
    if (settled) throw httpError(409, 'That Other voucher payment has been settled already', { code: 'payment_used' })
    const want = v.kind === 'item' ? -v.face_value_pence : -payment.amount
    if (amount == null) amount = want
    else if (v.kind !== 'item' && amount !== want) {
      throw httpError(422, 'The payment was ' + money(payment.amount) + ': take off ' + money(payment.amount), { code: 'payment_amount' })
    }
  }
  if (amount == null) throw httpError(422, 'Say how much to add or take off', { code: 'amount' })
  const bad = adjustProblem(v, amount, { at })
  if (bad) throw httpError(422, bad, { code: 'amount' })
  const lapsed = v.status === 'expired' && amount < 0 ? await lapsedOn(tx, tenantId, v.id) : null
  const split = adjustSplit(v, amount, { lapsed })
  if (amount < 0) {
    // A till's or kiosk's reserved holds stay only while what is left covers them (V6 review fixes): each
    // hold's payment or discount redeems through addHistory(), which never goes below 0, so the sequencer
    // would accept the event and then fail in its transaction. A minus that leaves less than they hold frees
    // them first, as cancel, freeze and a new code do, and the device's event is refused instead.
    const holds = await liveHolds(tx, tenantId, v.id, { lock: true })
    const left = v.kind === 'item' ? (Number(v.uses_left) || 0) + split.back_uses + split.uses : split.after
    if (heldOn(v, holds) > left) await releaseHoldsOn(tx, tenantId, v.id, 'The voucher was adjusted in the office')
  }
  const source = payment ? { source_kind: 'payment', source_id: payment.id, venue_id: payment.venue_id } : { source_kind: 'staff' }
  if (split.back || split.back_uses) {
    await addHistory(tx, v, {
      kind: 'reinstate', amount_pence: split.back, uses: split.back_uses, ...source, created_by: by,
      note: 'Taken from what expired: ' + reason,
    })
  }
  const { history } = await addHistory(tx, v, { kind: 'adjust', amount_pence: split.amount, uses: split.uses, ...source, created_by: by, note: reason })
  if (!history) throw httpError(409, 'That Other voucher payment has been settled already', { code: 'payment_used' })
  if (split.lost) await addHistory(tx, v, { kind: 'shortfall', lost_pence: split.lost, ...source, created_by: by, note: reason })
  return viewOf(tx, tenantId, v.id)
}

/**
 * Cancel (Manage plus owner or admin, typed CANCEL, a reason): what is left
 * goes (history cancel). Its reserved holds are released first (V6), so a
 * till's payment waiting on one is refused; a till sale reserved on a check
 * (a pending voucher's issue) is taken off too, so its voucher.added is
 * refused and nothing activates a cancelled voucher. One already on a check
 * (its issue on_check: voucher.added went through) is refused, 409 on_check
 * (T1 review fixes): the check would still sell it, its close would activate
 * nothing, and neither a sale refund nor a money refund could then give the
 * guest's money back; it comes off the check first (voucher.removed, which
 * releases it), or is cancelled once the check has closed and it is active.
 * source (W1): what cancelled it, { source_kind, source_id }: the staff by
 * default, a website sale's refund or a card dispute lost (each once, the
 * history's unique index).
 */
export async function cancelVoucher(tx, tenantId, id, { reason, by = null, at = new Date(), source = null }) {
  const v = await lockedForAction(tx, tenantId, id, 'cancel', at)
  const [onCheck] = await tx`
    SELECT id FROM voucher_issues WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND status = 'on_check' LIMIT 1`
  if (onCheck) {
    throw httpError(409, 'This voucher is on a till check that is being paid: take it off the check there, or cancel it once the check is closed', { code: 'on_check' })
  }
  await releaseHoldsOn(tx, tenantId, v.id, 'The voucher was cancelled in the office')
  await tx`
    UPDATE voucher_issues SET status = 'released', released_at = now(), release_reason = 'The voucher was cancelled in the office', updated_at = now()
     WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND status = 'reserved'`
  await addHistory(tx, v, {
    kind: 'cancel', amount_pence: -v.balance_pence, uses: v.uses_left == null ? 0 : -v.uses_left,
    source_kind: 'staff', ...(source || {}), created_by: by, note: reason, status: 'cancelled',
  })
  // Never sold (waiting for its website payment or a till's check): no sale
  // happened, so its people go now, as a given-up sale's (website steps'
  // merge fixes, D21). A payment that still comes is refunded (voucherSales.js).
  if (!v.activated_at) await clearNeverSold(tx, tenantId, v.id, reason)
  else await tx`UPDATE vouchers SET cancel_reason = ${reason}, updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  return viewOf(tx, tenantId, v.id)
}

/**
 * A voucher cancelled before it was ever sold (never activated: no sale
 * happened, D21): its people go at once, the buyer's and the recipient's
 * names, emails and guest accounts, the name it was from and the message,
 * with the reason kept. The one clearing for a website purchase given up
 * (voucherSales.js closeSale()), a till's sale taken off (releaseIssueRow())
 * and the office's cancel of a voucher still waiting for its sale
 * (cancelVoucher(), website steps' merge fixes: it kept them, and the
 * buyer's guest account then attached the cancelled voucher by its email).
 * Only a voucher never activated is touched. Call it under the voucher's lock.
 */
export async function clearNeverSold(tx, tenantId, id, reason) {
  await tx`
    UPDATE vouchers
       SET cancel_reason = ${reason}, buyer_name = NULL, from_name = NULL, message = NULL,
           buyer_email_hash = NULL, buyer_email_hint = NULL, buyer_email_secret = NULL,
           recipient_name = NULL, recipient_email_hash = NULL, recipient_email_hint = NULL, recipient_email_secret = NULL,
           buyer_account_id = NULL, holder_account_id = NULL, updated_at = now()
     WHERE id = ${id} AND tenant_id = ${tenantId} AND activated_at IS NULL`
}

/**
 * Freeze (Manage plus owner or admin, a reason): nothing can be spent until
 * it is unfrozen (spendProblem()); its reserved holds are released first (V6).
 * source (W1): { source_kind, source_id }, a card dispute's freeze (D27);
 * the staff by default.
 */
export async function freezeVoucher(tx, tenantId, id, { reason, by = null, at = new Date(), source = null }) {
  const v = await lockedForAction(tx, tenantId, id, 'freeze', at)
  await releaseHoldsOn(tx, tenantId, v.id, source?.source_kind === 'dispute'
    ? 'The card payment for the voucher is disputed' : 'The voucher was put on hold in the office')
  await addHistory(tx, v, { kind: 'frozen', source_kind: 'staff', ...(source || {}), created_by: by, note: reason, status: 'frozen' })
  return viewOf(tx, tenantId, v.id)
}

/** What is left on a voucher row: its uses for an item voucher, else its balance. */
const leftOn = v => (v.kind === 'item' ? Number(v.uses_left) || 0 : Number(v.balance_pence) || 0)

/**
 * Unfreeze: active again (past its expiry it shows as expired until
 * extended); used when an adjust while it was on hold took everything.
 * source (W1): { source_kind, source_id }, a card dispute won (D27); the
 * staff by default.
 */
export async function unfreezeVoucher(tx, tenantId, id, { reason, by = null, at = new Date(), source = null }) {
  const v = await lockedForAction(tx, tenantId, id, 'unfreeze', at)
  await addHistory(tx, v, { kind: 'unfrozen', source_kind: 'staff', ...(source || {}), created_by: by, note: reason, status: leftOn(v) > 0 ? 'active' : 'used' })
  // Its emails the job held back while it was on hold (EMAIL_HELD) are due at once (V5 review fixes).
  await tx`
    UPDATE voucher_emails SET due_at = LEAST(due_at, now())
     WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND sent_at IS NULL AND failed_at IS NULL AND last_error = ${EMAIL_HELD}`
  return viewOf(tx, tenantId, v.id)
}

/**
 * A new code (Manage), for a lost or exposed one: the old code and the page
 * token stop working at once (a new page token, worked out from the new
 * code, pageToken()). The new code is emailed to the holder on file (V5):
 * an email to them still waiting (a gift's on its send date, or one being
 * tried again) takes it, since the job reads the code when it sends; else
 * one is queued now. Only with no address on file, or when no email can go
 * now (an expired voucher's would be given up: reissueRole(), wave 3 merge
 * fixes), is it returned, formatted, the one time the office sees it.
 * Returns { voucher, code, emailed }: code null and emailed { to_hint,
 * due_at } when it is emailed. Its reserved holds are released first (V6):
 * one may have been taken with the old code.
 * A guest account that holds it without being its holder's own (one that
 * added it with the code and the holder's email from another email,
 * holderAccountIsOwn()) no longer holds it (W3 review fixes): whoever took it
 * with the exposed code never sees the new one, and the holder's own account
 * attaches it again, or the holder adds it with the new code.
 */
export async function reissueCode(tx, tenantId, id, { by = null, at = new Date() } = {}) {
  const v = await lockedForAction(tx, tenantId, id, 'reissue', at)
  // An exposed code may be what a reserved hold was taken with (V6).
  await releaseHoldsOn(tx, tenantId, v.id, 'The voucher was given a new code in the office')
  const code = await newCode(tx, tenantId)
  const token = pageToken({ tenant_id: tenantId, id: v.id, code_hash: code.hash })
  const detach = !!v.holder_account_id && !holderAccountIsOwn(v)
  await tx`
    UPDATE vouchers SET code_hash = ${code.hash}, code_hint = ${code.hint}, code_secret = ${seal(code.code)},
                        page_token_hash = ${tokenHash(token)},
                        holder_account_id = CASE WHEN ${detach} THEN NULL ELSE holder_account_id END, updated_at = now()
     WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  await addHistory(tx, v, {
    kind: 'reissue', source_kind: 'staff', created_by: by,
    note: 'The old code ...' + v.code_hint + ' stopped working' + (detach ? REISSUE_DETACHED : ''),
  })
  const role = reissueRole(v, at)
  let emailed = null
  if (role) {
    // An email to the holder that carries the code and hasn't gone yet takes the new one.
    const [waiting] = await tx`
      SELECT to_hint, due_at FROM voucher_emails
       WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND sent_at IS NULL AND failed_at IS NULL
         AND to_role = ${role} AND (kind <> 'buyer' OR ${role === 'buyer'})
       ORDER BY due_at LIMIT 1`
    emailed = waiting || await queueEmail(tx, await loadVoucher(tx, tenantId, v.id), { kind: 'resend', by, at })
  }
  return {
    voucher: await viewOf(tx, tenantId, v.id),
    code: emailed ? null : formatCode(code.code),
    emailed: emailed ? { to_hint: emailed.to_hint, due_at: emailed.due_at } : null,
  }
}

/** The reissue's history note when the voucher came off an account that added it with the old code (W3 review fixes). */
export const REISSUE_DETACHED = '; the guest account that added it with a code and email no longer holds it'

/**
 * Change the recipient (Manage): the name and the email, each when sent
 * (left out keeps what is on file: the office sees the email as a hint
 * only and can't send it back; null takes it off). A new email detaches the
 * guest account that held it (the new holder's attaches by its email
 * later). History recipient, with no details in its note.
 */
export async function changeRecipient(tx, tenantId, id, { name, email, by = null, at = new Date() }) {
  const v = await lockedForAction(tx, tenantId, id, 'recipient', at)
  if (name === undefined) name = v.recipient_name
  const r = email === undefined
    ? { hash: v.recipient_email_hash, hint: v.recipient_email_hint, secret: v.recipient_email_secret }
    : emailParts(email)
  const newEmail = r.hash !== v.recipient_email_hash
  await tx`
    UPDATE vouchers
       SET recipient_name = ${name || null}, recipient_email_hash = ${r.hash}, recipient_email_hint = ${r.hint},
           recipient_email_secret = ${r.secret},
           holder_account_id = CASE WHEN ${newEmail} THEN NULL ELSE holder_account_id END, updated_at = now()
     WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  if (newEmail) {
    // An email to the recipient not sent yet goes to the new address; with the
    // address taken off it isn't sent (the office sends it again if it wants).
    await tx`
      UPDATE voucher_emails
         SET to_secret = ${r.secret}, to_hint = ${r.hint},
             failed_at = CASE WHEN ${!r.secret} THEN now() ELSE failed_at END,
             last_error = CASE WHEN ${!r.secret} THEN ${'The recipient\'s email was taken off'} ELSE last_error END
       WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND to_role = 'recipient' AND sent_at IS NULL AND failed_at IS NULL`
  }
  await addHistory(tx, v, { kind: 'recipient', source_kind: 'staff', created_by: by })
  return viewOf(tx, tenantId, v.id)
}

const FORGOTTEN_WORDS = { buyer: 'The buyer\'s details were cleared', recipient: 'The recipient\'s details were cleared' }

/**
 * Forget one person's own details on vouchers (D21; docs/VOUCHERS.md 13),
 * leaving the other person's, the figures and the gift working:
 *   buyer      buyer_name, from_name, the buyer's email, buyer_account_id and
 *              the message; and the buyer on their voucher_sales rows
 *   recipient  recipient_name, the recipient's email and the message
 * Which vouchers: those whose `role` email hash is the person's (email_hash,
 * and the email of their account account_id, which its sign-in proved), the
 * buyer's whose buyer_account_id is account_id (the account bought it), and
 * the voucher voucher_id (the office's forget on one voucher, which may have
 * no email). The account links are detached here, because eraseMember()
 * anonymises the member row in place: buyer_account_id with the buyer; for
 * the recipient, holder_account_id where it is account_id, and on the
 * vouchers cleared where the holding account is the person's (its email is
 * theirs). W3 review fixes: a voucher held by account_id but sent to someone
 * else's email (Add a voucher: the account proved only the code and that
 * email) only comes off the account, and keeps that other person's details;
 * an account that added the person's voucher from another email keeps it.
 * For the buyer, also every voucher their purchases made (the sales of those
 * vouchers and those naming them), which carry a copy of the buyer's details
 * even with no email to find them by. Every free-text note on those
 * vouchers' history goes too (staff reasons, whatever their source, may name
 * them), and the cancel reason; a history note 'forgotten' says what was
 * cleared. Returns { vouchers, sales } (how many rows changed).
 */
export async function forgetVoucherPerson(tx, tenantId, { role, email_hash = null, account_id = null, voucher_id = null, by = null }) {
  if (!FORGET_ROLES.includes(role)) throw new Error('forgetVoucherPerson: role is buyer or recipient')
  if (!email_hash && !account_id && !voucher_id) return { vouchers: 0, sales: 0 }
  const buyer = role === 'buyer'
  // The person's emails: the one given, and their account's own.
  const [acct] = account_id
    ? await tx`SELECT email_hash FROM loyalty_members WHERE tenant_id = ${tenantId} AND id = ${account_id}::uuid`
    : []
  const emails = [...new Set([email_hash, acct?.email_hash].filter(Boolean))]
  const clears = () => (buyer
    ? tx`(v.id = ${voucher_id}::uuid OR v.buyer_email_hash = ANY(${emails}::text[]) OR v.buyer_account_id = ${account_id}::uuid)`
    : tx`(v.id = ${voucher_id}::uuid OR v.recipient_email_hash = ANY(${emails}::text[]))`)
  // For the recipient, also the vouchers the account holds (its links), locked in the same id order.
  const linked = () => (buyer ? tx`false` : tx`v.holder_account_id = ${account_id}::uuid`)
  const rows = await tx`
    SELECT v.id, v.sale_id, COALESCE(${clears()}, false) AS clears FROM vouchers v
     WHERE v.tenant_id = ${tenantId} AND (${clears()} OR ${linked()})
     ORDER BY v.id FOR UPDATE`
  const hit = rows.filter(r => r.clears).map(r => ({ id: r.id, sale_id: r.sale_id }))
  const linkOnly = rows.filter(r => !r.clears).map(r => r.id)
  let saleIds = []
  if (buyer) {
    // The buyer's purchases: the sales of the vouchers found, and those naming
    // them. Each voucher a purchase made has the buyer's copy (office issue
    // makes up to 50, with or without an email): all of them are cleared.
    const found = [...new Set(hit.map(r => r.sale_id).filter(Boolean))]
    const sales = await tx`
      SELECT id FROM voucher_sales
       WHERE tenant_id = ${tenantId}
         AND (id = ANY(${found}::uuid[]) OR buyer_email_hash = ANY(${emails}::text[]) OR account_id = ${account_id}::uuid)
       ORDER BY id`
    saleIds = sales.map(r => r.id)
    if (saleIds.length) {
      const more = await tx`
        SELECT v.id, v.sale_id FROM vouchers v
         WHERE v.tenant_id = ${tenantId} AND v.sale_id = ANY(${saleIds}::uuid[]) AND NOT (v.id = ANY(${hit.map(r => r.id)}::uuid[]))
         ORDER BY v.id FOR UPDATE`
      hit.push(...more)
    }
  }
  const ids = hit.map(r => r.id)
  if (ids.length) {
    if (buyer) {
      await tx`
        UPDATE vouchers SET buyer_name = NULL, from_name = NULL, buyer_email_hash = NULL, buyer_email_hint = NULL,
                            buyer_email_secret = NULL, buyer_account_id = NULL, message = NULL, cancel_reason = NULL, updated_at = now()
         WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
    } else {
      await tx`
        UPDATE vouchers SET recipient_name = NULL, recipient_email_hash = NULL, recipient_email_hint = NULL,
                            recipient_email_secret = NULL, message = NULL, cancel_reason = NULL, updated_at = now()
         WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`
    }
    // That person's emails on those vouchers (V5): the address and its hint
    // go; one not sent yet is never sent (a gift's own recipient email stays
    // when the buyer is forgotten, so the gift still arrives). The reason on
    // one given up already goes too: a provider's error is kept with the
    // address's hint (V5 review fixes), which is that person's.
    await tx`
      UPDATE voucher_emails
         SET to_secret = NULL, to_hint = NULL,
             failed_at = CASE WHEN sent_at IS NULL AND failed_at IS NULL THEN now() ELSE failed_at END,
             last_error = CASE WHEN sent_at IS NULL AND failed_at IS NULL THEN ${'The address was cleared'}
                               WHEN sent_at IS NULL THEN ${'Its reason was cleared with the address'}
                               ELSE NULL END
       WHERE tenant_id = ${tenantId} AND voucher_id = ANY(${ids}::uuid[]) AND to_role = ${role}`
    // Every note but the forgotten rows' own words: a reason is typed by staff
    // whatever the row's source (an adjust settling a till's payment too).
    await tx`
      UPDATE voucher_history SET note = NULL
       WHERE tenant_id = ${tenantId} AND voucher_id = ANY(${ids}::uuid[]) AND note IS NOT NULL AND kind <> 'forgotten'`
    for (const id of ids) {
      await addHistory(tx, { id, tenant_id: tenantId }, { kind: 'forgotten', created_by: by, note: FORGOTTEN_WORDS[role] })
    }
  }
  if (!buyer && (ids.length || linkOnly.length)) {
    // The person's account links: the account forgotten, and on the vouchers
    // cleared an account whose email is theirs. Another account (one that
    // added the voucher with its code and email) keeps it.
    await tx`
      UPDATE vouchers v SET holder_account_id = NULL, updated_at = now()
       WHERE v.tenant_id = ${tenantId} AND v.id = ANY(${[...ids, ...linkOnly]}::uuid[]) AND v.holder_account_id IS NOT NULL
         AND (v.holder_account_id = ${account_id}::uuid
              OR v.holder_account_id IN (SELECT m.id FROM loyalty_members m
                                          WHERE m.tenant_id = ${tenantId} AND m.email_hash = ANY(${emails}::text[])))`
  }
  let sales = 0
  if (saleIds.length) {
    const changed = await tx`
      UPDATE voucher_sales SET buyer_name = NULL, buyer_email_hash = NULL, buyer_email_hint = NULL, buyer_email_secret = NULL,
                               account_id = NULL, consent = '{}'::jsonb, updated_at = now()
       WHERE tenant_id = ${tenantId} AND id = ANY(${saleIds}::uuid[])
       RETURNING id`
    sales = changed.length
  }
  return { vouchers: ids.length, sales }
}

/**
 * The office's forget on one voucher (Manage plus owner or admin, typed
 * FORGET): the person in `role` there, cleared on this voucher (for the
 * buyer, every voucher of the same purchase) and, by their email and
 * account, wherever else they are a buyer or a recipient (the same person,
 * D21). The other person on this voucher is kept, unless they have the same
 * email or account (voucherView()'s same_person): then they are that person.
 * The recipient's account is the one holding it only when it is the
 * holder's own (holderAccountIsOwn(), W3 review fixes): an account that
 * added it from another email is someone who knew the code and the email,
 * so neither it nor what it bought is forgotten with the recipient.
 */
export async function forgetOnVoucher(tx, tenantId, id, { role, by = null }) {
  const v = await loadVoucher(tx, tenantId, id, { lock: true })
  if (!v) throw httpError(404, 'Voucher not found')
  const hash = role === 'buyer' ? v.buyer_email_hash : v.recipient_email_hash
  const account = role === 'buyer' ? v.buyer_account_id : (holderAccountIsOwn(v) ? v.holder_account_id : null)
  const done = await forgetVoucherPerson(tx, tenantId, { role, email_hash: hash, account_id: account, voucher_id: v.id, by })
  if (hash || account) {
    const other = role === 'buyer' ? 'recipient' : 'buyer'
    await forgetVoucherPerson(tx, tenantId, { role: other, email_hash: hash, account_id: account, by })
  }
  return { ...(await viewOf(tx, tenantId, v.id)), forgotten: done }
}

// ── Emails (gift vouchers step V5) ──────────────────────────────────────────

/** A voucher email as the office sees it: the address as a hint only. */
export function emailView(e) {
  return {
    id: e.id, kind: e.kind, to_role: e.to_role, to_hint: e.to_hint || null,
    due_at: e.due_at, sent_at: e.sent_at || null, tries: e.tries, last_error: e.last_error || null,
    failed_at: e.failed_at || null, created_by: e.created_by || null, created_at: e.created_at,
    state: e.sent_at ? 'sent' : e.failed_at ? 'failed' : 'due',
  }
}

/**
 * Queue one email for a voucher row (raw: with its sealed emails), due at
 * due_at or now. kind buyer goes to the buyer, recipient to the recipient,
 * resend to the holder on file (holderRole()). The address is copied sealed
 * with its hint; null when that person has no email. The code isn't stored:
 * the job reads it from the voucher when it sends (services/voucherEmails.js).
 */
export async function queueEmail(tx, v, { kind, due_at = null, by = null, at = new Date() }) {
  const role = kind === 'buyer' ? 'buyer' : kind === 'recipient' ? 'recipient' : holderRole(v)
  if (!role) return null
  const secret = role === 'buyer' ? v.buyer_email_secret : v.recipient_email_secret
  const hint = role === 'buyer' ? v.buyer_email_hint : v.recipient_email_hint
  if (!secret) return null
  const due = due_at && toDate(due_at) > toDate(at) ? toDate(due_at) : toDate(at)
  const [row] = await tx`
    INSERT INTO voucher_emails (tenant_id, voucher_id, sale_id, kind, to_role, to_secret, to_hint, due_at, created_by)
    VALUES (${v.tenant_id}, ${v.id}, ${v.sale_id || null}, ${kind}, ${role}, ${secret}, ${hint}, ${due}, ${by})
    RETURNING *`
  return emailView(row)
}

/** A voucher's emails, newest first, for the office (hints only). */
export async function emailsOf(tx, tenantId, voucherId) {
  const rows = await tx`
    SELECT * FROM voucher_emails WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId}
     ORDER BY created_at DESC, id DESC`
  return rows.map(emailView)
}

/**
 * Send a voucher again (Use, docs/VOUCHERS.md 10): to the address on file
 * (the recipient's, else the buyer's), now, never to an address typed here.
 * resendProblem() says when (an active voucher, not a gift still waiting for
 * its send date, an address on file: 409); at most RESENDS_A_DAY in 24
 * hours (429). History resend. Returns { voucher, email }.
 */
export async function resendVoucher(tx, tenantId, id, { by = null, at = new Date() } = {}) {
  const v = await loadVoucher(tx, tenantId, id, { lock: true })
  if (!v) throw httpError(404, 'Voucher not found')
  const why = resendProblem(v, at)
  if (why) throw httpError(409, why, { code: holderRole(v) ? 'status' : 'no_email' })
  const [{ n }] = await tx`
    SELECT count(*)::int AS n FROM voucher_history
     WHERE tenant_id = ${tenantId} AND voucher_id = ${v.id} AND kind = 'resend' AND created_at > ${toDate(at)}::timestamptz - interval '24 hours'`
  if (n >= RESENDS_A_DAY) {
    throw httpError(429, 'It has been sent again ' + RESENDS_A_DAY + ' times in the last 24 hours: try again tomorrow', { code: 'resend_cap' })
  }
  const email = await queueEmail(tx, v, { kind: 'resend', by, at })
  await addHistory(tx, v, { kind: 'resend', source_kind: 'staff', created_by: by })
  return { voucher: await viewOf(tx, tenantId, v.id), email }
}

/**
 * What the tenant owes on its vouchers at an instant (the one balance
 * function: reports' voucher_balances work from P1 reads it too): each
 * voucher's history summed up to `at`, those with value left counted.
 *   gross    what is left on them
 *   spv_vat  the VAT already paid at sale on item vouchers' value left (SPV, D2)
 *   net      gross less spv_vat
 * by: null (the total, rows []), 'design', 'kind', 'channel' or 'venue'
 * (the selling venue; website and office sales are Head office, D12), each
 * row { key, label, count, gross, spv_vat, net }, largest first.
 */
export async function liabilityAt(tx, tenantId, at = new Date(), by = null) {
  const rows = await balancesAt(tx, tenantId, at)
  const keyOf = {
    design: r => [r.design_id, r.design_name || 'A design'],
    kind: r => [r.kind, KIND_WORDS[r.kind]],
    channel: r => [r.sold_channel || 'none', SELL_WORDS[r.sold_channel] || 'Not sold'],
    venue: r => [r.sold_venue_id || 'head_office', r.venue_name || 'Head office'],
  }[by] || null
  const total = { count: 0, gross: 0, spv_vat: 0, net: 0 }
  const groups = new Map()
  const add = (t, gross, vat) => { t.count += 1; t.gross += gross; t.spv_vat += vat; t.net += gross - vat }
  for (const r of rows) {
    add(total, r.gross, r.spv_vat)
    if (!keyOf) continue
    const [key, label] = keyOf(r)
    if (!groups.has(key)) groups.set(key, { key, label, count: 0, gross: 0, spv_vat: 0, net: 0 })
    add(groups.get(key), r.gross, r.spv_vat)
  }
  const list = [...groups.values()].sort((a, b) => b.gross - a.gross || String(a.label).localeCompare(String(b.label)))
  return { at, ...total, rows: list }
}

/**
 * Each voucher with value left at an instant, from its history summed up to
 * `at` (gift vouchers step P1: liabilityAt() adds these up, and the reports'
 * voucher_balances work lists them). venueIds: only vouchers sold at one of
 * these venues (null: every voucher, Head office's too). before: movements
 * strictly before `at` (the start of the next day, for a past day's end). Each row:
 * { id, kind, vat_kind, vat_rate, design_id, design_name, sold_channel,
 *   sold_venue_id, venue_name, gross, spv_vat, net } (pence).
 */
export async function balancesAt(tx, tenantId, at = new Date(), { venueIds = null, before = false } = {}) {
  const rows = await tx`
    SELECT v.id, v.kind, v.vat_kind, v.vat_rate, v.design_id, d.name AS design_name, v.sold_channel, v.sold_venue_id,
           sv.name AS venue_name, sum(h.amount_pence)::int AS balance
      FROM voucher_history h
      JOIN vouchers v ON v.id = h.voucher_id AND v.tenant_id = h.tenant_id
      LEFT JOIN voucher_designs d ON d.id = v.design_id AND d.tenant_id = v.tenant_id
      LEFT JOIN venues sv ON sv.id = v.sold_venue_id AND sv.tenant_id = v.tenant_id
     WHERE h.tenant_id = ${tenantId} AND ${before ? tx`h.created_at < ${at}` : tx`h.created_at <= ${at}`}
       ${venueIds ? tx`AND v.sold_venue_id = ANY(${venueIds}::uuid[])` : tx``}
     GROUP BY v.id, d.name, sv.name
    HAVING sum(h.amount_pence) > 0`
  return rows.map(r => {
    const spv_vat = r.vat_kind === 'spv' ? vatIncluded(r.balance, Number(r.vat_rate) || 0) : 0
    const { balance, ...rest } = r
    return { ...rest, gross: balance, spv_vat, net: balance - spv_vat }
  })
}

/**
 * The Vouchers tab's totals: outstanding (from the vouchers' own balances,
 * which liabilityAt() reconciles from the history), sold and redeemed this
 * month (the home venue's calendar month; redeemed net of value given
 * back), and value expiring in the next 30 days.
 */
export async function summary(tx, tenantId, { at = new Date() } = {}) {
  const home = await homeVenue(tx, tenantId)
  const tz = home?.timezone || 'Europe/London'
  const { from, to } = monthWindow(at, tz)
  const [held, month, expiring, statuses] = await Promise.all([
    tx`SELECT balance_pence, vat_kind, vat_rate FROM vouchers WHERE tenant_id = ${tenantId} AND balance_pence > 0`,
    tx`SELECT kind, count(*)::int AS n, COALESCE(sum(amount_pence), 0)::int AS pence FROM voucher_history
        WHERE tenant_id = ${tenantId} AND kind IN ('issue', 'redeem', 'credit') AND created_at >= ${from} AND created_at < ${to}
        GROUP BY kind`,
    tx`SELECT count(*)::int AS n, COALESCE(sum(balance_pence), 0)::int AS pence FROM vouchers v
        WHERE v.tenant_id = ${tenantId} AND ${expiringWithin(tx, at, 30)}`,
    // Cancelled before it was ever sold is never_sold (neverSold(), website steps' merge fixes), not a cancelled voucher.
    tx`SELECT CASE WHEN status = 'cancelled' AND activated_at IS NULL THEN 'never_sold' ELSE status END AS status, count(*)::int AS n
         FROM vouchers WHERE tenant_id = ${tenantId} GROUP BY 1`,
  ])
  const outstanding = { count: 0, gross: 0, spv_vat: 0, net: 0 }
  for (const v of held) {
    const vat = v.vat_kind === 'spv' ? vatIncluded(v.balance_pence, Number(v.vat_rate) || 0) : 0
    outstanding.count += 1
    outstanding.gross += v.balance_pence
    outstanding.spv_vat += vat
    outstanding.net += v.balance_pence - vat
  }
  const byKind = Object.fromEntries(month.map(r => [r.kind, r]))
  return {
    at, time_zone: tz, month: { from, to },
    outstanding,
    sold: { count: byKind.issue?.n || 0, pence: byKind.issue?.pence || 0 },
    redeemed: { count: byKind.redeem?.n || 0, pence: -((byKind.redeem?.pence || 0) + (byKind.credit?.pence || 0)) },
    expiring: { days: 30, count: expiring[0].n, pence: expiring[0].pence },
    statuses: Object.fromEntries(statuses.map(r => [r.status, r.n])),
  }
}

/**
 * Office and website purchases, newest first, each with how many vouchers it
 * made, a page at a time: { rows, next } (next: the last row's id while there
 * are more, sent back as `before`). channel: web or office only (W1's Sales
 * tab). status (SALE_FILTERS): none leaves out the sales given up before they
 * were paid (GIVEN_UP_SALES: abandoned purchases would push every paid sale
 * off the page, W1 review fixes); one status; given_up; or all. before: a sale
 * of this tenant's, the page starts after it (another tenant's finds nothing).
 */
export async function loadSales(tx, tenantId, { limit = 50, channel = null, status = null, before = null } = {}) {
  const rows = await tx`
    SELECT s.*, (SELECT count(*)::int FROM vouchers v WHERE v.sale_id = s.id AND v.tenant_id = s.tenant_id) AS voucher_count
      FROM voucher_sales s
     WHERE s.tenant_id = ${tenantId}
       ${channel ? tx`AND s.channel = ${channel}` : tx``}
       ${status === 'all' ? tx``
         : status === 'given_up' ? tx`AND s.status IN ${tx(GIVEN_UP_SALES)}`
         : status ? tx`AND s.status = ${status}`
         : tx`AND s.status NOT IN ${tx(GIVEN_UP_SALES)}`}
       ${before ? tx`AND (s.created_at, s.id) < (SELECT b.created_at, b.id FROM voucher_sales b WHERE b.id = ${before} AND b.tenant_id = ${tenantId})` : tx``}
     ORDER BY s.created_at DESC, s.id DESC LIMIT ${limit + 1}`
  const page = rows.slice(0, limit).map(s => saleView(s))
  return { rows: page, next: rows.length > limit ? page.at(-1).id : null }
}

/**
 * What the office's refund asks of each voucher of a sale (webRefundProblem(),
 * D9), read the same way by the refund (under its locks) and by the sale's
 * page: spent (a redeem or a minus adjust in its history, ever: a credit back
 * doesn't undo it) and live_holds (its reserved holds). A select-list
 * fragment over `vouchers v`.
 */
export const refundFacts = tx => tx`
  EXISTS (SELECT 1 FROM voucher_history h
           WHERE h.tenant_id = v.tenant_id AND h.voucher_id = v.id
             AND (h.kind = 'redeem' OR (h.kind = 'adjust' AND h.amount_pence < 0))) AS spent,
  (SELECT count(*)::int FROM voucher_holds x
    WHERE x.tenant_id = v.tenant_id AND x.voucher_id = v.id AND x.status = 'reserved') AS live_holds`

/**
 * One purchase with its vouchers (the hint only), or null. refund_problem:
 * what stops the office's refund (webRefundProblem() on the same facts as
 * refundSale(), in the order it checks them), or null, so the Sales tab says
 * why before anyone types a reason (W1 review fixes).
 */
export async function loadSale(tx, tenantId, id) {
  const [s] = await tx`SELECT * FROM voucher_sales WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!s) return null
  const [rows, facts, home] = await Promise.all([
    tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.sale_id = ${id} ORDER BY v.voucher_no`,
    tx`SELECT v.id, v.status, v.code_hint, ${refundFacts(tx)} FROM vouchers v WHERE v.tenant_id = ${tenantId} AND v.sale_id = ${id} ORDER BY v.id`,
    homeVenue(tx, tenantId),
  ])
  return saleView(s, { vouchers: rows.map(r => listView(r, { tz: home?.timezone })), refund_problem: webRefundProblem(s, facts) })
}

/**
 * The tills' Other voucher payments (the untracked tender, D3) of the last
 * `days` that no adjust has settled yet, newest first: what the office's
 * adjust can name, and (P2) Today's payments to settle. Test sales are left
 * out. venueId: one venue's only. at: the moment the days count back from.
 * Each row has voucher_no (the reference the till took: a voucher number or
 * a last 4, otherVoucherRef()) and matches (the ids of the group's vouchers
 * sold and not cancelled that reference names: its number, or a last 4 of a
 * code; a cancelled one can't be adjusted). named: only payments with a
 * reference, before the limit.
 */
export async function otherVoucherPayments(tx, tenantId, { days = 60, venueId = null, at = new Date(), named = false } = {}) {
  const rows = await tx`
    SELECT p.id, p.venue_id, ve.name AS venue_name, p.check_id, c.number AS check_number, p.amount,
           COALESCE(p.at, c.closed_at) AS at, p.voucher_no,
           CASE WHEN p.voucher_no IS NULL THEN NULL ELSE
             (SELECT array_agg(v.id) FROM vouchers v
               WHERE v.tenant_id = p.tenant_id AND v.activated_at IS NOT NULL AND v.status <> 'cancelled'
                 AND (v.voucher_no = p.voucher_no OR (length(p.voucher_no) = 4 AND v.code_hint = p.voucher_no))) END AS matches
      FROM pos_payments p
      JOIN venues ve ON ve.id = p.venue_id AND ve.tenant_id = p.tenant_id
      LEFT JOIN pos_checks c ON c.id = p.check_id AND c.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId} AND p.kind = 'payment' AND p.tender = 'voucher' AND NOT p.voided
       ${venueId ? tx`AND p.venue_id = ${venueId}` : tx``}
       ${named ? tx`AND p.voucher_no IS NOT NULL` : tx``}
       AND NOT COALESCE(c.is_generated, false)
       AND COALESCE(p.at, c.closed_at, ${at}::timestamptz) >= ${at}::timestamptz - make_interval(days => ${days})
       AND NOT EXISTS (SELECT 1 FROM voucher_history h
                        WHERE h.tenant_id = p.tenant_id AND h.source_kind = 'payment' AND h.source_id = p.id AND h.kind = 'adjust')
     ORDER BY COALESCE(p.at, c.closed_at) DESC NULLS LAST, p.id DESC
     LIMIT 100`
  return rows.map(r => ({ ...r, check_number: r.check_number ?? null, matches: r.matches || [] }))
}

/**
 * Vouchers with value left that expire after `at` and within `days` of it
 * (a where fragment over `vouchers v`): the Vouchers tab's expiring total and
 * filter, and Today's expiring card (P2). The report catalogue's Expiring in
 * 30 days says the same in its own SQL (it can't call this).
 */
export const expiringWithin = (tx, at, days) => tx`
  v.status IN ('active', 'frozen') AND v.balance_pence > 0
  AND v.expires_at > ${at}::timestamptz AND v.expires_at <= ${at}::timestamptz + make_interval(days => ${days})`

/**
 * What Today shows about vouchers at one venue (gift vouchers step P2;
 * services/opsToday.js's vouchers source reads it through GET
 * /api/vouchers/today). Vouchers are the group's, so the group's own matters
 * show at its home venue only (homeVenue(), the website's venue), once:
 *   expiring        vouchers active or on hold with value left that expire in
 *                   the next EXPIRING_DAYS days: those this venue sold, and
 *                   at the home venue those Head office sold too
 *   failed_emails   (home venue) voucher emails given up in the last
 *                   FAILED_EMAIL_DAYS days, on vouchers still active or on
 *                   hold, with no email sent to them since
 *   disputed        (home venue) vouchers on hold because a card payment for
 *                   them is disputed (their latest hold came from a dispute)
 *   payments        Other voucher payments taken at this venue in the last
 *                   60 days that no adjust has settled and that name one of
 *                   the group's vouchers: its number, or the last 4 of
 *                   exactly one voucher's code (shared/pos/checks.js
 *                   otherVoucherRef() keeps nothing else), with that voucher
 * Null for a venue that isn't the tenant's. Test sales are left out.
 */
export const EXPIRING_DAYS = 7
export const FAILED_EMAIL_DAYS = 30
export async function todayMatters(tx, tenantId, venueId, { at = new Date() } = {}) {
  const [venue] = await tx`SELECT id, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!venue) return null
  const home = await homeVenue(tx, tenantId)
  const isHome = home?.id === venue.id
  const since = new Date(toDate(at).getTime() - FAILED_EMAIL_DAYS * 86_400_000)
  const [expiring, failed, disputed, payments] = await Promise.all([
    tx`SELECT v.id, v.voucher_no, v.kind, v.balance_pence, v.expires_at
         FROM vouchers v
        WHERE v.tenant_id = ${tenantId} AND ${expiringWithin(tx, at, EXPIRING_DAYS)}
          AND (v.sold_venue_id = ${venue.id} ${isHome ? tx`OR v.sold_venue_id IS NULL` : tx``})
        ORDER BY v.expires_at, v.voucher_no`,
    isHome ? tx`
      SELECT e.id, e.voucher_id, v.voucher_no, e.kind, e.to_role, e.failed_at
        FROM voucher_emails e
        JOIN vouchers v ON v.id = e.voucher_id AND v.tenant_id = e.tenant_id
       WHERE e.tenant_id = ${tenantId} AND e.failed_at IS NOT NULL AND e.failed_at >= ${since}
         AND v.status IN ('active', 'frozen')
         AND NOT EXISTS (SELECT 1 FROM voucher_emails n
                          WHERE n.tenant_id = e.tenant_id AND n.voucher_id = e.voucher_id AND n.to_role = e.to_role
                            AND n.sent_at > e.failed_at)
       ORDER BY e.failed_at DESC, e.id` : [],
    isHome ? tx`
      SELECT v.id, v.voucher_no, v.balance_pence, h.created_at AS frozen_at
        FROM vouchers v
        JOIN LATERAL (SELECT x.source_kind, x.created_at FROM voucher_history x
                       WHERE x.tenant_id = v.tenant_id AND x.voucher_id = v.id AND x.kind = 'frozen'
                       ORDER BY x.created_at DESC, x.id DESC LIMIT 1) h ON true
       WHERE v.tenant_id = ${tenantId} AND v.status = 'frozen' AND h.source_kind = 'dispute'
       ORDER BY h.created_at` : [],
    otherVoucherPayments(tx, tenantId, { venueId: venue.id, at, named: true }),
  ])
  const named = payments.filter(p => p.matches.length === 1)
  const ids = named.map(p => p.matches[0])
  const nos = ids.length ? await tx`SELECT id, voucher_no FROM vouchers WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])` : []
  const noOf = new Map(nos.map(r => [r.id, r.voucher_no]))
  return {
    venue_id: venue.id, home: isHome, days: EXPIRING_DAYS,
    expiring: expiring.map(v => ({ id: v.id, voucher_no: v.voucher_no, kind: v.kind, balance_pence: v.balance_pence, expires_at: v.expires_at })),
    failed_emails: failed.map(e => ({ id: e.id, voucher_id: e.voucher_id, voucher_no: e.voucher_no, kind: e.kind, to_role: e.to_role, failed_at: e.failed_at })),
    disputed: disputed.map(v => ({ id: v.id, voucher_no: v.voucher_no, balance_pence: v.balance_pence, frozen_at: v.frozen_at })),
    payments: named.map(p => ({
      id: p.id, check_id: p.check_id, check_number: p.check_number, amount: p.amount, at: p.at,
      voucher_id: p.matches[0], voucher_no: noOf.get(p.matches[0]) || null,
    })),
  }
}

// ── Printed card batches (gift vouchers step V4, migration 328) ─────────────

/**
 * Make printed cards: the one maker of inactive cards (issueVoucher() stays
 * the only place a voucher becomes active). Each is a voucher of form card,
 * status inactive, with a new code (makeCodes(): hash, last 4, sealed copy)
 * and the next voucher number (a batch's numbers run on, one sequence
 * update), face value 0 or the batch's fixed value, nothing on it (balance
 * 0, no history: the till's sale puts the value on through
 * issueVoucher()'s activation, V6) and no rules yet (the design's are taken
 * when it is sold, rulesAtIssue()). An item card has no use on it until it
 * is sold (uses_left 0). Returns the new ids in number order.
 */
export async function makeCards(tx, tenantId, { design, batch_id, count, value_pence = null, currency = 'GBP' }) {
  await ensureSettings(tx, tenantId)
  const [{ voucher_seq: last }] = await tx`
    UPDATE voucher_settings SET voucher_seq = voucher_seq + ${count} WHERE tenant_id = ${tenantId} RETURNING voucher_seq`
  const first = Number(last) - count + 1
  const codes = await makeCodes(tx, tenantId, count)
  const rows = codes.map((c, i) => ({
    tenant_id: tenantId, voucher_no: voucherNo(first + i), design_id: design.id, batch_id, kind: design.kind, form: 'card',
    status: 'inactive', code_hash: c.hash, code_hint: c.hint, code_secret: seal(c.code),
    face_value_pence: value_pence || 0, balance_pence: 0, uses_left: design.kind === 'item' ? 0 : null, currency,
  }))
  const ids = []
  for (let i = 0; i < rows.length; i += 250) {
    const made = await tx`INSERT INTO vouchers ${tx(rows.slice(i, i + 250))} RETURNING id`
    ids.push(...made.map(r => r.id))
  }
  return ids
}

// Not sold yet: inactive, or on a till's sale not paid yet (pending, V6), so the three add up to the batch.
const batchCounts = (tx, tenantId, ids) => tx`
  SELECT batch_id,
         count(*) FILTER (WHERE status IN ('inactive', 'pending'))::int AS unsold,
         count(*) FILTER (WHERE activated_at IS NOT NULL)::int AS sold,
         count(*) FILTER (WHERE status = 'cancelled' AND activated_at IS NULL)::int AS cancelled
    FROM vouchers
   WHERE tenant_id = ${tenantId} AND batch_id = ANY(${ids}::uuid[])
   GROUP BY batch_id`

/**
 * A batch as the office sees it: never a code (its cards' last 4 only, in
 * loadBatch()). cards: how many are unsold (inactive), sold (activated at a
 * till) and cancelled before they were sold; parts: how many print files
 * its PDFs come in (BATCH_PART cards each).
 */
export function batchView(b, counts = {}) {
  return {
    id: b.id, design_id: b.design_id, design_name: b.design_name ?? null, kind: b.design_kind ?? null,
    name: b.name, count: b.count, value_pence: b.value_pence ?? null, status: b.status,
    made_by: b.made_by || null, made_at: b.made_at,
    cancelled_at: b.cancelled_at || null, cancelled_by: b.cancelled_by || null, cancel_reason: b.cancel_reason || null,
    downloads: Array.isArray(b.downloads) ? b.downloads : [],
    cards: { unsold: counts.unsold || 0, sold: counts.sold || 0, cancelled: counts.cancelled || 0 },
    parts: batchParts(b.count),
  }
}

const selectBatch = tx => tx`
  SELECT b.*, d.name AS design_name, d.kind AS design_kind
    FROM voucher_batches b
    LEFT JOIN voucher_designs d ON d.id = b.design_id AND d.tenant_id = b.tenant_id`

/** Every batch, newest first, with how many of its cards are sold. */
export async function loadBatches(tx, tenantId) {
  const rows = await tx`${selectBatch(tx)} WHERE b.tenant_id = ${tenantId} ORDER BY b.made_at DESC, b.id DESC`
  if (!rows.length) return []
  const counts = Object.fromEntries((await batchCounts(tx, tenantId, rows.map(r => r.id))).map(c => [c.batch_id, c]))
  return rows.map(r => batchView(r, counts[r.id]))
}

/** One batch row with its design's name and kind (lock: FOR UPDATE), or null. */
export async function batchRow(tx, tenantId, id, { lock = false } = {}) {
  const [row] = lock
    ? await tx`${selectBatch(tx)} WHERE b.id = ${id} AND b.tenant_id = ${tenantId} FOR UPDATE OF b`
    : await tx`${selectBatch(tx)} WHERE b.id = ${id} AND b.tenant_id = ${tenantId}`
  return row || null
}

/**
 * One batch with its cards in number order (the code's last 4 only), what
 * each print file holds (files: { part, from_no, to_no, count }) and the
 * print shop's notes on the design's scratch-off panels (panelNotes()), or
 * null.
 */
export async function loadBatch(tx, tenantId, id) {
  const b = await batchRow(tx, tenantId, id)
  if (!b) return null
  const [cards, [counts], home, design] = await Promise.all([
    tx`${selectVoucher(tx)} WHERE v.tenant_id = ${tenantId} AND v.batch_id = ${id} ORDER BY v.voucher_no, v.id`,
    batchCounts(tx, tenantId, [id]),
    homeVenue(tx, tenantId),
    loadDesign(tx, tenantId, b.design_id),
  ])
  const list = cards.map(r => listView(r, { tz: home?.timezone }))
  const files = []
  for (let part = 1; part <= batchParts(list.length); part++) {
    const p = partCards(list.length, part)
    if (p) files.push({ part, from_no: list[p.from - 1].voucher_no, to_no: list[p.to - 1].voucher_no, count: p.to - p.from + 1 })
  }
  return {
    ...batchView(b, counts), files,
    panel_notes: design ? panelNotes(design.layout).map(n => n.words) : [],
    has_back: !!design?.layout?.back,
    vouchers: list,
  }
}

/**
 * Make a batch (Manage): `count` printed cards of a design (batchProblem():
 * not retired, sold and spent at the till; a fixed value one the design
 * sells for, or none: set at the sale), each an inactive card from
 * makeCards(), in the home venue's currency. Returns loadBatch().
 */
export async function makeBatch(tx, tenantId, { design_id, name, count, value_pence = null }, by = null) {
  const design = await loadDesign(tx, tenantId, design_id, { lock: true })
  if (!design) throw httpError(404, 'Design not found')
  const designWrong = batchProblem(design)
  if (designWrong) throw httpError(422, designWrong, { code: 'design' })
  const valueWrong = batchProblem(design, { value_pence })
  if (valueWrong) throw httpError(422, valueWrong, { code: 'value_pence' })
  const home = await homeVenue(tx, tenantId)
  const [b] = await tx`
    INSERT INTO voucher_batches (tenant_id, design_id, name, count, value_pence, made_by)
    VALUES (${tenantId}, ${design.id}, ${name}, ${count}, ${value_pence}, ${by})
    RETURNING id`
  await makeCards(tx, tenantId, { design, batch_id: b.id, count, value_pence, currency: home?.currency || 'GBP' })
  return loadBatch(tx, tenantId, b.id)
}

/**
 * Cancel a batch (Manage plus owner or admin, typed CANCEL, a reason): its
 * cards not sold yet are cancelled for good (history cancel with nothing on
 * them, through addHistory(), each under its own row lock taken after the
 * batch's), so a leaked print file opens nothing; cards already sold are
 * vouchers like any other and stay. Not sold yet includes a card a till is
 * selling (pending, V6; wave 3 merge fixes): its sale is taken off first
 * (releaseIssueRow(), the till's own release) so it is cancelled with the
 * rest and never goes back on sale; one whose sale is on the check already
 * is cancelled as the office's cancel leaves a pending voucher, and the
 * check's close must refuse it (T1). The cards are locked whether inactive
 * or pending, so a sale reserved while the cancel waits for the card's lock
 * is caught too. A batch is cancelled once (409). Returns loadBatch() with
 * cancelled_cards.
 */
export async function cancelBatch(tx, tenantId, id, { reason, by = null }) {
  const b = await batchRow(tx, tenantId, id, { lock: true })
  if (!b) throw httpError(404, 'Batch not found')
  if (b.status === 'cancelled') throw httpError(409, 'This batch was cancelled already', { code: 'cancelled' })
  const cards = await tx`
    SELECT id, status FROM vouchers WHERE tenant_id = ${tenantId} AND batch_id = ${id} AND status IN ('inactive', 'pending')
     ORDER BY voucher_no, id FOR UPDATE`
  const selling = cards.filter(c => c.status === 'pending').map(c => c.id)
  if (selling.length) {
    // A card already on a till check is refused, as the office's cancel of one voucher is (cancelVoucher(), T1 review fixes).
    const [onCheck] = await tx`
      SELECT id FROM voucher_issues WHERE tenant_id = ${tenantId} AND voucher_id = ANY(${selling}::uuid[]) AND status = 'on_check' LIMIT 1`
    if (onCheck) {
      throw httpError(409, 'A card of this batch is on a till check that is being paid: take it off the check there, or cancel the batch once the check is closed', { code: 'on_check' })
    }
    // The card rows are locked; their sales next (the order every path takes: the voucher, then its issue).
    const sales = await tx`
      SELECT * FROM voucher_issues WHERE tenant_id = ${tenantId} AND voucher_id = ANY(${selling}::uuid[]) AND status = 'reserved'
       ORDER BY id FOR UPDATE`
    for (const i of sales) await releaseIssueRow(tx, tenantId, i, 'The card\'s batch was cancelled in the office', by)
  }
  const note = 'Batch ' + b.name + ' cancelled: ' + reason
  for (const c of cards) {
    await addHistory(tx, { id: c.id, tenant_id: tenantId }, {
      kind: 'cancel', source_kind: 'batch', source_id: id, created_by: by, note, status: 'cancelled',
    })
  }
  if (cards.length) {
    await tx`UPDATE vouchers SET cancel_reason = ${note}, updated_at = now() WHERE tenant_id = ${tenantId} AND id = ANY(${cards.map(c => c.id)}::uuid[])`
  }
  await tx`
    UPDATE voucher_batches SET status = 'cancelled', cancelled_at = now(), cancelled_by = ${by}, cancel_reason = ${reason}
     WHERE id = ${id} AND tenant_id = ${tenantId}`
  return { ...(await loadBatch(tx, tenantId, id)), cancelled_cards: cards.length }
}

/** A download of a batch's print file, kept on the batch: { by, at, what: pdf | sheet | csv, part }. */
export async function recordBatchDownload(tx, tenantId, id, { what, part = null, by = null }) {
  await tx`
    UPDATE voucher_batches SET downloads = downloads || ${tx.json([{ by, at: new Date().toISOString(), what, part }])}
     WHERE id = ${id} AND tenant_id = ${tenantId}`
}

// ── Holds, issues and tries: the device side (gift vouchers step V6, migration 330) ──
//
// A till or kiosk reserves a spend on a voucher (a hold) or a voucher sale (an
// issue) before it sends the event that names it; the sequencer (from T1)
// checks the event against it by ids, amounts and status (voucherProblem()
// in shared/vouchers.js) through loadForEvent(), and useForEvent() marks it
// used in the event's transaction. Locks are taken in one order everywhere:
// the voucher row FOR UPDATE first, then its holds or issues.

/** How long a reserved hold lasts before the minute job may release it (docs/VOUCHERS.md 4, 6.6). */
export const HOLD_MINUTES = { till: 120, kiosk: 30 }
/** A kiosk's hold is kept this long once its order is paid, so the order waiting in its outbox is accepted when it arrives. */
export const KEEP_HOURS = 24
/** How long a voucher sale reserved on a till check lasts before the minute job may take it off. */
export const ISSUE_MINUTES = 120
/** Wrong or unknown codes a device may try in TRIES_MINUTES; then it is locked for TRIES_MINUTES (D14, docs/VOUCHERS.md 13). */
export const DEVICE_TRIES = { kiosk: 10, terminal: 30 }
export const TRIES_MINUTES = 10
/** The one answer for a code no voucher of the tenant has and for one that isn't a code at all. */
export const WRONG_CODE = 'No gift voucher has this code: check it and try again'
export const TRIES_WORDS = 'Too many wrong codes on this device: try again in a few minutes'
const CARD_TAKEN = {
  pending: 'This card is on a check already',
  active: 'This card has been sold already', frozen: 'This card has been sold already', used: 'This card has been sold already',
  expired: 'This card has been sold already', cancelled: 'This card was cancelled',
}

/** A device's tries: its key in voucher_tries and its limit. */
export const deviceTries = d => ({ key: 'device:' + d.id, max: DEVICE_TRIES[d.kind] || DEVICE_TRIES.kiosk, minutes: TRIES_MINUTES })

/**
 * fn(tx) behind `tries` ({ key, max, minutes }: deviceTries(), and the keys
 * O1, W1 and W3 add), in the caller's transaction, the check and the count as
 * one step (V6 review fixes, D14): the key's lock first (an advisory lock to
 * the end of the transaction, so requests sent at once for one key queue here
 * in every API process and each sees every failure counted before it); while
 * the key is locked out { locked_until } and fn isn't run; fn's
 * { unknown: true } (no voucher of the tenant has the code, or it isn't a
 * code) is counted before the transaction commits, so fn returns it, never
 * throws it (a throw rolls the count back with it). Returns fn's result. The caller
 * answers 429 for locked_until and 404 (WRONG_CODE) for unknown, after the
 * transaction.
 */
export async function behindTries(tx, tenantId, tries, fn) {
  await tx`SELECT pg_advisory_xact_lock(hashtextextended(${'voucher-tries:' + tenantId + ':' + tries.key}, 0))`
  const locked = await triesLocked(tx, tenantId, tries.key)
  if (locked) return { locked_until: locked }
  const out = await fn(tx)
  if (out?.unknown) await countFailure(tx, tenantId, tries.key, tries)
  return out
}

/** When `key` is locked until (a Date), or null when it isn't locked now. Read under the key's advisory lock (behindTries(), or a caller holding it: countFailure()), except the look-up's look-tenant (see countFailure()). */
export async function triesLocked(tx, tenantId, key) {
  const [t] = await tx`SELECT locked_until FROM voucher_tries WHERE tenant_id = ${tenantId} AND key = ${key} AND locked_until > now()`
  return t?.locked_until || null
}

/**
 * Count one wrong or unknown code for `key`, in Postgres so every API process
 * counts together (D14): a new window once the last has passed or its lock
 * is over, and locked for `minutes` from the failure that reaches `max`
 * (lock_minutes when the lock is shorter than the window: the balance
 * look-up's per-tenant pause, W3). A lock ends its window: without that, a
 * lock shorter than its window started again on every failure after it (the
 * site's 15 minute pause on any typo for the rest of the hour; W3 review
 * fixes). A lock as long as its window (the devices', V6) ends with the
 * window anyway. Call it under the key's advisory lock and after
 * triesLocked()'s check: behindTries() does both (the devices'); the
 * website purchase's countAttempt() (W1) and the look-up's
 * withLookupTries() (W3) take the same lock themselves, for several keys.
 * The one key counted without it is the look-up's look-tenant, which every
 * look-up of a site shares (website steps' merge fixes, outstanding 109): the
 * row's own update counts it exactly, last in its transaction, and only the
 * look-ups past their check when its limit is reached can still get through.
 * The transaction must commit: its caller answers 404 or 429 after it.
 * { failures, locked_until }.
 */
export async function countFailure(tx, tenantId, key, { max, minutes, lock_minutes = minutes }) {
  const fresh = () => tx`(t.window_from <= now() - make_interval(mins => ${minutes}) OR COALESCE(t.locked_until <= now(), false))`
  const [t] = await tx`
    INSERT INTO voucher_tries AS t (tenant_id, key, failures, window_from, locked_until, updated_at)
    VALUES (${tenantId}, ${key}, 1, now(), CASE WHEN 1 >= ${max}::int THEN now() + make_interval(mins => ${lock_minutes}) END, now())
    ON CONFLICT (tenant_id, key) DO UPDATE SET
      failures = CASE WHEN ${fresh()} THEN 1 ELSE t.failures + 1 END,
      window_from = CASE WHEN ${fresh()} THEN now() ELSE t.window_from END,
      locked_until = CASE
        WHEN (CASE WHEN ${fresh()} THEN 1 ELSE t.failures + 1 END) >= ${max}::int
          THEN now() + make_interval(mins => ${lock_minutes})
        WHEN ${fresh()} THEN NULL
        ELSE t.locked_until END,
      updated_at = now()
    RETURNING failures, locked_until`
  return t
}

/** How long after its window started a tries row with no live lock is kept (the longest window, a code's day). */
export const TRIES_KEEP_HOURS = 24

let addressSecret = null
/**
 * A client's address as a tries key (W3 review fixes): `kind:` and an HMAC
 * of the address under a key derived from the vault's (deriveKey()), so
 * every API process makes the same key, but it can't be worked back to the
 * address by hashing every IPv4 address, as a plain sha256 can. The
 * look-up's look-ip and the website purchase's buy-ip.
 */
export function addressKey(kind, ip) {
  addressSecret ||= deriveKey('voucher-tries-address')
  return kind + ':' + crypto.createHmac('sha256', addressSecret).update(String(ip || 'unknown')).digest('hex')
}

/**
 * The minute job's (W3 review fixes): tries rows with no live lock whose
 * window started over TRIES_KEEP_HOURS ago are deleted, every tenant's
 * (system mode), so a guest's mistyped look-up leaves no lasting row. A row past
 * its window with no live lock counts from 1 again anyway (countFailure()),
 * so no limit changes. { deleted }.
 */
export async function sweepTries({ tenantId = null } = {}) {
  const only = tenantId ? systemSql`AND tenant_id = ${tenantId}` : systemSql``
  const gone = await systemSql`
    DELETE FROM voucher_tries
     WHERE window_from < now() - make_interval(hours => ${TRIES_KEEP_HOURS})
       AND (locked_until IS NULL OR locked_until <= now()) ${only}
    RETURNING tenant_id`
  return { deleted: gone.length }
}


/** The device's venue: { id, name, timezone, currency }. */
export async function deviceVenue(tx, tenantId, venueId) {
  const [v] = await tx`SELECT id, name, timezone, currency FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return { ...v, timezone: v.timezone || 'Europe/London', currency: String(v.currency || 'GBP').trim() }
}

/**
 * Gift vouchers on a till's config (T2: tillConfig()'s vouchers block,
 * docs/VOUCHERS.md 6.1 and D4), or null when vouchers are
 * off and none was ever sold: nothing to sell and nothing to take. Else
 * { on (selling allowed: vouchers switched on), tender_label (the settings'
 * name for the gift voucher tender), designs }: the designs on sale at tills
 * (product.sell.till) for this venue, in the office's order, each
 * { id, name, kind, product (normaliseProduct(): the amounts, the open
 * range, what an item voucher covers, where it is spent) }; [] while
 * vouchers are off. A voucher sold before vouchers were switched off can still be taken
 * (switching off stops new sales only), so the tender stays while any was
 * sold. No card faces or pictures: the till lists names and amounts.
 */
export async function tillVoucherConfig(tx, tenantId, venueId) {
  if (await atPracticeLocation(tenantId)) return null
  const [row] = await tx`SELECT enabled, settings FROM voucher_settings WHERE tenant_id = ${tenantId}`
  const on = !!row?.enabled
  if (!on) {
    const [sold] = await tx`SELECT 1 AS one FROM vouchers WHERE tenant_id = ${tenantId} AND activated_at IS NOT NULL LIMIT 1`
    if (!sold) return null
  }
  const settings = normaliseVoucherSettings(row?.settings || {})
  const rows = on ? await tx`
    SELECT id, name, kind, status, product FROM voucher_designs
     WHERE tenant_id = ${tenantId} AND status = 'on_sale'
     ORDER BY sort_order, created_at, id` : []
  const designs = []
  for (const r of rows) {
    // The design part of the sale's own rule (saleProblem(), reserveIssue()):
    // the sheet never offers a design the sale then refuses.
    if (saleDesignProblem(r, { channel: 'till', venue_id: venueId })) continue
    designs.push({ id: r.id, name: r.name, kind: r.kind, product: normaliseProduct(r.product, r.kind) })
  }
  return { on, tender_label: settings.tender_label, designs }
}

/** A voucher's reserved holds (lock: FOR UPDATE, after its voucher row). */
async function liveHolds(tx, tenantId, voucherId, { lock = false } = {}) {
  return lock
    ? tx`SELECT * FROM voucher_holds WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND status = 'reserved' ORDER BY id FOR UPDATE`
    : tx`SELECT * FROM voucher_holds WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND status = 'reserved' ORDER BY id`
}

const firstName = name => String(name || '').trim().split(/\s+/)[0] || null

/**
 * What a till or kiosk is told about a voucher it looked up (D15). Both get
 * the spendable facts: the code's last 4, kind, form, whether it can be spent
 * here now and why not (spendProblem() with the device's channel, venue and
 * the order type if sent, every live hold counted), what is available and,
 * for a money voucher with the order's total, what it would take off and
 * what is left after. A kiosk gets nothing more (no balance beyond that, no
 * names). A till also gets the number, design, status, balance or uses, face
 * value, expiry on the venue's calendar, where it is valid (null: every
 * venue), what an item voucher covers, the recipient's first name and, for
 * a printed card not sold yet, what it sells as (sale).
 */
export function deviceView(v, { holds = [], kind, venue, order_type_id = null, total = null, at = new Date(), design = null, venueNames = {} }) {
  const channel = kind === 'kiosk' ? 'kiosk' : 'till'
  const isItem = v.kind === 'item'
  const problem = spendProblem(v, { channel, venue_id: venue.id, currency: venue.currency, order_type_id, at, holds, tz: venue.timezone })
  const left = available(v, holds, at)
  const take = !problem && !isItem && total != null ? Math.min(left, Math.max(0, Math.round(Number(total) || 0))) : null
  const facts = {
    code_hint: v.code_hint, kind: v.kind, form: v.form, state: voucherState(v, at), can_spend: !problem, problem,
    available_pence: isItem ? null : left, uses_available: isItem ? left : null,
    take_pence: take, left_after_pence: take == null ? null : left - take,
  }
  if (kind === 'kiosk') return facts
  const rules = v.rules || {}
  let sale = null
  if (v.status === 'inactive' && v.form === 'card' && design) {
    const fixed = v.face_value_pence > 0 ? v.face_value_pence : null
    const p = design.product || {}
    const price = design.kind === 'item' ? p.amounts?.[0] ?? null : fixed
    // The design's own problem, not the amount's: an amount the till picks is checked when the sale is reserved.
    // A fixed value and the card's currency are its batch's (saleProblem() with the card), as reserveIssue() checks.
    const probe = price ?? p.amounts?.[0] ?? p.open?.min ?? null
    sale = {
      design_id: design.id, design_name: design.name, kind: design.kind, value_pence: price,
      // What an item card buys, so the sell sheet names the card's own dish.
      item: design.kind === 'item' && p.item ? { label: p.item.label || design.name || null, qty: p.item.qty || 1 } : null,
      amounts: price == null ? p.amounts || [] : [], open: price == null ? p.open || null : null,
      problem: saleProblem(design, { channel: 'till', venue_id: venue.id, currency: venue.currency, form: 'card', amount: probe, card: v }),
    }
  }
  return {
    ...facts, voucher_no: v.voucher_no, design_id: v.design_id, design_name: v.design_name ?? null, status: v.status,
    face_value_pence: v.face_value_pence, balance_pence: v.balance_pence, uses_left: v.uses_left,
    held_pence: isItem ? null : heldOn(v, holds),
    // The last day on the selling venue's calendar, as the office and the voucher show it.
    expires_at: v.expires_at || null, expires_on: v.expires_at ? localDay(v.expires_at, v.sold_venue_tz || venue.timezone) : null,
    valid_at: Array.isArray(rules.venue_ids) ? rules.venue_ids.map(id => venueNames[id]).filter(Boolean) : null,
    item: isItem && rules.item ? {
      label: rules.item.label || rules.name || null, qty: rules.item.qty, item_ids: rules.item.item_ids || [],
      section_ids: rules.item.section_ids || [], order_type_ids: rules.item.order_type_ids || [],
    } : null,
    recipient_first_name: firstName(v.recipient_name),
    sale,
  }
}

/**
 * Look a code up for a till or kiosk (POST /pos-api/vouchers/lookup):
 * deviceView(), or null when no voucher of this tenant has the code (the
 * route counts a failure; a wrong and an unknown code are answered alike).
 */
export async function lookupVoucher(tx, tenantId, { code, kind, venue, order_type_id = null, total = null, at = new Date() }) {
  const v = await findByCode(tx, tenantId, code)
  if (!v) return null
  const holds = await liveHolds(tx, tenantId, v.id)
  if (kind === 'kiosk') return deviceView(v, { holds, kind, venue, order_type_id, total, at })
  const design = v.status === 'inactive' && v.form === 'card' ? await loadDesign(tx, tenantId, v.design_id) : null
  const ids = Array.isArray(v.rules?.venue_ids) ? v.rules.venue_ids : []
  const names = ids.length
    ? Object.fromEntries((await tx`SELECT id, name FROM venues WHERE tenant_id = ${tenantId} AND id = ANY(${ids}::uuid[])`).map(r => [r.id, r.name]))
    : {}
  return deviceView(v, { holds, kind, venue, order_type_id, total, at, design, venueNames: names })
}

/**
 * A hold as a device sees it, with the label for its payment or discount
 * ("Gift voucher ...8RWC (£5.00 left)", what is left once it is spent; "Gift
 * voucher: Pad Thai for two").
 */
export function holdView(h, v = null) {
  const isItem = h.kind === 'item'
  const which = v?.code_hint ? '...' + v.code_hint : ''
  const label = !v ? null : isItem
    ? 'Gift voucher: ' + (v.rules?.item?.label || v.rules?.name || 'item voucher')
    : 'Gift voucher ' + which + ' (' + money(Math.max(0, (Number(v.balance_pence) || 0) - h.amount_pence)) + ' left)'
  return {
    id: h.id, kind: h.kind, amount: h.amount_pence, uses: h.uses, channel: h.channel, check_id: h.check_id || null,
    payment_id: h.payment_id || null, line_ids: Array.isArray(h.line_ids) ? h.line_ids : [], order_id: h.order_id || null,
    status: h.status, reserved_at: h.reserved_at, expires_at: h.expires_at, kept_at: h.kept_at || null,
    used_at: h.used_at || null, released_at: h.released_at || null, release_reason: h.release_reason || null,
    code_hint: v?.code_hint || null, label,
  }
}

/**
 * Reserve a spend on the voucher a code names (POST /pos-api/vouchers/holds;
 * O1's createOrder() with channel online). The voucher's row is locked FOR
 * UPDATE first, then its reserved holds, so two reserves (two tills, two
 * venues) never take more than it has between them. Then spendProblem() with
 * the channel, the venue, the order type and every live hold (available()
 * leaving nothing out). Money: `amount` (pence) for the payment `payment_id`.
 * Item: one use, `amount` the value taken off `line_ids`, checked by
 * itemCoverProblem() against the check's lines as the device sends them
 * (check { lines, discounts }), lines under no other live hold. A reserve sent
 * again (the reply lost) finds its hold. Returns { hold (row), voucher (row) },
 * or { unknown: true } when no voucher of the tenant has the code.
 */
export async function reserveHold(tx, tenantId, {
  code, channel, venue, check_id = null, payment_id = null, line_ids = null, amount, order_type_id = null, check = null,
  order_id = null, device_id = null, staff_id = null, expires_at = null, at = new Date(),
}) {
  const v = await findByCode(tx, tenantId, code, { lock: true })
  if (!v) return { unknown: true }
  const isItem = v.kind === 'item'
  const lines = isItem ? [...(line_ids || [])] : []
  // A money voucher pays (a payment, or an online order's part); an item voucher takes dishes off.
  if (!isItem && !payment_id && !order_id) throw httpError(422, 'This is a money voucher: take it as a payment', { code: 'kind' })
  if (isItem && !lines.length) throw httpError(422, 'This voucher is for a dish: pick the dishes it covers', { code: 'kind' })
  // A reserve sent again: the same payment (money) or the same lines (item) of this check.
  const mine = check_id ? await tx`
    SELECT * FROM voucher_holds
     WHERE tenant_id = ${tenantId} AND check_id = ${check_id} AND status <> 'released'
     ORDER BY reserved_at, id` : []
  if (!isItem && payment_id) {
    const same = mine.find(h => h.payment_id === payment_id)
    if (same) {
      if (same.voucher_id === v.id && same.amount_pence === amount && same.status === 'reserved') return { hold: same, voucher: v, again: true }
      throw httpError(409, 'This payment has a gift voucher on it already', { code: 'payment_taken' })
    }
  }
  if (isItem) {
    const same = mine.find(h => h.voucher_id === v.id && h.kind === 'item' && h.status === 'reserved'
      && h.amount_pence === amount && sameLineSet(h.line_ids, lines))
    if (same) return { hold: same, voucher: v, again: true }
    if (mine.some(h => h.kind === 'item' && (h.line_ids || []).some(id => lines.includes(id)))) {
      throw httpError(409, 'That dish has a gift voucher on it already', { code: 'lines_taken' })
    }
  }
  const holds = await liveHolds(tx, tenantId, v.id, { lock: true })
  const why = spendProblem(v, {
    channel, venue_id: venue.id, currency: venue.currency, order_type_id, at, amount: isItem ? null : amount, holds, tz: venue.timezone,
  })
  if (why) throw httpError(409, why, { code: 'voucher' })
  if (isItem) {
    const cover = itemCoverProblem(v.rules, { lines: check?.lines || [], discounts: check?.discounts || [] }, lines, amount)
    if (cover) throw httpError(422, cover, { code: 'lines' })
  }
  const minutes = HOLD_MINUTES[channel] || HOLD_MINUTES.till
  const [h] = await tx`
    INSERT INTO voucher_holds (tenant_id, voucher_id, kind, amount_pence, uses, channel, venue_id, check_id, payment_id, line_ids,
                               order_id, device_id, staff_id, expires_at)
    VALUES (${tenantId}, ${v.id}, ${v.kind}, ${amount}, ${isItem ? 1 : 0}, ${channel}, ${venue.id}, ${check_id}, ${isItem ? null : payment_id},
            ${tx.json(lines)}, ${order_id}, ${device_id}, ${staff_id},
            ${expires_at ? tx`${expires_at}::timestamptz` : tx`now() + make_interval(mins => ${minutes})`})
    RETURNING *`
  return { hold: h, voucher: v }
}

const sameLineSet = (a, b) => {
  const x = Array.isArray(a) ? a : []
  const y = Array.isArray(b) ? b : []
  return x.length === y.length && x.every(id => y.includes(id))
}

/** A hold, its voucher's row locked first, then the hold (FOR UPDATE), or null. (Also the till's settle, tillVouchers.js.) */
export async function lockHold(tx, tenantId, id) {
  if (!UUID.test(String(id || ''))) return null
  const [head] = await tx`SELECT voucher_id FROM voucher_holds WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!head) return null
  await tx`SELECT id FROM vouchers WHERE id = ${head.voucher_id} AND tenant_id = ${tenantId} FOR UPDATE`
  const [h] = await tx`SELECT * FROM voucher_holds WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
  return h || null
}

/** A voucher sale, its voucher's row locked first, then the issue (FOR UPDATE), or null. (Also the till's settle, tillVouchers.js.) */
export async function lockIssue(tx, tenantId, id) {
  if (!UUID.test(String(id || ''))) return null
  const [head] = await tx`SELECT voucher_id FROM voucher_issues WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!head) return null
  await tx`SELECT id FROM vouchers WHERE id = ${head.voucher_id} AND tenant_id = ${tenantId} FOR UPDATE`
  const [i] = await tx`SELECT * FROM voucher_issues WHERE id = ${id} AND tenant_id = ${tenantId} FOR UPDATE`
  return i || null
}

/** A voucher's reserved holds released (its row already locked): the office's cancel, freeze and new code, and an adjust they no longer fit. */
async function releaseHoldsOn(tx, tenantId, voucherId, reason) {
  return tx`
    UPDATE voucher_holds SET status = 'released', released_at = now(), release_reason = ${reason}, updated_at = now()
     WHERE tenant_id = ${tenantId} AND voucher_id = ${voucherId} AND status = 'reserved'
     RETURNING id`
}

/**
 * One reserved hold released with the reason, its voucher's row locked first
 * by the caller (lockHold()); a hold that isn't reserved (used, released) is
 * left as it is. The one release of a single hold: the device's own
 * (releaseHold()), the till's settle (tillVouchers.js), an online order's
 * settle (orderVouchers.js) and the minute job. Returns the row.
 */
export async function releaseHoldRow(tx, tenantId, h, reason) {
  if (!h || h.status !== 'reserved') return h
  const [out] = await tx`
    UPDATE voucher_holds SET status = 'released', released_at = now(), release_reason = ${reason}, updated_at = now()
     WHERE id = ${h.id} AND tenant_id = ${tenantId} AND status = 'reserved'
     RETURNING *`
  return out || h
}

/** A device's hold, or 404 when it is another device's (or another tenant's). */
async function devicesHold(tx, tenantId, id, deviceId) {
  const h = await lockHold(tx, tenantId, id)
  if (!h || (deviceId && h.device_id !== deviceId)) throw httpError(404, 'Gift voucher hold not found')
  return h
}

/**
 * Put a hold back (POST /pos-api/vouchers/holds/:holdId/release): the device
 * that reserved it, when the event was refused or the guest changed their
 * mind. Released already: as it is (a release sent twice is fine). Used: 409,
 * the payment or discount is on the check and comes off through its own event.
 */
export async function releaseHold(tx, tenantId, id, { device_id = null, reason = 'Put back' } = {}) {
  const h = await devicesHold(tx, tenantId, id, device_id)
  if (h.status === 'released') return h
  if (h.status === 'used') throw httpError(409, 'This gift voucher is on the check: take its payment or discount off instead', { code: 'used' })
  return releaseHoldRow(tx, tenantId, h, reason)
}

/**
 * Keep a hold (POST /pos-api/vouchers/holds/:holdId/keep, docs/VOUCHERS.md
 * 6.6): a kiosk's order is paid and may wait in its outbox, so its hold lasts
 * to KEEP_HOURS from when it was reserved (never longer: keeping it again
 * changes nothing). Released: 409. Used: as it is.
 */
export async function keepHold(tx, tenantId, id, { device_id = null } = {}) {
  const h = await devicesHold(tx, tenantId, id, device_id)
  if (h.status === 'released') throw httpError(409, 'This gift voucher was put back: scan it again', { code: 'released' })
  if (h.status === 'used') return h
  return keepRow(tx, tenantId, h)
}

/** A reserved hold kept to KEEP_HOURS from when it was reserved (its voucher's row locked first, lockHold()). */
async function keepRow(tx, tenantId, h) {
  const [out] = await tx`
    UPDATE voucher_holds
       SET expires_at = GREATEST(expires_at, reserved_at + make_interval(hours => ${KEEP_HOURS})),
           kept_at = COALESCE(kept_at, now()), updated_at = now()
     WHERE id = ${h.id} AND tenant_id = ${tenantId}
     RETURNING *`
  return out
}

// ── The kiosk (gift vouchers K1, docs/VOUCHERS.md 6.6) ──────────

/**
 * Whether a till's or kiosk's venue spends gift vouchers (kioskConfig()'s
 * vouchers block, shared/kiosk.js payMethods()): null while Vouchers is off
 * for the group; else { spend }, true when a money design that has been on
 * sale (on sale or retired: its vouchers still work) may be spent on the
 * channel (till | kiosk) at this venue. A voucher's own rules, copied from
 * its design when it was sold, still decide at the look-up and the hold
 * (spendProblem()).
 */
export async function deviceVouchers(tx, tenantId, venueId, channel) {
  if (await atPracticeLocation(tenantId)) return null
  const [s] = await tx`SELECT enabled FROM voucher_settings WHERE tenant_id = ${tenantId}`
  if (!s?.enabled) return null
  const rows = await tx`
    SELECT kind, product FROM voucher_designs
     WHERE tenant_id = ${tenantId} AND kind = 'money' AND status <> 'draft'`
  const spend = rows.some(r => {
    const p = normaliseProduct(r.product, r.kind)
    return !!p.spend?.[channel] && (!Array.isArray(p.venue_ids) || p.venue_ids.includes(venueId))
  })
  return { spend }
}

/** Pence a kiosk holds on gift vouchers for one of its orders (cardSvc's amount check: the card pays the rest). */
export async function kioskHeldPence(tx, tenantId, { check_id, device_id }) {
  const [r] = await tx`
    SELECT COALESCE(SUM(amount_pence), 0)::int AS pence FROM voucher_holds
     WHERE tenant_id = ${tenantId} AND check_id = ${check_id} AND device_id = ${device_id}
       AND channel = 'kiosk' AND kind = 'money' AND status = 'reserved'`
  return r?.pence || 0
}

/**
 * A kiosk's card payment for an order was approved (cardSvc.js): the gift
 * vouchers that kiosk holds for the same order are kept to KEEP_HOURS, as
 * Pay does for an order a voucher pays in full (keepHold()), so the paid
 * order isn't refused when it is sent from the kiosk's outbox later. Each
 * voucher's row is locked before its hold (lockHold()). Returns the rows kept.
 */
export async function keepKioskHolds(tx, tenantId, { check_id, device_id }) {
  if (!check_id || !device_id) return []
  const ids = await tx`
    SELECT id FROM voucher_holds
     WHERE tenant_id = ${tenantId} AND check_id = ${check_id} AND device_id = ${device_id}
       AND channel = 'kiosk' AND status = 'reserved'
     ORDER BY id`
  const out = []
  for (const { id } of ids) {
    const h = await lockHold(tx, tenantId, id)
    if (h?.status === 'reserved') out.push(await keepRow(tx, tenantId, h))
  }
  return out
}

/** A voucher sale as the till sees it: what it puts in voucher.added (docs/VOUCHERS.md 6.1). */
export function issueView(i, v, design = null) {
  return {
    // voucher_id: the voucher it sells, which voucher.added carries so a sale refund can name it (T1).
    issue_id: i.id, voucher_id: i.voucher_id, voucher_no: v?.voucher_no || null, hint: v?.code_hint || null, kind: i.kind, form: i.form,
    amount: i.amount_pence, vat_rate: i.vat_rate == null ? null : Number(i.vat_rate),
    design_id: v?.design_id || design?.id || null, name: design?.name || v?.rules?.name || null, for: firstName(v?.recipient_name),
    status: i.status, expires_at: i.expires_at, released_at: i.released_at || null, release_reason: i.release_reason || null,
  }
}


/**
 * Reserve a voucher sale on a till check (POST /pos-api/vouchers/issues,
 * docs/VOUCHERS.md 6.1). Vouchers must be on; the design on sale at the till
 * and valid at this venue, for an amount it sells for (saleProblem()); an
 * item design's VAT worked out again from the live menus (itemVat()), as
 * office issue does. Digital: a voucher made pending with its code, number
 * and the design's rules (makeVoucher()), with an email to reach its holder
 * (the recipient's, or the buyer's for themselves, D17), a send date only
 * with a recipient email, and copy_to_buyer only with the buyer's. Card: the
 * printed card the code names, taken from inactive under its row lock (its
 * batch's value if it has one, else the amount) with the design's rules and
 * an optional email for balance checks (the recipient's, as on a card).
 * Nothing activates it: the check's close does (T1). by: who sold it, as the
 * office reads it (the staff member's name, else the till's). Returns
 * issueView(), or { unknown: true } when no voucher of the tenant has a
 * card's code.
 */
export async function reserveIssue(tx, tenantId, body, { venue, device_id = null, staff_id = null, by = null, at = new Date() }) {
  const settings = await ensureSettings(tx, tenantId)
  if (!settings.enabled) throw httpError(409, 'Gift vouchers are off: switch them on in Settings first', { code: 'off' })
  const isCard = body.form === 'card'
  let card = null
  let design = null
  if (isCard) {
    card = await findByCode(tx, tenantId, body.code, { lock: true })
    if (!card) return { unknown: true }
    if (card.form !== 'card') throw httpError(409, 'This code is a voucher already sold, not a printed card: take it as a payment', { code: 'not_card' })
    if (card.status !== 'inactive') throw httpError(409, CARD_TAKEN[card.status] || 'This card can\'t be sold', { code: 'card' })
    if (body.design_id && body.design_id !== card.design_id) throw httpError(422, 'This card is of another design', { code: 'design' })
    design = await loadDesign(tx, tenantId, card.design_id)
  } else {
    design = await loadDesign(tx, tenantId, body.design_id)
  }
  if (!design) throw httpError(404, 'Design not found')
  const isItem = design.kind === 'item'
  const fixed = card && card.face_value_pence > 0 ? card.face_value_pence : null
  const amount = isItem ? design.product.amounts[0] : (body.amount ?? fixed)
  // A card keeps what its batch made it: its currency and a fixed value (saleProblem() with the card: the
  // one check of a card's value, which says "This card is for £25: sell it for that").
  const why = saleProblem(design, { channel: 'till', venue_id: venue.id, currency: venue.currency, form: isCard ? 'card' : 'digital', amount, card })
  if (why) throw httpError(422, why, { code: 'sale' })
  if (isItem) {
    const vat = await itemVat(tx, tenantId, design.product)
    if (vat.rate == null || vat.rate !== design.product.item.vat_rate) {
      throw httpError(409, itemVatText(vat) || ('The VAT of its dishes has changed since the design was saved'
        + (vat.rate == null ? '' : ' (now ' + vat.rate + '%)') + ': ask the office to save the design again'), { code: 'vat_changed' })
    }
  }
  const soldBy = by || null
  let v
  if (isCard) {
    const email = String(body.email || '').trim()
    if (email && !EMAIL_RE.test(email)) throw httpError(422, 'Enter a valid email address', { code: 'email' })
    const e = emailParts(email)
    const rules = rulesAtIssue(design, settings.settings, venue)
    // Its page link (pageToken() of its code), as makeVoucher() gives a digital voucher: an email to the
    // card's holder links its page and QR once it is active (wave 3 merge fixes).
    const token = pageToken({ tenant_id: tenantId, id: card.id, code_hash: card.code_hash })
    ;[v] = await tx`
      UPDATE vouchers
         SET status = 'pending', rules = ${tx.json(rules)}, vat_kind = ${rules.vat.kind}, vat_rate = ${rules.vat.rate},
             sold_channel = 'till', sold_venue_id = ${venue.id}, sold_check_id = ${body.check_id}, sold_by = ${soldBy},
             recipient_email_hash = ${e.hash}, recipient_email_hint = ${e.hint}, recipient_email_secret = ${e.secret},
             page_token_hash = ${tokenHash(token)}, updated_at = now()
       WHERE id = ${card.id} AND tenant_id = ${tenantId} AND status = 'inactive'
       RETURNING *`
  } else {
    const recipientEmail = String(body.recipient?.email || '').trim()
    const buyerEmail = String(body.buyer?.email || '').trim()
    if (!recipientEmail && !buyerEmail) {
      throw httpError(422, 'A voucher sent by email needs an email: the recipient\'s, or the buyer\'s if it is for them', { code: 'email' })
    }
    for (const e of [recipientEmail, buyerEmail]) if (e && !EMAIL_RE.test(e)) throw httpError(422, 'Enter a valid email address', { code: 'email' })
    if (body.deliver_on) {
      if (!recipientEmail) throw httpError(422, 'A send date is for a voucher emailed to its recipient: add their email', { code: 'deliver_on' })
      const bad = sendDateProblem(body.deliver_on, { at, tz: venue.timezone })
      if (bad) throw httpError(422, bad, { code: 'deliver_on' })
    }
    if (body.copy_to_buyer && !buyerEmail) throw httpError(422, 'Add the buyer\'s email to send them a copy', { code: 'copy_to_buyer' })
    ;({ voucher: v } = await makeVoucher(tx, tenantId, {
      design, amount_pence: amount, form: 'digital', channel: 'till', venue, sold_by: soldBy, sold_check_id: body.check_id,
      buyer: body.buyer || null, recipient: body.recipient || null, from_name: body.from_name || null, message: body.message || null,
      settings: settings.settings, deliver_on: body.deliver_on || null,
    }))
  }
  const [issue] = await tx`
    INSERT INTO voucher_issues (tenant_id, voucher_id, kind, form, amount_pence, vat_rate, venue_id, check_id, device_id, staff_id,
                                copy_to_buyer, expires_at)
    VALUES (${tenantId}, ${v.id}, ${design.kind}, ${isCard ? 'card' : 'digital'}, ${amount}, ${v.vat_rate}, ${venue.id}, ${body.check_id},
            ${device_id}, ${staff_id}, ${!isCard && !!body.copy_to_buyer}, now() + make_interval(mins => ${ISSUE_MINUTES}))
    RETURNING *`
  return issueView(issue, v, design)
}

/**
 * Take a reserved sale off (its voucher locked): a digital voucher never sold
 * is cancelled with nothing on it (history cancel of 0) and its people cleared
 * at once (no sale happened); a printed card goes back to inactive, as its
 * batch made it (no rules, no sale, no email). The issue is released with the
 * reason. Returns the issue row. (Also the till's settle, tillVouchers.js: a
 * sale taken off the check, or never put on one that closed.)
 */
export async function releaseIssueRow(tx, tenantId, i, reason, by = null) {
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${i.voucher_id} AND tenant_id = ${tenantId} FOR UPDATE`
  if (v?.form === 'card' && v.status === 'pending') {
    await tx`
      UPDATE vouchers
         SET status = 'inactive', rules = '{}'::jsonb, vat_kind = NULL, vat_rate = NULL,
             sold_channel = NULL, sold_venue_id = NULL, sold_check_id = NULL, sold_by = NULL,
             recipient_name = NULL, recipient_email_hash = NULL, recipient_email_hint = NULL, recipient_email_secret = NULL,
             page_token_hash = NULL, updated_at = now()
       WHERE id = ${v.id} AND tenant_id = ${tenantId}`
  } else if (v?.status === 'pending') {
    await addHistory(tx, v, {
      kind: 'cancel', source_kind: 'check', source_id: i.check_id, venue_id: i.venue_id, channel: 'till', created_by: by, note: reason,
      status: 'cancelled',
    })
    await clearNeverSold(tx, tenantId, v.id, reason)
  }
  const [out] = await tx`
    UPDATE voucher_issues SET status = 'released', released_at = now(), release_reason = ${reason}, updated_at = now()
     WHERE id = ${i.id} AND tenant_id = ${tenantId}
     RETURNING *`
  return out
}

/**
 * Take a reserved sale off (POST /pos-api/vouchers/issues/:issueId/release):
 * the till that reserved it, when its voucher.added was refused or staff
 * took it off before it went on the check. Released already: as it is. On
 * the check: 409 (voucher.removed takes it off, T1).
 */
export async function releaseIssue(tx, tenantId, id, { device_id = null, by = null, reason = 'Taken off the check before it was paid' } = {}) {
  const i = await lockIssue(tx, tenantId, id)
  if (!i || (device_id && i.device_id !== device_id)) throw httpError(404, 'Voucher sale not found')
  if (i.status === 'released') return issueView(i, await loadVoucher(tx, tenantId, i.voucher_id))
  if (i.status !== 'reserved') throw httpError(409, 'This voucher is on the check: take it off the check instead', { code: 'on_check' })
  const out = await releaseIssueRow(tx, tenantId, i, reason, by)
  return issueView(out, await loadVoucher(tx, tenantId, i.voucher_id))
}

/**
 * Activate a till's sale at its check's close (T1: tillVouchers.js
 * settleVoucherCheck(), docs/VOUCHERS.md 6.1), under the voucher's row lock
 * (lockIssue()). An issue on the check whose voucher is still pending: a
 * printed card takes what it was sold for as its face value (a batch's fixed
 * value is that already, saleProblem()); activateVoucher() with source
 * { kind: 'check', id }, channel till, the selling venue, at `at` (when the
 * close reached the cloud); the buyer's loyalty account (buyerAccountId, the
 * member on the check: a loyalty_members row of this tenant); a digital
 * voucher's emails: the recipient's at its send time, and the buyer's when
 * it is for them (no recipient email) or they asked for a copy. A card works
 * at once and is emailed nothing. The issue is done. A voucher no longer
 * pending (the office cancelled it meanwhile) isn't activated: the issue is
 * done with nothing on it. Done or released already: as it is. Returns
 * { issue, voucher, activated } or null when there is no such issue.
 */
export async function activateIssue(tx, tenantId, issueId, { venue, at = new Date(), buyerAccountId = null }) {
  const i = await lockIssue(tx, tenantId, issueId)
  if (!i) return null
  if (i.status === 'done' || i.status === 'released') return { issue: i, voucher: null, activated: false }
  const [v] = await tx`SELECT * FROM vouchers WHERE id = ${i.voucher_id} AND tenant_id = ${tenantId}`
  let voucher = v || null
  const activated = v?.status === 'pending'
  if (activated) {
    if (v.form === 'card' && v.face_value_pence !== i.amount_pence) {
      await tx`UPDATE vouchers SET face_value_pence = ${i.amount_pence}, updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
    }
    voucher = await activateVoucher(tx, tenantId, v.id, {
      source: { kind: 'check', id: i.check_id }, channel: 'till', venue, by: v.sold_by || null, at,
    })
    if (buyerAccountId && UUID.test(String(buyerAccountId))) {
      ;[voucher] = await tx`
        UPDATE vouchers
           SET buyer_account_id = (SELECT m.id FROM loyalty_members m WHERE m.id = ${buyerAccountId} AND m.tenant_id = ${tenantId}),
               updated_at = now()
         WHERE id = ${v.id} AND tenant_id = ${tenantId}
         RETURNING *`
    }
    if (v.form !== 'card') {
      if (voucher.recipient_email_secret) await queueEmail(tx, voucher, { kind: 'recipient', due_at: voucher.deliver_at, by: v.sold_by || null, at })
      if (!voucher.recipient_email_secret || i.copy_to_buyer) await queueEmail(tx, voucher, { kind: 'buyer', by: v.sold_by || null, at })
    }
  }
  const [out] = await tx`
    UPDATE voucher_issues SET status = 'done', done_at = now(), updated_at = now()
     WHERE id = ${i.id} AND tenant_id = ${tenantId}
     RETURNING *`
  return { issue: out, voucher, activated }
}

// ── The sequencer's store (T1 wires these into posSvc.js) ───────────────────

/**
 * What voucherProblem() judges for a need (voucherNeed()), in the event's
 * transaction, the voucher rows locked first (FOR UPDATE), then the hold or
 * issue: a voucher_holds row (line_ids an array), a voucher_issues row with
 * its voucher's design_id, or for a sale refund { vouchers: [...] } with
 * each voucher's reserved holds counted (live_holds) and the event that
 * cancelled it by a refund (refund_event_id). Filtered by the tenant; an id
 * that isn't a uuid finds nothing (null).
 */
export async function loadForEvent(tx, tenantId, need) {
  if (!need) return null
  if (need.kind === 'hold') {
    const h = await lockHold(tx, tenantId, need.id)
    return h ? { ...h, line_ids: Array.isArray(h.line_ids) ? h.line_ids : [] } : null
  }
  if (need.kind === 'issue') {
    const i = await lockIssue(tx, tenantId, need.id)
    if (!i) return null
    const [v] = await tx`SELECT design_id FROM vouchers WHERE id = ${i.voucher_id} AND tenant_id = ${tenantId}`
    return { ...i, design_id: v?.design_id || null }
  }
  if (need.kind === 'sale_refund') {
    const ids = [...new Set((need.voucher_ids || []).filter(id => UUID.test(String(id))))].sort()
    if (!ids.length) return { vouchers: [] }
    const vouchers = await tx`
      SELECT v.id, v.status, v.kind, v.form, v.face_value_pence, v.balance_pence, v.uses_left, v.sold_check_id, v.code_hint, v.voucher_no,
             (SELECT count(*)::int FROM voucher_holds h WHERE h.tenant_id = v.tenant_id AND h.voucher_id = v.id AND h.status = 'reserved') AS live_holds,
             (SELECT x.source_id FROM voucher_history x
               WHERE x.tenant_id = v.tenant_id AND x.voucher_id = v.id AND x.kind = 'cancel' AND x.source_kind = 'refund' LIMIT 1) AS refund_event_id
        FROM vouchers v
       WHERE v.tenant_id = ${tenantId} AND v.id = ANY(${ids}::uuid[])
       ORDER BY v.id
         FOR UPDATE OF v`
    return { vouchers: [...vouchers] }
  }
  return null
}

/**
 * The need of an event the sequencer accepted, used in its transaction (after
 * saveChecks): a hold becomes used by the event (history redeem: money its
 * amount, an item voucher its whole face and its use; source hold, once), an
 * issue goes on the check, a sale refund cancels its vouchers (history
 * cancel of what is left, source refund, the event's id). Done already by
 * this event: nothing again.
 */
export async function useForEvent(tx, tenantId, need, event) {
  const by = await eventBy(tx, tenantId, event)
  if (need.kind === 'hold') {
    const h = await lockHold(tx, tenantId, need.id)
    // Used by this event already (sent again), or not reserved (voucherProblem() refused it): nothing to do.
    if (!h || h.status !== 'reserved') return
    await tx`
      UPDATE voucher_holds SET status = 'used', used_event_id = ${event.id}, used_at = now(), updated_at = now()
       WHERE id = ${h.id} AND tenant_id = ${tenantId}`
    const [v] = await tx`SELECT * FROM vouchers WHERE id = ${h.voucher_id} AND tenant_id = ${tenantId}`
    const isItem = h.kind === 'item'
    await addHistory(tx, v, {
      kind: 'redeem', amount_pence: isItem ? -v.face_value_pence : -h.amount_pence, uses: isItem ? -1 : 0,
      source_kind: 'hold', source_id: h.id, venue_id: h.venue_id, channel: h.channel, created_by: by,
    })
    return
  }
  if (need.kind === 'issue') {
    await lockIssue(tx, tenantId, need.id)
    await tx`
      UPDATE voucher_issues SET status = 'on_check', event_id = ${event.id}, updated_at = now()
       WHERE id = ${need.id} AND tenant_id = ${tenantId} AND status = 'reserved'`
    return
  }
  if (need.kind === 'sale_refund') {
    const { vouchers } = await loadForEvent(tx, tenantId, need)
    for (const x of vouchers) {
      if (x.status === 'cancelled') continue
      const [v] = await tx`SELECT * FROM vouchers WHERE id = ${x.id} AND tenant_id = ${tenantId}`
      await addHistory(tx, v, {
        kind: 'cancel', amount_pence: -v.balance_pence, uses: v.uses_left == null ? 0 : -v.uses_left,
        source_kind: 'refund', source_id: event.id, venue_id: event.venue_id || null, channel: 'till', created_by: by,
        note: 'Refunded on the check', status: 'cancelled',
      })
      await tx`UPDATE vouchers SET cancel_reason = 'Refunded on the check', updated_at = now() WHERE id = ${v.id} AND tenant_id = ${tenantId}`
    }
  }
}

/** Who an event's change is recorded under, as the office reads it: its staff member's name, else its device's. */
async function eventBy(tx, tenantId, event) {
  if (event.staff_id && UUID.test(String(event.staff_id))) {
    const [s] = await tx`SELECT name FROM cash_staff WHERE id = ${event.staff_id} AND tenant_id = ${tenantId}`
    if (s) return s.name
  }
  if (event.device_id && UUID.test(String(event.device_id))) {
    const [d] = await tx`SELECT name FROM pos_devices WHERE id = ${event.device_id} AND tenant_id = ${tenantId}`
    if (d) return d.name
  }
  return null
}

// ── The minute job's part (api/src/jobs/vouchers.js) ────────────────────────

/**
 * Whether a hold is named where the cloud can see it (the sweep leaves it
 * then): its online order is there, or its check is there with a payment or
 * a discount naming it (voided or not: settle deals with those). Read under
 * the hold's lock, after the sequencer's transaction that names it.
 */
async function holdNamed(tx, tenantId, h) {
  const ref = tx.json([{ voucher_hold_id: h.id }])
  const [named] = await tx`
    SELECT 1 FROM pos_checks c
     WHERE c.tenant_id = ${tenantId} AND c.id = ${h.check_id}
       AND (c.state->'payments' @> ${ref} OR c.state->'discounts' @> ${ref})
    UNION ALL SELECT 1 FROM orders o WHERE o.tenant_id = ${tenantId} AND o.id = ${h.order_id}
    LIMIT 1`
  return !!named
}

/**
 * Release what has run out and expire vouchers past their date, in system
 * mode (filtered by the tenant found; tenantId narrows it, the tests' way in)
 * at `at` (now). Each row is acted on in its tenant's transaction under the
 * voucher's row lock and looked at again there, so two runs never do it
 * twice:
 *   - reserved holds past expires_at that no cloud check or order names:
 *     their order (order_id) isn't there, and their check (check_id) never
 *     reached the cloud or names no payment or discount with the hold
 *     (holdNamed()). A till that reserved one and lost the reply, or left it
 *     after a refusal, can't hold the voucher's money on an open check past
 *     its time (2 hours on a till). A hold the check names waits for the
 *     check's close (T1's settle), judged by status (D28);
 *   - reserved sales (issues) past expires_at whose check never reached the
 *     cloud or has no voucher sold with the issue, taken off
 *     (releaseIssueRow());
 *   - active vouchers past expires_at with no reserved hold: history expire
 *     of what is left (breakage), source expiry. A voucher with a live hold
 *     waits until it is used or released.
 * Returns { holds, issues, expired }.
 */
export async function sweepVouchers({ tenantId = null, at = null, log = null, limit = 200 } = {}) {
  const now = at ? new Date(at) : new Date()
  const only = tenantId ? systemSql`AND x.tenant_id = ${tenantId}` : systemSql``
  const out = { holds: 0, issues: 0, expired: 0 }
  const lateHolds = await systemSql`
    SELECT x.id, x.tenant_id FROM voucher_holds x
     WHERE x.status = 'reserved' AND x.expires_at <= ${now} ${only}
       AND NOT EXISTS (SELECT 1 FROM pos_checks c WHERE c.tenant_id = x.tenant_id AND c.id = x.check_id
                         AND (c.state->'payments' @> jsonb_build_array(jsonb_build_object('voucher_hold_id', x.id::text))
                           OR c.state->'discounts' @> jsonb_build_array(jsonb_build_object('voucher_hold_id', x.id::text))))
       AND NOT EXISTS (SELECT 1 FROM orders o WHERE o.tenant_id = x.tenant_id AND o.id = x.order_id)
     ORDER BY x.expires_at, x.id
     LIMIT ${limit}`
  for (const r of lateHolds) {
    try {
      const done = await withTenant(r.tenant_id, async tx => {
        const h = await lockHold(tx, r.tenant_id, r.id)
        if (!h || h.status !== 'reserved' || new Date(h.expires_at) > now) return false
        if (await holdNamed(tx, r.tenant_id, h)) return false
        await releaseHoldRow(tx, r.tenant_id, h, 'Not used in time')
        return true
      })
      if (done) out.holds++
    } catch (err) {
      log?.warn({ err: err?.message, hold: r.id }, 'Gift voucher hold not released')
    }
  }
  const lateIssues = await systemSql`
    SELECT x.id, x.tenant_id FROM voucher_issues x
     WHERE x.status = 'reserved' AND x.expires_at <= ${now} ${only}
       AND NOT EXISTS (SELECT 1 FROM pos_checks c WHERE c.tenant_id = x.tenant_id AND c.id = x.check_id
                         AND c.state->'vouchers' @> jsonb_build_array(jsonb_build_object('id', x.id::text)))
     ORDER BY x.expires_at, x.id
     LIMIT ${limit}`
  for (const r of lateIssues) {
    try {
      const done = await withTenant(r.tenant_id, async tx => {
        const i = await lockIssue(tx, r.tenant_id, r.id)
        if (!i || i.status !== 'reserved' || new Date(i.expires_at) > now) return false
        const [named] = await tx`
          SELECT 1 FROM pos_checks c WHERE c.tenant_id = ${r.tenant_id} AND c.id = ${i.check_id}
             AND c.state->'vouchers' @> ${tx.json([{ id: i.id }])}`
        if (named) return false
        await releaseIssueRow(tx, r.tenant_id, i, 'Not on a check in time')
        return true
      })
      if (done) out.issues++
    } catch (err) {
      log?.warn({ err: err?.message, issue: r.id }, 'Gift voucher sale not taken off')
    }
  }
  const ended = await systemSql`
    SELECT x.id, x.tenant_id FROM vouchers x
     WHERE x.status = 'active' AND x.expires_at <= ${now} ${only}
       AND NOT EXISTS (SELECT 1 FROM voucher_holds h WHERE h.tenant_id = x.tenant_id AND h.voucher_id = x.id AND h.status = 'reserved')
     ORDER BY x.expires_at, x.id
     LIMIT ${limit}`
  for (const r of ended) {
    try {
      const done = await withTenant(r.tenant_id, async tx => {
        const [v] = await tx`SELECT * FROM vouchers WHERE id = ${r.id} AND tenant_id = ${r.tenant_id} FOR UPDATE`
        if (!v || v.status !== 'active' || !v.expires_at || new Date(v.expires_at) > now) return false
        if ((await liveHolds(tx, r.tenant_id, v.id)).length) return false
        await addHistory(tx, v, {
          kind: 'expire', amount_pence: -v.balance_pence, uses: v.uses_left == null ? 0 : -v.uses_left,
          source_kind: 'expiry', status: 'expired',
        })
        return true
      })
      if (done) out.expired++
    } catch (err) {
      log?.warn({ err: err?.message, voucher: r.id }, 'Gift voucher not expired')
    }
  }
  return out
}
