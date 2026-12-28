// src/services/sceneSvc.js
//
// Which device stands at which place on a venue's floor plan (scene_links,
// migration 412; docs/RESTAURANT_SCENE.md), for the routes that change it.

import { placeDevices, placesOf } from '../../../shared/scene/places.js'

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

/** What the others in a live restaurant are told of who has a device. */
export const whoPlays = req => String(req.user?.email || 'Someone').split('@')[0].slice(0, 60)
