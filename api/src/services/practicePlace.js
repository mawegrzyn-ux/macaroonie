// src/services/practicePlace.js
//
// A venue's practice copy (docs/PRACTICE_LOCATION.md), one for each venue that
// wants it, made and brought up to date the same way:
//
//   copyPlace({ tenantId, venueId, by })   makes the venue's copy when it has none
//   removePlace(tenantId, id)
//
// The venue's staff are at its copy with their names, till roles and own PINs
// (its PIN salt is the venue's), and nothing of their pay. One PIN more, the
// same at every copy of the group, is for whoever has none.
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
import { hashPin, weakPin } from '../../../shared/pos/pin.js'
import { SAMPLE_PLAN } from '../../../shared/scene/plans/sample.js'
import { LEFT_OUT, TABLES, copiedId, copyLinks, readAll, withIds, write } from './practiceCopy.js'
import { keepPlan } from './sceneSvc.js'
import { roomForCopies, tenantRoom } from './screenSvc.js'

const inBoth = (tenantId, reason, fn) => atPractice('both', reason, () => withTenant(tenantId, async tx => {
  // One at a time, or two asked for at once would both be made.
  await tx`SELECT id FROM tenants WHERE id = ${tenantId} FOR UPDATE`
  return fn(tx)
}))

const nameOf = real => real.name + ' (practice)'

/** A PIN nobody at the group's venues has. */
async function freePin(tx, tenantId) {
  const salts = await tx`
    SELECT p.pin_salt AS salt, array_agg(s.pos_pin_hash) AS taken FROM pos_settings p JOIN cash_staff s ON s.venue_id = p.venue_id AND s.tenant_id = p.tenant_id
     WHERE p.tenant_id = ${tenantId} AND s.pos_pin_hash IS NOT NULL GROUP BY p.venue_id, p.pin_salt`
  for (;;) {
    const pin = String(crypto.randomInt(1000, 10_000))
    if (weakPin(pin)) continue
    const same = await Promise.all(salts.map(async x => x.taken.includes(await hashPin(pin, x.salt))))
    if (!same.some(Boolean)) return pin
  }
}

/** The venue's people at its copy, and the one who signs in with the group's practice PIN. */
async function copyStaff(tx, { tenantId, from, at, salt, pin }) {
  const now = await ensureSettings(tx, tenantId, at)
  const people = await tx`
    SELECT id, name, is_active, sort_order, left_on::text AS left_on, pos_role_id, pos_pin_hash FROM cash_staff WHERE tenant_id = ${tenantId} AND venue_id = ${from}`
  // A PIN is found by its hash with the venue's salt: one set here with another salt opens nothing any more.
  const use = salt || now.pin_salt
  await tx`UPDATE cash_staff SET pos_pin_hash = NULL WHERE tenant_id = ${tenantId} AND venue_id = ${at} AND (${use !== now.pin_salt} OR id = ANY(${people.map(p => copiedId(at, p.id))}::uuid[]) OR name = 'Practice')`
  // The one an earlier version made with a PIN of its own.
  await tx`UPDATE cash_staff SET is_active = false WHERE tenant_id = ${tenantId} AND venue_id = ${at} AND name = 'Practice' AND id <> ${copiedId(at, 'Practice')}`
  if (use !== now.pin_salt) await tx`UPDATE pos_settings SET pin_salt = ${use} WHERE tenant_id = ${tenantId} AND venue_id = ${at}`
  const mine = await hashPin(pin, use)
  for (const p of people) {
    // Someone whose own PIN is the practice one signs in as Practice.
    const own = p.pos_pin_hash === mine ? null : p.pos_pin_hash
    await tx`
      INSERT INTO cash_staff (id, tenant_id, venue_id, name, is_active, sort_order, left_on, pos_role_id, pos_pin_hash)
      VALUES (${copiedId(at, p.id)}, ${tenantId}, ${at}, ${p.name}, ${p.is_active}, ${p.sort_order}, ${p.left_on}, ${p.pos_role_id}, ${own})
      ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, is_active = EXCLUDED.is_active, sort_order = EXCLUDED.sort_order, left_on = EXCLUDED.left_on,
        pos_role_id = EXCLUDED.pos_role_id, pos_pin_hash = EXCLUDED.pos_pin_hash WHERE cash_staff.tenant_id = ${tenantId}`
  }
  const [role] = await tx`SELECT id FROM pos_roles WHERE tenant_id = ${tenantId} ORDER BY (SELECT count(*) FROM jsonb_each_text(permissions) p WHERE p.value = 'true') DESC, sort_order LIMIT 1`
  await tx`
    INSERT INTO cash_staff (id, tenant_id, venue_id, name, pos_pin_hash, pos_role_id) VALUES (${copiedId(at, 'Practice')}, ${tenantId}, ${at}, 'Practice', ${mine}, ${role?.id ?? null})
    ON CONFLICT (id) DO UPDATE SET is_active = true, left_on = NULL, pos_pin_hash = EXCLUDED.pos_pin_hash, pos_role_id = EXCLUDED.pos_role_id WHERE cash_staff.tenant_id = ${tenantId}`
  return people.filter(p => p.is_active && !p.left_on).length
}

export async function copyPlace({ tenantId, venueId, by = null, log = null }) {
  const { menuIds, ...told } = await inBoth(tenantId, 'a real location is read and the practice one written', async tx => {
    const [real] = await tx`
      SELECT id, name, timezone, currency, zero_cap_display, is_training FROM venues v WHERE id = ${venueId} AND tenant_id = ${tenantId}
         AND NOT EXISTS (SELECT 1 FROM practice_venues p WHERE p.venue_id = v.id)`
    if (!real) throw httpError(404, 'Pick one of your real venues to copy')
    if (real.is_training) throw httpError(422, real.name + ' is for training already: practise there', { code: 'training' })
    const copies = await tx`SELECT venue_id, copied_from, pin FROM practice_venues WHERE tenant_id = ${tenantId}`
    const has = copies.find(c => c.copied_from === real.id)
    const pin = copies.find(c => c.pin)?.pin ?? await freePin(tx, tenantId)
    let at = has?.venue_id
    if (at) await tx`UPDATE venues SET name = ${nameOf(real)}, timezone = ${real.timezone}, currency = ${real.currency}, zero_cap_display = ${real.zero_cap_display} WHERE id = ${at} AND tenant_id = ${tenantId}`
    else {
      [{ id: at }] = await tx`
        INSERT INTO venues (tenant_id, name, slug, timezone, currency, zero_cap_display)
        VALUES (${tenantId}, ${nameOf(real)}, ${'practice-' + crypto.randomUUID().slice(0, 8)}, ${real.timezone}, ${real.currency}, ${real.zero_cap_display}) RETURNING id`
      await tx`INSERT INTO practice_venues (tenant_id, venue_id, copied_from, created_by) VALUES (${tenantId}, ${at}, ${real.id}, ${by})`
    }
    await tx`UPDATE practice_venues SET pin = ${pin} WHERE tenant_id = ${tenantId}`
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
      if (t === 'screens') {
        // Its number is counted apart from the real ones' (migration 424).
        for (const s of ready) s.practice_venue_id = at
        await roomForCopies(tx, tenantId, at, ready, parents.screen_walls, at)
      }
      if (t === 'scene_plans' && ready.length) {
        // What was tried out there isn't lost: it is one of its earlier plans.
        const [now] = await tx`SELECT plan = ${tx.json(ready[0].plan)}::jsonb AS same FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${at}`
        if (now && !now.same) await keepPlan(tx, tenantId, at)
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
    // With none of its own there is still a floor to stand the devices on.
    if (!rows.scene_plans.length) await tx`INSERT INTO scene_plans (venue_id, tenant_id, plan, updated_by) VALUES (${at}, ${tenantId}, ${tx.json(SAMPLE_PLAN)}, ${by}) ON CONFLICT (venue_id) DO NOTHING`
    await copyLinks(tx, tenantId, at, rows, idOf)
    const staff = await copyStaff(tx, { tenantId, from: real.id, at, salt: rows.pos_settings[0]?.pin_salt, pin })
    await tx`UPDATE practice_venues SET copied_at = now() WHERE venue_id = ${at} AND tenant_id = ${tenantId}`
    return {
      id: at, made: !has, copied: real.name, devices: rows.pos_devices.length, screens: rows.screens.length, tables: rows.tables.length, plan: rows.scene_plans.length > 0,
      staff, pin, menuIds: live,
    }
  })
  announceMenus(tenantId, menuIds, log)
  broadcast('pos:' + told.id, { type: 'pos.config' })
  broadcast(tenantRoom(tenantId), { type: 'screens.changed' })
  return told
}

/** Takes it away with everything sold and counted there. Nothing real is touched. */
export const removePlace = (tenantId, id) => inBoth(tenantId, 'the practice location is removed', async tx => {
  const [has] = await tx`SELECT venue_id AS id FROM practice_venues WHERE tenant_id = ${tenantId} AND venue_id = ${id}`
  if (!has) throw httpError(404, 'That practice copy is gone already')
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
