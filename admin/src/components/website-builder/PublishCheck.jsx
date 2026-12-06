// components/website-builder/PublishCheck.jsx
//
// The check before publishing (website builder step S2), in the Publish
// window: GET /website/tenant-site/publish-check (shared/publishCheck.js).
// Errors (broken links, test pages) need the "Publish anyway" tick before
// Publish now or Schedule work (decision 4); warnings only inform. Each
// problem has Go to block (or Go to page). The History tab (PublishHistory.jsx)
// draws the check of an earlier version with it too, before Put live now:
// heading and anyway word it, and missing_file warnings (a picture or PDF the
// version names that is no longer stored) show there; never errors.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, Loader2, XCircle, ArrowRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { BLOCK_BY_KEY } from './blockRegistry'

/** The check, fetched afresh each time the Publish window opens. */
export function usePublishCheck() {
  const api = useApi()
  return useQuery({
    queryKey: ['publish-check'],
    queryFn: () => api.get('/website/tenant-site/publish-check'),
    staleTime: 0,
    refetchOnMount: 'always',
  })
}

// What the problem is about: the block (its name, else its type), or the page.
function subjectOf(issue) {
  if (!issue.block_type) return issue.place?.section === 'tenant-page' && !issue.place?.page_id ? 'The home page' : 'This page'
  const label = BLOCK_BY_KEY[issue.block_type]?.label || 'A'
  return issue.block_name ? `"${issue.block_name}" (${label})` : `${label} block`
}

function IssueRow({ issue, onGoTo }) {
  const error = issue.level === 'error'
  return (
    <li className="flex items-start gap-2 py-2 border-t first:border-t-0 border-black/10" data-testid={`check-${issue.code}`}>
      {error
        ? <XCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" aria-label="Error" />
        : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" aria-label="Warning" />}
      <div className="flex-1 min-w-0">
        <p className="text-[11px] uppercase tracking-wide opacity-70 truncate">{issue.place?.label}</p>
        <p className="text-sm"><span className="font-semibold">{subjectOf(issue)}</span> {issue.text}.</p>
      </div>
      {onGoTo && (
        <button type="button" onClick={() => onGoTo(issue)}
          className="shrink-0 min-h-[48px] px-3 -my-1 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1 hover:bg-accent touch-manipulation">
          {issue.block_id ? 'Go to block' : 'Go to page'} <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </li>
  )
}

function IssueList({ issues, onGoTo, tone, title, limit = 6 }) {
  const [all, setAll] = useState(false)
  if (!issues.length) return null
  const shown = all ? issues : issues.slice(0, limit)
  return (
    <div className={cn('rounded-md border px-3 py-2', tone === 'error'
      ? 'border-red-200 bg-red-50 text-red-950' : 'border-amber-200 bg-amber-50 text-amber-950')}>
      <p className="text-sm font-semibold">{title}</p>
      <ul className="mt-1">{shown.map((x, i) => <IssueRow key={i} issue={x} onGoTo={onGoTo} />)}</ul>
      {issues.length > limit && (
        <button type="button" onClick={() => setAll(v => !v)} className="text-sm underline min-h-[48px] touch-manipulation">
          {all ? 'Show fewer' : `Show all ${issues.length}`}
        </button>
      )}
    </div>
  )
}

/**
 * The check's result. `accepted` / `onAccept`: the "Publish anyway" tick,
 * shown while there are errors. `heading` and `anyway` word it for another
 * use (History's Put live now: "Check of this version", "Put live anyway").
 */
export function PublishCheck({ query, onGoTo, accepted, onAccept, heading = 'Check before publishing', anyway = 'Publish anyway' }) {
  const { data, isLoading, isError, isFetching, refetch } = query
  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground inline-flex items-center gap-2" data-testid="publish-check-loading">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking your site before publishing…
      </p>
    )
  }
  if (isError) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="publish-check-failed">
        The check before publishing didn&apos;t run.{' '}
        <button type="button" onClick={() => refetch()} className="underline min-h-[48px] touch-manipulation">Try again</button>
      </p>
    )
  }
  if (!data?.checked) return null
  const { errors = [], warnings = [] } = data
  return (
    <div className="space-y-2" data-testid="publish-check">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold flex-1">{heading}</p>
        <button type="button" onClick={() => refetch()} disabled={isFetching}
          className="text-sm text-primary underline underline-offset-2 min-h-[48px] px-2 touch-manipulation disabled:opacity-50">
          {isFetching ? 'Checking…' : 'Check again'}
        </button>
      </div>
      {!errors.length && !warnings.length && (
        <p className="text-sm text-emerald-700 inline-flex items-center gap-1.5" data-testid="publish-check-clear">
          <CheckCircle2 className="w-4 h-4" /> No problems found: links work, and nothing looks like a test page.
        </p>
      )}
      <IssueList issues={errors} onGoTo={onGoTo} tone="error"
        title={`${errors.length} problem${errors.length === 1 ? '' : 's'} to fix before publishing`} />
      {errors.length > 0 && (
        <label className="flex items-center gap-3 min-h-[48px] text-sm touch-manipulation cursor-pointer">
          <input type="checkbox" checked={!!accepted} onChange={e => onAccept(e.target.checked)}
            className="w-5 h-5 shrink-0" data-testid="publish-anyway" />
          {anyway}: I know about {errors.length === 1 ? 'this problem' : 'these problems'}
        </label>
      )}
      <IssueList issues={warnings} onGoTo={onGoTo} tone="warning"
        title={`${warnings.length} thing${warnings.length === 1 ? '' : 's'} to look at (publishing still works)`} />
    </div>
  )
}
