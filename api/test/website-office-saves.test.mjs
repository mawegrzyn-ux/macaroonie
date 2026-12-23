// Saves of the Website and Media pages that said Saved and weren't
// (23 Dec 2026): a venue's own logo and browser icon, a picture changed in the
// library while pages show it, a PDF sent the way the office sends it, a
// venue's allergen information, up to the page that shows it, and reviews
// from a file.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, V
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  V = (await ok(owner.post('/api/venues', { name: 'Zqx Look', slug: 'zqx-look', timezone: 'Europe/London' }))).id
  await ok(owner.post('/api/website/config', { venue_id: V }), 'its website')
})
after(closeApp)

/** A form as admin/src/lib/api.js upload() sends it: the fields, then the file. */
async function send(url, { name, type, data, fields = {} }) {
  const edge = '----zqx' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    ...Object.entries(fields).map(([k, v]) => Buffer.from(`--${edge}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`)),
    Buffer.from(`--${edge}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: ${type}\r\n\r\n`),
    data, Buffer.from(`\r\n--${edge}--\r\n`),
  ])
  const res = await (await getApp()).inject({
    method: 'POST', url, payload,
    headers: {
      authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a,
      'content-type': 'multipart/form-data; boundary=' + edge, [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  return { status: res.statusCode, json: res.json() }
}
const seen = async url => (await (await getApp()).inject({ method: 'GET', url: new URL(url, 'http://x').pathname })).statusCode

test("a venue's own logo and browser icon are kept", async () => {
  await ok(owner.patch('/api/website/config?venue_id=' + V, { logo_url: '/uploads/zqx-logo.png', favicon_url: '/uploads/zqx.ico' }))
  const cfg = await ok(owner.get('/api/website/config?venue_id=' + V))
  assert.deepEqual([cfg.logo_url, cfg.favicon_url], ['/uploads/zqx-logo.png', '/uploads/zqx.ico'])
  await ok(owner.patch('/api/website/config?venue_id=' + V, { logo_url: null }))
  assert.equal((await ok(owner.get('/api/website/config?venue_id=' + V))).logo_url, null)
})

test('a picture changed in the library is still there for the pages that hold its old address', async () => {
  const was = await send('/api/media/items/upload', { name: 'zqx.png', type: 'image/png', data: PNG })
  assert.ok(was.status < 300, JSON.stringify(was.json))
  const other = Buffer.concat([PNG, Buffer.from([0])])
  const now = await send(`/api/media/items/${was.json.id}/replace`, { name: 'zqx.png', type: 'image/png', data: other })
  assert.equal(now.status, 200)
  assert.notEqual(now.json.url, was.json.url)
  assert.deepEqual([await seen(was.json.url), await seen(now.json.url)], [200, 200])
})

test('a PDF menu goes in, sent with its kind before the file', async () => {
  const pdf = await send('/api/website/upload', { name: 'menu.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4\n%%EOF'), fields: { kind: 'menus' } })
  assert.equal(pdf.status < 300, true, JSON.stringify(pdf.json))
  assert.equal(pdf.json.kind, 'menus')
})

test('reviews from a file: commas and line breaks inside a review stay, the day comes first, and what is not kept is counted', async () => {
  const csv = 'Reviewer name,Rating,Review text,Date\r\n'
    + '"Priya, S.",5,"Lovely food, warm welcome.\nWe will be back",03/04/2026\r\n'
    + 'Aled,4,Good,2026-12-01\r\n'
    + 'Nobody,9,Not a rating,\r\n'
  const out = await send('/api/reviews/import-csv?platform=google&venue_id=' + V, { name: 'reviews.csv', type: 'text/csv', data: Buffer.from(csv) })
  assert.deepEqual([out.status, out.json.imported, out.json.skipped], [200, 2, 1], JSON.stringify(out.json))
  const list = await ok(owner.get('/api/reviews?venue_id=' + V))
  const rows = Array.isArray(list) ? list : list.reviews || list.items || list.rows
  const priya = rows.find(r => r.reviewer_name === 'Priya, S.')
  assert.equal(priya.review_text, 'Lovely food, warm welcome.\nWe will be back')
  assert.equal(String(priya.review_date).slice(0, 10), '2026-04-03')
  // A scale beside the column's name, as people write it; and no venue: the review is the group's.
  const plain = await send('/api/reviews/import-csv?platform=manual', { name: 'reviews.csv', type: 'text/csv', data: Buffer.from('Name,Rating (1-5),Review\nZqx Mair,5,Lovely\n') })
  assert.deepEqual([plain.json.imported, plain.json.skipped], [1, 0], JSON.stringify(plain.json))
  const all = await ok(owner.get('/api/reviews'))
  assert.equal(all.find(r => r.reviewer_name === 'Zqx Mair').venue_id, null)
  assert.ok(!(await ok(owner.get('/api/reviews?venue_id=' + V))).some(r => r.reviewer_name === 'Zqx Mair'), 'asked for by venue it is not there: the page asks for no venue when there is one')
})

test('a link that is not a web address is refused', async () => {
  const save = url => owner.patch('/api/website/config?venue_id=' + V, { online_ordering_links: [{ name: 'Order', url }] })
  assert.equal((await save('https://example.com/order')).status, 200)
  assert.equal((await save('mailto:someone@example.com')).status, 400)
})

test("a venue's allergen information is kept for that venue, and its website shows it", async () => {
  const at = '/api/website/allergens?venue_id=' + V
  await ok(owner.post(at, { info_type: 'document', document_url: '/uploads/docs/zqx-allergens.pdf', structured_data: [] }))
  assert.equal((await ok(owner.get(at))).document_url, '/uploads/docs/zqx-allergens.pdf')
  // What the page sent before: no venue. Refused, and nothing was read back.
  assert.equal((await owner.post('/api/website/allergens', { info_type: 'document', document_url: null })).status, 404)

  await ok(owner.patch('/api/website/tenant-site', { is_published: true, subdomain_slug: 'zqx-saves' }))
  const block = { id: '7a1e6a52-6d0e-4a55-9d3b-3b6f7c0a9e01', type: 'allergens', data: { heading: 'Zqx allergens' } }
  await ok(owner.post('/api/website/pages?venue_id=tenant', { title: 'Zqx info', slug: 'zqx-info', blocks: [block], is_published: true }))
  await ok(owner.post('/api/website/tenant-site/publish', {}))
  const shown = async () => (await (await getApp()).inject({
    method: 'GET', url: '/p/zqx-info', headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, host: 'zqx-saves.' + env.PUBLIC_ROOT_DOMAIN },
  })).body
  assert.match(await shown(), /href="[^"]*\/uploads\/docs\/zqx-allergens\.pdf"/)

  await ok(owner.post(at, { info_type: 'structured', document_url: null, structured_data: [{ dish: 'Zqx Satay', allergens: ['Peanuts'], notes: '' }] }))
  assert.match(await shown(), /Zqx Satay[\s\S]*Peanuts/)
})
