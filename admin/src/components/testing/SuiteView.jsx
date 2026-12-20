// src/components/testing/SuiteView.jsx
//
// One suite (/testing/tests/:suite, docs/TESTING.md C9): its command, what
// it needs, where it runs and where its database lives, then its files by
// area, each with its path, number of tests, CI part (API files), whether it
// wipes and its tags. A file opens its tests. The list's filters still apply.
// Then the files it lost in the last 30 days, which still open with what
// they had; a suite taken out of the registry shows only those.
// Each file shows its last result on main (C2) when runs on main report the
// suite's results, with how many of its tests failed. A manual check links
// to its own view under Manual checks (C3).

import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronRight, Loader2, Database, Repeat } from 'lucide-react'
import { useApi } from '@/lib/api'
import { unitOf, plural, fileLink, filterQuery, short, day, fmt } from './words'
import { SuiteFacts, BackLink, Tag } from './parts'
import { ResultBadge } from './runParts'

/** A file's last result on main: its word, and how many failed or did not report. */
function FileResult({ last, kind }) {
  if (!last) return <span data-testid="file-result"><ResultBadge status="no_result" /></span>
  const reported = last.passed + last.failed + last.skipped + last.todo
  return (
    <span className="inline-flex flex-wrap items-center gap-1.5" data-testid="file-result">
      <ResultBadge status={last.status} />
      {last.failed > 0 && <span className="text-red-700">{fmt(last.failed)} of {unitOf(kind, reported)} failed</span>}
      {last.listed != null && reported < last.listed && !last.file_failed && <span>{fmt(reported)} of {fmt(last.listed)} reported</span>}
    </span>
  )
}

export default function SuiteView({ suite }) {
  const api = useApi()
  const [params] = useSearchParams()
  const keep = filterQuery(params)
  const { data, isLoading, error } = useQuery({
    queryKey: ['testing-suite', suite, keep],
    queryFn: () => api.get('/platform/testing/tests/' + encodeURIComponent(suite) + keep),
  })
  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (error || !data) return <><BackLink to={'/testing/tests' + keep}>All suites</BackLink><p className="text-sm text-red-700 py-6">{error?.message || 'This suite is not in the list.'}</p></>

  const s = data.suite
  const byArea = []
  for (const f of data.files) {
    const key = f.area || 'No area'
    let g = byArea.find(x => x.area === key)
    if (!g) { g = { area: key, files: [], tests: 0 }; byArea.push(g) }
    g.files.push(f)
    g.tests += f.tests
  }

  return (
    <div className="space-y-6">
      <BackLink to={'/testing/tests' + keep}>All suites</BackLink>
      {s.removed ? (
        <p className="text-sm border rounded-xl bg-background px-5 py-4" data-testid="suite-removed">
          <strong className="font-mono">{s.id}</strong> is no longer in the Tests list&apos;s registry. Its tests are kept as gone for 30 days.
        </p>
      ) : (
        <SuiteFacts suite={s}>
          {s.kind === 'manual' && (
            <><dt className="text-muted-foreground">Done by hand</dt>
            <dd><Link to={'/testing/manual/' + encodeURIComponent(s.id)} className="font-medium text-primary underline-offset-2 hover:underline touch-manipulation inline-flex items-center min-h-[48px]" data-testid="suite-manual-link">
              Its steps, runs and evidence, under Manual checks</Link></dd></>
          )}
        </SuiteFacts>
      )}

      {!byArea.length && !s.removed && (
        <p className="text-sm text-muted-foreground text-center py-10 border rounded-xl bg-background">
          {keep ? 'No file of this suite matches these filters.' : 'This suite has no files listed.'}
        </p>
      )}
      {byArea.map(g => (
        <section key={g.area} className="border rounded-xl overflow-hidden bg-background" data-testid={'area-' + g.area}>
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">{g.area}</h2>
            <span className="text-xs">{unitOf(s.kind, g.tests)} in {plural(g.files.length, 'file')}</span>
          </div>
          <ul className="divide-y">
            {g.files.map(f => (
              <li key={f.file}>
                <Link to={fileLink(s.id, f.file, keep)} data-testid={'file-' + f.file}
                  className="flex items-center gap-3 px-5 py-3 min-h-[56px] hover:bg-muted/50 touch-manipulation">
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-sm break-all">{f.file}</div>
                    <div className="flex flex-wrap items-center gap-2 mt-1 text-xs text-muted-foreground">
                      {data.has_results && <FileResult last={f.last} kind={s.kind === 'node' ? 'node' : 'count'} />}
                      {f.part && <Tag>{f.part === 'sweep' ? 'CI: the sweep, alone' : 'CI part ' + f.part}</Tag>}
                      {f.wipes && <Tag tone="warn"><Database className="w-3 h-3" /> Wipes its database</Tag>}
                      {f.loops > 0 && <Tag><Repeat className="w-3 h-3" /> {plural(f.loops, 'loop')}</Tag>}
                      {(f.tags || []).map(t => <Tag key={t}>{t}</Tag>)}
                    </div>
                  </div>
                  <span className="text-sm font-medium tabular-nums shrink-0">{unitOf(s.kind, f.tests)}</span>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}

      {data.gone_files?.length > 0 && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="suite-gone-files">
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">Files gone in the last 30 days</h2>
            <span className="text-xs">{plural(data.gone_files.length, 'file')}</span>
          </div>
          <ul className="divide-y">
            {data.gone_files.map(f => (
              <li key={f.file}>
                <Link to={fileLink(s.id, f.file, keep)} data-testid={'gone-file-' + f.file}
                  className="flex items-center gap-3 px-5 py-3 min-h-[56px] hover:bg-muted/50 touch-manipulation">
                  <div className="flex-1 min-w-0">
                    <div className="font-mono text-sm break-all text-muted-foreground line-through">{f.file}</div>
                    <div className="text-xs text-muted-foreground mt-0.5">
                      Gone since <span className="font-mono">{short(f.gone_commit)}</span>, {day(f.gone_at)}: it had {plural(f.rows, 'line')}
                    </div>
                  </div>
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
