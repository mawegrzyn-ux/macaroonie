// src/services/practiceCopy.js
//
// Copies one restaurant (a group's venue) into a practice group
// (services/practice.js; docs/RESTAURANT_SCENE.md 8), so that what is tried out
// there starts from its real menus, tills, kiosks, kitchen, signage screens and
// floor plan.
//
//   practiceSources()                 the groups and venues there are to copy
//   copyToPractice({ to, venueId, by })
//
// Rows are read as the group they are from and written as the practice group,
// each in its own withTenant(). A row's new id is worked out from its old one,
// so copying again updates the same rows, and what was sold and linked in the
// practice group still points at them. Every id inside a row (columns, lists,
// jsonb, 'item:<id>:name' keys) goes through the same rule, whether what it
// names is copied or not: an id of the real group is never written, and one
// that names nothing here reads as something removed. Addresses (anything with
// a slash) are left alone: pictures are shown from where they are.
//
// Never copied: people (staff, customers, logins), sales, stock, prices from
// suppliers, keys and secrets, card machines, printers. The tables and their
// columns are named here on purpose, so a new column with something private in
// it is looked at first: LEFT_OUT, and `not` on a table.

import crypto from 'node:crypto'
import { systemSql, withTenant } from '../config/db.js'
import { httpError } from '../middleware/error.js'
import { announceMenus, contentHash } from './menuReleases.js'
import { isPracticeGroup } from './practice.js'
import { ensureSettings } from './posSvc.js'
import { hashPin, weakPin } from '../../../shared/pos/pin.js'
import { copiedId, withIds } from '../utils/copiedIds.js'
import { broadcast } from '../config/ws.js'
import { roomForCopies, tenantRoom } from './screenSvc.js'
import { copyModels, modelFiles } from './sceneModels.js'
import { saveLinks } from './sceneSvc.js'

export { copiedId, withIds }
export const LEFT_OUT = new Set(['tenant_id', 'created_by', 'updated_by', 'updated_at'])

const name = r => String(r.name).trim().toLowerCase()

/**
 * What is copied, in the order it is written.
 *   from   which rows: 'group', 'venue' (venue_id), 'both' (the venue's and the
 *          group's own), or [column, table]: those of the rows copied from it
 *   same   the row it already is in the practice group (at the same venue), by
 *          this rather than by id: what every new group starts with, or made there by hand
 *   whole  the copied parents' rows here are replaced: one gone there goes here
 *   pk     what makes a row, when not `id`
 *   not    columns left as they are, or empty
 *   only   which rows to leave
 */
export const TABLES = [
  { t: 'venues', from: 'venue', same: r => r.slug, not: ['google_place_id', 'is_training'] },
  { t: 'tax_rates', from: 'group', same: name, oneDefault: true },
  { t: 'tax_rate_values', from: 'venue', pk: ['tax_rate_id', 'venue_id'], whole: true },
  { t: 'order_types', from: 'group', same: name },
  { t: 'menu_dietary_tags', from: 'group', same: r => r.standard_key || r.code },
  { t: 'menu_allergen_notice', from: 'group', pk: ['tenant_id'] },
  { t: 'pos_courses', from: 'group', same: name },
  { t: 'pos_roles', from: 'group', same: name },
  { t: 'pos_discounts', from: 'group' },
  { t: 'pos_charges', from: 'group' },
  { t: 'menu_variant_groups', from: 'group' },
  { t: 'menu_variant_options', from: ['group_id', 'menu_variant_groups'], whole: true },
  // Its print design comes after the menu itself.
  { t: 'menus', from: 'both', same: r => r.slug, not: ['print_design_id', 'needs_first_release'] },
  { t: 'menu_sections', from: ['menu_id', 'menus'], whole: true },
  { t: 'menu_items', from: ['section_id', 'menu_sections'], whole: true },
  { t: 'menu_item_variants', from: ['item_id', 'menu_items'], whole: true },
  { t: 'menu_item_dietary', from: ['item_id', 'menu_items'], pk: ['item_id', 'tag_id'], whole: true },
  { t: 'menu_item_variant_groups', from: ['item_id', 'menu_items'], pk: ['item_id', 'group_id'], whole: true },
  { t: 'menu_item_variant_prices', from: ['item_id', 'menu_items'], pk: ['item_id', 'option_id'], whole: true },
  { t: 'menu_item_option_codes', from: ['item_id', 'menu_items'], pk: ['item_id', 'option_id'], whole: true },
  { t: 'menu_callouts', from: ['menu_id', 'menus'], whole: true },
  { t: 'menu_print_designs', from: ['menu_id', 'menus'], whole: true },
  { t: 'menu_translations', from: 'group', pk: ['tenant_id', 'lang', 'key'] },
  { t: 'menu_times', from: 'venue', pk: ['venue_id', 'menu_id'], whole: true },
  { t: 'pos_revenue_streams', from: 'venue', same: name },
  { t: 'pos_stream_order_types', from: ['stream_id', 'pos_revenue_streams'], pk: ['stream_id', 'order_type_id'], whole: true },
  { t: 'pos_charge_rules', from: 'venue', pk: ['charge_id', 'revenue_stream_id', 'order_type_id'], whole: true },
  { t: 'venue_sections', from: 'venue', same: name },
  { t: 'floor_areas', from: 'venue', same: name },
  { t: 'tables', from: 'venue', same: r => String(r.label).trim().toLowerCase(), only: r => !r.is_unallocated },
  { t: 'pos_till_layouts', from: 'group' },
  { t: 'pos_order_flows', from: 'group' },
  { t: 'kiosk_designs', from: 'group', not: ['share_token', 'share_venue_id', 'share_stream_id', 'share_expires_at', 'share_created_at', 'share_created_by', 'share_views', 'share_last_viewed_at', 'share_menu'] },
  { t: 'kds_designs', from: 'group', same: name, oneDefault: true },
  { t: 'kds_stations', from: 'venue', same: name, change: r => ({ ...r, settings: { ...r.settings, printer_id: null } }) },
  { t: 'kds_flows', from: 'both', same: name },
  { t: 'kds_flow_edges', from: ['flow_id', 'kds_flows'], whole: true },
  // The practice venue keeps its own PIN salt; the cash-up, delivery apps and a hub are the real venue's.
  { t: 'pos_settings', from: 'venue', pk: ['venue_id'], not: ['pin_salt', 'recon_map', 'recon_auto_fill', 'kds_gloriafood', 'kds_gloriafood_types', 'kds_gloriafood_lead_mins', 'kds_flow_switched_at', 'kds_flow_switched_by', 'hub_first'] },
  { t: 'scene_plans', from: 'venue', pk: ['venue_id'], change: r => ({ ...r, version: crypto.randomUUID() }) },
  // Each as a device not linked yet: switched on in the picture, its code makes it this one.
  { t: 'pos_devices', from: 'venue', columns: ['id', 'venue_id', 'kind', 'name', 'short_code', 'settings', 'created_at'], only: r => ['terminal', 'kiosk', 'kds'].includes(r.kind) && !r.revoked_at && !r.scene_place },
  { t: 'screen_designs', from: 'both' },
  { t: 'screen_playlists', from: 'both' },
  { t: 'screen_playlist_items', from: ['playlist_id', 'screen_playlists'], whole: true },
  { t: 'screen_walls', from: 'venue' },
  // Each with no TV yet: one linked to it there stays (roomForCopies() first).
  { t: 'screens', from: 'venue', columns: ['id', 'venue_id', 'name', 'short_code', 'width', 'height', 'rotation', 'fit', 'playlist_id', 'design_id', 'wall_id', 'wall_col', 'wall_row', 'place', 'sort_order', 'created_at'] },
]

/** The tables copied, by name. */
export const COPIED = TABLES.map(t => t.t)

/** The groups with a venue to copy, never a practice group's. */
export async function practiceSources() {
  return systemSql`
    SELECT t.id, t.name, json_agg(json_build_object('id', v.id, 'name', v.name) ORDER BY v.name) AS venues
      FROM tenants t JOIN venues v ON v.tenant_id = t.id AND v.is_active
     WHERE t.is_active AND NOT t.is_practice
     GROUP BY t.id ORDER BY t.name`
}

/** The group's rows, by table, as they are. `own`: only the venue's own, for a copy inside the group (practicePlace.js). */
export async function readAll(tx, tenantId, venueId, { own = false } = {}) {
  const out = {}
  for (const { t, from, only = () => true } of TABLES) {
    const table = tx(t)
    const where = t === 'venues' ? tx`x.id = ${venueId}`
      : from === 'group' ? (own ? tx`false` : tx`true`)
        : from === 'venue' || (own && from === 'both') ? tx`x.venue_id = ${venueId}`
          : from === 'both' ? tx`(x.venue_id = ${venueId} OR x.venue_id IS NULL)`
            : tx`x.${tx(from[0])} = ANY(${out[from[1]].map(r => r.id)}::uuid[])`
    const rows = await tx`SELECT to_jsonb(x) AS r FROM ${table} x WHERE x.tenant_id = ${tenantId} AND ${where}`
    out[t] = rows.map(x => x.r).filter(only)
  }
  out.scene_links = await tx`
    SELECT place, device_id, screen_id FROM scene_links WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}`
  // What guests see now: the newest release already live of each menu.
  out.releases = await tx`
    SELECT DISTINCT ON (menu_id) menu_id, snapshot FROM menu_releases
     WHERE tenant_id = ${tenantId} AND cancelled_at IS NULL AND goes_live_at <= now() AND menu_id = ANY(${out.menus.map(m => m.id)}::uuid[])
     ORDER BY menu_id, goes_live_at DESC, created_at DESC`
  return out
}

const quoted = (tx, columns) => tx.unsafe(columns.map(c => '"' + c + '"').join(', '))

export async function write(tx, to, { t, pk = ['id'], whole, from, oneDefault }, rows, parents) {
  const table = tx(t)
  if (whole) {
    const [column, ids] = Array.isArray(from) ? [from[0], parents[from[1]]] : ['venue_id', parents.venues]
    const keep = pk[0] === 'id' ? rows.map(r => r.id) : []
    await tx`
      DELETE FROM ${table} x WHERE x.tenant_id = ${to} AND x.${tx(column)} = ANY(${ids}::uuid[])
       ${keep.length ? tx`AND NOT (x.id = ANY(${keep}::uuid[]))` : tx``}`
  }
  if (!rows.length) return
  if (oneDefault) await tx`UPDATE ${table} SET is_default = false WHERE tenant_id = ${to} AND is_default`
  const columns = Object.keys(rows[0])
  const set = columns.filter(c => !pk.includes(c) && c !== 'tenant_id')
  await tx`
    INSERT INTO ${table} (${quoted(tx, columns)})
    SELECT ${quoted(tx, columns)} FROM jsonb_populate_recordset(NULL::${table}, ${tx.json(rows)})
    ON CONFLICT (${quoted(tx, pk)}) ${set.length
      ? tx`DO UPDATE SET ${tx.unsafe(set.map(c => `"${c}" = EXCLUDED."${c}"`).join(', '))} WHERE ${table}.tenant_id = ${to}`
      : tx`DO NOTHING`}`
}

/**
 * What stands where on the real one's floor plan stands there in the copy. A
 * place where another device was put since keeps it, as it may be in use; a
 * signage screen hangs where the real one does.
 */
export async function copyLinks(tx, to, venueId, rows, idOf) {
  const [devices, screens] = [rows.pos_devices, rows.screens].map(l => new Set(l.map(r => r.id)))
  for (const l of rows.scene_links.filter(x => devices.has(x.device_id))) {
    await tx`INSERT INTO scene_links (tenant_id, venue_id, place, device_id) VALUES (${to}, ${venueId}, ${l.place}, ${idOf(l.device_id)}) ON CONFLICT DO NOTHING`
  }
  const hung = rows.scene_links.filter(x => screens.has(x.screen_id))
  if (hung.length) await saveLinks(tx, to, venueId, hung.map(l => ({ place: l.place, screen_id: idOf(l.screen_id) })))
}

/** Someone to sign in to the tills with, when nobody at the practice venue has a PIN: { name, pin }, the PIN told once. */
export async function someoneToSignIn(tx, to, venueId, roleId) {
  const settings = await ensureSettings(tx, to, venueId)
  const [has] = await tx`SELECT 1 FROM cash_staff WHERE tenant_id = ${to} AND venue_id = ${venueId} AND is_active AND pos_pin_hash IS NOT NULL LIMIT 1`
  if (has) return null
  let pin
  do pin = String(crypto.randomInt(1000, 10_000)); while (weakPin(pin))
  const who = 'Practice'
  await tx`
    INSERT INTO cash_staff (tenant_id, venue_id, name, pos_pin_hash, pos_role_id)
    VALUES (${to}, ${venueId}, ${who}, ${await hashPin(pin, settings.pin_salt)}, ${roleId ?? null})`
  return { name: who, pin }
}

/**
 * Copies the venue. Refused unless `to` is a practice group and the venue is
 * another, real group's: written over a real group this would replace its menus.
 */
export async function copyToPractice({ to, venueId, by = null, log = null }) {
  if (!await isPracticeGroup(to)) throw httpError(422, 'Only a practice group can be copied into')
  const [source] = await systemSql`
    SELECT v.tenant_id, t.is_practice FROM venues v JOIN tenants t ON t.id = v.tenant_id WHERE v.id = ${venueId}`
  if (!source) throw httpError(404, 'Venue not found')
  if (source.is_practice || source.tenant_id === to) throw httpError(422, 'Pick a venue of a real restaurant group')
  const rows = await withTenant(source.tenant_id, async tx => {
    const all = await readAll(tx, source.tenant_id, venueId)
    // Its files, which its plan names: they aren't written as rows of text like the rest.
    return { ...all, scene_models: await modelFiles(tx, source.tenant_id, all.scene_plans.map(r => r.plan)) }
  })

  const out = await withTenant(to, async tx => {
    // One copy into a group at a time, and only while it is still for practice.
    const [t] = await tx`SELECT is_practice FROM tenants WHERE id = ${to} FOR UPDATE`
    if (!t?.is_practice) throw httpError(422, 'Only a practice group can be copied into')
    const known = new Map([[source.tenant_id, to]])
    const idOf = id => known.get(id.toLowerCase()) || copiedId(to, id)

    // What the practice group has already, told apart by more than its id.
    for (const { t: table, same } of TABLES.filter(x => x.same)) {
      const key = r => same(r) + ' ' + (r.venue_id || '')
      const here = new Map((await tx`SELECT to_jsonb(x) AS r FROM ${tx(table)} x WHERE x.tenant_id = ${to}`).map(x => [key(x.r), x.r.id]))
      const ids = new Set(here.values())
      for (const r of rows[table]) {
        const k = key(withIds(r, idOf))
        // Copied before and renamed since: still the row it was.
        if (here.has(k) && !ids.has(copiedId(to, r.id))) { known.set(r.id, here.get(k)); here.delete(k) }
      }
    }

    // The test card machine stands in for a real one.
    const venue = idOf(venueId)
    const reader = copiedId(to, venueId + ' card')
    const parents = {}
    for (const table of TABLES) {
      const { t: name, columns, not = [], change = r => r } = table
      const ready = rows[name].map(r => {
        const kept = Object.entries(change(r)).filter(([c]) => (columns ? columns.includes(c) : !LEFT_OUT.has(c) && !not.includes(c)))
        return { ...withIds(Object.fromEntries(kept), idOf), tenant_id: to }
      })
      if (name === 'pos_devices') {
        for (const d of ready) {
          d.settings.receipt_printer_id = null
          if (d.settings.card_reader && d.settings.card_reader !== 'none') d.settings.card_reader = reader
        }
        if (ready.some(d => d.settings.card_reader === reader)) await tx`
          INSERT INTO pos_card_readers (id, tenant_id, venue_id, provider, name) VALUES (${reader}, ${to}, ${venue}, 'test', 'Test card machine')
          ON CONFLICT (id) DO UPDATE SET removed_at = NULL WHERE pos_card_readers.tenant_id = ${to}`
      }
      if (name === 'screens') await roomForCopies(tx, to, venue, ready, parents.screen_walls)
      await write(tx, to, table, ready, parents)
      parents[name] = ready.map(r => r.id)
    }
    for (const m of rows.menus.filter(x => x.print_design_id)) {
      await tx`UPDATE menus SET print_design_id = ${idOf(m.print_design_id)} WHERE id = ${idOf(m.id)} AND tenant_id = ${to}`
    }
    await copyLinks(tx, to, venue, rows, idOf)
    await copyModels(tx, to, rows.scene_models, idOf)

    const live = []
    for (const r of rows.releases) {
      const menuId = idOf(r.menu_id)
      const content = withIds(r.snapshot, idOf)
      const hash = contentHash(content)
      const [now] = await tx`
        SELECT content_hash FROM menu_releases WHERE tenant_id = ${to} AND menu_id = ${menuId} AND cancelled_at IS NULL AND goes_live_at <= now()
         ORDER BY goes_live_at DESC, created_at DESC LIMIT 1`
      if (now?.content_hash !== hash) await tx`
        INSERT INTO menu_releases (tenant_id, menu_id, snapshot, content_hash, goes_live_at, note, published_by, announced_at)
        VALUES (${to}, ${menuId}, ${tx.json(content)}, ${hash}, now(), 'Copied', ${by}, now())`
      live.push(menuId)
    }
    if (parents.menus.length) await tx`UPDATE menus SET needs_first_release = false WHERE tenant_id = ${to} AND id = ANY(${parents.menus}::uuid[])`

    const [role] = await tx`SELECT id FROM pos_roles WHERE tenant_id = ${to} ORDER BY (SELECT count(*) FROM jsonb_each_text(permissions) p WHERE p.value = 'true') DESC, sort_order LIMIT 1`
    return {
      menuIds: live, venue_id: venue, venue_name: rows.venues[0].name,
      menus: rows.menus.length, dishes: rows.menu_items.length, devices: rows.pos_devices.length, screens: rows.screens.length, plan: rows.scene_plans.length > 0,
      staff: await someoneToSignIn(tx, to, venue, role?.id),
    }
  })
  const { menuIds, ...told } = out
  announceMenus(to, menuIds, log)
  broadcast(tenantRoom(to), { type: 'screens.changed' })
  return told
}
