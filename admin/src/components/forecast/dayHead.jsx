// src/components/forecast/dayHead.jsx
//
// What the Forecast page's Week grid shows under each day's name
// (docs/FORECAST.md 8.2, outstanding 219), and the words for a week Pepper
// has no figures for (outstanding 235). Used by ForecastWeek.jsx (the day
// heads, the legend, Pepper's line), PepperDay.jsx (the day's detail) and
// PepperNotes.jsx (the review card).
//
//   useWeekLocal(venueId, week)   the week's Local info through Local info's
//                                 own public hook (useLocalInfoItems(), which
//                                 reads GET /api/local-info/items, gated on
//                                 Local info View; the query cache is Local
//                                 info's): { sees, days: { [day]: { weather,
//                                 entries } } }, with the calendar's rules
//                                 (itemOnDay(), sortDayItems(),
//                                 isWeatherDay()): the weather is the day's
//                                 first captured weather day, as the calendar
//                                 picks it; the entries are the rest that are
//                                 not captured weather days (a weather
//                                 warning typed in stays an entry). Without
//                                 Local info View nothing is asked and `days`
//                                 is empty.
//   HeadWeather, LocalMark, PaceChip
//                                 the head's parts: the weather's icon and
//                                 high in its severity colour, one mark for
//                                 the loudest of the entries and the weather
//                                 (a red triangle for a warning, a filled
//                                 amber dot for worth knowing, a hollow ring
//                                 for other entries: the shape says it as
//                                 well as the colour), and the bookings
//                                 pace from Pepper's run (covers booked
//                                 against the usual by now). Nothing relies
//                                 on hover: the head's label, the legend and
//                                 the day's detail say it all in words.
//   paceOf(x), headWords(...)     the pace of a run's day; the head's words
//   weatherWords(it), WEATHER_ICON
//                                 copied from pages/LocalInfo.jsx (its
//                                 weatherWords() and WEATHER_SEV's icon
//                                 colours), so the page says the weather as
//                                 the calendar does. Local info could make
//                                 them public and this copy would go.
//   missingWords(data, canUse)    why the week has no figures of Pepper's, in
//                                 what is true for that week and person: a
//                                 past week; this week and next, made
//                                 overnight; a week in the window, made
//                                 overnight from a date; a week beyond it,
//                                 made from a date. The dates come from the
//                                 week's answer (proposal), never worked out
//                                 here. canUse true adds the Make button,
//                                 false who can press it, null neither (the
//                                 day's detail has no button).

import { useMemo } from 'react'
import { format, parseISO } from 'date-fns'
import { AlertTriangle, CalendarCheck } from 'lucide-react'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useLocalInfoItems, LocalInfoIcon } from '@/components/localInfo/shared'
import { addDays, itemOnDay, sortDayItems, isWeatherDay, weatherSummary } from '@shared/localInfo.js'

// ── Local info ──────────────────────────────────────────────

/** The week's weather and entries by day, for someone with Local info View. */
export function useWeekLocal(venueId, week) {
  const { canView } = usePermission('local_info')
  const to = week ? addDays(week, 6) : null
  const q = useLocalInfoItems({ venueId, from: week, to, enabled: canView && !!venueId })
  const items = q.data?.items
  const days = useMemo(() => {
    if (!canView || !week || !items) return {}
    const out = {}
    for (let i = 0; i < 7; i++) {
      const d = addDays(week, i)
      const on = sortDayItems(items.filter(it => itemOnDay(it, d)))
      out[d] = { weather: on.find(isWeatherDay) || null, entries: on.filter(it => !isWeatherDay(it)) }
    }
    return out
  }, [canView, week, items])
  return { sees: canView, days }
}

// Copied from pages/LocalInfo.jsx (WEATHER_SEV's icon colours): red a
// warning, amber worth knowing.
export const WEATHER_ICON = { warning: 'text-red-600', notice: 'text-amber-600', info: 'text-sky-700' }

/** A day's weather in words, as the calendar says it (copied from pages/LocalInfo.jsx). */
export function weatherWords(it) {
  const d = it.data || {}
  return (d.recorded ? 'Recorded: ' : 'Forecast: ') + weatherSummary(d)
    + (it.severity === 'warning' ? '. Warning' : it.severity === 'notice' ? '. Worth knowing' : '')
}

/** The weather in a day's head: the condition's icon and the high, in its stored severity's colour. */
export function HeadWeather({ it }) {
  const d = it.data || {}
  const sev = WEATHER_ICON[it.severity] ? it.severity : 'info'
  return (
    <span className="inline-flex items-center gap-0.5 text-[10px] leading-3 tabular-nums font-normal" data-testid="fc-head-weather" data-severity={sev}>
      <LocalInfoIcon item={it} className={cn('w-3.5 h-3.5 shrink-0', WEATHER_ICON[sev])} />
      {d.temp_max != null && <span aria-hidden="true">{Math.round(d.temp_max)}°</span>}
      <span className="sr-only">{weatherWords(it)}</span>
    </span>
  )
}

const SEV_RANK = { warning: 2, notice: 1, info: 0 }
const loudest = items => items.reduce((a, e) => ((SEV_RANK[e.severity] ?? 0) > (SEV_RANK[a] ?? 0) ? e.severity : a), 'info')
export const SEV_WORDS = { warning: 'Warning', notice: 'Worth knowing' }

/**
 * One mark for a day's Local info, by the loudest of its entries and its
 * weather: a triangle (a warning), a filled dot (worth knowing) or a ring
 * (entries, none louder). A weather warning or notice marks the day too,
 * so it is told by shape and not by its icon's colour alone; plain weather
 * with no entries has no mark.
 */
export function LocalMark({ entries = [], weather = null }) {
  const loudWeather = weather && SEV_WORDS[weather.severity] ? weather : null
  if (!entries?.length && !loudWeather) return null
  const sev = loudest([...entries, ...(loudWeather ? [loudWeather] : [])])
  const words = [entries.length ? entriesWords(entries) : null, loudWeather ? `the weather ${SEV_WORDS[loudWeather.severity].toLowerCase()}` : null]
  return (
    <span className="inline-flex items-center justify-center w-3 h-3" data-testid="fc-head-local" data-severity={sev} data-count={entries.length}
      data-weather={loudWeather ? loudWeather.severity : ''}>
      {sev === 'warning'
        ? <AlertTriangle className="w-3 h-3 text-red-600" aria-hidden="true" />
        : <span aria-hidden="true" className={cn('block w-2 h-2 rounded-full', sev === 'notice' ? 'bg-amber-500' : 'border-2 border-muted-foreground')} />}
      <span className="sr-only">{words.filter(Boolean).join('; ')}</span>
    </span>
  )
}

/** "2 Local info entries, one a warning". */
function entriesWords(entries) {
  const n = entries.length
  const warn = entries.filter(e => e.severity === 'warning').length
  const notice = entries.filter(e => e.severity === 'notice').length
  if (n === 1) return '1 Local info entry' + (warn ? ', a warning' : notice ? ', worth knowing' : '')
  const loud = warn ? (warn === 1 ? 'one a warning' : `${warn} of them warnings`)
    : notice ? (notice === 1 ? 'one worth knowing' : `${notice} of them worth knowing`) : ''
  return `${n} Local info entries` + (loud ? ', ' + loud : '')
}

// ── The bookings pace ───────────────────────────────────────

/** A run's day's pace of covers booked against the usual by now: { pct, text } or null when the run compared none. */
export function paceOf(x) {
  const b = x?.bookings
  if (!b?.scaled || b.pct == null) return null
  return { pct: b.pct, text: b.pct > 0 ? `+${b.pct}%` : b.pct < 0 ? `-${Math.abs(b.pct)}%` : 'Usual' }
}

/** The pace chip: covers booked against the usual by now, from Pepper's run. */
export function PaceChip({ pace }) {
  if (!pace) return null
  return (
    <span className="inline-flex items-center gap-0.5 rounded border px-0.5 text-[10px] leading-3 tabular-nums font-normal text-muted-foreground"
      data-testid="fc-head-pace" data-pct={pace.pct}>
      <CalendarCheck className="w-3 h-3 shrink-0" aria-hidden="true" />
      <span aria-hidden="true">{pace.text}</span>
      <span className="sr-only">{paceWords(pace)}</span>
    </span>
  )
}

const paceWords = pace => (pace.pct > 0 ? `bookings ${pace.pct}% ahead of the usual by now`
  : pace.pct < 0 ? `bookings ${Math.abs(pace.pct)}% behind the usual by now` : 'bookings at the usual by now')

/**
 * The words a day's head says (its button's label, before "open the day"):
 * "Forecast: Rain, 3 to 9°C. Warning; 2 Local info entries, one a warning;
 * bookings 18% ahead of the usual by now". `marks` are the head's other
 * words (the holiday, Closed, Today).
 */
export function headWords({ marks = [], weather = null, entries = [], pace = null }) {
  return [
    ...marks,
    weather ? weatherWords(weather) : null,
    entries?.length ? entriesWords(entries) : null,
    pace ? paceWords(pace) : null,
  ].filter(Boolean).join('; ')
}

// ── A week with no figures of Pepper's (outstanding 235) ────

const longDay = d => format(parseISO(d), 'EEEE d MMMM')

/**
 * Why the week has no figures of Pepper's, from the week's answer's
 * proposal (nightly, offered_from, nightly_from, past, weeks_ahead). canUse:
 * true adds the Make button's words (it shows for Use in the window), false
 * says who can press it, null says neither.
 */
export function missingWords(data, canUse) {
  const p = data?.proposal || {}
  if (p.past) return 'Pepper made no figures for this week.'
  if (p.nightly) {
    return 'Pepper has no figures for this week yet. It makes the current week and next overnight.' + (canUse ? ' Make them now with the button.' : '')
  }
  if (p.can_propose) {
    return 'Pepper has no figures for this week yet.'
      + (p.nightly_from ? ` It makes them itself overnight from ${longDay(p.nightly_from)}.` : '')
      + (canUse ? ' Make them now with the button.' : canUse === false ? ' Someone with Use can make them now.' : '')
  }
  if (!p.offered_from) return 'Pepper has no figures for this week yet.'
  // "The current week": "this week" on the page is the week shown.
  return `Pepper makes figures for the current week and the next ${p.weeks_ahead} weeks only: this week's can be made from ${longDay(p.offered_from)}`
    + (p.nightly_from ? `, and Pepper makes them itself overnight from ${longDay(p.nightly_from)}.` : '.')
}
