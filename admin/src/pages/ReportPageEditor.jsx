// src/pages/ReportPageEditor.jsx
//
// Making or changing a Page report (docs/REPORTS.md 6, 11): several reports
// in order, with words and page breaks between them, read and printed as one.
// /reports/new-page starts one, /reports/:id/page changes a saved one (its
// owner with Use, or Manage). The rules are shared/reports/page.js; the
// server checks every report on it is one the person can open.
//
// The page holds references, never copies: each report on it runs as the
// person looking at the page, so a page shows nobody more than its reports.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, FileText, Loader2, Plus, Search, SeparatorHorizontal, Type, X } from 'lucide-react'
import { normalisePage, newPage, PAGE_LIMITS, SHOWS, SHOW_LABELS } from '@shared/reports/page.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useVenues } from '@/components/staff/shared'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, EmptyPage, Field, IconBtn, Modal, PageHeader, Section, Segmented, SortableRows, inputCls } from '@/components/kit'
import PeriodPicker from '@/components/reports/PeriodPicker'
import VenuesPicker from '@/components/reports/VenuesPicker'
import { takeOff } from '@/components/reports/builder/once'
import { pageSentence } from '@/components/reports/builderWords'
import { Problems, retryUnlessRefused, reportPath } from '@/components/reports/shared'
import { cn } from '@/lib/utils'

const quiet = 'text-sm text-muted-foreground'
let seq = 0
const freshId = () => 'n' + Date.now().toString(36).slice(-4) + (seq++ % 100)

/** Picking a report for the page: the person's reports and the starters, with a search. */
function ReportPicker({ reports, onPick, onClose }) {
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase()
  const shown = reports.filter(r => !words || r.name.toLowerCase().includes(words))
  return (
    <Modal title="Add a report" onClose={onClose} dirty={false}>
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a report" aria-label="Find a report"
          className={cn(inputCls, 'pl-9')} data-testid="page-pick-search" />
      </label>
      <div className="space-y-2" data-testid="page-pick-list">
        {shown.slice(0, 80).map(r => (
          // kit-ok: the whole row is one tap target
          <button key={r.id} type="button" onClick={() => onPick(r)} disabled={!r.runs} data-testid="page-pick" data-ref={r.id}
            className="w-full text-left min-h-[56px] px-3 py-2 rounded-lg border bg-background hover:bg-accent touch-manipulation disabled:opacity-60">
            <span className="block text-sm font-medium">{r.name}</span>
            <span className={cn('block', quiet)}>
              {r.kind === 'starter' ? 'Comes with Macaroonie' : r.mine ? 'Your own' : 'By ' + (r.owner_email || 'your team')}
              {!r.runs ? '. Your role can\'t open it' : ''}
            </span>
          </button>
        ))}
        {shown.length > 80 && <p className={quiet}>And {shown.length - 80} more: type part of a name to find them.</p>}
        {!shown.length && <p className={quiet}>No report has those words in its name.</p>}
      </div>
    </Modal>
  )
}

function PageEditor({ id }) {
  const editing = !!id
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const { canUse } = usePermission('reports')
  const { data: venues = [] } = useVenues()

  const pageQ = useQuery({ queryKey: ['report', id], queryFn: () => api.get('/reports/' + encodeURIComponent(id)), enabled: editing, retry: retryUnlessRefused })
  const listQ = useQuery({ queryKey: ['reports'], queryFn: () => api.get('/reports'), retry: retryUnlessRefused })
  const reports = useMemo(() => [...(listQ.data?.reports || []).filter(r => r.report_kind !== 'page'), ...(listQ.data?.starters || [])], [listQ.data])
  const nameOf = ref => reports.find(r => r.id === ref)?.name || pageQ.data?.report?.reports?.[ref]?.name || 'A report'

  const [draft, setDraft] = useState(() => (editing ? null : { name: '', description: '', spec: newPage() }))
  const [saved, setSaved] = useState(null)
  useEffect(() => {
    const r = pageQ.data?.report
    if (!editing || !r || draft) return
    const d = { name: r.name, description: r.description || '', spec: normalisePage(r.spec) }
    setDraft(d)
    setSaved(JSON.stringify(d))
  }, [pageQ.data, editing, draft])
  const dirty = !!draft && JSON.stringify(draft) !== (saved ?? JSON.stringify({ name: '', description: '', spec: newPage() }))
  useUnsavedWork(dirty)

  const [picking, setPicking] = useState(false)
  const [state, setState] = useState({ busy: false, error: null })
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  // Why it wasn't saved is said until something is changed.
  useEffect(() => { setState(s => (s.error ? { ...s, error: null } : s)) }, [draft])
  const spec = draft?.spec
  const setSpec = patch => setDraft(d => ({ ...d, spec: { ...d.spec, ...patch } }))
  const setBlock = (bid, patch) => setSpec({ blocks: spec.blocks.map(b => (b.id === bid ? { ...b, ...patch } : b)) })
  const remove = bid => setSpec({ blocks: spec.blocks.filter(b => b.id !== bid) })
  const add = block => setSpec({ blocks: [...spec.blocks, { id: freshId(), ...block }] })
  const reportCount = spec ? spec.blocks.filter(b => b.type === 'report').length : 0
  const full = spec && spec.blocks.length >= PAGE_LIMITS.blocks

  const save = async () => {
    setState({ busy: true, error: null })
    try {
      const body = { name: draft.name.trim(), description: draft.description.trim() || null, spec: normalisePage(draft.spec) }
      const out = editing ? await api.put('/reports/' + encodeURIComponent(id), body) : await api.post('/reports', body)
      qc.setQueryData(['report', out.report.id], { report: out.report })
      qc.invalidateQueries({ queryKey: ['reports'] })
      if (!alive.current) return
      setSaved(JSON.stringify(draft))
      setState({ busy: false, error: null })
      navigate(reportPath(out.report.id), { replace: !editing })
    } catch (error) {
      setState({ busy: false, error })
    }
  }

  if (!canUse) {
    return (
      <div className="flex flex-col h-full overflow-hidden">
        <PageHeader title="A page of reports" />
        <div className="px-4 sm:px-6 pt-1"><div className="max-w-3xl"><Problems error={{ status: 403, message: 'Making a page of reports needs Use on Reports. Ask an owner or admin if you need it.' }} /></div></div>
      </div>
    )
  }

  const missing = !draft ? null : !reportCount ? 'Add a report to save it.' : !draft.name.trim() ? 'Give it a name to save it.' : null
  const addReport = kind => (
    <Btn kind={kind} onClick={() => setPicking(true)} disabled={full || reportCount >= PAGE_LIMITS.reports} data-testid="page-add-report"><Plus className="w-4 h-4" /> Add a report</Btn>
  )
  const one = (label, chosen, own, whole, testid, picker) => (
    <Field label={label} group>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={chosen ? 'page' : 'own'} testid={testid} label={label} onChange={v => (v === 'page' ? whole() : own())}
          options={[{ value: 'own', label: 'Each report\'s own' }, { value: 'page', label: 'The same for all' }]} />
        {chosen && picker}
      </div>
    </Field>
  )

  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="page-editor">
      <PageHeader title={draft?.name.trim() || (editing ? ' ' : 'New page of reports')}
        says={draft ? <>{pageSentence(spec.blocks)} <span data-testid="page-save-state">{dirty ? 'Not saved yet.' : editing ? 'Saved.' : ''}{dirty && missing ? ' ' + missing : ''}</span></> : ' '}>
        <Btn onClick={() => leave(() => navigate(editing ? reportPath(id) : '/reports'))} disabled={state.busy}><ArrowLeft className="w-4 h-4" /> {editing ? 'Back to the page' : 'Reports'}</Btn>
        <Btn kind={reportCount ? 'main' : 'plain'} onClick={save} busy={state.busy} disabled={!draft || !draft.name.trim() || !reportCount || (editing && !dirty)} data-testid="page-save">{editing ? 'Save changes' : 'Save the page'}</Btn>
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        {/* It moves to the page itself once saved: nothing is typed into it meanwhile. */}
        <div className="max-w-4xl space-y-4" {...(state.busy ? { inert: '' } : {})}>
          <Problems error={pageQ.error || listQ.error} title={pageQ.error ? 'The page can\'t be opened' : 'Your reports can\'t be listed'} />
          <Problems error={state.error} title="The page wasn't saved" />
          {!draft && !pageQ.error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
          {draft && (
            <>
              <Section>
                <div className="grid sm:grid-cols-2 gap-4">
                  <Field label="Name">
                    <input value={draft.name} onChange={e => setDraft(d => ({ ...d, name: e.target.value }))} maxLength={120}
                      placeholder="e.g. Monday board pack" className={inputCls} data-testid="page-name" />
                  </Field>
                  <Field label="What it is for (optional)">
                    <input value={draft.description} onChange={e => setDraft(d => ({ ...d, description: e.target.value }))} maxLength={500}
                      className={inputCls} data-testid="page-description" />
                  </Field>
                </div>
              </Section>

              <Section title="What is on it" hint="It reads and prints from the top down. Drag to change the order.">
                {!spec.blocks.length ? (
                  <EmptyPage icon={FileText} title="Nothing on it yet" testid="page-empty" text="Add the first report. More reports, headings and words of your own can follow.">{addReport('main')}</EmptyPage>
                ) : (
                  <>
                    <SortableRows items={spec.blocks} onReorder={ids => setSpec({ blocks: ids.map(x => spec.blocks.find(b => b.id === x)) })}
                      renderItem={b => (
                        <div className="flex items-start gap-2 py-1" data-testid="page-block" data-type={b.type}>
                          <div className="flex-1 min-w-0 space-y-2">
                            {b.type === 'report' && (
                              <>
                                <p className="text-sm font-semibold min-h-[48px] flex items-center">{nameOf(b.ref)}</p>
                                <div className="flex flex-wrap gap-2">
                                  <input value={b.title} onChange={e => setBlock(b.id, { title: e.target.value })} maxLength={PAGE_LIMITS.title} aria-label="Heading"
                                    placeholder="Heading (its own name if empty)" className={cn(inputCls, 'flex-1 min-w-[14rem]')} data-testid="page-block-title" />
                                  <Segmented value={b.show} testid="page-block-show" label="What to show" onChange={v => setBlock(b.id, { show: v })}
                                    options={SHOWS.map(s => ({ value: s, label: SHOW_LABELS[s] }))} />
                                </div>
                              </>
                            )}
                            {b.type === 'text' && (
                              <>
                                <input value={b.title} onChange={e => setBlock(b.id, { title: e.target.value })} maxLength={PAGE_LIMITS.title} aria-label="Heading"
                                  placeholder="Heading (optional)" className={inputCls} data-testid="page-text-title" />
                                <textarea value={b.text} onChange={e => setBlock(b.id, { text: e.target.value })} maxLength={PAGE_LIMITS.text} rows={3} aria-label="Words for the page"
                                  placeholder="Words for the page" className={cn(inputCls, 'h-auto py-2')} data-testid="page-text-words" />
                              </>
                            )}
                            {b.type === 'break' && (
                              <p className={cn(quiet, 'flex items-center gap-2 min-h-[48px]')} data-testid="page-break-row">
                                <SeparatorHorizontal className="w-4 h-4 shrink-0" />
                                {spec.blocks[spec.blocks.length - 1]?.id === b.id
                                  ? 'A new sheet when printed: nothing follows it yet, so it is left off when saved'
                                  : 'What follows starts a new sheet when printed'}
                              </p>
                            )}
                          </div>
                          <IconBtn icon={X} label={'Take ' + (b.type === 'report' ? nameOf(b.ref) : b.type === 'text' ? 'these words' : 'the new sheet') + ' off the page'} onClick={takeOff(() => remove(b.id))} data-testid="page-block-remove" />
                        </div>
                      )} />
                    <div className="flex flex-wrap gap-2">
                      {addReport('plain')}
                      <Btn onClick={() => add({ type: 'text', title: '', text: '' })} disabled={full} data-testid="page-add-text"><Type className="w-4 h-4" /> Add words</Btn>
                      <Btn onClick={() => add({ type: 'break' })} disabled={full} data-testid="page-add-break"><SeparatorHorizontal className="w-4 h-4" /> Start a new sheet</Btn>
                    </div>
                  </>
                )}
                {reportCount >= PAGE_LIMITS.reports && <p className={quiet}>A page takes {PAGE_LIMITS.reports} reports at most.</p>}
              </Section>

              <Section title={venues.length > 1 ? 'Which days and venues' : 'Which days'} hint="The same for all is what the page opens with. Whoever looks at it can pick others.">
                {one('Days', !!spec.period, () => setSpec({ period: null }), () => setSpec({ period: spec.period || { relative: 'last_week' } }), 'page-period-mode',
                  <PeriodPicker value={spec.period} onChange={v => setSpec({ period: v })} />)}
                {venues.length > 1 && one('Venues', spec.venues != null, () => setSpec({ venues: null }), () => setSpec({ venues: spec.venues ?? 'all' }), 'page-venues-mode',
                  <VenuesPicker venues={venues} value={spec.venues} onChange={v => setSpec({ venues: v })} />)}
              </Section>
            </>
          )}
        </div>
      </div>
      {picking && <ReportPicker reports={reports} onClose={() => setPicking(false)}
        onPick={r => { add({ type: 'report', ref: r.id, show: 'both', title: '' }); setPicking(false) }} />}
    </div>
  )
}

// One editor for each page: going from one to another starts afresh.
function ReportPageEditor() {
  const { id } = useParams()
  return <PageEditor key={id || 'new'} id={id} />
}

export default inRole('reports', 'Reports', ReportPageEditor)
