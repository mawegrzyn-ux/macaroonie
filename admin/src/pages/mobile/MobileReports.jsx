// src/pages/mobile/MobileReports.jsx
//
// Reports on a phone (/mobile/reports, docs/REPORTS.md 15): the reports the
// person can run (starred first, then their own and the team's, then the ones
// that come with Macaroonie, a part of the business at a time), found by the
// same words as in the office (findReports()), and one report (/mobile/reports/:ref) with
// its period, chart and table. Read only: building, sharing and schedules
// stay on the office pages. Runs through the same routes as the viewer.

import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Star, Search, ChevronLeft, Loader2 } from 'lucide-react'
import { normaliseReport } from '@shared/reports/spec.js'
import { useApi } from '@/lib/api'
import { inputCls } from '@/components/kit'
import { cn } from '@/lib/utils'
import PeriodPicker from '@/components/reports/PeriodPicker'
import { areasShown, findReports, foundSentence } from '@/components/reports/reportWords'
import { Problems, retryUnlessRefused } from '@/components/reports/shared'
import { ReportPeek, useRunnableReports } from '@/components/reports/ReportWidget'
import { standardHref } from '@/lib/hosts'

const rowCls = 'flex items-center gap-3 min-h-[56px] px-3 py-2 rounded-lg border bg-background touch-manipulation hover:bg-muted'

function Row({ r }) {
  return (
    <li>
      <Link to={'/mobile/reports/' + encodeURIComponent(r.id)} className={rowCls} data-testid="m-report-row" data-id={r.id}>
        {r.starred && <Star className="w-4 h-4 text-amber-500 shrink-0" fill="currentColor" />}
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium break-words">{r.name}</span>
          {r.description && <span className="text-xs text-muted-foreground line-clamp-2">{r.description}</span>}
        </span>
        <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
      </Link>
    </li>
  )
}

function Group({ title, list, testid, area }) {
  if (!list.length) return null
  return (
    <section className="space-y-2" data-testid={testid} data-area={area}>
      {title && <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{title}</h2>}
      <ul className="space-y-2">{list.map(r => <Row key={r.id} r={r} />)}</ul>
    </section>
  )
}

export function MobileReportList() {
  const { data, list, isLoading, error } = useRunnableReports()
  const [q, setQ] = useState('')
  const areas = data?.areas
  const found = useMemo(() => (q.trim() ? findReports(list, q, Object.fromEntries((areas || []).map(a => [a.key, a.label]))) : null), [list, q, areas])
  const starters = list.filter(r => !r.starred && r.kind === 'starter')
  return (
    <div className="p-4 space-y-4" data-testid="m-reports">
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input type="search" value={q} onChange={e => setQ(e.target.value)} placeholder="Find a report" aria-label="Find a report" data-testid="m-reports-search"
          className={cn(inputCls, 'h-12 pl-9')} />
      </label>
      <Problems error={error} title="Reports can't be shown" />
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {data && found && <p className="text-sm text-muted-foreground" role="status" data-testid={found.found.length ? 'm-reports-found' : 'm-reports-none'}>{foundSentence(found, q)}</p>}
      {data && !found && !list.length && <p className="text-sm text-muted-foreground" data-testid="m-reports-none">No report is open to your role yet.</p>}
      {found ? <Group list={found.found} testid="m-reports-results" /> : (
        <>
          <Group title="Starred" list={list.filter(r => r.starred)} testid="m-reports-starred" />
          <Group title="Your reports and your team's" list={list.filter(r => !r.starred && r.kind !== 'starter')} testid="m-reports-own" />
          <div className="space-y-4" data-testid="m-reports-starters">
            {areasShown(areas, starters).map(a => <Group key={a.key} title={a.label} area={a.key} list={starters.filter(r => r.area === a.key)} testid="m-reports-area" />)}
          </div>
        </>
      )}
      <p className="text-xs text-muted-foreground">Build, share and schedule reports on the office pages.</p>
    </div>
  )
}

export function MobileReport() {
  const { ref } = useParams()
  const api = useApi()
  const reportQ = useQuery({ queryKey: ['report', ref], queryFn: () => api.get('/reports/' + encodeURIComponent(ref)), retry: retryUnlessRefused })
  const report = reportQ.data?.report
  const spec = useMemo(() => (report?.spec && report.report_kind !== 'page' ? normaliseReport(report.spec) : null), [report])
  const periodParam = spec?.params.find(p => p.type === 'period') || null
  const [period, setPeriod] = useState(null)
  const params = periodParam && period ? { [periodParam.key]: period } : {}
  return (
    <div className="p-4 space-y-3" data-testid="m-report">
      <Link to="/mobile/reports" className="inline-flex items-center gap-1 h-12 -ml-2 px-2 rounded-lg text-sm text-muted-foreground hover:bg-muted touch-manipulation" data-testid="m-report-back">
        <ChevronLeft className="w-4 h-4" /> Reports
      </Link>
      <h1 className="text-base font-semibold break-words" data-testid="m-report-name">{report?.name || (reportQ.isLoading ? 'Loading…' : 'Report')}</h1>
      <Problems error={reportQ.error} title="This report can't be opened" />
      {report && !report.runs && <p className="text-sm text-amber-900" data-testid="m-report-needs">{report.needs ? 'This report needs ' + report.needs + ', which your role doesn\'t have.' : 'Your role can\'t run this report.'}</p>}
      {report?.report_kind === 'page' && <p className="text-sm text-muted-foreground">This is a page of several reports. <a href={standardHref('/reports/' + ref) || '/reports/' + ref} className="inline-flex items-center min-h-[48px] font-medium text-primary underline touch-manipulation">Open it in the office</a></p>}
      {spec && report.runs && (
        <>
          {periodParam && (
            <PeriodPicker value={period ?? periodParam.default} onChange={setPeriod} label={periodParam.label || 'Period'} />
          )}
          <ReportPeek reportRef={ref} params={params} linkTo={false} />
        </>
      )}
    </div>
  )
}
