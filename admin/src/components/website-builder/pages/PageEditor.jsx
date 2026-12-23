// components/website-builder/pages/PageEditor.jsx
//
// One page or modal in the Page builder (its own item in the menu, nested
// pages, 22 Dec 2026): the title, a line with its address, whether it is a
// draft and the pages it sits inside, Edit details (title, address, Opens
// as, Inside, Published, search and sharing, HTML fallback), New page
// inside, Delete, then its page builder. Website.jsx gives it a key per page
// (a builder for another record is a new builder) and loads it lazily.
//
// - The details not saved count as changes while closed too (leaveGuard.jsx).
// - A page that leaves the list while open (deleted elsewhere) stays on
//   screen read only, its last copy, with Go to All pages: the builder is not
//   taken away under the person. A page just made is not gone: the shell
//   says so (made) until the list has it.
// - View on Website: Website.jsx leaves this section out of its read only
//   fieldset, so Details, Go to and Try again work; the details' fields and
//   the builder sit in this file's own (disabled for View or once gone).
// - The scope's pages not read: why, with Try again (refetch()), never a
//   spinner that doesn't stop.
// - Opens as keeps Inside while the kind changes: only a modal's save sends
//   parent_id null (a modal sits inside nothing).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, ChevronDown, ChevronUp, Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ConfirmDelete, ErrorNote } from '@/components/staff/shared'
import { isLegalPage } from '@shared/sitePages.js'
import { nestingProblem, pageTrail } from '@shared/pageTree.js'
import { PageBuilder } from '../PageBuilder'
import { useReportUnsaved } from '../leaveGuard'
import { useWebsiteNames } from '../siteNames'
import { SectionCard, FormRow, TextInput, TextArea, refusalText } from './formParts'
import {
  useScopePages, pagesKey, addressOf, addressInside, pagesInside, slugInput,
  InsideField, PageSeoFields, LegalNamesHint, BuiltInNote, pageSeo,
} from './pageForm'
import { usePagesShell, listKey } from './shell'

const NONE = []

// The details form of a saved page.
const formOf = p => ({
  title: p.title || '',
  slug: p.slug || '',
  kind: p.kind === 'modal' ? 'modal' : 'page',
  parent_id: p.parent_id || null,
  is_published: !!p.is_published,
  content: p.content || '',
  ...pageSeo(p),
})
const sameForm = (a, b) => !!a && !!b && Object.keys(b).every(k => (a[k] ?? '') === (b[k] ?? ''))
// The form as it would save: a modal sits inside nothing, so the Inside kept
// for a switch back to Standalone page isn't a change of its own.
const asSaving = f => (f && f.kind === 'modal' && f.parent_id ? { ...f, parent_id: null } : f)
const plural = (n, one, many) => (n === 1 ? one : n + ' ' + many)

const KIND_CHOICES = [
  { value: 'page',  label: 'Standalone page' },
  { value: 'modal', label: 'Modal overlay' },
]

export default function PageEditor({ pageId, venueId = null, venues = NONE, tenantSite }) {
  const api = useApi()
  const qc = useQueryClient()
  const shell = usePagesShell()
  const { canManage } = usePermission('website')
  const tenant = !venueId
  const venue = venueId ? venues.find(v => v.id === venueId) || null : null
  const venueSlug = venue?.slug || null
  const key = pagesKey(venueId)

  const { data: pages, error: listError, isFetching, dataUpdatedAt, refetch } = useScopePages(venueId)
  const list = pages || NONE
  const found = list.find(p => p.id === pageId) || null
  const made = shell?.made?.id === pageId ? shell.made : null

  // The last copy read, kept on screen read only if the page leaves the list.
  const [lastCopy, setLastCopy] = useState(() => found || made?.row || null)
  useEffect(() => { if (found) setLastCopy(found) }, [found])
  const page = found || lastCopy
  // Just made and not in a list read since: not gone, the list is read again.
  const notYet = !found && !!made && dataUpdatedAt <= made.at
  // Not again after a refusal: Try again asks (no loop of failed reads).
  useEffect(() => { if (notYet && !isFetching && !listError) refetch() }, [notYet, isFetching, listError, refetch])
  const gone = !found && !!pages && !isFetching && !notYet

  // ── Details ─────────────────────────────────────────────
  const base = useMemo(() => (page ? formOf(page) : null), [page])
  const [form, setForm] = useState(base)
  // The saved page changed (its own save, another tab): the form follows
  // while it has no changes of its own.
  const lastBase = useRef(base)
  useEffect(() => {
    const prev = lastBase.current
    lastBase.current = base
    if (base) setForm(f => (!f || !prev || sameForm(asSaving(f), prev) ? base : f))
  }, [base])
  const [open, setOpen] = useState(() => !!made)
  const dirty = !!base && !!form && !sameForm(asSaving(form), base)
  useReportUnsaved(dirty && !gone)

  const system = page?.system_key || null
  const inside = useMemo(() => (page ? pagesInside(page, list) : NONE), [page, list])
  const parentRow = form?.parent_id ? list.find(p => p.id === form.parent_id) || null : null
  // The row as the details would save it, for the Inside choice.
  const asSaved = useMemo(() => (page ? { id: page.id, kind: 'page', system_key: null, slug: form?.slug || '', venue_id: page.venue_id || null } : null),
    [page, form?.slug])

  const { data: names = null } = useWebsiteNames(venueId || (venues.length === 1 ? venues[0].id : null))

  const save = useMutation({
    mutationFn: () => {
      const body = { title: form.title }
      if (!system) {
        body.slug = form.slug
        body.kind = form.kind
        body.is_published = form.is_published
        // Sent only when it changes: a move puts the page last among its new
        // siblings (the API), and a modal sits inside nothing.
        const parent = form.kind === 'modal' ? null : (form.parent_id || null)
        if (parent !== (page.parent_id || null)) body.parent_id = parent
      }
      Object.assign(body, {
        content: form.content || null,
        meta_title: form.meta_title || null, meta_description: form.meta_description || null,
        og_image_url: form.og_image_url || null, noindex: form.noindex,
      })
      return api.patch(`/website/pages/${page.id}`, body)
    },
    onSuccess: row => {
      if (row?.id) qc.setQueryData(key, old => old?.map(p => (p.id === row.id ? row : p)))
      // The pages inside a moved or renamed page have new paths too.
      qc.invalidateQueries({ queryKey: key })
      setOpen(false)
    },
  })

  const del = useMutation({
    mutationFn: () => api.delete(`/website/pages/${page.id}`),
    onSuccess: () => {
      shell?.open(listKey(tenant, page.kind), { guard: false })
      qc.setQueryData(key, old => old?.filter(p => p.id !== page.id))
      qc.invalidateQueries({ queryKey: key })
    },
  })

  const builderConfig = useMemo(() => (page ? { ...page, blocks: page.blocks || [] } : null), [page])

  // Why the scope's pages couldn't be read, with Try again.
  const readFailed = listError && (
    <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 flex flex-wrap items-center gap-3"
      data-testid="page-read-failed">
      <p className="text-sm flex-1 min-w-[12rem]">{'Couldn\'t read this site\'s pages: ' + refusalText(listError)}</p>
      <button type="button" onClick={() => refetch()} disabled={isFetching}
        className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center gap-1.5 disabled:opacity-50">
        {isFetching && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
        Try again
      </button>
    </div>
  )

  if (!page) {
    if (!pages) {
      if (listError) return <div className="space-y-4">{readFailed}</div>
      return (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
        </div>
      )
    }
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-semibold">Page not found</h1>
        <p className="text-sm text-muted-foreground">That page isn't one of this site's pages any more.</p>
        <button type="button" onClick={() => shell?.open(listKey(tenant, 'page'))}
          className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
          Go to All pages
        </button>
      </div>
    )
  }

  const what = page.kind === 'modal' ? 'modal' : 'page'
  const address = addressOf(page, venueSlug)
  const trail = pageTrail(page, list)
  const draft = !system && !page.is_published
  // Depth allows a page inside this one (shared/pageTree.js).
  const canHold = !system && page.kind !== 'modal' && !nestingProblem({ kind: 'page', slug: 'new' }, page.id, list)
  const modalWhy = page.kind !== 'modal' ? nestingProblem({ ...page, kind: 'modal' }, null, list) : null
  // A move or a new address takes the pages inside along.
  const moves = !!form && !system && form.kind === 'page' && inside.length > 0
    && (form.slug !== page.slug || (form.parent_id || null) !== (page.parent_id || null))
  const newAddress = moves ? addressInside(page, parentRow, form.slug, venueSlug) : null
  // A new slug: the pages inside forward from their old addresses (the site
  // finds a page by its last slug), but this page's own old address matches
  // no page any more. A move with the slug kept forwards them all.
  const movesNote = !moves ? null
    : form.slug !== page.slug
      ? (inside.length === 1
        ? 'The page inside it moves too (' + address + ' becomes ' + newAddress + '); its old address forwards, but links to '
        : 'The ' + inside.length + ' pages inside it move too (' + address + ' becomes ' + newAddress + '); their old addresses forward, but links to ')
        + address + ' will go nowhere, and the check lists them before you publish.'
      : (inside.length === 1 ? 'The page inside it moves' : 'The ' + inside.length + ' pages inside it move')
        + ' too (' + address + ' \u2192 ' + newAddress + '); old links forward, and the check lists them before you publish.'

  return (
    <div className="space-y-5" data-testid="page-editor">
      <div className="space-y-2">
        <h1 className="text-xl font-semibold">
          {venue ? venue.name + ' \u2014 ' : ''}{page.title || page.slug}
        </h1>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          {/* A width of its own (basis-64), so an open Delete confirm wraps
              onto the next line instead of squeezing the address to nothing */}
          <p className="text-sm text-muted-foreground grow basis-64 min-w-0" data-testid="page-summary">
            {page.kind === 'modal' && !system
              ? <>Modal: opens over the page a guest is on with <span className="font-mono">{address}</span></>
              : <span className="font-mono break-all">{address}</span>}
            {draft && <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground font-medium uppercase">Draft</span>}
            {trail.length > 0 && <span className="ml-2">{'\u00b7 Inside ' + trail.join(' \u203a ')}</span>}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
              data-testid="page-details-toggle"
              className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center gap-1.5">
              {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              {open ? 'Close details' : canManage ? 'Edit details' : 'Details'}
            </button>
            {canManage && canHold && !gone && (
              <button type="button" data-testid="new-page-inside"
                onClick={() => shell?.startNew({ tenant, kind: 'page', parentId: page.id })}
                className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center gap-1.5">
                <Plus className="w-4 h-4" /> New page inside
              </button>
            )}
            {canManage && !system && !gone && (inside.length > 0 ? (
              <span className="text-xs text-muted-foreground max-w-[14rem]" data-testid="page-delete-inside">To delete it, move or delete the pages inside first.</span>
            ) : (
              <ConfirmDelete big text="Delete" label={'Delete this ' + what} confirmLabel={'Yes, delete the ' + what}
                disabled={del.isPending}
                message="Links to it will go nowhere; the check lists them before you publish."
                onConfirm={() => del.mutate()} />
            ))}
          </div>
        </div>
        {del.error && <ErrorNote error={{ message: 'Not deleted: ' + refusalText(del.error) }} />}
      </div>

      {gone && (
        <div role="alert" className="rounded-lg border border-amber-300 bg-amber-50 p-3 flex flex-wrap items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
          <p className="text-sm flex-1 min-w-[12rem]">
            {'This ' + what + ' was deleted. What you see is the last copy read, and it can\'t be saved.'}
          </p>
          <button type="button" onClick={() => shell?.open(listKey(tenant, page.kind))}
            className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium hover:bg-accent touch-manipulation">
            {page.kind === 'modal' ? 'Go to All modals' : 'Go to All pages'}
          </button>
        </div>
      )}

      {readFailed}

      {/* The details' fields and the builder: read only for View and once
          gone (the toggle and Go to above stay usable). */}
      <ReadOnlyFieldset disabled={!canManage || gone}>
        <div className="space-y-5">
          {open && form && (
            <SectionCard title="Details">
              <FormRow label="Title">
                <TextInput value={form.title} aria-label="Title"
                  onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
              </FormRow>
              {system ? <BuiltInNote systemKey={system} /> : (<>
                <FormRow label="URL slug"
                  hint={form.kind === 'modal'
                    ? `Opens as an overlay via #modal/${form.slug || 'your-slug'} (also at /p/${form.slug || 'your-slug'})`
                    : 'Lives at ' + addressInside(page, parentRow, form.slug, venueSlug)}>
                  <TextInput value={form.slug} aria-label="URL slug"
                    onChange={e => setForm(f => ({ ...f, slug: slugInput(e.target.value) }))} />
                </FormRow>
                <FormRow label="Opens as"
                  hint="Standalone is a full page. Modal is an overlay on the current page: pick it in any link selector.">
                  <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Opens as">
                    {KIND_CHOICES.map(opt => {
                      const off = opt.value === 'modal' && !!modalWhy
                      return (
                        <button key={opt.value} type="button" disabled={off} aria-pressed={form.kind === opt.value}
                          onClick={() => setForm(f => ({ ...f, kind: opt.value }))}
                          className={cn('text-sm border rounded-md py-2 min-h-[48px] touch-manipulation disabled:opacity-50',
                            form.kind === opt.value
                              ? 'bg-primary/10 border-primary text-primary font-medium'
                              : 'hover:bg-accent')}>
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                  {modalWhy && <p className="text-xs text-muted-foreground mt-1">{modalWhy + '.'}</p>}
                </FormRow>
                {form.kind === 'page' && (
                  <InsideField page={asSaved} pages={list} value={form.parent_id} venueSlug={venueSlug}
                    onChange={v => setForm(f => ({ ...f, parent_id: v }))} />
                )}
                {movesNote && (
                  <p className="text-sm rounded-md border border-amber-300 bg-amber-50 px-3 py-2" data-testid="page-moves-inside">
                    {movesNote}
                  </p>
                )}
                <label className="inline-flex items-center gap-2 text-sm min-h-[48px] cursor-pointer touch-manipulation">
                  <input type="checkbox" className="w-5 h-5" checked={form.is_published} aria-label="Published"
                    onChange={e => setForm(f => ({ ...f, is_published: e.target.checked }))} />
                  Published
                </label>
              </>)}
              {form.kind !== 'modal' && (
                <PageSeoFields form={form} setForm={setForm} siteTitle={names?.website?.name || ''} />
              )}
              {!system && (!page.blocks || page.blocks.length === 0) && (
                <FormRow label="HTML fallback"
                  hint="Used only when the page has no blocks. Prefer the builder below.">
                  <TextArea value={form.content} className="min-h-[120px] font-mono text-xs" aria-label="HTML fallback"
                    onChange={e => setForm(f => ({ ...f, content: e.target.value }))} />
                  {isLegalPage({ slug: form.slug, is_legal: page.is_legal }) && names && (
                    <LegalNamesHint text={form.content} values={names.values} />
                  )}
                </FormRow>
              )}
              {save.error && <p className="text-sm text-destructive" role="alert">{'Not saved: ' + refusalText(save.error)}</p>}
              {canManage && (
                <div className="flex items-center justify-end gap-2 pt-2 border-t">
                  <button type="button" onClick={() => { setForm(base); save.reset(); setOpen(false) }}
                    className="text-sm text-muted-foreground px-3 min-h-[48px] touch-manipulation">Cancel</button>
                  <button type="button" onClick={() => save.mutate()} data-testid="page-details-save"
                    disabled={save.isPending || !dirty || !form.title || (!system && !form.slug)}
                    className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[48px] inline-flex items-center gap-2 disabled:opacity-50 touch-manipulation">
                    {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Save details
                  </button>
                </div>
              )}
            </SectionCard>
          )}
          {!open && dirty && (
            <p className="text-xs text-amber-800" data-testid="page-details-unsaved">
              The details have changes not saved: open them to save or cancel.
            </p>
          )}

          <PageBuilder
            config={builderConfig}
            pageKind={page.kind}
            blocksField="blocks"
            saveEndpoint={`/website/pages/${page.id}`}
            invalidateKey={key}
            tenantSite={tenantSite}
            venues={venues}
            showTemplates={false}
            currentLabel={form?.title || page.title || 'This page'}
            initialAsk={shell?.ask?.pageId === page.id ? shell.ask.brief : null}
            onInitialAsk={() => shell?.setAsk(null)}
          />
        </div>
      </ReadOnlyFieldset>
    </div>
  )
}
