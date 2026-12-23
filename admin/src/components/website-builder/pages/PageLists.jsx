// components/website-builder/pages/PageLists.jsx
//
// All pages and All modals in the Page builder (nested pages, 22 Dec 2026),
// loaded lazily by Website.jsx.
//
// - All pages: the scope's pages as a tree (siblingGroup() per parent, the
//   order the reorder route checks). Each parent's pages are their own drag
//   list (rota's SortableRows) inside the parent's row, so a page is dragged
//   only among its siblings and a parent drags with the pages inside it.
//   Putting a page inside another is the page's own Inside choice.
// - All modals: one flat list, dragged the same way.
// - A drag saves the whole sibling list (PATCH /website/pages/reorder, rule
//   13); a refusal (the list changed) shows its reason and the list as the
//   server has it: the list is drawn afresh, never left in the refused order
//   (SortableRows keeps its own order until it gets a new list).
// - New page / New modal opens the form above the list. Once made, the page
//   goes into the list read (no "not found" while the list is read again),
//   its brief for Pepper to the shell, and its own item opens straight away.
// - View on Website: Website.jsx leaves this section out of its read only
//   fieldset, so a row's Open works; New, Delete and the drag are this
//   file's own canManage checks. Rows' buttons are 48 px (design rule 1).
// - A parent's grip sits by its title, not halfway down the block of pages
//   inside it: GRIP_AT_TOP over SortableRows' rows (rota's file, unchanged).

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useAiStatus } from '@/components/ai/ChatView'
import { ConfirmDelete, ErrorNote, SortableRows } from '@/components/staff/shared'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { BRIEF_MAX } from '@shared/pepperAssist.js'
import { siblingGroup } from '@shared/pageTree.js'
import { useReportUnsaved } from '../leaveGuard'
import { SectionCard, FormRow, TextInput, TextArea, refusalText } from './formParts'
import { useScopePages, pagesKey, scopeOf, addressOf, addressInside, slugInput, InsideField } from './pageForm'
import { usePagesShell, pageItemKey } from './shell'

const NONE = []

// SortableRows (staff/shared.jsx) centres each row's grip on the whole row,
// which for a parent is the parent and every page inside it. Over its markup
// (the list's box, then each row, then the grip button first) this puts the
// grip at the row's top, level with the title line (PageRow's py-1, 48 px).
const GRIP_AT_TOP = '[&>div>div]:items-start [&>div>div>button]:mt-1.5'

function Tag({ children, tone = 'muted' }) {
  return (
    <span className={tone === 'amber'
      ? 'text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-medium uppercase'
      : 'text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium uppercase'}>
      {children}
    </span>
  )
}

// One row: the page, then (pages only) the pages inside it as their own
// drag list. `ctx` carries the lists and the actions; a component of its own
// so a list inside keeps its state while the page draws again.
function PageRow({ page, ctx }) {
  const kids = ctx.groups.get(page.id) || null
  const modal = page.kind === 'modal'
  return (
    <div className="py-1" data-testid={'page-row-' + page.id}>
      <div className="flex flex-wrap items-center gap-2 min-h-[48px]">
        {/* A width of its own (basis-48): an open Delete confirm wraps below
            the title instead of squeezing it to nothing */}
        <div className="min-w-0 grow basis-48">
          <p className="text-sm font-medium truncate">{page.title || page.slug}</p>
          <p className="text-xs text-muted-foreground truncate font-mono">{addressOf(page, ctx.venueSlug)}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1.5 max-w-full">
          <Tag>{page.system_key ? 'Built in' : modal ? 'Modal' : 'Page'}</Tag>
          {!page.system_key && !page.is_published && <Tag>Draft</Tag>}
          {page.noindex && !modal && <Tag tone="amber">Not in search</Tag>}
          <button type="button" onClick={() => ctx.onEdit(page)} data-testid={'page-open-' + page.id}
            className="h-12 min-w-[48px] px-3 rounded-lg border text-xs font-medium hover:bg-accent touch-manipulation">
            {ctx.canManage ? 'Edit' : 'Open'}
          </button>
          {ctx.canManage && !page.system_key && (kids ? (
            <span className="text-[11px] leading-tight text-muted-foreground max-w-[9rem]">
              To delete it, move or delete the pages inside first.
            </span>
          ) : (
            <ConfirmDelete big label={'Delete ' + (page.title || page.slug)} disabled={ctx.deleting}
              message="Links to it will go nowhere; the check lists them before you publish."
              onConfirm={() => ctx.onDelete(page)} />
          ))}
        </div>
      </div>
      {kids && (
        <div className={'mt-1 ' + GRIP_AT_TOP}>
          <SortableRows key={'in-' + page.id + '-' + ctx.drawn} items={kids} locked={!ctx.canManage}
            onReorder={ids => ctx.onReorder(page.id, ids)}
            renderItem={p => <PageRow page={p} ctx={ctx} />} />
        </div>
      )}
    </div>
  )
}

// The new page or modal form, above the list.
function NewPageForm({ venueId, kind, parentId, pages, venueSlug, onCancel }) {
  const api = useApi()
  const qc = useQueryClient()
  const shell = usePagesShell()
  const { canManage } = usePermission('website')
  const { data: aiStatus } = useAiStatus()
  const canAsk = canManage && !!aiStatus?.can_chat
  const modal = kind === 'modal'
  const [form, setForm] = useState({ title: '', slug: '', parent_id: parentId || null, is_published: true })
  const [brief, setBrief] = useState('')
  const [done, setDone] = useState(false)
  // What is typed counts as changes not saved until the page is made.
  useReportUnsaved(!done && !!(form.title || form.slug || brief))
  const asNew = useMemo(() => ({ kind: 'page', system_key: null, slug: form.slug, venue_id: venueId || null }), [form.slug, venueId])
  const parentRow = form.parent_id ? pages.find(p => p.id === form.parent_id) || null : null

  const create = useMutation({
    mutationFn: () => api.post(`/website/pages?venue_id=${scopeOf(venueId)}`, {
      title: form.title,
      slug: form.slug,
      kind,
      is_published: form.is_published,
      ...(modal ? {} : { parent_id: form.parent_id || null }),
      blocks: [],
      content: null,
    }),
    onSuccess: async row => {
      if (!row?.id) return
      setDone(true)
      const key = pagesKey(venueId)
      // The new page in the list read now, so its item opens on it; a read
      // already under way can't put back a list without it.
      await qc.cancelQueries({ queryKey: key })
      qc.setQueryData(key, old => [...(old || []).filter(p => p.id !== row.id), row])
      qc.invalidateQueries({ queryKey: key })
      if (canAsk && brief.trim()) shell?.setAsk({ pageId: row.id, brief: brief.trim() })
      shell?.open(pageItemKey(!venueId, row.id), { guard: false, made: row })
    },
  })

  const what = modal ? 'modal' : 'page'
  return (
    <div className="rounded-lg border p-4 space-y-4 bg-muted/20" data-testid="new-page-form">
      <p className="text-sm font-semibold">{modal ? 'New modal' : 'New page'}</p>
      <FormRow label="Title">
        <TextInput value={form.title} autoFocus aria-label="Title"
          onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
      </FormRow>
      <FormRow label="URL slug"
        hint={modal
          ? `Opens as an overlay via #modal/${form.slug || 'your-slug'} (also at /p/${form.slug || 'your-slug'})`
          : 'Lives at ' + addressInside(asNew, parentRow, form.slug, venueSlug)}>
        <TextInput value={form.slug} aria-label="URL slug"
          onChange={e => setForm(f => ({ ...f, slug: slugInput(e.target.value) }))} />
      </FormRow>
      {!modal && (
        <InsideField page={asNew} pages={pages} value={form.parent_id} venueSlug={venueSlug}
          onChange={v => setForm(f => ({ ...f, parent_id: v }))} />
      )}
      <label className="inline-flex items-center gap-2 text-sm min-h-[48px] cursor-pointer touch-manipulation">
        <input type="checkbox" className="w-5 h-5" checked={form.is_published} aria-label="Published"
          onChange={e => setForm(f => ({ ...f, is_published: e.target.checked }))} />
        Published
      </label>
      {canAsk && (
        <FormRow label={'Build it with ' + ASSISTANT_NAME + ' (optional)'}
          hint={'Say what the ' + what + ' is for. Once it is made, ' + ASSISTANT_NAME + ' builds a first version in the builder: unsaved, for you to check and Save.'}>
          <TextArea value={brief} maxLength={BRIEF_MAX} data-testid="new-page-pepper-brief"
            aria-label={'Build it with ' + ASSISTANT_NAME}
            placeholder="For example: our story, with a picture of the kitchen team and a button to book"
            onChange={e => setBrief(e.target.value.slice(0, BRIEF_MAX))} className="min-h-[72px]" />
        </FormRow>
      )}
      {create.error && <p className="text-sm text-destructive" role="alert">{'Not made: ' + refusalText(create.error)}</p>}
      <div className="flex items-center justify-end gap-2 pt-2 border-t">
        <button type="button" onClick={onCancel}
          className="text-sm text-muted-foreground px-3 min-h-[48px] touch-manipulation">Cancel</button>
        <button type="button" onClick={() => create.mutate()} data-testid="new-page-create"
          disabled={create.isPending || !form.title || !form.slug}
          className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[48px] inline-flex items-center gap-2 disabled:opacity-50 touch-manipulation">
          {create.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          Create &amp; build
        </button>
      </div>
    </div>
  )
}

/** All pages (kind page) or All modals (kind modal) of one scope: the group's (venueId null) or a location's. */
export default function PageList({ venueId = null, kind = 'page', venues = NONE }) {
  const api = useApi()
  const qc = useQueryClient()
  const shell = usePagesShell()
  const { canManage } = usePermission('website')
  const tenant = !venueId
  const modal = kind === 'modal'
  const venueSlug = venueId ? venues.find(v => v.id === venueId)?.slug || null : null
  const key = pagesKey(venueId)
  const { data: pages, error: listError, isFetching, refetch } = useScopePages(venueId)
  const list = pages || NONE

  // Each parent's pages in their order (siblingGroup(), what the reorder
  // route checks), one list per read: a list keeps its order while it saves.
  const groups = useMemo(() => {
    const m = new Map()
    if (modal) { m.set(null, siblingGroup(list, { kind: 'modal' })); return m }
    m.set(null, siblingGroup(list, { kind: 'page', parent_id: null }))
    for (const p of list) {
      if (p.kind === 'modal') continue
      const inside = siblingGroup(list, { kind: 'page', parent_id: p.id })
      if (inside.length) m.set(p.id, inside)
    }
    return m
  }, [list, modal])
  const top = groups.get(null) || NONE

  // The new form: from the menu's + New page or a page's New page inside
  // (the shell's creating), or this list's own button.
  const fromShell = c => (c && c.kind === kind ? { parent_id: c.parent_id || null, seq: c.seq } : null)
  const [creating, setCreating] = useState(() => fromShell(shell?.creating))
  const shellSeq = shell?.creating?.seq
  useEffect(() => {
    const c = fromShell(shell?.creating)
    if (!c) return
    setCreating(c)
    shell.doneCreating()
  // Only a new ask from the shell opens the form again.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shellSeq])

  // A drawing of the lists: a refused order is drawn afresh as the server has it.
  const [drawn, setDrawn] = useState(0)
  const reorder = useMutation({
    mutationFn: ({ parent_id, ids }) => api.patch(`/website/pages/reorder?venue_id=${scopeOf(venueId)}`, { kind, parent_id, ids }),
    onMutate: async ({ ids }) => {
      await qc.cancelQueries({ queryKey: key })
      const before = qc.getQueryData(key)
      // The new order at once, so the menu follows the list.
      qc.setQueryData(key, old => old?.map(p => {
        const i = ids.indexOf(p.id)
        return i < 0 || p.sort_order === i ? p : { ...p, sort_order: i }
      }))
      return { before }
    },
    onError: (_e, _v, c) => {
      if (c?.before) qc.setQueryData(key, c.before)
      setDrawn(n => n + 1)
    },
    onSettled: () => qc.invalidateQueries({ queryKey: key }),
  })
  const del = useMutation({
    mutationFn: p => api.delete(`/website/pages/${p.id}`),
    onSuccess: (_r, p) => {
      qc.setQueryData(key, old => old?.filter(x => x.id !== p.id))
      qc.invalidateQueries({ queryKey: key })
    },
  })

  const ctx = {
    groups,
    venueSlug,
    canManage,
    drawn,
    deleting: del.isPending,
    onEdit: p => shell?.open(pageItemKey(tenant, p.id)),
    onDelete: p => { reorder.reset(); del.mutate(p) },
    onReorder: (parentId, ids) => { del.reset(); reorder.mutate({ parent_id: parentId, ids }) },
  }

  const what = modal ? 'modal' : 'page'
  return (
    <div className="space-y-5" data-testid={modal ? 'all-modals' : 'all-pages'}>
      <SectionCard title={modal ? 'Modals' : 'Pages'}
        description={modal
          ? 'Overlays that open over the page a guest is on. Link to one (and its section anchors) from any link selector.'
          : 'Your site\'s pages. Link to them (and their section anchors) from the header, buttons, and anywhere else that has a link selector.'}
        action={canManage && !creating && (
          <button type="button" onClick={() => setCreating({ parent_id: null, seq: Date.now() })}
            data-testid={modal ? 'new-modal' : 'new-page'}
            className="min-h-[48px] px-4 text-sm inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 bg-primary/10 text-primary rounded-md font-medium touch-manipulation">
            <Plus className="w-4 h-4" /> {modal ? 'New modal' : 'New page'}
          </button>
        )}>
        {canManage && creating && (
          <NewPageForm key={creating.seq} venueId={venueId} kind={kind} parentId={creating.parent_id}
            pages={list} venueSlug={venueSlug} onCancel={() => setCreating(null)} />
        )}
        {reorder.error && <ErrorNote error={{ message: 'Not reordered: ' + refusalText(reorder.error) }} />}
        {del.error && <ErrorNote error={{ message: 'Not deleted: ' + refusalText(del.error) }} />}
        {listError && <ErrorNote error={{ message: refusalText(listError) }} />}
        {!pages && listError ? (
          <div className="flex justify-center py-4">
            <button type="button" onClick={() => refetch()} disabled={isFetching}
              className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center gap-1.5 disabled:opacity-50">
              {isFetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              Try again
            </button>
          </div>
        ) : !pages ? (
          <div className="flex items-center justify-center py-8 text-muted-foreground">
            <Loader2 className="w-5 h-5 animate-spin" />
          </div>
        ) : top.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">{modal ? 'No modals yet.' : 'No pages yet.'}</p>
        ) : (
          <div className={GRIP_AT_TOP}>
            <SortableRows key={'top-' + drawn} items={top} locked={!canManage}
              onReorder={ids => ctx.onReorder(null, ids)}
              renderItem={p => <PageRow page={p} ctx={ctx} />} />
          </div>
        )}
        {!modal && pages && top.length > 0 && (
          <p className="text-xs text-muted-foreground">
            {canManage ? 'Drag a ' + what + ' to change its place among the pages beside it. ' : ''}
            To put a page inside another, open it and change Inside.
          </p>
        )}
      </SectionCard>
    </div>
  )
}
