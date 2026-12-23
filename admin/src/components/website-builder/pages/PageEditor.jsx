// components/website-builder/pages/PageEditor.jsx
//
// One page or pop-up in the Page builder (its own item in the list, nested
// pages, 22 Dec 2026): the title, a line with its address, whether it is a
// draft and the pages it sits inside, Details (a window: title, address, how
// it opens, Inside, whether it goes live, Google and sharing, its HTML), New
// page inside, Delete, then its page builder. builder.jsx gives it a key per page
// (a builder for another record is a new builder) and loads it lazily.
//
// - Details not saved: its window asks before it closes, and Close without
//   saving puts them back. What was typed while a save was on its way stays,
//   with the window open.
// - A page that leaves the list while open (deleted elsewhere) stays on
//   screen read only, its last copy, with Go to All pages: the builder is not
//   taken away under the person. A page just made is not gone: the shell
//   says so (made) until the list has it.
// - View on Website: builder.jsx leaves this section out of its read only
//   fieldset, so Details, Go to and Try again work; the details' fields and
//   the builder sit in this file's own (disabled for View or once gone).
// - The scope's pages not read: why, with Try again (refetch()), never a
//   spinner that doesn't stop.
// - Opens as keeps Inside while the kind changes: only a modal's save sends
//   parent_id null (a modal sits inside nothing).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, Check, Chip, ConfirmDelete, ErrorNote, Field, Modal, Note, Segmented, inputCls } from '@/components/kit'
import { isLegalPage } from '@shared/sitePages.js'
import { nestingProblem, pageTrail } from '@shared/pageTree.js'
import { PageBuilder } from '../PageBuilder'
import { useReportUnsaved } from '../leaveGuard'
import { useWebsiteNames } from '../siteNames'
import { refusalText } from './formParts'
import {
  useScopePages, pagesKey, addressOf, addressInside, pagesInside, slugInput,
  AddressField, InsideField, PageHead, PageSeoFields, LegalNamesHint, BuiltInNote, pageSeo,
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

const KIND_CHOICES = [
  { value: 'page', label: 'As a page' },
  { value: 'modal', label: 'As a pop-up, over the page a guest is on' },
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
  const [open, setOpen] = useState(false)
  const typedNow = useRef(form)
  typedNow.current = form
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
    mutationFn: form => {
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
    onSuccess: (row, sent) => {
      // Nothing typed since: the details are the record's as it is kept now.
      if (sameForm(asSaving(typedNow.current), asSaving(sent))) {
        if (row?.id) setForm(formOf({ ...page, ...row }))
        setOpen(false)
      }
      if (row?.id) qc.setQueryData(key, old => old?.map(p => (p.id === row.id ? row : p)))
      // The pages inside a moved or renamed page have new paths too.
      qc.invalidateQueries({ queryKey: key })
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
    <div className="space-y-2" data-testid="page-read-failed">
      <ErrorNote error={{ message: 'Couldn\'t read this website\'s pages: ' + refusalText(listError) }} />
      <Btn onClick={() => refetch()} busy={isFetching}>Try again</Btn>
    </div>
  )

  if (!page) {
    if (!pages) return readFailed || <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
    return (
      <div className="space-y-4">
        <PageHead title="This page is gone" says="It isn't one of the website's pages any more." />
        <Btn onClick={() => shell?.open(listKey(tenant, 'page'))}>Go to All pages</Btn>
      </div>
    )
  }

  const what = page.kind === 'modal' ? 'pop-up' : 'page'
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
        + ' too (' + address + ' becomes ' + newAddress + '); old links forward, and the check lists them before you publish.'

  const closeDetails = () => { setForm(base); save.reset(); setOpen(false) }
  return (
    <div className="space-y-4" data-testid="page-editor">
      <PageHead title={page.title || page.slug} saysTestid="page-summary"
        chips={system ? <Chip>Built in</Chip> : draft ? <Chip tone="due">Draft</Chip> : null}
        says={(venue ? venue.name + '. ' : '') + (page.kind === 'modal' && !system ? 'A pop-up: it opens over the page a guest is on, from links to ' : '') + address +
          (trail.length > 0 ? ', inside ' + trail.join(', ') : '')}>
        <Btn onClick={() => { save.reset(); setForm(base); setOpen(true) }} data-testid="page-details-toggle">Details</Btn>
        {canManage && canHold && !gone && (
          <Btn onClick={() => shell?.startNew({ tenant, kind: 'page', parentId: page.id })} data-testid="new-page-inside"><Plus className="w-4 h-4" /> New page inside</Btn>
        )}
        {canManage && !system && !gone && !inside.length && (
          <ConfirmDelete big label={'Delete this ' + what} confirmLabel={'Yes, delete the ' + what}
            disabled={del.isPending}
            message="Links to it will go nowhere. The check lists them before you publish."
            onConfirm={() => del.mutate()} />
        )}
      </PageHead>
      {del.error && <ErrorNote error={{ message: 'Not deleted: ' + refusalText(del.error) }} />}

      {gone && (
        <Note className="flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[12rem]" role="alert">
            {'This ' + what + ' was deleted. What you see is the last copy, and it can\'t be saved.'}
          </p>
          <Btn onClick={() => shell?.open(listKey(tenant, page.kind))} className="text-foreground">{page.kind === 'modal' ? 'Go to All pop-ups' : 'Go to All pages'}</Btn>
        </Note>
      )}

      {readFailed}

      {open && form && (
        <Modal title={'Details of ' + (page.title || page.slug)} wide onClose={closeDetails} dirty={canManage && !gone && dirty} testid="page-details"
          footer={canManage && !gone && <>
            {save.error && <div className="basis-full"><ErrorNote error={{ message: 'Not saved: ' + refusalText(save.error) }} /></div>}
            <Btn kind="main" busy={save.isPending} disabled={!dirty || !form.title || (!system && !form.slug)} onClick={() => save.mutate(form)} data-testid="page-details-save">Save details</Btn>
            <Btn onClick={closeDetails} disabled={save.isPending}>Cancel</Btn>
          </>}>
          <ReadOnlyFieldset disabled={!canManage || gone} className="space-y-4">
            <Field label="Title">
              <input value={form.title} aria-label="Title" className={inputCls} onChange={e => setForm(f => ({ ...f, title: e.target.value }))} />
            </Field>
            {system ? <BuiltInNote systemKey={system} /> : (<>
              <AddressField page={page} parent={parentRow} modal={form.kind === 'modal'} slug={form.slug} venueSlug={venueSlug}
                onChange={v => setForm(f => ({ ...f, slug: slugInput(v) }))} />
              <Field group label="How it opens" hint={modalWhy ? modalWhy.replace(/\bmodal\b/g, 'pop-up') + '.' : undefined}>
                <Segmented value={form.kind} label="How it opens" onChange={kind => setForm(f => ({ ...f, kind }))}
                  options={KIND_CHOICES.map(o => ({ ...o, disabled: o.value === 'modal' && !!modalWhy }))} />
              </Field>
              {form.kind === 'page' && (
                <InsideField page={asSaved} pages={list} value={form.parent_id} venueSlug={venueSlug}
                  onChange={v => setForm(f => ({ ...f, parent_id: v }))} />
              )}
              {movesNote && <Note testid="page-moves-inside">{movesNote}</Note>}
              <Check checked={form.is_published} onChange={on => setForm(f => ({ ...f, is_published: on }))} label="Goes live when you next publish"
                hint={form.is_published ? 'Untick it to take the ' + what + ' off the website, as a draft.' : 'It is a draft: guests don\'t see it.'} />
            </>)}
            {form.kind !== 'modal' && (
              <PageSeoFields form={form} setForm={setForm} siteTitle={names?.website?.name || ''} />
            )}
            {!system && (!page.blocks || page.blocks.length === 0) && (
              <div className="border-t pt-4 space-y-2">
                <Field label="HTML" hint="Shown only while the page has no blocks. Blocks are easier: close this and add one.">
                  <textarea value={form.content} aria-label="HTML" className={cn(inputCls, 'h-auto py-2 min-h-[120px] font-mono')}
                    onChange={e => setForm(f => ({ ...f, content: e.target.value }))} />
                </Field>
                {isLegalPage({ slug: form.slug, is_legal: page.is_legal }) && names && (
                  <LegalNamesHint text={form.content} values={names.values} />
                )}
              </div>
            )}
            {canManage && !system && inside.length > 0 && (
              <p className="border-t pt-4 text-sm text-muted-foreground" data-testid="page-delete-inside">To delete this page, move or delete the pages inside it first.</p>
            )}
          </ReadOnlyFieldset>
        </Modal>
      )}

      {/* The builder: read only for View and once gone (Details and Go to above stay usable). */}
      <ReadOnlyFieldset disabled={!canManage || gone}>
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
      </ReadOnlyFieldset>
    </div>
  )
}
