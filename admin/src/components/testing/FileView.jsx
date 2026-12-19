// src/components/testing/FileView.jsx
//
// One file of a suite (/testing/tests/:suite/<path>, docs/TESTING.md C9):
// its area, CI part, whether it wipes and its tags, then every test in it
// with its name and line, in the order they are written. A test made in a
// loop is one line ("3 tests made in a loop"): their names come from a run,
// which is wave 1's. Then the tests gone from the file in the last 30 days.
// ?test=<name> marks the one a search found, with the word Found; &from=<words>
// adds a way back to that search's results.

import { useEffect, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Repeat, Database } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { unitOf, plural, short, day, suiteLink, filterQuery } from './words'
import { BackLink, Tag } from './parts'

const KIND_WORDS = { check: 'Check', tool: 'Tool', action: 'Action', trial: 'Trial' }

export default function FileView({ suite, path }) {
  const api = useApi()
  const [params] = useSearchParams()
  const keep = filterQuery(params)
  const found = params.get('test')
  const from = (params.get('from') || '').trim()
  const foundRef = useRef(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['testing-file', suite, path],
    queryFn: () => api.get('/platform/testing/tests/' + encodeURIComponent(suite) + '/file?path=' + encodeURIComponent(path)),
  })
  useEffect(() => { foundRef.current?.scrollIntoView({ block: 'center' }) }, [data, found])

  const back = (
    <div className="flex flex-wrap gap-x-6">
      {from && <BackLink to={'/testing/tests?q=' + encodeURIComponent(from)}>Back to results for &ldquo;{from}&rdquo;</BackLink>}
      <BackLink to={suiteLink(suite, keep)}>{data?.suite?.name || 'The suite'}</BackLink>
    </div>
  )
  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (error || !data) return <>{back}<p className="text-sm text-red-700 py-6">{error?.message || 'This file is not in the list.'}</p></>

  const f = data.file
  const kind = data.suite.kind
  return (
    <div className="space-y-6">
      {back}
      <section className="border rounded-xl overflow-hidden bg-background" data-testid="file-facts">
        <div className="px-5 py-3 section-head">
          <h2 className="text-sm font-semibold font-mono break-all">{f.path}</h2>
        </div>
        <dl className="px-5 py-4 grid grid-cols-1 md:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
          <dt className="text-muted-foreground">Area</dt><dd>{f.area || 'No area'}</dd>
          <dt className="text-muted-foreground">Holds</dt><dd>{data.tests.length ? unitOf(kind, f.tests) : 'Nothing now: it was taken out'}</dd>
          {f.part && <><dt className="text-muted-foreground">CI part</dt><dd>{f.part === 'sweep' ? 'The cross-tenant sweep, alone' : 'Part ' + f.part + ' of 4'}</dd></>}
          <dt className="text-muted-foreground">Wipes</dt>
          <dd>{f.wipes
            ? <span className="inline-flex items-start gap-1"><Database className="w-4 h-4 mt-0.5 shrink-0 text-amber-700" /> {kind === 'node' ? 'Its database: the file calls resetAndSeed, which empties it' : data.suite.wipes?.database || 'A database'}</span>
            : 'Nothing'}</dd>
          {f.tags?.length > 0 && <><dt className="text-muted-foreground">Tags</dt><dd className="flex flex-wrap gap-2">{f.tags.map(t => <Tag key={t}>{t}</Tag>)}</dd></>}
        </dl>
      </section>

      {data.tests.length > 0 && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="file-tests">
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">In the file</h2>
            <span className="text-xs">{plural(data.tests.length, 'line')}</span>
          </div>
          <ul className="divide-y">
            {data.tests.map(t => {
              const here = found && t.name === found
              return (
                <li key={t.name} ref={here ? foundRef : null} data-testid="test-row" aria-current={here ? 'true' : undefined}
                  className={cn('px-5 py-3 min-h-[48px] flex items-start gap-3 text-sm', here && 'bg-amber-50 ring-1 ring-inset ring-amber-300')}>
                  <span className="w-14 shrink-0 text-xs text-muted-foreground tabular-nums pt-0.5">{t.line ? 'line ' + t.line : ''}</span>
                  <div className="flex-1 min-w-0">
                    {here && <div className="mb-1"><Tag tone="warn">Found</Tag></div>}
                    {t.kind === 'loop' ? (
                      <>
                        <div className="font-medium inline-flex items-center gap-1.5" data-testid="loop-row">
                          <Repeat className="w-4 h-4 shrink-0" />
                          {t.made ? unitOf('node', t.made) + ' made in a loop' : 'Tests made in a loop (how many is read from a run)'}; names come from a run
                        </div>
                        <div className="font-mono text-xs text-muted-foreground break-all mt-0.5">{t.name}</div>
                      </>
                    ) : (
                      <div className="break-words">
                        {KIND_WORDS[t.kind] && <span className="text-xs text-muted-foreground mr-2">{KIND_WORDS[t.kind]}</span>}
                        {t.name}
                        {t.kind === 'check' && t.made ? <span className="text-muted-foreground"> ({unitOf('count', t.made)})</span> : null}
                      </div>
                    )}
                    {(t.tags || []).filter(x => !f.tags?.includes(x)).length > 0 && (
                      <div className="flex flex-wrap gap-2 mt-1">{t.tags.filter(x => !f.tags?.includes(x)).map(x => <Tag key={x} tone={x === 'may skip' ? 'warn' : undefined}>{x}</Tag>)}</div>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {data.gone.length > 0 && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="file-gone">
          <div className="px-5 py-3 section-head">
            <h2 className="text-sm font-semibold">Gone in the last 30 days</h2>
          </div>
          <ul className="divide-y">
            {data.gone.map(t => {
              const here = found && t.name === found
              return (
              <li key={t.name} ref={here ? foundRef : null} aria-current={here ? 'true' : undefined}
                className={cn('px-5 py-3 min-h-[48px] text-sm flex flex-wrap items-baseline gap-x-3', here && 'bg-amber-50 ring-1 ring-inset ring-amber-300')}>
                {here && <Tag tone="warn">Found</Tag>}
                <span className="flex-1 min-w-0 break-words text-muted-foreground line-through">{t.name}</span>
                <span className="text-xs">gone since <span className="font-mono">{short(t.gone_commit)}</span>, {day(t.gone_at)}</span>
              </li>
              )
            })}
          </ul>
        </section>
      )}
    </div>
  )
}
