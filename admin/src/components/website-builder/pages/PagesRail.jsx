// components/website-builder/pages/PagesRail.jsx
//
// The Page builder's list (components/website/builder.jsx, nested pages, 22
// Dec 2026). Pages: Home (a venue's own page), then the scope's pages as a
// tree (pageTree(), built-in pages included), each indented by its depth, a
// page with pages inside with a chevron that shows or hides them, then All
// pages and New page. Pop-ups (kind modal): each in its order
// (siblingGroup()), All pop-ups, New pop-up. Branches are closed unless they
// hold the page that is open; opening and closing one is kept here only, and
// opening another page drops the hand toggles of the pages it sits inside, so
// the open page always shows. A read of the pages that failed says why, with
// Try again. A venue not set up yet shows no pages and nothing to add: its
// main area is the card that adds it. Every item and chevron is 48 px.

import { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, Loader2, Plus } from 'lucide-react'
import { Btn, IconBtn } from '@/components/kit'
import { SideRow, SideTitle } from '@/components/website/PartsList'
import { pageTree, siblingGroup } from '@shared/pageTree.js'
import { refusalText } from './formParts'
import { listKey, pageItemId, pageItemKey } from './shell'

const NONE = []

function PageItem({ page, depth, active, onOpen, branch, open, onToggle }) {
  const title = page.title || page.slug
  return (
    <div className="flex items-stretch" style={depth ? { paddingLeft: depth * 12 } : undefined}>
      <SideRow active={active} onClick={onOpen} testid={'rail-page-' + page.id} className="flex-1 min-w-0">
        <span className="block leading-snug">{title}</span>
        {!page.is_published && <span className="block text-xs font-normal text-muted-foreground">Draft</span>}
      </SideRow>
      {branch && (
        <IconBtn icon={open ? ChevronDown : ChevronRight} onClick={onToggle} aria-expanded={open}
          label={(open ? 'Hide the pages inside ' : 'Show the pages inside ') + title} />
      )}
    </div>
  )
}

/**
 * `tenant`: the group's pages (tenant-p:<id> keys, Home) or a venue's own
 * (p:<id>). `pages`: the scope's rows, undefined while they
 * load; `error`, `retrying` and onRetry() from their read. `setUp` false: a
 * venue with no page yet (no New, no pages). onSelect({ key }) opens a
 * section (through the leave guard); onNew(kind) opens the new page or pop-up
 * form.
 */
export function PagesRail({ tenant, pages, error = null, retrying = false, onRetry, setUp = true, active, onSelect, onNew, canManage }) {
  const list = pages || NONE
  const tree = useMemo(() => pageTree(list.filter(p => p.kind !== 'modal')), [list])
  const modals = useMemo(() => siblingGroup(list, { kind: 'modal' }), [list])
  const branches = useMemo(() => new Set(tree.filter(({ page }) => page.parent_id).map(({ page }) => page.parent_id)), [tree])
  const activeId = pageItemId(active)
  // The open page and the pages it sits inside: their branches show open.
  const holding = useMemo(() => {
    const byId = new Map(list.map(p => [p.id, p]))
    const out = new Set()
    for (let p = byId.get(activeId); p && !out.has(p.id); p = byId.get(p.parent_id)) out.add(p.id)
    return out
  }, [list, activeId])
  const [toggled, setToggled] = useState({})
  const isOpen = id => toggled[id] ?? holding.has(id)
  // Another page opened (or the open one moved): the branches it sits in show
  // open again, whatever was toggled by hand, so it is shown and marked.
  // Keyed on the ids, not the set, so a read of the same list changes nothing.
  const holdingKey = [...holding].join(' ')
  useEffect(() => {
    if (!holding.size) return
    setToggled(t => {
      if (![...holding].some(id => id in t)) return t
      const next = { ...t }
      for (const id of holding) delete next[id]
      return next
    })
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holdingKey])

  // A page opened from elsewhere may be below the fold of the list.
  const nav = useRef(null)
  const read = !!pages
  useEffect(() => { nav.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: 'nearest' }) }, [active, read])

  // The tree as shown: the pages inside a closed branch are left out.
  const shown = []
  let closedAt = null
  for (const item of tree) {
    if (closedAt !== null && item.depth > closedAt) continue
    closedAt = null
    shown.push(item)
    if (branches.has(item.page.id) && !isOpen(item.page.id)) closedAt = item.depth
  }

  const pagesList = listKey(tenant, 'page')
  const modalsList = listKey(tenant, 'modal')
  const home = tenant ? 'tenant-page' : 'page'
  const failed = !pages && !!error
  const loading = !pages && !error
  const canNew = canManage && setUp

  return (
    <nav ref={nav} aria-label="Pages and pop-ups">
      <SideTitle>Pages</SideTitle>
      <SideRow active={active === home} onClick={() => onSelect({ key: home })} testid="rail-home">{tenant ? 'Home' : 'Its own page'}</SideRow>
      {!setUp ? null : failed ? (
        <div className="px-3 py-1 space-y-2" role="alert">
          <p className="text-sm text-red-700">{'Couldn\'t read the pages: ' + refusalText(error)}</p>
          <Btn onClick={onRetry} busy={retrying}>Try again</Btn>
        </div>
      ) : loading ? (
        <div className="px-3 py-3 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /></div>
      ) : shown.map(({ page, depth }) => {
        const key = pageItemKey(tenant, page.id)
        return (
          <PageItem key={page.id} page={page} depth={depth} active={active === key}
            onOpen={() => onSelect({ key })}
            branch={branches.has(page.id)} open={isOpen(page.id)}
            onToggle={() => setToggled(t => ({ ...t, [page.id]: !isOpen(page.id) }))} />
        )
      })}
      {setUp && <SideRow active={active === pagesList} onClick={() => onSelect({ key: pagesList })} testid="rail-all-pages">All pages</SideRow>}
      {canNew && <SideRow icon={Plus} onClick={() => onNew('page')} testid="rail-new-page">New page</SideRow>}
      {setUp && <SideTitle>Pop-ups</SideTitle>}
      {setUp && !loading && !failed && modals.map(page => {
        const key = pageItemKey(tenant, page.id)
        return <PageItem key={page.id} page={page} depth={0} active={active === key} onOpen={() => onSelect({ key })} />
      })}
      {setUp && <SideRow active={active === modalsList} onClick={() => onSelect({ key: modalsList })} testid="rail-all-modals">All pop-ups</SideRow>}
      {canNew && <SideRow icon={Plus} onClick={() => onNew('modal')} testid="rail-new-modal">New pop-up</SideRow>}
    </nav>
  )
}
