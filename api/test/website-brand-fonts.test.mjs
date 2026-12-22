// A group's own fonts (brand fonts, migration 377; shared/brandFonts.js):
// GET, POST and DELETE /api/website/fonts. A WOFF2, WOFF, TTF or OTF file
// by its first bytes, never its name; 2 MB a file and 20 files a group; the
// licence ticked; never a Google font's name; one file per family, weight
// and style. Listing needs View on a module whose designer picks fonts;
// uploading and removing need Website Manage; another group's are never
// seen or removed.
import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { stat } from 'node:fs/promises'
import path from 'node:path'
import { as, ok, sql, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A, B } from './support/seed.mjs'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'
import { env } from '../src/config/env.js'

const URL = '/api/website/fonts'
let ids, owner, bOwner

const WOFF2 = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(60, 1)])
const TTF = Buffer.concat([Buffer.from([0, 1, 0, 0]), Buffer.alloc(60, 2)])
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(60, 3)])

async function upload(sub, tenantId, { family = 'Acme Sans', weight = '400', style = 'normal', licence = 'yes', file = WOFF2, name = 'acme.woff2' } = {}) {
  const boundary = '----zbf' + Math.random().toString(16).slice(2)
  const field = (k, v) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)
  const parts = [field('family', family), field('weight', weight), field('style', style)]
  if (licence != null) parts.push(field('licence', licence))
  if (file) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`), file, Buffer.from('\r\n'))
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`))
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: URL, payload: Buffer.concat(parts),
    headers: {
      authorization: 'Bearer test:' + sub, 'x-tenant-id': tenantId,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  return { status: res.statusCode, json: res.body ? JSON.parse(res.body) : null }
}

const fileOf = url => path.join(env.UPLOAD_DIR, url.slice('/uploads/'.length))

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  bOwner = as(B.owner, ids.b)
})
after(closeApp)

test('a WOFF2 and a TTF go in: stored, listed by family, weight and style, the licence\'s ticker named', async () => {
  const a = await upload(A.owner, ids.a, { weight: '700', style: 'italic' })
  assert.equal(a.status, 201, JSON.stringify(a.json))
  assert.equal(a.json.family, 'Acme Sans')
  assert.equal(a.json.format, 'woff2')
  assert.match(a.json.url, new RegExp('^/uploads/' + ids.a + '/fonts/[0-9a-f-]+\\.woff2$'))
  assert.equal(a.json.licence_by, A.owner + '@test.local')
  assert.equal((await stat(fileOf(a.json.url))).size, WOFF2.length)
  // A TTF file named .woff2: its bytes decide.
  const b = await upload(A.owner, ids.a, { family: '  Acme   Sans ', file: TTF, name: 'wrong-name.woff2' })
  assert.equal(b.status, 201)
  assert.equal(b.json.family, 'Acme Sans', 'trimmed and single-spaced')
  assert.equal(b.json.format, 'ttf')
  assert.match(b.json.url, /\.ttf$/)
  const list = await ok(owner.get(URL))
  assert.deepEqual(list.map(f => [f.family, f.weight, f.style]), [['Acme Sans', 400, 'normal'], ['Acme Sans', 700, 'italic']])
})

test('refused: not a font, too big, no licence, a Google font\'s name, a bad name, weight or style, the same face again', async () => {
  let r = await upload(A.owner, ids.a, { family: 'Picture', file: PNG, name: 'font.woff2' })
  assert.equal(r.status, 422)
  assert.match(r.json.error, /name ends \.woff2, \.woff, \.ttf or \.otf/)
  assert.match(r.json.error, /\.zip/, 'what to do with a font that came as a .zip')
  r = await upload(A.owner, ids.a, { family: 'Huge', file: Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(2 * 1024 * 1024)]) })
  assert.equal(r.status, 413)
  r = await upload(A.owner, ids.a, { family: 'No licence', licence: null })
  assert.equal(r.status, 400)
  assert.match(r.json.error, /licence/)
  r = await upload(A.owner, ids.a, { family: 'Inter' })
  assert.equal(r.status, 400)
  assert.match(r.json.error, /on the font lists already/)
  // Whatever its capitals (a page matches names so), and the kiosk's and menu screens' display fonts too.
  for (const [name, said] of [['inter', 'Inter'], ['oswald', 'Oswald'], ['Permanent marker', 'Permanent Marker']]) {
    r = await upload(A.owner, ids.a, { family: name })
    assert.equal(r.status, 400, name)
    assert.match(r.json.error, new RegExp('^' + said + ' is on the font lists already'))
  }
  r = await upload(A.owner, ids.a, { family: 'Acme"; } body {' })
  assert.equal(r.status, 400)
  r = await upload(A.owner, ids.a, { family: 'Odd', weight: '450' })
  assert.equal(r.status, 400)
  r = await upload(A.owner, ids.a, { family: 'Odd', style: 'oblique' })
  assert.equal(r.status, 400)
  r = await upload(A.owner, ids.a, { family: 'No file', file: null })
  assert.equal(r.status, 400)
  r = await upload(A.owner, ids.a, { weight: '700', style: 'italic' })
  assert.equal(r.status, 409)
  assert.match(r.json.error, /Acme Sans Bold italic is uploaded already/)
  // Another spelling of the family joins it, so it is the same face.
  r = await upload(A.owner, ids.a, { family: 'acme  SANS', weight: '700', style: 'italic' })
  assert.equal(r.status, 409)
  assert.match(r.json.error, /Acme Sans Bold italic is uploaded already/)
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM brand_fonts WHERE tenant_id = ${ids.a}`
  assert.equal(n, 2, 'nothing more stored')
})

test('20 files a group at most', async () => {
  const have = (await sql`SELECT count(*)::int AS n FROM brand_fonts WHERE tenant_id = ${ids.a}`)[0].n
  for (let i = have; i < 20; i++) {
    await sql`INSERT INTO brand_fonts (tenant_id, family, weight, style, format, url, storage_key, bytes, licence_by)
              VALUES (${ids.a}, ${'Filler ' + i}, 400, 'normal', 'woff2', ${'/uploads/x/fonts/' + i + '.woff2'}, ${'x/' + i}, 10, 'test')`
  }
  const r = await upload(A.owner, ids.a, { family: 'One too many' })
  assert.equal(r.status, 422)
  assert.match(r.json.error, /20 font files/)
  await sql`DELETE FROM brand_fonts WHERE tenant_id = ${ids.a} AND family LIKE 'Filler %'`
})

test('who: listing for any font designer\'s View, uploading and removing for Website Manage; another group\'s never', async () => {
  for (const [key, perms] of [['zbf_menus_view', { menus: 'view' }], ['zbf_none', { bookings: 'view' }], ['zbf_site_view', { website: 'view' }]]) {
    const role = await ok(owner.post('/api/access/roles', { key, label: 'Zbf ' + key, permissions: perms }), key)
    await sql`INSERT INTO users (tenant_id, email, role, auth0_user_id, custom_role_id)
              VALUES (${ids.a}, ${'a-' + key + '@test.local'}, 'operator', ${'a-' + key}, ${role.id})`
  }
  assert.equal((await as('a-zbf_menus_view', ids.a).get(URL)).status, 200, 'the printed menu designer lists them')
  assert.equal((await as('a-zbf_none', ids.a).get(URL)).status, 403)
  assert.equal((await upload('a-zbf_site_view', ids.a, { family: 'Viewer font' })).status, 403, 'Website View can\'t upload')
  const [mine] = await ok(owner.get(URL))
  assert.equal((await as('a-zbf_site_view', ids.a).delete(URL + '/' + mine.id)).status, 403)

  assert.deepEqual(await ok(bOwner.get(URL)), [], 'another group sees none')
  assert.equal((await bOwner.delete(URL + '/' + mine.id)).status, 404, 'nor removes one')
  assert.equal((await owner.delete(URL + '/not-an-id')).status, 400)
})

test('the website and the booking widget draw the group\'s fonts: @font-face on the page, never in a Google address', async () => {
  const site = { host: 'zbf-site.' + env.PUBLIC_ROOT_DOMAIN }
  // The group's own font as the theme's accent font too (Brand & theme's Accent font).
  await ok(owner.patch('/api/website/tenant-site', { subdomain_slug: 'zbf-site', is_published: true,
    theme: { typography: { heading_font: 'Inter', body_font: 'Inter', script_font: 'Acme Sans' } }, home_blocks: [
    { id: 'hd1', type: 'heading', data: { heading: 'Zbf welcome', font_family: 'Acme Sans' } },
    { id: 'ac1', type: 'heading', data: { heading: 'Zbf accent', font_family: '@script' } },
    { id: 'tx1', type: 'text', data: { html: '<p>Zbf words</p>', design: { type: { text: { font: 'Acme Sans' } } } } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const app = await getApp()
  const get = async (url, headers = site) => {
    const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...headers } })
    return { status: res.statusCode, body: res.body }
  }
  const home = await get('/')
  assert.equal(home.status, 200, home.body.slice(0, 300))
  // The two faces test 1 uploaded: Regular as a TTF, Bold italic as a WOFF2.
  assert.match(home.body, /@font-face\{font-family:"Acme Sans";src:url\("\/uploads\/[^"]+\.ttf"\) format\("truetype"\);font-weight:400;font-style:normal;font-display:swap\}/)
  assert.match(home.body, /@font-face\{font-family:"Acme Sans";src:url\("\/uploads\/[^"]+\.woff2"\) format\("woff2"\);font-weight:700;font-style:italic;font-display:swap\}/)
  assert.match(home.body, /font-family:(&#39;|')Acme Sans(&#39;|'), sans-serif/, 'the heading block draws it')
  assert.doesNotMatch(home.body, /fonts\.googleapis\.com[^"]*Acme/, 'never asked of Google')
  assert.match(home.body, /--f-script:\s+[^;]*Acme Sans/, 'the accent font is the group\'s own')
  const designed = home.body.slice(home.body.indexOf('blk-tx1'), home.body.indexOf('Zbf words'))
  assert.match(designed, /Acme Sans/, 'the Design tab\'s text font')

  const venue = await ok(owner.post('/api/venues', { name: 'Zbf', slug: 'zbf-venue', timezone: 'Europe/London' }), 'venue')
  const widget = await get('/reservations/' + venue.id + '?font=' + encodeURIComponent('Acme Sans'), {})
  assert.equal(widget.status, 200, widget.body.slice(0, 300))
  assert.match(widget.body, /@font-face\{font-family:"Acme Sans"/)
  assert.match(widget.body, /"Acme Sans", system-ui/, 'the widget\'s font from its address, one of the group\'s own')
  const other = await get('/reservations/' + venue.id + '?font=' + encodeURIComponent('Not Ours'), {})
  assert.doesNotMatch(other.body, /"Not Ours"/, 'a name that isn\'t the group\'s or Google\'s stays out of the style')
})

test('a gift voucher\'s print file holds the group\'s faces as data, up to the 2 MB a file may be', async () => {
  const big = Buffer.concat([Buffer.from('wOF2'), Buffer.alloc(1_500_000, 7)])
  const up = await upload(A.owner, ids.a, { family: 'Zbf Print', file: big, name: 'print.woff2' })
  assert.equal(up.status, 201, JSON.stringify(up.json))
  const { ownFontsAsData } = await import('../src/services/voucherPrint.js')
  const css = await ownFontsAsData([up.json])
  assert.match(css, /^@font-face\{font-family:"Zbf Print";src:url\("data:font\/woff2;base64,d09GMgcHBwcH/)
  assert.match(css, /font-display:block\}$/, 'the print waits for the face')
  assert.equal((await owner.delete(URL + '/' + up.json.id)).status, 204)
})

test('removing: the row and its file go', async () => {
  const list = await ok(owner.get(URL))
  for (const f of list) {
    const res = await owner.delete(URL + '/' + f.id)
    assert.equal(res.status, 204)
    await assert.rejects(stat(fileOf(f.url)), 'the file is gone')
  }
  assert.deepEqual(await ok(owner.get(URL)), [])
  assert.equal((await owner.delete(URL + '/' + list[0].id)).status, 404)
})
