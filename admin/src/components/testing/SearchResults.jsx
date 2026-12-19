// src/components/testing/SearchResults.jsx
//
// Tests and checks found by name or file (/testing/tests?q=): listed ones
// first, then those gone in the last 30 days, names that start with the
// words first. Each opens its file with the test marked and a way back to
// these results, so a failing test's name from an email or a pull request
// leads straight to it.

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, Repeat } from 'lucide-react'
import { useApi } from '@/lib/api'
import { fmt, fileLink, short } from './words'
import { BackLink, Tag } from './parts'

export default function SearchResults({ q }) {
  const api = useApi()
  const tooShort = q.trim().length < 2
  const { data, isLoading, error } = useQuery({
    queryKey: ['testing-search', q],
    queryFn: () => api.get('/platform/testing/tests/search?q=' + encodeURIComponent(q)),
    enabled: !tooShort,
  })
  return (
    <div className="space-y-4">
      <BackLink to="/testing/tests">All suites</BackLink>
      <section className="border rounded-xl overflow-hidden bg-background" data-testid="search-results">
        <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold">Tests with &ldquo;{q}&rdquo;</h2>
          {data && <span className="text-xs">{data.matched > data.results.length ? 'The first ' + data.results.length + ' of ' + fmt(data.matched) : fmt(data.matched) + (data.matched === 1 ? ' found' : ' found')}</span>}
        </div>
        {tooShort && <p className="px-5 py-6 text-sm text-muted-foreground">Type at least two letters to search.</p>}
        {isLoading && <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
        {error && <p className="px-5 py-4 text-sm text-red-700">{error.message}</p>}
        {data && !data.results.length && <p className="px-5 py-6 text-sm text-muted-foreground">No test or check has these words in its name or file.</p>}
        {data?.results.length > 0 && (
          <ul className="divide-y">
            {data.results.map(r => (
              <li key={r.suite + r.file + r.name}>
                <Link to={fileLink(r.suite, r.file, '?test=' + encodeURIComponent(r.name) + '&from=' + encodeURIComponent(q))} data-testid="search-row"
                  className="flex items-center gap-3 px-5 py-3 min-h-[56px] hover:bg-muted/50 touch-manipulation">
                  <div className="flex-1 min-w-0">
                    {(r.kind === 'loop' || r.gone_at) && (
                      <div className="flex flex-wrap gap-2 mb-1">
                        {r.kind === 'loop' && <Tag><Repeat className="w-3 h-3" /> Made in a loop</Tag>}
                        {r.gone_at && <Tag tone="warn">Gone since {short(r.gone_commit) || 'a recent commit'}</Tag>}
                      </div>
                    )}
                    <div className={'text-sm break-words' + (r.kind === 'loop' ? ' font-mono' : '') + (r.gone_at ? ' text-muted-foreground line-through' : '')}>{r.name}</div>
                    <div className="text-xs text-muted-foreground break-all mt-0.5">
                      {r.suite_name} · <span className="font-mono">{r.file}</span>{r.line ? ', line ' + r.line : ''}{r.area ? ' · ' + r.area : ''}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
