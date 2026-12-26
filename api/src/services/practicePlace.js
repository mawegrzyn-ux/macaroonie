// src/services/practicePlace.js
//
// A group's practice location (docs/PRACTICE_LOCATION.md), made by copying one
// of its real ones and brought up to date the same way:
//
//   copyPlace({ tenantId, venueId, name, by })   makes it when there is none
//   removePlace(tenantId)
//
// What the group shares (menus, items, designs, roles) is the same row in both
// and isn't copied. The venue's own rows are, by the list practiceCopy.js has
// for a practice group: a copied row's id is worked out from the real one's and
// the practice location's, so copying again updates the same rows. An id of
// anything not copied stays as it is.

import crypto from 'node:crypto'
import { withTenant } from '../config/db.js'
import { atPractice } from '../config/venueLimit.js'
import { httpError } from '../middleware/error.js'
import { announceMenus, contentHash } from './menuReleases.js'
import { ensureSettings } from './posSvc.js'
import { broadcast } from '../config/ws.js'
import { LEFT_OUT, TABLES, copiedId, readAll, someoneToSignIn, withIds, write } from './practiceCopy.js'

const inBoth = (tenantId, reason, fn) => atPractice('both', reason, () => withTenant(tenantId, async tx => {
  // One at a time, or two asked for at once would both be made.
  await tx`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`
  return fn(tx)
}))

export async function copyPlace({ tenantId, venueId = null, name = 'Practice', by = null, log = null }) {
  const { menuIds, ...told } = await inBoth(tenantId, 'a real location is read and the practice one written', async tx => {
    const [has] = await tx`SELECT venue_id, copied_from FROM practice_venues WHERE tenant_id = ${tenantId}`
    const from = venueId ?? has?.copied_from
    const [real] = await tx`SELECT id, name, timezone, currency, zero_cap_display FROM venues WHERE id = ${from} AND tenant_id = ${tenantId}`
    if (!real || real.id === has?.venue_id) throw httpError(404, 'Pick one of your real locations to copy')
    if (has?.copied_from && has.copied_from !== real.id) throw httpError(422, 'It is a copy of another location. Remove it first, then copy this one.')
    let at = has?.venue_id
    if (at) await tx`UPDATE venues SET timezone = ${real.timezone}, currency = ${real.currency}, zero_cap_display = ${real.zero_cap_display} WHERE id = ${at} AND tenant_id = ${tenantId}`
    else {
      [{ id: at }] = await tx`
        INSERT INTO venues (tenant_id, name, slug, timezone, currency, zero_cap_display)
        VALUES (${tenantId}, ${name}, ${'practice-' + crypto.randomUUID().slice(0, 8)}, ${real.timezone}, ${real.currency}, ${real.zero_cap_display}) RETURNING id`
      await tx`INSERT INTO practice_venues (tenant_id, venue_id, created_by) VALUES (${tenantId}, ${at}, ${by})`
    }
    const rows = await readAll(tx, tenantId, real.id, { own: true })
    const known = new Map([[real.id, at]])
    const reader = copiedId(at, real.id + ' card')
    for (const { t, pk = ['id'], same } of TABLES) {
      if (t === 'venues' || pk[0] !== 'id') continue
      for (const r of rows[t]) known.set(r.id, copiedId(at, r.id))
      if (!same || !rows[t].length) continue
      // What was made there by hand, or starts there by itself, by its name.
      const here = (await tx`SELECT to_jsonb(x) AS r FROM ${tx(t)} x WHERE x.tenant_id = ${tenantId} AND x.venue_id = ${at}`).map(x => x.r)
      const [ids, names] = [new Set(here.map(r => r.id)), new Map(here.map(r => [same(r), r.id]))]
      for (const r of rows[t]) if (!ids.has(copiedId(at, r.id)) && names.has(same(r))) known.set(r.id, names.get(same(r)))
    }
    const idOf = id => known.get(id.toLowerCase()) ?? id

    const parents = { venues: [at] }
    for (const table of TABLES) {
      const { t, from: which, columns, not = [], change = r => r } = table
      if (t !== 'venues') parents[t] = []
      if (t === 'venues' || which === 'group') continue
      const ready = rows[t].map(r => ({
        ...withIds(Object.fromEntries(Object.entries(change(r)).filter(([c]) => (columns ? columns.includes(c) : !LEFT_OUT.has(c) && !not.includes(c)))), idOf),
        tenant_id: tenantId,
      }))
      if (t === 'pos_devices') {
        for (const d of ready) {
          d.settings.receipt_printer_id = null
          if (d.settings.card_reader && d.settings.card_reader !== 'none') d.settings.card_reader = reader
        }
        await tx`
          INSERT INTO pos_card_readers (id, tenant_id, venue_id, provider, name) VALUES (${reader}, ${tenantId}, ${at}, 'test', 'Test card machine')
          ON CONFLICT (id) DO UPDATE SET removed_at = NULL WHERE pos_card_readers.tenant_id = ${tenantId}`
      }
      await write(tx, tenantId, table, ready, parents)
      parents[t] = ready.map(r => r.id)
    }
    for (const m of rows.menus.filter(x => x.print_design_id)) await tx`UPDATE menus SET print_design_id = ${idOf(m.print_design_id)} WHERE id = ${idOf(m.id)} AND tenant_id = ${tenantId}`
    // A menu only that location has: its words in other languages are kept by what they name.
    if (rows.menus.length) {
      const words = (await tx`SELECT lang, key, to_jsonb(x) AS r FROM menu_translations x WHERE tenant_id = ${tenantId}`)
        .filter(w => withIds(w.key, idOf) !== w.key).map(w => ({ ...withIds(w.r, idOf) }))
      await write(tx, tenantId, { t: 'menu_translations', pk: ['tenant_id', 'lang', 'key'] }, words, parents)
    }
    // A place where another device was put there since keeps it.
    for (const l of rows.scene_links.filter(x => rows.pos_devices.some(d => d.id === x.device_id))) {
      await tx`INSERT INTO scene_links (tenant_id, venue_id, place, device_id) VALUES (${tenantId}, ${at}, ${l.place}, ${idOf(l.device_id)}) ON CONFLICT DO NOTHING`
    }
    const live = []
    for (const r of rows.releases) {
      const [menuId, content] = [idOf(r.menu_id), withIds(r.snapshot, idOf)]
      const hash = contentHash(content)
      const [now] = await tx`
        SELECT content_hash FROM menu_releases WHERE tenant_id = ${tenantId} AND menu_id = ${menuId} AND cancelled_at IS NULL AND goes_live_at <= now()
         ORDER BY goes_live_at DESC, created_at DESC LIMIT 1`
      if (now?.content_hash !== hash) await tx`
        INSERT INTO menu_releases (tenant_id, menu_id, snapshot, content_hash, goes_live_at, note, published_by, announced_at)
        VALUES (${tenantId}, ${menuId}, ${tx.json(content)}, ${hash}, now(), 'Copied', ${by}, now())`
      live.push(menuId)
    }
    if (parents.menus.length) await tx`UPDATE menus SET needs_first_release = false WHERE tenant_id = ${tenantId} AND id = ANY(${parents.menus}::uuid[])`
    await ensureSettings(tx, tenantId, at)
    await tx`UPDATE practice_venues SET copied_from = ${real.id}, copied_at = now() WHERE tenant_id = ${tenantId}`
    const [role] = await tx`SELECT id FROM pos_roles WHERE tenant_id = ${tenantId} ORDER BY (SELECT count(*) FROM jsonb_each_text(permissions) p WHERE p.value = 'true') DESC, sort_order LIMIT 1`
    return {
      id: at, made: !has, copied: real.name, devices: rows.pos_devices.length, tables: rows.tables.length, plan: rows.scene_plans.length > 0,
      staff: await someoneToSignIn(tx, tenantId, at, role?.id), menuIds: live,
    }
  })
  announceMenus(tenantId, menuIds, log)
  broadcast('pos:' + told.id, { type: 'pos.config' })
  return told
}

/** Takes it away with everything sold and counted there. Nothing real is touched. */
export const removePlace = tenantId => inBoth(tenantId, 'the practice location is removed', async tx => {
  const [has] = await tx`SELECT venue_id AS id FROM practice_venues WHERE tenant_id = ${tenantId}`
  if (!has) throw httpError(404, 'There is no practice location')
  // What holds a venue back from being deleted, in order.
  await tx`DELETE FROM payments WHERE tenant_id = ${tenantId} AND booking_id IN (SELECT id FROM bookings WHERE venue_id = ${has.id})`
  await tx`DELETE FROM email_log WHERE tenant_id = ${tenantId} AND booking_id IN (SELECT id FROM bookings WHERE venue_id = ${has.id})`
  await tx`DELETE FROM bookings WHERE tenant_id = ${tenantId} AND venue_id = ${has.id}`
  await tx`DELETE FROM pos_card_payments WHERE tenant_id = ${tenantId} AND venue_id = ${has.id} AND kind = 'refund'`
  await tx`DELETE FROM pos_card_payments WHERE tenant_id = ${tenantId} AND venue_id = ${has.id}`
  // A row that would outlive it with no venue (an email's record) would then be there for the real ones.
  // Only what is a venue's own: a design or a website that names it stays, and loses the name.
  const loose = await tx`
    SELECT c.conrelid::regclass::text AS t FROM pg_constraint c JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     WHERE c.contype = 'f' AND c.confrelid = 'venues'::regclass AND c.confdeltype = 'n' AND a.attname = 'venue_id' AND c.connamespace = 'public'::regnamespace`
  for (const { t } of loose) await tx`DELETE FROM ${tx(t)} WHERE tenant_id = ${tenantId} AND venue_id = ${has.id}`
  await tx`DELETE FROM venues WHERE id = ${has.id} AND tenant_id = ${tenantId} AND id IN (SELECT venue_id FROM practice_venues)`
  return { ok: true }
})
