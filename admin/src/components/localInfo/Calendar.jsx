// src/components/localInfo/Calendar.jsx
//
// Local info's month (MonthCalendar), and what a tap on a day opens
// (DayWindow). The month is whole weeks, Monday first. Each day: its number,
// its weather (the condition's icon with the high and low; recorded filled,
// forecast dashed, red or amber for a warning or worth knowing as every other
// entry), then the other entries by their icons in their severity colours,
// then the day's sales (the forecast area's CellSales, only placed here). How
// much fits depends on the cell's own width, measured: titles when there is
// room, else icons with how many. `today` is the venue's day.

import { useEffect, useMemo, useRef, useState } from 'react'
import { CalendarDays, Plus } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, Modal } from '@/components/kit'
import { CellSales, DaySales, salesWords } from '@/components/forecast/shared'
import { itemOnDay, sortDayItems, isWeatherDay, weatherSummary, iconFor } from '@shared/localInfo.js'
import { WeatherIcon } from './weather'
import { SEV_CHIP, ItemRow, LocalInfoIcon } from './shared'
import { dayTitle } from './localInfoWords'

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
      className={cn('inline-flex items-center rounded border px-1 py-0.5 text-xs leading-4 tabular-nums max-w-full overflow-hidden', narrow ? 'gap-0' : 'gap-0.5',
        d.recorded ? look.recorded : cn('border-dashed', look.forecast), it.hidden && 'opacity-50')}>
      <WeatherIcon code={d.weather_code} className={cn('shrink-0', look.icon, narrow ? 'w-3.5 h-3.5' : 'w-4 h-4')} />
      {hi != null && <span className="font-semibold text-foreground">{hi}</span>}
      {!narrow && lo != null && <span className="text-muted-foreground">/{lo}</span>}
      <span className="sr-only">{words}</span>
    </span>
  )
}

export function MonthCalendar({ grid, items, onOpenDay, sales, today }) {
  const byDay = useMemo(() => {
    const map = {}
    for (const cell of grid) map[cell.date] = sortDayItems(items.filter(it => itemOnDay(it, cell.date)))
    return map
  }, [grid, items])
  const gridRef = useRef(null)
  const cellW = useCellWidth(gridRef)
  const mode = cellW == null || cellW >= CELL_TITLES ? 'titles' : cellW >= CELL_ICONS ? 'icons' : 'narrow'
  return (
    // Clipped, not overflow-hidden: the days' names then stay on top as the weeks scroll under them.
    <div className="rounded-xl border bg-background overflow-clip">
      <div className="grid grid-cols-7 border-b sticky top-0 z-10 bg-background">
        {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => (
          <div key={d} className="px-2 py-2 text-xs font-semibold text-muted-foreground">{d}</div>
        ))}
      </div>
      <div className="grid grid-cols-7" ref={gridRef} data-testid="li-grid" data-mode={mode} data-sales={sales ? '1' : '0'}>
        {grid.map((cell, i) => {
          const on = byDay[cell.date] || []
          // The day's weather (the loudest when two captures cover it) goes
          // at the top; everything else is drawn by its icon.
          const weather = on.find(isWeatherDay) || null
          const rest = on.filter(it => it !== weather)
          // The day's sales, at the foot of the cell (nothing on a day with none).
          const sold = sales?.days?.[cell.date] || null
          return (
            // kit-ok: a whole day of the calendar that opens it
            <button key={cell.date} type="button" onClick={() => onOpenDay(cell.date)}
              data-testid="li-cell" data-date={cell.date} data-count={on.length} aria-current={cell.date === today ? 'date' : undefined}
              aria-label={cellWords(cell.date, today, weather, rest, sold ? salesWords(sold, sales.currency) : '')}
              className={cn('min-w-0 overflow-hidden min-h-[72px] sm:min-h-[84px] p-1 sm:p-1.5 text-left align-top touch-manipulation hover:bg-muted flex flex-col gap-1',
                i % 7 !== 6 && 'border-r', i < grid.length - 7 && 'border-b', !cell.inMonth && 'bg-muted/50 text-muted-foreground')}>
              {/* Narrow cells stack the weather under the day's number. */}
              <span className={cn('flex gap-1 min-w-0', mode === 'narrow' ? 'flex-col items-start' : 'items-center justify-between')}>
                <span className={cn('inline-flex items-center justify-center text-sm font-semibold min-w-[1.75rem] h-7 px-1 rounded-full shrink-0',
                  cell.date === today && 'bg-foreground text-background')}>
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
function cellWords(date, today, weather, rest, salesText = '') {
  const parts = [dayTitle(date, today)]
  if (weather) parts.push(weatherWords(weather))
  if (rest.length) {
    parts.push(rest.slice(0, 3).map(it => it.title).join('; ')
      + (rest.length > 3 ? '; and ' + (rest.length - 3) + ' more' : ''))
  } else if (!weather) parts.push('nothing known')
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
          className={cn('flex items-center gap-1 text-xs leading-4 px-1 py-0.5 rounded border min-w-0', SEV_CHIP[it.severity] || SEV_CHIP.info, it.hidden && 'opacity-50')}>
          <LocalInfoIcon item={it} className={cn('w-3.5 h-3.5 shrink-0', SEV_ICON[it.severity] || SEV_ICON.info)} />
          <span className="truncate">{it.title}</span>
        </span>
      ))}
      {items.length > 3 && <span className="block text-xs text-muted-foreground px-1" data-testid="li-more">+{items.length - 3} more</span>}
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
          className={cn('inline-flex items-center gap-px rounded border px-0.5 text-xs leading-4 tabular-nums', SEV_CHIP[g.severity] || SEV_CHIP.info, g.hidden && 'opacity-50')}>
          <LocalInfoIcon item={g.item} className={cn('w-3.5 h-3.5 shrink-0', SEV_ICON[g.severity] || SEV_ICON.info)} />
          {withCounts && g.count > 1 && <span>{g.count}</span>}
        </span>
      ))}
      {left > 0 && <span className="text-xs text-muted-foreground" data-testid="li-more">+{left}</span>}
    </span>
  )
}

/**
 * Everything on one day: its sales, then its entries with what can be done to
 * each. `onAdd` (Manage) adds an event with the day filled in. A flag's note
 * typed and not saved is work the window asks about before it closes.
 */
export function DayWindow({ date, today, items, sales, venueNames, everyVenue, renderActions, canManage, onAdd, onClose }) {
  const [holding, setHolding] = useState(() => new Set())
  const onHolds = (id, on) => setHolding(h => { const n = new Set(h); if (on) n.add(id); else n.delete(id); return n })
  const list = sortDayItems(items.filter(it => itemOnDay(it, date)))
  return (
    <Modal wide title={dayTitle(date, today)} onClose={onClose} dirty={holding.size > 0}
      footer={onAdd && list.length > 0 && <Btn onClick={onAdd} data-testid="li-day-add"><Plus className="w-4 h-4" /> Add an event on this day</Btn>}>
      <DaySales data={sales} date={date} venueNames={venueNames} />
      <div className="space-y-2" data-testid="li-day-modal" data-date={date}>
        {list.map(it => (
          <ItemRow key={it.id} item={it} venueNames={everyVenue ? venueNames : undefined} actions={renderActions(it)} canSeparate={canManage} today={today} onDay={date} onHolds={onHolds} />
        ))}
        {!list.length && (
          <EmptyPage icon={CalendarDays} title="Nothing is known for this day">
            {onAdd && <Btn onClick={onAdd} data-testid="li-day-add"><Plus className="w-4 h-4" /> Add an event on this day</Btn>}
          </EmptyPage>
        )}
      </div>
    </Modal>
  )
}
