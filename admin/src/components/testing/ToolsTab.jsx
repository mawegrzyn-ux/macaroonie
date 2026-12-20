// src/components/testing/ToolsTab.jsx
//
// The Testing page's Tools tab (docs/TESTING.md, wave 1): each tool the page
// follows on GitHub (api/src/testing/tools.js), with its state on main, its
// latest run, its last 30 days, how it starts and its workflow's page on
// GitHub. Nothing here starts a run: a workflow's own page on GitHub has its
// Run workflow button, where it has one. GET /api/platform/testing/tools.

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, CircleAlert, RefreshCw, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { StatusBadge, GitHubLink, WatchNotice } from './runParts'
import { workflowOff, workflowStateWord, runTitle, runLink, runsLink, duration } from './runWords'
import { ago, plural } from './words'

function LatestRun({ run }) {
  if (!run) return <p className="text-sm text-muted-foreground">No run recorded yet.</p>
  const unfinished = ['queued', 'waiting', 'running'].includes(run.status)
  return (
    <Link to={runLink(run.id)} state={{ back: '/testing/tools', label: 'Tools' }} data-testid="tool-latest"
      className="flex items-start gap-3 min-h-[48px] -mx-2 px-2 py-2 rounded-md hover:bg-muted/50 touch-manipulation">
      <StatusBadge status={run.status} stuck={run.stuck} size="sm" />
      <span className="flex-1 min-w-0 text-sm">
        <span className="block font-medium truncate">{runTitle(run)}</span>
        <span className="block text-xs text-muted-foreground">
          {[run.fork ? null : run.ref, ago(run.created_at), run.duration_s != null ? duration(run.duration_s) : null].filter(Boolean).join(', ')}
        </span>
        {unfinished && run.progress?.jobs_total > 0 && (
          <span className="block text-xs text-muted-foreground">
            {run.progress.jobs_done} of {plural(run.progress.jobs_total, 'job')} done{run.progress.step ? '. Now: ' + run.progress.step : ''}
          </span>
        )}
        {!unfinished && (run.result_line || run.waiting_reason) && <span className="block text-xs">{run.result_line || run.waiting_reason}</span>}
      </span>
      <ChevronRight className="w-4 h-4 mt-1 shrink-0 text-muted-foreground" aria-hidden="true" />
    </Link>
  )
}

function ToolCard({ tool: t }) {
  const off = workflowOff(t.workflow_state)
  const c = t.last_30_days || {}
  const main = t.latest_main
  return (
    <section className="border rounded-xl overflow-hidden bg-background flex flex-col" data-testid={'tool-' + t.id}>
      <div className="px-5 py-3 section-head flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{t.name}</h2>
        <span className="inline-flex items-center gap-2 text-xs">
          <span>On main:</span>
          {main ? <StatusBadge status={main.status} size="sm" testid={'tool-main-' + t.id} /> : <span data-testid={'tool-main-' + t.id}>no finished run yet</span>}
        </span>
      </div>
      <div className="px-5 py-4 space-y-3 flex-1">
        <p className="text-sm text-muted-foreground">{t.about}</p>
        {off && (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 flex items-start gap-2" role="status" data-testid={'tool-off-' + t.id}>
            <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>{workflowStateWord(t.workflow_state)}: it runs nothing until it is switched on again on its workflow page.</span>
          </div>
        )}
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Latest run</h3>
          <LatestRun run={t.latest} />
        </div>
        <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 text-sm">
          <dt className="text-muted-foreground">Last 30 days</dt>
          <dd data-testid={'tool-30-' + t.id}>
            {c.runs ? plural(c.runs, 'run') + ' finished: ' + c.passed + ' passed, ' + c.failed + ' failed' : 'No run finished'}
            {c.forks ? <span className="text-muted-foreground">{' '}(and {plural(c.forks, 'run')} from forks, left out as on the Trends tab)</span> : null}
          </dd>
          <dt className="text-muted-foreground">How it starts</dt>
          <dd>
            {(t.trigger || 'Not written down').replace(/\.$/, '')}.{' '}
            <span className="text-muted-foreground">
              {t.dispatch ? 'Its workflow page on GitHub also has a Run workflow button.' : 'It has no Run workflow button.'}
            </span>
          </dd>
          <dt className="text-muted-foreground">Workflow</dt>
          <dd className="font-mono text-xs break-words pt-0.5">{t.workflow}{t.job ? ', job ' + t.job : ''}</dd>
        </dl>
      </div>
      <div className="px-5 pb-2 flex flex-wrap items-center gap-x-5 border-t">
        <Link to={runsLink({ tool: t.id })} data-testid={'tool-runs-' + t.id}
          className="inline-flex items-center gap-1 min-h-[48px] text-sm font-medium touch-manipulation">
          Its runs <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </Link>
        <GitHubLink href={t.html} testid={'tool-github-' + t.id}>Its workflow on GitHub</GitHubLink>
      </div>
    </section>
  )
}

export default function ToolsTab() {
  const api = useApi()
  const { data, error, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['testing-tools'],
    queryFn: () => api.get('/platform/testing/tools'),
    refetchInterval: 30_000,
  })

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (error && !data) {
    return (
      <div className="border rounded-xl bg-background px-5 py-4 flex flex-wrap items-center gap-3" role="alert">
        <p className="flex-1 min-w-0 text-sm text-red-700">The tools could not be loaded: {error.message}</p>
        <button type="button" onClick={() => refetch()} disabled={isFetching}
          className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation disabled:opacity-50">
          <RefreshCw className={'w-4 h-4' + (isFetching ? ' animate-spin' : '')} /> Try again
        </button>
      </div>
    )
  }
  return (
    <div className="space-y-4" data-testid="tools-tab">
      <WatchNotice watch={data.watch} />
      <p className="text-sm text-muted-foreground">
        Each tool that tests Macaroonie on GitHub, with its runs read from GitHub. Nothing here starts a run: open a tool&apos;s workflow on GitHub to start one by hand where it has a Run workflow button.
      </p>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {data.tools.map(t => <ToolCard key={t.id} tool={t} />)}
      </div>
    </div>
  )
}
