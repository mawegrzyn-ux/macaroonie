// src/services/kioskSvc.js
//
// Self-order kiosks, cloud side (docs/POS.md section 10, shared/kiosk.js).
//
//   kioskConfig()     everything a kiosk needs: its revenue stream's menus
//                     (live versions, photos, calories), the option group
//                     library with the kiosk fields, order types it offers
//                     with what to ask, tax rates, promotions (channel 'pos',
//                     the same as the tills, so the price holds at the
//                     counter), sold out, tags and the allergen notice, its
//                     design and the translations for the design's languages.
//                     No staff and no PINs: a kiosk is a public screen.
//                     `copies` names the design's copy and the menu releases it
//                     was made from, which the kiosk keeps with each visit
//   visitConfig()     the same for a recorded visit played back: the design and
//                     the menus as the guest saw them (migration 401)
//   previewToken() / readPreviewToken()   a signed link for the design
//                     editor's live preview (no pairing needed, 12 hours),
//                     with the menu as published or with its changes not
//                     published yet (migration 188 for share links)
//   unpricedDishes()  dishes a preview's menus list that the kiosk leaves off
//                     (no price of their own, no priced option)
//   menuChanges()     the menus a preview shows whose draft differs from
//                     what is published
//
// Every query filters tenant_id itself.

import { httpError } from '../middleware/error.js'
import { ensureSettings, settingsView, ownVenue, tillMenuData, tillMenus, sha256, liveFields, loadCharges } from './posSvc.js'
import { loadOrderFlows, flowDishIds, withLookFor } from './orderFlowSvc.js'
import { contentKey } from '../../../shared/menuDiff.js'
import { variantRules, itemChoices, isPriced } from '../../../shared/orderPricing.js'
import { venuePromotions, publicPromotion } from './promoSvc.js'
import { ensureTaxDefaults, loadTaxRates, loadOrderTypes, loadStreams } from './taxSvc.js'
import { loadAllergenNotice } from '../routes/menus.js'
import { pullTimes } from '../../../shared/pos/pullTimes.js'
import { normaliseDesign, LANG_CODES } from '../../../shared/kiosk.js'
import { menuTags } from '../../../shared/menuTags.js'
import { venueNow } from '../../../shared/promotions.js'
import { makeLink, readLink } from './previewLinks.js'
import { printLayouts } from './printDesignSvc.js'
import { cardMachineOf } from './cardSvc.js'
import { deviceLoyalty } from './loyaltySvc.js'
import { deviceVouchers } from './voucherSvc.js'
import { loadBrandFonts } from './brandFontsSvc.js'
import { brandSite } from './themeColours.js'
import { brandKit, kioskBrandFromKit } from '../../../shared/themeKit.js'

// The device id a preview runs as (never a real device).
export const PREVIEW_DEVICE_ID = '00000000-0000-4000-8000-00000000000a'

/** The order types a stream offers, in the tenant's order, with what to ask (as the till's streamTypes()). */
function streamOrderTypes(stream, types) {
  const active = types.filter(t => t.is_active !== false)
  if (!stream) return active.map(t => ({ id: t.id, name: t.name, colour: t.colour || null, ask_name: 'off', ask_tent: 'off' }))
  const set = Object.fromEntries((stream.order_types || []).filter(x => x.enabled).map(x => [x.order_type_id, x]))
  return active.filter(t => set[t.id]).map(t => ({
    id: t.id, name: t.name, colour: t.colour || null,
    ask_name: set[t.id].ask_name || 'off', ask_tent: set[t.id].ask_tent || 'off',
    is_default: stream.default_order_type_id === t.id,
  }))
}

/**
 * A kiosk's design row: the one it names, else the tenant's first, else null
 * (the standard look). version_id: its newest copy (kiosk_design_versions,
 * kept by a trigger), read with it so the two always belong together.
 */
async function loadDesign(tx, tenantId, designId) {
  const cols = tx`d.id, d.name, d.settings, (
    SELECT v.id FROM kiosk_design_versions v WHERE v.design_id = d.id AND v.tenant_id = d.tenant_id
     ORDER BY v.saved_at DESC, v.id DESC LIMIT 1) AS version_id`
  const rows = designId
    ? await tx`SELECT ${cols} FROM kiosk_designs d WHERE d.id = ${designId} AND d.tenant_id = ${tenantId}`
    : []
  const [row] = rows.length ? rows
    : await tx`SELECT ${cols} FROM kiosk_designs d WHERE d.tenant_id = ${tenantId} ORDER BY d.created_at LIMIT 1`
  return row || null
}

/**
 * A new design's settings with the group's brand on it (CLAUDE.md rule 33):
 * Brand & theme's colours, fonts and logo (a location's own for its venueId),
 * unless they come with a brand of their own. Ours stand in when the group has
 * set no colour or font.
 */
export async function brandedDesign(tx, tenantId, raw, venueId = null) {
  if (raw?.brand) return raw
  const site = await brandSite(tx, tenantId, venueId)
  const kit = brandKit(site)
  return { ...raw, brand: { ...(kit ? kioskBrandFromKit(kit) : {}), logo_url: site.logo_url } }
}

/** The look of a kiosk while its group has no design: the brand's, like a new design. */
export const standardDesign = async (tx, tenantId, venueId = null) =>
  ({ id: null, name: 'Standard', ...normaliseDesign(await brandedDesign(tx, tenantId, {}, venueId)) })

/**
 * What a kiosk's config was made from, for the visits it records (migration
 * 401): { design_version_id (null for the standard look), release_ids }. A
 * design without a copy gives null, and its visits are recorded without.
 */
const configCopies = (design, releaseIds) => (design && !design.version_id ? null
  : { design_version_id: design?.version_id ?? null, release_ids: releaseIds })

/** Translations for these languages: { lang: { key: text } }. */
export async function loadTranslations(tx, tenantId, langs) {
  const list = (langs || []).filter(l => LANG_CODES.includes(l))
  if (!list.length) return {}
  const rows = await tx`
    SELECT lang, key, text FROM menu_translations
     WHERE tenant_id = ${tenantId} AND lang = ANY(${list}::text[])`
  const out = Object.fromEntries(list.map(l => [l, {}]))
  for (const r of rows) out[r.lang][r.key] = r.text
  return out
}

/**
 * Everything a kiosk works from. device: { id, kind, name, short_code,
 * settings: { revenue_stream_id, design_id, card_reader } }. designOverride
 * (the editor's preview) replaces the stored design's settings. menuVersion
 * 'draft' (previews only) shows the menus with changes not published yet.
 * seen (visitConfig(), a visit played back): { design: its copy's row or null
 * for the standard look, releaseIds } instead of what is live now.
 */
export async function kioskConfig(tx, tenantId, venueId, device, { designOverride = null, preview = false, menuVersion = 'live', seen = null } = {}) {
  const version = preview && menuVersion === 'draft' ? 'draft' : 'live'
  const venue = await ownVenue(tx, tenantId, venueId)
  const settings = await ensureSettings(tx, tenantId, venueId)
  await ensureTaxDefaults(tx, tenantId)
  const ds = device.settings || {}
  const [streams, orderTypes, taxRates, groups, designRow] = await Promise.all([
    loadStreams(tx, tenantId, venueId, { activeOnly: true }),
    loadOrderTypes(tx, tenantId),
    loadTaxRates(tx, tenantId),
    tx`SELECT g.id, COALESCE(g.display_name, g.name) AS name, g.price_mode, g.min_select, g.max_select, g.pos_prefixes, g.allow_repeat, g.on_request,
              g.kiosk_display, g.scale_low, g.scale_high, g.kiosk_pick_photo, g.kiosk_pick_scale,
              g.kiosk_tiles, g.kiosk_pictures, g.kiosk_entrance,
              COALESCE(json_agg(json_build_object('id', o.id, 'label', o.label, 'price_pence', o.price_pence, 'child_group_id', o.child_group_id,
                                                  'image_url', o.image_url, 'photo_url', o.photo_url, 'description', o.description, 'level', o.level)
                ORDER BY o.sort_order, o.label) FILTER (WHERE o.id IS NOT NULL), '[]') AS options
         FROM menu_variant_groups g
         LEFT JOIN menu_variant_options o ON o.group_id = g.id AND o.tenant_id = g.tenant_id
        WHERE g.tenant_id = ${tenantId}
        GROUP BY g.id`,
    seen ? seen.design : loadDesign(tx, tenantId, ds.design_id || null),
  ])
  const design = designRow ? { id: designRow.id, name: designRow.name, ...normaliseDesign(designRow.settings) } : await standardDesign(tx, tenantId, venueId)
  const stream = streams.find(r => r.id === ds.revenue_stream_id) || streams[0] || null
  // The order flows that run on this venue's kiosks (migration 236): the
  // dishes they put on by themselves stay known from a section hidden on
  // the website (a paper bag).
  const flows = await loadOrderFlows(tx, tenantId, venueId, { app: 'kiosk' })
  const { menus, items, section_items, dietary } = await tillMenuData(tx, tenantId, venueId, stream ? [stream] : [], {
    guest: true, allStreams: streams, version, keepIds: new Set(flowDishIds({ list: flows })),
    ...(seen ? { releaseIds: seen.releaseIds } : { channel: 'kiosk' }),
  })
  const tz = venue.timezone || 'Europe/London'
  const promotions = (await venuePromotions(tx, { id: venueId, tenant_id: tenantId }, venueNow(tz).date, 'pos'))
    .map(p => ({ ...publicPromotion(p, { withCode: false }), max_uses: p.max_uses ?? null }))
    .filter(p => p.apply_mode === 'auto')
  const finalDesign = designOverride ? { id: design.id, name: design.name, ...normaliseDesign(designOverride) } : design
  const config = {
    kind: 'kiosk',
    preview,
    menu_version: version,
    venue: { id: venue.id, name: venue.name, timezone: tz },
    // With the order flows that run on this venue's kiosks and the company's
    // charges (they judge the flows' charges; migration 236,
    // shared/pos/orderFlows.js): the kiosk keeps the flows naming it, or
    // every kiosk.
    settings: {
      ...settingsView(settings),
      flows: withLookFor(flows, 'kiosk'),
      charges: await loadCharges(tx, tenantId, venueId),
    },
    // How often this kiosk asks for changes (migration 216).
    pull: pullTimes(settings),
    stream: stream ? { id: stream.id, name: stream.name } : null,
    order_types: streamOrderTypes(stream, orderTypes),
    all_order_types: orderTypes.map(t => ({ id: t.id, name: t.name })),
    tax_rates: taxRates.map(r => ({ ...r, values: r.values[venueId] != null ? { [venueId]: r.values[venueId] } : {} })),
    menus,
    items,
    section_items,
    groups: Object.fromEntries(groups.map(g => [g.id, g])),
    dietary_tags: menuTags(dietary || []).map(t => ({
      code: t.code, label: t.label, kind: t.kind, colour: t.colour, glyph: t.glyph, standard_key: t.standard_key || null,
    })),
    allergen_notice: await loadAllergenNotice(tx, tenantId),
    promotions,
    design: finalDesign,
    // What a visit is played back from (journey.js sends it with each one).
    copies: preview ? null : configCopies(designRow, menus.map(m => m.release_id)),
    // The kiosk receipt design (migration 190): null = the built-in layout.
    print_layouts: { receipt: (await printLayouts(tx, tenantId, venueId)).kiosk_receipt },
    translations: await loadTranslations(tx, tenantId, finalDesign.languages.enabled),
    device: { id: device.id, kind: 'kiosk', name: device.name, short_code: device.short_code, venue_id: venueId, settings: ds },
    // Its card machine (migration 193, services/cardSvc.js). Previews take
    // no money: their card step has its own pretend Approve and Decline.
    card_machine: preview ? null : await cardMachineOf(tx, tenantId, venueId, ds.card_reader),
    // Loyalty on kiosks (migration 211): null = off. Previews show it but
    // never take a reward out.
    loyalty: await deviceLoyalty(tx, tenantId, venueId, 'kiosk'),
    // Gift vouchers on kiosks (K1, voucherSvc deviceVouchers()): null while
    // Vouchers is off, else { spend } (payMethods() offers Gift voucher when
    // the design's pay_voucher is on too). Previews show it but take no hold.
    vouchers: await deviceVouchers(tx, tenantId, venueId, 'kiosk'),
    // The group's own fonts the design names (brand fonts, migration 377):
    // the kiosk writes their @font-face rules (KioskApp.jsx, shared/brandFonts.js).
    fonts: (await loadBrandFonts(tx, tenantId)).filter(f => f.family === finalDesign.brand?.font_heading || f.family === finalDesign.brand?.font_body),
  }
  config.version = sha256(JSON.stringify(config)).slice(0, 16)
  // Sold out and the prices stamp come after the version (liveFields() in posSvc.js).
  return Object.assign(config, await liveFields(tx, tenantId, venueId))
}

// ── Preview links (services/previewLinks.js) ─────────────────────

const PREVIEW_HOURS = 12

/**
 * A link token for previewing a design at a venue (with one of its revenue
 * streams; menu 'live' | 'draft'), or with visitId for playing that visit
 * back as the guest saw it.
 */
export function previewToken({ tenantId, venueId, designId, streamId = null, menu = 'live', visitId = null }) {
  return makeLink('kiosk', { t: tenantId, v: venueId, d: designId, s: streamId, ...(menu === 'draft' ? { m: 'draft' } : {}), ...(visitId ? { x: visitId } : {}) }, PREVIEW_HOURS)
}

/** { tenantId, venueId, designId, streamId, menuVersion, visitId } for a valid, unexpired token, else null. */
export async function readPreviewToken(token) {
  const p = await readLink('kiosk', token)
  return p ? { tenantId: p.t, venueId: p.v, designId: p.d, streamId: p.s || null, menuVersion: p.m === 'draft' ? 'draft' : 'live', visitId: p.x || null } : null
}

/**
 * The config a recorded visit is played back with: its design's copy and the
 * menu releases the kiosk was showing (migration 401), or null when the visit
 * was recorded without them or its recording has been cleared. What has no
 * copies is as it is now: offers, taxes, order types, the words in other
 * languages and the option group library (pictures, choices in a choice).
 */
export async function visitConfig(tx, tenantId, visitId) {
  const [v] = await tx`
    SELECT s.venue_id, s.revenue_stream_id, s.release_ids, c.id AS copy_id, c.design_id, c.name, c.settings
      FROM kiosk_sessions s
      LEFT JOIN kiosk_design_versions c ON c.id = s.design_version_id AND c.tenant_id = s.tenant_id
     WHERE s.tenant_id = ${tenantId} AND s.id = ${visitId} AND s.release_ids IS NOT NULL AND s.events IS NOT NULL`
  if (!v) return null
  const design = v.copy_id ? { id: v.design_id, name: v.name, settings: v.settings } : null
  const config = await kioskConfig(tx, tenantId, v.venue_id, previewDevice({ designId: v.design_id, streamId: v.revenue_stream_id }), {
    preview: true, seen: { design, releaseIds: v.release_ids },
  })
  // Sold out is the guest's own, from the recording (journey.js `off`), not today's.
  return { ...config, sold_out: [] }
}

/**
 * The menus a kiosk preview at this venue (as this revenue stream, else the
 * first) shows, as published or as the draft, whose draft isn't what is
 * published: [{ id, name }]. A menu only in one of the two (new, not
 * published yet, or no longer shown here) counts.
 */
export async function menuChanges(tx, tenantId, venueId, streamId) {
  const streams = await loadStreams(tx, tenantId, venueId, { activeOnly: true })
  const stream = streams.find(r => r.id === streamId) || streams[0] || null
  const list = stream ? [stream] : []
  const [live, draft] = await Promise.all([
    tillMenus(tx, tenantId, venueId, list, 'live'),
    tillMenus(tx, tenantId, venueId, list, 'draft'),
  ])
  const liveBy = new Map(live.map(m => [m.id, m]))
  const draftBy = new Map(draft.map(m => [m.id, m]))
  const out = []
  for (const m of draft) {
    const l = liveBy.get(m.id)
    if (!l || contentKey(l) !== contentKey(m)) out.push({ id: m.id, name: m.name })
  }
  for (const m of live) if (!draftBy.has(m.id)) out.push({ id: m.id, name: m.name })
  return out
}

/**
 * The dishes a kiosk at this venue leaves off its menu because it can't
 * price them (tillMenuData() with guest: no price of their own and no
 * priced option to choose), in the menus it shows: [{ id, name, menu }].
 * The design editor names them, so a dish missing from the kiosk isn't a
 * mystery.
 */
export async function unpricedDishes(tx, tenantId, venueId, streamId, version = 'live') {
  const streams = await loadStreams(tx, tenantId, venueId, { activeOnly: true })
  const stream = streams.find(r => r.id === streamId) || streams[0] || null
  const out = []
  const seen = new Set()
  for (const m of await tillMenus(tx, tenantId, venueId, stream ? [stream] : [], version)) {
    const rules = variantRules(m)
    for (const s of m.sections || []) {
      if ((s.visibility || 'show') !== 'show') continue
      for (const it of s.items || []) {
        if (seen.has(it.id) || isPriced(it, itemChoices(it, rules))) continue
        seen.add(it.id)
        out.push({ id: it.id, name: it.name, menu: m.name })
      }
    }
  }
  return out
}

/** The preview's device: not paired, test card reader, the stream and design the editor picked. */
export function previewDevice({ designId, streamId }) {
  return { id: PREVIEW_DEVICE_ID, kind: 'kiosk', name: 'Preview', short_code: 'KS', settings: { revenue_stream_id: streamId, design_id: designId, card_reader: 'preview' } }
}

/**
 * A design as saved: normalised, with the sections, dishes, order types and
 * option groups it names kept only when they are the tenant's (sections left
 * off, section tiles, banner and tile links, "Anything else?" dishes, order
 * type buttons, option groups with their own look).
 */
export async function ownDesign(tx, tenantId, raw) {
  const d = normaliseDesign(raw)
  const m = d.menu
  const links = [...m.banners, ...m.featured].map(x => x.link)
  const sectionIds = [...new Set([...m.hidden_section_ids, ...m.section_tiles.map(t => t.section_id), ...links.filter(l => l.kind === 'section').map(l => l.id)])]
  const itemIds = [...new Set([...d.checkout.upsell_item_ids, ...links.filter(l => l.kind === 'item').map(l => l.id)])]
  const typeIds = [...new Set([...Object.keys(d.start.type_cards), ...d.done.types.map(x => x.order_type_id)])]
  const groupIds = d.options.group_looks.map(x => x.group_id)
  const [sections, items, types, groups] = await Promise.all([
    sectionIds.length ? tx`SELECT id FROM menu_sections WHERE tenant_id = ${tenantId} AND id = ANY(${sectionIds}::uuid[])` : [],
    itemIds.length ? tx`SELECT id FROM menu_items WHERE tenant_id = ${tenantId} AND id = ANY(${itemIds}::uuid[])` : [],
    typeIds.length ? tx`SELECT id FROM order_types WHERE tenant_id = ${tenantId} AND id = ANY(${typeIds}::uuid[])` : [],
    groupIds.length ? tx`SELECT id FROM menu_variant_groups WHERE tenant_id = ${tenantId} AND id = ANY(${groupIds}::uuid[])` : [],
  ])
  const okSection = new Set(sections.map(r => r.id))
  const okItem = new Set(items.map(r => r.id))
  const okType = new Set(types.map(r => r.id))
  const okGroup = new Set(groups.map(r => r.id))
  const keepLink = l => ((l.kind === 'section' ? okSection : okItem).has(l.id) || l.kind === 'none' ? l : { kind: 'none', id: null })
  return {
    ...d,
    start: { ...d.start, type_cards: Object.fromEntries(Object.entries(d.start.type_cards).filter(([id]) => okType.has(id))) },
    menu: {
      ...m,
      hidden_section_ids: m.hidden_section_ids.filter(id => okSection.has(id)),
      section_tiles: m.section_tiles.filter(t => okSection.has(t.section_id)),
      banners: m.banners.map(b => ({ ...b, link: keepLink(b.link) })),
      featured: m.featured.map(f => ({ ...f, link: keepLink(f.link) })),
    },
    checkout: { ...d.checkout, upsell_item_ids: d.checkout.upsell_item_ids.filter(id => okItem.has(id)) },
    options: { ...d.options, group_looks: d.options.group_looks.filter(x => okGroup.has(x.group_id)) },
    done: { ...d.done, types: d.done.types.filter(x => okType.has(x.order_type_id)) },
  }
}

export async function checkDesign(tx, tenantId, id) {
  const [d] = await tx`SELECT id, name, settings FROM kiosk_designs WHERE id = ${id} AND tenant_id = ${tenantId}`
  if (!d) throw httpError(404, 'Kiosk design not found')
  return d
}
