// src/services/sceneSvc.js
//
// Which device stands at which place on a venue's floor plan (scene_links,
// migration 412; docs/RESTAURANT_SCENE.md), for the routes that change it; the
// plans kept from before; and a practice copy's layout used at its live venue
// (29 there), which happens only when someone asks for it.

import { httpError } from '../middleware/error.js'
import { copiedId } from '../utils/copiedIds.js'
import { compareLines, comparePlans } from '../../../shared/scene/compare.js'
import { lostPlaces, placeDevices, placesOf } from '../../../shared/scene/places.js'

const KEPT = 10 // plans kept from before

/** Keeps the saved plan before another takes its place, or it is removed: the id it is kept under, or null with none saved. The row is locked: its save is in the same transaction. */
export async function keepPlan(tx, tenantId, venueId) {
  const [kept] = await tx`
    INSERT INTO scene_plan_versions (tenant_id, venue_id, plan, saved_at, saved_by)
    SELECT tenant_id, venue_id, plan, updated_at, updated_by FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} RETURNING id`
  await tx`
    DELETE FROM scene_plan_versions WHERE tenant_id = ${tenantId} AND venue_id = ${venueId}
       AND id NOT IN (SELECT id FROM scene_plan_versions WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} ORDER BY created_at DESC, id LIMIT ${KEPT})`
  return kept?.id ?? null
}

/** The saved plan's places by key, its row locked against another save; null with no plan. */
export async function lockPlaces(tx, tenantId, venueId) {
  const [row] = await tx`SELECT plan FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} FOR UPDATE`
  return row ? new Map(placesOf(row.plan).map(p => [p.place, p])) : null
}

/** Puts devices at places, checked before: a device leaves where it was, at another venue too. */
export async function saveLinks(tx, tenantId, venueId, links) {
  const ids = k => links.map(l => l[k]).filter(Boolean)
  await tx`
    DELETE FROM scene_links WHERE tenant_id = ${tenantId}
       AND ((venue_id = ${venueId} AND place = ANY(${links.map(l => l.place)})) OR device_id = ANY(${ids('device_id')}::uuid[]) OR screen_id = ANY(${ids('screen_id')}::uuid[]))`
  for (const l of links) {
    if (l.device_id || l.screen_id) await tx`
      INSERT INTO scene_links (tenant_id, venue_id, place, device_id, screen_id)
      VALUES (${tenantId}, ${venueId}, ${l.place}, ${l.device_id ?? null}, ${l.screen_id ?? null})`
  }
}

/** A device linked with a code shown at a place on the plan stands there, if the plan still has the place. */
export async function standAt(tx, { tenantId, venueId, place, deviceId, kind, by = null }) {
  const places = await lockPlaces(tx, tenantId, venueId)
  if (places?.get(place)?.takes !== kind) return
  await saveLinks(tx, tenantId, venueId, [{ place, device_id: deviceId }])
  await tx`UPDATE scene_links SET taken_by = ${by} WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND place = ${place}`
}

/** The venue's tills, kiosks and kitchen screens as placeDevices() takes them, and where each is linked: those that stand there, not the ones used from the picture (pictureDevices()). */
export async function sceneDevices(tx, tenantId, venueId) {
  return tx`
    SELECT d.id, d.kind, d.kind AS takes, d.name, d.short_code, d.secret_hash, d.last_seen_at, l.place, l.taken_by
      FROM pos_devices d LEFT JOIN scene_links l ON l.device_id = d.id AND l.tenant_id = d.tenant_id AND l.venue_id = d.venue_id
     WHERE d.tenant_id = ${tenantId} AND d.venue_id = ${venueId} AND d.revoked_at IS NULL AND d.scene_place IS NULL
       AND d.kind IN ('terminal', 'kiosk', 'kds')
     ORDER BY d.kind, d.created_at`
}

/** The real devices used from the picture of a live venue, each at its place (deviceSeats.js). */
export async function pictureDevices(tx, tenantId, venueId) {
  return tx`
    SELECT id, kind, name, short_code, scene_place, secret_hash, last_seen_at FROM pos_devices
     WHERE tenant_id = ${tenantId} AND venue_id = ${venueId} AND revoked_at IS NULL AND scene_place IS NOT NULL
     ORDER BY kind, created_at`
}

/** The device the picture shows at a place: the one linked to it, or the next of its kind. Null with none. */
export async function deviceAt(tx, { tenantId, venueId, plan, place }) {
  const devices = await sceneDevices(tx, tenantId, venueId)
  return placeDevices(plan, devices, Object.fromEntries(devices.filter(d => d.place).map(d => [d.place, d.id]))).at[place] || null
}

/** The two plans, and where each venue's devices are: what practiceLayout() and useLayout() work from. In both worlds. */
async function bothLayouts(tx, tenantId, { live, practice }) {
  const plans = await tx`
    SELECT venue_id, plan, version, updated_at, updated_by FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id IN (${live}, ${practice})`
  const links = await tx`
    SELECT l.venue_id, l.place, l.device_id, l.screen_id, COALESCE(d.kind, 'screen') AS takes
      FROM scene_links l LEFT JOIN pos_devices d ON d.id = l.device_id AND d.tenant_id = l.tenant_id
     WHERE l.tenant_id = ${tenantId} AND l.venue_id IN (${live}, ${practice}) ORDER BY l.place`
  const at = id => ({ ...plans.find(p => p.venue_id === id), links: links.filter(l => l.venue_id === id).map(({ venue_id: _, ...l }) => l) })
  return { now: at(live), next: at(practice) }
}

/** What using a practice copy's layout at its live venue would change: { live_version, practice_version, same, lines, places, unlinked }. */
export async function practiceLayout(tx, tenantId, venues) {
  const { now, next } = await bothLayouts(tx, tenantId, venues)
  if (!next.plan) throw httpError(404, 'The practice copy has no floor plan')
  const d = comparePlans(now.plan ?? null, next.plan)
  return {
    live_version: now.version ?? null, live_saved_at: now.updated_at ?? null, live_saved_by: now.updated_by ?? null,
    practice_version: next.version, practice_saved_at: next.updated_at, practice_saved_by: next.updated_by,
    same: d.same, lines: compareLines(d), places: d.places, unlinked: lostPlaces(next.plan, now.links).length,
  }
}

/**
 * The practice copy's floor plan becomes the live venue's: its rooms, equipment
 * and finishes, and where each device stands. The live one is kept as an earlier
 * plan. No device or its settings change: one only the practice copy has stays
 * there, and its place is free at the live venue. `seen` ({ live_version,
 * practice_version }) is what the person was shown: another plan since is a 409.
 * Returns { version, kept, unlinked, before: the live venue's links as they were }.
 */
export async function useLayout(tx, tenantId, { live, practice, seen, by = null }) {
  // One save of a venue's plan at a time (PUT /api/scene/venues/:venueId/plan).
  await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND id IN (${live}, ${practice}) ORDER BY id FOR UPDATE`
  const { now, next } = await bothLayouts(tx, tenantId, { live, practice })
  if (!next.plan) throw httpError(404, 'The practice copy has no floor plan')
  if ((now.version ?? null) !== seen.live_version || next.version !== seen.practice_version) {
    throw httpError(409, 'One of the two floor plans was saved again since you looked. Look at what is different now, then decide.', { code: 'plan_changed' })
  }
  const kept = await keepPlan(tx, tenantId, live)
  const [{ version }] = await tx`
    INSERT INTO scene_plans (venue_id, tenant_id, plan, updated_by) VALUES (${live}, ${tenantId}, ${tx.json(next.plan)}, ${by})
    ON CONFLICT (venue_id) DO UPDATE SET plan = EXCLUDED.plan, version = gen_random_uuid(), updated_at = now(), updated_by = EXCLUDED.updated_by
     WHERE scene_plans.tenant_id = ${tenantId} RETURNING version`
  const lost = lostPlaces(next.plan, now.links)
  if (lost.length) await tx`DELETE FROM scene_links WHERE tenant_id = ${tenantId} AND venue_id = ${live} AND place = ANY(${lost})`
  // A copied device is the real one's by its id (utils/copiedIds.js).
  const real = await tx`
    SELECT id, kind AS takes FROM pos_devices WHERE tenant_id = ${tenantId} AND venue_id = ${live} AND revoked_at IS NULL AND scene_place IS NULL
    UNION ALL SELECT id, 'screen' FROM screens WHERE tenant_id = ${tenantId} AND venue_id = ${live}`
  const realOf = new Map(real.map(r => [copiedId(practice, r.id), r]))
  const takes = new Map(placesOf(next.plan).map(p => [p.place, p.takes]))
  const moved = next.links.map(l => ({ place: l.place, r: realOf.get(l.device_id ?? l.screen_id) })).filter(l => l.r && takes.get(l.place) === l.r.takes)
  if (moved.length) await saveLinks(tx, tenantId, live, moved.map(({ place, r }) => ({ place, [r.takes === 'screen' ? 'screen_id' : 'device_id']: r.id })))
  return { version, kept, unlinked: lost.length, before: now.links.map(({ takes: _, ...l }) => l) }
}

/** Takes useLayout() back: the plan it kept (none: the venue had no plan) and the devices' places, unless the plan was saved again since. */
export async function undoLayout(tx, tenantId, { live, version, kept, links, by = null }) {
  await tx`SELECT id FROM venues WHERE tenant_id = ${tenantId} AND id = ${live} FOR UPDATE`
  const [now] = await tx`SELECT version FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${live}`
  if (now?.version !== version) throw httpError(409, 'The floor plan was saved again since, so this would throw that away. Pick an earlier plan in the store designer.', { code: 'plan_changed' })
  if (!kept) await tx`DELETE FROM scene_plans WHERE tenant_id = ${tenantId} AND venue_id = ${live}`
  else {
    const [was] = await tx`DELETE FROM scene_plan_versions WHERE id = ${kept} AND tenant_id = ${tenantId} AND venue_id = ${live} RETURNING plan`
    if (!was) throw httpError(409, 'The floor plan from before isn\'t kept any more.', { code: 'plan_changed' })
    await tx`
      UPDATE scene_plans SET plan = ${tx.json(was.plan)}, version = gen_random_uuid(), updated_at = now(), updated_by = ${by} WHERE tenant_id = ${tenantId} AND venue_id = ${live}`
    const ids = k => links.map(l => l[k]).filter(Boolean)
    const mine = new Set((await tx`
      SELECT id FROM pos_devices WHERE tenant_id = ${tenantId} AND id = ANY(${ids('device_id')}::uuid[])
      UNION ALL SELECT id FROM screens WHERE tenant_id = ${tenantId} AND id = ANY(${ids('screen_id')}::uuid[])`).map(r => r.id))
    const has = new Set(placesOf(was.plan).map(p => p.place))
    await tx`DELETE FROM scene_links WHERE tenant_id = ${tenantId} AND venue_id = ${live}`
    const back = links.filter(l => has.has(l.place) && mine.has(l.device_id ?? l.screen_id))
    if (back.length) await saveLinks(tx, tenantId, live, back)
  }
  return { ok: true }
}

/** What the others in a live restaurant are told of who has a device. */
export const whoPlays = req => String(req.user?.email || 'Someone').split('@')[0].slice(0, 60)
