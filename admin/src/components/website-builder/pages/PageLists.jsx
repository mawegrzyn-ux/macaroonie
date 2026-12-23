// components/website-builder/pages/PageLists.jsx
//
// All pages and All pop-ups (kind modal) in the Page builder (nested pages,
// 22 Dec 2026), loaded lazily by components/website/builder.jsx.
//
// - All pages: the scope's pages as a tree (siblingGroup() per parent, the
//   order the reorder route checks). Each parent's pages are their own drag
//   list (the kit's SortableRows) inside the parent's row, so a page is dragged
//   only among its siblings and a parent drags with the pages inside it.
//   Putting a page inside another is the page's own Inside choice.
// - All pop-ups: one flat list, dragged the same way.
// - A drag saves the whole sibling list (PATCH /website/pages/reorder, rule
//   13); a refusal (the list changed) shows its reason and the list as the
//   server has it: the list is drawn afresh, never left in the refused order
//   (SortableRows keeps its own order until it gets a new list).
// - New page / New pop-up opens a window. Its address follows the title until
//   it is typed. Once made, the page goes into the list read (no "not found" while the list is read again),
//   its brief for Pepper to the shell, and its own item opens straight away.
// - View on Website: builder.jsx leaves this section out of its read only
//   fieldset, so a row's Open works; New, Delete and the drag are this
//   file's own canManage checks.
// - A parent's grip sits by its title, not halfway down the block of pages
//   inside it: GRIP_AT_TOP over SortableRows' rows.

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useAiStatus } from '@/components/ai/ChatView'
import { Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, SortableRows, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { BRIEF_MAX } from '@shared/pepperAssist.js'
import { siblingGroup } from '@shared/pageTree.js'
import { useReportUnsaved } from '../leaveGuard'
import { refusalText } from './formParts'
import { useScopePages, pagesKey, scopeOf, addressOf, slugInput, slugFrom, AddressField, InsideField, PageHead } from './pageForm'
import { usePagesShell, pageItemKey } from './shell'

const NONE = []

// SortableRows centres each row's grip on the whole row, which for a parent is
// the parent and every page inside it. Over its markup (the list's box, then
// each row, then the grip button first) this puts the grip at the row's top,
// level with the title line (PageRow's py-1, 48 px).
const GRIP_AT_TOP = '[&>div>div]:items-start [&>div>div>button]:mt-1.5'

// One row: the page, then (pages only) the pages inside it as their own
// drag list. `ctx` carries the lists and the actions; a component of its own
// so a list inside keeps its state while the page draws again.
function PageRow({ page, ctx }) {
  const kids = ctx.groups.get(page.id) || null
  const modal = page.kind === 'modal'
  return (
    <div className="py-1" data-testid={'page-row-' + page.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[48px]">
        {/* A width of its own (basis-48): an open Delete question wraps below
            the title instead of squeezing it to nothing */}
        <div className="min-w-0 grow basis-48">
          <p className="text-sm font-semibold break-words flex flex-wrap items-center gap-2">
            {page.title || page.slug}
            {page.system_key ? <Chip>Built in</Chip> : !page.is_published && <Chip tone="due">Draft</Chip>}
            {page.noindex && !modal && <Chip>Not on Google</Chip>}
          </p>
          <p className="text-sm text-muted-foreground break-all">{addressOf(page, ctx.venueSlug)}</p>
        </div>
        <div className="flex flex-wrap items-center justify-end gap-1 max-w-full">
          <Btn onClick={() => ctx.onEdit(page)} data-testid={'page-open-' + page.id} aria-label={(ctx.canManage ? 'Change ' : 'Open ') + (page.title || page.slug)}>
            {ctx.canManage ? 'Change' : 'Open'}
          </Btn>
          {ctx.canManage && !page.system_key && (kids ? (
            <span className="text-sm leading-tight text-muted-foreground max-w-[11rem] px-2">
              To delete it, move or delete the pages inside first.
            </span>
          ) : (
            <ConfirmDelete big label={'Delete ' + (page.title || page.slug)} disabled={ctx.deleting}
              message="Links to it will go nowhere. The check lists them before you publish."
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

// The new page or pop-up window.
function NewPageWindow({ venueId, kind, parentId, pages, venueSlug, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const shell = usePagesShell()
  const { canManage } = usePermission('website')
  const { data: aiStatus } = useAiStatus()
  const canAsk = canManage && !!aiStatus?.can_chat
  const modal = kind === 'modal'
  // slug null: it follows the title until someone types one.
  const [form, setForm] = useState({ title: '', slug: null, parent_id: parentId || null, is_published: true })
  const slug = form.slug ?? slugFrom(form.title)
  const [brief, setBrief] = useState('')
  const [done, setDone] = useState(false)
  const typed = !done && !!(form.title || form.slug || brief)
  // What is typed counts as changes not saved until the page is made.
  useReportUnsaved(typed)
  const asNew = useMemo(() => ({ kind: 'page', system_key: null, slug, venue_id: venueId || null }), [slug, venueId])
  const parentRow = form.parent_id ? pages.find(p => p.id === form.parent_id) || null : null

  const create = useMutation({
    mutationFn: () => api.post(`/website/pages?venue_id=${scopeOf(venueId)}`, {
      title: form.title,
      slug,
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

  const what = modal ? 'pop-up' : 'page'
  return (
    <Modal title={'New ' + what} onClose={onClose} dirty={typed} testid="new-page-form"
      footer={<>
        {create.error && <div className="basis-full"><ErrorNote error={{ message: 'Not made: ' + refusalText(create.error) }} /></div>}
        <Btn kind="main" busy={create.isPending} disabled={!form.title || !slug} onClick={() => create.mutate()} data-testid="new-page-create">Make the {what}</Btn>
        <Btn onClick={onClose} disabled={create.isPending}>Cancel</Btn>
      </>}>
      <Field label="Title">
        <input value={form.title} autoFocus aria-label="Title" className={inputCls} placeholder={modal ? 'Christmas offer' : 'About us'}
          onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
      </Field>
      <AddressField page={asNew} parent={parentRow} modal={modal} slug={slug} venueSlug={venueSlug}
        onChange={v => setForm(f => ({ ...f, slug: slugInput(v) }))} />
      {!modal && (
        <InsideField page={asNew} pages={pages} value={form.parent_id} venueSlug={venueSlug}
          onChange={v => setForm(f => ({ ...f, parent_id: v }))} />
      )}
      <Check checked={form.is_published} onChange={on => setForm(f => ({ ...f, is_published: on }))} label="Goes live when you next publish"
        hint={'Untick it to keep the ' + what + ' as a draft.'} />
      {canAsk && (
        <Field label={'Have ' + ASSISTANT_NAME + ' make a first version (you can leave this empty)'}
          hint={'Say what the ' + what + ' is for. ' + ASSISTANT_NAME + ' builds it for you to check, change and save.'}>
          <textarea value={brief} maxLength={BRIEF_MAX} data-testid="new-page-pepper-brief" className={cn(inputCls, 'h-auto py-2 min-h-[88px]')}
            placeholder="Our story, with a picture of the kitchen team and a button to book"
            onChange={e => setBrief(e.target.value.slice(0, BRIEF_MAX))} />
        </Field>
      )}
    </Modal>
  )
}

/** All pages (kind page) or All pop-ups (kind modal) of one scope: the whole website's (venueId null) or a venue's. */
export default function PageList({ venueId = null, kind = 'page', venues = NONE }) {
  const api = useApi()
  const qc = useQueryClient()
  const shell = usePagesShell()
  const { canManage } = usePermission('website')
  const tenant = !venueId
  const modal = kind === 'modal'
  const venue = venueId ? venues.find(v => v.id === venueId) || null : null
  const venueSlug = venue?.slug || null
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

  // The new form: from the list's New page or a page's New page inside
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
      // The new order at once, so the list beside it follows.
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

  const what = modal ? 'pop-up' : 'page'
  const startNew = () => setCreating({ parent_id: null, seq: Date.now() })
  const add = canManage && !!pages && (
    <Btn kind="main" onClick={startNew} data-testid={modal ? 'new-modal' : 'new-page'}><Plus className="w-4 h-4" /> New {what}</Btn>
  )
  const empty = !!pages && top.length === 0
  return (
    <div className="space-y-4 max-w-4xl" data-testid={modal ? 'all-modals' : 'all-pages'}>
      <PageHead title={venue ? (modal ? 'Pop-ups of ' : 'Pages of ') + venue.name : modal ? 'All pop-ups' : 'All pages'}
        says={modal ? 'A pop-up opens over the page a guest is on, from any link or button you point at it.'
          : 'Link to a page from the header, a button or any other link.'}>
        {!empty && add}
      </PageHead>
      {canManage && creating && (
        <NewPageWindow key={creating.seq} venueId={venueId} kind={kind} parentId={creating.parent_id}
          pages={list} venueSlug={venueSlug} onClose={() => setCreating(null)} />
      )}
      {reorder.error && <ErrorNote error={{ message: 'The order wasn\'t saved: ' + refusalText(reorder.error) }} />}
      {del.error && <ErrorNote error={{ message: 'Not deleted: ' + refusalText(del.error) }} />}
      {listError && (
        <div className="space-y-2">
          <ErrorNote error={{ message: 'Couldn\'t read the ' + what + 's: ' + refusalText(listError) }} />
          {!pages && <Btn onClick={() => refetch()} busy={isFetching}>Try again</Btn>}
        </div>
      )}
      {!pages ? (!listError && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
      ) : empty ? (
        <EmptyPage title={'No ' + what + 's yet'} text={modal ? 'An offer, a notice or a sign-up that opens over the page.' : 'Such as About us, Private dining or Jobs.'}>{add}</EmptyPage>
      ) : (
        <div className={GRIP_AT_TOP}>
          <SortableRows key={'top-' + drawn} items={top} locked={!canManage}
            onReorder={ids => ctx.onReorder(null, ids)}
            renderItem={p => <PageRow page={p} ctx={ctx} />} />
        </div>
      )}
      {!modal && !empty && !!pages && canManage && (
        <p className="text-sm text-muted-foreground">
          Drag a page to change its place among the pages beside it. To put it inside another, open it and change where it sits in its details.
        </p>
      )}
    </div>
  )
}
