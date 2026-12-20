// src/components/testing/TrendsTab.jsx
//
// The Testing page's Trends tab (docs/TESTING.md Part 1, wave 2): over the
// last 7, 30 or 90 days, each tool's pass rate, runs and time; CI's parts
// with the slowest; the simulator's response time (p95) per scenario; and
// C4's flaky tests and the tests that fail at a risky hour on the fake
// clock, each linking to the test's own view. GET /api/platform/testing/trends
// (api/src/services/testingTrends.js, which the weekly mail reads too).
//
// The charts follow the dataviz rules: every figure is also text in the
// table it sits in (the table is the chart's text twin), a tooltip only adds
// to it, and it shows on keyboard focus as on hover. Colours: one blue for
// runs that passed and bars, the status red for runs that failed, grey for
// a line in the background; text stays in the text colours. The window is
// in the address (?days=), so a link keeps it.

import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, keepPreviousData } from '@tanstack/react-query'
import { Loader2, RefreshCw, Check, CircleAlert } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { WatchNotice } from './runParts'
import { duration, runsLink, runLink } from './runWords'
import { fmt, plural, testLink } from './words'
import { C, Slots } from './charts'

const WINDOWS = [7, 30, 90]
const TZ = 'Europe/London'

const dayWords = d => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: TZ })
const whenWords = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: TZ })
const ms = v => (v == null ? '-' : Number(v).toLocaleString('en-GB', { maximumFractionDigits: 1 }) + ' ms')
const pct = v => (v == null ? null : (Math.round(v * 10) / 10).toLocaleString('en-GB') + '%')

/** The UK days of the window, oldest first: one slot each in a strip. */
function windowDays(w) {
  const to = new Date(w.to).getTime()
  const out = []
  for (let i = w.days - 1; i >= 0; i--) {
    const d = new Date(to - i * 86_400_000 - 1).toLocaleDateString('en-CA', { timeZone: TZ })
    if (out[out.length - 1] !== d) out.push(d)
  }
  return out
}

/** A tool's runs each day of the window: passed in blue, failed in red on top. */
function DayStrip({ tool, days }) {
  const by = new Map(tool.days.map(d => [d.day, d]))
  const width = 120
  const height = 24
  const slot = width / days.length
  const top = Math.max(1, ...tool.days.map(d => d.passed + d.failed))
  const failedDays = tool.days.filter(d => d.failed).length
  const label = tool.days.length
    ? tool.name + ', runs each day: ' + plural(tool.days.length, 'day') + ' with a run, ' + plural(failedDays, 'day') + ' with a failure'
    : tool.name + ': no run that passed or failed in these days'
  return (
    <Slots n={days.length} width={width} height={height} label={label} testid={'trend-days-' + tool.id}
      describe={i => {
        const d = by.get(days[i])
        return <span><strong className="font-semibold">{d ? d.passed + ' passed, ' + d.failed + ' failed' : 'No run'}</strong> <span className="text-muted-foreground">{dayWords(days[i])}</span></span>
      }}>
      {at => (
        <g>
          <line x1="0" x2={width} y1={height - 0.5} y2={height - 0.5} stroke={C.grid} strokeWidth="1" />
          {days.map((day, i) => {
            const d = by.get(day)
            if (!d) return null
            const w = Math.max(1, slot - (slot > 3 ? 1 : 0))
            const hp = d.passed ? Math.max(2, (d.passed / top) * (height - 2)) : 0
            const hf = d.failed ? Math.max(2, (d.failed / top) * (height - 2)) : 0
            const gap = hp && hf ? 1 : 0
            return (
              <g key={day} opacity={at == null || at === i ? 1 : 0.55}>
                {hp > 0 && <rect x={i * slot} y={height - hp} width={w} height={hp} fill={C.pass} />}
                {hf > 0 && <rect x={i * slot} y={height - hp - gap - hf} width={w} height={hf} fill={C.fail} />}
              </g>
            )
          })}
        </g>
      )}
    </Slots>
  )
}

/** A ratio against its whole: the fill on a lighter track of the same blue. */
function Meter({ value }) {
  return (
    <span className="block h-2 w-full max-w-[7rem] rounded-full overflow-hidden" style={{ background: C.track }} aria-hidden="true">
      <span className="block h-full rounded-full" style={{ width: Math.max(0, Math.min(100, value)) + '%', background: C.pass }} />
    </span>
  )
}

function Legend() {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
      <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: C.pass }} aria-hidden="true" />Passed</span>
      <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: C.fail }} aria-hidden="true" />Failed</span>
    </span>
  )
}

function Card({ title, aside, children, testid }) {
  return (
    <section className="border rounded-xl overflow-hidden bg-background" data-testid={testid}>
      <div className="px-5 py-3 section-head flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {aside}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  )
}

const TH = 'py-2 pr-3 text-left text-xs font-medium text-muted-foreground align-bottom'
const linkClass = 'inline-flex items-center min-h-[48px] min-w-[48px] text-sm font-medium text-primary underline-offset-2 hover:underline touch-manipulation'
const TD = 'py-2 pr-3 align-middle tabular-nums'

function ToolsCard({ data }) {
  const days = windowDays(data.window)
  return (
    <Card title="Pass rate and time, by tool" aside={<Legend />} testid="trends-tools">
      <p className="text-xs text-muted-foreground mb-3">
        Pass rate counts the runs that passed or failed (failed, timed out or could not start); cancelled and skipped runs are left out.
        On main: pushes to main and nightly runs, never pull requests. Median: half the runs took less. 90th percentile: nine in ten took less.
      </p>
      <table className="w-full text-sm" data-testid="trends-tools-table">
        <thead>
          <tr className="border-b">
            <th scope="col" className={TH}>Tool</th>
            <th scope="col" className={cn(TH, 'text-right')}>Runs</th>
            <th scope="col" className={TH}>Pass rate</th>
            <th scope="col" className={TH}>On main</th>
            <th scope="col" className={TH}>Median, 90th percentile</th>
            <th scope="col" className={TH}>Each day</th>
          </tr>
        </thead>
        <tbody>
          {data.tools.map(t => (
            <tr key={t.id} className="border-b last:border-0" data-testid={'trend-tool-' + t.id}>
              <th scope="row" className="py-2 pr-3 text-left font-normal align-middle">
                <Link to={runsLink({ tool: t.id })} className="font-medium hover:underline underline-offset-2 inline-flex items-center min-h-[48px] min-w-[48px] touch-manipulation">{t.name}</Link>
                {t.scheduled && <span className="block text-xs text-muted-foreground -mt-2">Every night</span>}
              </th>
              <td className={cn(TD, 'text-right')} data-testid={'trend-runs-' + t.id}>{fmt(t.runs)}</td>
              <td className={TD} data-testid={'trend-rate-' + t.id}>
                {t.pass_rate == null ? <span className="text-muted-foreground">No result</span> : (
                  <span className="flex flex-col gap-1">
                    <span><strong className="font-semibold">{pct(t.pass_rate)}</strong> <span className="text-xs text-muted-foreground">{t.passed} of {t.passed + t.failed}</span></span>
                    <Meter value={t.pass_rate} />
                  </span>
                )}
              </td>
              <td className={TD} data-testid={'trend-main-' + t.id}>
                {t.main.pass_rate == null ? <span className="text-muted-foreground">-</span>
                  : <span>{pct(t.main.pass_rate)} <span className="text-xs text-muted-foreground">of {t.main.passed + t.main.failed}</span></span>}
              </td>
              <td className={TD} data-testid={'trend-time-' + t.id}>
                {t.duration.median_s == null ? <span className="text-muted-foreground">-</span> : (
                  <span className="flex flex-col">
                    <span>{duration(t.duration.median_s)}</span>
                    <span className="text-xs text-muted-foreground">{duration(t.duration.p90_s)}</span>
                  </span>
                )}
              </td>
              <td className="py-2 align-middle"><DayStrip tool={t} days={days} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  )
}

/** CI's parts, slowest first: a bar for the median with its value at the tip. */
function CiCard({ ci }) {
  const top = Math.max(1, ...ci.parts.map(p => p.median_s || 0))
  const [hover, setHover] = useState(null)
  return (
    <Card title="CI's parts, slowest first" testid="trends-ci">
      {!ci.parts.length ? <p className="text-sm text-muted-foreground">No CI job finished in these days.</p> : (
        <>
          <p className="text-xs text-muted-foreground mb-3">
            Each job of CI that passed or failed, by its median time. The slowest is the one to split or speed up first.
          </p>
          <table className="w-full text-sm" data-testid="trends-ci-table">
            <thead>
              <tr className="border-b">
                <th scope="col" className={TH}>Part</th>
                <th scope="col" className={cn(TH, 'w-[45%]')}>Median</th>
                <th scope="col" className={TH}>90th percentile</th>
                <th scope="col" className={cn(TH, 'text-right')}>Runs</th>
              </tr>
            </thead>
            <tbody>
              {ci.parts.map((p, i) => (
                <tr key={p.name} className="border-b last:border-0" data-testid={'trend-ci-part-' + i}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal align-middle">
                    <span className="break-words">{p.name}</span>
                    {i === 0 && <span className="ml-2 inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium" data-testid="trend-ci-slowest">Slowest</span>}
                  </th>
                  <td className="py-2 pr-3 align-middle">
                    <div className="relative flex items-center min-h-[32px] rounded outline-none focus-visible:ring-2 focus-visible:ring-primary"
                      tabIndex={0} aria-label={p.name + ': median ' + duration(p.median_s) + ', 90th percentile ' + duration(p.p90_s) + ', ' + plural(p.runs, 'run')}
                      onPointerEnter={() => setHover(i)} onPointerLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)}>
                      <span className="block h-4 rounded-r" aria-hidden="true"
                        style={{ width: `calc((100% - 6.5rem) * ${(p.median_s || 0) / top})`, minWidth: 2, background: C.pass, opacity: hover == null || hover === i ? 1 : 0.6 }} />
                      <span className="ml-2 whitespace-nowrap tabular-nums">{duration(p.median_s)}</span>
                      {hover === i && (
                        <span role="tooltip" className="absolute bottom-full left-0 mb-1 z-10 pointer-events-none whitespace-nowrap rounded-md border bg-background px-2 py-1 text-xs shadow-md">
                          <strong className="font-semibold">{duration(p.median_s)}</strong> <span className="text-muted-foreground">median;</span>{' '}
                          <strong className="font-semibold">{duration(p.p90_s)}</strong> <span className="text-muted-foreground">90th percentile, over {plural(p.runs, 'run')}</span>
                        </span>
                      )}
                    </div>
                  </td>
                  <td className={TD}>{duration(p.p90_s)}</td>
                  <td className={cn(TD, 'text-right')}>{fmt(p.runs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  )
}

/** A scenario's p95 at each run: a grey line, the latest in blue. */
function Sparkline({ s }) {
  const width = 120
  const height = 28
  const vals = s.series.map(x => x.p95_ms)
  const lo = Math.min(...vals)
  const hi = Math.max(...vals)
  const n = vals.length
  const xOf = i => (n === 1 ? width / 2 : 4 + (i * (width - 8)) / (n - 1))
  const yOf = v => (hi === lo ? height / 2 : height - 5 - ((v - lo) / (hi - lo)) * (height - 10))
  const d = vals.map((v, i) => (i ? 'L' : 'M') + xOf(i).toFixed(1) + ' ' + yOf(v).toFixed(1)).join(' ')
  return (
    <Slots n={n} width={width} height={height} testid={'trend-sim-line-' + s.name}
      label={s.name + ': p95 at each of ' + plural(n, 'run') + ', from ' + ms(s.series[0].p95_ms) + ' to ' + ms(s.latest_ms)}
      describe={i => <span><strong className="font-semibold">{ms(s.series[i].p95_ms)}</strong> <span className="text-muted-foreground">{whenWords(s.series[i].at)}{s.series[i].ok ? '' : ', the scenario failed'}</span></span>}>
      {at => (
        <g>
          {at != null && <line x1={xOf(at)} x2={xOf(at)} y1="0" y2={height} stroke={C.grid} strokeWidth="1" />}
          {n > 1 && <path d={d} fill="none" stroke={C.line} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
          {at != null && at !== n - 1 && <circle cx={xOf(at)} cy={yOf(vals[at])} r="4" fill={C.line} stroke="#fff" strokeWidth="2" />}
          <circle cx={xOf(n - 1)} cy={yOf(vals[n - 1])} r="4" fill={C.pass} stroke="#fff" strokeWidth="2" />
        </g>
      )}
    </Slots>
  )
}

function SimCard({ sim }) {
  return (
    <Card title="Simulator: response time by scenario" testid="trends-sim">
      {!sim.scenarios.length ? <p className="text-sm text-muted-foreground">No simulator run with a result in these days.</p> : (
        <>
          <p className="text-xs text-muted-foreground mb-3">
            p95: 95 requests in 100 were answered faster than this, in each run of the simulator against a venue.
          </p>
          <table className="w-full text-sm" data-testid="trends-sim-table">
            <thead>
              <tr className="border-b">
                <th scope="col" className={TH}>Scenario</th>
                <th scope="col" className={cn(TH, 'text-right')}>Runs</th>
                <th scope="col" className={cn(TH, 'text-right')}>Latest</th>
                <th scope="col" className={cn(TH, 'text-right')}>Median</th>
                <th scope="col" className={cn(TH, 'text-right')}>Highest</th>
                <th scope="col" className={TH}>Each run</th>
              </tr>
            </thead>
            <tbody>
              {sim.scenarios.map(s => (
                <tr key={s.name} className="border-b last:border-0" data-testid={'trend-sim-' + s.name}>
                  <th scope="row" className="py-2 pr-3 text-left font-normal align-middle break-words">{s.name}</th>
                  <td className={cn(TD, 'text-right')}>{fmt(s.runs)}</td>
                  <td className={cn(TD, 'text-right font-semibold')}>{ms(s.latest_ms)}</td>
                  <td className={cn(TD, 'text-right')}>{ms(s.median_ms)}</td>
                  <td className={cn(TD, 'text-right')}>{ms(s.max_ms)}</td>
                  <td className="py-2 align-middle"><Sparkline s={s} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </Card>
  )
}

/** A test in a Trends list: its name linking to its own view, and its file. */
function TestCell({ t }) {
  const name = t.kind === 'check' && t.line ? t.name + ' (line ' + t.line + ')' : t.name
  return (
    <th scope="row" className="py-2 pr-3 text-left font-normal align-top">
      {t.suite
        ? <Link to={testLink(t.suite, t.file, t)} className="font-medium hover:underline underline-offset-2 inline-flex items-center min-h-[48px] touch-manipulation break-words" data-testid="trend-test-link">{name}</Link>
        : <span className="font-medium break-words inline-flex items-center min-h-[48px]">{name}</span>}
      <span className="block font-mono text-xs text-muted-foreground break-all -mt-2">{t.file}</span>
    </th>
  )
}

const ruleWords = t => [
  t.same_commit ? 'Failed and passed on the same commit' + (t.same_commit > 1 ? ' (' + plural(t.same_commit, 'commit') + ')' : '') : null,
  t.flips ? 'Failed on main, then passed on the next run with its file unchanged' + (t.flips > 1 ? ' (' + plural(t.flips, 'time') + ')' : '') : null,
].filter(Boolean)

/**
 * The flaky tests (C4): each test that failed and passed with nothing
 * changed, by the trends service's one rule (flakyTests(), which the weekly
 * mail reads too), the most often first, with the runs of its latest pair.
 */
function FlakyCard({ flaky, days }) {
  const clamped = days > flaky.kept_days
  return (
    <Card title="Flaky tests" testid="trends-flaky"
      aside={<span className="text-xs" data-testid="trends-flaky-total">{flaky.total ? plural(flaky.total, 'test') : 'None'}</span>}>
      <p className="text-xs text-muted-foreground mb-3">
        A test is flaky when it failed and passed with nothing changed: on the same commit (a re-run, or another run of it), or on main when it failed and the next run on main passed with its file holding the same tests.
        A fix to the test&apos;s body or to the code it tests, with no test added or taken out, looks the same: each row names both runs so you can tell.
        {clamped ? ' Results per test are kept ' + flaky.kept_days + ' days, so only the last ' + flaky.kept_days + ' are counted.' : ''}
      </p>
      {!flaky.tests.length ? <p className="text-sm text-muted-foreground" data-testid="trends-flaky-none">No test both failed and passed with nothing changed in these days.</p> : (
        <>
          <table className="w-full text-sm" data-testid="trends-flaky-table">
            <thead>
              <tr className="border-b">
                <th scope="col" className={TH}>Test</th>
                <th scope="col" className={TH}>How</th>
                <th scope="col" className={cn(TH, 'text-right')}>Failing runs</th>
                <th scope="col" className={TH}>Latest</th>
              </tr>
            </thead>
            <tbody>
              {flaky.tests.map(t => (
                <tr key={t.file + ':' + t.name} className="border-b last:border-0" data-testid="trend-flaky-row">
                  <TestCell t={t} />
                  <td className="py-2 pr-3 align-top">
                    <ul className="space-y-1 pt-3">{ruleWords(t).map(w => <li key={w}>{w}</li>)}</ul>
                  </td>
                  <td className={cn(TD, 'text-right align-top pt-5')}>{fmt(t.failed)}</td>
                  <td className="py-2 align-top">
                    {t.last && (
                      <span className="flex flex-col">
                        <span className="text-xs text-muted-foreground pt-1">{t.last.rule === 'same_commit' ? 'On commit ' + String(t.last.failed.sha || '').slice(0, 7) : 'On main'}</span>
                        <span className="flex flex-wrap gap-x-3">
                          <Link to={runLink(t.last.failed.run_id)} className={linkClass}>Failed in run {t.last.failed.run_number}{t.last.failed.attempt > 1 ? ', attempt ' + t.last.failed.attempt : ''}</Link>
                          <Link to={runLink(t.last.passed.run_id)} className={linkClass}>Passed in run {t.last.passed.run_number}{t.last.passed.attempt > 1 ? ', attempt ' + t.last.passed.attempt : ''}</Link>
                        </span>
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {flaky.total > flaky.tests.length && <p className="text-xs text-muted-foreground mt-2">Showing the first {fmt(flaky.tests.length)} of {fmt(flaky.total)}.</p>}
        </>
      )}
    </Card>
  )
}

/**
 * The tests that failed at one of the fake clock's risky moments on main in
 * these days, the most nights first, with the moments named (clockTests()).
 */
function ClockCard({ clock }) {
  return (
    <Card title="Tests that fail at a risky hour" testid="trends-clock"
      aside={<span className="text-xs" data-testid="trends-clock-nights">{clock.nights ? plural(clock.nights, 'fake-clock run') + ' on main' : 'No fake-clock run'}</span>}>
      <p className="text-xs text-muted-foreground mb-3">
        Every night the fake clock runs the API tests at risky moments (just after midnight, before the trading day starts, a Monday, the clocks going forward).
        A moment names its first 20 failing tests; the run&apos;s page says how many more failed.
      </p>
      {!clock.nights ? <p className="text-sm text-muted-foreground">No fake-clock run on main in these days.</p>
        : !clock.tests.length ? <p className="text-sm text-muted-foreground" data-testid="trends-clock-none">No test failed at a risky moment in these days.</p> : (
          <table className="w-full text-sm" data-testid="trends-clock-table">
            <thead>
              <tr className="border-b">
                <th scope="col" className={TH}>Test</th>
                <th scope="col" className={TH}>Failed at</th>
                <th scope="col" className={cn(TH, 'text-right')}>Nights</th>
                <th scope="col" className={TH}>Last</th>
              </tr>
            </thead>
            <tbody>
              {clock.tests.map(t => (
                <tr key={t.file + ':' + t.name} className="border-b last:border-0" data-testid="trend-clock-row">
                  <TestCell t={{ ...t, kind: 'test' }} />
                  <td className="py-2 pr-3 align-top">
                    <ul className="space-y-1 pt-3">{t.moments.map(m => <li key={m.id}>{m.label}{clock.nights > 1 ? ', ' + plural(m.nights, 'night') : ''}</li>)}</ul>
                  </td>
                  <td className={cn(TD, 'text-right align-top pt-5 whitespace-nowrap')}>{fmt(t.nights)} of {fmt(clock.nights)}</td>
                  <td className="py-2 align-top">
                    {t.last && <Link to={runLink(t.last.run_id)} className={linkClass}>Run {t.last.run_number}</Link>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </Card>
  )
}

export default function TrendsTab() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const days = WINDOWS.includes(Number(params.get('days'))) ? Number(params.get('days')) : 30
  const { data, error, isLoading, refetch, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['testing-trends', days],
    queryFn: () => api.get('/platform/testing/trends?days=' + days),
    placeholderData: keepPreviousData,
    refetchInterval: 60_000,
  })
  const pick = n => setParams(p => { const q = new URLSearchParams(p); if (n === 30) q.delete('days'); else q.set('days', String(n)); return q }, { replace: true })

  const total = data ? data.tools.reduce((a, t) => ({ runs: a.runs + t.runs, passed: a.passed + t.passed, failed: a.failed + t.failed }), { runs: 0, passed: 0, failed: 0 }) : null

  return (
    <div className="space-y-4" data-testid="trends-tab">
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border bg-background p-1" role="group" aria-label="Days to show">
          {WINDOWS.map(n => (
            <button key={n} type="button" onClick={() => pick(n)} aria-pressed={days === n} data-testid={'trends-days-' + n}
              className={cn('min-h-[48px] px-4 rounded-md text-sm font-medium inline-flex items-center gap-1.5 touch-manipulation',
                days === n ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:bg-muted')}>
              {days === n && <Check className="w-4 h-4" aria-hidden="true" />}
              Last {n} days
            </button>
          ))}
        </div>
        {total && (
          <p className="text-sm text-muted-foreground" data-testid="trends-total">
            {total.runs ? plural(total.runs, 'run') + ' finished: ' + fmt(total.passed) + ' passed, ' + fmt(total.failed) + ' failed.' : 'No run finished in these days.'}
          </p>
        )}
      </div>

      {isLoading ? <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
        : error && !data ? (
          <div className="border rounded-xl bg-background px-5 py-4 flex flex-wrap items-center gap-3" role="alert">
            <CircleAlert className="w-4 h-4 text-red-700" aria-hidden="true" />
            <p className="flex-1 min-w-0 text-sm text-red-700">The trends could not be loaded: {error.message}</p>
            <button type="button" onClick={() => refetch()} disabled={isFetching}
              className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-2 touch-manipulation disabled:opacity-50">
              <RefreshCw className={'w-4 h-4' + (isFetching ? ' animate-spin' : '')} /> Try again
            </button>
          </div>
        ) : (
          <div className={cn('space-y-4 transition-opacity', isPlaceholderData && 'opacity-60')} aria-busy={isPlaceholderData}>
            <WatchNotice watch={data.watch} compact />
            <ToolsCard data={data} />
            <CiCard ci={data.ci} />
            <SimCard sim={data.sim} />
            <FlakyCard flaky={data.flaky} days={days} />
            <ClockCard clock={data.clock} />
          </div>
        )}
    </div>
  )
}
