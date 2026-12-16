// src/pages/LocalInfo.jsx
//
// Local info (/local-info, migration 240): what's happening around each venue
// — the weather, traffic, events and incidents the captures bring in
// (services/localInfoSvc.js), plus events typed in by hand. One venue or the
// whole group; a month as a calendar or a list; captured items hide or show,
// typed-in ones edit and delete. Captures (what is searched, where and how
// often) are set up per venue in the Captures window, with Run now. Local
// info view reads, manage changes. The rules (kinds, who sits on a day, the
// month's weeks) are shared/localInfo.js, the same the API and Pepper use.
//
// Anyone who can see the page flags what a capture found as relevant or not
// (FlagButtons on each row, migration 248); the Captures window shows the
// flags for each capture, what Pepper learned from them for its search, Learn
// now and Forget, and the edit form's Learn from staff flags switch.
//
// Each capture's Delete future entries (ClearFuturePart, 14 Nov 2026) deletes
// what it found from a day on (today at the earliest), until a day or with no
// end, through POST /api/local-info/items/delete (the route Pepper's
// delete_local_info uses too): hidden findings stay hidden, flagged ones are
// hidden instead so Pepper keeps learning from the flags.
//
// Icons (migration 350): each traffic, events or incidents capture can carry
// an icon picked in its form (IconPicker), and what it finds shows it. A day
// cell on the calendar shows the day's weather as its condition with the high
// and low, then the other entries as their icons in their severity colours:
// with their titles when the cells are wide enough, else as icons with how
// many (the cell width is measured, so it follows the sidebar too).
//
// Sales (16 Dec 2026, docs/FORECAST.md section 2): for someone who may see a
// sales channel (View on Till reports, Online orders or Cash Recon), each day
// cell ends with the day's sales total and the day window starts with the
// split by channel. The figures and the parts that draw them come from the
// forecast area (useDaySales(), <CellSales>, <DaySales> in
// components/forecast/shared.jsx, reading GET /api/forecast/sales); this page
// only places them. The Sales switch (remembered in the browser) shows or
// hides the cells' line; Every venue shows the group's total only when every
// venue uses one currency, else one line above the grid says to pick a venue.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  CloudSun, Plus, Settings2, ChevronLeft, ChevronRight, Play, Loader2,
  Eye, EyeOff, Pencil, AlertTriangle, Sparkles, ThumbsUp, ThumbsDown, CalendarX, CalendarDays, Coins,
} from 'lucide-react'
import { WeatherIcon } from '@/components/localInfo/weather'
import { format } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Modal, Segmented, ConfirmDelete, Field, DateButton } from '@/components/staff/shared'
import {
  SEV_CHIP, dayText, useLocalInfoItems, ItemRow, DayGroups, LocalInfoIcon, IconByKey,
} from '@/components/localInfo/shared'
import { useSeesSales, useDaySales, CellSales, DaySales, salesWords } from '@/components/forecast/shared'
import {
  KINDS, KIND_LABELS, FREQUENCIES, frequencyText, itemOnDay, sortDayItems, monthGrid, localDateTime,
  isWeatherDay, weatherSummary, iconFor, iconLabel, iconsForKind, KIND_DEFAULT_ICON,
} from '@shared/localInfo.js'
import { webLink } from '@shared/links.js'

const VENUE_KEY = 'maca_local_info_venue'
const VIEW_KEY = 'maca_local_info_view'
const SALES_KEY = 'maca_local_info_sales'    // '0' hides the cells' sales line
// For the visit only (sessionStorage): the month shown and where the page was
// scrolled to, so coming back from another page lands where you were.
const MONTH_KEY = 'maca_local_info_month'
const SCROLL_KEY = 'maca_local_info_scroll'
const readSession = k => { try { return sessionStorage.getItem(k) } catch { return null } }
const writeSession = (k, v) => { try { sessionStorage.setItem(k, v) } catch { /* private mode */ } }
const errText = e => e?.body?.error || e?.message || 'Something went wrong'
const today = () => new Date().toISOString().slice(0, 10)

const SEV_OPTIONS = [
  { value: 'info', label: 'Info' },
  { value: 'notice', label: 'Worth knowing' },
  { value: 'warning', label: 'Warning' },
]
const FREQ_LABELS = { daily: 'Once a day', hours: 'Every few hours', weekly: 'Once a week' }
const HOUR_CHOICES = [1, 2, 3, 4, 6, 8, 12, 24]

const input = 'w-full min-h-[44px] border rounded-lg px-3 text-sm bg-background touch-manipulation'
const btn = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted disabled:opacity-50'
const btnPrimary = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-lg bg-primary text-primary-foreground text-sm font-semibold touch-manipulation disabled:opacity-50'

export default function LocalInfo() {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage, loaded: permLoaded } = usePermission('local_info')

  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const venueNames = useMemo(() => Object.fromEntries(venues.map(v => [v.id, v.name])), [venues])
  const [venueId, setVenueId] = useState(() => { try { return localStorage.getItem(VENUE_KEY) || '' } catch { return '' } })
  useEffect(() => {
    if (venueId && venues.length && !venues.some(v => v.id === venueId)) setVenueId('')
  }, [venues, venueId])
  const pickVenue = id => { setVenueId(id); try { localStorage.setItem(VENUE_KEY, id) } catch { /* private mode */ } }

  const [view, setView] = useState(() => { try { return localStorage.getItem(VIEW_KEY) || 'calendar' } catch { return 'calendar' } })
  const pickView = v => { setView(v); try { localStorage.setItem(VIEW_KEY, v) } catch { /* private mode */ } }
  const [month, setMonthState] = useState(() => {
    const kept = readSession(MONTH_KEY)
    return /^\d{4}-\d{2}$/.test(kept || '') ? kept : today().slice(0, 7)
  })
  const setMonth = m => { setMonthState(m); writeSession(MONTH_KEY, m) }
  const [showHidden, setShowHidden] = useState(false)
  const [salesOn, setSalesOn] = useState(() => { try { return localStorage.getItem(SALES_KEY) !== '0' } catch { return true } })
  const pickSales = on => { setSalesOn(on); try { localStorage.setItem(SALES_KEY, on ? '1' : '0') } catch { /* private mode */ } }
  const [dayOpen, setDayOpen] = useState(null)         // 'YYYY-MM-DD'
  const [eventOpen, setEventOpen] = useState(null)     // { item? } | null
  const [capturesOpen, setCapturesOpen] = useState(false)
  const [pageError, setPageError] = useState(null)

  const grid = useMemo(() => monthGrid(month), [month])
  const from = grid[0].date, to = grid[grid.length - 1].date
  const itemsQ = useLocalInfoItems({ venueId: venueId || null, from, to, includeHidden: showHidden })
  const items = itemsQ.data?.items || []
  // The month's sales, for the calendar's cells and day window only (the
  // list shows none). Asked only for someone who may see a channel.
  const seesSales = useSeesSales()
  const salesQ = useDaySales({ venueId: venueId || null, from: view === 'calendar' ? from : null, to: view === 'calendar' ? to : null })
  const sales = salesQ.data?.sees_sales ? salesQ.data : null
  const salesShown = view === 'calendar' && salesOn && !!sales

  const moveMonth = n => {
    const [y, m] = month.split('-').map(Number)
    const d = new Date(Date.UTC(y, m - 1 + n, 1))
    setMonth(d.toISOString().slice(0, 7))
    scrollTo.current = 'top'
  }

  // Where the page lands: the place kept for this visit (same month and view),
  // else today in the list of this month. `scrollTo` says what the next
  // render with items should do; 'kept' is done once per visit to the page.
  const pane = useRef(null)
  const scrollTo = useRef('kept')     // 'kept' | 'today' | 'top' | null
  const scrollToday = () => {
    const el = pane.current
    if (!el) return
    const now = today()
    const days = [...el.querySelectorAll('[data-testid="li-day"]')]
    const target = days.find(d => d.dataset.date >= now) || days[days.length - 1]
    if (!target) { el.scrollTop = 0; return }
    el.scrollTop += target.getBoundingClientRect().top - el.getBoundingClientRect().top - 8
  }
  // While a kept place is being put back, scrolling isn't saved: the page
  // can still be growing, and a scroll the browser clamps would overwrite
  // the place being restored. It waits for the permissions too: the View
  // notice above the list goes once they load, and the browser's scroll
  // anchoring would move the place by its height.
  const restoring = useRef(false)
  useEffect(() => {
    if (!itemsQ.isSuccess || !permLoaded || !scrollTo.current || !pane.current) return
    const want = scrollTo.current
    scrollTo.current = null
    if (want === 'kept') {
      let kept = null
      try { kept = JSON.parse(readSession(SCROLL_KEY) || 'null') } catch { kept = null }
      if (kept && kept.month === month && kept.view === view) {
        restoring.current = true
        let tries = 0
        const put = () => {
          const el = pane.current
          if (!el) { restoring.current = false; return }
          el.scrollTop = kept.top
          if (Math.abs(el.scrollTop - kept.top) > 2 && ++tries < 30) requestAnimationFrame(put)
          else restoring.current = false
        }
        put()
        return
      }
      if (view === 'list' && month === today().slice(0, 7)) scrollToday()
      return
    }
    if (want === 'today') scrollToday()
    else pane.current.scrollTop = 0
  }, [itemsQ.isSuccess, permLoaded, items, month, view])
  const keepPlace = () => {
    if (!pane.current || restoring.current) return
    writeSession(SCROLL_KEY, JSON.stringify({ month, view, top: Math.round(pane.current.scrollTop) }))
  }
  const goToday = () => {
    setMonth(today().slice(0, 7))
    scrollTo.current = view === 'list' ? 'today' : 'top'
    // Already on this month's list: nothing re-renders, so scroll now.
    if (view === 'list' && month === today().slice(0, 7)) { scrollTo.current = null; scrollToday() }
  }
  const pickViewHere = v => {
    pickView(v)
    scrollTo.current = v === 'list' && month === today().slice(0, 7) ? 'today' : 'top'
  }

  const changeItem = useMutation({
    mutationFn: ({ id, body }) => api.patch(`/local-info/items/${id}`, body),
    onSuccess: () => { setPageError(null); qc.invalidateQueries({ queryKey: ['local-info-items'] }) },
    onError: e => setPageError(errText(e)),
  })
  const deleteItem = useMutation({
    mutationFn: id => api.delete(`/local-info/items/${id}`),
    onSuccess: () => { setPageError(null); qc.invalidateQueries({ queryKey: ['local-info-items'] }) },
    onError: e => setPageError(errText(e)),
  })

  // What a row offers: captured items hide or show, typed-in ones edit and delete.
  const rowActions = it => {
    if (!canManage) return null
    if (it.source_id) {
      return (
        <button type="button" data-testid={it.hidden ? 'li-show' : 'li-hide'} onClick={() => changeItem.mutate({ id: it.id, body: { hidden: !it.hidden } })}
          className={cn(btn, 'min-h-[40px] px-2.5 text-xs')}>
          {it.hidden ? <><Eye className="w-3.5 h-3.5" />Show</> : <><EyeOff className="w-3.5 h-3.5" />Hide</>}
        </button>
      )
    }
    return (
      <>
        <button type="button" data-testid="li-edit" onClick={() => setEventOpen({ item: it })} className={cn(btn, 'min-h-[40px] px-2.5 text-xs')}>
          <Pencil className="w-3.5 h-3.5" />Edit
        </button>
        <ConfirmDelete label="Delete this event" confirmLabel="Yes, delete" onConfirm={() => deleteItem.mutate(it.id)} />
      </>
    )
  }

  const monthLabel = format(new Date(month + '-01T12:00:00'), 'MMMM yyyy')

  return (
    <div className="h-full overflow-y-auto" ref={pane} onScroll={keepPlace} data-testid="li-pane">
      <div className="p-4 sm:p-6 max-lg:notouch:pl-14 max-w-6xl mx-auto space-y-4" data-testid="local-info-page">
        <div className="flex flex-wrap items-center gap-2">
          <div className="min-w-0 flex-1 basis-[14rem]">
            <h1 className="text-lg font-semibold flex items-center gap-2"><CloudSun className="w-5 h-5 text-primary" /> Local info</h1>
            <p className="text-xs text-muted-foreground">Weather, traffic, events and incidents around the venues.</p>
          </div>
          <select value={venueId} onChange={e => pickVenue(e.target.value)} data-testid="li-venue" aria-label="Venue"
            className="min-h-[44px] border rounded-lg px-3 text-sm bg-background touch-manipulation">
            <option value="">Every venue</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          {canManage && (
            <button type="button" className={btn} data-testid="li-captures" onClick={() => setCapturesOpen(true)}>
              <Settings2 className="w-4 h-4" /> Captures
            </button>
          )}
          {canManage && (
            <button type="button" className={btnPrimary} data-testid="li-add" onClick={() => setEventOpen({})}>
              <Plus className="w-4 h-4" /> Add an event
            </button>
          )}
        </div>

        {!canManage && <ReadOnlyNotice />}
        {!canManage && (
          <p className="text-xs text-muted-foreground -mt-2" data-testid="li-flag-note">
            You can still flag what the captures found as relevant or not: Pepper uses the flags to tune its searches.
          </p>
        )}
        {pageError && (
          <p className="text-sm text-destructive flex items-center gap-1.5" data-testid="li-error"><AlertTriangle className="w-4 h-4" /> {pageError}</p>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-1">
            <button type="button" aria-label="Previous month" data-testid="li-prev" onClick={() => moveMonth(-1)} className={cn(btn, 'px-2.5')}><ChevronLeft className="w-4 h-4" /></button>
            <span className="text-sm font-semibold w-36 text-center tabular-nums" data-testid="li-month">{monthLabel}</span>
            <button type="button" aria-label="Next month" data-testid="li-next" onClick={() => moveMonth(1)} className={cn(btn, 'px-2.5')}><ChevronRight className="w-4 h-4" /></button>
          </div>
          {(view === 'list' || month !== today().slice(0, 7)) && (
            <button type="button" className={cn(btn, 'min-h-[40px]')} data-testid="li-today" onClick={goToday}>
              <CalendarDays className="w-4 h-4" /> Today
            </button>
          )}
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {view === 'calendar' && seesSales && salesQ.data?.sees_sales !== false && (
              <button type="button" data-testid="li-sales-switch" aria-pressed={salesOn} onClick={() => pickSales(!salesOn)}
                className={cn(btn, 'min-h-[48px] text-xs whitespace-nowrap', salesOn && 'bg-muted')}>
                <Coins className="w-3.5 h-3.5" /> {salesOn ? 'Sales shown' : 'Show sales'}
              </button>
            )}
            {canManage && (
              <button type="button" data-testid="li-show-hidden" aria-pressed={showHidden} onClick={() => setShowHidden(v => !v)}
                className={cn(btn, 'min-h-[40px] text-xs', showHidden && 'bg-muted')}>
                <EyeOff className="w-3.5 h-3.5" /> {showHidden ? 'Hidden shown' : 'Show hidden'}
              </button>
            )}
            <span data-testid="li-view" data-view={view}>
              <Segmented value={view} onChange={pickViewHere}
                options={[{ value: 'calendar', label: 'Calendar' }, { value: 'list', label: 'List' }]} />
            </span>
          </div>
        </div>

        {salesShown && !sales.currency && (
          <p className="text-xs text-muted-foreground" data-testid="li-sales-currency">
            Pick a venue to see its sales: your venues use more than one currency.
          </p>
        )}
        {view === 'calendar' && salesOn && salesQ.isError && (
          <p className="text-xs text-muted-foreground" data-testid="li-sales-error">The sales couldn&apos;t be loaded just now.</p>
        )}

        {itemsQ.isLoading ? (
          <div className="py-10 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
        ) : view === 'calendar' ? (
          <MonthCalendar grid={grid} items={items} onOpenDay={setDayOpen} sales={salesShown ? sales : null} />
        ) : (
          <div className="bg-background border rounded-xl p-3 sm:p-4">
            <DayGroups items={items} from={from} to={to} venueNames={venueNames} renderActions={rowActions} canSeparate={canManage}
              emptyText="Nothing held for this month yet. Captures and typed-in events show here." />
          </div>
        )}

        {dayOpen && (
          <Modal title={dayText(dayOpen) + ' — ' + format(new Date(dayOpen + 'T12:00:00'), 'd MMMM yyyy')} onClose={() => setDayOpen(null)}>
            <DaySales data={sales} date={dayOpen} venueNames={venueNames} />
            <div className="space-y-1.5" data-testid="li-day-modal" data-date={dayOpen}>
              {sortDayItems(items.filter(it => itemOnDay(it, dayOpen))).map(it => (
                <ItemRow key={it.id} item={it} venueNames={venueNames} actions={rowActions(it)} canSeparate={canManage} />
              ))}
              {!items.some(it => itemOnDay(it, dayOpen)) && <p className="text-sm text-muted-foreground py-4 text-center">Nothing held for this day.</p>}
            </div>
          </Modal>
        )}

        {eventOpen && (
          <EventModal api={api} venues={venues} item={eventOpen.item} defaultVenueId={venueId}
            onClose={() => setEventOpen(null)}
            onSaved={() => { setEventOpen(null); qc.invalidateQueries({ queryKey: ['local-info-items'] }) }} />
        )}

        {capturesOpen && (
          <CapturesModal api={api} venues={venues} defaultVenueId={venueId || venues[0]?.id || ''} onClose={() => setCapturesOpen(false)} />
        )}
      </div>
    </div>
  )
}

/**
 * The month as whole weeks, Monday first. Each day: its number, its weather
 * (the condition's icon with the high and low; recorded filled, forecast
 * dashed, as the hour strip draws them, red or amber for a warning or
 * notice as every other entry), then the other entries as their
 * icons in their severity colours. How much fits depends on the cell's own
 * width, measured: titles when there is room, else icons with how many.
 */
const CELL_TITLES = 112      // px: a cell this wide shows titles
const CELL_ICONS = 60        // px: this wide shows icons with counts; narrower, icons alone
const SEV_ICON = { warning: 'text-red-600', notice: 'text-amber-600', info: 'text-muted-foreground' }
const SEV_RANK = { warning: 0, notice: 1, info: 2 }

function useCellWidth(ref) {
  const [w, setW] = useState(null)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width / 7)))
    ro.observe(el)
    return () => ro.disconnect()
  }, [ref])
  return w
}

// A day's weather in its severity (weatherSeverity(): red a warning, amber
// worth knowing), filled once recorded and dashed while a forecast.
const WEATHER_SEV = {
  warning: { icon: 'text-red-600', recorded: 'bg-red-100 border-red-300', forecast: 'bg-red-50 border-red-500' },
  notice:  { icon: 'text-amber-600', recorded: 'bg-amber-100 border-amber-300', forecast: 'bg-amber-50 border-amber-500' },
  info:    { icon: 'text-sky-700', recorded: 'bg-muted border-transparent', forecast: 'border-muted-foreground/40' },
}

/** A day's weather in words: recorded or forecast, the summary, and how loud. */
function weatherWords(it) {
  const d = it.data || {}
  return (d.recorded ? 'Recorded: ' : 'Forecast: ') + weatherSummary(d)
    + (it.severity === 'warning' ? '. Warning' : it.severity === 'notice' ? '. Worth knowing' : '')
}

/** A day's weather in a cell: the condition and the high / low, in its severity colour. */
function CellWeather({ it, narrow }) {
  const d = it.data || {}
  const hi = d.temp_max != null ? Math.round(d.temp_max) + '°' : null
  const lo = d.temp_min != null ? Math.round(d.temp_min) + '°' : null
  const words = weatherWords(it)
  const sev = WEATHER_SEV[it.severity] ? it.severity : 'info'
  const look = WEATHER_SEV[sev]
  return (
    <span data-testid="li-cell-weather" data-code={d.weather_code} data-recorded={d.recorded ? '1' : '0'} data-severity={sev} title={words}
      className={cn('inline-flex items-center rounded border px-0.5 leading-4 tabular-nums max-w-full overflow-hidden',
        narrow ? 'gap-0 text-[10px]' : 'gap-0.5 text-[11px]',
        d.recorded ? look.recorded : cn('border-dashed', look.forecast),
        it.hidden && 'opacity-50')}>
      <WeatherIcon code={d.weather_code} className={cn('shrink-0', look.icon, narrow ? 'w-3.5 h-3.5' : 'w-4 h-4')} />
      {hi != null && <span className="font-semibold text-foreground">{hi}</span>}
      {!narrow && lo != null && <span className="text-muted-foreground">/{lo}</span>}
      <span className="sr-only">{words}</span>
    </span>
  )
}

function MonthCalendar({ grid, items, onOpenDay, sales }) {
  const byDay = useMemo(() => {
    const map = {}
    for (const cell of grid) map[cell.date] = sortDayItems(items.filter(it => itemOnDay(it, cell.date)))
    return map
  }, [grid, items])
  const gridRef = useRef(null)
  const cellW = useCellWidth(gridRef)
  const mode = cellW == null || cellW >= CELL_TITLES ? 'titles' : cellW >= CELL_ICONS ? 'icons' : 'narrow'
  const now = today()
  return (
    <div className="bg-background border rounded-xl overflow-hidden">
      <div className="grid grid-cols-7 border-b bg-muted/40">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
          <div key={d} className="px-1.5 py-1.5 text-[11px] font-semibold text-muted-foreground text-center">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7" ref={gridRef} data-testid="li-grid" data-mode={mode} data-sales={sales ? '1' : '0'}>
        {grid.map(cell => {
          const on = byDay[cell.date] || []
          // The day's weather (the loudest when two captures cover it) goes
          // at the top; everything else is drawn by its icon.
          const weather = on.find(isWeatherDay) || null
          const rest = on.filter(it => it !== weather)
          // The day's sales, at the foot of the cell (nothing on a day with none).
          const sold = sales?.days?.[cell.date] || null
          return (
            <button key={cell.date} type="button" onClick={() => onOpenDay(cell.date)}
              data-testid="li-cell" data-date={cell.date} data-count={on.length}
              aria-label={cellWords(cell.date, weather, rest, sold ? salesWords(sold, sales.currency) : '')}
              className={cn('min-w-0 overflow-hidden min-h-[72px] sm:min-h-[104px] border-b border-r p-1 sm:p-1.5 text-left align-top touch-manipulation hover:bg-muted/40 flex flex-col gap-1',
                !cell.inMonth && 'bg-muted/20 text-muted-foreground')}>
              {/* Narrow cells stack the weather under the day's number. */}
              <span className={cn('flex gap-1 min-w-0', mode === 'narrow' ? 'flex-col items-start' : 'items-center justify-between')}>
                <span className={cn('inline-flex items-center justify-center text-[11px] sm:text-xs font-medium w-5 h-5 rounded-full shrink-0',
                  cell.date === now && 'bg-primary text-primary-foreground')}>
                  {Number(cell.date.slice(8, 10))}
                </span>
                {weather && <CellWeather it={weather} narrow={mode === 'narrow'} />}
              </span>
              {mode === 'titles' ? <CellTitles items={rest} /> : <CellIcons items={rest} withCounts={mode === 'icons'} />}
              {sold && <CellSales day={sold} currency={sales.currency} mode={mode} />}
            </button>
          )
        })}
      </div>
    </div>
  )
}

/** A day cell for a screen reader: the day, its weather, what else is on and its sales (salesWords(), '' with none). */
function cellWords(date, weather, rest, salesText = '') {
  const parts = [format(new Date(date + 'T12:00:00'), 'EEEE d MMMM')]
  if (weather) parts.push(weatherWords(weather))
  if (rest.length) {
    parts.push(rest.slice(0, 3).map(it => it.title).join('; ')
      + (rest.length > 3 ? '; and ' + (rest.length - 3) + ' more' : ''))
  } else if (!weather) parts.push('nothing held')
  if (salesText) parts.push(salesText)
  return parts.join('. ')
}

/** Wide cells: the first three entries with their titles, then how many more. */
function CellTitles({ items }) {
  if (!items.length) return null
  return (
    <span className="block space-y-0.5 min-w-0">
      {items.slice(0, 3).map(it => (
        <span key={it.id} data-testid="li-chip" data-kind={it.kind} data-icon={iconFor(it) || 'weather'}
          className={cn('flex items-center gap-1 text-[10px] leading-4 px-1 py-0.5 rounded border min-w-0', SEV_CHIP[it.severity] || SEV_CHIP.info, it.hidden && 'opacity-50')}>
          <LocalInfoIcon item={it} className={cn('w-3 h-3 shrink-0', SEV_ICON[it.severity] || SEV_ICON.info)} />
          <span className="truncate">{it.title}</span>
        </span>
      ))}
      {items.length > 3 && <span className="block text-[10px] text-muted-foreground px-1" data-testid="li-more">+{items.length - 3} more</span>}
    </span>
  )
}

/**
 * Narrower cells: one icon for each icon the day's entries use (entries
 * sharing an icon share it), loudest first, with how many when there is
 * room; the titles are in the day window.
 */
function CellIcons({ items, withCounts }) {
  const groups = useMemo(() => {
    const map = new Map()
    for (const it of items) {
      const key = iconFor(it) || 'weather:' + (it.data?.weather_code ?? '')
      const g = map.get(key) || { key, item: it, count: 0, severity: it.severity, hidden: true }
      g.count++
      if ((SEV_RANK[it.severity] ?? 9) < (SEV_RANK[g.severity] ?? 9)) g.severity = it.severity
      if (!it.hidden) g.hidden = false
      map.set(key, g)
    }
    return [...map.values()].sort((a, b) => (SEV_RANK[a.severity] ?? 9) - (SEV_RANK[b.severity] ?? 9) || b.count - a.count)
  }, [items])
  if (!groups.length) return null
  const shown = groups.slice(0, withCounts ? 4 : 3)
  const left = groups.slice(shown.length).reduce((n, g) => n + g.count, 0)
  return (
    <span className="flex flex-wrap items-center gap-0.5 min-w-0">
      {shown.map(g => (
        <span key={g.key} data-testid="li-cell-icon" data-icon={g.key} data-count={g.count} data-severity={g.severity}
          className={cn('inline-flex items-center gap-px rounded border px-0.5 text-[10px] leading-4 tabular-nums', SEV_CHIP[g.severity] || SEV_CHIP.info, g.hidden && 'opacity-50')}>
          <LocalInfoIcon item={g.item} className={cn('w-3.5 h-3.5 shrink-0', SEV_ICON[g.severity] || SEV_ICON.info)} />
          {withCounts && g.count > 1 && <span>{g.count}</span>}
        </span>
      ))}
      {left > 0 && <span className="text-[10px] text-muted-foreground" data-testid="li-more">+{left}</span>}
    </span>
  )
}

/** Add or edit a typed-in event (captured items only hide). */
function EventModal({ api, venues, item, defaultVenueId, onClose, onSaved }) {
  const editing = !!item
  const [f, setF] = useState(() => ({
    venue_id: editing ? (item.venue_id || '') : (defaultVenueId || ''),
    kind: item?.kind || 'events',
    title: item?.title || '',
    details: item?.details || '',
    place: item?.place || '',
    url: item?.url || '',
    starts_on: item?.starts_on || today(),
    ends_on: item?.ends_on || '',
    time_text: item?.time_text || '',
    severity: item?.severity || 'info',
  }))
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  const [error, setError] = useState(null)
  // Only a web address can be a link (the API refuses anything else).
  const linkBad = !!f.url.trim() && !webLink(f.url)
  const save = useMutation({
    mutationFn: () => {
      const body = {
        kind: f.kind, title: f.title.trim(), details: f.details.trim() || null, place: f.place.trim() || null,
        url: f.url.trim() || null, starts_on: f.starts_on, ends_on: f.ends_on || null,
        time_text: f.time_text.trim() || null, severity: f.severity,
      }
      return editing
        ? api.patch(`/local-info/items/${item.id}`, body)
        : api.post('/local-info/items', { ...body, venue_id: f.venue_id || null })
    },
    onSuccess: onSaved,
    onError: e => setError(errText(e)),
  })
  return (
    <Modal title={editing ? 'Change this event' : 'Add a local event'} onClose={onClose}
      footer={<>
        <button type="button" className={btnPrimary} data-testid="li-ev-save" disabled={!f.title.trim() || linkBad || save.isPending} onClick={() => save.mutate()}>
          {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} {editing ? 'Save' : 'Add it'}
        </button>
        <button type="button" className={btn} onClick={onClose}>Cancel</button>
      </>}>
      <div className="space-y-3" data-testid="li-event-modal">
        {editing ? (
          <p className="text-xs text-muted-foreground">{item.venue_id ? (venues.find(v => v.id === item.venue_id)?.name || 'One venue') : 'Every venue'}</p>
        ) : (
          <Field label="Where">
            <select value={f.venue_id} onChange={e => set('venue_id', e.target.value)} data-testid="li-ev-venue" className={input}>
              <option value="">Every venue</option>
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Kind" group>
          <Segmented value={f.kind} onChange={v => set('kind', v)} options={KINDS.map(k => ({ value: k, label: KIND_LABELS[k] }))} />
        </Field>
        <Field label="What's on">
          <input value={f.title} onChange={e => set('title', e.target.value)} maxLength={200} data-testid="li-ev-title"
            placeholder="Street market on the High Street" className={input} />
        </Field>
        <Field label="Details (optional)">
          <textarea value={f.details} onChange={e => set('details', e.target.value)} maxLength={1000} rows={2} data-testid="li-ev-details"
            className={cn(input, 'py-2 min-h-[64px]')} />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="First day" group>
            <DateButton value={f.starts_on} onChange={v => set('starts_on', v)} label="First day" />
          </Field>
          <Field label="Last day (optional)" group>
            <span className="inline-flex items-center gap-1.5">
              <DateButton value={f.ends_on} onChange={v => set('ends_on', v)} min={f.starts_on} label="Last day" />
              {f.ends_on && <button type="button" className={cn(btn, 'min-h-[40px] px-2 text-xs')} onClick={() => set('ends_on', '')}>Clear</button>}
            </span>
          </Field>
          <Field label="Time (optional)">
            <input value={f.time_text} onChange={e => set('time_text', e.target.value)} maxLength={40} data-testid="li-ev-time"
              placeholder="19:00, or all day" className={cn(input, 'w-36')} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-3">
          <Field label="Place (optional)">
            <input value={f.place} onChange={e => set('place', e.target.value)} maxLength={200} data-testid="li-ev-place" className={input} />
          </Field>
          <Field label="Link (optional)">
            <input value={f.url} onChange={e => set('url', e.target.value)} maxLength={500} placeholder="https://…" data-testid="li-ev-url"
              aria-invalid={linkBad || undefined} className={input} />
            {linkBad && <span className="block text-xs text-destructive mt-1" data-testid="li-ev-url-problem">Use a web address starting with https://</span>}
          </Field>
        </div>
        <Field label="How loud" group>
          <Segmented value={f.severity} onChange={v => set('severity', v)} options={SEV_OPTIONS} />
        </Field>
        {error && <p className="text-sm text-destructive" data-testid="li-ev-error">{error}</p>}
      </div>
    </Modal>
  )
}

const CAP_BLANK = { kind: 'weather', icon: null, place: '', site: '', query: '', frequency: 'daily', every_hours: 4, enabled: true, learn_auto: true }
const when = t => format(new Date(t), 'EEE d MMM HH:mm')

/**
 * A capture's flags and what Pepper learned from them for its search
 * (migration 248): the counts, the phrases it looks for and leaves out, Learn
 * now and Forget. A forecast has no search: its flags are only shown.
 */
function LearnedPart({ s, learning, onLearn, onForget, forgetting }) {
  const [asking, setAsking] = useState(false)
  const f = s.flags || { relevant: 0, not_relevant: 0 }
  const total = (f.relevant || 0) + (f.not_relevant || 0)
  const counts = (
    <span className="inline-flex items-center gap-2 tabular-nums" data-testid="li-cap-flags" data-relevant={f.relevant || 0} data-not-relevant={f.not_relevant || 0}>
      <span className="inline-flex items-center gap-0.5"><ThumbsUp className="w-3 h-3" />{f.relevant || 0} relevant</span>
      <span className="inline-flex items-center gap-0.5"><ThumbsDown className="w-3 h-3" />{f.not_relevant || 0} not relevant</span>
    </span>
  )
  if (s.kind === 'weather') {
    if (!total) return null
    return (
      <p className="text-xs text-muted-foreground" data-testid="li-cap-learned" data-state="weather">
        Staff flags: {counts}. A forecast has no search to tune, so these are only shown.
      </p>
    )
  }
  const l = s.learned
  const has = l && ((l.look_for || []).length || (l.leave_out || []).length)
  const state = s.learn_auto === false ? 'off' : has ? 'learned' : 'none'
  return (
    <div className="rounded-lg bg-muted/40 px-2.5 py-2 space-y-1 text-xs" data-testid="li-cap-learned" data-state={state}>
      <p className="text-muted-foreground">
        {total ? <>Staff flags: {counts}</> : 'No flags yet: tap Relevant or Not relevant on what this capture finds.'}
      </p>
      {s.learn_auto === false ? (
        <p className="text-muted-foreground" data-testid="li-cap-learn-off">Learning from flags is off for this capture (Edit to switch it on).</p>
      ) : has ? (
        <div data-testid="li-cap-learned-what">
          <p className="font-medium flex items-center gap-1"><Sparkles className="w-3.5 h-3.5 text-primary" />
            Pepper learned{s.learned_at ? ' (' + when(s.learned_at) + ')' : ''}:</p>
          {(l.look_for || []).length > 0 && <p data-testid="li-cap-look-for"><span className="font-medium">Looks for</span> {l.look_for.join('; ')}</p>}
          {(l.leave_out || []).length > 0 && <p data-testid="li-cap-leave-out"><span className="font-medium">Leaves out</span> {l.leave_out.join('; ')}</p>}
          {l.summary && <p className="text-muted-foreground">{l.summary}</p>}
        </div>
      ) : l && s.learned_at ? (
        <p className="text-muted-foreground" data-testid="li-cap-learned-nothing">
          Pepper read the flags ({when(s.learned_at)}) and found no pattern yet: the search is as you set it.
        </p>
      ) : null}
      {s.learn_auto !== false && s.flags_changed && total > 0 && (
        <p className="text-muted-foreground" data-testid="li-cap-new-flags">
          {s.learned_at
            ? 'The flags changed since then: Pepper learns again before the next run, or now with Learn now.'
            : 'Pepper learns from these before the next run, or now with Learn now.'}
        </p>
      )}
      {s.learn_error && <p className="text-destructive" data-testid="li-cap-learn-error">Pepper couldn't learn from the flags last time: {s.learn_error}</p>}
      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {s.learn_auto !== false && (
          <button type="button" className={cn(btn, 'min-h-[48px] px-3 text-xs')} data-testid="li-cap-learn"
            disabled={!total || learning || s.running} onClick={() => onLearn(s)}>
            {learning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />} Learn now
          </button>
        )}
        {has && (asking ? (
          <span className="inline-flex items-center gap-1">
            <button type="button" className="min-h-[48px] px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation disabled:opacity-50"
              data-testid="li-cap-forget-yes" disabled={forgetting} onClick={() => { setAsking(false); onForget(s) }}>
              Yes, forget it
            </button>
            <button type="button" className={cn(btn, 'min-h-[48px] px-3 text-xs')} data-testid="li-cap-forget-no" onClick={() => setAsking(false)}>Keep it</button>
          </span>
        ) : (
          <button type="button" className={cn(btn, 'min-h-[48px] px-3 text-xs')} data-testid="li-cap-forget" onClick={() => setAsking(true)}>
            Forget what Pepper learned
          </button>
        ))}
      </div>
    </div>
  )
}

/** The venue's captures: what is searched, where, how often; Run now. */
const shortDay = d => format(new Date(d + 'T12:00:00'), 'EEE d MMM')
const stayHidden = n => n + ' that someone hid ' + (n === 1 ? 'stays' : 'stay') + ' hidden'

/**
 * Delete what a capture found from a day on (never before today at the
 * venue), until a day or with no end. The count is the route's dry run, asked
 * again whenever the days change; deleting takes two taps (Delete N, then Yes).
 */
function ClearFuturePart({ api, s, today, onDone, onClose }) {
  const [from, setFrom] = useState(today)
  const [until, setUntil] = useState(null)
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState(null)
  const body = { source_id: s.id, from, until }
  const q = useQuery({
    queryKey: ['local-info-clear', s.id, from, until],
    queryFn: () => api.post('/local-info/items/delete', { ...body, dry_run: true }),
    staleTime: 0, gcTime: 0, retry: false,
  })
  const go = useMutation({
    mutationFn: () => api.post('/local-info/items/delete', { ...body, dry_run: false }),
    onSuccess: res => onDone(res),
    onError: e => { setAsking(false); setError(errText(e)) },
  })
  const pickFrom = v => { setFrom(v); setUntil(u => (u && u < v ? v : u)); setAsking(false) }
  const pickUntil = v => { setUntil(v); setAsking(false) }
  const r = q.data
  const n = r ? r.deleted + r.hidden : 0
  const range = until ? 'between ' + shortDay(from) + ' and ' + shortDay(until) : 'from ' + shortDay(from) + ' on'
  const count = q.isLoading ? 'Counting…'
    : !r ? null
    : !n ? 'Nothing this capture found starts ' + range + (r.kept ? ' (' + stayHidden(r.kept) + ')' : '') + '.'
    : n + (n === 1 ? ' entry starts ' : ' entries start ') + range + ': ' + r.deleted + ' will be deleted'
      + (r.hidden ? ', ' + r.hidden + ' that people flagged will be hidden instead, so Pepper keeps learning from the flags' : '') + '.'
      + (r.kept ? ' ' + stayHidden(r.kept) + '.' : '')
      + (r.handed_over ? ' ' + r.handed_over + (r.handed_over === 1 ? ' of them was' : ' of them were') + ' also found by another capture: that report stays on the calendar.' : '')
  return (
    <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 space-y-2 text-xs" data-testid="li-cap-clear-panel">
      <p className="text-sm font-medium">Delete future entries this capture found</p>
      <div className="flex flex-wrap items-end gap-2">
        <div className="space-y-1">
          <span className="block text-muted-foreground">From</span>
          <span data-testid="li-cap-clear-from" data-value={from}>
            <DateButton value={from} min={today} onChange={pickFrom} label="From" className="h-12" />
          </span>
        </div>
        <div className="space-y-1">
          <span className="block text-muted-foreground">Until (optional)</span>
          <span data-testid="li-cap-clear-until" data-value={until || ''}>
            <DateButton value={until} min={from} onChange={pickUntil} label="Until" placeholder="No end" className="h-12" />
          </span>
        </div>
        {until && (
          <button type="button" className={cn(btn, 'min-h-[48px] text-xs')} data-testid="li-cap-clear-no-end" onClick={() => pickUntil(null)}>
            No end
          </button>
        )}
      </div>
      <p data-testid="li-cap-clear-count" data-deleted={r?.deleted ?? ''} data-hidden={r?.hidden ?? ''} data-kept={r?.kept ?? ''} data-handed-over={r?.handed_over ?? ''}>{count}</p>
      <p className="text-muted-foreground">
        {s.kind === 'weather'
          ? 'The next run fills the forecast in again.'
          : 'Its next run can find some of them again: turn the capture off first to stop that.'}
      </p>
      {(error || q.error) && <p className="text-destructive" data-testid="li-cap-clear-error">{error || errText(q.error)}</p>}
      <div className="flex flex-wrap items-center gap-1.5">
        {asking ? (
          <>
            <span className="font-medium" data-testid="li-cap-clear-sure">Delete {n === 1 ? 'it' : 'all ' + n} for good?</span>
            <button type="button" data-testid="li-cap-clear-yes" disabled={go.isPending} onClick={() => go.mutate()}
              className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-semibold touch-manipulation disabled:opacity-50">
              {go.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Yes, delete
            </button>
            <button type="button" className={cn(btn, 'min-h-[48px] text-xs')} data-testid="li-cap-clear-no" onClick={() => setAsking(false)}>Keep them</button>
          </>
        ) : (
          <>
            <button type="button" data-testid="li-cap-clear-go" disabled={!n || q.isFetching} onClick={() => { setError(null); setAsking(true) }}
              className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-lg border border-destructive/40 text-destructive text-xs font-semibold touch-manipulation hover:bg-destructive/10 disabled:opacity-50">
              <CalendarX className="w-3.5 h-3.5" /> {n ? 'Delete ' + n + (n === 1 ? ' entry' : ' entries') : 'Delete'}
            </button>
            <button type="button" className={cn(btn, 'min-h-[48px] text-xs')} data-testid="li-cap-clear-cancel" onClick={onClose}>Cancel</button>
          </>
        )}
      </div>
    </div>
  )
}

function CapturesModal({ api, venues, defaultVenueId, onClose }) {
  const qc = useQueryClient()
  const [venueId, setVenueId] = useState(defaultVenueId)
  const [mode, setMode] = useState('list')             // 'list' | 'edit'
  const [draft, setDraft] = useState(null)             // { id? , ...CAP_BLANK }
  const [notice, setNotice] = useState(null)
  const [error, setError] = useState(null)
  const [clearing, setClearing] = useState(null)       // the capture whose Delete future entries is open

  const q = useQuery({
    queryKey: ['local-info-sources', venueId],
    queryFn: () => api.get(`/local-info/venues/${venueId}/sources`),
    enabled: !!venueId,
    refetchInterval: 4000,
  })
  const sources = q.data?.sources || []
  const venueToday = localDateTime(new Date(), q.data?.venue?.timezone || 'Europe/London').date
  const cleared = res => {
    setClearing(null); setError(null)
    setNotice(res.deleted + (res.deleted === 1 ? ' entry' : ' entries') + ' deleted'
      + (res.hidden ? ', ' + res.hidden + ' flagged ' + (res.hidden === 1 ? 'finding' : 'findings') + ' hidden instead' : '') + '.')
    qc.invalidateQueries({ queryKey: ['local-info-items'] })
    qc.invalidateQueries({ queryKey: ['local-info-sources'] })
  }

  // When a running capture finishes, its findings are on the page: refetch them.
  const runningRef = useRef(0)
  useEffect(() => {
    const running = sources.filter(s => s.running).length
    if (running < runningRef.current) qc.invalidateQueries({ queryKey: ['local-info-items'] })
    runningRef.current = running
  }, [sources, qc])

  const done = () => { setMode('list'); setDraft(null); setError(null); qc.invalidateQueries({ queryKey: ['local-info-sources'] }) }
  const save = useMutation({
    mutationFn: () => {
      const body = {
        kind: draft.kind, place: draft.place.trim(), frequency: draft.frequency,
        every_hours: draft.frequency === 'hours' ? Number(draft.every_hours) || 4 : null,
        site: draft.kind === 'weather' ? null : (draft.site.trim() || null),
        query: draft.kind === 'weather' ? null : (draft.query.trim() || null),
        enabled: draft.enabled,
        learn_auto: draft.learn_auto !== false,
        icon: draft.kind === 'weather' ? null : (draft.icon || null),
      }
      return draft.id ? api.patch(`/local-info/sources/${draft.id}`, body) : api.post(`/local-info/venues/${venueId}/sources`, body)
    },
    // What a capture found carries its icon: a changed icon or kind redraws them.
    onSuccess: () => { done(); qc.invalidateQueries({ queryKey: ['local-info-items'] }) },
    onError: e => setError(errText(e)),
  })
  const remove = useMutation({
    mutationFn: id => api.delete(`/local-info/sources/${id}`),
    onSuccess: () => { done(); qc.invalidateQueries({ queryKey: ['local-info-items'] }) },
    onError: e => setError(errText(e)),
  })
  const toggle = useMutation({
    mutationFn: s => api.patch(`/local-info/sources/${s.id}`, { enabled: !s.enabled }),
    onSuccess: done,
    onError: e => setError(errText(e)),
  })
  const runNow = useMutation({
    mutationFn: id => api.post(`/local-info/sources/${id}/run`),
    onSuccess: () => { setError(null); setNotice('Running in the background — findings appear in a minute.'); qc.invalidateQueries({ queryKey: ['local-info-sources'] }) },
    onError: e => setError(errText(e)),
  })
  const learn = useMutation({
    mutationFn: s => api.post(`/local-info/sources/${s.id}/learn`),
    onSuccess: res => {
      setError(null)
      const l = res?.learned
      const n = (l?.relevant || 0) + (l?.not_relevant || 0)
      const found = l && ((l.look_for || []).length || (l.leave_out || []).length)
      setNotice(found
        ? 'Pepper learned from ' + n + ' ' + (n === 1 ? 'flag' : 'flags') + ': the next run searches with it.'
        : 'Pepper read ' + n + ' ' + (n === 1 ? 'flag' : 'flags') + ' and found no pattern yet: the search stays as you set it.')
      qc.invalidateQueries({ queryKey: ['local-info-sources'] })
    },
    onError: e => setError(errText(e)),
  })
  const forget = useMutation({
    mutationFn: s => api.delete(`/local-info/sources/${s.id}/learned`),
    onSuccess: () => { setError(null); setNotice('Forgotten: the search uses your own words only until new flags come in.'); qc.invalidateQueries({ queryKey: ['local-info-sources'] }) },
    onError: e => setError(errText(e)),
  })

  return (
    <Modal title={mode === 'list' ? 'Captures' : (draft?.id ? 'Change this capture' : 'Add a capture')} onClose={onClose}
      footer={mode === 'list' ? (
        <button type="button" className={btnPrimary} data-testid="li-cap-add" disabled={!venueId}
          onClick={() => { setDraft({ ...CAP_BLANK }); setMode('edit'); setError(null); setNotice(null) }}>
          <Plus className="w-4 h-4" /> Add a capture
        </button>
      ) : (
        <>
          <button type="button" className={btnPrimary} data-testid="li-cap-save" disabled={!draft?.place.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save
          </button>
          <button type="button" className={btn} onClick={() => { setMode('list'); setDraft(null); setError(null) }}>Back</button>
        </>
      )}>
      {mode === 'list' ? (
        <div className="space-y-3" data-testid="li-captures-modal">
          <Field label="Venue">
            <select value={venueId} onChange={e => setVenueId(e.target.value)} data-testid="li-cap-venue" className={input}>
              {!venueId && <option value="">Pick a venue</option>}
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          </Field>
          <p className="text-xs text-muted-foreground">
            A capture runs on its own schedule: the weather from the forecast service, the rest a web search by Pepper.
            What it finds lands on the calendar; hide anything you don't want shown.
          </p>
          {notice && <p className="text-sm text-emerald-700" data-testid="li-cap-notice">{notice}</p>}
          {error && <p className="text-sm text-destructive" data-testid="li-cap-error">{error}</p>}
          {q.isLoading && venueId ? (
            <div className="py-6 flex justify-center"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : sources.length === 0 ? (
            <p className="text-sm text-muted-foreground py-4 text-center">No captures here yet.</p>
          ) : (
            <div className="space-y-2">
              {sources.map(s => {
                return (
                  <div key={s.id} className={cn('border rounded-lg p-3 space-y-1.5', !s.enabled && 'opacity-60')} data-testid="li-cap-row" data-kind={s.kind}>
                    <div className="flex flex-wrap items-center gap-2">
                      <span data-testid="li-cap-row-icon" data-icon={iconFor(s) || 'weather'} title={s.kind === 'weather' ? 'Each day shows its weather' : iconLabel(iconFor(s))}
                        className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary shrink-0">
                        <LocalInfoIcon source={s} className="w-4 h-4" />
                      </span>
                      <span className="text-sm font-medium">{KIND_LABELS[s.kind]} — {s.place}</span>
                      {!s.enabled && <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">Off</span>}
                      {s.running && <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800" data-testid="li-cap-running"><Loader2 className="w-3 h-3 animate-spin" />Running</span>}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {frequencyText(s)}{s.site ? ' · only ' + s.site : ''}{s.query ? ' · also: ' + s.query : ''}
                    </p>
                    <p className="text-xs text-muted-foreground" data-testid="li-cap-last">
                      {s.last_run_at ? 'Last ran ' + format(new Date(s.last_run_at), 'EEE d MMM HH:mm') : 'Hasn\'t run yet'}
                      {s.enabled && s.next_run_at && !s.running ? ' · next ' + format(new Date(s.next_run_at), 'EEE d MMM HH:mm') : ''}
                    </p>
                    {s.last_error && <p className="text-xs text-destructive" data-testid="li-cap-last-error">{s.last_error}</p>}
                    {s.merged > 0 && (
                      <p className="text-xs text-muted-foreground" data-testid="li-cap-merged" data-count={s.merged}>
                        {s.merged === 1 ? '1 of its findings is' : s.merged + ' of its findings are'} the same event as another entry, and shown under it.
                      </p>
                    )}
                    {s.merge_error && <p className="text-xs text-destructive" data-testid="li-cap-merge-error">Pepper couldn't put the same events together after the last run: {s.merge_error}</p>}
                    <LearnedPart s={s} learning={learn.isPending && learn.variables?.id === s.id} onLearn={x => learn.mutate(x)}
                      forgetting={forget.isPending} onForget={x => forget.mutate(x)} />
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      <button type="button" className={cn(btn, 'min-h-[48px] px-2.5 text-xs')} data-testid="li-cap-run"
                        disabled={runNow.isPending || s.running} onClick={() => runNow.mutate(s.id)}>
                        <Play className="w-3.5 h-3.5" /> Run now
                      </button>
                      <button type="button" className={cn(btn, 'min-h-[48px] px-2.5 text-xs')} data-testid="li-cap-edit"
                        onClick={() => { setDraft({ id: s.id, kind: s.kind, icon: s.icon || null, place: s.place, site: s.site || '', query: s.query || '', frequency: s.frequency, every_hours: s.every_hours || 4, enabled: s.enabled, learn_auto: s.learn_auto !== false }); setMode('edit'); setError(null); setNotice(null); setClearing(null) }}>
                        <Pencil className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button type="button" className={cn(btn, 'min-h-[48px] px-2.5 text-xs')} data-testid="li-cap-toggle" onClick={() => toggle.mutate(s)}>
                        {s.enabled ? 'Turn off' : 'Turn on'}
                      </button>
                      <button type="button" className={cn(btn, 'min-h-[48px] px-2.5 text-xs', clearing === s.id && 'bg-muted')} data-testid="li-cap-clear"
                        aria-expanded={clearing === s.id} onClick={() => { setClearing(c => (c === s.id ? null : s.id)); setNotice(null) }}>
                        <CalendarX className="w-3.5 h-3.5" /> Delete future entries
                      </button>
                      <ConfirmDelete label="Delete" confirmLabel="Yes — it and what it captured" onConfirm={() => remove.mutate(s.id)} />
                    </div>
                    {clearing === s.id && (
                      <ClearFuturePart key={s.id} api={api} s={s} today={venueToday} onDone={cleared} onClose={() => setClearing(null)} />
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3" data-testid="li-cap-form">
          <Field label="What to capture" group>
            <Segmented value={draft.kind} onChange={v => setDraft(p => ({ ...p, kind: v }))}
              options={KINDS.map(k => ({ value: k, label: KIND_LABELS[k] }))} />
          </Field>
          <Field label="Place">
            <input value={draft.place} onChange={e => setDraft(p => ({ ...p, place: e.target.value }))} maxLength={200} data-testid="li-cap-place"
              placeholder="Ware, Hertfordshire — or a postcode" className={input} />
          </Field>
          {draft.kind !== 'weather' && (
            <>
              <Field label="Icon" group>
                <IconPicker kind={draft.kind} value={draft.icon} onChange={v => setDraft(p => ({ ...p, icon: v }))} />
              </Field>
              <Field label="Only this site (optional)">
                <input value={draft.site} onChange={e => setDraft(p => ({ ...p, site: e.target.value }))} maxLength={100} data-testid="li-cap-site"
                  placeholder="hertfordshiremercury.co.uk" className={input} />
              </Field>
              <Field label="Also look for (optional)">
                <input value={draft.query} onChange={e => setDraft(p => ({ ...p, query: e.target.value }))} maxLength={300} data-testid="li-cap-query"
                  placeholder="markets, football matches" className={input} />
              </Field>
              <Field label="Learn from staff flags" group>
                <span data-testid="li-cap-learn-auto" data-value={draft.learn_auto !== false ? 'on' : 'off'}>
                  <Segmented value={draft.learn_auto !== false ? 'on' : 'off'} onChange={v => setDraft(p => ({ ...p, learn_auto: v === 'on' }))}
                    options={[{ value: 'on', label: 'On' }, { value: 'off', label: 'Off' }]} />
                </span>
              </Field>
              <p className="text-xs text-muted-foreground -mt-1">
                {draft.learn_auto !== false
                  ? 'When staff flag what this capture finds as relevant or not, Pepper reads the flags before its next run and tunes this search. Your own words above always stay.'
                  : 'The search uses your own words only; flags are still shown.'}
                {draft.id && draft.kind !== sources.find(x => x.id === draft.id)?.kind ? ' Another kind starts afresh: what Pepper learned is forgotten.' : ''}
              </p>
            </>
          )}
          <Field label="How often" group>
            <span className="inline-flex flex-wrap items-center gap-2">
              <Segmented value={draft.frequency} onChange={v => setDraft(p => ({ ...p, frequency: v }))}
                options={FREQUENCIES.map(fq => ({ value: fq, label: FREQ_LABELS[fq] }))} />
              {draft.frequency === 'hours' && (
                <select value={draft.every_hours} onChange={e => setDraft(p => ({ ...p, every_hours: Number(e.target.value) }))}
                  data-testid="li-cap-hours" aria-label="Every how many hours" className={cn(input, 'w-auto')}>
                  {HOUR_CHOICES.map(h => <option key={h} value={h}>Every {h} {h === 1 ? 'hour' : 'hours'}</option>)}
                </select>
              )}
            </span>
          </Field>
          <p className="text-xs text-muted-foreground">
            {draft.frequency === 'daily' ? 'Runs early each morning, before the day\'s trade.'
              : draft.frequency === 'weekly' ? 'Runs early on Monday mornings.'
                : 'Runs through the day, every few hours.'}
          </p>
          {error && <p className="text-sm text-destructive" data-testid="li-cap-error">{error}</p>}
        </div>
      )}
    </Modal>
  )
}

/**
 * The capture form's icon (migration 350): Default (the kind's own icon) or
 * one of the list, the capture's kind first. Tapping one picks it and names
 * it above the grid; saved with the form's own Save. Weather has none.
 */
function IconPicker({ kind, value, onChange }) {
  const picked = value || null
  const list = useMemo(() => iconsForKind(kind), [kind])
  const name = picked ? iconLabel(picked) : 'Default (' + iconLabel(KIND_DEFAULT_ICON[kind]).toLowerCase() + ')'
  return (
    <div data-testid="li-cap-icon" data-value={picked || ''} className="space-y-1.5">
      <p className="text-sm flex items-center gap-2" data-testid="li-cap-icon-name">
        <span className="inline-flex items-center justify-center w-7 h-7 rounded-full bg-primary/10 text-primary shrink-0">
          <LocalInfoIcon kind={kind} iconKey={picked} className="w-4 h-4" />
        </span>
        <span><span className="font-medium">{name}</span>
          <span className="block text-xs text-muted-foreground">Everything this capture finds shows this icon on the calendar.</span></span>
      </p>
      <div className="flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onChange(null)} aria-pressed={!picked} data-testid="li-cap-icon-default"
          className={cn('inline-flex items-center justify-center gap-1.5 h-12 min-w-[48px] px-3 rounded-lg border text-xs font-medium touch-manipulation',
            !picked ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
          <LocalInfoIcon kind={kind} className="w-5 h-5" /> Default
        </button>
        {list.map(i => (
          <button key={i.key} type="button" onClick={() => onChange(i.key)} aria-pressed={picked === i.key}
            aria-label={i.label} title={i.label} data-testid="li-cap-icon-option" data-key={i.key}
            className={cn('inline-flex items-center justify-center w-12 h-12 rounded-lg border touch-manipulation',
              picked === i.key ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
            <IconByKey iconKey={i.key} className="w-5 h-5" />
          </button>
        ))}
      </div>
    </div>
  )
}
