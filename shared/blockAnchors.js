// shared/blockAnchors.js
//
// The website's block anchors: the id a block carries so a link can go to it
// (#menu, /p/events#hours). The one rule for the live site (the partials
// api/src/views/site/blocks/renderer.eta and tabs.eta, as it.siteBlocks) and
// the page builder (blockRegistry.js, BlockNode, the inspector and the link
// picker), so a link the builder offers is one the site has.

// Container block type -> the data field holding its slots ([{ id, blocks }]):
// the Columns block's columns, the Tabs block's tabs. The page builder's tree
// helpers (blockTree.js) and the publish check (shared/publishCheck.js) walk
// nested blocks by it.
export const SLOT_FIELD = Object.freeze({ columns: 'columns', tabs: 'tabs' })

// Blocks with an anchor of their own when the operator sets none.
export const ANCHOR_FALLBACK = {
  reservations_widget: 'reservations',
  opening_hours:       'hours',
  find_us:             'find-us',
  contact:             'contact',
}

// What an operator typed, made safe as an HTML id: letters, digits, - and _,
// at most 60 characters, no leading '#'.
export function sanitizeAnchorId(raw) {
  return String(raw || '')
    .replace(/^#/, '')
    .replace(/[^A-Za-z0-9_-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

// A block's anchor: the one set on it, else its type's fallback, else ''.
export function resolveBlockAnchor(type, data) {
  return sanitizeAnchorId(data && data.anchor_id) || ANCHOR_FALLBACK[type] || ''
}

// One id per page: the first block (or tab) to ask for an anchor gets it,
// a later one gets '' rather than a second element with the same id. used is
// a Set for the page being drawn (renderSite() makes one per render, and one
// per pop-up); without one the anchor is given as it is.
export function claimAnchor(used, id) {
  if (!id) return ''
  if (!used) return id
  if (used.has(id)) return ''
  used.add(id)
  return id
}
