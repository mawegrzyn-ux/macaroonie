// src/components/testing/TestsLastNightCard.jsx
//
// The Platform page's Services tab (admin/src/pages/Platform.jsx, area
// core): "Tests last night", one line per tool that runs every night (the
// simulator, the fake clock), its run of last night as a status word in its
// colour, when it started, its one-line result and a link to the run's page
// on the Testing page. With no GitHub key saved nothing is recorded, and it
// says so. Listed public for the testing area in areas.json (rule 31).
// GET /api/platform/testing/last-night (testingRuns.js lastNight()).

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { FlaskConical, Loader2, CircleAlert, ChevronRight } from 'lucide-react'
import { useApi } from '@/lib/api'
import { StatusBadge } from './runParts'
import { runLink } from './runWords'
import { clock, ago } from './words'

function Line({ tool, keySaved }) {
  const r = tool.run
  const unfinished = r && ['queued', 'waiting', 'running'].includes(r.status)
  return (
    <li className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[48px]" data-testid={'last-night-' + tool.id}>
      <span className="w-28 shrink-0 text-sm font-medium">{tool.name}</span>
      {!keySaved ? <span className="text-sm text-muted-foreground" data-testid={'last-night-none-' + tool.id}>No key saved</span>
        : !r ? <span className="text-sm text-muted-foreground" data-testid={'last-night-none-' + tool.id}>No run last night</span>
          : (
            <>
              <StatusBadge status={r.status} stuck={r.stuck} size="sm" testid={'last-night-status-' + tool.id} />
              <span className="text-xs text-muted-foreground" title={new Date(r.created_at).toLocaleString('en-GB')}>{clock(r.created_at)} ({ago(r.created_at)})</span>
              <span className="flex-1 min-w-[12rem] text-sm break-words" data-testid={'last-night-line-' + tool.id}>
                {unfinished ? (r.progress?.step ? 'Now: ' + r.progress.step : 'Not finished yet') : (r.result_line || 'No result line')}
              </span>
              <Link to={runLink(r.id)} state={{ back: '/platform?tab=services', label: 'Platform' }} data-testid={'last-night-open-' + tool.id}
                className="inline-flex items-center gap-1 min-h-[48px] px-2 -mx-2 text-sm font-medium text-primary touch-manipulation">
                Open the run <ChevronRight className="w-4 h-4" aria-hidden="true" />
              </Link>
            </>
          )}
    </li>
  )
}

export default function TestsLastNightCard() {
  const api = useApi()
  const { data, isLoading, error } = useQuery({
    queryKey: ['testing-last-night'], queryFn: () => api.get('/platform/testing/last-night'), refetchInterval: 60_000,
  })
  return (
    <section className="rounded-lg border bg-background overflow-hidden" data-testid="tests-last-night">
      <div className="px-5 py-3 section-head font-semibold text-sm flex items-center gap-2">
        <FlaskConical className="w-4 h-4" aria-hidden="true" /> Tests last night
        <Link to="/testing/tools" className="ml-auto inline-flex items-center min-h-[48px] px-3 rounded-md text-xs font-medium hover:bg-black/5 touch-manipulation">
          Open Testing
        </Link>
      </div>
      <div className="px-5 py-2">
        {isLoading ? <div className="py-3"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          : error ? <p className="py-3 text-sm text-red-800 flex items-center gap-2"><CircleAlert className="w-4 h-4" aria-hidden="true" /> Couldn&apos;t ask the API: {error.message}</p>
            : (
              <>
                <ul className="divide-y">
                  {data.tools.map(t => <Line key={t.id} tool={t} keySaved={data.key_saved} />)}
                </ul>
                {!data.key_saved && (
                  <p className="pb-2 text-xs text-muted-foreground">
                    Nothing is recorded until a read-only GitHub key is saved on <Link to="/testing/settings" className="inline-flex items-center min-h-[48px] font-medium text-primary underline underline-offset-2 touch-manipulation">Testing, Settings</Link>.
                  </p>
                )}
              </>
            )}
      </div>
    </section>
  )
}
