// src/pages/ReportRuns.jsx
//
// Past runs (/reports/runs): the reports the person ran on screen,
// downloaded, printed, kept a file of or emailed, and what their schedules
// sent, newest first, with the files they kept (api src/reports/runs.js,
// GET /reports/runs). Someone with Manage on Reports can switch to everyone's
// runs. An email's record holds how many it went to and how it went, with
// the addresses masked: never who got it in full.
//
// A kept file (Keep a file on a report's page, or Pepper's export_report)
// is downloaded here, and only by the person who made it: someone else's
// file is listed without a way to download it. The maker can take a file off
// before its time. Files are kept 30 days, 7 if they hold people's details.
//
// The page reads its choices from the address, so a link can open it on one
// report's runs (?report=<id>), on one schedule's (?schedule=<id>, from the
// Schedules page), on one kept file (?file=<id>, the link Pepper gives), on
// kept files only (?files=1) or on everyone's (?scope=all). The page's words
// are components/reports/scheduleWords.js.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Download, FileSpreadsheet, History, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { Btn, Chip, ConfirmDelete, EmptyPage, PageHeader, Segmented, btnCls } from '@/components/kit'
import { Problems, reportPath, retryUnlessRefused } from '@/components/reports/shared'
import { choicesText, fileSays, runFacts, runsSentence, sentHead, whatText } from '@/components/reports/scheduleWords'
import { cn } from '@/lib/utils'

const PAGE = 50
const quiet = 'text-sm text-muted-foreground'
const SENDS = new Set(['scheduled', 'skipped', 'emailed'])
const link = 'inline-block py-3.5 -my-3.5 font-medium underline underline-offset-2 hover:text-primary'

const when = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })
const atText = v => { try { return when.format(new Date(v)) } catch { return '' } }
const dayText = v => { try { return day.format(new Date(v)) } catch { return '' } }

const plural = (n, one, many) => (n === 1 ? '1 ' + one : Number(n).toLocaleString('en-GB') + ' ' + many)
const ATTACH = { csv: 'a CSV file', xlsx: 'an Excel file', pdf: 'a PDF' }

// A kept file: its name and what it holds, and Download / Remove for its maker.
function FileBlock({ file, onDownload, onRemove, busy }) {
  const gone = file.removed
  return (
    <div className="mt-3 rounded-lg border bg-background px-3 py-2" data-testid="run-file" data-id={file.id} data-removed={gone ? '1' : '0'}>
      <div className="flex flex-wrap items-center gap-2">
        <FileSpreadsheet className="w-5 h-5 text-muted-foreground shrink-0" />
        <span className={cn('text-sm font-medium break-all flex-1 min-w-[10rem]', gone && 'text-muted-foreground')} data-testid="run-file-name">{file.name}</span>
        {file.mine && !gone && (
          <>
            <Btn onClick={onDownload} disabled={!!busy} busy={busy === 'download'} data-testid="run-file-download">{busy !== 'download' && <Download className="w-4 h-4" />} Download</Btn>
            <ConfirmDelete big label="Remove this file" confirmLabel="Yes, remove it" disabled={!!busy} onConfirm={onRemove} />
          </>
        )}
      </div>
      <p className={cn('mt-1', quiet)} data-testid="run-file-about">{fileSays(file, dayText)}</p>
      {file.personal && !gone && <p className={cn('mt-1', quiet)} data-testid="run-file-personal">It holds people&apos;s details, so it is kept 7 days.</p>}
      {file.truncated && <p className="mt-1 text-sm text-amber-800" data-testid="run-file-cut">The report had more rows than one file holds: the file has the first of them.</p>}
      {!file.mine && !gone && <p className={cn('mt-1', quiet)} data-testid="run-file-theirs">Only {file.by || 'the person who made it'} can download it.</p>}
    </div>
  )
}

// What an email carried and how it went: how many it went to, the addresses
// masked as the record keeps them (never who got it in full), who it failed
// for, and the notes the send made.
function SentBlock({ r }) {
  const d = r.sent
  const { status, head } = sentHead(r)
  const carried = status === 'not_met' || d.not_run ? null : [
    d.in_message ? 'the report in the email' : null,
    ATTACH[d.attach] || null,
  ].filter(Boolean)
  const more = d.to - d.to_hint.length
  const wrong = status === 'failed' || status === 'not_run'
  return (
    <div className="mt-2 space-y-1" data-testid="run-sent" data-status={status}>
      <p className={cn('text-sm', wrong && 'text-red-700')} data-testid="run-sent-head">{head}</p>
      {d.forced && <p className={quiet} data-testid="run-sent-forced">Sent with Send now, whatever its condition says.</p>}
      {carried?.length > 0 && <p className={quiet} data-testid="run-sent-carried">It carried {carried.join(' and ')}{d.kept ? ', and the file was kept for you below' : ''}.</p>}
      {status !== 'not_met' && d.to_hint.length > 0 && (
        <p className={cn(quiet, 'break-words')} data-testid="run-sent-to">
          To {d.to_hint.join(', ')}{more > 0 ? ' and ' + more + ' more' : ''}
          {d.outside > 0 ? ' (' + plural(d.outside, 'address', 'addresses') + ' outside the team)' : ''}
        </p>
      )}
      {d.failed > 0 && (
        <p className="text-sm text-red-700 break-words" data-testid="run-sent-failed">
          It didn&apos;t reach {d.failed_to.length ? d.failed_to.join(', ') : plural(d.failed, 'address', 'addresses')}
          {d.failed > d.failed_to.length && d.failed_to.length ? ' and ' + (d.failed - d.failed_to.length) + ' more' : ''}.
        </p>
      )}
      {d.notes.length > 0 && (
        <ul className={cn(quiet, 'list-disc pl-5 space-y-0.5')} data-testid="run-sent-notes">
          {d.notes.map((n, i) => <li key={i}>{n}</li>)}
        </ul>
      )}
    </div>
  )
}

function RunRow({ r, everyone, bySchedule }) {
  const api = useApi()
  const qc = useQueryClient()
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(null)   // { error, title }
  const act = async (what, fn) => {
    setBusy(what)
    setFailed(null)
    try {
      await fn()
      qc.invalidateQueries({ queryKey: ['report-runs'] })
    } catch (error) {
      setFailed({ error, title: what === 'remove' ? 'The file wasn\'t removed' : 'The file can\'t be downloaded' })
    }
    setBusy(null)
  }
  const download = () => act('download', () => api.download('/reports/files/' + encodeURIComponent(r.file.id), r.file.name))
  const remove = () => act('remove', () => api.delete('/reports/files/' + encodeURIComponent(r.file.id)))
  const facts = runFacts(r)
  const by = r.schedule?.name ? '\u201c' + r.schedule.name + '\u201d' : 'of this report'
  return (
    <li className="rounded-xl bg-muted p-4" data-testid="run-row" data-id={r.id} data-what={r.what}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-base font-semibold break-words" data-testid="run-report">
          {r.report?.open && r.report.ref ? <Link to={reportPath(r.report.ref)} className={link}>{r.report.name || 'Not named'}</Link> : r.report?.name || 'Not named'}
        </span>
        {r.via === 'pepper' && <Chip tone="info" testid="run-pepper">By Pepper</Chip>}
        {r.error && <Chip tone="late" testid="run-failed">{SENDS.has(r.what) ? 'Not sent' : 'It failed'}</Chip>}
      </div>
      <p className="mt-1 text-sm">
        <span className="font-medium" data-testid="run-what">{whatText(r)}</span>
        {everyone && <span data-testid="run-who"> by {r.person?.mine ? 'you' : (r.person?.email || 'someone')}</span>}
        <span>, </span>
        <span data-testid="run-at">{atText(r.at)}</span>.
      </p>
      {r.schedule && (
        <p className={cn('mt-1', quiet)} data-testid="run-schedule">
          By the schedule{' '}
          {bySchedule ? <span className="font-medium">{by}</span>
            : <Link to={'/reports/runs?schedule=' + encodeURIComponent(r.schedule.id)} data-testid="run-schedule-link" className={link}>{by}</Link>}
        </p>
      )}
      {(r.choices?.length > 0 || facts) && (
        <p className={cn('mt-1', quiet)}>
          {r.choices?.length > 0 && <span data-testid="run-choices">{choicesText(r.choices)} </span>}
          {facts && <span data-testid="run-facts">{facts}</span>}
        </p>
      )}
      {r.sent && SENDS.has(r.what) && <SentBlock r={r} />}
      {r.error && <p className="mt-2 text-sm text-red-700" data-testid="run-error">Why: {r.error}</p>}
      {r.file && <FileBlock file={r.file} busy={busy} onDownload={download} onRemove={remove} />}
      <Problems error={failed?.error} title={failed?.title} className="mt-2" />
    </li>
  )
}

function ReportRuns() {
  const api = useApi()
  const { canManage } = usePermission('reports')
  const [search, setSearch] = useSearchParams()
  const report = search.get('report') || ''
  const schedule = search.get('schedule') || ''
  const file = search.get('file') || ''
  const filesOnly = search.get('files') === '1'
  // Everyone's runs need Manage: a link to them opens on the person's own otherwise.
  const everyone = search.get('scope') === 'all' && canManage
  const change = patch => {
    const next = new URLSearchParams(search)
    for (const [k, v] of Object.entries(patch)) {
      if (v == null || v === '' || v === false) next.delete(k)
      else next.set(k, v === true ? '1' : String(v))
    }
    setSearch(next, { replace: true })
  }

  const query = useMemo(() => {
    const q = new URLSearchParams({ limit: String(PAGE) })
    if (everyone) q.set('scope', 'all')
    if (report) q.set('report', report)
    if (schedule) q.set('schedule', schedule)
    if (file) q.set('file', file)
    if (filesOnly) q.set('files', '1')
    return q.toString()
  }, [everyone, report, schedule, file, filesOnly])

  const runsQ = useInfiniteQuery({
    queryKey: ['report-runs', query],
    queryFn: ({ pageParam }) => api.get('/reports/runs?' + query + (pageParam ? '&before=' + encodeURIComponent(pageParam) : '')),
    initialPageParam: null,
    getNextPageParam: last => last.next || undefined,
    retry: retryUnlessRefused,
    staleTime: 0,
  })
  const runs = useMemo(() => runsQ.data?.pages.flatMap(p => p.runs) ?? [], [runsQ.data])

  // The report these runs are of, for its name (the report page's own query, so
  // it is there already when the person comes from it).
  const reportQ = useQuery({
    queryKey: ['report', report],
    queryFn: () => api.get('/reports/' + encodeURIComponent(report)),
    enabled: !!report,
    retry: retryUnlessRefused,
  })
  const reportName = reportQ.data?.report?.name || runs.find(r => r.report?.name)?.report.name || null
  // The schedule these runs are of, for its name: the schedule itself, else
  // the name its runs carry (a schedule someone else made can't be read).
  const scheduleQ = useQuery({
    queryKey: ['report-schedule', schedule],
    queryFn: () => api.get('/reports/schedules/' + encodeURIComponent(schedule)),
    enabled: !!schedule,
    retry: false,
    staleTime: 0,
  })
  const scheduleName = scheduleQ.data?.schedule?.name || runs.find(r => r.schedule?.name)?.schedule.name || null

  const narrowed = !!(report || file || schedule)
  return (
    <div className="flex flex-col h-full overflow-hidden" data-testid="report-runs-page">
      <PageHeader title="Past runs" says={<span data-testid="report-runs-about">{runsQ.data ? runsSentence(runs, { everyone, filesOnly, more: runsQ.hasNextPage }) : ' '}</span>}>
        <Link to="/reports" data-testid="report-runs-back" className={btnCls()}><ArrowLeft className="w-4 h-4" /> Reports</Link>
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            {canManage && (
              <Segmented value={everyone ? 'all' : 'mine'} onChange={v => change({ scope: v === 'all' ? 'all' : null })} label="Whose runs"
                options={[{ value: 'mine', label: 'Mine', testid: 'runs-mine' }, { value: 'all', label: 'Everyone\'s', testid: 'runs-everyone' }]} />
            )}
            <Segmented value={filesOnly ? 'files' : 'every'} onChange={v => change({ files: v === 'files' ? true : null })} label="Which runs"
              options={[{ value: 'every', label: 'Every run', testid: 'runs-all' }, { value: 'files', label: 'Kept files', testid: 'runs-files' }]} />
          </div>
          <p className={quiet}>
            A kept file is here for 30 days, 7 if it holds people&apos;s details, and only the person who kept it can download it.
          </p>

          {narrowed && (
            <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="runs-narrowed">
              <span>
                {file ? 'Only one kept file' : schedule ? 'Only the schedule ' : 'Only '}
                {!file && <span className="font-semibold">{schedule ? (scheduleName || 'you picked') : (reportName || 'one report')}</span>}
                {file && reportName ? <> of <span className="font-semibold">{reportName}</span></> : ''}.
              </span>
              {schedule && <Link to="/reports/schedules" data-testid="runs-schedules-link" className={btnCls('quiet')}>See the schedules</Link>}
              <Btn kind="quiet" onClick={() => change({ report: null, file: null, schedule: null })} data-testid="runs-show-all">{schedule ? 'Show every run' : 'Show every report'}</Btn>
            </div>
          )}

          <Problems error={runsQ.error} title="Past runs can't be shown" />
          {runsQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" data-testid="runs-loading" />}

          {runsQ.data && !runs.length && (
            <EmptyPage icon={History} testid="runs-none"
              title={file ? 'That file isn\'t here' : filesOnly ? 'No kept files yet' : 'Nothing has been run yet'}
              text={file ? 'It isn\'t one of yours, or it was never kept.'
                : filesOnly ? 'Open a report, tap Download and keep a file there. It is here to download later, on any device.'
                  : schedule ? 'This schedule hasn\'t sent anything yet.'
                    : 'Reports you open, download, print or email are listed here, with the files you keep.'}>
              {!file && !schedule && <Link to="/reports" className={btnCls('main')}>Open a report</Link>}
            </EmptyPage>
          )}

          {runs.length > 0 && (
            <ul className="space-y-3" data-testid="runs-list">
              {runs.map(r => <RunRow key={r.id} r={r} everyone={everyone} bySchedule={!!schedule} />)}
            </ul>
          )}

          {runsQ.hasNextPage && (
            <Btn onClick={() => runsQ.fetchNextPage()} busy={runsQ.isFetchingNextPage} data-testid="runs-more">Show older runs</Btn>
          )}
        </div>
      </div>
    </div>
  )
}

export default inRole('reports', 'Reports', ReportRuns)
