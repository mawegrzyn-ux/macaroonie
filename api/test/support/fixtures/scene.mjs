// The live restaurant: a floor plan saved for the venue (the made-up sample)
// with the till from till.mjs linked to its place (migration 412).
import { sql } from '../app.mjs'
import { SAMPLE_PLAN } from '../../../../shared/scene/plans/sample.js'
import { madeThing } from '../../../../shared/scene/made.js'

export const order = 185

export const kinds = { versionId: ['scene_plan_versions'], thingId: ['scene_things'] }

export async function fill(ctx) {
  const { V, mark, made, step, put, post } = ctx
  await step('floor plan', () => put(`/api/scene/venues/${V}/plan`, { plan: { ...SAMPLE_PLAN, name: mark + ' floor' } }))
  // Saved again, so there is one from before (migration 416).
  await step('floor plan again', () => put(`/api/scene/venues/${V}/plan`, { plan: { ...SAMPLE_PLAN, name: mark + ' floor again' } }))
  // The drawing it was made from, under it in the store designer (migration 438).
  await step('a drawing under the floor plan', () => put(`/api/scene/venues/${V}/drawings`, { drawings: [{ level: 'ground', picture: 'data:image/jpeg;base64,/9j/' + Buffer.from(mark).toString('base64').replace(/=/g, ''), x: 0, y: 0, wide: 9000, deep: 6000 }] }))
  // Staff and customers that run by themselves (migration 419): only a practice group makes the row through the API.
  await sql`INSERT INTO scene_crews (venue_id, tenant_id, changed_by) VALUES (${V}, ${ctx.tenantId}, ${mark}) ON CONFLICT DO NOTHING`
  if (made.tillDevice?.device) await step('till on the floor plan', () => put(`/api/scene/venues/${V}/links`, { links: [{ place: 'till-1', device_id: made.tillDevice.device.id }] }))
  // A thing of the group's own in the designer's list (migration 437).
  const made1 = { size: [600, 900, 400], parts: [{ name: 'Body', of: 'paint', colour: 0xaa3322 }], shapes: [{ kind: 'box', part: 0, at: [0, 450, 0], size: [600, 900, 400] }] }
  const { key, name, ...thing } = madeThing(mark + ' box', made1)
  await step('a thing of its own', () => post('/api/scene/things', { name, thing }))
}
