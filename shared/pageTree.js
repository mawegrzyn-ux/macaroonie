// shared/pageTree.js
//
// Pages inside pages (website_pages.parent_id and path, migration 378): the
// one implementation of the tree's rules, for the API (its checks before a
// write, the site's page routes, the roll back) and the admin (the builder's
// left menu, All pages, the Inside choice, the link picker).
//
// - A page's path is its slugs from the top joined by '/' (menus/lunch); its
//   address is /p/<path> (shared/sitePages.js pagePath()). The table's trigger
//   works the path out and is the database's backstop for nestingProblem():
//   it mirrors these rules, with MAX_PAGE_DEPTH written as 3.
// - A slug is used once per scope (the group's pages, or one location's), as
//   before nesting, so a page is also found by its last slug: an old address
//   of a page that moved forwards to its new one (findPageAt()).
// - Only a page sits inside a page: never a modal or a built-in page (they
//   keep their own address), and nothing sits inside a modal or a built-in
//   page. Pages go MAX_PAGE_DEPTH levels deep at most.
// - Siblings (siblingGroup()): the pages directly inside one page, or at the
//   top level (built-in pages included); modals are one flat group of their
//   own. Each group has its own order (sort_order, then title).

import { SYSTEM_PAGES, pathOf } from './sitePages.js'

/** How deep pages go: a page, a page inside it and one inside that (/p/a/b/c). */
export const MAX_PAGE_DEPTH = 3

const SLUG = /^[a-z0-9][a-z0-9-]*$/

/** The path a page with this slug would have inside `parent` (null: the top level). */
export function childPath(parent, slug) {
  return parent ? pathOf(parent) + '/' + slug : slug
}

/**
 * The slugs of an address below /p/ ('menus/lunch', one trailing slash
 * allowed), or null when it can't be a page's: a part that isn't a slug, or
 * more parts than pages go deep.
 */
export function pathSlugs(rest) {
  const parts = String(rest ?? '').replace(/\/$/, '').split('/')
  if (!parts.length || parts.length > MAX_PAGE_DEPTH) return null
  return parts.every(s => SLUG.test(s)) ? parts : null
}

/**
 * The page an address below /p/ goes to among `pages` (one scope's):
 * { page, moved: false } for the page at that path; { page, moved: true }
 * when no page is there but one has the address's last slug (it moved: its
 * old address forwards); null when neither.
 */
export function findPageAt(pages, slugs) {
  if (!slugs || !slugs.length) return null
  const list = pages || []
  const at = slugs.join('/')
  const exact = list.find(p => pathOf(p) === at)
  if (exact) return { page: exact, moved: false }
  const last = slugs[slugs.length - 1]
  const bySlug = list.find(p => p.slug === last)
  return bySlug ? { page: bySlug, moved: true } : null
}

const bySortOrder = (a, b) => ((a.sort_order ?? 0) - (b.sort_order ?? 0)) ||
  String(a.title || '').localeCompare(String(b.title || '')) || String(a.id).localeCompare(String(b.id))

/**
 * `pages` in the order the builder shows them: the top level in sort_order
 * then title order, each page followed by the pages inside it. A page whose
 * parent isn't in the list shows at the top level. depth is 0 at the top.
 * Give it one scope's pages (or its modals) at a time: each scope counts its
 * order from 0.
 */
export function pageTree(pages) {
  const list = pages || []
  const ids = new Set(list.map(p => p.id))
  const kids = new Map()
  const roots = []
  for (const p of list) {
    if (p.parent_id && ids.has(p.parent_id) && p.parent_id !== p.id) {
      if (!kids.has(p.parent_id)) kids.set(p.parent_id, [])
      kids.get(p.parent_id).push(p)
    } else roots.push(p)
  }
  const out = []
  const seen = new Set()
  const walk = (p, depth) => {
    if (seen.has(p.id)) return
    seen.add(p.id)
    out.push({ page: p, depth })
    for (const c of (kids.get(p.id) || []).sort(bySortOrder)) walk(c, depth + 1)
  }
  for (const r of roots.sort(bySortOrder)) walk(r, 0)
  // A loop (only bad data could make one) still lists every page once.
  for (const p of [...list].sort(bySortOrder)) if (!seen.has(p.id)) walk(p, 0)
  return out
}

/**
 * The siblings a page is ordered among, in order: for a modal every modal of
 * the scope; for a page the pages (built-in ones included) directly inside
 * `parent_id` (null: the top level).
 */
export function siblingGroup(pages, { kind, parent_id = null }) {
  const list = pages || []
  const group = kind === 'modal'
    ? list.filter(p => p.kind === 'modal')
    : list.filter(p => p.kind !== 'modal' && (p.parent_id ?? null) === (parent_id ?? null))
  return group.sort(bySortOrder)
}

/** The titles of the pages a page sits inside, from the top (for "Menus › Lunch"). */
export function pageTrail(page, pages) {
  const byId = new Map((pages || []).map(p => [p.id, p]))
  const out = []
  const seen = new Set([page?.id])
  for (let p = byId.get(page?.parent_id); p && !seen.has(p.id); p = byId.get(p.parent_id)) {
    seen.add(p.id)
    out.unshift(p.title || p.slug)
  }
  return out
}

/** How many levels down a page sits: 1 at the top level. */
function levelOf(page, byId) {
  let n = 1
  const seen = new Set([page.id])
  for (let p = byId.get(page.parent_id); p && !seen.has(p.id); p = byId.get(p.parent_id)) { seen.add(p.id); n++ }
  return n
}

/** How many levels of pages sit below a page: 0 when none does. */
function levelsBelow(page, pages, seen = new Set()) {
  if (!page.id || seen.has(page.id)) return 0
  seen.add(page.id)
  let most = 0
  for (const c of pages) if (c.parent_id === page.id && c.id !== page.id) most = Math.max(most, 1 + levelsBelow(c, pages, seen))
  return most
}

const builtInTitle = key => SYSTEM_PAGES[key]?.title || 'A built-in page'

/**
 * Why `page` can't be where it would be, in the operator's words, or null.
 * `page` is a row as it would be saved (an existing row with its id, or a new
 * one: { kind, system_key, slug }); `parentId` the page it would sit inside
 * (null: the top level); `pages` the rows of its scope (the group's pages, or
 * one location's). Also the rule for a kind change: a page with pages inside
 * it can't become a modal.
 */
export function nestingProblem(page, parentId, pages) {
  const list = pages || []
  const hasInside = !!page.id && list.some(p => p.parent_id === page.id && p.id !== page.id)
  if (hasInside && page.kind === 'modal') return 'It has pages inside it, so it can\'t be a pop-up: move them out first'
  if (!parentId) return null
  // A modal or a built-in page sits inside no page at all, whichever page is named.
  if (page.kind === 'modal') return 'A pop-up can\'t sit inside a page'
  if (page.system_key) return builtInTitle(page.system_key) + ' stays at its own address, so it can\'t sit inside a page'
  const byId = new Map(list.map(p => [p.id, p]))
  const parent = byId.get(parentId)
  if (!parent) return 'That page isn\'t one of this site\'s pages'
  if (parent.kind === 'modal') return 'A page can\'t sit inside a pop-up'
  if (parent.system_key) return 'A page can\'t sit inside ' + builtInTitle(parent.system_key)
  if (page.id) {
    for (let p = parent, seen = new Set(); p && !seen.has(p.id); p = byId.get(p.parent_id)) {
      if (p.id === page.id) return 'A page can\'t sit inside itself or a page inside it'
      seen.add(p.id)
    }
  }
  const deepest = levelOf(parent, byId) + 1 + levelsBelow(page, list)
  if (deepest > MAX_PAGE_DEPTH) {
    return 'That would put a page ' + deepest + ' levels deep: pages go ' + MAX_PAGE_DEPTH + ' levels deep at most'
  }
  return null
}

/** The pages `page` may sit inside (the Inside choice), in the builder's order with their depth. */
export function parentChoices(page, pages) {
  if (page.kind === 'modal' || page.system_key) return []
  return pageTree((pages || []).filter(p => p.kind !== 'modal'))
    .filter(({ page: p }) => p.id !== page.id && !nestingProblem(page, p.id, pages))
}

/**
 * A tree the rules allow, from one scope's rows as they would be written (a
 * roll back: the version's pages laid over the pages it keeps). Each page
 * keeps its parent where it may; where it may not (its parent is gone, is a
 * modal or a built-in page, the page is one, a loop, or deeper than pages go)
 * it moves to the top level. `prefer` holds the ids whose place is kept over
 * the others' (the version's pages): a loop is cut, and a too-deep branch
 * moved, at a page not in it where there is one. The same rows always give
 * the same answer (a roll back's plan is made twice and compared).
 * Returns { parent: Map(id -> parent id or null), path: Map(id -> path),
 * moved: [ids moved to the top level, in id order] }.
 */
export function settlePages(pages, { prefer = new Set() } = {}) {
  const list = [...(pages || [])].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  const byId = new Map(list.map(p => [p.id, p]))
  const parent = new Map(list.map(p => [p.id, p.parent_id ?? null]))
  const moved = new Set()
  const toTop = id => { if (parent.get(id) !== null) { parent.set(id, null); moved.add(id) } }
  const pickable = ids => ids.find(id => !prefer.has(id)) ?? ids[0]

  for (const p of list) {
    const par = byId.get(parent.get(p.id))
    if (parent.get(p.id) === null) continue
    if (!par || par.id === p.id || p.kind === 'modal' || p.system_key || par.kind === 'modal' || par.system_key) toTop(p.id)
  }
  // Loops: cut each at a page not preferred where there is one.
  for (const p of list) {
    const chain = []
    const onChain = new Set()
    for (let id = p.id; id !== null && id !== undefined; id = parent.get(id)) {
      if (onChain.has(id)) {
        const loop = chain.slice(chain.indexOf(id)).sort()
        toTop(pickable(loop))
        break
      }
      onChain.add(id)
      chain.push(id)
    }
  }
  // Too deep: move a page of the branch (not preferred where there is one)
  // until every page is MAX_PAGE_DEPTH levels down at most.
  const depthOf = id => { let n = 1; for (let q = parent.get(id); q !== null; q = parent.get(q)) n++; return n }
  for (let guard = 0; guard < list.length; guard++) {
    const deep = list.find(p => depthOf(p.id) > MAX_PAGE_DEPTH)
    if (!deep) break
    const branch = []
    for (let id = deep.id; parent.get(id) !== null; id = parent.get(id)) branch.push(id)
    toTop(pickable(branch))
  }
  const path = new Map()
  const pathFor = id => {
    if (path.has(id)) return path.get(id)
    const p = byId.get(id)
    const up = parent.get(id)
    const v = up === null ? p.slug : pathFor(up) + '/' + p.slug
    path.set(id, v)
    return v
  }
  for (const p of list) pathFor(p.id)
  return { parent, path, moved: [...moved].sort() }
}
