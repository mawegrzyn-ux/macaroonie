// src/components/forecast/PepperDay.jsx
//
// A day's detail on the Forecast page's Week tab (docs/FORECAST.md 8.2 and
// 5.8, step F3), opened by tapping the day's name or Pepper's figure:
//   - Pepper's figure with each step and what it added (the pounds only for
//     someone who sees every channel: the steps are the venue's whole day;
//     others get the words), the quality, the flags, the channel split
//   - last year's matched day (a holiday matched to the same holiday) and
//     what it took, bookings against recent weeks and last year (cover
//     counts only with Bookings View: the API leaves them out), the
//     weather, the day's Local info entries
//   - the manager's figure, the actual by channel with ex VAT ("Waiting"
//     with the reason, never a 0, for a day or channel not in yet: design
//     1.6, as the grid's Actual row)
//   - for Manage on a day that has ended: Mark unusual (with a reason),
//     Confirm ordinary on a day Pepper's screen left out, Clear the mark
//     (PUT and DELETE /api/forecast/venues/:venueId/days/:day/mark). A mark
//     reaches Pepper's next run, never the run on screen.

import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Modal, ErrorNote } from '@/components/staff/shared'
import { moneyWords } from '@shared/channelSales.js'

const QUALITY_LABEL = { full: 'Full', partial: 'Partial', rough: 'Rough', none: 'None' }
const KIND_LABEL = { events: 'Event', traffic: 'Traffic', incidents: 'Incident' }
const longDay = d => format(parseISO(d), 'EEEE d MMMM yyyy')

export function PepperDay({ data, day, yours: typed, canManage, onClose }) {
  const yours = Number.isFinite(typed) ? typed : null
  const api = useApi()
  const qc = useQueryClient()
  const [reasonOpen, setReasonOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)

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

  async function setMark(kind) {
    setBusy(true)
    setError(null)
    try {
      await api.put(`/forecast/venues/${data.venue.id}/days/${day}/mark`, { kind, reason: kind === 'unusual' ? reason.trim() || null : null })
      setReasonOpen(false)
      setReason('')
      await qc.invalidateQueries({ queryKey: ['forecast-week', data.venue.id] })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  async function clearMark() {
    setBusy(true)
    setError(null)
    try {
      await api.delete(`/forecast/venues/${data.venue.id}/days/${day}/mark`)
      await qc.invalidateQueries({ queryKey: ['forecast-week', data.venue.id] })
    } catch (e) {
      setError(e)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal title={longDay(day)} onClose={onClose}>
      <div data-testid="fc-day-detail" data-day={day} className="space-y-4 text-sm">
        {(holiday || data.closed?.[day]) && (
          <p className="text-xs text-muted-foreground">
            {[holiday, data.closed?.[day] ? 'Closed on the schedule' : null].filter(Boolean).join(' · ')}
          </p>
        )}

        <Section title="Pepper's figure" right={x?.figure != null ? <span className="tabular-nums" data-testid="fc-detail-figure">{money(x.figure)}</span> : null}>
          {!pepper && <p className="text-muted-foreground">Pepper has no figures for this week yet.</p>}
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
            {x.bookings.booked != null && (
              <p className="text-xs text-muted-foreground">
                {x.bookings.booked} covers booked{x.bookings.usual != null ? `; usually about ${x.bookings.usual} by now` : ''}.
                {x.bookings.last_year?.booked != null ? ` Last year's day had ${x.bookings.last_year.booked} booked by now.` : ''}
              </p>
            )}
          </Section>
        )}

        {(x?.weather || inputs?.weather) && (
          <Section title="Weather">
            <p>{x?.weather?.words || weatherLine(inputs.weather)}</p>
            {x?.weather?.words && inputs?.weather && <p className="text-xs text-muted-foreground">{weatherLine(inputs.weather)}</p>}
          </Section>
        )}

        {inputs?.events?.length > 0 && (
          <Section title="Local info">
            <ul className="space-y-1" data-testid="fc-detail-events">
              {inputs.events.map((e, i) => (
                <li key={e.id || i}>
                  {e.title || KIND_LABEL[e.kind] || e.kind}
                  <span className="block text-xs text-muted-foreground">{KIND_LABEL[e.kind] || e.kind}{e.severity && e.severity !== 'info' ? `, ${e.severity}` : ''}</span>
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
            {mark && (
              <p data-testid="fc-detail-mark" data-kind={mark.kind}>
                {mark.kind === 'unusual' ? 'Marked unusual' : 'Confirmed ordinary'}
                {mark.by_name ? ` by ${mark.by_name}` : ''}{mark.at ? `, ${format(new Date(mark.at), 'd MMM')}` : ''}
                {mark.reason ? `: ${mark.reason}` : ''}
              </p>
            )}
            {!mark && screened && <p>Pepper's screen thinks this day may be unusual, so it leaves it out. Confirm it if it was an ordinary day.</p>}
            {!mark && !screened && <p className="text-muted-foreground">Pepper uses this day in its history.</p>}
            {canManage && (
              <>
                <p className="text-xs text-muted-foreground">A mark changes Pepper's next run, not the figures on screen.</p>
                {reasonOpen ? (
                  <div className="space-y-2">
                    <label className="block">
                      <span className="block text-xs font-medium text-muted-foreground mb-1">Why was it unusual? (optional)</span>
                      <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} data-testid="fc-mark-reason"
                        className="h-12 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation" placeholder="A private hire, a power cut" />
                    </label>
                    <div className="flex flex-wrap gap-2">
                      <button type="button" disabled={busy} onClick={() => setMark('unusual')} data-testid="fc-mark-save"
                        className="h-12 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">Save</button>
                      <button type="button" onClick={() => setReasonOpen(false)}
                        className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {mark?.kind !== 'unusual' && (
                      <button type="button" disabled={busy} onClick={() => setReasonOpen(true)} data-testid="fc-mark-unusual"
                        className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Mark unusual</button>
                    )}
                    {screened && mark?.kind !== 'ordinary' && (
                      <button type="button" disabled={busy} onClick={() => setMark('ordinary')} data-testid="fc-mark-ordinary"
                        className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Confirm ordinary</button>
                    )}
                    {mark && (
                      <button type="button" disabled={busy} onClick={clearMark} data-testid="fc-mark-clear"
                        className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Clear the mark</button>
                    )}
                  </div>
                )}
              </>
            )}
            {error && <ErrorNote error={error} />}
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
