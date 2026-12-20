// src/components/testing/RunsTab.jsx
//
// The Testing page's Runs tab (docs/TESTING.md, wave 1): every run the
// test-runs job recorded from GitHub, newest first, 50 at a time, by tool,
// status, branch, and whether runs from forks show. Each filter sits in the
// page's address (/testing/runs?tool=ci&status=failed), so a filtered list
// has its own link. Runs from forks are counted only: their branch, title,
// jobs and logs are never read. GET /api/platform/testing/runs.

import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw, X, ChevronRight, GitBranch, GitPullRequest } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { StatusBadge, WatchNotice } from './runParts'
import { STATUS_FILTER, triggerWord, runTitle, runLink, duration } from './runWords'
import { ago, plural } from './words'

const KEYS = ['tool', 'status', 'branch', 'forks']

function Select({ label, value, onChange, testid, children }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} data-testid={testid}
        className={cn('min-h-[48px] rounded-full border px-3 text-sm touch-manipulation',
          value ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>
        {children}
      </select>
    </label>
  )
}

function RunRow({ run, toolName, back }) {
  const unfinished = ['queued', 'waiting', 'running'].includes(run.status)
  const line = unfinished
    ? (run.waiting_reason || (run.progress?.jobs_total ? run.progress.jobs_done + ' of ' + plural(run.progress.jobs_total, 'job') + ' done' + (run.progress.step ? '. Now: ' + run.progress.step : '') : null))
    : run.result_line || run.error
  return (
    <li>
      <Link to={runLink(run.id)} state={{ back }} data-testid={'run-row-' + run.id}
        className="flex items-start gap-3 px-5 py-3 min-h-[48px] hover:bg-muted/40 touch-manipulation">
        <span className="w-32 shrink-0 pt-0.5"><StatusBadge status={run.status} stuck={run.stuck} size="sm" /></span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium truncate">{runTitle(run)}</span>
          <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{toolName}</span>
            {run.run_number ? <span>Run {run.run_number}{run.gh_attempt > 1 ? ', attempt ' + run.gh_attempt : ''}</span> : null}
            {run.fork ? <span>From a fork: counted only</span> : null}
            {run.ref && <span className="inline-flex items-center gap-1 min-w-0"><GitBranch className="w-3 h-3 shrink-0" aria-hidden="true" /><span className="truncate max-w-[14rem]">{run.ref}</span></span>}
            {run.pr_number && <span className="inline-flex items-center gap-1"><GitPullRequest className="w-3 h-3" aria-hidden="true" />{run.pr_number}</span>}
            <span>{triggerWord(run.trigger)}{run.actor ? ' by ' + run.actor : ''}</span>
          </span>
          {line && <span className={cn('block text-xs mt-0.5', run.error && !run.result_line && !unfinished ? 'text-red-700' : '')}>{line}</span>}
        </span>
        <span className="shrink-0 text-right text-xs text-muted-foreground">
          <span className="block">{ago(run.created_at)}</span>
          {run.duration_s != null && <span className="block">{duration(run.duration_s)}</span>}
        </span>
        <ChevronRight className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      </Link>
    </li>
  )
}

export default function RunsTab() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const filters = Object.fromEntries(KEYS.map(k => [k, params.get(k) || '']))
  const [branch, setBranch] = useState(filters.branch)
  useEffect(() => { setBranch(params.get('branch') || '') }, [params])

  const { data: toolsData } = useQuery({
    queryKey: ['testing-tools'],
    queryFn: () => api.get('/platform/testing/tools'),
    refetchInterval: 30_000,
  })
  const names = useMemo(() => new Map((toolsData?.tools || []).map(t => [t.id, t.name])), [toolsData])

  const list = useInfiniteQuery({
    queryKey: ['testing-runs', filters.tool, filters.status, filters.branch, filters.forks],
    queryFn: ({ pageParam }) => {
      const qs = new URLSearchParams(Object.entries({ ...filters, offset: pageParam ? String(pageParam) : '' }).filter(([, v]) => v)).toString()
      return api.get('/platform/testing/runs' + (qs ? '?' + qs : ''))
    },
    initialPageParam: 0,
    getNextPageParam: last => (last.next != null ? last.next : undefined),
    placeholderData: p => p,
    refetchInterval: 30_000,
  })
  const runs = useMemo(() => list.data?.pages.flatMap(p => p.runs) ?? [], [list.data])
  const first = list.data?.pages?.[0]

  const set = (key, value) => {
    const next = new URLSearchParams(params)
    if (value) next.set(key, value); else next.delete(key)
    setParams(next)
  }
  const any = KEYS.some(k => params.get(k))

  return (
    <div className="space-y-4" data-testid="runs-tab">
      {first && <WatchNotice watch={first.watch} compact />}
      <div className="flex flex-wrap items-center gap-2" data-testid="runs-filters">
        <Select label="Tool" value={filters.tool} onChange={v => set('tool', v)} testid="runs-filter-tool">
          <option value="">Every tool</option>
          {(toolsData?.tools || []).map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <Select label="Status" value={filters.status} onChange={v => set('status', v)} testid="runs-filter-status">
          <option value="">Any status</option>
          {STATUS_FILTER.map(([k, w]) => <option key={k} value={k}>{w}</option>)}
        </Select>
        <Select label="Forks" value={filters.forks} onChange={v => set('forks', v)} testid="runs-filter-forks">
          <option value="">Hide runs from forks</option>
          <option value="show">Show runs from forks</option>
          <option value="only">Only runs from forks</option>
        </Select>
        <form className="inline-flex items-center gap-2" onSubmit={e => { e.preventDefault(); set('branch', branch.trim()) }}>
          <label className="inline-flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Branch</span>
            <input value={branch} onChange={e => setBranch(e.target.value)} placeholder="main" maxLength={200} data-testid="runs-filter-branch"
              className="min-h-[48px] w-40 rounded-md border bg-background px-3 text-sm touch-manipulation" />
          </label>
          <button type="submit" className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium touch-manipulation">Show</button>
        </form>
        {any && (
          <button type="button" onClick={() => setParams(new URLSearchParams())}
            className="min-h-[48px] px-3 text-sm underline touch-manipulation inline-flex items-center gap-1">
            <X className="w-4 h-4" /> Clear filters
          </button>
        )}
      </div>
      {first && first.forks_30_days > 0 && filters.forks !== 'only' && (
        <p className="text-xs text-muted-foreground" data-testid="runs-forks">
          {plural(first.forks_30_days, 'run')} from forks in the last 30 days{filters.forks === 'show' ? '' : ', hidden'}. A run from a fork is counted only: its branch, title, jobs and log are never read here.
        </p>
      )}

      <section className="border rounded-xl overflow-hidden bg-background">
        <div className="px-5 py-3 section-head flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">Runs, newest first</h2>
          {list.isFetching && !list.isFetchingNextPage && <Loader2 className="w-4 h-4 animate-spin" aria-label="Updating" />}
        </div>
        {list.isLoading ? (
          <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        ) : list.error && !list.data ? (
          <div className="px-5 py-4 flex flex-wrap items-center gap-3" role="alert">
            <p className="flex-1 min-w-0 text-sm text-red-700">The runs could not be loaded: {list.error.message}</p>
            <button type="button" onClick={() => list.refetch()}
              className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation">
              <RefreshCw className="w-4 h-4" /> Try again
            </button>
          </div>
        ) : runs.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground" data-testid="runs-empty">
            {any ? 'No run matches these filters.' : first?.watch?.key_saved ? 'No run recorded yet. Runs show here within a minute of starting on GitHub.' : 'No run recorded: no GitHub key is saved.'}
          </p>
        ) : (
          <ul className="divide-y" data-testid="runs-list">
            {runs.map(r => <RunRow key={r.id} run={r} toolName={names.get(r.tool) || r.tool} back={'/testing/runs' + (params.toString() ? '?' + params.toString() : '')} />)}
          </ul>
        )}
        {list.hasNextPage && (
          <div className="px-5 py-3 border-t">
            <button type="button" onClick={() => list.fetchNextPage()} disabled={list.isFetchingNextPage} data-testid="runs-more"
              className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation disabled:opacity-50">
              {list.isFetchingNextPage && <Loader2 className="w-4 h-4 animate-spin" />} Show older runs
            </button>
          </div>
        )}
      </section>
    </div>
  )
}
