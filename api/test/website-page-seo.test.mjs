// Website builder step S1 (docs/WEBSITE_BUILDER.md, migration 335): a page's
// own title, description, social picture and "hide from search engines";
// alt text on Media library pictures, used by the Gallery, Image and hero
// logo; FAQ answers with links and one FAQPage per page; the site's
// language (<html lang>, og:locale). The published snapshot holds the page
// fields and the language, and the migration's snapshot update leaves the
// publish status in step.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner

const site = { host: 'zqx-site.' + env.PUBLIC_ROOT_DOMAIN }
async function page(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...site } })
  return { status: res.statusCode, body: res.body }
}
const count = (s, re) => (s.match(re) || []).length
const publish = () => ok(owner.post('/api/website/tenant-site/publish', {}))

// A 1x1 PNG.
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
async function uploadPng(name) {
  const boundary = '----test' + Math.random().toString(16).slice(2)
  const payload = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: image/png\r\n\r\n`),
    PNG, Buffer.from(`\r\n--${boundary}--\r\n`),
  ])
  const app = await getApp()
  const res = await app.inject({
    method: 'POST', url: '/api/media/items/upload', payload,
    headers: {
      authorization: 'Bearer test:' + A.owner, 'x-tenant-id': ids.a,
      'content-type': `multipart/form-data; boundary=${boundary}`,
      [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET,
    },
  })
  assert.equal(res.statusCode, 201, res.body)
  return res.json()
}

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  owner = as(A.owner, ids.a)
  await ok(owner.patch('/api/website/tenant-site', {
    is_published: true, brand_name: 'Zqx Kitchen', meta_title: 'Zqx Kitchen, Thai food', meta_description: 'Zqx site words.',
  }))
})
after(closeApp)

test('a page\'s own title, description and picture; hidden from search engines and the sitemap', async () => {
  const hidden = await ok(owner.post('/api/website/pages', {
    slug: 'zqx-staff', title: 'Staff', kind: 'page', is_published: true,
    meta_title: '  Jobs at Zqx Kitchen  ', meta_description: 'Work with us.', og_image_url: '/uploads/zqx/images/team.png',
    noindex: true, blocks: [{ id: 'st', type: 'text', data: { html: '<p>Zqx staff page</p>' } }],
  }))
  assert.equal(hidden.meta_title, 'Jobs at Zqx Kitchen', 'trimmed')
  assert.equal(hidden.noindex, true)
  const plain = await ok(owner.post('/api/website/pages', {
    slug: 'zqx-events', title: 'Events', kind: 'page', is_published: true, meta_title: '',
    blocks: [{ id: 'ev', type: 'text', data: { html: '<p>Zqx events page</p>' } }],
  }))
  assert.equal(plain.meta_title, null, 'empty is no title of its own')
  assert.equal(plain.noindex, false)

  const bad = await owner.patch('/api/website/pages/' + plain.id, { og_image_url: 'javascript:alert(1)' })
  assert.equal(bad.status, 400, 'a picture is a Media library picture or a web address')
  await ok(owner.patch('/api/website/pages/' + plain.id, { meta_description: 'Zqx events words.' }))

  await publish()
  const status = await ok(owner.get('/api/website/tenant-site/publish-status'))
  assert.equal(status.in_sync, true, JSON.stringify(status.changes))

  const a = await page('/p/zqx-staff')
  assert.equal(a.status, 200, a.body.slice(0, 300))
  assert.match(a.body, /<title>Jobs at Zqx Kitchen<\/title>/, 'its own title as typed, no site name after it')
  assert.match(a.body, /<meta name="description" content="Work with us\." \/>/)
  assert.match(a.body, /<meta property="og:title"\s+content="Jobs at Zqx Kitchen" \/>/)
  assert.match(a.body, /<meta property="og:image" content="https?:\/\/zqx-site\.[^"]+\/uploads\/zqx\/images\/team\.png" \/>/,
    'a /uploads/ picture as a full address')
  assert.equal(count(a.body, /<meta name="robots"/g), 1)
  assert.match(a.body, /<meta name="robots" content="noindex, nofollow" \/>/)

  const b = await page('/p/zqx-events')
  assert.equal(b.status, 200, b.body.slice(0, 300))
  assert.match(b.body, /<title>Events – Zqx Kitchen<\/title>/, 'no title of its own: the page title and the site')
  assert.match(b.body, /<meta name="description" content="Zqx events words\." \/>/)
  assert.doesNotMatch(b.body, /<meta name="robots"/, 'listed')

  const home = await page('/')
  assert.match(home.body, /<meta name="description" content="Zqx site words\." \/>/, 'the home page keeps the site\'s')

  const map = await page('/sitemap.xml')
  assert.equal(map.status, 200)
  assert.match(map.body, /\/p\/zqx-events<\/loc>/)
  assert.doesNotMatch(map.body, /zqx-staff/, 'a hidden page is not in the sitemap')
  const llms = await page('/llms.txt')
  assert.match(llms.body, /Events/)
  assert.doesNotMatch(llms.body, /zqx-staff/, 'nor in llms.txt')

  // A built-in page takes the fields too.
  const pages = await ok(owner.get('/api/website/pages?venue_id=tenant'))
  const order = pages.find(p => p.system_key === 'order')
  if (order) {
    const r = await ok(owner.patch('/api/website/pages/' + order.id, { meta_title: 'Zqx order online', noindex: true }))
    assert.equal(r.meta_title, 'Zqx order online')
    assert.equal(r.noindex, true)
  }
})

test('the site\'s language: <html lang> and og:locale, published with the site', async () => {
  const bad = await owner.patch('/api/website/tenant-site', { language: 'xx-XX' })
  assert.equal(bad.status, 400, 'only a language on the list')
  await ok(owner.patch('/api/website/tenant-site', { language: 'it-IT' }))
  const status = await ok(owner.get('/api/website/tenant-site/publish-status'))
  assert.ok(status.changes.some(c => c.label === 'SEO'), 'a language change is an SEO change to publish: ' + JSON.stringify(status.changes))

  let home = await page('/')
  assert.match(home.body, /<html lang="en-GB">/, 'the live site keeps its language until publishing')
  assert.match(home.body, /<meta property="og:locale"\s+content="en_GB" \/>/)
  await publish()
  home = await page('/')
  assert.match(home.body, /<html lang="it-IT">/)
  assert.match(home.body, /<meta property="og:locale"\s+content="it_IT" \/>/)
  const extra = await page('/p/zqx-events')
  assert.match(extra.body, /<html lang="it-IT">/, 'every page')

  await ok(owner.patch('/api/website/tenant-site', { language: null }))
  await publish()
  home = await page('/')
  assert.match(home.body, /<html lang="en-GB">/, 'none set: English (UK)')
})

test('alt text from the Media library: the Gallery, an Image without its own, the hero logo', async () => {
  const pic = await uploadPng('IMG_2034.png')
  const r = await ok(owner.patch('/api/media/items/' + pic.id, { alt_text: '  Pad Thai with prawns  ' }))
  assert.equal(r.alt_text, 'Pad Thai with prawns', 'trimmed')
  const items = await ok(owner.get('/api/media/items'))
  const listed = (items.items || items).find(i => i.id === pic.id)
  assert.equal(listed?.alt_text, 'Pad Thai with prawns', 'the library lists it')
  const tooLong = await owner.patch('/api/media/items/' + pic.id, { alt_text: 'x'.repeat(301) })
  assert.equal(tooLong.status, 400)

  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'zh', type: 'hero', data: { heading: 'Zqx hero', logo_url: pic.url, ctas: [] } },
    { id: 'zi', type: 'image', data: { url: pic.url } },
    { id: 'zo', type: 'image', data: { url: pic.url, alt: 'Zqx own words' } },
    { id: 'zc', type: 'columns', data: { columns: [{ id: 'c1', blocks: [{ id: 'zn', type: 'image', data: { url: pic.url } }] }, { id: 'c2', blocks: [] }] } },
    { id: 'zg', type: 'gallery', data: { source: 'items', item_ids: [pic.id], show_captions: true } },
  ] }))
  await publish()
  const home = await page('/')
  assert.equal(home.status, 200, home.body.slice(0, 300))
  const esc = pic.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  assert.match(home.body, new RegExp('<img src="' + esc + '" alt="Pad Thai with prawns" style'), 'the hero logo')
  assert.ok(count(home.body, new RegExp('<img src="' + esc + '" alt="Pad Thai with prawns"\\s+style="width:100%', 'g')) >= 2,
    'an Image block with no alt text of its own, inside columns too')
  assert.match(home.body, new RegExp('<img src="' + esc + '" alt="Zqx own words"'), 'its own alt text wins')
  assert.match(home.body, /alt="Pad Thai with prawns"\s+loading="lazy"/, 'the gallery')
  assert.match(home.body, /data-gallery-bar style="[^"]*">\s*<span style="[^"]*">Pad Thai with prawns<\/span>/, 'the caption is the alt text, not the file name')
  assert.doesNotMatch(home.body, /IMG_2034/, 'the file name shows nowhere once there is alt text')

  // Cleared: the gallery falls back to the file name, the Image to none.
  await ok(owner.patch('/api/media/items/' + pic.id, { alt_text: '' }))
  const again = await page('/')
  assert.match(again.body, /alt="IMG_2034\.png"\s+loading="lazy"/)
  assert.match(again.body, new RegExp('<img src="' + esc + '" alt="Zqx hero"'), 'the hero logo falls back to the heading')
})

test('FAQ: answers with links and line breaks; one FAQPage for the page, pop-ups left out', async () => {
  await ok(owner.post('/api/website/pages', {
    slug: 'zqx-faqpop', title: 'Zqx pop', kind: 'modal', is_published: true,
    blocks: [{ id: 'mf', type: 'faq', data: { items: [{ q: 'Zqx pop question?', a: 'Zqx pop answer.' }] } }],
  }))
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    { id: 'f1', type: 'faq', data: { heading: 'Zqx FAQ', items: [
      { q: 'Can I book?', a: 'Yes, see [our menu](/menu) first.\nOr call [us](tel:0123 456).' },
      { q: 'Is it safe?', a: 'A [trick](javascript:alert) link.' },
      { q: 'Only a question?', a: '' },
    ] } },
    { id: 'f2', type: 'faq', data: { items: [{ q: 'Parking <b>?', a: 'Round the back.' }] } },
  ] }))
  await publish()
  const home = await page('/')
  assert.equal(home.status, 200, home.body.slice(0, 300))
  assert.match(home.body, /see <a href="\/menu" style="[^"]*">our menu<\/a> first\.<br \/>Or call <a href="tel:0123456"/,
    'a link and a line break, drawn as shared/faqBlock.js draws them')
  assert.match(home.body, /A trick link\./, 'a link that may not be opened shows only its words')
  assert.doesNotMatch(home.body, /javascript:/)
  assert.match(home.body, /Parking &lt;b&gt;\?/, 'a question is text')

  const ld = [...home.body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)]
    .map(m => JSON.parse(m[1])).filter(j => j['@type'] === 'FAQPage')
  assert.equal(ld.length, 1, 'one FAQPage for the page')
  assert.deepEqual(ld[0].mainEntity.map(q => q.name), ['Can I book?', 'Is it safe?', 'Parking <b>?'],
    'every FAQ block on the page, in order; a question with no answer and the pop-up\'s left out')
  assert.equal(ld[0].mainEntity[0].acceptedAnswer.text, 'Yes, see our menu first.\nOr call us.')

  const other = await page('/p/zqx-events')
  assert.doesNotMatch(other.body, /"FAQPage"/, 'no FAQ blocks, no FAQPage')
})

test('migration 335: a snapshot published before it gets noindex on every page and the language, so nothing reads as changed', async () => {
  await publish()
  // The snapshot as it was before 335: pages without noindex (one hidden
  // page keeps its own, as a snapshot made after 335 would hold), and no
  // language in its tenant_site.
  await sql`
    UPDATE tenant_site
       SET published_snapshot = jsonb_set(published_snapshot, '{tenant_pages}', (
             SELECT COALESCE(jsonb_agg(CASE WHEN (p->>'noindex')::boolean THEN p ELSE p - 'noindex' END ORDER BY i), '[]'::jsonb)
               FROM jsonb_array_elements(published_snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)))
               #- '{tenant_site,language}'
     WHERE tenant_id = ${ids.a}`
  let status = await ok(owner.get('/api/website/tenant-site/publish-status'))
  assert.equal(status.in_sync, false, 'without the update every page reads as changed')
  // A language saved in the draft, not published.
  await ok(owner.patch('/api/website/tenant-site', { language: 'de-DE' }))
  assert.match((await page('/')).body, /<html lang="de-DE">/, 'without the update the draft language reaches the live site')

  const text = fs.readFileSync(new URL('../../migrations/335_website_page_seo.sql', import.meta.url), 'utf8')
  const updates = text.split(/;\s*\n/).map(s => s.replace(/^\s*--.*$/gm, '').trim()).filter(s => /^UPDATE tenant_site/.test(s))
  assert.equal(updates.length, 3, 'tenant pages, location pages and the language')
  for (const u of updates) await sql.unsafe(u)
  assert.match((await page('/')).body, /<html lang="en-GB">/, 'the live site keeps the published language')
  status = await ok(owner.get('/api/website/tenant-site/publish-status'))
  assert.deepEqual(status.changes.map(c => c.label), ['SEO'], 'only the language waits: ' + JSON.stringify(status.changes))
  await ok(owner.patch('/api/website/tenant-site', { language: null }))
  status = await ok(owner.get('/api/website/tenant-site/publish-status'))
  assert.equal(status.in_sync, true, JSON.stringify(status.changes))
  const [row] = await sql`SELECT published_snapshot->'tenant_pages' AS pages FROM tenant_site WHERE tenant_id = ${ids.a}`
  assert.ok(row.pages.find(p => p.slug === 'zqx-staff')?.noindex === true, 'a page hidden since keeps its noindex')
})
