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
//                                       a reply address that isn't one is refused
//                                       (422 reply_to); guest accounts follow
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
//                                       logo, brandColours(), the site's fonts, the terms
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
// Every query filters tenant_id itself.

import crypto from 'node:crypto'
import { httpError } from '../middleware/error.js'
import {
  normaliseVoucherSettings, voucherSettingsProblems, normaliseProduct, productProblems, codeFrom, normaliseCode, codeHint, voucherNo,
  KINDS, DESIGN_STATUSES,
} from '../../../shared/vouchers.js'
import { normaliseVoucherLayout, layoutProblems, layoutPictures, mapPictures, layoutForKind, isCardFont } from '../../../shared/voucherLayout.js'
import { posTax } from '../../../shared/pos/pricing.js'
import { streamMenus, streamTypes } from '../../../shared/pos/streams.js'
import { loadTaxRates, loadOrderTypes, loadStreams, ensureTaxDefaults } from './taxSvc.js'
import { tillMenuData } from './posSvc.js'
import { setAccountsOpen, ensureProgramme } from './loyaltySvc.js'
import { brandColours } from './themeColours.js'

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
  // A value the cleaning would drop (a reply address that isn't one) is
  // refused in words, never stored empty while the office sees Saved.
  const problems = voucherSettingsProblems(settings)
  if (problems.length) throw httpError(422, problems[0], { code: 'reply_to', problems })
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

/**
 * A design from a request, cleaned and checked: name, kind, status, product
 * (normaliseProduct(), ids the tenant's, an item design's VAT worked out and
 * stored, never typed) and layout (the card: refused by layoutProblems()
 * when a block is outside the card or not whole grid cells, or names
 * something the card doesn't have, as the designer clamps on the same grid;
 * its pictures the tenant's own; stored normalised). fromKind is the kind it
 * had: on a kind change the card's headline block follows the kind
 * (layoutForKind(): the standard money card becomes the standard item card,
 * a designed card's Value block becomes What it buys, and back). Throws 422
 * with the first problem.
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
  const card = fromKind && fromKind !== body.kind
    ? layoutForKind(body.layout, fromKind, body.kind)
    : normaliseVoucherLayout(body.layout, body.kind)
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

/**
 * A new code: 15 random characters (75 bits) and the check character, made
 * again when it is digits only (never made, so a barcode can't pass for one)
 * or its hash is already one of the tenant's. Returns { code, hash, hint }:
 * the caller stores the hash, the hint and seal(code).
 */
export async function newCode(tx, tenantId) {
  for (let i = 0; i < 8; i++) {
    const code = codeFrom([...crypto.randomBytes(15)].map(b => b & 31))
    if (!normaliseCode(code)) continue
    const hash = codeHash(code)
    const [taken] = await tx`SELECT 1 FROM vouchers WHERE tenant_id = ${tenantId} AND code_hash = ${hash}`
    if (!taken) return { code, hash, hint: codeHint(code) }
  }
  throw httpError(500, 'Could not make a voucher code')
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
 * What the card designer's "Use the brand" and its samples take: the group's
 * name and logo (Brand & theme, tenant_site), its brand colours
 * (brandColours(), with the defaults), the website's heading and text fonts
 * when the card can load them (shared/fonts.js; else null) and the terms a
 * design without its own shows.
 */
export async function brand(tx, tenantId) {
  const [[row], colours, settings] = await Promise.all([
    tx`SELECT t.name AS tenant_name, ts.brand_name, ts.site_name, ts.logo_url,
              ts.theme->'typography'->>'heading_font' AS heading_font,
              ts.theme->'typography'->>'body_font' AS body_font
         FROM tenants t LEFT JOIN tenant_site ts ON ts.tenant_id = t.id
        WHERE t.id = ${tenantId}`,
    brandColours(tx, tenantId),
    ensureSettings(tx, tenantId),
  ])
  const font = f => (isCardFont(f) ? f : null)
  return {
    name: row?.brand_name || row?.site_name || row?.tenant_name || '',
    logo_url: row?.logo_url || null,
    colours,
    fonts: { heading: font(row?.heading_font), body: font(row?.body_font) },
    terms: settings.settings.terms_text,
  }
}

/** Whether guest accounts are open now (the programme on, or Vouchers' accounts_open). */
export async function accountsState(tx, tenantId) {
  const p = await ensureProgramme(tx, tenantId)
  return { programme_on: !!p.enabled, accounts_open: !!p.accounts_open }
}
