// src/pages/ReportLayouts.jsx
//
// Layout templates (/reports/layouts; docs/REPORTS.md 11): how reports look
// on paper and in a PDF. Settings, not a canvas: the paper, the header's
// parts, the footer, the style and a front page (shared/reports/layout.js).
// A group keeps up to 20; one can be its default, which every report prints
// with unless it picks another (More → How it looks on paper in the viewer).
//
// The preview is the real print page of a report the person picks, drawn
// with the settings being edited, in a frame (POST /reports/:id/print-link
// with `layout` and `preview`). Making and changing layouts needs Manage on
// Reports; View sees the list.

import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, Eye, LayoutTemplate, Loader2, Plus } from 'lucide-react'
import {
  normaliseLayout, BUILT_IN, layoutWords, PAPER_SIZES, PAPER_LABELS, WAYS, WAY_LABELS, MARGINS, MARGIN_LABELS,
  DENSITIES, DENSITY_LABELS, NEGATIVES, NEGATIVE_LABELS, HEADER_PARTS, HEADER_LABELS, LAYOUT_LIMITS,
} from '@shared/reports/layout.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, Check, Chip, ConfirmDelete, EmptyPage, Field, Note, PageHeader, Pick, SaveRow, Section, Segmented, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { useLayouts } from '@/components/reports/LayoutPick'
import { layoutSays, layoutsSentence } from '@/components/reports/builderWords'
import { Problems, reasons, retryUnlessRefused } from '@/components/reports/shared'
import { cn } from '@/lib/utils'

const quiet = 'text-sm text-muted-foreground'
const page = 'flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10'
const picks = (values, labels) => values.map(v => ({ value: v, label: labels[v] }))

function Editor({ layout, perm, canManage, reports, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const [name, setName] = useState(layout?.name || '')
  const [isDefault, setDefault] = useState(!!layout?.is_default)
  const [s, setS] = useState(() => normaliseLayout(layout?.settings || BUILT_IN))
  const body = { name: name.trim(), settings: s, is_default: isDefault }
  const [start] = useState(() => JSON.stringify(body))
  const dirty = canManage && JSON.stringify(body) !== start
  const set = (part, patch) => setS(x => normaliseLayout({ ...x, [part]: { ...x[part], ...patch } }))
  const runnable = reports.filter(r => r.runs && r.report_kind !== 'page')
  const [picked, setPicked] = useState(null)
  // The first report until one is picked (the list may come after the layout).
  const previewRef = picked || runnable[0]?.id || ''
  const [preview, setPreview] = useState({ busy: false, url: null, error: null, of: null })
  const showPreview = async () => {
    const of = JSON.stringify([previewRef, s])
    setPreview({ busy: true, url: null, error: null, of })
    try {
      const out = await api.post('/reports/' + encodeURIComponent(previewRef) + '/print-link', { layout: s, preview: true })
      setPreview({ busy: false, url: out.path, error: null, of })
    } catch (error) {
      setPreview({ busy: false, url: null, error, of })
    }
  }
  const done = said => { qc.invalidateQueries({ queryKey: ['report-layouts'] }); onDone(said) }
  const save = useMutation({
    mutationFn: () => (layout ? api.put('/reports/layouts/' + layout.id, body) : api.post('/reports/layouts', body)),
    onSuccess: () => done(name.trim() + ' is saved.'),
  })
  const remove = useMutation({ mutationFn: () => api.delete('/reports/layouts/' + layout.id), onSuccess: () => done(layout.name + ' is deleted.') })
  const locked = !canManage
  // Every reason the server gave, beside the button.
  const saving = { isPending: save.isPending, isSuccess: save.isSuccess, error: save.error ? { message: reasons(save.error).join('. ') } : null }
  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="layout-editor">
      <PageHeader title={layout ? layout.name : 'New layout'} says={<span data-testid="layout-words">{layoutSays(layoutWords(s))}.</span>}>
        <ViewOnly perm={perm} />
        <Btn onClick={() => leave(() => onDone())} disabled={save.isPending} data-testid="layout-cancel"><ArrowLeft className="w-4 h-4" /> All layouts</Btn>
      </PageHeader>
      <div className={page}>
        <div className="grid gap-4 max-w-6xl items-start lg:grid-cols-[minmax(0,27rem)_minmax(0,1fr)]">
          <div className="space-y-4 min-w-0">
            <fieldset disabled={locked || save.isPending} className="space-y-4 min-w-0">
              <Section>
                <Field label="Name">
                  <input value={name} onChange={e => setName(e.target.value)} maxLength={LAYOUT_LIMITS.name} placeholder="e.g. Board pack" className={inputCls} data-testid="layout-name" />
                </Field>
                <Check checked={isDefault} onChange={setDefault} testid="layout-default" label="Use it for every report" hint="Reports print with it unless they pick another." />
              </Section>
              <Section title="Paper">
                <Field label="Size" group><Segmented value={s.page.size} testid="layout-size" label="Paper size" onChange={v => set('page', { size: v })} options={picks(PAPER_SIZES, PAPER_LABELS)} /></Field>
                <Field label="Which way round" group><Segmented value={s.page.way} testid="layout-way" label="Which way round" onChange={v => set('page', { way: v })} options={picks(WAYS, WAY_LABELS)} /></Field>
                <Field label="Margins" group><Segmented value={s.page.margin} testid="layout-margin" label="Margins" onChange={v => set('page', { margin: v })} options={picks(MARGINS, MARGIN_LABELS)} /></Field>
              </Section>
              <Section title="At the top of the first sheet" bodyClass="p-4 space-y-0">
                {HEADER_PARTS.map(k => (
                  <Check key={k} checked={s.header[k]} onChange={v => set('header', { [k]: v })} testid={'layout-header-' + k} label={HEADER_LABELS[k]} />
                ))}
              </Section>
              <Section title="At the foot of every sheet">
                <Check checked={s.footer.numbers} onChange={v => set('footer', { numbers: v })} testid="layout-numbers" label="Page numbers" />
                <Field label="Words of your own (optional)">
                  <input value={s.footer.text} onChange={e => setS(x => ({ ...x, footer: { ...x.footer, text: e.target.value } }))} maxLength={LAYOUT_LIMITS.footer}
                    placeholder="e.g. Confidential: for the management team" className={inputCls} data-testid="layout-footer" />
                </Field>
              </Section>
              <Section title="The table">
                <div>
                  <Check checked={s.style.brand} onChange={v => set('style', { brand: v })} testid="layout-brand" label="Headings in your brand's colour" />
                  <Check checked={s.style.stripes} onChange={v => set('style', { stripes: v })} testid="layout-stripes" label="Every other row shaded" />
                </div>
                <Field label="Rows" group><Segmented value={s.style.density} testid="layout-density" label="Rows" onChange={v => set('style', { density: v })} options={picks(DENSITIES, DENSITY_LABELS)} /></Field>
                <Field label="Figures below zero">
                  <Pick value={s.style.negatives} onChange={v => set('style', { negatives: v })} className="w-full" data-testid="layout-negatives" options={picks(NEGATIVES, NEGATIVE_LABELS)} />
                </Field>
              </Section>
              <Section title="Front page">
                <Check checked={s.front.on} onChange={v => set('front', { on: v })} testid="layout-front" label="A front page with the report's name and period" />
                {s.front.on && (
                  <Field label="A paragraph for it (optional)">
                    <textarea value={s.front.text} onChange={e => setS(x => ({ ...x, front: { ...x.front, text: e.target.value } }))} maxLength={LAYOUT_LIMITS.front} rows={4}
                      className={cn(inputCls, 'h-auto py-2')} data-testid="layout-front-text" />
                  </Field>
                )}
              </Section>
            </fieldset>
            {!locked && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <SaveRow dirty={dirty} mutation={saving} onSave={() => save.mutate()} disabled={!name.trim() || remove.isPending} label="Save the layout" testid="layout-save"
                    refused={!name.trim() ? <span className="text-amber-800">Give it a name to save it</span> : null} />
                  {layout && <ConfirmDelete big label="Delete this layout" confirmLabel="Yes, delete it" message="Reports that use it go back to the usual one." onConfirm={() => remove.mutate()} disabled={save.isPending || remove.isPending} />}
                </div>
                <Problems error={remove.error} title="The layout wasn't deleted" />
              </>
            )}
          </div>

          <Section title="How it prints, with your figures" testid="layout-preview" className="min-w-0 lg:sticky lg:top-0">
            {canManage ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Pick value={previewRef} onChange={setPicked} label="The report to try it on" className="flex-1 min-w-[12rem]" data-testid="layout-preview-report"
                    options={runnable.map(r => ({ value: r.id, label: r.name }))} />
                  <Btn onClick={showPreview} busy={preview.busy} disabled={!previewRef} data-testid="layout-preview-show">
                    {!preview.busy && <Eye className="w-4 h-4" />} {preview.url ? 'Show it again' : 'Show it'}
                  </Btn>
                </div>
                <Problems error={preview.error} title="It can't be shown" />
                {preview.url && preview.of !== JSON.stringify([previewRef, s]) && <p className="text-sm text-amber-800" data-testid="layout-preview-old">You have changed something since: Show it again to see it.</p>}
                {preview.url
                  ? <iframe src={preview.url} title="How the layout prints" data-testid="layout-preview-frame" className="w-full h-[70vh] rounded-lg border bg-white" />
                  : <p className={quiet}>Pick a report and see it as it would print with this layout. Nothing is saved.</p>}
              </>
            ) : <p className={quiet}>Trying a layout out needs Manage on Reports.</p>}
          </Section>
        </div>
      </div>
    </div>
  )
}

function ReportLayouts() {
  const api = useApi()
  const perm = usePermission('reports')
  const q = useLayouts()
  const reportsQ = useQuery({ queryKey: ['reports'], queryFn: () => api.get('/reports'), retry: retryUnlessRefused })
  const reports = useMemo(() => [...(reportsQ.data?.reports || []), ...(reportsQ.data?.starters || [])], [reportsQ.data])
  const [open, setOpen] = useState(null)   // 'new' | layout id
  const [said, setSaid] = useState(null)   // what the last save or delete did, until another layout is opened
  const layouts = q.data?.layouts || []
  const canManage = !!q.data?.can_manage
  const editing = open === 'new' ? null : layouts.find(l => l.id === open)
  useEffect(() => { if (open && open !== 'new' && q.data && !editing) setOpen(null) }, [open, q.data, editing])
  const full = layouts.length >= (q.data?.limit || 20)
  const add = <Btn kind="main" onClick={() => setOpen('new')} disabled={full} data-testid="layout-new"><Plus className="w-4 h-4" /> New layout</Btn>

  if (open && (open === 'new' || editing)) return <Editor key={open} layout={editing} perm={perm} canManage={canManage} reports={reports} onDone={words => { setSaid(words || null); setOpen(null) }} />
  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="report-layouts-page">
      <PageHeader title="Report layouts" says={q.data ? layoutsSentence(layouts) : ' '}>
        <ViewOnly perm={perm} />
        <Link to="/reports" className={btnCls()}><ArrowLeft className="w-4 h-4" /> Reports</Link>
        {canManage && layouts.length > 0 && add}
      </PageHeader>
      <div className={page}>
        <div className="max-w-4xl space-y-4">
          <Problems error={q.error || reportsQ.error} />
          {said && <div role="status"><Note tone="done" testid="layout-said">{said}</Note></div>}
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
          {q.data && !layouts.length && (
            <EmptyPage icon={LayoutTemplate} title="Make printed reports look like yours" testid="layout-none"
              text={'A layout says how reports look on paper and as a PDF: the paper, the heading, the foot, the colours and a front page.' + (canManage ? '' : ' Someone with Manage on Reports can make one.')}>
              {canManage && add}
            </EmptyPage>
          )}
          {layouts.length > 0 && (
            <div className="space-y-2" data-testid="layout-list">
              {layouts.map(l => (
                // kit-ok: the whole row opens the layout
                <button key={l.id} type="button" onClick={() => setOpen(l.id)} data-testid="layout-row" data-id={l.id}
                  className="w-full text-left flex items-center gap-3 min-h-[64px] px-4 py-3 rounded-xl bg-muted touch-manipulation hover:bg-accent">
                  <span className="flex-1 min-w-0">
                    <span className="flex flex-wrap items-center gap-2 text-base font-semibold">
                      {l.name}
                      {l.is_default && <Chip tone="info" testid="layout-is-default">Used for every report</Chip>}
                    </span>
                    <span className={cn('block', quiet)}>{layoutSays(l.words)}</span>
                  </span>
                  <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" />
                </button>
              ))}
            </div>
          )}
          {canManage && full && <p className={quiet}>A group keeps {q.data.limit || 20} layouts at most. Delete one to make another.</p>}
        </div>
      </div>
    </div>
  )
}

export default inRole('reports', 'Reports', ReportLayouts)
