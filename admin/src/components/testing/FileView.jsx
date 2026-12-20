// src/components/testing/FileView.jsx
//
// One file of a suite (/testing/tests/:suite/<path>, docs/TESTING.md C9):
// its area, CI part, whether it wipes and its tags, then every test in it
// with its name and line, in the order they are written. A test made in a
// loop is one line ("3 tests made in a loop"): their names come from a run,
// which is wave 1's. Then the tests gone from the file in the last 30 days.
// ?test=<name> marks the one a search found, with the word Found; &from=<words>
// adds a way back to that search's results. From a run's page (C2), ?test= or
// ?line= (a Windows check) marks the failing one, and &run=<id> adds a way back.
//
// The file's and each test's last result on main (C2): passed, failed with its
// error, skipped, "did not run" when the file failed outside its tests, "no
// result" when the run stopped before it; a test that passes now shows when
// it last failed on main in the last 30 days. Failures that match no listed
// name (tests made in a loop) are listed apart.
//
// Each test over time (C4, TestHistory.jsx): its row shows its last 30
// results on main as a small strip with its words, and a History link opens
// the test's own view in its row (?test=, or ?line= for a check): the strip
// to pick a run from, its last pass and last failure with the error, and
// its result at each moment of the latest fake-clock run on main. The
// file's facts name the moments the file failed at outside its tests and
// the loop's failures there. A row opened from a search is marked Found,
// from a run's page From the run.

import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Repeat, Database } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { unitOf, plural, short, day, ago, fmt, suiteLink, filterQuery, testLink, RESULT, FAILED_IN } from './words'
import { runLink } from './runWords'
import { BackLink, Tag } from './parts'
import { ResultBadge, ErrorText } from './runParts'
import { RowHistory, TestHistory, StripLegend, MomentsTag, ClockFile } from './TestHistory'

const linkClass = 'inline-flex items-center min-h-[48px] font-medium text-primary underline-offset-2 hover:underline touch-manipulation'

/** The file's last result on main: its word, its counts, the run, and why it did not run. */
function FileLast({ last, kind }) {
  const reported = last.passed + last.failed + last.skipped + last.todo
  const parts = [fmt(last.passed) + ' passed']
  if (last.failed) parts.push(fmt(last.failed) + ' failed')
  if (last.skipped + last.todo) parts.push(fmt(last.skipped + last.todo) + ' skipped')
  return (
    <div data-testid="file-last">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <ResultBadge status={last.status} />
        <span>{parts.join(', ')}{last.listed != null && reported < last.listed ? ' (' + fmt(reported) + ' of ' + unitOf(kind, last.listed) + ' reported)' : ''}</span>
        <Link to={runLink(last.run_id)} className={linkClass}>Run {last.run_number}</Link>
        <span className="text-muted-foreground">{ago(last.at)}</span>
      </div>
      {RESULT[last.status] && last.status !== 'passed' && last.status !== 'failed' && <p className="text-xs text-muted-foreground">{RESULT[last.status].means}.</p>}
      <ErrorText text={last.error} />
    </div>
  )
}

/** A test's last result on main: its error when it failed, and when it last failed (its own view shows that itself). */
function TestLast({ last, open = false }) {
  if (!last) return null
  return (
    <>
      {last.kind && FAILED_IN[last.kind] && last.status === 'failed' && <p className="text-xs text-red-800 mt-1">{FAILED_IN[last.kind]}.</p>}
      {last.path && <p className="text-xs text-muted-foreground mt-1 break-words">In: {last.path}</p>}
      {(last.status === 'failed' || last.status === 'not_run') && <ErrorText text={last.error} />}
      {(last.status === 'skipped' || last.status === 'todo') && last.error && <p className="text-xs text-muted-foreground mt-1">Why: {last.error}</p>}
      {last.last_fail && last.status !== 'failed' && !open && (
        <p className="text-xs text-muted-foreground mt-1" data-testid="test-last-fail">
          Last failed on main {day(last.last_fail.at)}: <Link to={runLink(last.last_fail.run_id)} className={cn(linkClass, 'text-xs')}>open that run</Link>
        </p>
      )}
    </>
  )
}

const KIND_WORDS = { check: 'Check', tool: 'Tool', action: 'Action', manual: 'Manual check' }

export default function FileView({ suite, path }) {
  const api = useApi()
  const [params] = useSearchParams()
  const keep = filterQuery(params)
  const found = params.get('test')
  const markLine = Number(params.get('line')) || null
  const fromRun = params.get('run')
  const from = (params.get('from') || '').trim()
  const foundRef = useRef(null)
  const { data, isLoading, error } = useQuery({
    queryKey: ['testing-file', suite, path],
    queryFn: () => api.get('/platform/testing/tests/' + encodeURIComponent(suite) + '/file?path=' + encodeURIComponent(path)),
  })
  useEffect(() => { foundRef.current?.scrollIntoView({ block: 'center' }) }, [data, found, markLine])

  const back = (
    <div className="flex flex-wrap gap-x-6">
      {fromRun && <BackLink to={runLink(fromRun)}>Back to the run</BackLink>}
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
          {(f.last || data.has_results) && (
            <><dt className="text-muted-foreground">Last on main</dt>
            <dd>{f.last ? <FileLast last={f.last} kind={kind === 'node' ? 'node' : 'count'} /> : <span data-testid="file-last">No result on main in the last 30 days.</span>}</dd></>
          )}
          {f.clock?.run && (f.clock.file_errors?.length > 0 || f.clock.others?.length > 0) && (
            <><dt className="text-muted-foreground">On the fake clock</dt>
            <dd><ClockFile clock={f.clock} /></dd></>
          )}
        </dl>
      </section>

      {data.tests.length > 0 && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="file-tests">
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">In the file</h2>
            <span className="text-xs">{plural(data.tests.length, 'line')}</span>
          </div>
          {f.history?.runs?.length > 0 && (
            <div className="px-5 pt-3 space-y-1" data-testid="file-history-note">
              <p className="text-xs text-muted-foreground">
                Each test&apos;s last {plural(f.history.runs.length, 'result')} on main, oldest on the left. Results are kept {f.history.kept_days} days, so only runs in that time are shown.
                History opens a test with each run, its last pass and failure{f.clock ? ' and the fake clock\'s moments' : ''}.
              </p>
              <StripLegend />
            </div>
          )}
          <ul className="divide-y">
            {data.tests.map(t => {
              const here = (found && t.name === found) || (markLine && t.line === markLine)
              return (
                <li key={t.name + ':' + t.line} ref={here ? foundRef : null} data-testid="test-row" aria-current={here ? 'true' : undefined}
                  className={cn('px-5 py-3 min-h-[48px] flex flex-wrap items-start gap-x-3 gap-y-1 text-sm', here && 'bg-amber-50 ring-1 ring-inset ring-amber-300')}>
                  <span className="w-14 shrink-0 text-xs text-muted-foreground tabular-nums pt-0.5">{t.line ? 'line ' + t.line : ''}</span>
                  <div className="flex-1 min-w-[12rem]">
                    {here && (fromRun || from) && <div className="mb-1"><Tag tone="warn">{fromRun ? 'From the run' : 'Found'}</Tag></div>}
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
                    <TestLast last={t.last} open={!!here} />
                    <MomentsTag clock={f.clock} moments={t.moments} />
                    <RowHistory test={t} runs={f.history?.runs || []} open={!!here} to={testLink(suite, f.path, t, params)} />
                  </div>
                  {t.last && <span className="shrink-0" data-testid="test-result"><ResultBadge status={t.last.status} /></span>}
                  {here && (f.last || data.has_results || f.clock) && <TestHistory test={t} file={f} />}
                </li>
              )
            })}
          </ul>
        </section>
      )}

      {data.other_results?.length > 0 && (
        <section className="border rounded-xl overflow-hidden bg-background" data-testid="file-other-results">
          <div className="px-5 py-3 section-head flex items-baseline justify-between gap-3">
            <h2 className="text-sm font-semibold">Tests made in a loop, from the last run on main</h2>
            <span className="text-xs">{plural(data.other_results.length, 'test')}</span>
          </div>
          <p className="px-5 pt-3 text-xs text-muted-foreground">Their names come from the run, so they are not among the lines above. Only the ones that failed or were skipped are kept.</p>
          <ul className="divide-y">
            {data.other_results.map((t, i) => {
              const here = found && t.name === found
              return (
                <li key={i} ref={here ? foundRef : null} aria-current={here ? 'true' : undefined}
                  className={cn('px-5 py-3 min-h-[48px] text-sm flex flex-wrap items-start gap-x-3 gap-y-1', here && 'bg-amber-50 ring-1 ring-inset ring-amber-300')}>
                  <div className="flex-1 min-w-[12rem]">
                    {here && <div className="mb-1"><Tag tone="warn">{fromRun ? 'From the run' : 'Found'}</Tag></div>}
                    <div className="break-words">{t.name}</div>
                    <TestLast last={t} />
                  </div>
                  <ResultBadge status={t.status} />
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
