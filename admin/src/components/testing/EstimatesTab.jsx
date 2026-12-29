// src/components/testing/EstimatesTab.jsx
//
// The Testing page's Estimates tab (docs/TESTING.md, migration 431): each
// piece of work, how long it was thought to take and how long it took, so the
// next estimate can be made from the last ones. The figures for all the
// pieces, each week and each area, then the pieces themselves. One GET
// (/api/platform/testing/estimates) brings every piece; the filters (in the
// address: ?days=, ?area=) and the sums are made here with
// shared/testing/estimates.js. The bars are drawn beside their figures only,
// and under, within and over are always words.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Loader2, RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Note, Pick, Section, Segmented } from '@/components/kit'
import { againstEstimate, estimateSummary, shareOfEstimate } from '@shared/testing/estimates.js'
import { GitHubLink } from './runParts'
import { ago, day as dayWords, fmt, plural } from './words'
import { C } from './charts'

const WINDOWS = [{ value: 30, label: 'Last 30 days' }, { value: 90, label: 'Last 90 days' }, { value: 0, label: 'All' }]
const SHOWN = 40

/** Minutes as people say them: "45 min", "1 h 35 min", "4 h". */
export function minWords(min) {
  if (min == null) return '-'
  const n = Math.round(min)
  if (n < 1) return 'under 1 min'
  if (n < 90) return n + ' min'
  return Math.floor(n / 60) + ' h' + (n % 60 ? ' ' + (n % 60) + ' min' : '')
}
const estWords = e => (!e ? 'None made' : e.from === e.to ? minWords(e.to) : e.to < 90 ? e.from + ' to ' + e.to + ' min' : minWords(e.from) + ' to ' + minWords(e.to))
const pct = v => (v == null ? '-' : Math.round(v) + '%')
const AGAINST = { under: 'Under', within: 'Within', over: 'Over' }

function Fact({ label, value, more, testid }) {
  return (
    <div>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-xl font-semibold tabular-nums" data-testid={testid}>{value}</dd>
      {more && <dd className="text-sm text-muted-foreground">{more}</dd>}
    </div>
  )
}

/** A share of the estimate: 100% is the line the bar is measured to; past it the bar is full and red. */
function ShareBar({ value }) {
  return (
    <span className="block h-2 w-24 rounded-full overflow-hidden" style={{ background: C.track }} aria-hidden="true">
      <span className="block h-full rounded-full" style={{ width: Math.min(100, value) + '%', background: value > 100 ? C.fail : C.pass }} />
    </span>
  )
}

const TH = 'py-2 pr-4 text-left text-sm font-medium text-muted-foreground align-bottom'
const TD = 'py-3 pr-4 align-top tabular-nums'

function Groups({ rows, name, words, testid }) {
  return (
    <table className="w-full text-sm" data-testid={testid}>
      <thead>
        <tr className="border-b">
          <th scope="col" className={TH}>{name}</th>
          <th scope="col" className={cn(TH, 'text-right')}>Built</th>
          <th scope="col" className={TH}>Usual build</th>
          <th scope="col" className={TH}>Share of the estimate</th>
          <th scope="col" className={TH}>Under, within, over</th>
          <th scope="col" className={TH}>Opened to merged</th>
        </tr>
      </thead>
      <tbody>
        {rows.map(r => (
          <tr key={words(r)} className="border-b last:border-0">
            <th scope="row" className="py-3 pr-4 text-left font-medium">{words(r)}</th>
            <td className={cn(TD, 'text-right')}>{fmt(r.built)}</td>
            <td className={TD}>{minWords(r.buildMin)}</td>
            <td className={TD}>
              {r.share == null ? <span className="text-muted-foreground">No estimate</span>
                : <span className="flex items-center gap-2"><span className="w-10 text-right">{pct(r.share)}</span><ShareBar value={r.share} /></span>}
            </td>
            <td className={TD}>{r.estimated ? r.under + ', ' + r.within + ', ' + r.over : '-'}</td>
            <td className={TD}>{minWords(r.toMergeMin)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Piece({ r }) {
  const against = againstEstimate(r)
  return (
    <tr className="border-b last:border-0" data-testid="estimate-row">
      <td className={cn(TD, 'whitespace-nowrap')}>{dayWords(r.day + 'T12:00:00Z')}</td>
      <th scope="row" className="py-3 pr-4 text-left font-normal align-top">
        <span className="font-medium break-words">{r.title}</span>
        <span className="block text-muted-foreground">
          {r.area || 'No area'}
          {r.reviewRounds ? ', ' + plural(r.reviewRounds, 'review') + (r.findings ? ' with ' + plural(r.findings, 'finding') : '') : ''}
        </span>
        {r.problems.length > 0 && <span className="block text-red-700">Its file needs putting right: {r.problems.join('; ')}</span>}
        <GitHubLink href={r.fileUrl}>Its notes</GitHubLink>
      </th>
      <td className={cn(TD, 'whitespace-nowrap')}>{estWords(r.estimate)}</td>
      <td className={cn(TD, 'whitespace-nowrap')}>
        {r.buildMin != null ? minWords(r.buildMin) : r.builtWith ? 'With another piece' : 'Being built'}
        {against && <span className={cn('block', against === 'over' ? 'text-red-700' : 'text-muted-foreground')}>{AGAINST[against]}, {pct(shareOfEstimate(r))}</span>}
      </td>
      <td className="pr-0 align-top tabular-nums">
        {r.prUrl ? <GitHubLink href={r.prUrl}>#{r.pr}</GitHubLink> : <span className="block py-3 text-muted-foreground">None yet</span>}
        {r.toMergeMin != null && <span className="block text-muted-foreground">Merged in {minWords(r.toMergeMin)}, {plural(r.rounds, 'round')} of checks</span>}
        {r.files != null && <span className="block text-muted-foreground">{plural(r.files, 'file')}, {fmt(r.added)} lines added, {fmt(r.removed)} removed</span>}
      </td>
    </tr>
  )
}

/** The day `n` days ago, YYYY-MM-DD. */
const since = n => new Date(Date.now() - n * 86_400_000).toISOString().slice(0, 10)

export default function EstimatesTab() {
  const api = useApi()
  const [params, setParams] = useSearchParams()
  const [shown, setShown] = useState(SHOWN)
  const { data, error, isLoading, refetch, isFetching } = useQuery({
    queryKey: ['testing-estimates'],
    queryFn: () => api.get('/platform/testing/estimates'),
  })
  const asked = Number(params.get('days') ?? 30)
  const days = WINDOWS.some(w => w.value === asked) ? asked : 30
  const area = params.get('area') || ''
  const set = (key, value, off) => {
    setShown(SHOWN)
    setParams(p => { const q = new URLSearchParams(p); if (value === off) q.delete(key); else q.set(key, String(value)); return q }, { replace: true })
  }

  if (isLoading) return <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
  if (!data) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <Note tone="late">The estimates could not be loaded: {error?.message}</Note>
        <Btn onClick={() => refetch()} busy={isFetching}><RefreshCw className="w-4 h-4" /> Try again</Btn>
      </div>
    )
  }

  const areas = [...new Set(data.rows.map(r => r.area).filter(Boolean))].sort()
  const from = days ? since(days) : ''
  const rows = data.rows.filter(r => r.day >= from && (!area || r.area === area))
  const { all, weeks, areas: byArea } = estimateSummary(rows)

  return (
    <div className="space-y-4" data-testid="estimates-tab">
      <div className="flex flex-wrap items-center gap-3">
        <Segmented value={days} options={WINDOWS} onChange={v => set('days', v, 30)} label="Days to show" testid="estimates-days" />
        <Pick value={area} onChange={v => set('area', v, '')} label="Area" data-testid="estimates-area"
          options={[{ value: '', label: 'Every area' }, ...areas.map(a => ({ value: a, label: a }))]} />
        {data.read_at && <p className="text-sm text-muted-foreground">Read from the code {ago(data.read_at)}.</p>}
      </div>
      {data.error && <Note tone="late">The estimates could not be read from the newest code, so these are the ones from before it: {data.error}</Note>}

      {!rows.length ? (
        <Section title="Pieces of work">
          <p className="text-sm">{data.rows.length ? 'No piece of work in these days for this area. Pick more days or every area.' : 'Nothing has been read yet. The estimates are read from the code within a minute of a deploy.'}</p>
        </Section>
      ) : (
        <>
          <Section title="How the estimates did" testid="estimates-all">
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-x-6 gap-y-4">
              <Fact label="Built" value={plural(all.built, 'piece')} more={fmt(all.estimated) + ' with an estimate'} testid="estimates-built" />
              <Fact label="A build usually takes" value={all.share == null ? '-' : pct(all.share) + ' of its estimate'}
                more={all.share == null ? null : 'So an hour estimated is about ' + minWords(all.share * 0.6)} testid="estimates-share" />
              <Fact label="Against the estimate" value={all.over + ' over'} more={all.under + ' under, ' + all.within + ' within'} testid="estimates-over" />
              <Fact label="Opened to merged, usually" value={all.toMergeMin == null ? 'Not known' : minWords(all.toMergeMin)}
                more={all.toMergeMin != null ? 'Checks and waiting, after the build' : data.watch.key_saved ? 'No merged pull request had its checks recorded' : 'Needs the read-only GitHub key (Settings)'} testid="estimates-merge" />
            </dl>
          </Section>
          <Section title="Each week" testid="estimates-weeks"
            hint="The usual build is the middle one, so one long piece does not move it. A share under 100% means the work was quicker than thought.">
            <Groups rows={weeks} name="Week from" words={w => dayWords(w.week + 'T12:00:00Z')} testid="estimates-weeks-table" />
          </Section>
          {!area && (
            <Section title="Each area" testid="estimates-areas">
              <Groups rows={byArea} name="Area" words={a => a.area || 'No area'} testid="estimates-areas-table" />
            </Section>
          )}
          <Section title="Pieces of work" testid="estimates-pieces"
            hint="Newest first. A pull request's time and size are the whole pull request's, also when it carried more than one piece.">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b">
                  <th scope="col" className={TH}>Day</th>
                  <th scope="col" className={TH}>Piece</th>
                  <th scope="col" className={TH}>Estimate</th>
                  <th scope="col" className={TH}>Took</th>
                  <th scope="col" className={TH}>Pull request</th>
                </tr>
              </thead>
              <tbody>{rows.slice(0, shown).map(r => <Piece key={r.name} r={r} />)}</tbody>
            </table>
            {rows.length > shown && (
              <Btn className="mt-4" onClick={() => setShown(n => n + SHOWN)}>Show {Math.min(SHOWN, rows.length - shown)} more of {fmt(rows.length - shown)}</Btn>
            )}
          </Section>
        </>
      )}
    </div>
  )
}
