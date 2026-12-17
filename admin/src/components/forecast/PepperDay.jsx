// src/components/forecast/PepperDay.jsx
//
// A day's detail on the Forecast page's Week tab (docs/FORECAST.md 8.2 and
// 5.8, step F3), opened by tapping the day's name or Pepper's figure:
//   - Pepper's figure with each step and what it added (the pounds only for
//     someone who sees every channel: the steps are the venue's whole day;
//     others get the words), the quality, the flags, the channel split
//   - last year's matched day (a holiday matched to the same holiday) and
//     what it took, bookings against recent weeks and last year (cover
//     counts only with Bookings View: the API leaves them out) and when
//     Pepper read them, the weather (Local info's now, then as it was when
//     Pepper made its figures), and the day's Local info entries as they
//     are now, the ones the day's head marks, each Pepper didn't read
//     marked so (both from Local info's own route, with Local info View
//     only: useWeekLocal() in dayHead.jsx; the API leaves the entries Pepper
//     read out of the run without it too)
//   - the manager's figure, the actual by channel with ex VAT ("Waiting"
//     with the reason, never a 0, for a day or channel not in yet: design
//     1.6, as the grid's Actual row)
//   - for Manage on a day that has ended: Mark unusual (with a reason),
//     Confirm ordinary on a day Pepper's screen left out, Clear the mark
//     (DayMark.jsx). A mark reaches Pepper's next run, never the run on screen.
// Opened from the Accuracy tab's misses (step F4), `data` is the week read
// with ?pepper_at= the day's start (data.pepper_at): Pepper's figure is the
// one it had when the day started, and the section says so. The bias step
// (Pepper's recent error, 5.4 step 8) is one of the steps, and so is
// Pepper's judgement (step F5: the adjustments its weekly notes kept, each
// with its reason). The day's note and flags from Pepper's notes, and the
// verdict of the latest review of the manager's figures, show under Pepper's
// figure when the person may read them.

import { format, parseISO } from 'date-fns'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/staff/shared'
import { DayMark } from './DayMark'
import { moneyWords } from '@shared/channelSales.js'
import { verdictsByDay, reviewChannels, VERDICT_CLS } from './PepperNotes'
import { useWeekLocal, weatherWords, missingWords, SEV_WORDS } from './dayHead'

const QUALITY_LABEL = { full: 'Full', partial: 'Partial', rough: 'Rough', none: 'None' }
const KIND_LABEL = { events: 'Event', traffic: 'Traffic', incidents: 'Incident', weather: 'Weather' }
// The kinds of Local info entry a run reads (inputs.events, proposalInput()).
const PEPPER_READS = ['events', 'traffic', 'incidents']
const longDay = d => format(parseISO(d), 'EEEE d MMMM yyyy')

export function PepperDay({ data, day, yours: typed, canManage, onClose }) {
  const yours = Number.isFinite(typed) ? typed : null
  const currency = data.venue.currency
  const money = p => (p == null ? '' : moneyWords(p, currency))
  const labelOf = key => data.channels.find(c => c.key === key)?.label || key
  const pepper = data.pepper
  const x = pepper?.days?.[day] || null
  const inputs = x?.inputs || null
  const mark = data.marks?.[day] || null
  const screened = (pepper?.screened || []).includes(day)
  const ended = day < data.today
  const actual = data.actual?.[day]
  const ly = data.last_year?.[day]
  // Not the run's holiday name: 27 to 31 December are named by their date,
  // which the title has already (readWeek() leaves them out of holidays).
  const holiday = data.holidays?.[day] || null
  // A day gone that waits with nothing counted shows Waiting, not £0; a
  // channel that waits with nothing counted too. Today's 0 is a figure.
  const actualWaiting = !!actual && !actual.final && !actual.so_far && !actual.total_pence
  const channelWaiting = key => !!actual?.waiting?.[key] && !actual.channels?.[key]
  // Pepper's words on the day (F5): none from the run read at a day's start.
  const notes = !data.pepper_at && data.notes && !data.notes.hidden ? data.notes : null
  const dayNote = notes?.days?.find(n => n.day === day)?.note || null
  const dayFlags = (notes?.flags || []).filter(f => f.day === day)
  const verdict = data.pepper_at ? null : verdictsByDay(data.review)[day] || null
  // The day's Local info now (Local info View only), as the day's head shows it.
  const local = useWeekLocal(data.venue.id, data.week_start)
  const liveWeather = local.days[day]?.weather || null
  const entries = local.days[day]?.entries || []
  const read = new Set((inputs?.events || []).map(e => e.id).filter(Boolean))
  const madeAt = pepper ? format(new Date(pepper.made_at), 'EEE d MMM, HH:mm') : null

  return (
    <Modal title={longDay(day)} onClose={onClose}>
      <div data-testid="fc-day-detail" data-day={day} className="space-y-4 text-sm">
        {(holiday || data.closed?.[day]) && (
          <p className="text-xs text-muted-foreground">
            {[holiday, data.closed?.[day] ? 'Closed on the schedule' : null].filter(Boolean).join(' · ')}
          </p>
        )}

        <Section title={data.pepper_at ? "Pepper at the day's start" : "Pepper's figure"} right={x?.figure != null ? <span className="tabular-nums" data-testid="fc-detail-figure">{money(x.figure)}</span> : null}>
          {data.pepper_at && pepper && (
            <p className="text-xs text-muted-foreground" data-testid="fc-detail-run-at">
              The figures Pepper made {format(new Date(pepper.made_at), 'EEE d MMM, HH:mm')}, the last before the day started.
            </p>
          )}
          {!pepper && <p className="text-muted-foreground" data-testid="fc-detail-missing">{data.pepper_at ? 'Pepper had no figures for this day when it started.' : missingWords(data, null)}</p>}
          {pepper && !x && <p className="text-muted-foreground">Pepper has no figure for this day.</p>}
          {x && (
            <>
              {x.figure == null
                ? <p className="text-muted-foreground">{x.flags?.[0] || pepper.quality_words}</p>
                : (
                  <ol className="space-y-2" data-testid="fc-detail-steps">
                    {x.steps.map(s => (
                      <li key={s.key} className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3" data-testid="fc-detail-step" data-step={s.key}>
                        <span className="font-medium">{s.label}</span>
                        <span className="tabular-nums text-right">{s.pence == null ? '' : signed(s.pence, s.key, money)}</span>
                        <span className="col-span-2 text-xs text-muted-foreground">{s.words}</span>
                      </li>
                    ))}
                  </ol>
                )}
              {x.figure != null && !data.sees_every && (
                <p className="text-xs text-muted-foreground">Pepper's figure for the channels you can see. The steps are worked out on the venue's whole day, so their pounds are left out.</p>
              )}
              {Object.keys(x.channels || {}).length > 0 && x.figure != null && !x.closed && (
                <div className="pt-2 border-t space-y-1" data-testid="fc-detail-channels">
                  {Object.entries(x.channels).map(([ch, p]) => (
                    <div key={ch} className="flex items-baseline justify-between gap-2">
                      <span>{labelOf(ch)}</span><span className="tabular-nums">{money(p)}</span>
                    </div>
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                {QUALITY_LABEL[x.quality] || x.quality}{x.quality_words ? `: ${x.quality_words}` : ''}
              </p>
              {x.flags?.length > 0 && x.figure != null && (
                <ul className="list-disc pl-5 text-xs text-muted-foreground space-y-0.5" data-testid="fc-detail-flags">
                  {x.flags.map((f, i) => <li key={i}>{f}</li>)}
                </ul>
              )}
            </>
          )}
        </Section>

        {(dayNote || dayFlags.length > 0 || verdict) && (
          <Section title="Pepper's notes">
            <div data-testid="fc-detail-notes" className="space-y-1">
              {dayNote && <p>{dayNote}</p>}
              {dayFlags.map((f, i) => <p key={i} className="text-xs text-muted-foreground">{f.text}</p>)}
              {verdict && (
                <p data-testid="fc-detail-verdict">
                  <span className={cn('mr-2 rounded-full border px-2 py-0.5 text-xs', VERDICT_CLS[verdict.verdict])}>
                    Your figure {verdict.verdict}{reviewChannels(data.review) ? ` (on ${reviewChannels(data.review)} only)` : ''}
                  </span>
                  {verdict.why}
                </p>
              )}
            </div>
          </Section>
        )}

        <Section title="Last year">
          {ly ? (
            <div className="flex items-baseline justify-between gap-2">
              <span>
                {format(parseISO(ly.day), 'EEE d MMM yyyy')}
                <span className="block text-xs text-muted-foreground">{ly.holiday ? `${ly.holiday.name} last year` : 'The same weekday 52 weeks back'}</span>
              </span>
              <span className={cn('tabular-nums', !ly.final && 'text-muted-foreground')}>{money(ly.total_pence)}</span>
            </div>
          ) : <p className="text-muted-foreground">No day to compare.</p>}
        </Section>

        {x?.bookings && (
          <Section title="Bookings">
            <p data-testid="fc-detail-bookings">{x.bookings.words}</p>
            <p className="text-xs text-muted-foreground" data-testid="fc-detail-bookings-at">As Pepper read them on {madeAt}.</p>
            {x.bookings.booked != null && (
              <p className="text-xs text-muted-foreground">
                {x.bookings.booked} covers booked{x.bookings.usual != null ? `; usually about ${x.bookings.usual} by now` : ''}.
                {x.bookings.last_year?.booked != null ? ` Last year's day had ${x.bookings.last_year.booked} booked by now.` : ''}
              </p>
            )}
          </Section>
        )}

        {(liveWeather || x?.weather || inputs?.weather) && (
          <Section title="Weather">
            {liveWeather && <p data-testid="fc-detail-weather-now">Local info now: {weatherWords(liveWeather)}</p>}
            {(x?.weather || inputs?.weather) && (
              <div data-testid="fc-detail-weather-run">
                <p className="text-xs font-medium text-muted-foreground">When Pepper made its figures</p>
                <p>{x?.weather?.words || weatherLine(inputs.weather)}</p>
                {x?.weather?.words && inputs?.weather && <p className="text-xs text-muted-foreground">{weatherLine(inputs.weather)}</p>}
              </div>
            )}
          </Section>
        )}

        {entries.length > 0 && (
          <Section title="Local info">
            <ul className="space-y-1" data-testid="fc-detail-events">
              {entries.map(e => (
                <li key={e.id} data-testid="fc-detail-event" data-severity={e.severity || 'info'}>
                  {e.title || KIND_LABEL[e.kind] || e.kind}
                  <span className="block text-xs text-muted-foreground">
                    {[KIND_LABEL[e.kind] || e.kind, SEV_WORDS[e.severity]].filter(Boolean).join(', ')}
                  </span>
                  {inputs && PEPPER_READS.includes(e.kind) && !read.has(e.id) && (
                    <span className="block text-xs text-muted-foreground italic" data-testid="fc-detail-event-after">Added after Pepper's figures were made.</span>
                  )}
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Your forecast" right={<span className="tabular-nums" data-testid="fc-detail-yours">{yours == null ? '' : money(yours)}</span>}>
          {yours == null && <p className="text-muted-foreground">No figure of yours for this day.</p>}
        </Section>

        {day <= data.today && (
          <Section title={day === data.today ? 'Actual so far' : 'Actual'}
            right={actual ? <span className={cn('tabular-nums', actualWaiting && 'text-muted-foreground font-normal')} data-testid="fc-detail-actual-total">{actualWaiting ? 'Waiting' : money(actual.total_pence)}</span> : null}>
            {!actual && <p className="text-muted-foreground">Not in yet.</p>}
            {actual && (
              <div className="space-y-1" data-testid="fc-detail-actual" data-waiting={actualWaiting ? '1' : '0'}>
                {data.channels.filter(c => actual.channels?.[c.key] != null || actual.waiting?.[c.key]).map(c => (
                  <div key={c.key} className="flex items-baseline justify-between gap-2" data-testid="fc-detail-actual-channel" data-channel={c.key}>
                    <span>{c.label}{actual.waiting?.[c.key] && <span className="block text-xs text-muted-foreground">{actual.waiting[c.key]}</span>}</span>
                    <span className={cn('tabular-nums', channelWaiting(c.key) && 'text-muted-foreground')}>{channelWaiting(c.key) ? 'Waiting' : money(actual.channels?.[c.key] || 0)}</span>
                  </div>
                ))}
                {!actualWaiting && <p className="text-xs text-muted-foreground">{money(actual.ex_vat_pence || 0)} ex VAT</p>}
              </div>
            )}
          </Section>
        )}

        {ended && (canManage || mark) && (
          <Section title="Pepper's history">
            <DayMark venueId={data.venue.id} day={day} mark={mark} screened={screened} canManage={canManage} />
          </Section>
        )}
        {data.includes_test_sales && <p className="text-xs text-muted-foreground">Includes the till&apos;s test sales.</p>}
      </div>
    </Modal>
  )
}

function Section({ title, right, children }) {
  return (
    <section className="rounded-lg border">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">{title}</h3>
        {right && <span className="text-sm font-semibold">{right}</span>}
      </div>
      <div className="px-3 py-2 space-y-2">{children}</div>
    </section>
  )
}

/** A step's pounds: the base as it is, the others with a sign. */
function signed(pence, key, money) {
  if (key === 'base' || key === 'closed') return money(pence)
  if (pence === 0) return money(0)
  return (pence > 0 ? '+' : '-') + money(Math.abs(pence))
}

/** The day's weather from the run's inputs: "wet: Rain, 6 to 11°C, 6 mm". */
function weatherLine(w) {
  if (!w) return ''
  return [w.class, w.summary].filter(Boolean).join(': ')
}
