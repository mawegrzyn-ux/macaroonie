// The live restaurant: a floor plan saved for the venue (the made-up sample)
// with the till from till.mjs linked to its place (migration 412).
import { getApp, sql } from '../app.mjs'
import { SAMPLE_PLAN } from '../../../../shared/scene/plans/sample.js'
import { madeThing } from '../../../../shared/scene/made.js'
import { packModel } from '../../../../shared/scene/model.js'

export const order = 185

export const kinds = { versionId: ['scene_plan_versions'], thingId: ['scene_things'], modelId: ['scene_models'] }

/** A group's own 3D model as the designer sends it: { status, body }. */
export async function sendModel(sub, tenant, bytes, fields = { licence: 'yes' }) {
  const edge = 'zqedge'
  const part = (name, more, body) => [Buffer.from(`--${edge}\r\ncontent-disposition: form-data; name="${name}"${more}\r\n\r\n`), Buffer.from(body), Buffer.from('\r\n')]
  const payload = Buffer.concat([...Object.entries(fields).flatMap(([k, v]) => part(k, '', v)), ...(bytes ? part('file', '; filename="model.bin"\r\ncontent-type: application/octet-stream', bytes) : []), Buffer.from(`--${edge}--\r\n`)])
  const res = await (await getApp()).inject({ method: 'POST', url: '/api/scene/models', payload, headers: { authorization: 'Bearer test:' + sub, 'x-tenant-id': tenant, 'content-type': 'multipart/form-data; boundary=' + edge } })
  return { status: res.statusCode, body: res.json() }
}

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
  // A 3D model of the group's own: one triangle in a colour of its own (migration 439).
  const file = packModel({ size: [0.5, 0.9, 0.5], looks: [{ roughness: 0.5 }], sets: [{ look: 0, at: Uint16Array.of(0, 0, 0, 65535, 0, 0, 0, 65535, 0), normal: Int8Array.of(0, 0, 0, 0, 0, 0), index: Uint16Array.of(0, 1, 2), paint: [...mark].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 0xffffff, 7) }] })
  await step('a 3D model of its own', async () => { const r = await sendModel(ctx.sub, ctx.tenantId, file); if (r.status !== 201) throw new Error('3D model ' + r.status + ' ' + JSON.stringify(r.body)); return r.body })
}
