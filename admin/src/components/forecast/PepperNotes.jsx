// src/components/forecast/PepperNotes.jsx
//
// Pepper's words on the Forecast page's Week tab (docs/FORECAST.md 5.9, 6.3
// and 8.2, step F5), under the grid card. The numbers never wait on them:
// with Pepper off or the allowance spent the grid, the steps and the
// accuracy all still show, and this says why in a line.
//   PepperNotes   the week's notes (data.notes): the summary, each day's
//                 note, the flags, the judgement adjustments with their
//                 reasons, when written (overnight, or by whom), and Ask
//                 Pepper (Use, for someone who sees every channel: the notes
//                 are written from the whole day's takings, decision D5;
//                 POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/notes,
//                 which answers the whole week). Someone who can't see every
//                 channel gets when they were written, never the words.
//   PepperReview  Ask Pepper about my forecast (Use): the draft's figures,
//                 saved or not (POST .../review), and the latest review
//                 (data.review): one overall line and, for each day it
//                 lists, the verdict, why, the figures and Use Pepper's
//                 figure, which changes the draft only (then Save or Discard).
//   verdictsByDay(review)  { [day]: { verdict, why } } for the grid's row.
//   reviewChannels(review) the channels a review was written from, in words
//                 (null: every channel). A review asked by someone who sees
//                 some channels is on their figures: the card, the Pepper
//                 says row and the day detail say so beside its verdicts.
// Ask Pepper is offered for the weeks Pepper makes figures for (this week
// and the next PROPOSE_WEEKS_AHEAD, proposal.can_propose): the route refuses
// the others. On a week with no figures of Pepper's the review card says why,
// in what is true for that week and person (missingWords(), outstanding 235),
// and points at Make Pepper's figures only where the button is.

import { format, parseISO } from 'date-fns'
import { Sparkles, MessageSquare, ArrowDownToLine } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ErrorNote } from '@/components/staff/shared'
import { moneyWords, channelLabel } from '@shared/channelSales.js'
import { causeWords, PROPOSE_WEEKS_AHEAD } from '@shared/salesForecast.js'
import { missingWords } from './dayHead'

const FLAG_LABEL = { event: 'Event', closure: 'Closure', holiday: 'Holiday', weather: 'Weather', bookings: 'Bookings', data: 'Data', other: 'Note' }
const shortDay = d => format(parseISO(d), 'EEE d MMM')
const madeWords = (row, overnight) => `${format(new Date(row.made_at), 'EEE d MMM, HH:mm')}${row.made_by_name ? ' by ' + row.made_by_name : overnight ? ', overnight' : ''}`

/** The channels a review's figures and verdicts are on, in words, or null when they are every channel's. */
export function reviewChannels(review) {
  return review && !review.hidden && Array.isArray(review.seen) ? review.seen.map(ch => channelLabel(ch)).join(', ') : null
}

/** The verdict of each day the latest review lists (none when it is hidden). */
export function verdictsByDay(review) {
  if (!review || review.hidden) return {}
  return Object.fromEntries((review.days || []).filter(x => x.verdict).map(x => [x.day, { verdict: x.verdict, why: x.why }]))
}

export const VERDICT_CLS = {
  'looks high': 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  'looks low': 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
  fair: 'border-green-300 bg-green-50 text-green-900 dark:border-green-800 dark:bg-green-950/40 dark:text-green-200',
}

/** Why Ask Pepper can't be pressed, as a line, or null. */
function offLine(data) {
  if (data.ai && !data.ai.on) return `${data.ai.why} Pepper's figures and steps above don't need it.`
  return null
}

export function PepperNotes({ data, canUse, allStarted, asking, onAsk, error }) {
  const n = data.notes
  const state = data.notes_state || {}
  const off = offLine(data)
  const failed = state.error && state.error_week === data.week_start ? state.error : null
  const inWindow = !!data.proposal?.can_propose
  const canAsk = canUse && data.sees_every && !off && !allStarted && inWindow
  return (
    <section className="rounded-xl border bg-background" data-testid="fc-notes">
      <div className="section-head px-4 py-2 flex flex-wrap items-center gap-2 rounded-t-xl">
        <h2 className="text-sm font-semibold mr-auto">Pepper's notes</h2>
        {canAsk && (
          <button type="button" onClick={onAsk} disabled={asking} data-testid="fc-notes-ask"
            className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border bg-background text-sm text-foreground touch-manipulation hover:bg-muted disabled:opacity-50">
            <Sparkles className="w-4 h-4" /> {asking ? 'Pepper is writing...' : n ? 'Ask Pepper again' : 'Ask Pepper'}
          </button>
        )}
      </div>
      <div className="px-4 py-3 space-y-3 text-sm">
        {off && <p className="text-xs text-muted-foreground" data-testid="fc-notes-off">{off}</p>}
        {failed && <p className="text-xs text-amber-800 dark:text-amber-300" data-testid="fc-notes-error">Pepper's weekly notes on this week weren't written: {failed}</p>}
        {canUse && data.sees_every && !off && !allStarted && !inWindow && (
          <p className="text-xs text-muted-foreground" data-testid="fc-notes-window">Pepper writes notes for the current week and the next {PROPOSE_WEEKS_AHEAD} weeks, the weeks it makes figures for.</p>
        )}
        {canUse && !data.sees_every && !n?.hidden && (
          <p className="text-xs text-muted-foreground">Pepper writes its notes from every channel's sales, so asking for them needs view of every channel.</p>
        )}
        {!n && (
          <p className="text-muted-foreground" data-testid="fc-notes-none">
            Pepper hasn't written notes on this week yet.
            {state.on ? ' It writes them each Thursday for the week after.' : " Its weekly notes are off for this venue (Settings)."}
          </p>
        )}
        {n?.hidden && (
          <p className="text-muted-foreground" data-testid="fc-notes-hidden">
            Pepper wrote notes on this week {madeWords(n, true)}. They are about every channel's sales, so they are for people who see every channel.
          </p>
        )}
        {n && !n.hidden && <NotesBody data={data} n={n} />}
        {error && <ErrorNote error={error} />}
      </div>
    </section>
  )
}

function NotesBody({ data, n }) {
  const judged = n.adjustments || []
  const money = p => moneyWords(p, data.venue.currency)
  return (
    <div className="space-y-3" data-testid="fc-notes-body">
      {n.summary && <p data-testid="fc-notes-summary">{n.summary}</p>}
      {n.days?.length > 0 && (
        <ul className="space-y-1" data-testid="fc-notes-days">
          {n.days.map(x => (
            <li key={x.day} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2">
              <span className="font-medium">{shortDay(x.day)}</span><span>{x.note}</span>
            </li>
          ))}
        </ul>
      )}
      {n.flags?.length > 0 && (
        <div className="space-y-1" data-testid="fc-notes-flags">
          <h3 className="text-xs font-semibold text-muted-foreground">What the numbers can't know</h3>
          <ul className="space-y-1">
            {n.flags.map((f, i) => (
              <li key={i} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2">
                <span className="font-medium">{shortDay(f.day)}</span>
                <span><span className="mr-1 rounded border px-1.5 py-0.5 text-[11px] text-muted-foreground">{FLAG_LABEL[f.kind] || 'Note'}</span>{f.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="space-y-1" data-testid="fc-notes-judgement">
        <h3 className="text-xs font-semibold text-muted-foreground">Pepper's judgement</h3>
        {judged.length ? (
          <ul className="space-y-1">
            {judged.map((a, i) => {
              const applied = (data.pepper?.days?.[a.day]?.judgement || []).find(j => j.pct === a.pct && j.reason === a.reason && j.channel === a.channel)
              return (
                <li key={i} className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-2" data-testid="fc-notes-adjustment" data-day={a.day}>
                  <span className="font-medium">{shortDay(a.day)}</span>
                  <span>
                    <span className="font-medium tabular-nums">{a.pct > 0 ? '+' : ''}{a.pct}%</span>
                    {a.channel !== 'all' && ` on ${channelLabel(a.channel)}`}: {a.reason}
                    {a.cause && <span className="text-muted-foreground"> ({causeWords(a.cause)})</span>}
                    {applied?.pence != null && (
                      <span className="block text-xs text-muted-foreground">
                        {applied.pence >= 0 ? '+' : '-'}{money(Math.abs(applied.pence))} on Pepper's figure
                        {applied.less_bookings ? `, less the ${money(applied.less_bookings)} the bookings already ${a.pct > 0 ? 'add' : 'take off'}` : ''}
                      </span>
                    )}
                  </span>
                </li>
              )
            })}
          </ul>
        ) : <p className="text-xs text-muted-foreground">None: Pepper's figures are the steps alone this week.</p>}
        <p className="text-xs text-muted-foreground">
          Pepper moves a day only for what its steps can't count (a Local info event, a closure next to the day, a holiday with no last year,
          sales not in yet), by 20% at most. Never for the weather or the bookings: they are steps already.
        </p>
      </div>
      <p className="text-xs text-muted-foreground" data-testid="fc-notes-made">Written {madeWords(n, true)}.</p>
    </div>
  )
}

export function PepperReview({ data, canUse, allStarted, reviewing, onReview, onUse, error }) {
  const r = data.review
  const off = offLine(data)
  const money = p => (p == null ? 'none' : moneyWords(p, data.venue.currency))
  const canAsk = canUse && !!data.pepper && !off && !allStarted
  const scope = reviewChannels(r)
  return (
    <section className="rounded-xl border bg-background" data-testid="fc-review">
      <div className="section-head px-4 py-2 flex flex-wrap items-center gap-2 rounded-t-xl">
        <h2 className="text-sm font-semibold mr-auto">Pepper on your forecast</h2>
        {canAsk && (
          <button type="button" onClick={onReview} disabled={reviewing} data-testid="fc-review-ask"
            className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border bg-background text-sm text-foreground touch-manipulation hover:bg-muted disabled:opacity-50">
            <MessageSquare className="w-4 h-4" /> {reviewing ? 'Pepper is reading...' : 'Ask Pepper about my forecast'}
          </button>
        )}
      </div>
      <div className="px-4 py-3 space-y-3 text-sm">
        {!data.pepper && (
          <p className="text-xs text-muted-foreground" data-testid="fc-review-missing">
            {canUse && data.proposal?.can_propose
              ? "Pepper needs its own figures for this week first: Make Pepper's figures above."
              : `Pepper reviews your figures against its own, so it can't review this week${data.proposal?.past ? '' : ' yet'}. ${missingWords(data, canUse)}`}
          </p>
        )}
        {!canUse && data.pepper && !off && !allStarted && (
          <p className="text-xs text-muted-foreground" data-testid="fc-review-who">Someone with Use can ask Pepper about this week's forecast.</p>
        )}
        {!r && <p className="text-muted-foreground">Pepper compares your figures, saved or not, with its own, last year and your record, and says which days look high or low. It changes no figure.</p>}
        {r?.hidden && <p className="text-muted-foreground" data-testid="fc-review-hidden">Pepper reviewed this week's forecast {madeWords(r, false)} for someone who sees other channels.</p>}
        {r && !r.hidden && (
          <div className="space-y-2" data-testid="fc-review-body">
            {r.overall && <p data-testid="fc-review-overall">{r.overall}</p>}
            {scope && (
              <p className="text-xs text-muted-foreground" data-testid="fc-review-scope">
                On {scope} only: {r.made_by_name || 'the person who asked'} sees those channels, so these figures and verdicts are theirs, not the whole day's.
              </p>
            )}
            {r.days?.length ? (
              <ul className="divide-y rounded-lg border">
                {r.days.map(x => {
                  const started = r.span === 'week' ? data.week_started : !!data.started[x.day]
                  return (
                    <li key={x.day} className="px-3 py-2 space-y-1" data-testid="fc-review-day" data-day={x.day} data-verdict={x.verdict || ''}>
                      <p className="flex flex-wrap items-center gap-2">
                        <span className="font-medium">{r.span === 'week' ? 'The week' : shortDay(x.day)}</span>
                        {x.verdict && <span className={cn('rounded-full border px-2 py-0.5 text-xs', VERDICT_CLS[x.verdict])}>{x.verdict}</span>}
                      </p>
                      {x.why && <p>{x.why}</p>}
                      <p className="text-xs text-muted-foreground tabular-nums">
                        Yours {money(x.yours)}, Pepper {money(x.pepper)}{x.last_year != null ? `, last year ${money(x.last_year)}` : ''}
                      </p>
                      {canUse && !started && x.pepper != null && (
                        <button type="button" onClick={() => onUse(x.day, r.span)} data-testid="fc-review-use" data-day={x.day}
                          className="h-12 px-3 inline-flex items-center gap-2 rounded-lg border text-sm touch-manipulation hover:bg-muted">
                          <ArrowDownToLine className="w-4 h-4" /> Use Pepper's figure
                        </button>
                      )}
                    </li>
                  )
                })}
              </ul>
            ) : <p className="text-muted-foreground">No day stood out: your figures are close to Pepper's.</p>}
            <p className="text-xs text-muted-foreground">
              Asked {madeWords(r, false)}, on the figures as they were then. Use Pepper's figure changes your draft only: Save or Discard it above.
              Pepper can't know what you know (a private hire, a promotion, a staff shortage).
            </p>
          </div>
        )}
        {error && <ErrorNote error={error} />}
      </div>
    </section>
  )
}
