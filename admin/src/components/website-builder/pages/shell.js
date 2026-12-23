// components/website-builder/pages/shell.js
//
// The Page builder's sections (components/website/builder.jsx, nested pages,
// 22 Dec 2026): Home (tenant-page) or a venue's own page (page), All pages
// (tenant-pages, pages), All pop-ups (tenant-modals, modals), and each page or
// pop-up (kind modal) by its id: tenant-p:<id> for the group's, p:<id> for a
// venue's. As every key of the Website page, a tenant- key is the whole
// website's and the rest a venue's.

import { createContext, useContext } from 'react'

const BUILDER_LISTS = new Set(['tenant-page', 'tenant-pages', 'tenant-modals', 'page', 'pages', 'modals'])
const PAGE_ITEM = /^(tenant-)?p:(.+)$/

/** Whether a section key is the Page builder's (else the Website page's): the one test. */
export function isBuilderKey(key) {
  const k = String(key ?? '')
  return BUILDER_LISTS.has(k) || PAGE_ITEM.test(k)
}

/** The page id of a page's or modal's own key (tenant-p:<id>, p:<id>), else null. */
export function pageItemId(key) {
  const m = PAGE_ITEM.exec(String(key ?? ''))
  return m ? m[2] : null
}

/**
 * A page's or modal's own section, All pages or All modals: they keep their
 * own View rules (Open, Details and Go to work; PageEditor disables its
 * fields and builder, PageLists hides New and Delete and locks the drag), so
 * builder.jsx leaves them out of its read only fieldset.
 */
export function ownsReadOnly(key) {
  const k = String(key ?? '')
  return PAGE_ITEM.test(k) || /^(tenant-)?(pages|modals)$/.test(k)
}

/** A page's or modal's own key: the group's (tenant) or a location's. */
export const pageItemKey = (tenant, id) => (tenant ? 'tenant-p:' : 'p:') + id

/** The All pages or All modals key. */
export const listKey = (tenant, kind) => (tenant ? 'tenant-' : '') + (kind === 'modal' ? 'modals' : 'pages')

/**
 * The section an address opens (?section=&page=): a page named with All
 * pages or All modals (the publish check's Go to, which says tenant-pages or
 * pages for modals too) opens that page or modal straight away.
 */
export function sectionOf(section, page) {
  if (!section) return null
  if (page && /^(tenant-)?(pages|modals)$/.test(section)) return pageItemKey(section.startsWith('tenant-'), page)
  return section
}

/**
 * What the Page builder's shell gives its pages parts:
 *   open(key, { guard, made })  open a section (made: a page just made, so
 *                               its editor doesn't read it as gone before
 *                               the list has it); guard: false skips "Leave without
 *                               saving?" (the new page form, just saved)
 *   startNew({ tenant, kind, parentId })  All pages or All modals with the
 *                               new form open (Inside filled in)
 *   creating                    { kind, parent_id, seq } for the list to open
 *                               its form with; doneCreating() once it has
 *   ask, setAsk                 { pageId, brief }: a new page's brief for
 *                               Pepper, asked once its builder opens
 *   made                        { id, row, at } of the page just made
 */
export const PagesShellContext = createContext(null)
export const usePagesShell = () => useContext(PagesShellContext)
