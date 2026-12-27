// src/services/sceneSvc.js
//
// Which device stands at which place on a venue's floor plan (scene_links,
// migration 412; docs/RESTAURANT_SCENE.md), for the routes that change it.

import { placesOf } from '../../../shared/scene/places.js'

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

/** What the others in a live restaurant are told of who has a device. */
export const whoPlays = req => String(req.user?.email || 'Someone').split('@')[0].slice(0, 60)
