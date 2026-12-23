// Pages inside pages (migration 378) through publish, History and roll back
// (publishSvc.js): the change list names a moved page with its address, a
// page carried along by a draft above it at its new address, and a reorder
// once as "Page order"; Copy to staging brings a nested tree back;
// a roll back settles the tree on one the rules allow (settlePages(),
// shared/pageTree.js), so the four cases the trigger would refuse each
// restore without an error (too deep, a parent that became a modal with
// pages kept inside, a loop with a kept page, depth order alone not enough);
// Put live now's copy has each page's parent_id and path as staging has
// them; a version from before nesting restores. Parents are set with plain
// SQL in system mode here (the table's trigger works the path out): the
// page routes that take parent_id are tested in website-nested-pages.
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { as, ok, sql, closeApp } from './support/app.mjs'
import { resetAndSeed, A } from './support/seed.mjs'
import { fillTenant } from './support/fixtures.mjs'

let ids, owner, W, wareSlug

const URL_TS = '/api/website/tenant-site'
const publish = async () => (await ok(owner.post(URL_TS + '/publish', { accept_errors: true }))).publish
const preview = id => ok(owner.get(URL_TS + '/publishes/' + id))
const restore = id => ok(owner.post(URL_TS + '/publishes/' + id + '/restore', {}))
const putLive = id => ok(owner.post(URL_TS + '/publishes/' + id + '/put-live', { accept_errors: true }))
const status = () => ok(owner.get(URL_TS + '/publish-status'))
const make = (slug, { at = '', ...extra } = {}) => ok(owner.post('/api/website/pages' + at, {
  slug, title: slug.replace(/-/g, ' '), kind: 'page', is_published: true, meta_description: 'd', blocks: [], ...extra,
}))
const nest = (child, parent) => sql`UPDATE website_pages SET parent_id = ${parent?.id ?? null} WHERE id = ${child.id} AND tenant_id = ${ids.a}`
const rows = prefix => sql`
  SELECT id, slug, path, parent_id, kind, is_published, venue_id FROM website_pages
   WHERE tenant_id = ${ids.a} AND slug LIKE ${prefix + '%'} ORDER BY slug`
/** { slug: 'path' } of the pages whose slug starts with prefix, ' (draft)' after a draft's. */
const shape = async prefix => Object.fromEntries((await rows(prefix)).map(r => [r.slug, r.path + (r.is_published ? '' : ' (draft)')]))
const liveCopy = async () => (await sql`
  SELECT wp.snapshot FROM website_publishes wp JOIN tenant_site ts ON ts.live_publish_id = wp.id
   WHERE ts.tenant_id = ${ids.a}`)[0].snapshot
const copyPages = snap => [...(snap.tenant_pages || []), ...Object.values(snap.venue_pages || {}).flat()]

before(async () => {
  ids = await resetAndSeed()
  const filled = await fillTenant(A.owner, ids.a)
  assert.deepEqual(filled.failed, [], 'fixtures')
  W = filled.ids.venue
  owner = as(A.owner, ids.a)
  wareSlug = (await sql`SELECT slug FROM venues WHERE id = ${W} AND tenant_id = ${ids.a}`)[0].slug
  await ok(owner.patch(URL_TS, { is_published: true, meta_description: 'Npr site words.' }))
})
after(closeApp)

test('the change list: a moved page with its new address; a reorder once as Page order; a page that only follows its parent is not listed', async () => {
  const about = await make('npc-about')
  const menus = await make('npc-menus')
  const lunch = await make('npc-lunch')
  const kids = await make('npc-kids')
  const events = await make('npc-events', { at: '?venue_id=' + W })
  const brunch = await make('npc-brunch', { at: '?venue_id=' + W })
  await nest(kids, lunch)
  await publish()
  const live = copyPages(await liveCopy())
  assert.equal(live.find(p => p.id === kids.id).path, 'npc-lunch/npc-kids', 'the copy holds the path')
  assert.equal(live.find(p => p.id === kids.id).parent_id, lunch.id, 'and the parent')

  // lunch moves inside menus (kids goes with it); brunch inside events.
  await nest(lunch, menus)
  await nest(brunch, events)
  assert.equal((await shape('npc-kids'))['npc-kids'], 'npc-menus/npc-lunch/npc-kids', 'the trigger took kids along')
  const mine = changes => changes.filter(c => /npc|order/i.test(c.label))
  let s = mine((await status()).changes)
  assert.deepEqual(s.map(c => c.label).sort(), [
    'Page "npc lunch" moved to /p/npc-menus/npc-lunch',
    (await sql`SELECT name FROM venues WHERE id = ${W}`)[0].name + ': page "npc brunch" moved to /locations/' + wareSlug + '/p/npc-events/npc-brunch',
  ].sort(), 'kids only follows lunch: not listed')
  const moved = s.find(c => /npc lunch/.test(c.label))
  assert.equal(moved.kind, 'changed')
  assert.equal(moved.ref, 'page:' + lunch.id, 'Show changes still offered')

  // Show changes: the page's address live and on staging.
  const sc = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + kids.id))
  assert.equal(sc.live_path, '/p/npc-lunch/npc-kids')
  assert.equal(sc.staging_path, '/p/npc-menus/npc-lunch/npc-kids')
  const scv = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + brunch.id))
  assert.equal(scv.live_path, '/locations/' + wareSlug + '/p/npc-brunch')
  assert.equal(scv.staging_path, '/locations/' + wareSlug + '/p/npc-events/npc-brunch')
  await publish()

  // A reorder (about, and the location's events): one entry for each, no
  // ref; a rename of a parent lists the parent only.
  await sql`UPDATE website_pages SET sort_order = sort_order + 50 WHERE id = ANY(${[about.id, events.id]}::uuid[])`
  await ok(owner.patch('/api/website/pages/' + menus.id, { slug: 'npc-food' }))
  s = mine((await status()).changes)
  const order = s.filter(c => /page order/i.test(c.label))
  assert.deepEqual(order.map(c => c.label).sort(), [
    'Page order', (await sql`SELECT name FROM venues WHERE id = ${W}`)[0].name + ': page order',
  ].sort(), 'one per scope')
  assert.ok(order.every(c => !c.ref && c.kind === 'changed'))
  assert.ok(s.some(c => c.label === 'Page "npc menus"' && c.ref === 'page:' + menus.id), 'the renamed parent is a change')
  assert.ok(!s.some(c => /npc about|npc events/.test(c.label)), 'the reordered pages are in Page order only')
  assert.ok(!s.some(c => /npc lunch|npc kids/.test(c.label)), 'the pages inside it only follow: not listed')
  await publish()
  assert.equal((await status()).in_sync, true)
})

test('a published page inside a draft: the draft renamed or moved lists the page at its new address', async () => {
  // A draft is in neither copy (only published pages are copied), so it
  // can't explain the move: the page inside it is listed.
  const menus = await make('npq-menus', { is_published: false })
  const lunch = await make('npq-lunch', { parent_id: menus.id })
  const kids = await make('npq-kids', { parent_id: lunch.id })
  const stage = await make('npq-stage', { at: '?venue_id=' + W })
  const events = await make('npq-events', { at: '?venue_id=' + W, is_published: false })
  const brunch = await make('npq-brunch', { at: '?venue_id=' + W, parent_id: events.id })
  await publish()
  assert.equal((await status()).in_sync, true, 'nothing waiting')
  const venueName = (await sql`SELECT name FROM venues WHERE id = ${W}`)[0].name
  const mine = changes => changes.filter(c => /npq/.test(c.label))

  // The draft menus renamed; the location's draft events moved inside stage.
  await ok(owner.patch('/api/website/pages/' + menus.id, { slug: 'npq-food' }))
  await ok(owner.patch('/api/website/pages/' + events.id, { parent_id: stage.id }))
  assert.deepEqual(await shape('npq-'), {
    'npq-brunch': 'npq-stage/npq-events/npq-brunch', 'npq-events': 'npq-stage/npq-events (draft)',
    'npq-food': 'npq-food (draft)', 'npq-kids': 'npq-food/npq-lunch/npq-kids',
    'npq-lunch': 'npq-food/npq-lunch', 'npq-stage': 'npq-stage',
  })
  const st = await status()
  assert.equal(st.in_sync, false, 'not "Nothing to publish"')
  const want = [
    'Page "npq lunch" now at /p/npq-food/npq-lunch',
    venueName + ': page "npq brunch" now at /locations/' + wareSlug + '/p/npq-stage/npq-events/npq-brunch',
  ].sort()
  assert.deepEqual(mine(st.changes).map(c => c.label).sort(), want, 'kids only follows lunch: not listed')
  const l = st.changes.find(c => /npq lunch/.test(c.label))
  assert.deepEqual({ kind: l.kind, ref: l.ref, page_id: l.page_id }, { kind: 'changed', ref: 'page:' + lunch.id, page_id: lunch.id })
  const b = st.changes.find(c => /npq brunch/.test(c.label))
  assert.deepEqual({ kind: b.kind, ref: b.ref, venue_id: b.venue_id }, { kind: 'changed', ref: 'page:' + brunch.id, venue_id: W })
  assert.deepEqual(await status(), st, 'the same list each time')
  const sc = await ok(owner.get(URL_TS + '/publish-changes?ref=page:' + lunch.id))
  assert.deepEqual([sc.live_path, sc.staging_path], ['/p/npq-menus/npq-lunch', '/p/npq-food/npq-lunch'])

  const v = await publish()
  assert.deepEqual(mine(v.changes).map(c => c.label).sort(), want, 'History lists it too')
  assert.equal((await status()).in_sync, true)
  const live = copyPages(await liveCopy())
  assert.equal(live.find(p => p.id === kids.id).path, 'npq-food/npq-lunch/npq-kids', 'the live copy has the new address')

  // A published page inside the draft renamed: it is listed (at its new
  // address, as its parent is a draft); the page inside it only follows.
  await ok(owner.patch('/api/website/pages/' + lunch.id, { slug: 'npq-dinner' }))
  assert.deepEqual(mine((await status()).changes).map(c => c.label), ['Page "npq lunch" now at /p/npq-food/npq-dinner'])
  await publish()
  assert.equal((await status()).in_sync, true)
})

test('Copy to staging brings a nested tree back: moved, renamed and new pages inside', async () => {
  const menus = await make('npt-menus')
  const lunch = await make('npt-lunch')
  const kids = await make('npt-kids')
  const about = await make('npt-about')
  const events = await make('npt-events', { at: '?venue_id=' + W })
  const brunch = await make('npt-brunch', { at: '?venue_id=' + W })
  await nest(lunch, menus)
  await nest(kids, lunch)
  await nest(brunch, events)
  const v1 = await publish()
  const was = await shape('npt-')

  // Since: kids moved inside about, menus renamed (lunch follows), a new
  // page inside lunch, brunch out of events.
  await nest(kids, about)
  await ok(owner.patch('/api/website/pages/' + menus.id, { slug: 'npt-food' }))
  const specials = await make('npt-specials')
  await nest(specials, lunch)
  await nest(brunch, null)
  assert.equal((await shape('npt-'))['npt-specials'], 'npt-food/npt-lunch/npt-specials')

  const pre = await preview(v1.id)
  assert.deepEqual(await preview(v1.id), pre, 'the same plan each time')
  const draft = pre.drafts.find(d => d.id === specials.id)
  assert.deepEqual({ renamed_to: draft.renamed_to, moved_to_top: draft.moved_to_top, new_path: draft.new_path, path: draft.path }, {
    renamed_to: null, moved_to_top: false, new_path: 'npt-menus/npt-lunch/npt-specials', path: 'npt-food/npt-lunch/npt-specials',
  }, 'kept inside lunch, which goes back inside menus')
  const lost = pre.lost.map(c => c.label)
  for (const l of ['Page "npt kids"', 'Page "npt menus"']) assert.ok(lost.includes(l), l + ' in ' + JSON.stringify(lost))
  assert.ok(!lost.some(l => /npt lunch/.test(l)), 'lunch only followed menus: no work of its own lost')

  const r = await restore(v1.id)
  assert.ok(r.drafts.some(d => d.id === specials.id && d.new_path === 'npt-menus/npt-lunch/npt-specials'))
  assert.deepEqual(await shape('npt-'), { ...was, 'npt-specials': 'npt-menus/npt-lunch/npt-specials (draft)' })
  const [k] = await rows('npt-kids')
  assert.equal(k.parent_id, lunch.id)
  const [b] = await rows('npt-brunch')
  assert.equal(b.parent_id, events.id, 'a location\'s pages too')
  assert.equal(b.venue_id, W)
})

test('a roll back the trigger would refuse page by page settles the tree instead: (a) too deep', async () => {
  // The version: menus inside food. Staging since: menus at the top, with
  // lunch inside it and specials inside lunch.
  const food = await make('npa-food')
  const menus = await make('npa-menus')
  await nest(menus, food)
  const v = await publish()
  await nest(menus, null)
  const lunch = await make('npa-lunch')
  const specials = await make('npa-specials')
  await nest(lunch, menus)
  await nest(specials, lunch)

  const pre = await preview(v.id)
  const d = id => pre.drafts.find(x => x.id === id)
  assert.equal(d(specials.id).moved_to_top, true, 'food/menus/lunch/specials would be 4 levels: a kept page moves up')
  assert.equal(d(specials.id).new_path, 'npa-specials')
  assert.equal(d(lunch.id).moved_to_top, false)
  assert.equal(d(lunch.id).new_path, 'npa-food/npa-menus/npa-lunch')
  await restore(v.id)
  assert.deepEqual(await shape('npa-'), {
    'npa-food': 'npa-food', 'npa-menus': 'npa-food/npa-menus',
    'npa-lunch': 'npa-food/npa-menus/npa-lunch (draft)', 'npa-specials': 'npa-specials (draft)',
  })
})

test('(b) a parent that became a modal in the version, with pages made inside it since', async () => {
  const offer = await make('npb-offer', { kind: 'modal' })
  const v = await publish()
  await sql`UPDATE website_pages SET kind = 'page' WHERE id = ${offer.id} AND tenant_id = ${ids.a}`
  const terms = await make('npb-terms')
  await nest(terms, offer)
  assert.equal((await shape('npb-'))['npb-terms'], 'npb-offer/npb-terms')

  const pre = await preview(v.id)
  assert.equal(pre.drafts.find(x => x.id === terms.id).moved_to_top, true)
  await restore(v.id)
  const [o] = await rows('npb-offer')
  assert.equal(o.kind, 'modal')
  assert.deepEqual(await shape('npb-'), { 'npb-offer': 'npb-offer', 'npb-terms': 'npb-terms (draft)' })
})

test('(c) a loop with a kept page: the version has W inside K (a draft then), staging since has K inside W', async () => {
  const k = await make('npc2-k', { is_published: false })
  const w = await make('npc2-w')
  await nest(w, k)
  const v = await publish()
  const inCopy = copyPages(await liveCopy())
  assert.ok(!inCopy.some(p => p.id === k.id), 'K, a draft, is not in the copy')
  assert.equal(inCopy.find(p => p.id === w.id).path, 'npc2-k/npc2-w')
  await nest(w, null)
  await nest(k, w)

  const pre = await preview(v.id)
  assert.equal(pre.drafts.find(x => x.id === k.id).moved_to_top, true, 'the loop is cut at the kept page')
  await restore(v.id)
  assert.deepEqual(await shape('npc2-'), { 'npc2-k': 'npc2-k (draft)', 'npc2-w': 'npc2-k/npc2-w' })
})

test('(d) parents first is not enough on its own: staging a > b, the version x > y > a and x2 > y2 > b', async () => {
  const p = {}
  for (const n of ['a', 'b', 'x', 'y', 'x2', 'y2']) p[n] = await make('npd-' + n)
  await nest(p.y, p.x)
  await nest(p.a, p.y)
  await nest(p.y2, p.x2)
  await nest(p.b, p.y2)
  const v = await publish()
  await nest(p.a, null)
  await nest(p.b, p.a)
  assert.equal((await shape('npd-b'))['npd-b'], 'npd-a/npd-b')

  const pre = await preview(v.id)
  assert.deepEqual(pre.drafts.filter(x => /^npd-/.test(x.slug)), [], 'every page is in the version')
  await restore(v.id)
  assert.deepEqual(await shape('npd-'), {
    'npd-a': 'npd-x/npd-y/npd-a', 'npd-b': 'npd-x2/npd-y2/npd-b', 'npd-x': 'npd-x', 'npd-x2': 'npd-x2',
    'npd-y': 'npd-x/npd-y', 'npd-y2': 'npd-x2/npd-y2',
  })
})

test('Put live now: the live copy has each page\'s parent and path as staging has them (a parent gone, renamed, given a new id)', async () => {
  // The version: lunch inside menus; wine inside cellar (a draft then, deleted
  // since); gin inside bar (a draft then, renamed since as a page of the
  // version takes its slug); kids inside club, whose id staging gives to a
  // location's page since (so the roll back gives club a new id).
  const menus = await make('npl-menus')
  const lunch = await make('npl-lunch')
  const cellar = await make('npl-cellar', { is_published: false })
  const wine = await make('npl-wine')
  const bar = await make('npl-pub', { is_published: false })
  const gin = await make('npl-gin')
  const z = await make('npl-bar')
  const club = await make('npl-club')
  const kids = await make('npl-kids')
  await nest(lunch, menus)
  await nest(wine, cellar)
  await nest(gin, bar)
  await nest(kids, club)
  const v = await publish()

  await sql`DELETE FROM website_pages WHERE id = ${cellar.id} AND tenant_id = ${ids.a}`
  await ok(owner.patch('/api/website/pages/' + z.id, { slug: 'npl-z' }))
  await ok(owner.patch('/api/website/pages/' + bar.id, { slug: 'npl-bar' }))
  await sql`UPDATE website_pages SET venue_id = ${W} WHERE id = ${club.id} AND tenant_id = ${ids.a}`
  await ok(owner.patch('/api/website/pages/' + menus.id, { title: 'npl menus newer' }))

  const pre = await preview(v.id)
  const barDraft = pre.drafts.find(x => x.id === bar.id)
  assert.equal(barDraft.renamed_to, 'npl-bar-2', 'renamed_to is the new path')
  await putLive(v.id)

  const staging = new Map((await rows('npl-')).map(r => [r.id, r]))
  const live = copyPages(await liveCopy()).filter(x => /^npl-/.test(x.slug))
  assert.ok(live.length >= 6, JSON.stringify(live.map(x => x.slug)))
  for (const pg of live) {
    const row = staging.get(pg.id)
    assert.ok(row, pg.slug + ' is a staging row under the same id')
    assert.equal(pg.path, row.path, pg.slug + ': path')
    assert.equal(pg.parent_id ?? null, row.parent_id ?? null, pg.slug + ': parent_id')
  }
  const at = slug => live.find(x => x.slug === slug)
  assert.equal(at('npl-lunch').path, 'npl-menus/npl-lunch')
  assert.equal(at('npl-wine').path, 'npl-wine', 'its parent is gone: the top level')
  assert.equal(at('npl-gin').path, 'npl-bar-2/npl-gin', 'inside the kept page, under its new slug')
  const newClub = at('npl-club')
  assert.notEqual(newClub.id, club.id, 'the version\'s club comes back under a new id')
  assert.equal(at('npl-kids').parent_id, newClub.id, 'and kids sits inside it')
  assert.equal(at('npl-kids').path, 'npl-club/npl-kids')
  assert.equal(staging.get(kids.id).path, 'npl-club/npl-kids')
  const s = await status()
  assert.ok(!s.changes.some(c => /npl/.test(c.label)), 'live and staging agree: ' + JSON.stringify(s.changes))
})

test('a version from before nesting (no parent or path on its pages) restores at the top level', async () => {
  const a = await make('npo-a')
  const b = await make('npo-b')
  const v = await publish()
  // As a copy the API made before migration 378, and as the migration left one.
  await sql`
    UPDATE website_publishes
       SET snapshot = jsonb_set(snapshot, '{tenant_pages}', (
             SELECT COALESCE(jsonb_agg(p - 'parent_id' - 'path' ORDER BY i), '[]'::jsonb)
               FROM jsonb_array_elements(snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)))
     WHERE id = ${v.id} AND tenant_id = ${ids.a}`
  const old = (await sql`SELECT snapshot FROM website_publishes WHERE id = ${v.id}`)[0].snapshot
  assert.ok(!old.tenant_pages.some(p => 'path' in p || 'parent_id' in p))
  await nest(b, a)
  const c = await make('npo-c')
  await nest(c, b)

  const pre = await preview(v.id)
  assert.equal(pre.drafts.find(x => x.id === c.id).new_path, 'npo-b/npo-c', 'a kept page stays inside its parent')
  await restore(v.id)
  assert.deepEqual(await shape('npo-'), { 'npo-a': 'npo-a', 'npo-b': 'npo-b', 'npo-c': 'npo-b/npo-c (draft)' })

  // The migration's shape: parent_id null and path = slug on every page.
  await sql`
    UPDATE website_publishes
       SET snapshot = jsonb_set(snapshot, '{tenant_pages}', (
             SELECT COALESCE(jsonb_agg(jsonb_build_object('parent_id', NULL, 'path', p->'slug') || p ORDER BY i), '[]'::jsonb)
               FROM jsonb_array_elements(snapshot->'tenant_pages') WITH ORDINALITY AS x(p, i)))
     WHERE id = ${v.id} AND tenant_id = ${ids.a}`
  await nest(b, a)
  await putLive(v.id)
  assert.deepEqual(await shape('npo-'), { 'npo-a': 'npo-a', 'npo-b': 'npo-b', 'npo-c': 'npo-b/npo-c (draft)' })
  assert.equal(copyPages(await liveCopy()).find(p => p.id === b.id).path, 'npo-b')
})
