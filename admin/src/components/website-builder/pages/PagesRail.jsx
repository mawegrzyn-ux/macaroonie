// components/website-builder/pages/PagesRail.jsx
//
// The Page builder's menu (pages/Website.jsx, nested pages, 22 Dec 2026):
// two groups. Pages: + New page, All pages, Home (a location's Location
// page), then the scope's pages as a tree (pageTree(), built-in pages
// included), each indented by its depth, a page with pages inside with a
// chevron that shows or hides them. Modals: + New modal, All modals, then
// each modal in its order (siblingGroup()). Branches are closed unless they
// hold the page that is open; opening and closing one is kept here only, and
// opening another page drops the hand toggles of the pages it sits inside, so
// the open page always shows. A read of the pages that failed says why, with
// Try again, in both groups. A location not set up yet shows no New page, New
// modal or pages: its main area is the set up card. Every item and chevron is
// 48 px (design rule 1).

import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, LayoutTemplate, List, Loader2, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { pageTree, siblingGroup } from '@shared/pageTree.js'
import { refusalText } from './formParts'
import { listKey, pageItemId, pageItemKey } from './shell'

const NONE = []

function RailGroup({ label, first, children }) {
  return (
    <div className={cn(!first && 'mt-3 pt-3 border-t')}>
      <p className="px-3 mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <div className="space-y-0.5">{children}</div>
    </div>
  )
}

function RailItem({ icon: Icon, label, active, onClick, testId }) {
  return (
    <button type="button" onClick={onClick} data-testid={testId} aria-current={active ? 'page' : undefined}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 min-h-[48px] rounded-md text-sm text-left transition-colors touch-manipulation',
        active ? 'bg-primary/10 text-primary font-medium' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
      )}>
      <Icon className="w-4 h-4 shrink-0" />
      <span className="flex-1 min-w-0 leading-tight py-1">{label}</span>
    </button>
  )
}

function PageItem({ page, depth, active, onOpen, branch, open, onToggle }) {
  const title = page.title || page.slug
  const draft = !page.is_published
  return (
    <div className="flex items-stretch gap-0.5" style={depth ? { paddingLeft: depth * 12 } : undefined}>
      <button type="button" onClick={onOpen} aria-current={active ? 'page' : undefined}
        data-testid={'rail-page-' + page.id}
        className={cn(
          'flex-1 min-w-0 px-3 py-1.5 min-h-[48px] rounded-md text-sm text-left transition-colors touch-manipulation',
          active ? 'bg-primary/10 text-primary font-medium'
            : draft ? 'text-muted-foreground/70 hover:bg-accent hover:text-foreground'
            : 'text-muted-foreground hover:bg-accent hover:text-foreground',
        )}>
        {/* Wraps onto a second line in the narrow rail rather than cut the page's name short */}
        <span className="block line-clamp-2 leading-tight">{title}</span>
        {draft && <span className="block text-[11px] leading-tight mt-0.5">Draft</span>}
      </button>
      {branch && (
        <button type="button" onClick={onToggle} aria-expanded={open}
          aria-label={(open ? 'Hide the pages inside ' : 'Show the pages inside ') + title}
          className="w-12 min-h-[48px] shrink-0 flex items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground touch-manipulation">
          {open ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
        </button>
      )}
    </div>
  )
}

// Why the pages couldn't be read, with Try again (the read's refetch()).
function ReadFailed({ error, retrying, onRetry }) {
  return (
    <div className="px-3 py-1 space-y-1" role="alert">
      <p className="text-xs text-destructive">{'Couldn\'t read the pages: ' + refusalText(error)}</p>
      <button type="button" onClick={onRetry} disabled={retrying}
        className="w-full min-h-[48px] px-3 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center justify-center gap-1.5 disabled:opacity-50">
        {retrying && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        Try again
      </button>
    </div>
  )
}

/**
 * `tenant`: the group's pages (tenant-p:<id> keys, Home) or a location's
 * (p:<id>, Location page). `pages`: the scope's rows, undefined while they
 * load; `error`, `retrying` and onRetry() from their read. `setUp` false: a
 * location with no website yet (no New, no pages). onSelect({ key }) opens a
 * section (through the leave guard); onNew(kind) opens the new page or modal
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
    <nav className="px-1" aria-label="Pages and modals">
      <RailGroup label="Pages" first>
        {canNew && <RailItem icon={Plus} label="New page" onClick={() => onNew('page')} testId="rail-new-page" />}
        <RailItem icon={List} label="All pages" active={active === pagesList}
          onClick={() => onSelect({ key: pagesList })} testId="rail-all-pages" />
        <RailItem icon={LayoutTemplate} label={tenant ? 'Home' : 'Location page'} active={active === home}
          onClick={() => onSelect({ key: home })} testId="rail-home" />
        {!setUp ? null : failed ? (
          <ReadFailed error={error} retrying={retrying} onRetry={onRetry} />
        ) : loading ? (
          <div className="flex justify-center py-2 text-muted-foreground"><Loader2 className="w-4 h-4 animate-spin" /></div>
        ) : shown.map(({ page, depth }) => {
          const key = pageItemKey(tenant, page.id)
          return (
            <PageItem key={page.id} page={page} depth={depth} active={active === key}
              onOpen={() => onSelect({ key })}
              branch={branches.has(page.id)} open={isOpen(page.id)}
              onToggle={() => setToggled(t => ({ ...t, [page.id]: !isOpen(page.id) }))} />
          )
        })}
      </RailGroup>
      <RailGroup label="Modals">
        {canNew && <RailItem icon={Plus} label="New modal" onClick={() => onNew('modal')} testId="rail-new-modal" />}
        <RailItem icon={List} label="All modals" active={active === modalsList}
          onClick={() => onSelect({ key: modalsList })} testId="rail-all-modals" />
        {setUp && failed && <ReadFailed error={error} retrying={retrying} onRetry={onRetry} />}
        {setUp && !loading && !failed && modals.map(page => {
          const key = pageItemKey(tenant, page.id)
          return (
            <PageItem key={page.id} page={page} depth={0} active={active === key}
              onOpen={() => onSelect({ key })} />
          )
        })}
      </RailGroup>
    </nav>
  )
}
