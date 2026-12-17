// src/components/forecast/shared.jsx
//
// The forecast area's parts other areas place (public in areas.json): the
// day's sales by channel for the Local info calendar (docs/FORECAST.md
// section 2). Local info (step L1) calls useDaySales() beside its items and
// places <CellSales> in each day cell and <DaySales> in the day window. From
// F2 the route adds the forecast for people with Forecast View, and these
// parts show it: Local info's files don't change for it. On a day to come
// the manager's figure where entered, else Pepper's (forecast_whose; a small
// sparkle marks Pepper's), with "+" when a venue has no figure in it
// (forecast_missing: none; forecast_hidden: a total the person doesn't all
// see; forecast_week: the week's figure only): "at least"; on a past day the
// manager's and Pepper's (as it stood when
// the day started) with how far each was off (vs, the Accuracy tab's
// words); a Weekly week's figures in the window (weeks).
//
//   useSeesSales()          may the person see any channel (View on Till
//                           reports, Online orders or Cash Recon)
//   useDaySales({ venueId, from, to })
//                           GET /api/forecast/sales, query key
//                           ['forecast-sales', venueId || 'all', from, to];
//                           runs only for someone who may see a channel
//   salesWords(day, currency)
//                           a day's sales for a cell's spoken label ("Forecast
//                           £1,400 (Pepper's figure)" on a day to come, with
//                           "at least" when a venue has none), or ''
//   <CellSales day currency mode>
//                           the cell's line: the total, compact unless the
//                           cell is wide ('titles'); muted with "so far" today;
//                           "Waiting" on a past day still waiting with nothing
//                           counted yet (FORECAST.md 1.6: never a 0), a clock
//                           in the narrow width where the word has no room;
//                           on a day to come, the forecast, muted and italic,
//                           Pepper's sparkle before it (not in the narrow
//                           width) and "+" after it when a venue has none
//   <DaySales data date venueNames>
//                           the day window's block: each channel, the total,
//                           what is still waiting and why, the forecasts
//                           (yours and Pepper's with how far each was off, or
//                           why no per cent), each venue; on a day to come
//                           the forecast and whose it is; a Weekly week's
//                           figures; a link to the Forecast page for people
//                           with Forecast View
//
// The figures are sales after discounts with VAT in (the Z's Net sales for
// our till); the rules are shared/channelSales.js, the reader
// api/src/services/channelSalesSvc.js.

import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Clock, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { moneyWords, channelLabel } from '@shared/channelSales.js'
import { mondayOf } from '@shared/reports/period.js'

/** May the person see the sales of any channel (the route answers sees_sales: false otherwise)? */
export function useSeesSales() {
  const till = usePermission('pos_reports')
  const online = usePermission('web_orders')
  const cash = usePermission('cash_recon')
  return till.canView || online.canView || cash.canView
}

/** The sales by channel of each trading day from..to, at one venue (venueId) or every venue (null). */
export function useDaySales({ venueId = null, from, to } = {}) {
  const api = useApi()
  const sees = useSeesSales()
  return useQuery({
    queryKey: ['forecast-sales', venueId || 'all', from, to],
    queryFn: () => {
      const qs = new URLSearchParams({ from, to })
      if (venueId) qs.set('venue_id', venueId)
      return api.get('/forecast/sales?' + qs.toString())
    },
    enabled: sees && !!from && !!to,
    staleTime: 60_000,
  })
}

const labelOf = (data, key) => data?.channels?.find(c => c.key === key)?.label || channelLabel(key, data?.systems)

/**
 * A past day (or a venue's day) that is not final and has nothing counted
 * yet: it shows "Waiting" with the reason, never a 0 (FORECAST.md 1.6).
 * Today's 0 is a figure ("so far"), so it is not one.
 */
const waitingOnly = (d, isToday = !!d?.so_far) => !!d && !d.final && !isToday && !d.total_pence
const reasonsOf = d => [...new Set(Object.values(d?.waiting || {}).filter(r => typeof r === 'string'))].join('; ')

// Whose a day to come's forecast is (the route's forecast_whose), spoken.
const WHOSE_WORDS = {
  yours: "the manager's figure",
  pepper: "Pepper's figure",
  mixed: "the manager's where entered, else Pepper's",
}
const venuesHave = n => (n === 1 ? '1 venue has' : `${n} venues have`)

/** How many venues of a day to come have no figure in it ("+": at least), for any reason. */
const notInDay = day => (day?.forecast_missing?.length || 0) + (day?.forecast_hidden?.length || 0) + (day?.forecast_week?.length || 0)

/**
 * Why a day to come's figure is "at least", one phrase per reason: no
 * forecast, a total of every channel the person doesn't all see, a week
 * forecast as a whole.
 */
function notInDayWords(day) {
  const n = k => day?.[k]?.length || 0
  return [
    n('forecast_missing') ? `${venuesHave(n('forecast_missing'))} no forecast for this day` : null,
    n('forecast_hidden') ? `${n('forecast_hidden') === 1 ? "1 venue's figure is" : `${n('forecast_hidden')} venues' figures are`} the manager's total of every channel, which you don't all see` : null,
    n('forecast_week') ? `${n('forecast_week') === 1 ? '1 venue forecasts' : `${n('forecast_week')} venues forecast`} this week as a whole` : null,
  ].filter(Boolean)
}

/**
 * A day's sales in words for the cell's spoken label: "Sales £1,240", "Sales
 * so far £320", "... still waiting"; on a day to come "Forecast £1,240
 * (Pepper's figure)", with "; at least: 2 venues have no forecast for this
 * day" (or a total they don't all see, or a week's figure) when some venue
 * has no figure in it. '' with none.
 */
export function salesWords(day, currency) {
  if (!day || !currency) return ''
  if (day.to_come) {
    if (day.forecast_pence == null) return ''
    const whose = WHOSE_WORDS[day.forecast_whose]
    const why = notInDayWords(day)
    return 'Forecast ' + moneyWords(day.forecast_pence, currency) + (whose ? ` (${whose})` : '')
      + (why.length ? `; at least: ${why.join('; ')}` : '')
  }
  if (waitingOnly(day)) return 'Sales waiting: ' + (reasonsOf(day) || 'not in yet')
  const total = moneyWords(day.total_pence, currency)
  if (day.so_far) return 'Sales so far ' + total
  return 'Sales ' + total + (day.final ? '' : ', still waiting for some figures')
}

/**
 * The day cell's sales line, at the bottom of the cell. mode is the cell's
 * width ('titles' | 'icons' | 'narrow'): the full figure in wide cells, else
 * compact. Nothing for no day, and nothing when the venues' currencies
 * differ (currency null: the page says to pick a venue).
 */
export function CellSales({ day, currency, mode = 'titles' }) {
  if (!day || !currency) return null
  const compact = mode !== 'titles'
  // A day to come: the forecast, in the forecast's muted italic; Pepper's
  // sparkle when it is Pepper's (all or some), "+" when a venue has none
  // (the figure is at least this). The words say both (salesWords()).
  if (day.to_come) {
    if (day.forecast_pence == null) return null
    const missing = notInDay(day)
    return (
      <span data-testid="li-cell-sales" data-forecast="1" data-pence={day.forecast_pence} data-whose={day.forecast_whose || ''} data-missing={missing}
        title={salesWords(day, currency)}
        className={cn('mt-auto block min-w-0 truncate text-right tabular-nums leading-4 italic text-muted-foreground',
          mode === 'narrow' ? 'text-[10px]' : 'text-[11px] sm:text-xs')}>
        {day.forecast_whose !== 'yours' && mode !== 'narrow' && (
          <Sparkles className="inline-block w-2.5 h-2.5 mr-0.5 align-[-1px]" aria-hidden="true" data-testid="li-cell-sales-pepper" />
        )}
        {moneyWords(day.forecast_pence, currency, { compact })}
        {missing > 0 && '+'}
      </span>
    )
  }
  const waiting = waitingOnly(day)
  const text = !waiting ? moneyWords(day.total_pence, currency, { compact })
    : mode === 'narrow' ? <Clock className="ml-auto w-3 h-3" aria-hidden="true" data-testid="li-cell-sales-waiting" /> : 'Waiting'
  const title = salesWords(day, currency)
  return (
    <span data-testid="li-cell-sales" data-final={day.final ? '1' : '0'} data-so-far={day.so_far ? '1' : '0'} data-pence={day.total_pence}
      data-waiting={waiting ? '1' : '0'}
      title={title}
      className={cn('mt-auto block min-w-0 truncate text-right tabular-nums leading-4',
        mode === 'narrow' ? 'text-[10px]' : 'text-[11px] sm:text-xs',
        day.so_far ? 'text-muted-foreground' : 'font-medium',
        !day.final && !day.so_far && 'text-muted-foreground')}>
      {text}
    </span>
  )
}

/**
 * The day window's Sales block: each channel the person may see with its
 * figure, the total ("so far" today), what is still waiting and why, each
 * venue's total when it shows every venue (venueNames: { [id]: name }), and
 * a link to Till reports for people who may view them.
 */
export function DaySales({ data, date, venueNames = {} }) {
  const tillReports = usePermission('pos_reports')
  const forecast = usePermission('forecast')
  if (!data?.sees_sales) return null
  const day = data.days?.[date]
  if (!day) return null
  const currency = data.currency
  const venueIds = Object.keys(data.currencies || {})
  const forecastLink = '/forecast?' + new URLSearchParams({ ...(venueIds.length === 1 ? { venue: venueIds[0] } : {}), week: mondayOf(date) }).toString()
  if (day.to_come) return <DayForecast data={data} day={day} date={date} venueNames={venueNames} link={forecast.canView ? forecastLink : null} />
  const money = p => (currency ? moneyWords(p, currency) : null)
  const shown = (data.channels || []).filter(c => day.channels?.[c.key] || day.waiting?.[c.key])
  // Each venue's line whenever the answer covers more than one venue (Every
  // venue), even on a day only one of them sold: with two currencies there
  // is no total, so the venues are the only figures (FORECAST.md 2.3).
  const venues = Object.entries(day.venues || {})
  const everyVenue = Object.keys(data.currencies || {}).length > 1
  return (
    <section data-testid="day-sales" data-final={day.final ? '1' : '0'} className="rounded-lg border bg-background">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">Sales{day.so_far ? ' so far' : ''}</h3>
        {currency && <span className="text-sm font-semibold tabular-nums" data-testid="day-sales-total">{waitingOnly(day) ? 'Waiting' : money(day.total_pence)}</span>}
      </div>
      <div className="px-3 py-2 space-y-1.5 text-sm">
        {currency && shown.map(c => (
          <div key={c.key} className="flex items-baseline justify-between gap-2" data-testid="day-sales-channel" data-channel={c.key}>
            <span className="min-w-0">
              {labelOf(data, c.key)}
              {day.waiting?.[c.key] && <span className="block text-xs text-muted-foreground">{day.waiting[c.key]}</span>}
            </span>
            <span className="tabular-nums">{!day.channels?.[c.key] && day.waiting?.[c.key] ? 'Waiting' : money(day.channels?.[c.key] || 0)}</span>
          </div>
        ))}
        {!currency && <p className="text-xs text-muted-foreground">Your venues use more than one currency: each venue's sales are below.</p>}
        {!everyVenue && <PastForecast v={Object.values(day.venues || {})[0]} currency={currency} canManage={forecast.canManage} />}
        {everyVenue && venues.length > 0 && (
          <div className="pt-1.5 border-t space-y-1">
            {venues.map(([id, v]) => {
              const waiting = waitingOnly(v, data.today?.[id] === date)
              const cur = data.currencies?.[id] || currency || 'GBP'
              const line = forecastLine(v, cur)
              return (
                <div key={id} data-testid="day-sales-venue" data-venue={id}>
                  <div className="flex items-baseline justify-between gap-2 text-xs">
                    <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}{v.final || waiting ? '' : ' (not final yet)'}</span>
                    <span className="tabular-nums">{waiting ? 'Waiting' : moneyWords(v.total_pence, cur)}</span>
                  </div>
                  {line && <p className="text-xs text-muted-foreground" data-testid="day-sales-venue-forecast">{line}</p>}
                </div>
              )
            })}
          </div>
        )}
        <WeekForecast data={data} date={date} venueNames={venueNames} />
        {(data.hidden_channels?.length > 0 || data.includes_test_sales) && (
          <p className="text-xs text-muted-foreground">
            {data.includes_test_sales ? "Includes the till's test sales. " : ''}
            {data.hidden_channels?.length ? 'Only the channels you may see.' : ''}
          </p>
        )}
        {forecast.canView ? (
          <Link to={forecastLink} className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Sales forecast
          </Link>
        ) : tillReports.canView && (
          <Link to="/pos/reports" className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Till reports
          </Link>
        )}
      </div>
    </section>
  )
}

// ── The forecasts in the day window (Forecast View) ─────────

const PEPPER_AT_START = "Pepper's figure as it stood when the day started."

/** A venue's past day's forecasts in one line, Every venue: "Yours £1,400 (9% high), Pepper £1,350 (3% low)". '' with none. */
function forecastLine(v, currency) {
  const part = (label, pence, off) => (pence == null ? null : `${label} ${moneyWords(pence, currency)}${off ? ` (${off})` : ''}`)
  return [part('Yours', v?.yours_pence, v?.vs?.yours), part('Pepper', v?.pepper_pence, v?.vs?.pepper)].filter(Boolean).join(', ')
}

/**
 * Why a past day's forecasts have no per cent, or null when they have one.
 * canManage: only Manage can confirm or mark a day (the Accuracy tab's
 * split); others are told who can.
 */
function noPerCentWhy(v, canManage) {
  if (v.left_out === 'unusual') return "Left out of the forecast's accuracy: marked unusual."
  if (v.left_out === 'possibly_unusual') {
    return "Left out of the forecast's accuracy: possibly unusual (Pepper's check). "
      + (canManage ? 'Confirm or mark it on the Accuracy tab.' : 'Someone with Manage can confirm or mark it on the Accuracy tab.')
  }
  if (!v.final) return "Per cents once the day's figures are final."
  if (!v.total_pence) return 'No sales on this day.'
  return null
}

/**
 * A past day's forecasts at one venue, between the channels and the venue
 * lines: Yours and Pepper's (as it stood when the day started), each with
 * how far it was off in the Accuracy tab's words, or one line on why not.
 */
function PastForecast({ v, currency, canManage = false }) {
  if (!v || !currency || (v.yours_pence == null && v.pepper_pence == null && !v.yours_hidden)) return null
  const why = noPerCentWhy(v, canManage)
  const off = text => (text ? <span className="text-xs text-muted-foreground"> ({text})</span> : null)
  return (
    <div className="pt-1.5 border-t space-y-1" data-testid="day-sales-forecast">
      <p className="text-xs font-medium text-muted-foreground">Forecast</p>
      {v.yours_pence != null && (
        <div className="flex items-baseline justify-between gap-2" data-testid="day-sales-yours">
          <span>Yours</span>
          <span className="tabular-nums">{moneyWords(v.yours_pence, currency)}{off(v.vs?.yours)}</span>
        </div>
      )}
      {v.yours_hidden && (
        <p className="text-xs text-muted-foreground">The manager&apos;s figure is a total of every channel, which you don&apos;t all see.</p>
      )}
      {v.pepper_pence != null && (
        <div className="flex items-baseline justify-between gap-2" data-testid="day-sales-pepper">
          <span className="min-w-0">
            Pepper
            <span className="block text-xs text-muted-foreground">{PEPPER_AT_START}</span>
          </span>
          <span className="tabular-nums">{moneyWords(v.pepper_pence, currency)}{off(v.vs?.pepper)}</span>
        </div>
      )}
      {why && <p className="text-xs text-muted-foreground" data-testid="day-sales-forecast-why">{why}</p>}
    </div>
  )
}

const MONTH_DAY = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })

/**
 * The week block for weeks forecast as a whole (Weekly), in the window of
 * any day of that week, past or to come: each venue's week figures, the
 * actual and how far each was off once the week is final.
 */
function WeekForecast({ data, date, venueNames }) {
  const monday = mondayOf(date)
  const week = data.weeks?.[monday]
  if (!week || !Object.keys(week).length) return null
  const named = Object.keys(data.currencies || {}).length > 1
  const when = MONTH_DAY.format(new Date(monday + 'T12:00:00Z'))
  return (
    <div className="pt-1.5 border-t space-y-1.5" data-testid="day-sales-week" data-week={monday}>
      {Object.entries(week).map(([id, w]) => {
        const cur = data.currencies?.[id] || data.currency || 'GBP'
        const figures = [
          w.yours_pence != null ? `yours ${moneyWords(w.yours_pence, cur)}` : w.yours_hidden ? "yours is a total of every channel, which you don't all see" : null,
          w.pepper_pence != null ? `Pepper ${moneyWords(w.pepper_pence, cur)}` : null,
        ].filter(Boolean)
        const offs = [w.vs?.yours && `yours ${w.vs.yours}`, w.vs?.pepper && `Pepper ${w.vs.pepper}`].filter(Boolean)
        return (
          <p key={id} className="text-xs" data-venue={id}>
            {named ? `${venueNames[id] || 'A venue'}: week` : 'Week'} of {when}, forecast for the whole week: {figures.join(', ') || 'none yet'}.
            {w.final && w.actual_pence != null && (
              <span> Actual {moneyWords(w.actual_pence, cur)}{offs.length ? `: ${offs.join(', ')}` : ''}.</span>
            )}
            {w.left_out && (
              <span className="block text-muted-foreground">
                A day of this week is left out of the accuracy, so your week&apos;s per cent isn&apos;t given; Pepper&apos;s covers the other days.
              </span>
            )}
          </p>
        )
      })}
    </div>
  )
}

/**
 * The day window's block on a day to come: the forecast (the manager's
 * where entered, else Pepper's), whose it is, each venue's when it shows
 * every venue (and the venues with no figure in it: none, a total the
 * person doesn't all see, the week's only), and a Weekly week's figures.
 * A day with no figure at all (only a hidden total or a week's) says why.
 */
function DayForecast({ data, day, date, venueNames, link }) {
  const currency = data.currency
  const venues = Object.entries(day.venues || {}).filter(([, v]) => v.forecast_pence != null || v.closed)
  const everyVenue = Object.keys(data.currencies || {}).length > 1
  const missing = day.forecast_missing || []
  const hidden = day.forecast_hidden || []
  const byWeek = day.forecast_week || []
  const why = notInDayWords(day)
  const one = !everyVenue ? Object.values(day.venues || {})[0] || null : null
  const forYou = data.hidden_channels?.length ? ', for the channels you may see' : ''
  const nightly = "Pepper makes figures each night for the current week and next; the manager's figure replaces it where one is entered."
  const whoseWords = {
    yours: `The manager's figure, from the Forecast page${forYou}.`,
    pepper: `Pepper's figure${forYou}. ${nightly}`,
    mixed: `The manager's figure, from the Forecast page, where one was entered; else Pepper's figure${forYou}. ${nightly}`,
  }[day.forecast_whose]
  return (
    <section data-testid="day-sales" data-forecast="1" data-whose={day.forecast_whose || ''} className="rounded-lg border bg-background">
      <div className="section-head px-3 py-2 flex items-center justify-between gap-2 rounded-t-lg">
        <h3 className="text-sm font-semibold">Forecast</h3>
        {currency && day.forecast_pence != null && (
          <span className="text-sm font-semibold tabular-nums italic" data-testid="day-sales-total">
            {moneyWords(day.forecast_pence, currency)}{why.length ? '+' : ''}
          </span>
        )}
      </div>
      <div className="px-3 py-2 space-y-1.5 text-sm">
        {whoseWords && <p className="text-xs text-muted-foreground" data-testid="day-sales-whose">{whoseWords}</p>}
        {one?.yours_hidden && (
          <p className="text-xs text-muted-foreground" data-testid="day-sales-hidden">
            {one.forecast_pence != null
              ? <>The manager&apos;s figure is a total of every channel, and you don&apos;t see them all: Pepper&apos;s for your channels is shown.</>
              : <>The manager&apos;s figure is a total of every channel, which you don&apos;t all see, and Pepper has no figure for this day.</>}
          </p>
        )}
        {!everyVenue && byWeek.length > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="day-sales-by-week">This week is forecast as a whole: the week&apos;s figures are below.</p>
        )}
        {one?.closed && one.forecast_pence == null && (
          <p className="text-xs text-muted-foreground" data-testid="day-sales-closed">Closed, from the venue&apos;s opening times.</p>
        )}
        {everyVenue && why.length > 0 && (
          <p className="text-xs text-muted-foreground" data-testid="day-sales-at-least">
            {day.forecast_pence != null ? 'At least this' : 'No figure to add up'}: {why.join('; ')}.
          </p>
        )}
        {everyVenue && (venues.length > 0 || why.length > 0) && (
          <div className="pt-1.5 border-t space-y-1">
            {venues.map(([id, v]) => (
              <div key={id} className="flex items-baseline justify-between gap-2 text-xs" data-testid="day-sales-venue" data-venue={id} data-whose={v.forecast_whose || ''}>
                <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}</span>
                {v.forecast_pence != null ? (
                  <span className="tabular-nums italic">
                    {moneyWords(v.forecast_pence, data.currencies?.[id] || currency || 'GBP')}
                    <span className="not-italic text-muted-foreground"> {v.forecast_whose === 'yours' ? "the manager's" : "Pepper's"}</span>
                  </span>
                ) : <span className="text-muted-foreground">Closed</span>}
              </div>
            ))}
            {[
              ...missing.map(id => [id, 'missing', 'No forecast for this day yet']),
              ...hidden.map(id => [id, 'hidden', "The manager's total of every channel, which you don't all see"]),
              ...byWeek.map(id => [id, 'week', 'Forecast for the whole week: below']),
            ].map(([id, kind, words]) => (
              <div key={id} className="flex items-baseline justify-between gap-2 text-xs" data-testid="day-sales-venue" data-venue={id} data-missing={kind}>
                <span className="min-w-0 truncate">{venueNames[id] || 'A venue'}</span>
                <span className="text-right text-muted-foreground">{words}</span>
              </div>
            ))}
          </div>
        )}
        <WeekForecast data={data} date={date} venueNames={venueNames} />
        {link && (
          <Link to={link} className="inline-flex items-center min-h-[48px] text-sm text-primary underline-offset-2 hover:underline touch-manipulation">
            Sales forecast
          </Link>
        )}
      </div>
    </section>
  )
}
