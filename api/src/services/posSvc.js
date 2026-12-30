// src/services/posSvc.js
//
// The till (POS), cloud side. docs/POS.md has the design.
//
//   tillConfig()      everything a till needs to work offline (menus, option
//                     groups, meal deals, tables, staff with PIN hashes,
//                     revenue streams, order types, tax rates, courses,
//                     printers, promotions)
//   sequencer()       shared/pos/sequencer.js over Postgres: the cloud puts a
//                     venue's events in order until the venue hub takes over
//   loadDayChecks()   checks a trading day's figures are made from
//   fillReconFromDay() the Z report into Cash Recon (services/reconFill.js)
//   pairing codes, device secrets, PIN hashing
//
// Every query filters tenant_id itself (RLS alone isn't enough here).

import crypto from 'node:crypto'
import { showsInKitchen } from '../../../shared/catalogue.js'
import { withTenant, withSystem } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { loadMenuVersions } from './menuReleases.js'
import { loadOrderFlows, withLookFor } from './orderFlowSvc.js'
import { brandColours } from './themeColours.js'
import { channelMenuTimes } from './menuTimesSvc.js'
import { venuePromotions, publicPromotion } from './promoSvc.js'
import { fillReconDay, reconFields } from './reconFill.js'
import { createSequencer } from '../../../shared/pos/sequencer.js'
import { checkTotals, isActiveLine, lineGross } from '../../../shared/pos/pricing.js'
import { variantRules, itemChoices, isPriced } from '../../../shared/orderPricing.js'
import { dayFigures, checkBreakdowns, CHECK_BREAKDOWNS_V } from '../../../shared/pos/reports.js'
import { normalisePermissions, normaliseApprovals, DEFAULT_POS_ROLES } from '../../../shared/pos/permissions.js'
import { normaliseDiscount } from '../../../shared/pos/discounts.js'
import { normaliseCharge } from '../../../shared/pos/charges.js'
import { VENUE_TENDERS, GIFT_VOUCHER, withoutVoucherCode, displayStaff } from '../../../shared/pos/checks.js'
import { printJobKey } from '../../../shared/pos/printing.js'
import { joinedTables } from '../../../shared/pos/tables.js'
import { STALE_HOURS } from '../../../shared/pos/kitchen.js'
import { pullTimes } from '../../../shared/pos/pullTimes.js'
import { kioskStaff } from '../../../shared/kiosk.js'
import { storedOps } from '../../../shared/pos/ticketGraphics.js'
import { venueNow } from '../../../shared/promotions.js'
import { soldOutRows } from './soldOut.js'
import { loadKitchenConfig, flowState, keepDishTimes, DISH_TIMES_V } from './kitchenSvc.js'
import { ensureTaxDefaults, loadTaxRates, loadOrderTypes, loadStreams, taxForVenue } from './taxSvc.js'
import { printLayouts } from './printDesignSvc.js'
import { venueTillLayouts } from './tillLayoutSvc.js'
import { hubRelease } from './hubRelease.js'
import { deviceLoyalty } from './loyaltySvc.js'
import { loadForEvent as loadVoucherForEvent, useForEvent as useVoucherForEvent, tillVoucherConfig } from './voucherSvc.js'

export const DEFAULT_COURSES = [
  { name: 'Drinks', short_name: 'DR', hold_by_default: false },
  { name: 'Starters', short_name: 'ST', hold_by_default: false },
  { name: 'Mains', short_name: 'MN', hold_by_default: true },
  { name: 'Desserts', short_name: 'DS', hold_by_default: true },
]

/** Till roles and courses for a new tenant (existing tenants got them from migration 156). */
export async function seedPosDefaults(tx, tenantId) {
  const [{ roles }] = await tx`SELECT count(*)::int AS roles FROM pos_roles WHERE tenant_id = ${tenantId}`
  if (!roles) {
    for (const [i, r] of DEFAULT_POS_ROLES.entries()) {
      await tx`INSERT INTO pos_roles (tenant_id, name, permissions, sort_order) VALUES (${tenantId}, ${r.name}, ${tx.json(normalisePermissions(r.permissions))}, ${i})`
    }
  }
  const [{ courses }] = await tx`SELECT count(*)::int AS courses FROM pos_courses WHERE tenant_id = ${tenantId}`
  if (!courses) {
    for (const [i, c] of DEFAULT_COURSES.entries()) {
      await tx`INSERT INTO pos_courses (tenant_id, name, short_name, hold_by_default, sort_order) VALUES (${tenantId}, ${c.name}, ${c.short_name}, ${c.hold_by_default}, ${i})`
    }
  }
}

// ── Secrets ──────────────────────────────────────────────────────

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'

export const sha256 = s => crypto.createHash('sha256').update(String(s)).digest('hex')

/** A one-time hand-over code: 8 characters, shown as ABCD-EFGH. */
function newPairingCode() {
  const bytes = crypto.randomBytes(8)
  let out = ''
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length]
  return out.slice(0, 4) + '-' + out.slice(4)
}

export const normaliseCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '')

export function newDeviceSecret() {
  return crypto.randomBytes(32).toString('base64url')
}

/**
 * A one-time code (10 minutes) a device hands to its own address when it
 * moves there (POST /pos-api/move); the app at the new address types it in
 * by itself (POST /pos-api/pair). Nobody types these: people set devices up
 * by the code the device shows (POST /api/pos/venues/:id/link).
 */
export async function openPairing(tx, tenantId, deviceId, minutes = 10) {
  for (let i = 0; i < 5; i++) {
    const code = newPairingCode()
    const hash = sha256(normaliseCode(code))
    const [clash] = await tx`SELECT 1 FROM pos_devices WHERE pairing_code_hash = ${hash}`
    if (clash) continue
    await tx`
      UPDATE pos_devices
         SET pairing_code_hash = ${hash}, pairing_expires_at = now() + make_interval(mins => ${minutes})
       WHERE id = ${deviceId} AND tenant_id = ${tenantId}`
    return code
  }
  throw httpError(500, 'Could not make a pairing code: try again')
}

// ── Settings ─────────────────────────────────────────────────────

// The venue's own tenders: the tracked ones (a gift voucher, T1) aren't switched on or labelled here (D4).
const DEFAULT_TENDERS = VENUE_TENDERS.map(t => ({ key: t.key, label: t.label, enabled: ['cash', 'card_external', 'card_integrated'].includes(t.key) }))

/** The venue's till settings, created with defaults the first time. */
export async function ensureSettings(tx, tenantId, venueId) {
  await tx`
    INSERT INTO pos_settings (venue_id, tenant_id, tenders)
    VALUES (${venueId}, ${tenantId}, ${tx.json(DEFAULT_TENDERS)})
    ON CONFLICT (venue_id) DO NOTHING
  `
  const [s] = await tx`SELECT * FROM pos_settings WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
  return s
}

/**
 * The company's discounts the till offers by name (migration 225,
 * shared/pos/discounts.js), in their order. They go to the tills, the
 * sequencer and the venue hub inside the venue's settings
 * (settings.discounts), so the check rules judge them alike everywhere.
 */
export async function loadDiscounts(tx, tenantId) {
  const rows = await tx`
    SELECT id, name, kind, value::float8 AS value, scope, needs_manager, sort_order
      FROM pos_discounts WHERE tenant_id = ${tenantId} ORDER BY sort_order, name, id`
  return rows.map(normaliseDiscount).filter(Boolean)
}

/**
 * The company's charges (migration 231, shared/pos/charges.js), in their
 * order. With a venue, each says where it is on there: where = [{ stream,
 * type }], the location's matrix of revenue streams by order types
 * (pos_charge_rules). They go to the tills, the sequencer and the venue hub
 * inside the venue's settings (settings.charges): the till puts them on
 * checks, the check rules judge a charge added from the list against them.
 */
export async function loadCharges(tx, tenantId, venueId = null) {
  const [rows, rules] = await Promise.all([
    tx`SELECT id, name, kind, value::float8 AS value, optional, min_covers, tax_rate_id, basis, per, item_ids, section_ids
         FROM pos_charges WHERE tenant_id = ${tenantId} ORDER BY sort_order, name, id`,
    venueId
      ? tx`SELECT charge_id, revenue_stream_id, order_type_id FROM pos_charge_rules
             WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY revenue_stream_id, order_type_id`
      : [],
  ])
  return rows.map(r => normaliseCharge({
    ...r,
    ...(venueId ? { where: rules.filter(x => x.charge_id === r.id).map(x => ({ stream: x.revenue_stream_id, type: x.order_type_id })) } : {}),
  })).filter(Boolean)
}

export function settingsView(s) {
  const tenders = VENUE_TENDERS.map(t => {
    const saved = (s.tenders || []).find(x => x.key === t.key)
    return { key: t.key, label: saved?.label || t.label, enabled: saved ? !!saved.enabled : ['cash', 'card_external', 'card_integrated'].includes(t.key) }
  })
  return {
    day_starts_at: s.day_starts_at,
    vat_number: s.vat_number, receipt_name: s.receipt_name, receipt_address: s.receipt_address || [],
    tenders, tips_enabled: s.tips_enabled,
    auto_logout_secs: s.auto_logout_secs,
    // Migration 224: what needs a manager. (The receipt when a check is paid
    // and the order prompt are the revenue stream's since migration 296.)
    approvals: normaliseApprovals(s.approvals),
    // Migration 228: the till layout the venue's tills use (null = the standard screen).
    till_layout_id: s.till_layout_id || null,
    // Migration 246: the layout tills draw on a phone-sized screen (null = the built-in phone screen).
    phone_layout_id: s.phone_layout_id || null,
    recon_map: s.recon_map || {}, recon_auto_fill: s.recon_auto_fill,
    kds_online_orders: s.kds_online_orders ?? true, kds_online_ready: s.kds_online_ready ?? true,
    kds_gloriafood: !!s.kds_gloriafood, kds_gloriafood_types: s.kds_gloriafood_types || {},
    kds_gloriafood_lead_mins: s.kds_gloriafood_lead_mins ?? 20,
    pull: pullTimes(s),
    hub_first: s.hub_first !== false,
  }
}

export async function ownVenue(tx, tenantId, venueId) {
  const [v] = await tx`SELECT id, tenant_id, name, timezone FROM venues WHERE id = ${venueId} AND tenant_id = ${tenantId}`
  if (!v) throw httpError(404, 'Venue not found')
  return v
}

// ── Staff ────────────────────────────────────────────────────────

/** Active staff of a venue with their till permissions. `signIn` leaves out
 *  people past their last working day (cash_staff.left_on, migration 164), so
 *  the till's sign-in list drops them; the sequencer still knows them, so
 *  orders taken on their last day and synced later aren't refused. */
export async function loadTillStaff(tx, tenantId, venueId, { signIn = false } = {}) {
  const rows = await tx`
    SELECT s.id, s.name, s.is_active, s.pos_pin_hash, s.pos_role_id, r.name AS role_name, r.permissions
      FROM cash_staff s
      LEFT JOIN pos_roles r ON r.id = s.pos_role_id AND r.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${tenantId} AND s.venue_id = ${venueId} AND s.is_active = true
       AND (${!signIn} OR s.left_on IS NULL OR s.left_on >= CURRENT_DATE)
     ORDER BY s.sort_order, s.name
  `
  return rows.map(r => ({
    id: r.id, name: r.name, is_active: r.is_active, pin_hash: r.pos_pin_hash || null,
    role_id: r.pos_role_id, role_name: r.role_name || null, permissions: normalisePermissions(r.permissions || {}),
  }))
}

// ── Till config ──────────────────────────────────────────────────

/**
 * The menus a venue's till shows, live versions (migration 165): those its
 * revenue streams name, else every menu shown to guests that it can use.
 * version 'draft' is only for kiosk previews (the menu with changes not
 * published yet); tills and kiosks always get 'live'. releaseIds is only for
 * a kiosk visit played back: those releases, whatever the streams name now.
 */
export async function tillMenus(tx, tenantId, venueId, streams, version = 'live', releaseIds = null) {
  if (releaseIds) return loadMenuVersions(tx, tenantId, { releaseIds })
  const named = [...new Set(streams.flatMap(r => r.menu_ids || []))]
  return named.length
    ? loadMenuVersions(tx, tenantId, { menuIds: named, venueId, version })
    : loadMenuVersions(tx, tenantId, { venueId, publishedOnly: true, version })
}

/**
 * The menus of these revenue streams as a till or kiosk carries them:
 * { menus: [{ id, name, sections: [{ id, title, ..., item_ids }] }], items: { id: item },
 *   section_items, dietary }. Sections hidden everywhere stay off. Every
 * dish carries its menu's option display settings (no price on £0 options,
 * unpriced options left out: variant_rules, read by posChoices() as online
 * ordering reads them), so tills and kiosks show the options the menu does.
 * `guest` (a kiosk, services/kioskSvc.js): sections hidden on the website
 * stay off too, and dishes carry what guests see (photo, calories, featured).
 * keepIds (a Set, guests only): dishes of those hidden sections that stay
 * known in items all the same, never on the menu (what the kiosk's order
 * flows put on by themselves, migration 236: a paper bag kept off the
 * website), each with hidden_menu_ids (the menus they are in there).
 * pictureIds (a Set, tills): dishes that carry their photo all the same
 * (the dishes the till's order flow prompts offer, which can show them).
 * Tax settings travel with each dish (dish, section, menu), trimmed to this
 * venue; the till works the rate out per check (shared/tax.js), since the
 * order type and revenue stream decide it.
 * releaseIds (a kiosk visit played back): exactly those menu releases; pass
 * no channel with them, or a menu switched off there since is left out.
 * With guest each menu says which release it was read from (release_id).
 */
export async function tillMenuData(tx, tenantId, venueId, streams, { guest = false, allStreams = streams, version = 'live', channel = null, keepIds = null, pictureIds = null, releaseIds = null } = {}) {
  const menus = []
  const items = {}
  const hiddenMenus = {}
  let dietary = []
  const streamIds = new Set(allStreams.map(r => r.id))
  // Menu times (migration 230, shared/menuTimes.js): with a channel ('till',
  // 'kiosk') each menu carries its times there (null = any time) and a menu
  // that is off there is left out.
  const times = channel ? await channelMenuTimes(tx, tenantId, venueId, channel) : {}
  for (const full of await tillMenus(tx, tenantId, venueId, streams, version, releaseIds)) {
    if (times[full.id] === false) continue
    const menuTax = taxForVenue(full.tax, venueId, streamIds)
    const rules = variantRules(full)
    dietary = full.dietary_tags || dietary
    const sections = []
    for (const s of full.sections || []) {
      const visibility = s.visibility || 'show'
      if (visibility === 'hidden') continue
      const sectionTax = taxForVenue(s.tax, venueId, streamIds)
      const shape = it => ({
        id: it.id, name: it.name, kitchen_name: it.kitchen_name || null, section_id: s.id,
        price_pence: it.price_pence ?? null, kind: it.kind || 'dish',
        // Retail goods and services (migration 267) have no course: they never go to the kitchen.
        course_id: showsInKitchen(it.item_type) ? (it.pos_course_id || s.pos_course_id || null) : null,
        colour: it.pos_colour || s.pos_colour || null,
        tax: [taxForVenue(it.tax, venueId, streamIds), sectionTax, menuTax],
        variants: it.variants || [], variant_groups: it.variant_groups || [],
        combo: it.combo || null,
        dietary: it.dietary || [], allergen_levels: it.allergen_levels || {},
        item_type: it.item_type || 'food',   // resolved by loadMenuVersions() (migration 267)
        // Codes for a barcode scan (migration 268, codeIndex() in shared/catalogue.js).
        ...(it.sku ? { sku: it.sku } : {}), ...(it.barcode ? { barcode: it.barcode } : {}),
        ...(it.option_codes?.length ? { option_codes: it.option_codes } : {}),
        description: it.description || null,
        variant_rules: rules,
        ...(guest ? { image_url: it.image_url || null, calories: it.calories ?? null, is_featured: !!it.is_featured }
          : pictureIds?.has(it.id) ? { image_url: it.image_url || null } : {}),
      })
      if (guest && visibility !== 'show') {
        // Hidden on the website: off the kiosk's menu, but the dishes in
        // keepIds stay known (never a meal deal).
        for (const it of s.items || []) {
          if (!keepIds?.has(it.id) || it.kind === 'combo') continue
          if (!items[it.id]) items[it.id] = shape(it)
          if (!(hiddenMenus[it.id] ||= []).includes(full.id)) hiddenMenus[it.id].push(full.id)
        }
        continue
      }
      const ids = []
      const all = []
      for (const it of s.items || []) {
        all.push(it.id)
        // A kiosk lists only dishes it can price: one with no price of its
        // own and no priced option to choose would be a dead end. It stays
        // in items (and section_items) so a combo can still offer it.
        if (!guest || isPriced(it, itemChoices(it, rules))) ids.push(it.id)
        if (items[it.id]) continue
        items[it.id] = shape(it)
      }
      sections.push({
        id: s.id, title: s.title, colour: s.pos_colour || null, course_id: s.pos_course_id || null, item_ids: ids, all_ids: all,
        ...(guest ? { subtitle: s.subtitle || null, image_url: s.image_url || null } : {}),
      })
    }
    menus.push({
      id: full.id, name: full.name, sections, ...(channel ? { times: times[full.id] ?? null } : {}),
      ...(guest ? { release_id: full.release_id || null } : {}),
    })
  }
  // Combos (shared/combos.js) find a section option's dishes through this:
  // every dish of the section the till knows.
  const sectionItems = {}
  for (const m of menus) {
    for (const s of m.sections) {
      sectionItems[s.id] = [...new Set([...(sectionItems[s.id] || []), ...s.all_ids])]
      delete s.all_ids
    }
  }
  for (const [id, menuIds] of Object.entries(hiddenMenus)) if (items[id]) items[id].hidden_menu_ids = menuIds
  return { menus, items, section_items: sectionItems, dietary }
}

/**
 * Everything a till needs, one snapshot. `version` changes whenever any of
 * it does, so a till only downloads a new one when something changed.
 */
export async function tillConfig(tx, tenantId, venueId) {
  const venue = await ownVenue(tx, tenantId, venueId)
  const settings = await ensureSettings(tx, tenantId, venueId)
  await ensureTaxDefaults(tx, tenantId)
  const [streams, orderTypes, taxRates, courses, areas, tables, roles, printers, groups, devices] = await Promise.all([
    loadStreams(tx, tenantId, venueId, { activeOnly: true }),
    loadOrderTypes(tx, tenantId),
    loadTaxRates(tx, tenantId),
    tx`SELECT id, name, short_name, hold_by_default, colour, sort_order FROM pos_courses
        WHERE tenant_id = ${tenantId} AND is_active ORDER BY sort_order, name`,
    tx`SELECT id, name, width, height, revenue_stream_id, decor, sort_order FROM floor_areas
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY sort_order, name`,
    tx`SELECT id, label, min_covers, max_covers, section_id, floor_area_id,
              pos_x::float8 AS x, pos_y::float8 AS y, pos_w::float8 AS w, pos_h::float8 AS h, shape, rotation, sort_order
         FROM tables WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active AND NOT COALESCE(is_unallocated, false)
        ORDER BY sort_order, label`,
    tx`SELECT id, name, permissions, sort_order FROM pos_roles WHERE tenant_id = ${tenantId} ORDER BY sort_order, name`,
    tx`SELECT id, name, kind, connection, device_id, host, port, columns, impact, backup_printer_id, sort_order FROM pos_printers
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active ORDER BY sort_order, name, id`,
    tx`SELECT g.id, COALESCE(g.display_name, g.name) AS name, g.price_mode, g.min_select, g.max_select, g.pos_prefixes, g.allow_repeat, g.on_request,
              COALESCE(json_agg(json_build_object('id', o.id, 'label', o.label, 'price_pence', o.price_pence, 'child_group_id', o.child_group_id)
                ORDER BY o.sort_order, o.label) FILTER (WHERE o.id IS NOT NULL), '[]') AS options
         FROM menu_variant_groups g
         LEFT JOIN menu_variant_options o ON o.group_id = g.id AND o.tenant_id = g.tenant_id
        WHERE g.tenant_id = ${tenantId}
        GROUP BY g.id ORDER BY g.id`,
    // Ordered: every device call writes last_seen_at, an updated row can come
    // back from a scan in another place, and the config's version is a hash of
    // it (unordered rows changed the version and tills downloaded it again).
    tx`SELECT id, name, kind, short_code, settings FROM pos_devices
        WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL
        ORDER BY name, id`,
  ])
  const staff = await loadTillStaff(tx, tenantId, venueId, { signIn: true })
  // Bookings' table combinations (Tables > Combinations), as one-tap choices
  // in the till's Combine tables window: the ones whose tables the till has.
  const shown = new Set(tables.map(t => t.id))
  const combinations = (await tx`
    SELECT c.id, c.name, array_agg(m.table_id ORDER BY t.sort_order, t.label) AS table_ids
      FROM table_combinations c
      JOIN table_combination_members m ON m.combination_id = c.id
      JOIN tables t ON t.id = m.table_id AND t.tenant_id = c.tenant_id
     WHERE c.tenant_id = ${tenantId} AND c.venue_id = ${venueId} AND c.is_active
     GROUP BY c.id ORDER BY c.name`).filter(c => c.table_ids.length > 1 && c.table_ids.every(id => shown.has(id)))
  // The order flows that run here; the dishes the tills' prompts offer
  // carry their photos (a prompt's look can show them).
  const flows = await loadOrderFlows(tx, tenantId, venueId)
  const pictureIds = new Set(flows.filter(f => f.kind === 'ask' && f.apps.includes('till')).flatMap(f => f.ask.item_ids))
  const { menus, items, section_items: sectionItems, dietary } = await tillMenuData(tx, tenantId, venueId, streams, { channel: 'till', pictureIds })

  const tz = venue.timezone || 'Europe/London'
  const promotions = (await venuePromotions(tx, { id: venueId, tenant_id: tenantId }, venueNow(tz).date, 'pos'))
    .map(p => ({ ...publicPromotion(p, { withCode: true }), max_uses: p.max_uses ?? null }))

  // Gift vouchers here (T2, docs/VOUCHERS.md 6.1): null = off and none sold.
  const vouchers = await tillVoucherConfig(tx, tenantId, venueId)
  const view = settingsView(settings)
  const config = {
    venue: { id: venue.id, name: venue.name, timezone: tz },
    // The company's discounts and charges ride with the venue's settings (the
    // check rules read them there); the charges with this venue's matrix, and
    // the order flows that run here (migration 235, shared/pos/orderFlows.js).
    // The gift voucher tender (D4) follows the venue's own while vouchers are
    // on or any was sold, named by the Gift vouchers settings (tender_label).
    settings: {
      ...view,
      tenders: vouchers ? [...view.tenders, { key: GIFT_VOUCHER, label: vouchers.tender_label, enabled: true }] : view.tenders,
      discounts: await loadDiscounts(tx, tenantId), charges: await loadCharges(tx, tenantId, venueId),
      flows: withLookFor(flows, 'till'),
    },
    // The brand's colours here (services/themeColours.js): the theme an order
    // flow prompt's look takes its colours from on the till.
    theme_colors: await brandColours(tx, tenantId, venueId),
    // How often this till asks for changes (migration 216).
    pull: pullTimes(settings),
    pin_salt: settings.pin_salt,
    revenue_streams: streams,
    order_types: orderTypes,
    tax_rates: taxRates.map(r => ({ ...r, values: r.values[venueId] != null ? { [venueId]: r.values[venueId] } : {} })),
    courses,
    floor_areas: areas.map(a => ({ ...a, decor: a.decor || [] })),
    tables,
    table_combinations: combinations,
    roles: roles.map(r => ({ id: r.id, name: r.name, permissions: normalisePermissions(r.permissions || {}) })),
    staff,
    menus,
    items,
    section_items: sectionItems,
    groups: Object.fromEntries(groups.map(g => [g.id, g])),
    dietary_tags: (dietary || []).map(t => ({ code: t.code, label: t.label, kind: t.kind, colour: t.colour, glyph: t.glyph })),
    // A printer plugged into a device (connection 'device') is printed by that
    // device's browser; the rest by the venue hub (migration 191).
    printers,
    // Print designs (migration 190): null = the built-in layout.
    print_layouts: await printLayouts(tx, tenantId, venueId),
    // Till layouts (migration 228): the venue's and each till's own, by id
    // (pos/src/lib/tillLayout.js picks this till's; none = the standard screen).
    till_layouts: await venueTillLayouts(tx, tenantId, settings, devices),
    promotions,
    // A kiosk's orders name the kiosk as their server (shared/kiosk.js), so
    // the till shows its name from here.
    devices: devices.map(d => ({ id: d.id, name: d.name, kind: d.kind, short_code: d.short_code, settings: d.settings || {} })),
    // Loyalty on this venue's tills (migration 211): null = off.
    loyalty: await deviceLoyalty(tx, tenantId, venueId, 'till'),
    // Gift vouchers (voucherSvc.tillVoucherConfig()): what the Sell sheet lists, and whether selling is on.
    vouchers,
  }
  config.version = sha256(JSON.stringify(config)).slice(0, 16)
  // Sold out and the prices stamp come after the version (liveFields()).
  return Object.assign(config, await liveFields(tx, tenantId, venueId))
}

// ── Live fields: what tills and kiosks pull every 30 s ───────────

/**
 * The parts of a till's or kiosk's config that change during service:
 * sold_out (dishes sold out at the venue now, services/soldOut.js, with when
 * they come back: null = until someone puts them back) and prices, a stamp
 * of everything that sets what dishes cost: the live menu releases (a
 * scheduled one going live changes it with no write), the option group
 * library, the promotions and the venue's date (promotions by day).
 * Neither counts towards the config's version: GET /pos-api/live sends both,
 * every config reply carries them (an unchanged one too), so a dish sold
 * out never makes a device download its whole config again, and a new
 * prices stamp tells the device to fetch the config. The stamp may change
 * for something this venue doesn't sell (another venue's menu): the device
 * then asks for the config and is told it's unchanged.
 */
export async function liveFields(tx, tenantId, venueId) {
  const [rows, [stamp]] = await Promise.all([
    soldOutRows(tx, tenantId, venueId),
    tx`
      SELECT md5(concat_ws('|',
        (SELECT string_agg(r.id::text, ',' ORDER BY r.id) FROM (
           SELECT DISTINCT ON (menu_id) id FROM menu_releases
            WHERE tenant_id = ${tenantId} AND cancelled_at IS NULL AND goes_live_at <= now()
            ORDER BY menu_id, goes_live_at DESC, created_at DESC) r),
        (SELECT string_agg(md5(row_to_json(g)::text), ',' ORDER BY g.id) FROM menu_variant_groups g WHERE g.tenant_id = ${tenantId}),
        (SELECT string_agg(md5(row_to_json(o)::text), ',' ORDER BY o.id) FROM menu_variant_options o WHERE o.tenant_id = ${tenantId}),
        (SELECT string_agg(md5(row_to_json(p)::text), ',' ORDER BY p.id) FROM promotions p WHERE p.tenant_id = ${tenantId}),
        (SELECT (now() AT TIME ZONE COALESCE(v.timezone, 'Europe/London'))::date::text FROM venues v
          WHERE v.id = ${venueId} AND v.tenant_id = ${tenantId})
      )) AS h`,
  ])
  return { sold_out: rows.map(r => ({ item_id: r.item_id, until: r.sold_out_until })), prices: stamp.h.slice(0, 16) }
}

/**
 * A venue hub's config (hub/, migration 191): the network printers it prints
 * to. The version changes when any of them does, and the hub loads it again.
 */
/**
 * A venue hub's config: the venue's network printers and the USB printers
 * plugged into this hub (migration 195: connection 'device', device_id =
 * the hub, local_id = the printer's id on the hub's computer), the hub's
 * latest version (hubRelease()) and whether it may update itself.
 */
export async function hubConfig(tx, tenantId, venueId, hubId) {
  const venue = await ownVenue(tx, tenantId, venueId)
  const [printers, [hub]] = await Promise.all([
    tx`
      SELECT id, name, kind, connection, host, port, columns, language, impact, backup_printer_id, local_id FROM pos_printers
       WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active
         AND (connection = 'hub' OR connection = 'device' AND device_id = ${hubId})
       ORDER BY sort_order, name`,
    tx`SELECT settings, update_requested_at FROM pos_devices WHERE id = ${hubId} AND tenant_id = ${tenantId}`,
  ])
  let release = null
  try {
    const r = hubRelease()
    release = { version: r.version, sha256: r.sha256, size: r.size, url: '/pos-api/hub/release.tgz' }
  } catch { /* the hub's files aren't on this server: no updates offered */ }
  const config = {
    kind: 'hub',
    venue: { id: venue.id, name: venue.name },
    printers: printers.map(p => ({
      id: p.id, name: p.name, kind: p.kind,
      interface: p.connection === 'device' ? 'usb' : 'network',
      host: p.connection === 'device' ? null : p.host, port: p.port, columns: p.columns, language: p.language,
      // A dot-matrix printer: the hub prints no logos or QR codes on it (migration 324).
      impact: !!p.impact,
      local_id: p.connection === 'device' ? p.local_id : null,
      backup_printer_id: p.backup_printer_id,
    })),
    release,
    update: { auto: hub?.settings?.auto_update !== false, requested: !!hub?.update_requested_at },
  }
  return { ...config, version: sha256(JSON.stringify(config)).slice(0, 16) }
}

/** The printing config the sequencer gives shared/pos/printing.js. */
export async function printConfig(tx, tenantId, venueId) {
  const venue = await ownVenue(tx, tenantId, venueId)
  const settings = {
    ...settingsView(await ensureSettings(tx, tenantId, venueId)),
    discounts: await loadDiscounts(tx, tenantId), charges: await loadCharges(tx, tenantId, venueId),
    flows: await loadOrderFlows(tx, tenantId, venueId),
  }
  // Each list in a fixed order (ending on id): the venue hub's context is
  // hashed, and rows move in a table whenever a device calls in.
  const [printers, tables, staff, courses, devices, orderTypes] = await Promise.all([
    tx`SELECT id, name, kind, connection, device_id, columns, impact FROM pos_printers WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND is_active ORDER BY id`,
    tx`SELECT id, label FROM tables WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY id`,
    tx`SELECT id, name FROM cash_staff WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY id`,
    tx`SELECT id, name, sort_order FROM pos_courses WHERE tenant_id = ${tenantId} ORDER BY id`,
    tx`SELECT id, name, kind, settings FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY created_at, id`,
    tx`SELECT id, name FROM order_types WHERE tenant_id = ${tenantId} ORDER BY id`,
  ])
  const by = (rows, f = r => r) => Object.fromEntries(rows.map(r => [r.id, f(r)]))
  const live = new Set(printers.map(p => p.id))
  return {
    venue: { name: venue.name },
    settings,
    printers: by(printers),
    tables: by(tables),
    // A kiosk order's server is the kiosk.
    staff: { ...by(devices.filter(d => d.kind === 'kiosk'), d => ({ name: d.name })), ...by(staff) },
    courses: by(courses),
    order_types: by(orderTypes),
    // A receipt printer switched off or gone prints nothing (no job for it).
    devices: by(devices, d => ({ receipt_printer_id: live.has(d.settings?.receipt_printer_id) ? d.settings.receipt_printer_id : null, kiosk: d.kind === 'kiosk' })),
    layouts: await printLayouts(tx, tenantId, venueId),
    timezone: venue.timezone || 'Europe/London',
  }
}

// ── Projections ──────────────────────────────────────────────────

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const asUuid = v => (typeof v === 'string' && UUID.test(v) ? v : null)

/**
 * The rows a check is stored as, worked out once from its state: the
 * pos_checks row (with what reports read beside it, proj_v and the cancel
 * columns), its lines, its payments and refunds, and its discounts, charges
 * and VAT by rate (migration 243). The sequencer's saveCheck() and the Test
 * data page's till sales (services/tillTestDataSvc.js) both store a check
 * through this, so a generated check reads in every report and page exactly
 * as a real one. `check.state` is the check itself: wrap it with tx.json().
 * Every row of one kind has the same keys, so many checks' rows can go into
 * one INSERT.
 */
export function projectionRows(c, { tenantId, venueId, seq, totals }) {
  const t = totals || checkTotals(c)
  const b = breakdownRows(c, t, tenantId, venueId)
  const x = b.cancelled
  const check = {
    id: c.id, tenant_id: tenantId, venue_id: venueId, day_id: c.day_id ?? null,
    number: c.number ?? null, number_code: c.number_code ?? null, order_no: c.order_no ?? null,
    mode: c.mode, table_id: c.table_id ?? null, tab_name: c.tab_name ?? null, covers: c.covers ?? null,
    // The other tables it holds (combined tables, shared/pos/tables.js, migration 297).
    joined_table_ids: joinedTables(c).filter(asUuid),
    server_id: c.server_id ?? null, revenue_stream_id: c.revenue_stream_id ?? null,
    order_type_id: c.order_type_id ?? null, tent: c.tent ?? null,
    status: c.status, opened_at: c.opened_at ?? null, closed_at: c.closed_at ?? null,
    subtotal: t.subtotal, discount: t.discount, service_charge: t.service_charge, total: t.total,
    vat: t.vat_total, paid: t.paid, tips: t.tips, refunded: t.refunded,
    state: c, last_seq: seq, loyalty_member_id: c.loyalty?.member_id ?? null,
    // Gift vouchers sold on it (migration 357): why paid can pass total.
    vouchers_pence: t.vouchers?.total ?? 0,
    proj_v: CHECK_BREAKDOWNS_V,
    cancelled_at: x?.at ?? null, cancel_reason: x?.reason ?? null, cancel_value: x ? x.value : null,
    cancelled_by: x?.by ?? null, cancel_approved_by: x?.approved_by ?? null, cancel_day_id: x?.day_id ?? null,
  }
  const own = { tenant_id: tenantId, venue_id: venueId, check_id: c.id }
  const byLine = new Map(t.lines.map(l => [l.id, l]))
  const lines = (c.lines || []).map(l => {
    const lt = byLine.get(l.id)
    return {
      id: l.id, ...own, day_id: c.day_id ?? null, item_id: l.item_id ?? null, section_id: l.section_id ?? null,
      name: l.name, qty: l.qty, gross: lineGross(l), discount: lt ? lt.discount : 0, net: lt ? lt.net : 0,
      vat_rate: l.vat_rate, vat: lt ? lt.vat : 0, tax_rate_id: l.tax_rate_id ?? null,
      revenue_stream_id: l.revenue_stream_id ?? c.revenue_stream_id ?? null, course_id: l.course_id ?? null,
      seat: l.seat ?? null, status: l.status, added_by: l.added_by ?? null,
      voided_by: l.voided?.by ?? null, void_reason: l.voided?.reason ?? null, void_day_id: l.voided?.day_id ?? null,
      sent_at: l.sent_at ?? null, voided_at: l.voided?.at ?? null, void_approved_by: asUuid(l.voided?.approved_by),
      void_waste: l.voided ? l.voided.waste !== false : null,
    }
  })
  const payments = [
    ...(c.payments || []).map(p => ({
      id: p.id, ...own, day_id: p.day_id ?? null, kind: 'payment', tender: p.tender, amount: p.amount, tip: p.tip || 0,
      staff_id: p.by ?? null, voided: !!p.voided, reason: p.void_reason ?? null, at: p.at ?? null, approved_by: null,
      // An Other voucher naming one of ours (D3): its number or last 4, never a code.
      voucher_no: p.voucher_no ?? null,
    })),
    ...(c.refunds || []).map(r => ({
      id: r.id, ...own, day_id: r.day_id ?? null, kind: 'refund', tender: r.tender, amount: r.amount, tip: 0,
      staff_id: r.by ?? null, voided: false, reason: r.reason ?? null, at: r.at ?? null, approved_by: asUuid(r.approved_by),
      voucher_no: null,
    })),
  ]
  return { check, lines, payments, discounts: b.discounts, charges: b.charges, vat: b.vat }
}

/** A check's discounts, charges and VAT by rate as rows, and its cancel details. */
function breakdownRows(c, totals, tenantId, venueId) {
  const b = checkBreakdowns(c, totals)
  const own = { check_id: c.id, tenant_id: tenantId, venue_id: venueId, day_id: asUuid(c.day_id) }
  return {
    discounts: b.discounts.map(d => ({ ...own, ...d })),
    charges: b.charges.map(x => ({ ...own, ...x })),
    vat: b.vat.map(v => ({ ...own, ...v })),
    cancelled: b.cancelled,
  }
}

async function saveCheck(tx, tenantId, venueId, c, seq) {
  const r = projectionRows(c, { tenantId, venueId, seq })
  await tx`
    INSERT INTO pos_checks ${tx({ ...r.check, state: tx.json(c) })}
    ON CONFLICT (id) DO UPDATE SET
      number = EXCLUDED.number, number_code = EXCLUDED.number_code, order_no = EXCLUDED.order_no, mode = EXCLUDED.mode, table_id = EXCLUDED.table_id,
      joined_table_ids = EXCLUDED.joined_table_ids,
      tab_name = EXCLUDED.tab_name, covers = EXCLUDED.covers, server_id = EXCLUDED.server_id,
      revenue_stream_id = EXCLUDED.revenue_stream_id, order_type_id = EXCLUDED.order_type_id, tent = EXCLUDED.tent,
      status = EXCLUDED.status, closed_at = EXCLUDED.closed_at,
      subtotal = EXCLUDED.subtotal, discount = EXCLUDED.discount, service_charge = EXCLUDED.service_charge,
      total = EXCLUDED.total, vat = EXCLUDED.vat, paid = EXCLUDED.paid, tips = EXCLUDED.tips, refunded = EXCLUDED.refunded,
      state = EXCLUDED.state, last_seq = EXCLUDED.last_seq, loyalty_member_id = EXCLUDED.loyalty_member_id, updated_at = now(),
      vouchers_pence = EXCLUDED.vouchers_pence,
      proj_v = EXCLUDED.proj_v, cancelled_at = EXCLUDED.cancelled_at, cancel_reason = EXCLUDED.cancel_reason,
      cancel_value = EXCLUDED.cancel_value, cancelled_by = EXCLUDED.cancelled_by,
      cancel_approved_by = EXCLUDED.cancel_approved_by, cancel_day_id = EXCLUDED.cancel_day_id
    WHERE pos_checks.tenant_id = ${tenantId}
  `
  await tx`DELETE FROM pos_check_lines WHERE tenant_id = ${tenantId} AND check_id = ${c.id}`
  await tx`DELETE FROM pos_payments WHERE tenant_id = ${tenantId} AND check_id = ${c.id}`
  if (r.lines.length) await tx`INSERT INTO pos_check_lines ${tx(r.lines)} ON CONFLICT (id) DO NOTHING`
  if (r.payments.length) await tx`INSERT INTO pos_payments ${tx(r.payments)} ON CONFLICT (id) DO NOTHING`
  await writeBreakdowns(tx, tenantId, c.id, r)
}

/**
 * What reports read beside a check (migration 243): its discounts, charges
 * and VAT by rate as rows. All from checkBreakdowns() (shared/pos/reports.js),
 * which reads checkTotals() the way the till's own day figures do, so a
 * report never works a till figure out again in SQL. Rewritten whole on
 * every save.
 */
async function writeBreakdowns(tx, tenantId, checkId, b) {
  await tx`DELETE FROM pos_check_discounts WHERE tenant_id = ${tenantId} AND check_id = ${checkId}`
  await tx`DELETE FROM pos_check_charges WHERE tenant_id = ${tenantId} AND check_id = ${checkId}`
  await tx`DELETE FROM pos_check_vat WHERE tenant_id = ${tenantId} AND check_id = ${checkId}`
  if (b.discounts.length) await tx`INSERT INTO pos_check_discounts ${tx(b.discounts)}`
  if (b.charges.length) await tx`INSERT INTO pos_check_charges ${tx(b.charges)}`
  if (b.vat.length) await tx`INSERT INTO pos_check_vat ${tx(b.vat)}`
}

/** The breakdowns and the cancel columns of a check already stored (the backfill below). */
async function saveCheckBreakdowns(tx, tenantId, venueId, c, totals) {
  const b = breakdownRows(c, totals, tenantId, venueId)
  await writeBreakdowns(tx, tenantId, c.id, b)
  const x = b.cancelled
  await tx`
    UPDATE pos_checks
       SET proj_v = ${CHECK_BREAKDOWNS_V},
           cancelled_at = ${x?.at ?? null}, cancel_reason = ${x?.reason ?? null}, cancel_value = ${x ? x.value : null},
           cancelled_by = ${x?.by ?? null}, cancel_approved_by = ${x?.approved_by ?? null}, cancel_day_id = ${x?.day_id ?? null}
     WHERE tenant_id = ${tenantId} AND id = ${c.id}`
}

/**
 * Checks stored before migration 243 get their breakdowns here, once, when
 * the API starts: a venue at a time under its sequencer's lock (so no event
 * rewrites a check half way), a batch per transaction, one process at a
 * time. Only the breakdowns and the void and refund details are written;
 * the check itself isn't touched.
 */
export async function backfillCheckProjections(log, { batch = 200, max = 1e9 } = {}) {
  let done = 0
  for (;;) {
    const n = await withSystem(async tx => {
      const [lock] = await tx`SELECT pg_try_advisory_xact_lock(hashtext('pos:check-breakdowns')) AS ok`
      if (!lock.ok) return -1
      const [v] = await tx`SELECT tenant_id, venue_id FROM pos_checks WHERE proj_v < ${CHECK_BREAKDOWNS_V} LIMIT 1`
      if (!v) return 0
      await tx`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + v.venue_id}))`
      const rows = await tx`
        SELECT id, state FROM pos_checks
         WHERE tenant_id = ${v.tenant_id} AND venue_id = ${v.venue_id} AND proj_v < ${CHECK_BREAKDOWNS_V}
         ORDER BY id LIMIT ${batch}`
      for (const r of rows) {
        const c = r.state
        try {
          await tx.savepoint(async sp => {
            for (const l of c.lines || []) {
              if (!l.voided) continue
              await sp`
                UPDATE pos_check_lines
                   SET voided_at = ${l.voided.at ?? null}, void_approved_by = ${asUuid(l.voided.approved_by)}, void_waste = ${l.voided.waste !== false}
                 WHERE tenant_id = ${v.tenant_id} AND id = ${l.id}`
            }
            for (const x of c.refunds || []) {
              if (!asUuid(x.approved_by)) continue
              await sp`UPDATE pos_payments SET approved_by = ${x.approved_by} WHERE tenant_id = ${v.tenant_id} AND id = ${x.id}`
            }
            await saveCheckBreakdowns(sp, v.tenant_id, v.venue_id, c, checkTotals(c))
          })
        } catch (err) {
          // A check that can't be read is left without breakdowns and not tried again.
          log?.warn({ err, check_id: r.id }, 'Till check breakdowns: a check was skipped')
          await tx`UPDATE pos_checks SET proj_v = ${CHECK_BREAKDOWNS_V} WHERE tenant_id = ${v.tenant_id} AND id = ${r.id}`
        }
      }
      return rows.length
    })
    if (n <= 0) break
    done += n
    if (done >= max) break
  }
  if (done) log?.info({ checks: done }, 'Till check breakdowns filled in for reports')
  return done
}

/**
 * Every check a day's figures need: opened that day, or with money, a void or
 * a gift voucher sold that day. A voucher counts as sold on the day it was
 * added (dayFigures()), which on a check opened again after its day's Z can
 * be a day the check has nothing else on (paid for by a discount, say).
 */
export async function loadDayChecks(tx, tenantId, venueId, dayId) {
  const rows = await tx`
    SELECT state FROM pos_checks c
     WHERE c.tenant_id = ${tenantId} AND c.venue_id = ${venueId}
       AND (c.day_id = ${dayId}
            OR EXISTS (SELECT 1 FROM pos_payments p WHERE p.check_id = c.id AND p.tenant_id = ${tenantId} AND p.day_id = ${dayId})
            OR EXISTS (SELECT 1 FROM pos_check_lines l WHERE l.check_id = c.id AND l.tenant_id = ${tenantId} AND l.void_day_id = ${dayId})
            OR (c.vouchers_pence > 0 AND c.state->'vouchers' @> ${tx.json([{ day_id: dayId }])}))
  `
  return rows.map(r => r.state)
}

// ── Sequencer over Postgres ──────────────────────────────────────

/**
 * What the sequencer decides a venue's events with (shared/pos/sequencer.js
 * context()): staff and their permissions, the printing and kitchen config
 * (every kitchen flow; the one in use is the store's state, venueState()),
 * each device's code, and for a kitchen screen its name and whether it may
 * switch the kitchen flow (decideFlowSwitch()). The venue hub gets the same
 * (GET /pos-api/hub/context, without PIN hashes), so it decides events the
 * way the cloud does.
 */
export async function sequencerContext(tx, tenantId, venueId) {
  const staff = await loadTillStaff(tx, tenantId, venueId)
  // Self-order kiosks are known by their device id, with the kiosk rules
  // (shared/pos/checks.js) and no permissions.
  const devices = await tx`
    SELECT id, name, kind, short_code, settings, revoked_at FROM pos_devices
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
     ORDER BY created_at, id`
  const kiosks = devices.filter(d => d.kind === 'kiosk' && !d.revoked_at)
  const displays = devices.filter(d => d.kind === 'display' && !d.revoked_at)
  const print = await printConfig(tx, tenantId, venueId)
  const settings = print.settings
  return {
    staffById: Object.fromEntries([...kiosks.map(kioskStaff), ...displays.map(displayStaff), ...staff].map(s => [s.id, s])),
    print, settings, timezone: print.timezone,
    kitchen: await loadKitchenConfig(tx, tenantId, venueId),
    // Each device's code, stamped on the checks it opens (shared/pos/numbers.js);
    // a kitchen screen's name and Can switch the kitchen flow (Store tech).
    devices: Object.fromEntries(devices.map(d => [d.id, {
      short_code: d.short_code, kind: d.kind,
      ...(d.kind === 'kds' ? { name: d.name, can_switch_flow: d.settings?.can_switch_flow !== false } : {}),
    }])),
  }
}

/**
 * A sequencer for one venue: every event goes through here, one at a time
 * per venue (advisory lock), each in its own transaction. Events a venue hub
 * decided first come through POST /pos-api/hub/events with `opts` set per
 * event (docs/POS.md section 11): `hubId` is recorded on the event, and with
 * `printed` the hub printed its tickets already, so they are saved printed.
 */
export function sequencer(tenantId, venueId, { deviceId = null, hubId = null } = {}) {
  let tx = null
  let ctxCache = null
  const opts = { deviceId, hubId, printed: false, printedJobs: null }

  const store = {
    run: (_venue, fn) => withTenant(tenantId, async t => {
      await t`SELECT pg_advisory_xact_lock(hashtext(${'pos:' + venueId}))`
      tx = t
      try { return await fn() } finally { tx = null }
    }),
    async findEvent(id) {
      const [e] = await tx`SELECT id, seq, type, check_id, assigned FROM pos_events WHERE id = ${id} AND tenant_id = ${tenantId}`
      return e ? { ...e, seq: Number(e.seq) } : null
    },
    async findRejection(id) {
      const [r] = await tx`SELECT error, code FROM pos_event_rejections WHERE id = ${id} AND tenant_id = ${tenantId}`
      return r || null
    },
    async context() {
      // Cached for the batch. The kitchen flow in use isn't in it: it is
      // state, read per event by venueState() under the lock, so a switch
      // made between two events of the batch counts from the next one.
      if (ctxCache) return ctxCache
      ctxCache = await sequencerContext(tx, tenantId, venueId)
      return ctxCache
    },
    // A flow made and put in use since the batch began (the sequencer asks).
    async reloadContext() {
      ctxCache = await sequencerContext(tx, tenantId, venueId)
      return ctxCache
    },
    async venueState() {
      await tx`
        INSERT INTO pos_venue_state (venue_id, tenant_id) VALUES (${venueId}, ${tenantId})
        ON CONFLICT (venue_id) DO NOTHING
      `
      const [s] = await tx`SELECT * FROM pos_venue_state WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      const [day] = await tx`
        SELECT id, business_date::text AS business_date FROM pos_days
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND closed_at IS NULL LIMIT 1`
      // The kitchen flow in use, as the switches left it (pos_settings, their projection).
      return { last_seq: Number(s.last_seq), numbers: s.device_numbers || {}, day: day || null, flow: await flowState(tx, tenantId, venueId) }
    },
    async openDay({ business_date, at }) {
      const [day] = await tx`
        INSERT INTO pos_days (tenant_id, venue_id, business_date, opened_at)
        VALUES (${tenantId}, ${venueId}, ${business_date}::date, ${at})
        RETURNING id, business_date::text AS business_date`
      return day
    },
    async loadChecks(ids) {
      if (!ids.length) return {}
      // Test checks (the Test data page, migration 245) are no till's: an event naming one finds no check.
      const rows = await tx`SELECT id, state FROM pos_checks WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${ids}::text[]) AND NOT is_generated`
      return Object.fromEntries(rows.map(r => [r.id, r.state]))
    },
    // Who holds these tables, as a main table or a joined one (shared/pos/tables.js).
    async openChecksOnTables(ids) {
      const list = ids.filter(asUuid)
      if (!list.length) return []
      const rows = await tx`
        SELECT state FROM pos_checks
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND status = 'open' AND NOT is_generated
           AND (table_id = ANY(${list}::uuid[]) OR joined_table_ids && ${list}::uuid[])`
      return rows.map(r => r.state)
    },
    async openCheckCount() {
      const [{ n }] = await tx`SELECT count(*)::int AS n FROM pos_checks WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND status = 'open'`
      return n
    },
    async saveEvent(e) {
      await tx`
        INSERT INTO pos_events (id, tenant_id, venue_id, seq, day_id, check_id, device_id, staff_id, approved_by, type, payload, assigned, client_at, hub_id)
        VALUES (${e.id}, ${tenantId}, ${venueId}, ${e.seq}, ${e.assigned?.day_id ?? null}, ${e.check_id ?? null},
                ${e.device_id ?? opts.deviceId}, ${e.staff_id ?? null}, ${e.approved_by ?? null}, ${e.type}, ${tx.json(e.payload || {})},
                ${tx.json(e.assigned || {})}, ${e.client_at ?? null}, ${opts.hubId})`
    },
    async saveChecks(changed, e) {
      for (const c of Object.values(changed)) await saveCheck(tx, tenantId, venueId, c, e.seq)
    },
    // ── Kitchen screens (shared/pos/kitchen.js) ──
    async loadKitchenOrders(ids) {
      if (!ids.length) return {}
      const rows = await tx`SELECT id, state FROM kds_orders WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND id = ANY(${ids}::text[])`
      return Object.fromEntries(rows.map(r => [r.id, r.state]))
    },
    async saveKitchenOrders(changed, e) {
      for (const o of Object.values(changed)) {
        await tx`
          INSERT INTO kds_orders (id, tenant_id, venue_id, source, check_id, order_id, status, created_at, ready_at, collected_at, state, last_seq, updated_at, dish_times_v)
          VALUES (${o.id}, ${tenantId}, ${venueId}, ${o.source}, ${o.check_id}, ${o.order_id}, ${o.status},
                  ${o.created_at}, ${o.ready_at}, ${o.collected_at}, ${tx.json(o)}, ${e.seq}, now(), ${DISH_TIMES_V})
          ON CONFLICT (id) DO UPDATE SET
            status = EXCLUDED.status, ready_at = EXCLUDED.ready_at, collected_at = EXCLUDED.collected_at,
            state = EXCLUDED.state, last_seq = EXCLUDED.last_seq, updated_at = now(), dish_times_v = EXCLUDED.dish_times_v
          WHERE kds_orders.tenant_id = ${tenantId}`
      }
      // Kitchen dish times (migration 322): each order's rows replaced in this
      // transaction, from the kitchen config the sequencer used for the event,
      // in a savepoint (a dish times problem is logged, never refuses the event).
      const ctx = ctxCache || await store.context()
      await keepDishTimes(tx, tenantId, venueId, changed, {
        cfg: ctx.kitchen,
        timeZone: ctx.timezone,
        // The trading day as the sequencer gives it (businessDate(), shared/pos/reports.js).
        dayStartsAt: ctx.settings?.day_starts_at,
        at: e.received_at || new Date().toISOString(),
      })
    },
    // Splitters (migration 183): what each station still has to cook, and
    // the box's last pick for a tie.
    async loadOpenKitchenOrders() {
      const rows = await tx`
        SELECT id, state FROM kds_orders
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND status IN ('active', 'ready')
           AND created_at > now() - make_interval(hours => ${STALE_HOURS})`
      return Object.fromEntries(rows.map(r => [r.id, r.state]))
    },
    // A Smart Splitter: the orders changed lately (any status), whose bumps
    // say how fast each station is going. The created_at bound keeps the
    // read on the (venue_id, created_at) index.
    async loadRecentKitchenOrders(minutes) {
      const rows = await tx`
        SELECT id, state FROM kds_orders
         WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
           AND created_at > now() - make_interval(hours => ${STALE_HOURS})
           AND updated_at > now() - make_interval(mins => ${minutes})`
      return Object.fromEntries(rows.map(r => [r.id, r.state]))
    },
    async loadBalanceTurns() {
      const rows = await tx`SELECT station_id, last_station_id FROM kds_balance_turns WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
      return Object.fromEntries(rows.map(r => [r.station_id, r.last_station_id]))
    },
    async saveBalanceTurns(picks) {
      for (const [box, to] of Object.entries(picks)) {
        await tx`
          INSERT INTO kds_balance_turns (station_id, tenant_id, venue_id, last_station_id)
          VALUES (${box}, ${tenantId}, ${venueId}, ${to})
          ON CONFLICT (station_id) DO UPDATE SET last_station_id = EXCLUDED.last_station_id, updated_at = now()
          WHERE kds_balance_turns.tenant_id = ${tenantId}`
      }
    },
    async saveKitchenLog(rows, e, orders) {
      const o = Object.values(orders || {})[0] || {}
      for (const r of rows) {
        if (r.kind === 'recall') {
          await tx`UPDATE kds_log SET recalled_at = ${e.received_at} WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND event_id = ${r.bump_event_id}`
          continue
        }
        await tx`
          INSERT INTO kds_log (tenant_id, venue_id, kind, kitchen_order_id, event_id, station_id, station_name, station_kind, at,
                               seconds, items, item_name, reason, order_source, order_type, order_number, line_id, dish_id, qty)
          VALUES (${tenantId}, ${venueId}, ${r.kind}, ${o.id || ''}, ${e.id}, ${r.station?.id || null}, ${r.station?.name || null},
                  ${r.station?.kind || null}, ${r.at}, ${r.seconds ?? null}, ${r.items ?? null}, ${r.item_name ?? null},
                  ${r.reason ?? null}, ${o.source || null}, ${o.type_name || null}, ${o.number || null},
                  ${r.line_id ?? null}, ${asUuid(r.dish_id)}, ${r.qty ?? null})`
      }
    },
    async saveJobs(jobs, e) {
      // Printed by the venue hub when it decided the event (it prints at
      // the venue straight away): kept for the Printers tab's Tickets and
      // Print again, never collected again. With the keys of the jobs it
      // printed (opts.printedJobs, hub_jobs), only those: a job the cloud's
      // decision makes and the hub's didn't (the dish went another way here)
      // is queued for whoever prints at that printer.
      const hubPrinted = !!(opts.printed && opts.hubId)
      const keys = hubPrinted && Array.isArray(opts.printedJobs) ? new Set(opts.printedJobs) : null
      // created_at from the clock, not the transaction's start: the jobs of one
      // event keep their order, so a printer collects (ORDER BY created_at)
      // slip 1 of 3 before slip 2 (kitchenSlips(), 28 Nov 2026). A job the hub
      // printed takes printed_at from the same one read of the clock: the
      // server's clock read separately (or the API's new Date(), made before
      // the INSERT runs) put printed_at before created_at, and the Print jobs
      // report's Waited read "-0 s". A logo is kept as which design's it is,
      // not its dots (storedOps(): up to 39 KB a receipt); the claim puts
      // them back (jobsWithLogos(), services/printDesignSvc.js).
      for (const j of jobs) {
        const printed = hubPrinted && (!keys || keys.has(printJobKey(j)))
        await tx`
          INSERT INTO pos_print_jobs (tenant_id, venue_id, printer_id, event_id, check_id, kind, title, ops, station_id, kitchen_order_id,
                                      status, claimed_by, printed_at, created_at)
          SELECT ${tenantId}, ${venueId}, ${j.printer_id}, ${e.id}, ${j.check_id}, ${j.kind}, ${j.title || null}, ${tx.json(storedOps(j.ops))},
                 ${j.station_id || null}, ${j.kitchen_order_id || null},
                 ${printed ? 'printed' : 'queued'}, ${printed ? opts.hubId : null}, CASE WHEN ${printed} THEN c.at END, c.at
            FROM (SELECT clock_timestamp() AS at) c`
      }
    },
    // Card machine attempts (shared/pos/cards.js): locked for the event, used once.
    async loadCardPayment(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id || '')) return null
      const [row] = await tx`
        SELECT id, venue_id, kind, sale_id, status, amount, tip, check_id, payment_id, used_event_id
          FROM pos_card_payments
         WHERE id = ${id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}
         FOR UPDATE`
      return row || null
    },
    async useCardPayment(id, e) {
      await tx`
        UPDATE pos_card_payments
           SET used_event_id = ${e.id}, used_at = now(), check_id = COALESCE(check_id, ${e.check_id ?? null}), updated_at = now()
         WHERE id = ${id} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
    },
    // Loyalty rewards (shared/loyalty.js): reserved by the server, used once.
    async loadLoyaltyRedemption(id) {
      if (!/^[0-9a-f-]{36}$/i.test(id || '')) return null
      const [row] = await tx`
        SELECT id, venue_id, member_id, status, check_id, used_event_id, discount
          FROM loyalty_redemptions
         WHERE id = ${id} AND tenant_id = ${tenantId} AND channel IN ('till', 'kiosk')
         FOR UPDATE`
      return row || null
    },
    async useLoyaltyRedemption(id, e) {
      await tx`
        UPDATE loyalty_redemptions
           SET status = 'used', used_event_id = ${e.id}, used_at = now(), check_id = COALESCE(check_id, ${e.check_id ?? null}), updated_at = now()
         WHERE id = ${id} AND tenant_id = ${tenantId}`
      await tx`
        UPDATE loyalty_member_rewards SET status = 'used', used_at = now(), updated_at = now()
         WHERE tenant_id = ${tenantId} AND id = (SELECT member_reward_id FROM loyalty_redemptions WHERE id = ${id} AND tenant_id = ${tenantId})`
    },
    // Gift vouchers (shared/vouchers.js voucherNeed()): the hold, the sale or
    // the refunded vouchers, locked for the event (voucher row first), used
    // in its transaction (voucherSvc.js).
    async loadVoucher(need) {
      const row = await loadVoucherForEvent(tx, tenantId, need)
      // An item voucher's hold: what the voucher was sold for, kept on its
      // discount (assigned.voucher_face) for the day's Item vouchers redeemed (R1).
      if (row && need.kind === 'hold' && row.kind === 'item') {
        const [v] = await tx`SELECT face_value_pence FROM vouchers WHERE id = ${row.voucher_id} AND tenant_id = ${tenantId}`
        return { ...row, face_value_pence: v ? Number(v.face_value_pence) : null }
      }
      return row
    },
    async useVoucher(need, e) {
      await useVoucherForEvent(tx, tenantId, need, { ...e, venue_id: e.venue_id || venueId })
    },
    async saveRejection(e, error, code) {
      await tx`
        INSERT INTO pos_event_rejections (id, tenant_id, venue_id, check_id, device_id, staff_id, type, payload, client_at, error, code, hub_id)
        VALUES (${String(e.id || crypto.randomUUID())}, ${tenantId}, ${venueId}, ${e.check_id ?? null}, ${e.device_id ?? opts.deviceId},
                ${/^[0-9a-f-]{36}$/i.test(e.staff_id || '') ? e.staff_id : null}, ${String(e.type || 'unknown')},
                ${tx.json(withoutVoucherCode(e.payload) || {})}, ${validTime(e.client_at)}, ${error}, ${code}, ${opts.hubId})
        ON CONFLICT (id) DO NOTHING`
    },
    async saveVenueState(v) {
      await tx`
        UPDATE pos_venue_state
           SET last_seq = ${v.last_seq}, device_numbers = COALESCE(${v.numbers ? tx.json(v.numbers) : null}, device_numbers), updated_at = now()
         WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      // kitchen.flow_switched: pos_settings' In use is the projection, written in the event's transaction.
      if (v.flow) {
        await ensureSettings(tx, tenantId, venueId)
        await tx`
          UPDATE pos_settings
             SET kds_active_flow_id = ${v.flow.id}, kds_flow_switched_at = ${v.flow.switched_at}, kds_flow_switched_by = ${v.flow.switched_by},
                 updated_at = now()
           WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      }
    },
    async closeDay(day, e) {
      const checks = await loadDayChecks(tx, tenantId, venueId, day.id)
      const figures = dayFigures(checks, day.id)
      const [s] = await tx`SELECT next_z_number FROM pos_venue_state WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
      await tx`
        UPDATE pos_days
           SET closed_at = now(), closed_by = ${e.staff_id}, declared_cash = ${e.payload?.declared_cash ?? null},
               close_notes = ${e.payload?.notes ?? null}, figures = ${tx.json(figures)}, z_number = ${s.next_z_number}
         WHERE id = ${day.id} AND tenant_id = ${tenantId}`
      await tx`UPDATE pos_venue_state SET next_z_number = next_z_number + 1 WHERE venue_id = ${venueId} AND tenant_id = ${tenantId}`
    },
  }
  return { ...createSequencer(store), opts }
}

function validTime(v) {
  const d = v ? new Date(v) : null
  return d && !Number.isNaN(d.getTime()) ? d.toISOString() : null
}

// ── Cash Recon feed ──────────────────────────────────────────────

/**
 * The Cash Recon fields a day fills (pos_settings.recon_map):
 *   income  { sourceId: [revenue stream ids | 'all' | '-refunds' | 'money_vouchers_sold' | 'item_vouchers_sold'] }
 *           sales after discounts; -refunds takes off the day's refunds but
 *           a voucher sale's (the voucher terms have those). The voucher
 *           terms are gift vouchers sold less those refunded that day, by
 *           kind (dayFigures() vouchers, docs/VOUCHERS.md 7):
 *           money_vouchers_sold for a counted, not-sales source (C1: the meal
 *           it pays for is the income); item_vouchers_sold for a source that
 *           counts as sales, as the dish it covers is sold at nothing and its
 *           VAT is on the day it is sold
 *   takings { channelId: [tender keys] }                             money in, tips included, refunds out
 *           (gift_voucher: gift vouchers taken, for a channel that isn't cash)
 *   sc      { sourceId: ['service_charge' | 'charge:<name>' | 'tips'] }
 *           service_charge = every charge on the day's checks; charge:<name>
 *           one charge by its name (figures.charges, shared/pos/reports.js)
 * Amounts in pounds.
 */
export function reconValues(figures, map, fields) {
  const out = []
  const pounds = p => Math.round(p) / 100
  for (const src of fields.income) {
    const terms = map.income?.[src.id] || []
    if (!terms.length) continue
    let p = 0
    const v = figures.vouchers
    for (const rs of figures.revenue_streams) if (terms.includes('all') || terms.includes(rs.id)) p += rs.net
    // A voucher sale refunded is the vouchers' (their own terms), never the food's.
    if (terms.includes('-refunds')) p -= figures.refunds.amount - (v?.refunded?.amount || 0)
    if (terms.includes('money_vouchers_sold')) p += (v?.sold?.by_kind?.money?.amount || 0) - (v?.refunded?.by_kind?.money?.amount || 0)
    if (terms.includes('item_vouchers_sold')) p += (v?.sold?.by_kind?.item?.gross || 0) - (v?.refunded?.by_kind?.item?.gross || 0)
    out.push({ group: 'income', id: src.id, name: src.name, source: src, amount: pounds(p) })
  }
  for (const ch of fields.takings) {
    const terms = map.takings?.[ch.id] || []
    if (!terms.length) continue
    const p = figures.tenders.filter(t => terms.includes(t.tender)).reduce((s, t) => s + t.amount + t.tips - t.refunds, 0)
    out.push({ group: 'takings', id: ch.id, name: ch.name, amount: pounds(p) })
  }
  for (const sc of fields.sc) {
    const terms = map.sc?.[sc.id] || []
    if (!terms.length) continue
    let p = 0
    // Every charge, or the ones named (never both: that would count twice).
    if (terms.includes('service_charge')) p += figures.sales.service_charge
    else {
      for (const t of terms) {
        if (!t.startsWith('charge:')) continue
        p += (figures.charges || []).filter(x => x.name === t.slice(7)).reduce((s, x) => s + x.amount, 0)
      }
    }
    if (terms.includes('tips')) p += figures.tips
    out.push({ group: 'sc', id: sc.id, name: sc.name, amount: pounds(p) })
  }
  return out
}

/**
 * Write a closed day's figures into Cash Recon. Returns { filled, skipped, fields }.
 * once: the fill after a Z (posApi.js afterZ), which a till sending its Z
 * again repeats: a day the fill already reached (filled, or an error kept)
 * is skipped ('already'), under a lock on the day, so two at once fill it
 * once. keepHandEdits: leave the fields a manager changed since (reconFill.js).
 * The Fill from the till button (neither) always fills.
 */
export async function fillReconFromDay(tenantId, venueId, dayId, by, { once = false, keepHandEdits = false } = {}) {
  return withTenant(tenantId, async tx => {
    const [day] = await tx`
      SELECT id, business_date::text AS business_date, figures, closed_at, is_generated, recon_filled_at, recon_error FROM pos_days
       WHERE id = ${dayId} AND tenant_id = ${tenantId} AND venue_id = ${venueId}
       FOR UPDATE`
    if (!day) throw httpError(404, 'Trading day not found')
    if (once && (day.recon_filled_at || day.recon_error)) return { filled: false, skipped: 'already', date: day.business_date, fields: [] }
    // Test days (the Test data page, migration 245) never reach Cash Recon: Clear couldn't take them back out.
    if (day.is_generated) throw httpError(422, 'This is a test day made on the Test data page: test days don\'t go into Cash-up', { code: 'test_day' })
    const figures = day.figures || dayFigures(await loadDayChecks(tx, tenantId, venueId, day.id), day.id)
    const settings = await ensureSettings(tx, tenantId, venueId)
    const fields = reconValues(figures, settings.recon_map || {}, await reconFields(tx, tenantId, venueId))
    if (!fields.length) {
      await tx`UPDATE pos_days SET recon_error = 'Nothing is mapped to Cash-up yet' WHERE id = ${day.id} AND tenant_id = ${tenantId}`
      return { filled: false, skipped: 'not_mapped', fields }
    }
    const r = await fillReconDay(tx, { tenantId, venueId, date: day.business_date, fields, source: 'pos', by, keepHandEdits })
    await tx`
      UPDATE pos_days SET recon_filled_at = ${r.filled ? new Date() : null},
             recon_error = ${r.skipped ? 'The cash-up day is already submitted' : null}
       WHERE id = ${day.id} AND tenant_id = ${tenantId}`
    return { filled: !!r.filled, skipped: r.skipped || null, date: day.business_date, fields }
  })
}

/** Figures for a day: the stored Z for a closed day, worked out now for the open one. */
export async function dayReport(tx, tenantId, venueId, dayId) {
  const [day] = await tx`
    SELECT id, business_date::text AS business_date, z_number, opened_at, closed_at, closed_by, declared_cash, close_notes,
           figures, recon_filled_at, recon_error, is_generated
      FROM pos_days WHERE id = ${dayId} AND tenant_id = ${tenantId} AND venue_id = ${venueId}`
  if (!day) throw httpError(404, 'Trading day not found')
  const figures = day.figures || dayFigures(await loadDayChecks(tx, tenantId, venueId, day.id), day.id)
  return { ...day, figures, live: !day.figures }
}

export { isActiveLine }
