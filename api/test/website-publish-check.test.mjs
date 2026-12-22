// Website builder steps S2, D2 and E3 (docs/WEBSITE_BUILDER.md): the check
// before publishing (GET /website/tenant-site/publish-check, and publishing
// refused on errors unless accept_errors); locked blocks, which only owners
// and admins change, delete, lock or unlock, on every page a save reaches;
// hidden blocks, block names, the CSS class name and the Design tab's
// parts on the published site. Pages inside pages (migration 378): a link
// to a page's old address is a warning (moved_link), the header's and
// footer's links too, and so is a published page inside a page that isn't
// (parent_draft), in the check of staging and of a version.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp, getApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'
import { env } from '../src/config/env.js'
import { INTERNAL_CALL_HEADER, INTERNAL_CALL_SECRET } from '../src/middleware/auth.js'

let ids, owner, admin, operator, viewer, W

const site = { host: 'zqx-site.' + env.PUBLIC_ROOT_DOMAIN }
async function page(url) {
  const app = await getApp()
  const res = await app.inject({ method: 'GET', url, headers: { [INTERNAL_CALL_HEADER]: INTERNAL_CALL_SECRET, ...site } })
  return { status: res.statusCode, body: res.body }
}
const homeBlocks = async () => (await ok(owner.get('/api/website/tenant-site'))).home_blocks || []
const check = () => ok(owner.get('/api/website/tenant-site/publish-check'))
const mine = list => list.filter(x => /^zqx-/.test(x.block_id || '') || /Zqx/.test(x.place?.label || ''))

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  owner = as(A.owner, ids.a)
  admin = as(A.admin, ids.a)
  operator = as(A.operator, ids.a)
  viewer = as(A.viewer, ids.a)
  await ok(owner.patch('/api/website/tenant-site', { is_published: true, meta_description: 'Zqx site words.' }))
  // Operators get Website Manage here: someone who edits the site but can't lock.
  const roles = await ok(owner.get('/api/access/roles'))
  const role = roles.find(r => r.key === 'operator')
  await ok(owner.patch('/api/access/roles/' + role.id, { permissions: { ...role.permissions, website: 'manage' } }))
})
after(closeApp)

test('the check before publishing: errors need Publish anyway, warnings don\'t; each names its block', async () => {
  const before = await homeBlocks()
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    ...before,
    { id: 'zqx-link', type: 'text', name: 'Zqx intro', data: { html: '<p><a href="/p/zqx-nowhere">Read</a></p>' } },
    { id: 'zqx-img', type: 'image', data: { url: '/uploads/zqx/none.jpg' } },
    { id: 'zqx-hidden', type: 'text', hidden: true, data: { html: '<p><a href="/p/zqx-gone">x</a></p>' } },
  ] }))
  const testPage = await ok(owner.post('/api/website/pages', {
    slug: 'zqx-test', title: 'Zqx test page', kind: 'page', is_published: true, meta_description: 'd', blocks: [],
  }))

  assert.equal((await viewer.get('/api/website/tenant-site/publish-check')).status, 403, 'no Website access')
  const c = await check()
  assert.equal(c.checked, true)
  const errors = mine(c.errors)
  assert.deepEqual(errors.map(e => [e.code, e.block_id]).sort(), [['broken_link', 'zqx-link'], ['test_page', null]])
  const link = errors.find(e => e.code === 'broken_link')
  assert.equal(link.block_name, 'Zqx intro')
  assert.equal(link.block_type, 'text')
  assert.equal(link.place.section, 'tenant-page')
  const tp = errors.find(e => e.code === 'test_page')
  assert.equal(tp.place.page_id, testPage.id)
  assert.equal(tp.place.section, 'tenant-pages')
  assert.ok(mine(c.warnings).some(w => w.code === 'missing_alt' && w.block_id === 'zqx-img'))
  assert.ok(!JSON.stringify(c).includes('zqx-hidden'), 'a hidden block isn\'t checked')

  // Publishing (now or at a time) is refused with the check, until ticked.
  const refused = await owner.post('/api/website/tenant-site/publish', {})
  assert.equal(refused.status, 409, refused.body)
  assert.equal(refused.json.code, 'publish_check')
  assert.match(refused.json.error, /found \d+ problems to fix first/)
  const at = new Date(Date.now() + 3600_000).toISOString()
  const later = await owner.post('/api/website/tenant-site/schedule-publish', { at })
  assert.equal(later.status, 409)
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))

  // Fixed: the errors are gone and publishing needs no tick.
  await ok(owner.patch('/api/website/pages/' + testPage.id, { is_published: false }))
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    ...before, { id: 'zqx-link', type: 'text', data: { html: '<p><a href="/p/zqx-nowhere#x">Read</a></p>' } },
  ] }))
  assert.deepEqual(mine((await check()).errors).map(e => e.code), ['broken_link'])
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: before }))
  const clean = await check()
  assert.deepEqual(mine(clean.errors), [])
  if (!clean.errors.length) await ok(owner.post('/api/website/tenant-site/publish', {}))
})

test('locked blocks: only owners and admins change, delete, lock or unlock them; moving is fine', async () => {
  const base = await homeBlocks()
  const locked = { id: 'zqx-lock', type: 'text', name: 'Zqx legal', locked: true, data: { html: '<p>Zqx legal words</p>' } }
  const free = { id: 'zqx-free', type: 'text', data: { html: '<p>Zqx free words</p>' } }
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [...base, locked, free] }))
  const stored = (await homeBlocks()).find(b => b.id === 'zqx-lock')
  assert.equal(stored.locked, true)
  assert.equal(stored.name, 'Zqx legal', 'the name is kept')

  const save = (who, blocks) => who.patch('/api/website/tenant-site', { home_blocks: blocks })
  const changed = { ...locked, data: { html: '<p>Zqx other words</p>' } }
  const r1 = await save(operator, [...base, changed, free])
  assert.equal(r1.status, 403)
  assert.equal(r1.json.code, 'locked_blocks')
  assert.deepEqual(r1.json.locked_ids, ['zqx-lock'])
  assert.match(r1.json.error, /only an owner or an admin can change/)
  assert.equal((await save(operator, [...base, free])).json.code, 'locked_blocks', 'deleting')
  assert.deepEqual((await save(operator, [...base, { ...locked, locked: false }, free])).json.locked_ids, ['zqx-lock'], 'unlocking')
  assert.deepEqual((await save(operator, [...base, locked, { ...free, locked: true }])).json.locked_ids, ['zqx-free'], 'locking')
  assert.equal((await save(operator, [...base, { ...locked, hidden: true }, free])).status, 403, 'hiding is a change')
  // Moving it, and changing the blocks around it: fine.
  await ok(save(operator, [...base, { ...free, data: { html: '<p>Zqx moved</p>' } }, locked]))
  // Taken off the site by a hidden Columns block around it, or a copy put
  // under its id: changes (review fixes).
  const hiddenCols = { id: 'zqx-hc', type: 'columns', hidden: true, data: { columns: [{ id: 'zqx-hc1', blocks: [locked] }, { id: 'zqx-hc2', blocks: [] }] } }
  assert.equal((await save(operator, [...base, hiddenCols, free])).status, 403, 'hidden by the block around it')
  assert.equal((await save(operator, [...base, changed, { ...hiddenCols, hidden: false }, free])).status, 403, 'a copy under its id')
  // Brand & theme's address takes the look only, never the blocks.
  const bd = await ok(operator.get('/api/website/brand-defaults'))
  await ok(operator.patch('/api/website/brand-defaults', { theme: bd.theme, home_blocks: [...base, free] }))
  assert.ok((await homeBlocks()).some(b => b.id === 'zqx-lock' && b.locked), 'brand-defaults left the blocks alone')
  // An admin changes and unlocks it.
  await ok(save(admin, [...base, changed]))
  await ok(save(admin, [...base, { ...changed, locked: false }]))
  await ok(save(operator, [...base, { ...changed, locked: false, data: { html: '<p>Zqx again</p>' } }]))
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: base }))
})

test('copying a version to staging or putting it live can\'t take a lock away: only owners and admins', async () => {
  const base = await homeBlocks()
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const [latest] = await ok(owner.get('/api/website/tenant-site/publishes'))
  assert.equal(latest.is_live, true)
  const locked = { id: 'zqx-olock', type: 'text', locked: true, data: { html: '<p>Zqx newer lock</p>' } }
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [...base, locked] }))
  for (const how of ['restore', 'put-live']) {
    const r = await operator.post('/api/website/tenant-site/publishes/' + latest.id + '/' + how, { accept_errors: true })
    assert.equal(r.status, 403, how)
    assert.deepEqual(r.json.locked_ids, ['zqx-olock'], how)
    assert.ok((await homeBlocks()).some(b => b.id === 'zqx-olock'), how + ': nothing was put back')
  }
  await ok(admin.post('/api/website/tenant-site/publishes/' + latest.id + '/restore', {}))
  assert.ok(!(await homeBlocks()).some(b => b.id === 'zqx-olock'), 'an admin can')
})

test('locked blocks on pages, pop-ups and location pages', async () => {
  const locked = { id: 'zqx-plock', type: 'columns', locked: true, data: { columns: [
    { id: 'zqx-c1', blocks: [{ id: 'zqx-in', type: 'text', data: { html: '<p>Zqx inside</p>' } }] }, { id: 'zqx-c2', blocks: [] },
  ] } }
  assert.equal((await operator.post('/api/website/pages', { slug: 'zqx-op', title: 'Zqx op', kind: 'page', blocks: [locked] })).status, 403,
    'a new page with a locked block: only owners and admins lock')
  const p = await ok(owner.post('/api/website/pages', { slug: 'zqx-locked', title: 'Zqx locked', kind: 'page', blocks: [locked] }))
  // Taking a block out of a locked container is a change to it.
  const out = { ...locked, data: { columns: [{ id: 'zqx-c1', blocks: [] }, { id: 'zqx-c2', blocks: [] }] } }
  const r = await operator.patch('/api/website/pages/' + p.id, { blocks: [out, { id: 'zqx-in', type: 'text', data: { html: '<p>Zqx inside</p>' } }] })
  assert.equal(r.status, 403)
  await ok(operator.patch('/api/website/pages/' + p.id, { title: 'Zqx renamed' }), 'other fields are fine')
  assert.equal((await operator.delete('/api/website/pages/' + p.id)).status, 403, 'deleting the page deletes the block')
  await ok(admin.delete('/api/website/pages/' + p.id))

  // A location page.
  const cfg = await ok(owner.get('/api/website/config?venue_id=' + W))
  const was = cfg.page_blocks || []
  await ok(owner.patch('/api/website/config?venue_id=' + W, { page_blocks: [...was, locked] }))
  assert.equal((await operator.patch('/api/website/config?venue_id=' + W, { page_blocks: was })).status, 403)
  await ok(operator.patch('/api/website/config?venue_id=' + W, { page_blocks: [locked, ...was] }), 'moved')
  await ok(owner.patch('/api/website/config?venue_id=' + W, { page_blocks: was }))
})

test('the site: hidden blocks aren\'t drawn; the CSS class, the Design tab\'s parts and its fonts are', async () => {
  const base = await homeBlocks()
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: [
    ...base,
    { id: 'zqx-shown', type: 'text', data: {
      html: '<h2>Zqx styled heading</h2><p>Zqx styled words <a href="/menu">menu</a></p>',
      css_class: 'zqx-offer summer', design: {
        colours: { heading: '#123456', link: 'accent' },
        type: { heading: { font: 'Lora', size: 'lg', case: 'upper' } },
        box: { radius: 'md', width: 'narrow', border: { width: 2, colour: 'primary' } },
      },
    } },
    { id: 'zqx-gone', type: 'text', hidden: true, data: { html: '<p>Zqx hidden words</p>' } },
  ] }))
  await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))
  const { status, body } = await page('/')
  assert.equal(status, 200)
  assert.match(body, /Zqx styled heading/)
  assert.doesNotMatch(body, /Zqx hidden words/)
  const wrapper = body.match(/<div[^>]*class="[^"]*\bzqx-offer summer\b[^"]*"[^>]*>/)
  assert.ok(wrapper, 'the CSS class names on the block\'s wrapper')
  assert.match(wrapper[0], /data-set="heading link hfont hsize hupper"/)
  assert.match(wrapper[0], /--blk-heading:\s*#123456/)
  assert.match(wrapper[0], /max-width:\s*min\(720px/)
  assert.match(body, /fonts\.googleapis\.com\/css2\?[^"']*family=Lora/)
  assert.match(body, /\.blk\[data-set~="heading"\] :is\(h1,h2,h3,h4,h5,h6\)\{color:var\(--blk-heading\)!important\}/)
  await ok(owner.patch('/api/website/tenant-site', { home_blocks: base }))
})

// A link to a moved page's old address (home and header), one to a page
// that isn't there, and a published page inside a draft: the pages and links
// made with `p` in their slugs; undo() puts the home page and header back.
async function nestedSite(p) {
  const base = await homeBlocks()
  const site0 = await ok(owner.get('/api/website/tenant-site'))
  const make = (slug, extra = {}) => ok(owner.post('/api/website/pages', {
    slug, title: slug.replace(/-/g, ' '), kind: 'page', is_published: true, meta_description: 'd', blocks: [], ...extra,
  }))
  const nest = (child, parent) => sql`UPDATE website_pages SET parent_id = ${parent.id} WHERE id = ${child.id} AND tenant_id = ${ids.a}`
  const menus = await make(p + '-menus')
  const lunch = await make(p + '-lunch')
  const bar = await make(p + '-bar', { is_published: false })
  const gin = await make(p + '-gin')
  await nest(lunch, menus)
  await nest(gin, bar)
  const blockId = 'zqx-moved-' + p
  await ok(owner.patch('/api/website/tenant-site', {
    home_blocks: [...base, { id: blockId, type: 'text', name: 'Zqx moved', data: { html:
      '<p><a href="/p/' + p + '-lunch?from=home">Old</a> <a href="/p/' + p + '-menus/' + p + '-lunch">New</a> <a href="/p/' + p + '-menus/' + p + '-nothing">Gone</a></p>' } }],
    header_config: { ...(site0.header_config || {}), links: [{ label: 'Zqx lunch', url: '/p/' + p + '-lunch' }] },
  }))
  const words = 'has a link that goes to /p/' + p + '-lunch, which now lives at /p/' + p + '-menus/' + p + '-lunch: the old address forwards there, but change the link'
  const ofMine = list => list.filter(x => x.block_id === blockId || x.place?.section === 'tenant-header' || x.place?.page_id === gin.id)
  return {
    expectFound(c, draftWords) {
      assert.equal(c.checked, true)
      assert.deepEqual(ofMine(c.errors).map(e => [e.code, e.block_id]), [['broken_link', blockId]], 'only the page that isn\'t there is broken')
      const warn = ofMine(c.warnings).filter(w => w.code !== 'no_description')
      assert.deepEqual(warn.map(w => [w.code, w.place.section, w.block_id]).sort(), [
        ['moved_link', 'tenant-header', null], ['moved_link', 'tenant-page', blockId], ['parent_draft', 'tenant-pages', null],
      ])
      assert.equal(warn.find(w => w.block_id === blockId).text, words)
      assert.equal(warn.find(w => w.place.section === 'tenant-header').text, words)
      assert.equal(warn.find(w => w.code === 'parent_draft').text, draftWords.replace('<bar>', p + '-bar').replace('<title>', p + ' bar'))
    },
    async undo() {
      await ok(owner.patch('/api/website/tenant-site', { home_blocks: base, header_config: site0.header_config }))
      await sql`DELETE FROM website_pages WHERE id = ANY(${[gin.id, lunch.id]}::uuid[]) AND tenant_id = ${ids.a}`
      await sql`DELETE FROM website_pages WHERE id = ANY(${[menus.id, bar.id]}::uuid[]) AND tenant_id = ${ids.a}`
    },
  }
}

test('pages inside pages, in a version\'s check (Put live now): a moved page\'s old address and a page inside a draft are warnings', async () => {
  const n = await nestedSite('zqv')
  const v = (await ok(owner.post('/api/website/tenant-site/publish', { accept_errors: true }))).publish
  const pre = await ok(owner.get('/api/website/tenant-site/publishes/' + v.id))
  // A copy holds no drafts, so the address is worked out from the page's own.
  n.expectFound(pre.check, 'lives inside a page that isn\'t published: /p/<bar> shows Page not found while this page is live')
  await n.undo()
})

test('pages inside pages, in the check of staging: the same, the draft named', async () => {
  // Needs the staging bundle's pages to carry parent_id and path
  // (siteDataSvc.js, nested pages part A1).
  const n = await nestedSite('zqs')
  n.expectFound(await check(), 'lives inside "<title>", which isn\'t published: /p/<bar> shows Page not found while this page is live')
  await n.undo()
})
