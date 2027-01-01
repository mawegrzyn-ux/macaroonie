// src/components/pos/PrintingSection.jsx
//
// Printed kitchen tickets and receipts (migration 190), on two Store tech pages
// since migration 241:
//   - What prints where (/pos/printing, PrintingSection): on which printer
//     each receipt and ticket comes out, and with which design, at every venue
//     and at the one in the bar
//   - Receipt & ticket designer (/pos/print-designs, PrintDesignsSection): the
//     company's designs (new, copy, delete), each edited on its own page
//     (pages/PrintDesigner.jsx, /pos/print-designs/:id)
// shared/pos/ticketLayout.js.

import { useMemo } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Loader2, Plus, ReceiptText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { PRINT_USES, PRINT_AS, SAMPLES, kindOfUse, printAsOf, sampleTicket } from '@shared/pos/ticketLayout.js'
import { kitchenTicket, kitchenSlips, receipt } from '@shared/pos/tickets.js'
import { previewHtml, PREVIEW_CSS } from '@shared/pos/ticketHtml.js'
import { Btn, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, PageLink, Pick, SaveRow, Section, btnCls } from '@/components/kit'
import { useShellLeave } from '@/components/layout/leaveGuard'
import { useDraft, usePosVenues } from './shared'
import { TechPage } from './TechPage'
import { useLiveSetup } from './deviceParts'
import { printRows, printingSentence } from '@shared/deviceWords.js'
import { changedOnly } from './tillWords'
import { printDesignGoes, printDesignsSentence, printsWhere } from './printDesignWords'

export function usePrintDesigns(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['print-designs', venueId || null],
    queryFn: () => api.get('/pos/print-designs' + (venueId ? '?venue_id=' + venueId : '')),
  })
}

// Store tech > What prints where: which printer each till's, kiosk's and
// kitchen printer box's paper comes out of (printRows() in deviceWords.js; it
// is changed in their own settings), then which design it prints with, at
// every venue and at this one, saved together.
function WhatPrintsWhere({ venueId, setup: read, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useShellLeave()
  const { setup } = useLiveSetup(venueId, read)
  const { data, error } = usePrintDesigns(venueId)
  const rows = printRows(setup)
  // { 'company:kitchen': design id or '' }: what was picked here stays, the rest follows the server.
  const saved = useMemo(() => Object.fromEntries(['company', 'venue'].flatMap(scope => PRINT_USES.map(u => [scope + ':' + u.key, data?.uses?.[scope]?.[u.key] || '']))), [data])
  const { form, set } = useDraft(saved)
  const valueOf = (scope, use) => form[scope + ':' + use]
  const changes = Object.entries(changedOnly(saved, form)).map(([k, id]) => [...k.split(':'), id])
  const save = useMutation({
    // One at a time: what a failure leaves unsaved stays picked.
    mutationFn: async list => {
      try {
        for (const [scope, use, id] of list) await api.put('/pos/print-design-uses', { venue_id: scope === 'venue' ? venueId : null, use, design_id: id || null })
      } finally { await qc.invalidateQueries({ queryKey: ['print-designs'] }) }
    },
  })
  const designs = data?.designs || []
  const nameOf = id => designs.find(d => d.id === id)?.name
  // What a use prints at every venue, in words, with what is picked now.
  const everywhere = use => nameOf(valueOf('company', use))
    || (use === 'kiosk_receipt' && nameOf(valueOf('company', 'receipt'))) || 'the standard layout'
  const pick = (scope, use) => ({
    value: valueOf(scope, use), disabled: !canManage || save.isPending, className: 'w-full', 'data-testid': 'use-' + scope,
    onChange: v => set({ [scope + ':' + use]: v }),
  })
  const optionsOf = (use, none) => [{ value: '', label: none }, ...designs.filter(d => d.kind === kindOfUse(use)).map(d => ({ value: d.id, label: d.name }))]

  return (
    <TechPage says={printingSentence(rows)}>
      <Section title="On which printer" testid="print-places">
        {!rows.length ? <p className="text-sm text-muted-foreground">Add a till or a printer first. Then this says where each receipt and ticket comes out.</p> : (
          <ul className="rounded-xl border bg-background divide-y overflow-hidden">
            {rows.map(r => (
              <li key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2" data-testid="print-place">
                <p className="text-sm flex-1 min-w-[14rem]"><span className="font-semibold">{r.what}</span> {r.where}.{r.off && <span className="text-red-700"> It is switched off.</span>}</p>
                {!r.ok && <Chip tone="late">Doesn't print</Chip>}
                <Link to={r.to} onClick={leave.link(r.to)} className={btnCls('quiet')} aria-label={(canManage ? 'Change where ' : 'Open where ') + r.what.toLowerCase() + ' print'}>{canManage ? 'Change' : 'Open'}</Link>
              </li>
            ))}
          </ul>
        )}
        <p className="text-sm text-muted-foreground">A till's receipt printer is in its settings, and a kiosk's in its own. Kitchen tickets print where the kitchen flow sends dishes to a printer.</p>
      </Section>
      <Section title="With which design" hint="Choose for every venue, and change it here if this venue needs another.">
        {!data && (error ? <ErrorNote error={error} /> : <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />)}
        {data && (
          <div className="space-y-5" data-testid="print-uses">
            {PRINT_USES.map(u => (
              <div key={u.key} data-testid="print-use" data-use={u.key}>
                <p className="text-base font-semibold mb-1">{u.label}</p>
                <div className="grid sm:grid-cols-2 gap-x-4 gap-y-3">
                  <Field label="Every venue">
                    <Pick {...pick('company', u.key)} label={u.label + ' at every venue'} options={optionsOf(u.key, u.key === 'kiosk_receipt' ? 'The same as till receipts' : 'The standard layout')} />
                  </Field>
                  <Field label={setup.venue.name}>
                    <Pick {...pick('venue', u.key)} label={u.label + ' at ' + setup.venue.name} options={optionsOf(u.key, 'The same as every venue: ' + everywhere(u.key))} />
                  </Field>
                </div>
              </div>
            ))}
          </div>
        )}
        {data && canManage && <SaveRow dirty={!!changes.length} mutation={save} onSave={() => save.mutate(changes)} testid="print-uses-save" />}
      </Section>
      <PageLink to="/pos/print-designs" title="Receipt & ticket designer" label="Open the designer" testId="print-designer-link">
        What a receipt or a kitchen ticket shows, in which order and in which words. {designs.length ? designs.length + (designs.length === 1 ? ' design' : ' designs') + ' so far.' : 'No designs yet, so everything prints in the standard layout.'}
      </PageLink>
    </TechPage>
  )
}

export default function PrintingSection(props) {
  return <WhatPrintsWhere key={props.venueId} {...props} />
}

// Store tech > Receipt & ticket designer (/pos/print-designs): the group's
// designs for kitchen tickets and receipts, each with a picture of what it
// prints. What it says: printDesignWords.js.
const DESIGN_KINDS = [
  { kind: 'kitchen', title: 'Kitchen tickets', hint: 'What a kitchen or a bar prints for an order, and in which order.', none: 'No designs yet, so kitchen tickets print the usual way.' },
  { kind: 'receipt', title: 'Receipts and bills', hint: 'Your name and address, the dishes, totals, VAT, a logo and your own words. A venue can change the words.', none: 'No designs yet, so receipts and bills print the usual way.' },
]

/** A design's paper drawn small, with the first made-up order. */
function PaperPicture({ design }) {
  const html = useMemo(() => {
    try {
      const ticket = sampleTicket(design.kind, SAMPLES[design.kind][0].key, {}, new Date())
      return previewHtml(design.kind === 'kitchen' ? kitchenTicket(kitchenSlips(ticket, design.layout)[0], design.layout) : receipt(ticket, design.layout), 42)
    } catch { return '' }
  }, [design])
  return (
    <span className="own-look w-[84px] h-[104px] shrink-0 rounded-md border bg-white overflow-hidden block" aria-hidden="true">
      <span className="tk block pointer-events-none" style={{ width: 'calc(42ch + 20px)', transform: 'scale(0.235)', transformOrigin: '0 0' }} dangerouslySetInnerHTML={{ __html: html }} />
    </span>
  )
}

export function PrintDesignsSection({ venueId, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { venues } = usePosVenues()
  const { data, error } = usePrintDesigns(venueId)
  const refresh = () => qc.invalidateQueries({ queryKey: ['print-designs'] })
  const create = useMutation({
    mutationFn: body => api.post('/pos/print-designs', body),
    onSuccess: d => { refresh(); navigate('/pos/print-designs/' + d.id) },
  })
  const remove = useMutation({ mutationFn: id => api.delete('/pos/print-designs/' + id), onSettled: refresh })
  const designs = data?.designs || []
  const venueName = id => venues.find(v => v.id === id)?.name

  return (
    <TechPage says={data ? printDesignsSentence(designs, data.used_at) : ' '}>
      <ErrorNote error={error || create.error} />
      {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {data && DESIGN_KINDS.map(({ kind, title, hint, none }) => {
        const list = designs.filter(d => d.kind === kind)
        const name = kind === 'kitchen' ? 'New kitchen ticket design' : 'New receipt design'
        return (
          <Section key={kind} title={title} hint={hint} actions={canManage && (
            <Btn busy={create.isPending && create.variables?.kind === kind && !create.variables?.copy_from} disabled={create.isPending} onClick={() => create.mutate({ kind, name })} data-testid={'new-design-' + kind}><Plus className="w-4 h-4" /> New design</Btn>
          )}>
            {!list.length ? <p className="text-sm text-muted-foreground">{none}</p> : (
              <div className="divide-y rounded-xl border bg-background overflow-hidden" data-testid={'designs-' + kind}>
                {list.map(d => (
                  <div key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid="design-row">
                    <Link to={'/pos/print-designs/' + d.id} className="flex-1 min-w-[15rem] flex items-center gap-4 rounded-lg touch-manipulation">
                      <PaperPicture design={d} />
                      <span className="min-w-0">
                        <span className="block text-base font-semibold break-words">{d.name}</span>
                        <span className="block text-sm text-muted-foreground">{printsWhere(data.used_at?.[d.id], venueName)}</span>
                        {kind === 'kitchen' && <span className="block text-sm text-muted-foreground" data-testid="design-print-as">{PRINT_AS.find(p => p.key === printAsOf(d.layout))?.label}</span>}
                      </span>
                    </Link>
                    <span className="flex flex-wrap items-center gap-2">
                      <Link to={'/pos/print-designs/' + d.id} title={(canManage ? 'Change ' : 'Open ') + d.name} className={btnCls('plain')}>{canManage ? 'Change' : 'Open'}</Link>
                      {canManage && <IconBtn icon={Copy} label={'Copy ' + d.name} disabled={create.isPending} onClick={() => create.mutate({ kind, name: (d.name + ' (copy)').slice(0, 80), copy_from: d.id })} />}
                      {canManage && <ConfirmDelete label={'Delete ' + d.name} confirmLabel="Yes, delete" message={printDesignGoes(data.used_at?.[d.id], venueName)} disabled={remove.isPending} onConfirm={() => remove.mutate(d.id)} />}
                    </span>
                    {remove.error && remove.variables === d.id && <div className="basis-full"><ErrorNote error={remove.error} /></div>}
                  </div>
                ))}
              </div>
            )}
          </Section>
        )
      })}
      <PageLink to="/pos/printing" icon={ReceiptText} title="What prints where" label="Choose which design prints" testId="printing-link">
        Which design each kind of ticket prints with, at every venue and at each one.
      </PageLink>
      <style>{PREVIEW_CSS}</style>
    </TechPage>
  )
}
