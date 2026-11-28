// Harness seed for check-screen-previews.mjs (the Store status block, 28 Nov
// 2026): tenant A with every area's fixtures, plus
//   Zqx Front: Front till and Side till (online), Front hub (online) with Front
//     printer on it (Ready), its menu screens
//   Zqx Other: Back till, offline 30 minutes
// Boards placed by the owner (Store status blocks stamped kit true): a light one
// (heading + Store status), a dark one (Store status + Order status), one with
// only tills and printers picked (shown only at Zqx Front). One placed by a
// Screens-only role (kit false), on a Zqx Front screen. A playlist of the light
// and dark boards (15 s each) on screens at both venues, a wall at Zqx Front.
//   HARNESS_DIR=<scratchpad>/h HARNESS_DB=<name> start.sh <this file>
const root = process.env.HARNESS_REPO + '/api'
const { as, ok, sql, getApp, closeApp } = await import(root + '/test/support/app.mjs')
const { resetAndSeed, A } = await import(root + '/test/support/seed.mjs')
const { fillTenant } = await import(root + '/test/support/fixtures.mjs')
const { linkDevice } = await import(root + '/test/support/devices.mjs')
const { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } = await import(root + '/src/middleware/auth.js')

const ids = await resetAndSeed()
const filled = await fillTenant(A.owner, ids.a)
if (filled.failed?.length) console.error('fixture steps that failed:', JSON.stringify(filled.failed).slice(0, 2000))
const owner = as(A.owner, ids.a)

// The screen API, as a screen calls it (no sign-in, its own Authorization).
async function call(method, url, body, headers = {}) {
  const app = await getApp()
  const res = await app.inject({
    method, url,
    headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    payload: body !== undefined ? JSON.stringify(body) : undefined,
  })
  let json = null
  try { json = res.json() } catch { json = null }
  return { status: res.statusCode, json, body: res.body }
}

const V = (await ok(owner.post('/api/venues', { name: 'Zqx Front', slug: 'zqx-front', timezone: 'Europe/London', currency: 'GBP' }))).id
const V2 = (await ok(owner.post('/api/venues', { name: 'Zqx Other', slug: 'zqx-other', timezone: 'Europe/London', currency: 'GBP' }))).id

const till = await linkDevice(owner, V, { kind: 'terminal', name: 'Front till' })
const side = await linkDevice(owner, V, { kind: 'terminal', name: 'Side till' })
const hub = await linkDevice(owner, V, { kind: 'hub', name: 'Front hub' })
const printer = await ok(owner.post(`/api/pos/venues/${V}/printers`, { name: 'Front printer', connection: 'device', device_id: hub.id, local_id: 'usb-1' }))
const back = await linkDevice(owner, V2, { kind: 'terminal', name: 'Back till' })
await sql`UPDATE pos_devices SET last_seen_at = now() WHERE id IN (${till.id}, ${side.id}, ${hub.id})`
await sql`UPDATE pos_devices SET last_seen_at = now() - interval '30 minutes' WHERE id = ${back.id}`
await sql`UPDATE pos_printers SET status = ${sql.json({ online: true })}, status_at = now() WHERE id = ${printer.id}`

// A role with Screens only (no Store tech): its boards' Store status blocks are stamped kit false.
const role = await ok(owner.post('/api/access/roles', { key: 'zqx_screens', label: 'Zqx Screens only', permissions: { screens: 'manage' } }))
await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
          VALUES (${ids.a}, 'a-screens@test.local', 'operator', 'a-screens', ${role.id})`
const screensOnly = as('a-screens', ids.a)

const techBlock = (id, extra = {}, box = { x: 40, y: 140, w: 1840, h: 900 }) => ({ id, type: 'tech_status', ...box, opts: { ...extra } })
const light = await ok(owner.post('/api/screens/designs', {
  name: 'Zqx Back office (light)',
  layout: {
    background: '#ffffff', text_color: '#111111', muted_color: '#555555', accent_color: '#b45309',
    blocks: [{ id: 'h', type: 'heading', x: 40, y: 20, w: 1840, h: 100, opts: { text: 'Store status' } }, techBlock('t')],
  },
}))
const dark = await ok(owner.post('/api/screens/designs', {
  name: 'Zqx Kitchen (dark)',
  layout: {
    blocks: [
      { id: 'h', type: 'heading', x: 40, y: 20, w: 1840, h: 100, opts: { text: 'Kitchen' } },
      techBlock('t', {}, { x: 40, y: 140, w: 1100, h: 900 }),
      { id: 'o', type: 'order_status', x: 1180, y: 140, w: 700, h: 900, opts: {} },
    ],
  },
}))
const groups = await ok(owner.post('/api/screens/designs', {
  name: 'Zqx Tills and printers',
  layout: { background: '#0f172a', text_color: '#f8fafc', blocks: [techBlock('t', { groups: ['till', 'printer'] })] },
}))
const plain = await ok(screensOnly.post('/api/screens/designs', {
  name: 'Zqx Placed by Screens only',
  layout: {
    background: '#ffffff', text_color: '#111111', muted_color: '#555555',
    blocks: [{ id: 'h', type: 'heading', x: 40, y: 20, w: 1840, h: 100, opts: { text: 'Screens' } }, techBlock('t')],
  },
}))

const playlist = await ok(owner.post('/api/screens/playlists', { name: 'Zqx Office loop' }))
await ok(owner.put('/api/screens/playlists/' + playlist.id, {
  name: 'Zqx Office loop', items: [{ design_id: light.id, duration_secs: 15 }, { design_id: dark.id, duration_secs: 15 }],
}))

async function pairScreen(name, venueId, content) {
  const p = (await call('POST', '/screen-api/pairings', { device: { width: 1920, height: 1080 } })).json
  const s = await ok(owner.post('/api/screens/screens/claim', { code: p.code, name, venue_id: venueId, ...content }))
  return { id: s.id, secret: p.secret, auth: `Screen ${s.id}.${p.secret}`, name }
}
const s1 = await pairScreen('Zqx Office screen', V, { design_id: light.id })
const s2 = await pairScreen('Zqx Loop screen', V, { playlist_id: playlist.id })
const s3 = await pairScreen('Zqx Wall left', V, { design_id: light.id })
const s4 = await pairScreen('Zqx Other loop', V2, { playlist_id: playlist.id })
const s5 = await pairScreen('Zqx Pass screen', V, { design_id: groups.id })
const s6 = await pairScreen('Zqx Screens-only screen', V, { design_id: plain.id })

const wall = await ok(owner.post('/api/screens/walls', { venue_id: V, name: 'Zqx Wall', cols: 2, rows: 1 }))
await ok(owner.put('/api/screens/walls/' + wall.id, {
  venue_id: V, name: 'Zqx Wall', cols: 2, rows: 1, gap: 0, design_id: light.id, playlist_id: null, places: [{ screen_id: s3.id, col: 0, row: 0 }],
}))
for (const s of [s1, s2, s3, s4, s5, s6]) {
  const h = await call('POST', '/screen-api/heartbeat', { app_version: 'harness' }, { authorization: s.auth })
  if (h.status !== 200) console.error('heartbeat', s.id, h.status, h.body.slice(0, 200))
}

console.log(JSON.stringify({
  a: ids.a, venue: V, venue2: V2, light: light.id, dark: dark.id, groups: groups.id, plain: plain.id, playlist: playlist.id, wall: wall.id,
  devices: { till: till.id, side: side.id, hub: hub.id, back: back.id }, printer: printer.id,
  screens: Object.fromEntries(Object.entries({ s1, s2, s3, s4, s5, s6 }).map(([k, s]) => [k, { id: s.id, secret: s.secret, auth: s.auth, name: s.name }])),
}))
await closeApp()
process.exit(0)
