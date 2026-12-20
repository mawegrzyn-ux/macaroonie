// src/components/testing/TestHistory.jsx
//
// A test over time (docs/TESTING.md Part 2, C4), on its file's page
// (FileView.jsx): each row's last results on main as a small strip with
// its words, and the test's own view, opened by ?test= (or ?line= for a
// Windows check), with the strip to pick a run from, its last pass and last
// failure with the failure's first 2 KB, and its result at each moment of
// the latest fake-clock run on main (the nightly one, or one started by
// hand with Run workflow).
//
// Every status is worked out by the API (lastTestResults() and
// clockMoments() in api/src/services/testingResults.js); this file only
// draws it. Each result is a shape as well as a colour, with its word in
// the legend, the tooltip, the picked run's line and the list of runs.
// Results are kept 30 days, and the view says so.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { cn } from '@/lib/utils'
import { C, Slots } from './charts'
import { CELL, FAILED_IN, day, plural, fmt } from './words'
import { runLink } from './runWords'
import { ResultBadge, ErrorText } from './runParts'
import { Tag } from './parts'

const linkClass = 'inline-flex items-center min-h-[48px] min-w-[48px] font-medium text-primary underline-offset-2 hover:underline touch-manipulation'
// A link inside a sentence: as tall, as wide as its words.
const inlineLink = 'inline-flex items-center min-h-[48px] font-medium text-primary underline-offset-2 hover:underline touch-manipulation'
const when = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/London' })

/**
 * One result's shape in a slot `w` wide and `h` high from (x, 0):
 * passed a blue bar to 60%; failed a red bar to the top; skipped or to do
 * a low grey bar; did not run a hollow red box; not known a dashed grey
 * box; not in the file yet a grey dash on the line.
 */
function Cell({ status, x, w, h }) {
  const iw = Math.max(1, w - (w > 4 ? 2 : 0))
  switch (status) {
    case 'passed': return <rect x={x} y={h * 0.4} width={iw} height={h * 0.6} fill={C.pass} />
    case 'failed': return <rect x={x} y={0} width={iw} height={h} fill={C.fail} />
    case 'skipped':
    case 'todo': return <rect x={x} y={h * 0.75} width={iw} height={h * 0.25} fill={C.line} />
    case 'not_run': return <rect x={x + 0.75} y={0.75} width={Math.max(1, iw - 1.5)} height={h - 1.5} fill="none" stroke={C.fail} strokeWidth="1.5" />
    case 'not_listed': return <rect x={x} y={h - 2} width={iw} height={2} fill={C.grid} />
    default: return <rect x={x + 0.75} y={0.75} width={Math.max(1, iw - 1.5)} height={h - 1.5} fill="none" stroke={C.line} strokeWidth="1.5" strokeDasharray="2 2" />
  }
}

/** How many of each result a strip holds, in words: "26 passed, 2 failed, 2 not known". */
export function stripWords(strip) {
  const n = {}
  for (const s of strip) n[s] = (n[s] || 0) + 1
  const order = ['passed', 'failed', 'not_run', 'skipped', 'todo', 'no_result', 'not_listed']
  return order.filter(s => n[s]).map(s => fmt(n[s]) + ' ' + CELL[s].word.toLowerCase()).join(', ')
}

/** The shapes and their words, once a view shows a strip. */
export function StripLegend({ statuses }) {
  const shown = ['passed', 'failed', 'not_run', 'skipped', 'no_result', 'not_listed'].filter(s => !statuses || statuses.includes(s) || (s === 'skipped' && statuses.includes('todo')))
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground" data-testid="strip-legend">
      {shown.map(s => (
        <span key={s} className="inline-flex items-center gap-1.5">
          <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><Cell status={s} x={0} w={8} h={14} /></svg>
          {s === 'skipped' ? 'Skipped or to do' : CELL[s].word}
        </span>
      ))}
    </span>
  )
}

/**
 * A row's strip on the file page: small, its words beside it and a link to
 * the test's own view, where each result opens its run (the cells are too
 * small to tap one by one).
 */
export function RowHistory({ test, runs, to, open }) {
  const strip = test.history?.strip || []
  if (!strip.length) return null
  const w = 8
  const h = 14
  return (
    <div className="mt-1 flex flex-wrap items-center gap-x-3" data-testid="row-history">
      <svg width={strip.length * w} height={h} viewBox={`0 0 ${strip.length * w} ${h}`} aria-hidden="true" className="shrink-0">
        {strip.map((s, i) => <Cell key={runs[i]?.id ?? i} status={s} x={i * w} w={w} h={h} />)}
      </svg>
      <span className="text-xs text-muted-foreground" data-testid="row-history-words">
        Last {plural(strip.length, 'run')} on main: {stripWords(strip)}
      </span>
      {!open && <Link to={to} className={cn(linkClass, 'text-xs')} data-testid="row-history-link">History</Link>}
    </div>
  )
}

/** Which fake-clock run the moments come from, in words. */
const clockRunWords = run => run.trigger === 'workflow_dispatch' ? 'started by hand' : 'the nightly one'
const NO_CLOCK_RUN = 'No fake-clock run on main has been read yet: the latest one (the nightly one, or one started by hand with Run workflow) shows here.'

/** What a test's result at a moment means, beyond its word. */
const MOMENT_MEANS = {
  not_run: 'The file failed outside its tests at this moment (on loading), so none of its tests ran there.',
  no_result: 'The moment did not name all its failures and skips, or a part of it stopped before its result line: whether this test passed there is not known.',
  not_listed: 'The run was made before this test was in its file.',
  skipped: 'The test was told to skip at this moment.',
  todo: 'The test is marked to do: not counted as a failure.',
}

/** A result at a moment as a word in its colour: the run's badge, or Not known and Not in the file yet. */
function MomentBadge({ status }) {
  if (status === 'no_result' || status === 'not_listed') {
    return <span className="inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium border-slate-300 bg-slate-50 text-slate-700">{CELL[status].word}</span>
  }
  return <ResultBadge status={status} />
}

/**
 * The test at each moment of the latest fake-clock run on main (the nightly
 * one, or one started by hand with Run workflow), each a word with what it
 * means and the error of a failure or of the file.
 */
function Moments({ clock, moments }) {
  if (!clock) return null
  if (!clock.run) {
    return (
      <div data-testid="test-moments">
        <h4 className="text-sm font-semibold">At the fake clock&apos;s moments</h4>
        <p className="text-sm text-muted-foreground">{NO_CLOCK_RUN}</p>
      </div>
    )
  }
  const at = new Map((moments || []).map(m => [m.id, m]))
  return (
    <div data-testid="test-moments">
      <h4 className="text-sm font-semibold">At the fake clock&apos;s moments</h4>
      <p className="text-xs text-muted-foreground">
        The latest <Link to={runLink(clock.run.id)} className={cn(inlineLink, 'text-xs')}>fake-clock run {clock.run.run_number}</Link> on main ({clockRunWords(clock.run)}), {when(clock.run.at)}.
        Each moment runs the API tests with the clock set there.
      </p>
      <ul className="divide-y border rounded-lg bg-background">
        {clock.moments.map(m => {
          const r = at.get(m.id) || { status: 'no_result', error: null }
          return (
            <li key={m.id} className="px-3 py-2 text-sm" data-testid={'test-moment-' + m.id} data-result={r.status}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                <span className="font-medium">{m.label}</span>
                <MomentBadge status={r.status} />
              </div>
              {MOMENT_MEANS[r.status] && <p className="text-xs text-muted-foreground mt-0.5">{MOMENT_MEANS[r.status]}</p>}
              {(r.status === 'skipped' || r.status === 'todo') && r.error && <p className="text-xs mt-0.5 break-words">Reason: {r.error}</p>}
              {(r.status === 'failed' || r.status === 'not_run') && <ErrorText text={r.error} />}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * On a file's page: the moments of the latest fake-clock run on main the
 * file failed at outside its tests, and the failures there that match no
 * listed name (tests made in a loop), each with its error.
 */
export function ClockFile({ clock }) {
  if (!clock?.run) return null
  const errors = clock.file_errors || []
  const others = clock.others || []
  if (!errors.length && !others.length) return null
  const label = id => clock.moments.find(m => m.id === id)?.label || id
  return (
    <div className="space-y-2" data-testid="file-clock">
      <p className="text-xs text-muted-foreground">
        The latest <Link to={runLink(clock.run.id)} className={cn(inlineLink, 'text-xs')}>fake-clock run {clock.run.run_number}</Link> on main ({clockRunWords(clock.run)}), {when(clock.run.at)}.
      </p>
      <ul className="space-y-2">
        {errors.map(e => (
          <li key={'f:' + e.moment} data-testid="file-clock-error">
            <span className="font-medium">{label(e.moment)}:</span> the file failed outside its tests, so its tests did not run there.
            <ErrorText text={e.error} />
          </li>
        ))}
        {others.map((o, i) => (
          <li key={'o:' + i} data-testid="file-clock-other">
            <span className="font-medium">{label(o.moment)}:</span> <span className="break-words">{o.name}</span> failed (a test made in a loop).
            <ErrorText text={o.error} />
          </li>
        ))}
      </ul>
    </div>
  )
}

/** A last pass or failure: its day and run, or that there was none in the days kept. */
function LastOne({ label, one, keptDays, testid, children }) {
  return (
    <div data-testid={testid}>
      <dt className={cn('text-muted-foreground', one && 'md:pt-3')}>{label}</dt>
      <dd>
        {one ? (
          <>
            <span>{day(one.at)}, </span>
            <Link to={runLink(one.run_id)} className={linkClass}>Run {one.run_number}</Link>
            {children}
          </>
        ) : <span>Not in the last {keptDays} days</span>}
      </dd>
    </div>
  )
}

/**
 * The test's own view: its strip to pick a run from (the newest picked
 * first), the picked run's word and link, its last pass and last failure
 * with the error, how often it passed in the days kept, and its moments.
 */
export function TestHistory({ test, file }) {
  const runs = file.history?.runs || []
  const strip = test.history?.strip || []
  const [picked, setPicked] = useState(null)
  const at = picked ?? strip.length - 1
  const keptDays = file.history?.kept_days || 30
  const last = test.last
  const w = 14
  const h = 28
  const statuses = [...new Set(strip)]
  const run = runs[at]
  return (
    <div className="basis-full mt-2 rounded-lg border bg-muted/20 p-4 space-y-4" data-testid="test-history">
      <div>
        <h3 className="text-sm font-semibold">This test over time</h3>
        <p className="text-xs text-muted-foreground">
          Results on main are kept {keptDays} days: older runs are not counted.
          {file.history?.counted > runs.length ? ' The strip shows the last ' + runs.length + ' of the ' + file.history.counted + ' runs in that time.' : ''}
        </p>
      </div>

      {!strip.length ? <p className="text-sm text-muted-foreground" data-testid="test-history-none">No run on main reported this file in the last {keptDays} days.</p> : (
        <div className="space-y-2">
          <p className="text-sm">Its last {plural(strip.length, 'result')} on main, oldest on the left: {stripWords(strip)}.</p>
          <div className="overflow-x-auto p-1 -m-1">
            <Slots n={strip.length} width={strip.length * w} height={h} testid="test-strip" onChoose={setPicked} current={at}
              label={test.name + ': its last ' + plural(strip.length, 'result') + ' on main, oldest first: ' + stripWords(strip)}
              describe={i => <span><strong className="font-semibold">{CELL[strip[i]]?.word || strip[i]}</strong> <span className="text-muted-foreground">run {runs[i]?.number}, {runs[i] && when(runs[i].at)}</span></span>}>
              {hover => (
                <g>
                  <line x1="0" x2={strip.length * w} y1={h - 0.5} y2={h - 0.5} stroke={C.grid} strokeWidth="1" />
                  {strip.map((s, i) => (
                    <g key={runs[i]?.id ?? i} opacity={(hover ?? at) === i ? 1 : 0.6}>
                      <Cell status={s} x={i * w} w={w} h={h - 4} />
                    </g>
                  ))}
                  <rect x={at * w} y={h - 3} width={w - 2} height={3} fill="currentColor" />
                </g>
              )}
            </Slots>
          </div>
          <StripLegend statuses={statuses} />
          {run && (
            <p className="text-sm flex flex-wrap items-center gap-x-2" data-testid="test-strip-picked" aria-live="polite">
              <span className="font-medium">{CELL[strip[at]]?.means || strip[at]}</span>
              <span className="text-muted-foreground">in run {run.number}, {when(run.at)}.</span>
              <Link to={runLink(run.id)} className={linkClass} data-testid="test-strip-open">Open run {run.number}</Link>
            </p>
          )}
          <p className="text-xs text-muted-foreground">Tap a result, or use the arrow keys on the strip, to pick a run; every run is also in the list below.</p>
        </div>
      )}

      <dl className="grid grid-cols-1 md:grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm [&>div]:contents">
        {test.history && (
          <div>
            <dt className="text-muted-foreground">In {keptDays} days</dt>
            <dd data-testid="test-history-counts">
              {test.history.counted
                ? <>Reported in {plural(test.history.counted, 'run')} on main: passed {fmt(test.history.passed)}, failed {fmt(test.history.failed)}{test.history.counted - test.history.passed - test.history.failed > 0 ? ', ' + fmt(test.history.counted - test.history.passed - test.history.failed) + ' other (skipped, did not run or not known)' : ''}.</>
                : 'No run on main since it was written.'}
            </dd>
          </div>
        )}
        <LastOne label="Last passed" one={last?.last_pass} keptDays={keptDays} testid="test-last-pass" />
        <LastOne label="Last failed" one={last?.last_fail} keptDays={keptDays} testid="test-last-failed">
          {last?.last_fail?.kind && FAILED_IN[last.last_fail.kind] && <p className="text-xs text-red-800">{FAILED_IN[last.last_fail.kind]}.</p>}
          {last?.last_fail?.error && <ErrorText text={last.last_fail.error} />}
          {last?.last_fail?.error && last.last_fail.error.length >= 2048 && <p className="text-xs text-muted-foreground">The first 2 KB of the error; the run&apos;s log has all of it.</p>}
        </LastOne>
      </dl>

      <Moments clock={file.clock} moments={test.moments} />

      {strip.length > 0 && (
        <details className="text-sm" data-testid="test-history-list">
          <summary className="min-h-[48px] inline-flex items-center cursor-pointer font-medium touch-manipulation">Each of the {plural(strip.length, 'run')} as a list</summary>
          <ol className="divide-y border rounded-lg bg-background">
            {[...strip].map((s, i) => ({ s, r: runs[i], i })).reverse().map(({ s, r, i }) => (
              <li key={r?.id ?? i} className="px-3 flex flex-wrap items-center gap-x-3">
                <Link to={runLink(r.id)} className={cn(linkClass, 'text-sm')}>Run {r.number}</Link>
                <span className="text-muted-foreground">{when(r.at)}</span>
                <span className="inline-flex items-center gap-1.5">
                  <svg width="8" height="14" viewBox="0 0 8 14" aria-hidden="true"><Cell status={s} x={0} w={8} h={14} /></svg>
                  {CELL[s]?.word || s}
                </span>
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  )
}

/**
 * The moments a row's test failed or did not run at in the latest
 * fake-clock run on main, as tags on its row.
 */
export function MomentsTag({ clock, moments }) {
  if (!clock?.run || !Array.isArray(moments)) return null
  const label = id => clock.moments.find(m => m.id === id)?.label || id
  const failed = moments.filter(m => m.status === 'failed')
  const notRun = moments.filter(m => m.status === 'not_run')
  if (!failed.length && !notRun.length) return null
  return (
    <div className="flex flex-wrap gap-2 mt-1">
      {failed.length > 0 && <Tag tone="warn">Failed at {failed.map(m => label(m.id)).join(', ')} on the fake clock</Tag>}
      {notRun.length > 0 && <Tag tone="warn">Did not run at {notRun.map(m => label(m.id)).join(', ')} on the fake clock</Tag>}
    </div>
  )
}
