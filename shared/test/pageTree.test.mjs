// shared/pageTree.js and shared/sitePages.js: a page's address with pages
// inside pages (migration 378), the builder's tree order and sibling groups,
// where a page may sit (the rule the API checks before the table's trigger),
// how an address finds its page (an old one included), and the tree a roll
// back settles on.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pagePath, locationPagePath } from '../sitePages.js'
import {
  childPath, pathSlugs, findPageAt, pageTree, siblingGroup, pageTrail,
  nestingProblem, parentChoices, settlePages, MAX_PAGE_DEPTH,
} from '../pageTree.js'

const page = (id, slug, extra = {}) => ({ id, slug, path: slug, kind: 'page', title: slug, sort_order: 0, parent_id: null, system_key: null, ...extra })
const PAGES = [
  page('menus', 'menus', { sort_order: 2 }),
  page('lunch', 'lunch', { path: 'menus/lunch', parent_id: 'menus', sort_order: 1 }),
  page('dinner', 'dinner', { path: 'menus/dinner', parent_id: 'menus', sort_order: 0 }),
  page('kids', 'kids', { path: 'menus/lunch/kids', parent_id: 'lunch' }),
  page('about', 'about', { sort_order: 1 }),
  page('deal', 'deal', { kind: 'modal', sort_order: 0 }),
  page('order', 'order', { system_key: 'order', sort_order: 1000 }),
]

test('addresses come from the path', () => {
  assert.equal(MAX_PAGE_DEPTH, 3)
  assert.equal(pagePath(PAGES[3]), '/p/menus/lunch/kids')
  assert.equal(pagePath(PAGES[1], 'top'), '/p/menus/lunch#top')
  assert.equal(pagePath({ slug: 'about' }), '/p/about', 'a page with no path is at the top level')
  assert.equal(pagePath(PAGES[6]), '/order', 'a built-in page keeps its own address')
  assert.equal(locationPagePath('soho', PAGES[1]), '/locations/soho/p/menus/lunch')
  assert.equal(locationPagePath('soho', PAGES[4], 'x'), '/locations/soho/p/about#x')
  assert.equal(childPath(PAGES[1], 'kids'), 'menus/lunch/kids')
  assert.equal(childPath(null, 'kids'), 'kids')
})

test('an address below /p/ is up to three slugs', () => {
  assert.deepEqual(pathSlugs('menus/lunch'), ['menus', 'lunch'])
  assert.deepEqual(pathSlugs('menus/lunch/'), ['menus', 'lunch'], 'a trailing slash')
  assert.deepEqual(pathSlugs('a/b/c'), ['a', 'b', 'c'])
  assert.equal(pathSlugs('a/b/c/d'), null, 'deeper than pages go')
  assert.equal(pathSlugs('Menus'), null, 'not a slug')
  assert.equal(pathSlugs('a//b'), null, 'an empty part')
  assert.equal(pathSlugs(''), null)
  assert.equal(pathSlugs('-a'), null)
})

test('an address finds its page, and an old one forwards by the last slug', () => {
  assert.deepEqual(findPageAt(PAGES, ['menus', 'lunch']), { page: PAGES[1], moved: false })
  assert.deepEqual(findPageAt(PAGES, ['lunch']), { page: PAGES[1], moved: true }, 'lunch moved into menus')
  assert.deepEqual(findPageAt(PAGES, ['about', 'lunch']), { page: PAGES[1], moved: true })
  assert.deepEqual(findPageAt(PAGES, ['deal']), { page: PAGES[5], moved: false }, 'a modal is a page at its slug too')
  assert.equal(findPageAt(PAGES, ['nowhere']), null)
  assert.equal(findPageAt(PAGES, null), null)
  assert.equal(findPageAt([], ['about']), null)
})

test('the tree: the top level by sort order, each page followed by those inside it', () => {
  assert.deepEqual(pageTree(PAGES).map(x => x.depth + ':' + x.page.id),
    ['0:deal', '0:about', '0:menus', '1:dinner', '1:lunch', '2:kids', '0:order'])
  assert.deepEqual(pageTree([page('x', 'x', { parent_id: 'gone' })]).map(x => x.depth), [0], 'a missing parent: the top level')
  const loop = [page('a', 'a', { parent_id: 'b' }), page('b', 'b', { parent_id: 'a' })]
  assert.equal(pageTree(loop).length, 2, 'a loop still lists each page once')
  assert.deepEqual(siblingGroup(PAGES, { kind: 'page', parent_id: 'menus' }).map(p => p.id), ['dinner', 'lunch'])
  assert.deepEqual(siblingGroup(PAGES, { kind: 'page', parent_id: null }).map(p => p.id), ['about', 'menus', 'order'], 'the top level: pages and built-in pages, no modal')
  assert.deepEqual(siblingGroup(PAGES, { kind: 'modal' }).map(p => p.id), ['deal'])
  assert.deepEqual(pageTrail(PAGES[3], PAGES), ['menus', 'lunch'])
  assert.deepEqual(pageTrail(PAGES[0], PAGES), [])
  const tie = [page('b', 'b', { title: 'Beta' }), page('a', 'a', { title: 'Alpha' })]
  assert.deepEqual(pageTree(tie).map(x => x.page.id), ['a', 'b'], 'the same place: by title')
})

test('where a page may sit', () => {
  assert.equal(nestingProblem(PAGES[4], null, PAGES), null, 'the top level is always fine')
  assert.equal(nestingProblem(PAGES[4], 'menus', PAGES), null)
  assert.equal(nestingProblem({ kind: 'page', slug: 'new' }, 'lunch', PAGES), null, 'a new page two levels down')
  assert.match(nestingProblem({ kind: 'page', slug: 'new' }, 'kids', PAGES), /4 levels deep/, 'below the third level')
  assert.match(nestingProblem(PAGES[0], 'about', PAGES), /4 levels deep/, 'menus brings two levels with it')
  assert.equal(nestingProblem(PAGES[1], 'about', PAGES), null, 'lunch and kids fit under about')
  assert.match(nestingProblem(PAGES[0], 'kids', PAGES), /itself or a page inside it/)
  assert.match(nestingProblem(PAGES[0], 'menus', PAGES), /itself or a page inside it/)
  assert.match(nestingProblem(PAGES[4], 'deal', PAGES), /inside a pop-up/)
  assert.match(nestingProblem(PAGES[4], 'order', PAGES), /inside Order online/)
  assert.match(nestingProblem(PAGES[5], 'about', PAGES), /pop-up can't sit inside/)
  assert.match(nestingProblem(PAGES[6], 'about', PAGES), /Order online stays at its own address/)
  assert.match(nestingProblem(PAGES[4], 'elsewhere', PAGES), /isn't one of this site's pages/)
  assert.match(nestingProblem(PAGES[6], 'elsewhere', PAGES), /Order online stays at its own address/, 'a built-in page: its own words, whatever the parent')
  assert.match(nestingProblem(PAGES[5], 'elsewhere', []), /pop-up can't sit inside/, 'a modal: its own words, whatever the parent')
  assert.match(nestingProblem({ ...PAGES[0], kind: 'modal' }, null, PAGES), /pages inside it, so it can't be a pop-up/)
  assert.equal(nestingProblem({ ...PAGES[4], kind: 'modal' }, null, PAGES), null, 'a page with nothing inside may become a modal')
})

test('the Inside choice offers only the pages a page may sit inside', () => {
  assert.deepEqual(parentChoices(PAGES[0], PAGES).map(x => x.page.id), [], 'menus has two levels inside: nowhere fits')
  assert.deepEqual(parentChoices(PAGES[1], PAGES).map(x => x.page.id), ['about', 'menus'], 'never itself or kids')
  assert.deepEqual(parentChoices({ kind: 'page', slug: 'new' }, PAGES).map(x => x.page.id), ['about', 'menus', 'dinner', 'lunch'], 'never a modal or a built-in page')
  assert.deepEqual(parentChoices(PAGES[5], PAGES), [], 'a modal sits nowhere')
  assert.deepEqual(parentChoices(PAGES[6], PAGES), [], 'nor a built-in page')
})

test('a roll back settles on a tree the rules allow', () => {
  const ok = settlePages(PAGES)
  assert.deepEqual(ok.moved, [], 'a good tree stays as it is')
  assert.equal(ok.path.get('kids'), 'menus/lunch/kids')
  assert.equal(ok.parent.get('lunch'), 'menus')

  const gone = settlePages([page('a', 'a', { parent_id: 'missing' }), page('b', 'b', { parent_id: 'a' })])
  assert.deepEqual(gone.moved, ['a'], 'a parent the copy has not: the top level')
  assert.equal(gone.path.get('b'), 'a/b')

  const kinds = settlePages([page('m', 'm', { kind: 'modal' }), page('x', 'x', { parent_id: 'm' }), page('o', 'o', { system_key: 'order', parent_id: 'x' })])
  assert.deepEqual(kinds.moved, ['o', 'x'], 'nothing inside a modal; a built-in page sits nowhere')

  const loop = [page('a', 'a', { parent_id: 'b' }), page('b', 'b', { parent_id: 'a' })]
  assert.deepEqual(settlePages(loop).moved, ['a'], 'a loop is cut once')
  assert.deepEqual(settlePages(loop, { prefer: new Set(['a']) }).moved, ['b'], 'at the page not preferred')
  assert.equal(settlePages(loop, { prefer: new Set(['a']) }).path.get('a'), 'b/a')

  const deep = [page('a', 'a'), page('b', 'b', { parent_id: 'a' }), page('c', 'c', { parent_id: 'b' }), page('d', 'd', { parent_id: 'c' })]
  assert.deepEqual(settlePages(deep).moved, ['d'], 'the page below the third level moves up')
  assert.deepEqual(settlePages(deep, { prefer: new Set(['d']) }).moved, ['c'], 'or a page above it not preferred')
  const settled = settlePages(deep, { prefer: new Set(['d']) })
  assert.equal(settled.path.get('d'), 'c/d')
  assert.deepEqual(settlePages(deep), settlePages([...deep].reverse()), 'the same rows: the same answer')
})
