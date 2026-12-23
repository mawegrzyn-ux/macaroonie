// shared/sitePages.js
//
// The website's built-in pages (website_pages.system_key): pages the
// operator designs in Website -> Pages & modals like any other, but which
// live at a fixed address, can't be deleted, unpublished or made a modal.
//   order    /order    the Online ordering block (migration 126)
//   loyalty  /loyalty  the Loyalty card block (migration 214)
//   vouchers /vouchers the gift voucher shop and balance blocks (migration 331)
// Used by the API (site routes, sitemap, llms.txt) and the admin (page list,
// link picker), so a page's address is worked out in one place.
//
// Pages inside pages (migration 378): a page's address is /p/ and its path
// (menus/lunch), which the table's trigger works out from its parent. The
// rules for the tree are in shared/pageTree.js.

export const SYSTEM_PAGES = Object.freeze({
  order:   Object.freeze({ path: '/order',   label: 'Ordering', title: 'Order online', what: 'the ordering page' }),
  loyalty: Object.freeze({ path: '/loyalty', label: 'Loyalty',  title: 'Loyalty',      what: 'the loyalty page' }),
  vouchers: Object.freeze({ path: '/vouchers', label: 'Gift vouchers', title: 'Gift vouchers', what: 'the gift vouchers page' }),
})

export const SYSTEM_PAGE_KEYS = Object.freeze(Object.keys(SYSTEM_PAGES))

/** A page's path below /p/ (menus/lunch, the table's trigger works it out:
 *  shared/pageTree.js); a page with no path yet is at the top level, its slug. */
export const pathOf = p => (p && (p.path ?? p.slug)) || ''

/** A tenant-level page's address on the site: /order, /loyalty, /vouchers or /p/<path>. */
export function pagePath(p, anchor) {
  const sys = p && p.system_key ? SYSTEM_PAGES[p.system_key] : null
  const base = sys ? sys.path : '/p/' + pathOf(p)
  return anchor ? base + '#' + anchor : base
}

/** A location's own page's address: /locations/<venue>/p/<path>. */
export function locationPagePath(venueSlug, p, anchor) {
  const base = '/locations/' + venueSlug + '/p/' + pathOf(p)
  return anchor ? base + '#' + anchor : base
}

// The legal pages (Website > Legal & cookies): the three a group can
// generate, and any page marked legal. The footer links them, and their
// names ({brand}, {legal_name}) are filled in each time they are shown
// (shared/businessNames.js fillNames(), decision 7 in docs/BUSINESS_NAMES.md).
export const LEGAL_SLUGS = Object.freeze(['terms', 'privacy', 'cookies'])
export const isLegalPage = page => !!page && (LEGAL_SLUGS.includes(page.slug) || !!page.is_legal)
