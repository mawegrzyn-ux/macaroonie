// src/components/testing/RunView.jsx
//
// One run, at /testing/runs/:id (docs/TESTING.md, wave 1): how it started,
// its branch, commit and pull request, its status as a word, its duration and
// one-line result, its jobs and their steps, the end of a job's log when asked
// for (read from GitHub then, shown as plain text), the results its tool wrote
// (the simulator's scenarios), and links to GitHub. A run from a fork shows
// only what is counted. Asked again every 15 seconds while it runs.
// GET /api/platform/testing/runs/:id and /runs/:id/log?job=.

import { useState } from 'react'
import { useParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw, CircleAlert, ChevronDown, ChevronRight, FileText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BackLink } from './parts'
import { StatusBadge, GitHubLink, WatchNotice } from './runParts'
import { STATUS, stepStatus, triggerWord, runTitle, duration } from './runWords'
import { clock, short, plural } from './words'

const UNFINISHED = ['queued', 'waiting', 'running']
const secondsBetween = (a, b) => (a && b ? Math.max(0, Math.round((new Date(b) - new Date(a)) / 1000)) : null)

function Fact({ label, children }) {
  return <><dt className="text-muted-foreground">{label}</dt><dd className="min-w-0 break-words">{children}</dd></>
}

function JobLog({ runId, job }) {
  const api = useApi()
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['testing-run-log', runId, job.id],
    queryFn: () => api.get('/platform/testing/runs/' + runId + '/log?job=' + job.id),
    staleTime: 60_000,
    retry: false,
  })
  if (isFetching && !data) return <div className="flex items-center gap-2 text-sm text-muted-foreground py-2"><Loader2 className="w-4 h-4 animate-spin" /> Reading the log from GitHub</div>
  if (error && !data) {
    return (
      <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 flex flex-wrap items-center gap-2" role="alert" data-testid={'job-log-error-' + job.id}>
        <span className="flex-1 min-w-0">{error.message}</span>
        <button type="button" onClick={() => refetch()} className="min-h-[48px] px-3 rounded-md border bg-background text-sm touch-manipulation inline-flex items-center gap-1">
          <RefreshCw className="w-4 h-4" /> Try again
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-1" data-testid={'job-log-' + job.id}>
      <p className="text-xs text-muted-foreground">
        {data.partial ? 'The last 256 KB of the log, as GitHub has it now.' : 'The whole log, as GitHub has it now.'}
      </p>
      <pre className="max-h-[60vh] overflow-auto rounded-md border bg-muted/30 p-3 text-xs leading-relaxed whitespace-pre-wrap break-all font-mono">{data.text || '(empty)'}</pre>
    </div>
  )
}

function Job({ runId, job, canLog }) {
  const st = stepStatus(job)
  const [open, setOpen] = useState(st === 'failed' || st === 'timed_out' || st === 'running')
  const [log, setLog] = useState(false)
  const took = secondsBetween(job.started_at, job.completed_at)
  return (
    <li className="px-5 py-3 space-y-2" data-testid={'job-' + job.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
          className="flex-1 min-w-[220px] flex items-center gap-2 min-h-[48px] text-left touch-manipulation">
          {open ? <ChevronDown className="w-4 h-4 shrink-0" aria-hidden="true" /> : <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />}
          <StatusBadge status={st} size="sm" />
          <span className="text-sm font-medium min-w-0 break-words">{job.name}</span>
          {took != null && <span className="text-xs text-muted-foreground whitespace-nowrap">{duration(took)}</span>}
        </button>
        {canLog && (
          <button type="button" onClick={() => setLog(l => !l)} aria-pressed={log} data-testid={'job-log-button-' + job.id}
            className="min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation">
            <FileText className="w-4 h-4" aria-hidden="true" /> {log ? 'Hide the log' : 'Show the end of its log'}
          </button>
        )}
        <GitHubLink href={job.html}>On GitHub</GitHubLink>
      </div>
      {open && (
        job.steps?.length ? (
          <ol className="ml-6 space-y-1" data-testid={'job-steps-' + job.id}>
            {job.steps.map(s => {
              const ss = stepStatus(s)
              const t = secondsBetween(s.started_at, s.completed_at)
              return (
                <li key={s.number} className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="w-6 text-right text-xs text-muted-foreground">{s.number}</span>
                  <StatusBadge status={ss} size="sm" />
                  <span className={cn('min-w-0 break-words', ss === 'failed' || ss === 'timed_out' ? 'font-medium' : '')}>{s.name}</span>
                  {t != null && t > 0 && <span className="text-xs text-muted-foreground">{duration(t)}</span>}
                </li>
              )
            })}
          </ol>
        ) : <p className="ml-6 text-sm text-muted-foreground">No steps yet.</p>
      )}
      {log && <JobLog runId={runId} job={job} />}
    </li>
  )
}

function SimResults({ result }) {
  const scenarios = result.scenarios || []
  return (
    <section className="border rounded-xl overflow-hidden bg-background" data-testid="run-sim-results">
      <div className="px-5 py-3 section-head"><h2 className="text-sm font-semibold">The simulator&apos;s scenarios</h2></div>
      {result.error && <p className="px-5 pt-3 text-sm text-red-700">{result.error}</p>}
      {scenarios.length === 0 ? <p className="px-5 py-4 text-sm text-muted-foreground">No scenario wrote a report.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-xs text-muted-foreground text-left">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Scenario</th>
                <th className="px-3 py-2 font-medium">Result</th>
                <th className="px-3 py-2 font-medium">Checks</th>
                <th className="px-3 py-2 font-medium">Mismatches</th>
                <th className="px-3 py-2 font-medium">p95</th>
                <th className="px-5 py-2 font-medium">Seed</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {scenarios.map(s => {
                const passedChecks = (s.checks || []).filter(c => c.ok).length
                return (
                  <tr key={s.name} className="align-top">
                    <td className="px-5 py-2">
                      <div className="font-medium">{s.name}</div>
                      {s.scenario && s.scenario !== s.name && <div className="text-xs text-muted-foreground">{s.scenario}</div>}
                      {s.error && <div className="text-xs text-red-700">Could not run: {s.error}</div>}
                      {s.failed?.length > 0 && <div className="text-xs text-red-700">Failed: {s.failed.join(', ')}</div>}
                      {s.mismatches?.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
                          {s.mismatches.map((m, i) => (
                            <li key={i}>{[m.check, m.what].filter(Boolean).join(': ')}{m.expected != null || m.actual != null ? ' (expected ' + (m.expected ?? '-') + ', got ' + (m.actual ?? '-') + ')' : ''}</li>
                          ))}
                          {s.mismatches_total > s.mismatches.length && <li>and {plural(s.mismatches_total - s.mismatches.length, 'more')}</li>}
                        </ul>
                      )}
                    </td>
                    <td className="px-3 py-2"><StatusBadge status={s.ok ? 'passed' : 'failed'} size="sm" /></td>
                    <td className="px-3 py-2 whitespace-nowrap">{s.checks?.length ? passedChecks + ' of ' + s.checks.length + ' passed' : 'None'}</td>
                    <td className="px-3 py-2">{s.mismatches_total || 0}</td>
                    <td className="px-3 py-2 whitespace-nowrap">{s.p95_ms != null ? s.p95_ms + ' ms' : ''}</td>
                    <td className="px-5 py-2 font-mono">{s.seed || ''}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  )
}

export default function RunView() {
  const api = useApi()
  const { id } = useParams()
  const { data, error, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['testing-run', id],
    queryFn: () => api.get('/platform/testing/runs/' + encodeURIComponent(id)),
    refetchInterval: q => (UNFINISHED.includes(q.state.data?.run?.status) ? 15_000 : false),
  })

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (error && !data) {
    return (
      <div className="space-y-3">
        <BackLink to="/testing/runs">All runs</BackLink>
        <div className="border rounded-xl bg-background px-5 py-4 flex flex-wrap items-center gap-3" role="alert">
          <p className="flex-1 min-w-0 text-sm text-red-700">This run could not be loaded: {error.message}</p>
          <button type="button" onClick={() => refetch()} disabled={isFetching}
            className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation disabled:opacity-50">
            <RefreshCw className={'w-4 h-4' + (isFetching ? ' animate-spin' : '')} /> Try again
          </button>
        </div>
      </div>
    )
  }

  const r = data.run
  const unfinished = UNFINISHED.includes(r.status)
  const canLog = !r.fork && !!data.watch?.key_saved
  return (
    <div className="space-y-4" data-testid="run-view">
      <BackLink to="/testing/runs">All runs</BackLink>
      <WatchNotice watch={data.watch} compact />

      <section className="border rounded-xl overflow-hidden bg-background" data-testid="run-facts">
        <div className="px-5 py-3 section-head flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{r.tool_name}{r.run_number ? ': run ' + r.run_number : ''}{r.gh_attempt > 1 ? ', attempt ' + r.gh_attempt : ''}</h2>
          <StatusBadge status={r.status} stuck={r.stuck} testid="run-status" />
        </div>
        <div className="px-5 py-4 space-y-3">
          <p className="font-medium break-words" data-testid="run-title">{runTitle(r)}</p>
          {r.fork && (
            <div className="rounded-md border border-slate-300 bg-slate-50 px-3 py-2 text-sm text-slate-700 flex items-start gap-2" data-testid="run-fork">
              <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>A run from a fork: counted only. Its branch, title, who started it, its jobs, log and result are never read here, and it is never mailed about.</span>
            </div>
          )}
          {r.stuck && (
            <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 flex items-start gap-2" role="status">
              <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>Not finished after its tool&apos;s time limit, so it looks stuck. Platform admins were mailed about it once. GitHub stops a job at its own time limit; cancel it on GitHub to stop it sooner.</span>
            </div>
          )}
          <dl className="grid grid-cols-1 sm:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
            <Fact label="Status">{STATUS[r.status]?.means || r.status}{r.waiting_reason ? '. ' + r.waiting_reason : ''}</Fact>
            {(r.result_line || r.error || unfinished) && (
              <Fact label={unfinished ? 'Progress' : 'Result'}>
                <span data-testid="run-result-line">
                  {unfinished
                    ? (r.progress?.jobs_total ? r.progress.jobs_done + ' of ' + plural(r.progress.jobs_total, 'job') + ' done' + (r.progress.step ? '. Now: ' + r.progress.step : '') : 'Not started yet')
                    : r.result_line}
                </span>
                {r.error && <span className="block text-red-700">{r.error}</span>}
              </Fact>
            )}
            {!r.fork && <Fact label="How it started">{triggerWord(r.trigger)}{r.actor ? ', by ' + r.actor : ''}</Fact>}
            {r.ref && <Fact label="Branch"><span className="font-mono text-xs break-all">{r.ref}</span></Fact>}
            {r.sha && (
              <Fact label="Commit">
                {r.links?.commit ? <GitHubLink href={r.links.commit} className="font-mono">{short(r.sha)}</GitHubLink> : <span className="font-mono text-xs">{short(r.sha)}</span>}
              </Fact>
            )}
            {r.pr_number && <Fact label="Pull request"><GitHubLink href={r.links?.pr}>Pull request {r.pr_number}</GitHubLink></Fact>}
            <Fact label="Started on GitHub">{clock(r.created_at)}</Fact>
            {r.finished_at && <Fact label="Finished">{clock(r.finished_at)}</Fact>}
            {r.duration_s != null && <Fact label={unfinished ? 'Running for' : 'Took'}>{duration(r.duration_s)}</Fact>}
          </dl>
          <div className="flex flex-wrap gap-x-5 border-t pt-1">
            <GitHubLink href={r.links?.run} testid="run-github">This run on GitHub</GitHubLink>
            <GitHubLink href={r.tool_html}>Its workflow on GitHub</GitHubLink>
          </div>
        </div>
      </section>

      {r.result?.kind === 'sim' && <SimResults result={r.result} />}

      {!r.fork && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="run-jobs">
          <div className="px-5 py-3 section-head flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold">Jobs and steps</h2>
            {r.jobs.length > 0 && <span className="text-xs">{plural(r.jobs.length, 'job')}</span>}
          </div>
          {r.jobs.length === 0 ? (
            <p className="px-5 py-4 text-sm text-muted-foreground">{unfinished ? 'No job has started yet.' : 'No jobs were recorded for this run.'}</p>
          ) : (
            <ul className="divide-y">{r.jobs.map(j => <Job key={j.id} runId={r.id} job={j} canLog={canLog} />)}</ul>
          )}
          {!canLog && r.jobs.length > 0 && (
            <p className="px-5 py-3 border-t text-xs text-muted-foreground">Logs can be read only while a GitHub key is saved.</p>
          )}
        </section>
      )}
    </div>
  )
}
