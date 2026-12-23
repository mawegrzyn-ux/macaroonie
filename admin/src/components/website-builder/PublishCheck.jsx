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
import { AlertTriangle, Loader2, XCircle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ErrorNote, Note } from '@/components/kit'
import { changeName, issuePlace, issueText } from '@/components/website/websiteWords'
import { refusalText } from './pages/formParts'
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
  const Icon = issue.level === 'error' ? XCircle : AlertTriangle
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-[60px]" data-testid={`check-${issue.code}`}>
      <Icon className={cn('w-5 h-5 shrink-0', issue.level === 'error' ? 'text-red-700' : 'text-amber-700')} aria-label={issue.level === 'error' ? 'To fix' : 'To look at'} />
      <div className="flex-1 basis-56 min-w-0">
        <p className="text-sm font-semibold break-words">{changeName(issue.place?.label)}</p>
        <p className="text-sm break-words">{subjectOf(issue)} {issueText(issue.text)}.</p>
      </div>
      {onGoTo && <Btn onClick={() => onGoTo(issue)}>{issuePlace(issue).words}</Btn>}
    </li>
  )
}

function IssueList({ issues, onGoTo, title, limit = 6 }) {
  const [all, setAll] = useState(false)
  if (!issues.length) return null
  const shown = all ? issues : issues.slice(0, limit)
  return (
    <div className="space-y-2">
      <h3 className="text-base font-bold">{title}</h3>
      <ul className="rounded-xl border divide-y">{shown.map((x, i) => <IssueRow key={i} issue={x} onGoTo={onGoTo} />)}</ul>
      {issues.length > limit && <Btn kind="quiet" onClick={() => setAll(v => !v)}>{all ? 'Show fewer' : `Show all ${issues.length}`}</Btn>}
    </div>
  )
}

/**
 * The check's result. `accepted` / `onAccept`: the "Publish anyway" tick,
 * shown while there are errors. `heading` and `anyway` word it for another
 * use (History's Put it live now: "Check of this version", "Put it live anyway").
 */
export function PublishCheck({ query, onGoTo, accepted, onAccept, heading, anyway = 'Publish anyway' }) {
  const { data, error, isLoading, isError, isFetching, refetch } = query
  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground inline-flex items-center gap-2" data-testid="publish-check-loading">
        <Loader2 className="w-4 h-4 animate-spin" /> Checking the website before it goes live
      </p>
    )
  }
  if (isError) {
    return (
      <div className="space-y-2" data-testid="publish-check-failed">
        <ErrorNote error={{ message: 'The check before publishing didn\'t run. You can still publish. ' + refusalText(error) }} />
        <Btn onClick={() => refetch()} busy={isFetching}>Try again</Btn>
      </div>
    )
  }
  if (!data?.checked) return heading ? null : <p className="text-sm text-muted-foreground">The check couldn&apos;t run on this website. You can still publish.</p>
  const { errors = [], warnings = [] } = data
  return (
    <div className="space-y-4" data-testid="publish-check">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <p className="text-sm flex-1 basis-56">
          {heading ? <span className="font-semibold">{heading}</span> : 'Links that go nowhere, test pages and things guests would trip over, before they see them.'}
        </p>
        <Btn onClick={() => refetch()} busy={isFetching}>Check again</Btn>
      </div>
      {!errors.length && !warnings.length && (
        <Note tone="done" testid="publish-check-clear">Nothing found: links work, and nothing looks like a test page.</Note>
      )}
      <IssueList issues={errors} onGoTo={onGoTo} title={errors.length === 1 ? '1 problem to fix' : errors.length + ' problems to fix'} />
      {errors.length > 0 && (
        <Check checked={accepted} onChange={onAccept} label={anyway} testid="publish-anyway"
          hint={errors.length === 1 ? 'I know about this problem.' : 'I know about these problems.'} />
      )}
      <IssueList issues={warnings} onGoTo={onGoTo} title={(warnings.length === 1 ? '1 thing' : warnings.length + ' things') + ' to look at'} />
    </div>
  )
}
