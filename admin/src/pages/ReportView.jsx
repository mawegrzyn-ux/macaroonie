// src/pages/ReportView.jsx
//
// One report (/reports/:id): what it asks for (its period, its venues, any
// filter set to "ask each time"), its result as a table, and its file (CSV
// or Excel). `:id` is a saved report's id or a starter's
// ("starter:till_sales_by_day").
//
// Changing a choice here changes this visit only: the report keeps its own
// usual choices, and nothing is saved. Changing the report itself is the
// builder's job: Edit opens it on a report the person may change, Customise
// starts a new report from a copy of any other.
//
// A row of a summary can be opened up (components/reports/drill.jsx): into
// the same figures by another field, or into the rows behind it. The steps
// taken are kept here for the visit, shown as a trail, and sent with every
// run and file, so what is downloaded is what is on screen.
//
// Print opens the report's print page in a new tab (api reports/export/
// print.js): the report with these choices, the rows opened up and the chart,
// laid out for paper. A new tab can't send the login, so the page is reached
// by a link that works for a few minutes (POST /reports/:id/print-link).
//
// A list's row can open the record itself on its page in the app (the check,
// the order, the booking: docs/REPORTS.md 8, components/reports/open.js).
// The visit (the choices, the rows opened up, where the page and the table
// were scrolled to) is kept on this page's place in the browser's history
// first, so Back (the browser's, or the bar above the record:
// components/reports/FromReport.jsx) comes back to the report as it was left.
//
// More also emails the report: once, now, with the choices picked here, or on
// a schedule (components/reports/ScheduleWindow.jsx; api routes/
// reportSchedules.js). Both need Use on Reports; sending to other people
// needs Manage.
//
// A saved report may be a Page report (several reports on one page:
// components/reports/PageBody.jsx), opened here too: it has Edit (the page
// editor), Print, a PDF and the More a report has, but no run, file or
// schedule of its own. A PDF and a report's layout (how it looks on paper:
// More → Layout) come with phase 4 (docs/REPORTS.md 11, 13).
//
// Every file is behind one button, Download: its window says what each kind is
// for and can keep one on Past runs instead. What went well or wrong with a
// file, a print, a schedule or a copy is said between the bar and the page, so
// it is on screen however far down the report somebody is.
//
// The page is made afresh for each report (`key`, at the foot): the dates,
// venues and rows opened up on one never carry over to the next.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient, keepPreviousData } from '@tanstack/react-query'
import { ChevronLeft, Download, FileText, Pencil, Copy, Share2, Trash2, MoreHorizontal, Type, Printer, History, FileSpreadsheet, Loader2, Rows3, X, CalendarClock, Mail, CalendarDays, LayoutTemplate, Link2 } from 'lucide-react'
import { paramInputs } from '@shared/reports/build.js'
import { normaliseReport, LIMITS } from '@shared/reports/spec.js'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useVenues } from '@/components/staff/shared'
import { inRole } from '@/components/InRole'
import { Ask, Btn, Check, ErrorNote, Field, IconBtn, Modal, Note, PageHeader, Segmented, ViewOnly, btnCls, inputCls } from '@/components/kit'
import ResultCard from '@/components/reports/ResultCard'
import ParamInputs, { showsInputs } from '@/components/reports/ParamInputs'
import { DrillTrail, DrillWindow, drillBody, drillChoices, stepOf } from '@/components/reports/drill'
import { ActionList, ActionRow, StarButton, Problems, retryUnlessRefused, reportPath, editPath, customisePath } from '@/components/reports/shared'
import { ScheduleWindow, SendWindow, whenText } from '@/components/reports/ScheduleWindow'
import PageBody, { pageChoiceOf } from '@/components/reports/PageBody'
import { LayoutPickWindow } from '@/components/reports/LayoutPick'
import { DataLinksWindow } from '@/components/reports/DataLinks'
import { FILES, whoseSentence } from '@/components/reports/reportWords'
import { cn } from '@/lib/utils'

// ── The report's name and what it is for ─────────────────────

function RenameWindow({ report, onSaved, onClose }) {
  const api = useApi()
  const [name, setName] = useState(report.name)
  const [description, setDescription] = useState(report.description || '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const out = await api.put('/reports/' + encodeURIComponent(report.id), { name: name.trim(), description: description.trim() || null })
      onSaved(out.report)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  const dirty = name.trim() !== report.name || description.trim() !== (report.description || '')
  return (
    <Modal title="Name and details" onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" onClick={save} busy={busy} disabled={!name.trim() || !dirty} data-testid="rename-save">Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name" error={!name.trim() && 'Give the report a name.'}>
        <input type="text" value={name} onChange={e => setName(e.target.value)} maxLength={LIMITS.name} disabled={busy} data-testid="rename-name" className={inputCls} />
      </Field>
      <Field label="What the report is for" hint="Shown beside its name on the Reports page and when it is opened.">
        <textarea value={description} onChange={e => setDescription(e.target.value)} rows={4} maxLength={1000} disabled={busy} data-testid="rename-description" className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      <Problems error={error} title="The report wasn't saved" />
    </Modal>
  )
}

// ── Who can open it ──────────────────────────────────────────

function ShareWindow({ report, onSaved, onClose }) {
  const api = useApi()
  const rolesQ = useQuery({ queryKey: ['access-roles'], queryFn: () => api.get('/access/roles') })
  const [shared, setShared] = useState(report.shared || 'private')
  const [roleIds, setRoleIds] = useState(report.shared_role_ids || [])
  const [starter, setStarter] = useState(!!report.is_starter)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const active = (rolesQ.data || []).filter(r => r.is_active !== false)
  const picked = roleIds.filter(id => active.some(r => r.id === id))
  const needsRole = shared === 'roles' && !picked.length
  const was = { shared: report.shared || 'private', starter: !!report.is_starter, roles: report.shared_role_ids || [] }
  const dirty = shared !== was.shared || starter !== was.starter || (shared === 'roles' && [...roleIds].sort().join() !== [...was.roles].sort().join())
  const WHO = [
    { value: 'private', label: report.mine ? 'Only me' : 'Only its maker', hint: 'People with Manage on Reports can open every report too.' },
    { value: 'roles', label: 'Some roles', hint: 'Everyone whose role is ticked here.' },
    { value: 'everyone', label: 'Everyone', hint: 'Everyone whose role has Reports.' },
  ]

  const save = async () => {
    setBusy(true)
    setError(null)
    try {
      const out = await api.patch('/reports/' + encodeURIComponent(report.id) + '/sharing',
        { shared, ...(shared === 'roles' ? { role_ids: picked } : {}), is_starter: starter })
      onSaved(out.report)
    } catch (e) {
      setError(e)
      setBusy(false)
    }
  }
  return (
    <Modal title="Share this report" onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" onClick={save} busy={busy} disabled={!dirty || needsRole} data-testid="share-save">Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field group label="Who can open it" hint={WHO.find(w => w.value === shared)?.hint}>
        <Segmented value={shared} onChange={setShared} disabled={busy} label="Who can open it" options={WHO.map(({ value, label }) => ({ value, label, testid: 'share-choice' }))} />
      </Field>

      {shared === 'roles' && (
        <>
          <ErrorNote error={rolesQ.error} />
          {rolesQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading the roles" />}
          {active.length > 0 && (
            <div className="rounded-xl border divide-y overflow-hidden" data-testid="share-roles">
              {active.map(r => (
                <div key={r.id} data-testid="share-role" data-role-id={r.id}>
                  <Check className="px-4" label={r.label} checked={roleIds.includes(r.id)} disabled={busy}
                    hint={r.permissions?.reports === 'none' && <span className="text-amber-800">This role has no access to Reports yet, so it won't see it.</span>}
                    onChange={on => setRoleIds(ids => (on ? [...ids, r.id] : ids.filter(x => x !== r.id)))} />
                </div>
              ))}
            </div>
          )}
          {needsRole && rolesQ.data && <p className="text-sm text-amber-800" role="status">Tick at least one role.</p>}
        </>
      )}

      <Check checked={starter} onChange={setStarter} disabled={busy} testid="share-starter" label="Offer it to the team as a starter report"
        hint="Everyone with Reports can open it, whatever is picked above, and make their own from it." />
      <p className="text-sm text-muted-foreground">
        Sharing a report shares how it is set up, never figures: each person sees what their own role may see when they open it.
      </p>
      <Problems error={error} title="The sharing wasn't saved" />
    </Modal>
  )
}

// ── Its files: download one now, or keep one for later ───────

const FILE_ICONS = { xlsx: FileSpreadsheet, pdf: FileText, csv: Rows3 }

function DownloadWindow({ title, formats, holds, file, onDownload, keeping, onKeep, onClose }) {
  const kinds = FILES.filter(f => formats.includes(f.format))
  return (
    <Modal title={title} onClose={onClose} dirty={false}>
      <p className="text-sm text-muted-foreground">{holds}</p>
      <ActionList testid="report-download-list">
        {kinds.map(f => (
          <ActionRow key={f.format} icon={FILE_ICONS[f.format]} title={f.label} hint={f.hint} busy={file.busy === f.format} disabled={!!file.busy}
            onClick={() => onDownload(f.format)} data-testid={'report-download-' + f.format} />
        ))}
      </ActionList>
      <Problems error={file.error} title="The file wasn't made" />
      {onKeep && (
        <section className="space-y-2" data-testid="more-keep">
          <h3 className="text-sm font-semibold">Or keep it for later</h3>
          <p className="text-sm text-muted-foreground">Kept on Past runs for 30 days, or 7 if it holds people's details. Only you can download it.</p>
          <div className="flex flex-wrap gap-2">
            {kinds.map(f => (
              <Btn key={f.format} busy={keeping.busy === f.format} disabled={!!keeping.busy} onClick={() => onKeep(f.format)} data-testid={'more-keep-' + f.format}>{f.keep}</Btn>
            ))}
          </div>
          <Problems error={keeping.error} title="The file wasn't kept" />
        </section>
      )}
    </Modal>
  )
}

function ReportView() {
  const { id } = useParams()
  const ref = encodeURIComponent(id)
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const location = useLocation()
  const perm = usePermission('reports')
  const { canUse, canManage, isOwnerOrAdmin } = perm
  const { data: venues = [] } = useVenues()
  // Back from a record a row opened: the visit as it was left (openRecord()).
  const visit = location.state?.visit?.id === id ? location.state.visit : null

  const reportQ = useQuery({ queryKey: ['report', id], queryFn: () => api.get('/reports/' + ref), retry: retryUnlessRefused })
  const report = reportQ.data?.report
  const isPage = report?.report_kind === 'page'
  const spec = useMemo(() => (report?.spec && !isPage ? normaliseReport(report.spec) : null), [report, isPage])
  // A page's period and venues as picked here for the visit (null: the page's own).
  const [choice, setChoice] = useState({ period: null, venues: null })
  const pageAsked = isPage ? pageChoiceOf(report.spec, choice) : null

  // The catalogue says how a filter that asks each time is typed in; a
  // report that only asks for its period and venues doesn't need it.
  const asksValue = !!spec?.params.some(p => p.type === 'value')
  const catQ = useQuery({ queryKey: ['report-catalogue'], queryFn: () => api.get('/reports/catalogue'), enabled: asksValue, staleTime: 5 * 60_000, retry: retryUnlessRefused })
  const inputs = useMemo(() => (spec ? paramInputs(catQ.data || null, spec) : []), [spec, catQ.data])

  // Only what the person changed here; anything else is the report's own.
  const [given, setGiven] = useState(() => (visit?.given && typeof visit.given === 'object' ? visit.given : {}))
  // Where the person has drilled to: each step a tap on the result of the ones before.
  const [steps, setSteps] = useState(() => (Array.isArray(visit?.steps) ? visit.steps : []))
  const [tapped, setTapped] = useState(null)   // a row waiting for what to open it into
  const drill = useMemo(() => drillBody(steps), [steps])
  const fresh = useRef(false)
  const runQ = useQuery({
    queryKey: ['report-run', id, given, drill],
    queryFn: () => api.post('/reports/' + ref + '/run', { params: given, ...(drill.length ? { drill } : {}), ...(fresh.current ? { fresh: true } : {}) }),
    enabled: !!report?.runs && !isPage,
    placeholderData: keepPreviousData,
    retry: false,
    gcTime: 60_000,
  })
  const result = runQ.data
  const meta = result?.meta
  const refresh = () => {
    fresh.current = true
    runQ.refetch().finally(() => { fresh.current = false })
  }

  // One thing a row can open into: a tap goes there. More: the window asks.
  const openInto = (target, choice) => { setSteps(list => [...list, stepOf(target, choice)]); setTapped(null) }
  const onTap = target => {
    if (!target) return
    const choices = drillChoices(result)
    if (choices.length === 1) openInto(target, choices[0])
    else if (choices.length) setTapped(target)
  }
  const backTo = n => { setSteps(list => list.slice(0, n)); setTapped(null) }

  // ── A row that opens its record on its own page ──
  const pageRef = useRef(null)      // the page's scrolling box
  const tableScroll = useRef(null)  // the table's (ResultTable keeps it)
  const openRecord = (row, href) => {
    const path = location.pathname + location.search
    const here = {
      id, given, steps,
      page: pageRef.current?.scrollTop || 0,
      table: tableScroll.current ? { top: tableScroll.current.scrollTop, left: tableScroll.current.scrollLeft } : null,
    }
    // This page's place in the history keeps the visit, so Back returns to it ...
    navigate(path, { replace: true, state: { ...(location.state || {}), visit: here } })
    // ... and the record's page knows where it was opened from (and how far back that is).
    navigate(href, { state: { fromReport: { id, name: report?.name || '', path, idx: window.history.state?.idx, visit: here } } })
  }
  // Back from a record: where the page was scrolled to, once the result is in.
  const restored = useRef(!visit)
  useLayoutEffect(() => {
    if (restored.current || !result || runQ.isPlaceholderData) return
    restored.current = true
    if (pageRef.current) pageRef.current.scrollTop = visit?.page || 0
  })

  const [file, setFile] = useState({ busy: null, error: null })
  const download = async format => {
    setFile({ busy: format, error: null })
    try {
      const body = isPage ? { format, ...pageAsked } : { format, params: given, ...(drill.length ? { drill } : {}) }
      await api.postDownload('/reports/' + ref + '/export', body, 'report.' + format)
      setFile({ busy: null, error: null })
      setWin(w => (w === 'files' ? null : w))
    } catch (error) {
      setFile({ busy: null, error })
    }
  }

  // ── Keep a file: made as the download is, kept on Past runs for its maker ──
  const [keeping, setKeeping] = useState({ busy: null, error: null })
  const [kept, setKept] = useState(null)   // the file just kept
  const keep = async format => {
    setKeeping({ busy: format, error: null })
    try {
      const out = await api.post('/reports/' + ref + '/files', { format, params: given, ...(drill.length ? { drill } : {}) })
      setKeeping({ busy: null, error: null })
      setKept(out.file)
      qc.invalidateQueries({ queryKey: ['report-runs'] })
      setWin(w => (w === 'files' ? null : w))
    } catch (error) {
      setKeeping({ busy: null, error })
    }
  }

  // ── Print: what is on screen, on a page made for paper ──
  const tableShown = useRef(null)   // the table under a chart: showing or not (ResultCard keeps it)
  const seriesOff = useRef([])      // the series switched off in the chart's legend (the chart keeps it)
  const [printing, setPrinting] = useState({ busy: false, error: null })
  const print = async () => {
    // The tab is opened now, while the tap still counts: one opened after the
    // wait is a pop-up most browsers block.
    const tab = window.open('', '_blank')
    setPrinting({ busy: true, error: null })
    try {
      const out = await api.post('/reports/' + ref + '/print-link', isPage ? pageAsked : {
        params: given,
        // The trail's words (a row's name can be long: the page says the start of it).
        ...(drill.length ? { drill, trail: steps.map(s => ({ label: String(s.label ?? '').slice(0, 200), by: String(s.by ?? '').slice(0, 80), ...(s.of ? { of: String(s.of).slice(0, 80) } : {}) })) } : {}),
        ...(tableShown.current == null ? {} : { table: tableShown.current }),
        ...(seriesOff.current?.length ? { hidden: seriesOff.current } : {}),
      })
      const url = out.path + '?print=1'
      if (tab) tab.location.href = url
      else window.location.href = url
      setPrinting({ busy: false, error: null })
    } catch (error) {
      tab?.close()
      setPrinting({ busy: false, error })
    }
  }

  // ── Email it: on a schedule, or now ──
  const [scheduled, setScheduled] = useState(null)   // the schedule just saved

  // ── More: copy, rename, share, delete ──
  // The list this was opened from, as it was left (Reports.jsx).
  const back = '/reports' + (location.state?.list ? '?' + location.state.list : '')
  const [win, setWin] = useState(null)          // 'more' | 'files' | 'rename' | 'share' | 'layout' | 'links' | 'schedule' | 'send'
  const [asking, setAsking] = useState(null)    // delete: { error? } while it asks
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(null)    // { title, error }
  const openWin = name => { setAsking(null); setWin(name) }
  const closeWin = () => {
    openWin(null)
    setKeeping(k => (k.busy ? k : { busy: null, error: null }))
    setFile(f => (f.busy ? f : { busy: null, error: null }))
  }
  // An answer that comes once the person has gone to another page takes them nowhere.
  const here = useRef(false)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const remove = async () => {
    setBusy('delete')
    try {
      await api.delete('/reports/' + ref)
      qc.invalidateQueries({ queryKey: ['reports'] })
      if (here.current) navigate(back)
    } catch (error) {
      setBusy(null)
      setAsking({ error })
    }
  }
  const copy = async () => {
    setBusy('copy')
    setFailed(null)
    try {
      const out = await api.post('/reports/' + ref + '/copy', {})
      qc.setQueryData(['report', out.report.id], { report: out.report })
      qc.invalidateQueries({ queryKey: ['reports'] })
      if (here.current) navigate(reportPath(out.report.id))
    } catch (error) {
      setBusy(null)
      closeWin()
      setFailed({ title: 'The copy wasn\'t made', error })
    }
  }
  const changed = next => {
    qc.setQueryData(['report', id], { report: next })
    qc.invalidateQueries({ queryKey: ['reports'] })
    closeWin()
  }

  const saved = report?.kind === 'saved'
  const canEdit = saved && report.can_edit && canUse
  const canCustomise = !!report?.runs && canUse && !canEdit && !isPage
  const canCopy = saved && report.runs && canUse
  const canShare = saved && report.can_share
  const canDelete = saved && report.can_delete
  const canKeep = !!report?.runs && canUse && !isPage
  // Emailing it, now or on a schedule: Use, as a file is (sending to others
  // needs Manage, which the window works out).
  const canEmail = !!report?.runs && canUse && !isPage
  // PDFs need a browser on the server (can_pdf); a page downloads as a PDF only.
  const formats = isPage ? (report?.can_pdf ? ['pdf'] : []) : report?.can_pdf ? ['csv', 'xlsx', 'pdf'] : ['csv', 'xlsx']
  // How it looks on paper: whoever may change it picks its layout.
  const canLayout = canEdit
  // Data links: owners and admins with Manage on Reports (the API decides again).
  const canLink = !!report?.runs && canManage && isOwnerOrAdmin && !isPage
  const values = Object.fromEntries((spec?.params || []).map(p => [p.key, p.key in given ? given[p.key] : p.default]))
  const set = (key, value) => setGiven(g => ({ ...g, [key]: value }))
  const picked = Object.keys(given).length > 0

  // Pepper's "ask about this page": the report open here, the period the
  // result shows and the venues picked (every venue sends none). The server
  // names the report only when the person may open it.
  const venuesParam = (spec?.params || []).find(p => p.type === 'venues')
  const pickedVenues = venuesParam && Array.isArray(values[venuesParam.key]) ? values[venuesParam.key] : undefined
  usePepperPage({
    report: report ? { id: report.id, from: meta?.period?.from, to: meta?.period?.to, venue_ids: pickedVenues } : undefined,
    label: report?.name,
  })

  // What a file or a print holds: the report as it is on this page.
  const holds = isPage ? 'Every report on the page, for the dates and venues picked on it.'
    : 'As it is on this page: ' + [meta?.period?.text || 'every date', steps.length ? 'opened up at ' + steps[steps.length - 1].label : ''].filter(Boolean).join(', ') + '.'

  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="report-view">
      <div className="shrink-0 flex items-start">
        <Link to={back} aria-label="Back to Reports" title="Back to Reports" data-testid="report-back" className={btnCls('quiet', 'mt-3 ml-2 -mr-3 h-12 w-12 px-0 text-muted-foreground')}>
          <ChevronLeft className="w-6 h-6" />
        </Link>
        <div className="flex-1 min-w-0">
          <PageHeader title={<span data-testid="report-name">{report?.name || (reportQ.isLoading ? 'Opening the report' : 'Report')}</span>}
            says={report && <span data-testid="report-whose">{whoseSentence(report, { canCustomise })}</span>}>
            <ViewOnly perm={perm} level="canUse" />
            {report && <StarButton report={report} onError={error => setFailed(error && { title: 'The star wasn\'t kept', error })} />}
            {canEdit && <Link to={isPage ? '/reports/' + ref + '/page' : editPath(id)} data-testid="report-edit" className={btnCls()} title="Change how this report is made"><Pencil className="w-4 h-4" /> Edit</Link>}
            {canCustomise && <Link to={customisePath(id)} data-testid="report-customise" className={btnCls()} title="Make a report of your own that starts as this one"><Pencil className="w-4 h-4" /> Customise</Link>}
            {report?.runs && (
              <Btn onClick={print} busy={printing.busy} disabled={!isPage && (!result || !!runQ.error || runQ.isPlaceholderData)} data-testid="report-print" title="Open this report as a page to print, as it is shown here" aria-label="Print">
                {!printing.busy && <Printer className="w-4 h-4" />} Print
              </Btn>
            )}
            {report && <Btn onClick={() => openWin('more')} data-testid="report-more"><MoreHorizontal className="w-4 h-4" /> More</Btn>}
            {report?.runs && canUse && formats.length > 0 && (
              <Btn kind="main" onClick={() => openWin('files')} data-testid="report-download"><Download className="w-4 h-4" /> Download</Btn>
            )}
          </PageHeader>
        </div>
      </div>

      {(printing.error || failed || kept || scheduled || (win !== 'files' && (file.error || keeping.error))) && (
        <div className="shrink-0 max-h-[40vh] overflow-y-auto px-4 sm:px-6 pb-3 space-y-2" data-testid="report-news">
          {printing.error && <News tone="late" onClose={() => setPrinting({ busy: false, error: null })}><Problems error={printing.error} title="The print page wasn't made" plain /></News>}
          {win !== 'files' && file.error && <News tone="late" onClose={() => setFile({ busy: null, error: null })}><Problems error={file.error} title="The file wasn't made" plain /></News>}
          {win !== 'files' && keeping.error && <News tone="late" onClose={() => setKeeping({ busy: null, error: null })}><Problems error={keeping.error} title="The file wasn't kept" plain /></News>}
          {failed && <News tone="late" onClose={() => setFailed(null)}><Problems error={failed.error} title={failed.title} plain /></News>}
          {kept && (
            <News tone="done" testid="report-kept" onClose={() => setKept(null)}
              link={<Link to={'/reports/runs?file=' + encodeURIComponent(kept.id)} data-testid="report-kept-open" className={btnCls('plain', 'text-foreground')}><History className="w-4 h-4" /> Open Past runs</Link>}>
              File kept: <span className="font-medium break-all">{kept.name}</span>. It is on Past runs until {new Date(kept.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}{kept.personal ? ' (it holds people\'s details, so 7 days)' : ''}. Only you can download it.
            </News>
          )}
          {scheduled && (
            <News tone="done" testid="report-scheduled" onClose={() => setScheduled(null)}
              link={<Link to={'/reports/schedules?report=' + encodeURIComponent(id)} data-testid="report-scheduled-open" className={btnCls('plain', 'text-foreground')}><CalendarDays className="w-4 h-4" /> Its schedules</Link>}>
              Scheduled: {scheduled.timing_text}.{' '}
              {scheduled.enabled && scheduled.next_run_at
                ? 'Next email ' + whenText(scheduled.next_run_at, scheduled.time_zone) + '.'
                : scheduled.enabled ? '' : 'It is paused, so nothing is sent until it is resumed.'}
            </News>
          )}
        </div>
      )}

      <div ref={pageRef} className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10" data-testid="report-page-scroll">
        <div className="space-y-4">
          <Problems error={reportQ.error} title="This report can't be opened" />
          {reportQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}

          {report?.description && <p className="max-w-4xl text-sm" data-testid="report-about">{report.description}</p>}

          {report && !report.runs && !isPage && (
            <Note testid="report-needs" className="max-w-3xl">
              {report.needs ? 'This report needs ' + report.needs + ', which your role doesn\'t have.' : 'Your role can\'t run this report.'}
              {' '}An owner or admin can give access on the Roles and access page.
            </Note>
          )}

          {report && isPage && <PageBody report={report} choice={choice} onChoice={setChoice} />}

          {report?.runs && !isPage && (
            <>
              {showsInputs(inputs, venues) && (
                <div className="flex flex-wrap items-center gap-2" data-testid="report-choices">
                  <ParamInputs catalogue={catQ.data || null} inputs={inputs} values={values} venues={venues} today={meta?.today} currency={meta?.currency} onChange={set} />
                  {picked && <Btn kind="quiet" onClick={() => setGiven({})} data-testid="report-choices-reset">Back to the report's usual choices</Btn>}
                </div>
              )}

              <DrillTrail steps={steps} onGo={backTo} />

              <Problems error={runQ.error} title={steps.length ? 'That can\'t be shown' : 'This report can\'t be shown'} />

              {runQ.isLoading && !result && <p className="flex items-center gap-2 text-sm text-muted-foreground" data-testid="report-loading"><Loader2 className="w-5 h-5 animate-spin" /> Working it out</p>}

              {result && !runQ.error && (
                <ResultCard result={result} fetching={runQ.isFetching} stale={runQ.isPlaceholderData} onRefresh={refresh} onTap={onTap} tableRef={tableShown} hiddenRef={seriesOff}
                  onOpen={openRecord} startAt={restored.current ? null : visit?.table || null} scrollerRef={tableScroll}
                  more={canUse ? 'Download the file for all of them.' : 'Pick a shorter period to see fewer.'} />
              )}
            </>
          )}
        </div>
      </div>

      {tapped && result && !runQ.isPlaceholderData && (
        <DrillWindow result={result} target={tapped} onPick={choice => openInto(tapped, choice)} onClose={() => setTapped(null)} />
      )}

      {win === 'files' && report && (
        <DownloadWindow title={isPage ? 'Download this page' : 'Download this report'} formats={formats} holds={holds} file={file} onDownload={download} keeping={keeping} onKeep={canKeep ? keep : null} onClose={closeWin} />
      )}
      {win === 'more' && report && (
        <Modal title={report.name} onClose={closeWin} dirty={false}>
          <div className="space-y-5" data-testid="report-more-list">
            {!isPage && (
              <ActionList title="Send it and look back">
                {canEmail && <ActionRow icon={Mail} title="Email it now" hint="Once, with the choices picked here." onClick={() => openWin('send')} data-testid="more-send" />}
                {canEmail && <ActionRow icon={CalendarClock} title="Schedule this report" hint="Emailed by itself every day, on chosen days or every month." onClick={() => openWin('schedule')} data-testid="more-schedule" />}
                <ActionRow icon={CalendarDays} title="Schedules of this report" hint="When it is emailed and who gets it." to={'/reports/schedules?report=' + encodeURIComponent(id)} data-testid="more-schedules" />
                <ActionRow icon={History} title="Past runs of this report" hint="When you ran, downloaded, printed or kept a file of it." to={'/reports/runs?report=' + encodeURIComponent(id)} data-testid="more-runs" />
              </ActionList>
            )}
            {(canEdit || canShare || canCopy || canLayout || canLink) && (
              <ActionList title="Set it up">
                {canEdit && <ActionRow icon={Type} title="Name and details" hint="What it is called and what it is for." onClick={() => openWin('rename')} data-testid="more-rename" />}
                {canShare && (
                  <ActionRow icon={Share2} title="Share" onClick={() => openWin('share')} data-testid="more-share"
                    hint={report.is_starter ? 'Offered to the team as a starter report.'
                      : report.shared === 'everyone' ? 'Everyone with Reports can open it.'
                        : report.shared === 'roles' ? 'Some roles can open it.'
                          : report.mine ? 'Only you can open it.' : 'Not shared.'} />
                )}
                {canCopy && <ActionRow icon={Copy} title="Make a copy" hint="A report of your own, set up the same way." busy={busy === 'copy'} disabled={!!busy} onClick={copy} data-testid="more-copy" />}
                {canLayout && <ActionRow icon={LayoutTemplate} title="How it looks on paper" hint="The layout it prints and makes PDFs with." onClick={() => openWin('layout')} data-testid="more-layout" />}
                {canLink && <ActionRow icon={Link2} title="Data links" hint="An address other apps read its figures from." onClick={() => openWin('links')} data-testid="more-links" />}
              </ActionList>
            )}
            {canDelete && !asking && (
              <ActionList><ActionRow danger icon={Trash2} title="Delete this report" onClick={() => setAsking({})} data-testid="more-delete" /></ActionList>
            )}
            {canDelete && asking && (
              <div data-testid="more-delete-ask">
                <Ask testid="more-delete" title={'Delete “' + report.name + '”?'} text="It goes for everyone it is shared with, and can't be brought back." yes="Yes, delete it" no="Keep it"
                  busy={busy === 'delete'} error={asking.error} onYes={remove} onNo={() => setAsking(null)} />
              </div>
            )}
          </div>
        </Modal>
      )}
      {win === 'links' && report && <DataLinksWindow reportId={id} reportName={report.name} spec={spec} given={given} onClose={closeWin} />}
      {win === 'layout' && report && <LayoutPickWindow report={report} onSaved={changed} onClose={closeWin} />}
      {win === 'rename' && report && <RenameWindow report={report} onSaved={changed} onClose={closeWin} />}
      {win === 'share' && report && <ShareWindow report={report} onSaved={changed} onClose={closeWin} />}
      {win === 'schedule' && report && (
        <ScheduleWindow reportId={id} given={given} onClose={closeWin}
          onSaved={s => { setScheduled(s); closeWin() }} />
      )}
      {win === 'send' && report && <SendWindow reportId={id} given={given} drilled={steps.length > 0} onClose={closeWin} />}
    </div>
  )
}

// What came of something asked for in the bar, over the page until it is closed.
function News({ tone, testid, link, onClose, children }) {
  return (
    <Note tone={tone} testid={testid} className="max-w-4xl py-1 pr-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1" role="status">
        <div className="flex-1 min-w-[12rem] py-1">{children}</div>
        {link}
        <IconBtn icon={X} label="Close this note" onClick={onClose} data-testid={testid && testid + '-close'} />
      </div>
    </Note>
  )
}

/** Another report is another page: nothing picked, opened up or said on the one before stays. */
function OneReport() {
  const { id } = useParams()
  return <ReportView key={id} />
}

export default inRole('reports', 'Reports', OneReport)
