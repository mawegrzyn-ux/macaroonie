// src/components/forecast/AccuracyTab.jsx
//
// The Forecast page's Accuracy tab (docs/FORECAST.md 7.4, step F4): how close
// Pepper's figures and the manager's were at one venue over the last 4, 8 or
// 12 weeks, from GET /api/forecast/venues/:venueId/accuracy (readAccuracy()):
//   - the three measures (off by, high or low, close on) for Pepper at the
//     day's start, for the manager's figures, and head to head on only the
//     figures both had, Pepper's as it stood when the manager entered theirs;
//   - by week, both "off by" figures with a small bar each (no chart library);
//     by weekday; by channel (the manager's only where entered by channel);
//   - the ten days missed most in pounds, each opening the day's detail with
//     Pepper's run at the day's start (PepperDay.jsx, the week read with
//     ?pepper_at=);
//   - the days still waiting and why; the possibly unusual days and the marks,
//     with Mark unusual, Confirm ordinary and Clear the mark for Manage
//     (DayMark.jsx);
//   - Pepper's figure without its judgement as one line under the measures,
//     and Pepper's What I have been getting wrong (the latest weekly notes'
//     learning; when it was written only, for someone who can't see every
//     channel), both step F5.
// Every figure is the sum of the channels the person may see (decision D5).
// Read only for everyone: only the marks change, with Forecast Manage.

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Segmented, ErrorNote } from '@/components/staff/shared'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { PepperDay } from './PepperDay'
import { DayMark, markWords } from './DayMark'
import { moneyWords } from '@shared/channelSales.js'

const PERIODS = [{ value: 4, label: '4 weeks' }, { value: 8, label: '8 weeks' }, { value: 12, label: '12 weeks' }]
const shortDay = d => format(parseISO(d), 'EEE d MMM')
const pct = x => (x == null ? '' : `${Math.round(Math.abs(x) * 100)}%`)
const highLow = x => (x == null ? '' : Math.round(Math.abs(x) * 100) === 0 ? 'on the mark' : `${pct(x)} ${x > 0 ? 'high' : 'low'}`)

export function AccuracyTab({ venueId, canManage }) {
  const api = useApi()
  const [weeks, setWeeks] = useState(8)
  const [open, setOpen] = useState(null)
  const q = useQuery({
    queryKey: ['forecast-accuracy', venueId, weeks],
    queryFn: () => api.get(`/forecast/venues/${venueId}/accuracy?weeks=${weeks}`),
    enabled: !!venueId,
    staleTime: 30_000,
  })
  const data = q.data

  return (
    <div className="space-y-4" data-testid="fc-accuracy">
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={weeks} options={PERIODS} onChange={setWeeks} testid="fc-acc-weeks" />
        {data && <span className="text-sm text-muted-foreground">{format(parseISO(data.from), 'd MMM')} to {format(parseISO(data.to), 'd MMM yyyy')}</span>}
      </div>
      {!canManage && <ReadOnlyNotice what="the accuracy and the day marks" />}
      {q.isError && <ErrorNote error={q.error} />}
      {q.isLoading && <p className="text-sm text-muted-foreground">Loading...</p>}
      {data && <Body data={data} canManage={canManage} onOpen={setOpen} />}
      {open && <MissDetail venueId={venueId} miss={open} canManage={canManage} onClose={() => setOpen(null)} />}
    </div>
  )
}

function Body({ data, canManage, onOpen }) {
  const money = p => (p == null ? '' : moneyWords(Math.round(p), data.venue.currency))
  const h = data.head_to_head
  return (
    <>
      <Card title="How close the forecasts were" testid="fc-acc-measures">
        <div className="grid gap-3 p-4 md:grid-cols-3">
          <Measures title="Pepper at the day's start" m={data.pepper} testid="fc-acc-pepper"
            note="Each day against the figures Pepper had made before it started." />
          <Measures title="Your figures" m={data.yours} testid="fc-acc-yours"
            note="Each of your figures as it stood when its day started (its week at Weekly)." />
          <div className="rounded-lg border p-3 space-y-2" data-testid="fc-acc-h2h">
            <h3 className="text-sm font-semibold">Head to head</h3>
            <p className="text-xs text-muted-foreground">Only the figures you both had: Pepper when you entered yours.</p>
            {h.pepper.compared ? (
              <>
                <MeasureLines label="Pepper when you entered yours" m={h.pepper} />
                <MeasureLines label="Yours" m={h.yours} />
              </>
            ) : <p className="text-sm text-muted-foreground">No figures of yours entered after Pepper had made its own.</p>}
          </div>
        </div>
        {data.without_judgement?.judged_days > 0 && data.without_judgement.compared > 0 && (
          <p className="px-4 pb-3 text-xs text-muted-foreground" data-testid="fc-acc-without-judgement">
            Pepper without its judgement: {[data.without_judgement.words.off_by, data.without_judgement.words.high_low].filter(Boolean).join(', ').toLowerCase()}
            {' '}(its judgement moved {data.without_judgement.judged_days} of these {data.without_judgement.judged_days === 1 ? 'day' : 'days'}).
          </p>
        )}
      </Card>

      <Card title="By week" testid="fc-acc-weeks-card">
        <ByWeek data={data} />
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="By weekday" testid="fc-acc-weekday">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-muted-foreground"><th className="px-3 py-2 text-left font-medium">Day</th><th className="px-3 py-2 text-right font-medium">Pepper</th><th className="px-3 py-2 text-right font-medium">Yours</th></tr></thead>
            <tbody>
              {data.by_weekday.map(w => (
                <tr key={w.weekday} className="border-t" data-testid="fc-acc-weekday-row">
                  <td className="px-3 py-2">{w.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{offAndLean(w.pepper)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{offAndLean(w.yours)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
        <Card title="By channel" testid="fc-acc-channel">
          <table className="w-full text-sm">
            <thead><tr className="text-xs text-muted-foreground"><th className="px-3 py-2 text-left font-medium">Channel</th><th className="px-3 py-2 text-right font-medium">Pepper</th><th className="px-3 py-2 text-right font-medium">Yours</th></tr></thead>
            <tbody>
              {data.by_channel.map(c => (
                <tr key={c.key} className="border-t" data-testid="fc-acc-channel-row" data-channel={c.key}>
                  <td className="px-3 py-2">{c.label}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{offAndLean(c.pepper)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{c.yours ? offAndLean(c.yours) : <span className="text-xs text-muted-foreground">Not by channel</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="px-3 pb-3 text-xs text-muted-foreground">Yours only where you entered figures by channel: a total is judged on the total.</p>
        </Card>
      </div>

      <Card title="The days missed most" testid="fc-acc-misses">
        {data.misses.length ? (
          <ul className="divide-y">
            {data.misses.map(m => (
              <li key={m.day}>
                <button type="button" onClick={() => onOpen(m)} data-testid="fc-acc-miss" data-day={m.day}
                  className="w-full min-h-[48px] px-4 py-2 grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5 text-left hover:bg-muted touch-manipulation">
                  <span className="font-medium">{shortDay(m.day)}</span>
                  <span className="tabular-nums text-right">{money(m.actual)}</span>
                  <span className="text-xs text-muted-foreground">
                    {[m.pepper ? `Pepper ${missWords(m.pepper.miss, money)}` : 'Pepper had no figure',
                      m.yours ? `yours ${missWords(m.yours.miss, money)}` : null].filter(Boolean).join(', ')}
                  </span>
                  <span className="text-xs text-muted-foreground text-right">actual</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="px-4 py-3 text-sm text-muted-foreground">No days to compare yet.</p>}
        <p className="px-4 pb-3 text-xs text-muted-foreground">Ranked by pounds, never by per cent. Tap a day for Pepper's working at the day's start.</p>
      </Card>

      {data.waiting.length > 0 && (
        <Card title="Days still waiting" testid="fc-acc-waiting">
          <ul className="divide-y">
            {data.waiting.map(w => (
              <li key={w.day} className="px-4 py-2 text-sm" data-testid="fc-acc-wait" data-day={w.day}>
                <span className="font-medium">{shortDay(w.day)}</span>
                <span className="block text-xs text-muted-foreground">{w.reasons.map(r => `${r.label}: ${r.why}`).join('; ')}</span>
              </li>
            ))}
          </ul>
          <p className="px-4 pb-3 text-xs text-muted-foreground">A day is compared once every channel is in.</p>
        </Card>
      )}

      <Card title="Unusual days" testid="fc-acc-unusual">
        <div className="divide-y">
          {data.possibly_unusual.map(u => (
            <div key={u.day} className="px-4 py-3 space-y-2" data-testid="fc-acc-possibly" data-day={u.day}>
              <p className="text-sm"><span className="font-medium">{shortDay(u.day)}</span> <span className="tabular-nums text-muted-foreground">{money(u.actual)}</span></p>
              <p className="text-xs text-muted-foreground">
                Pepper's screen thinks this day may be unusual, so it is left out. {canManage ? 'Confirm it if it was an ordinary day.' : 'Someone with Manage can confirm it if it was an ordinary day.'}
              </p>
              <DayMark venueId={data.venue.id} day={u.day} mark={null} screened canManage={canManage} compact />
            </div>
          ))}
          {data.marks.map(m => (
            <div key={m.day} className="px-4 py-3 space-y-2" data-testid="fc-acc-marked" data-day={m.day} data-kind={m.kind}>
              <p className="text-sm">
                <span className="font-medium">{shortDay(m.day)}</span>{' '}
                {/* A day not in yet is Waiting with nothing counted, never a 0 (design 1.6). */}
                <span className="tabular-nums text-muted-foreground" data-testid="fc-acc-marked-actual">
                  {m.final === false ? (m.actual ? `${money(m.actual)}, not all in` : 'Waiting') : money(m.actual)}
                </span>
              </p>
              <p className="text-xs text-muted-foreground">{markWords(m)}{m.kind === 'unusual' ? '. Left out.' : '. Counted.'}</p>
              <DayMark venueId={data.venue.id} day={m.day} mark={m} screened={false} canManage={canManage} compact />
            </div>
          ))}
          {!data.possibly_unusual.length && !data.marks.length && (
            <p className="px-4 py-3 text-sm text-muted-foreground">No day in these weeks is marked or left out as possibly unusual.</p>
          )}
        </div>
        <p className="px-4 pb-3 text-xs text-muted-foreground">An unusual day is left out of the accuracy and of Pepper's history; a week holding one is left out of the weekly figures. {canManage ? 'Mark a day from its detail on the Week tab.' : 'Someone with Manage can mark a day from its detail on the Week tab.'}</p>
      </Card>

      {data.learning && (
        <Card title="What I have been getting wrong" testid="fc-acc-learning">
          {data.learning.hidden
            ? <p className="px-4 py-3 text-sm text-muted-foreground">Pepper's notes of {format(new Date(data.learning.made_at), 'd MMM')} say what it has been getting wrong, but they are written from every channel's sales, so only people who see every channel can read them.</p>
            : (
              <div className="px-4 py-3 space-y-1">
                <p className="text-sm" data-testid="fc-acc-learning-text">{data.learning.text}</p>
                <p className="text-xs text-muted-foreground">Pepper, in its notes on the week of {format(parseISO(data.learning.week_start), 'd MMM')}, written {format(new Date(data.learning.made_at), 'd MMM')}. Words only: Pepper's numbers correct a steady error by rule (the bias step).</p>
              </div>
            )}
        </Card>
      )}

      <p className="text-xs text-muted-foreground px-1">
        Final days only, against the actual sales as they are now: a late sync or a reopened check corrects the record.
        Sales after discounts, with VAT in, of the channels you can see.
        {data.includes_test_sales && <span data-testid="fc-acc-test-sales"> Includes the till&apos;s test sales.</span>}
      </p>
    </>
  )
}

function Measures({ title, m, note, testid }) {
  return (
    <div className="rounded-lg border p-3 space-y-2" data-testid={testid}>
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="text-xs text-muted-foreground">{note}</p>
      {m.compared ? <MeasureLines m={m} /> : <p className="text-sm text-muted-foreground">Nothing to compare yet.</p>}
      <p className="text-xs text-muted-foreground">{countWords(m)}</p>
    </div>
  )
}

function MeasureLines({ label, m }) {
  return (
    <div className="space-y-0.5 text-sm" data-testid="fc-acc-measure">
      {label && <p className="text-xs font-medium text-muted-foreground">{label}</p>}
      <p className="font-semibold">{m.words.off_by}</p>
      <p>{m.words.high_low}</p>
      <p>{m.words.close}</p>
    </div>
  )
}

function countWords(m) {
  const unit = m.span === 'week' ? 'weeks' : m.span === 'mixed' ? 'figures' : 'days'
  return [
    `${m.compared} ${unit} compared`,
    m.not_entered ? `${m.not_entered} not entered` : null,
    m.closed ? `${m.closed} closed` : null,
    m.unusual ? `${m.unusual} unusual left out` : null,
  ].filter(Boolean).join(', ')
}

function offAndLean(m) {
  if (!m || !m.compared || m.off_by == null) return <span className="text-xs text-muted-foreground">None</span>
  return (
    <span>
      {pct(m.off_by)} off
      <span className="block text-xs text-muted-foreground">{highLow(m.high_low)}</span>
    </span>
  )
}

function missWords(miss, money) {
  if (!miss) return 'spot on'
  return `${money(Math.abs(miss))} ${miss > 0 ? 'high' : 'low'}`
}

/** A row a week, each "off by" with a bar on one scale (no chart library). */
function ByWeek({ data }) {
  const all = data.by_week.flatMap(w => [w.pepper.off_by, w.yours.off_by]).filter(x => x != null)
  const top = Math.max(0.1, ...all)
  return (
    <div className="divide-y">
      {data.by_week.map(w => (
        <div key={w.week_start} className="px-4 py-2 grid grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 items-center" data-testid="fc-acc-week" data-week={w.week_start}>
          <span className="text-sm">
            {format(parseISO(w.week_start), 'd MMM')}
            <span className="block text-xs text-muted-foreground">{w.so_far ? 'So far' : w.level === 'week' ? 'Weekly' : ''}</span>
          </span>
          <span className="space-y-1 min-w-0">
            <Bar who="Pepper" m={w.pepper} top={top} className="bg-sky-500" />
            <Bar who="Yours" m={w.yours} top={top} className="bg-amber-500" />
          </span>
        </div>
      ))}
    </div>
  )
}

function Bar({ who, m, top, className }) {
  const has = m.compared > 0 && m.off_by != null
  return (
    <span className="grid grid-cols-[3.5rem_minmax(0,1fr)_3.5rem] items-center gap-2 text-xs" data-testid="fc-acc-bar" data-who={who.toLowerCase()}>
      <span className="text-muted-foreground">{who}</span>
      <span className="h-2.5 rounded-full bg-muted overflow-hidden">
        {has && <span className={cn('block h-full rounded-full', className)} style={{ width: `${Math.max(2, Math.min(100, (m.off_by / top) * 100))}%` }} />}
      </span>
      <span className="tabular-nums text-right">{has ? pct(m.off_by) : <span className="text-muted-foreground">None</span>}</span>
    </span>
  )
}

/** A missed day's detail: the week read with Pepper's run at the day's start. */
function MissDetail({ venueId, miss, canManage, onClose }) {
  const api = useApi()
  const q = useQuery({
    queryKey: ['forecast-week', venueId, miss.week_start, 'at', miss.pepper_at],
    queryFn: () => api.get(`/forecast/venues/${venueId}/weeks/${miss.week_start}?pepper_at=${encodeURIComponent(miss.pepper_at)}`),
    staleTime: 30_000,
  })
  if (!q.data) {
    if (q.isError) {
      return (
        <div className="fixed inset-x-4 bottom-4 z-50 flex items-start gap-2 rounded-lg border bg-background p-2 shadow-lg" role="alert" data-testid="fc-acc-miss-error">
          <div className="min-w-0 flex-1"><ErrorNote error={q.error} /></div>
          <button type="button" onClick={onClose} data-testid="fc-acc-miss-error-close"
            className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Close</button>
        </div>
      )
    }
    return null
  }
  return <PepperDay data={q.data} day={miss.day} yours={miss.yours ? miss.yours.forecast : null} canManage={canManage} onClose={onClose} />
}

function Card({ title, testid, children }) {
  return (
    <section className="rounded-xl border bg-background" data-testid={testid}>
      <div className="section-head px-4 py-2 rounded-t-xl"><h2 className="text-sm font-semibold">{title}</h2></div>
      {children}
    </section>
  )
}
