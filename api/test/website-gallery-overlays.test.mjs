// The Gallery block's words and buttons over its pictures (5 Dec 2026,
// shared/galleryBlock.js): the live site draws each picture's own words in
// a band along its bottom and a round icon button that goes to its link,
// beside (never inside) the button that opens the lightbox; a link that may
// not be opened is no button; words are text; a picture's words follow it
// in a category gallery; the publish check names a button that goes
// nowhere on a picture the gallery shows.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, getApp, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, p1, p2, p3

const site = { host: 'zgo-site.' + env.PUBLIC_ROOT_DOMAIN }
async function page(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...site } })
  return { status: res.statusCode, body: res.body }
}
const publish = () => ok(owner.post('/api/website/tenant-site/publish', {}))

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
async function upload(name, category_id = null) {
  const boundary = '----test' + Math.random().toString(16).slice(2)
  // The category goes first: the route reads the fields in order.
  const parts = []
  if (category_id) parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="category_id"\r\n\r\n${category_id}\r\n`))
  parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`), PNG, Buffer.from(`\r\n--${boundary}--\r\n`))
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/api/media/items/upload', payload: Buffer.concat(parts),
    headers: {
      authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  assert.equal(res.statusCode, 201, res.body)
  return res.json()
}
// The markup of one picture in the gallery, from its wrapper to the next.
function itemHtml(body, id) {
  const at = body.indexOf('data-gallery-item="' + id + '"')
  assert.ok(at > 0, 'picture ' + id + ' drawn')
  const next = body.indexOf('data-gallery-item="', at + 10)
  return body.slice(at, next > 0 ? next : at + 4000)
}

before(async () => {
  ids = await resetAndSeed()
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/website/tenant-site', { is_published: true, subdomain_slug: 'zgo-site' }))
  const cat = await ok(owner.post('/api/media/categories', { name: 'Dishes' }))
  p1 = await upload('zgo-padthai.png', cat.id)
  p2 = await upload('zgo-room.png', cat.id)
  p3 = await upload('zgo-curry.png', cat.id)
  await ok(owner.patch('/api/media/items/' + p2.id, { alt_text: 'Zgo dining room' }))
})
after(closeApp)

test('the live site draws each picture\'s words and its button; a bad link is no button; words are text', async () => {
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'zg', type: 'gallery', data: {
      source: 'items', item_ids: [p1.id, p2.id, p3.id], show_captions: true, lightbox: true,
      overlay_style: 'light', overlay_size: 'lg',
      overlays: {
        [p1.id]: { text: 'Zgo Pad Thai <b>made to order</b>', link: 'tel:0123 456', icon: 'phone', label: '' },
        [p3.id]: { text: 'Zgo curry', link: 'javascript:alert(1)', icon: 'bag', label: 'Order it' },
      },
    } },
  ] }))
  await publish()
  const home = await page('/')
  assert.equal(home.status, 200, home.body.slice(0, 300))

  const one = itemHtml(home.body, p1.id)
  assert.match(one, /data-gallery-bar style="[^"]*background:rgba\(255,255,255,0\.92\)/, 'the light band')
  assert.match(one, /<span style="[^"]*font-size:18px[^"]*">Zgo Pad Thai &lt;b&gt;made to order&lt;\/b&gt;<\/span>/, 'the words, as text, large')
  assert.match(one, /<a class="g-zg-act" data-gallery-action href="tel:0123456" aria-label="Call us" title="Call us"[^>]*><svg [^>]*aria-hidden="true"/,
    'the button: the link drawn, the icon\'s own words for screen readers')
  assert.match(one, /width:44px;height:44px/, 'a finger-wide button')
  const opener = one.slice(0, one.indexOf('</button>'))
  assert.doesNotMatch(opener, /<a /, 'the link is never inside the lightbox\'s button')
  assert.match(opener, /class="g-zg-open"\s+data-idx="0"/)

  const two = itemHtml(home.body, p2.id)
  assert.match(two, /<span style="[^"]*">Zgo dining room<\/span>/, 'Show captions: its alt text, no words of its own')
  assert.doesNotMatch(two, /data-gallery-action/, 'no link, no button')

  const three = itemHtml(home.body, p3.id)
  assert.match(three, />Zgo curry<\/span>/)
  assert.doesNotMatch(three, /data-gallery-action/, 'a javascript: link is no button')
  assert.doesNotMatch(home.body, /javascript:/)

  assert.match(home.body, /querySelectorAll\('\.' \+ BLOCK \+ '-open'\)/, 'the lightbox opens from the picture\'s own button')
})

test('in a category gallery a picture\'s words follow it; the publish check names a button that goes nowhere', async () => {
  const cats = await ok(owner.get('/api/media/categories'))
  const dishes = cats.find(c => c.name === 'Dishes')
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'zc', type: 'gallery', data: {
      source: 'category', category_id: dishes.id,
      overlays: {
        [p2.id]: { text: 'Zgo room words', link: '#zgo-nowhere', icon: 'calendar' },
        '00000000-0000-4000-8000-000000000000': { text: 'Gone', link: '#zgo-gone' },
      },
    } },
  ] }))
  const check = await ok(owner.get('/api/website/tenant-site/publish-check'))
  const broken = check.errors.filter(e => e.code === 'broken_link')
  assert.equal(broken.length, 1, JSON.stringify(check.errors))
  assert.match(broken[0].text, /a part of this page called zgo-nowhere, and there isn.t one/)
  assert.equal(broken[0].block_id, 'zc')
  assert.doesNotMatch(JSON.stringify(check), /zgo-gone/, 'a picture the gallery doesn\'t show isn\'t checked')

  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const home = await page('/')
  const two = itemHtml(home.body, p2.id)
  assert.match(two, />Zgo room words<\/span>/)
  assert.match(two, /href="#zgo-nowhere" aria-label="Book a table"/)
  assert.doesNotMatch(itemHtml(home.body, p1.id), /data-gallery-bar/, 'a picture with nothing set has no band')
})
