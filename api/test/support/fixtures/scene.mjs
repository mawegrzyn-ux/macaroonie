// The live restaurant: a floor plan saved for the venue (the made-up sample)
// with the till from till.mjs linked to its place (migration 412).
import { sql } from '../app.mjs'
import { SAMPLE_PLAN } from '../../../../shared/scene/plans/sample.js'

export const order = 185

export const kinds = { versionId: ['scene_plan_versions'] }

export async function fill(ctx) {
  const { V, mark, made, step, put } = ctx
  await step('floor plan', () => put(`/api/scene/venues/${V}/plan`, { plan: { ...SAMPLE_PLAN, name: mark + ' floor' } }))
  // Saved again, so there is one from before (migration 416).
  await step('floor plan again', () => put(`/api/scene/venues/${V}/plan`, { plan: { ...SAMPLE_PLAN, name: mark + ' floor again' } }))
  // Staff and customers that run by themselves (migration 419): only a practice group makes the row through the API.
  await sql`INSERT INTO scene_crews (venue_id, tenant_id, changed_by) VALUES (${V}, ${ctx.tenantId}, ${mark}) ON CONFLICT DO NOTHING`
  if (made.tillDevice?.device) await step('till on the floor plan', () => put(`/api/scene/venues/${V}/links`, { links: [{ place: 'till-1', device_id: made.tillDevice.device.id }] }))
}
