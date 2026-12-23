// src/components/dashboards/nav.jsx
//
// The one date navigator for every dashboard (H&S, Cash, Rota, and the blank
// ones on the Dashboards page, desktop and phone). Since any dashboard can
// hold any widget (migration 152), it always tracks a single selected day,
// and the week is the Monday-to-Sunday week that day falls in:
//   ctx = { date, weekStart, selectedDay, setSelectedDay }
// H&S widgets read ctx.date; cash and rota widgets read ctx.weekStart and
// ctx.selectedDay (day tiles and the rota grid set it).
//
// What the bar shows depends on the widgets on the dashboard
// (navModeFor(), each widget type's `nav` in widgetTypes.jsx):
//   'day'   one day, arrows step a day
//   'week'  one week, arrows step a week (the selected day becomes today if
//           it's in that week, else the Monday, as the Cash Dashboard always
//           did)
//   'both'  the day and its week, inner arrows step a day, outer arrows a week
// Tapping the label opens the device's date picker in every mode.

import { useState, useMemo, useCallback } from 'react'
import { format, addDays, addWeeks, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { cn, openPicker } from '@/lib/utils'
import { Btn, IconBtn } from '@/components/kit'
import { getMonday, isoWeekDates } from '@/pages/CashRecon'

function todayStr() {
  return format(new Date(), 'yyyy-MM-dd')
}

export function useDashboardNav() {
  const [date, setDate] = useState(todayStr)
  const weekStart = getMonday(parseISO(date))

  const stepDay = useCallback(delta => {
    setDate(d => format(addDays(parseISO(d), delta), 'yyyy-MM-dd'))
  }, [])
  const stepWeek = useCallback(delta => {
    setDate(d => {
      const monday = format(addWeeks(parseISO(getMonday(parseISO(d))), delta), 'yyyy-MM-dd')
      const today = todayStr()
      return isoWeekDates(monday).includes(today) ? today : monday
    })
  }, [])
  const goToday = useCallback(() => setDate(todayStr()), [])

  const ctx = useMemo(
    () => ({ date, weekStart, selectedDay: date, setSelectedDay: setDate }),
    [date, weekStart],
  )
  return { date, weekStart, setDate, stepDay, stepWeek, goToday, ctx }
}

/** 'day' | 'week' | 'both' for a dashboard's widgets; `fallback` when none needs a date. */
export function navModeFor(widgets, typeByKey, fallback = 'day') {
  let day = false
  let week = false
  for (const w of widgets) {
    const nav = typeByKey[w.widget_type]?.nav
    if (nav === 'day' || nav === 'both') day = true
    if (nav === 'week' || nav === 'both') week = true
  }
  if (day && week) return 'both'
  if (week) return 'week'
  if (day) return 'day'
  return fallback
}

function weekLabel(weekStart) {
  return `${format(parseISO(weekStart), 'd MMM')} to ${format(addDays(parseISO(weekStart), 6), 'd MMM yyyy')}`
}

// Shorter, for the second line in 'both' mode: "5 to 11 Oct", "28 Sep to 4 Oct".
function shortWeekLabel(weekStart) {
  const start = parseISO(weekStart)
  const end = addDays(start, 6)
  return start.getMonth() === end.getMonth()
    ? `${format(start, 'd')} to ${format(end, 'd MMM')}`
    : `${format(start, 'd MMM')} to ${format(end, 'd MMM')}`
}

export function DashboardNav({ nav, mode, mobile = false }) {
  const { date, weekStart, setDate, stepDay, stepWeek, goToday } = nav
  const today = todayStr()
  const isToday = date === today
  const isThisWeek = weekStart === getMonday(new Date())
  const dayText = isToday ? 'Today' : format(parseISO(date), 'EEE d MMM yyyy')

  const showReset = mode === 'week' ? !isThisWeek : !isToday
  const resetText = mode === 'week' ? 'This week' : 'Today'

  const label = (
    <div className={cn('relative', mobile ? 'flex-1 min-w-0' : 'shrink-0')}>
      <div className={cn(
        'px-3 rounded-lg text-center whitespace-nowrap overflow-hidden touch-manipulation flex flex-col justify-center',
        mobile ? 'w-full min-h-[48px] border' : 'w-52 min-h-[48px] border bg-background hover:bg-accent',
      )}>
        {mode === 'week' ? (
          <span className="text-sm font-medium truncate">{weekLabel(weekStart)}</span>
        ) : mode === 'both' ? (
          <>
            <span className="text-sm font-medium leading-tight truncate">{dayText}</span>
            <span className="text-xs text-muted-foreground leading-tight truncate">Week {shortWeekLabel(weekStart)}</span>
          </>
        ) : (
          <span className="text-sm font-medium truncate">{dayText}</span>
        )}
      </div>
      <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)}
        onClick={openPicker} aria-label="Pick a date"
        className="absolute inset-0 opacity-0 cursor-pointer w-full" />
    </div>
  )

  return (
    <div className={cn('flex items-center gap-1.5', mobile ? 'w-full' : 'shrink-0')}>
      {mode === 'both' && (
        <IconBtn icon={ChevronsLeft} className="border bg-background" label="Previous week" onClick={() => stepWeek(-1)} />
      )}
      {mode === 'week' ? (
        <IconBtn icon={ChevronLeft} className="border bg-background" label="Previous week" onClick={() => stepWeek(-1)} />
      ) : (
        <IconBtn icon={ChevronLeft} className="border bg-background" label="Previous day" onClick={() => stepDay(-1)} />
      )}
      {label}
      {mode === 'week' ? (
        <IconBtn icon={ChevronRight} className="border bg-background" label="Next week" onClick={() => stepWeek(1)} />
      ) : (
        <IconBtn icon={ChevronRight} className="border bg-background" label="Next day" onClick={() => stepDay(1)} />
      )}
      {mode === 'both' && (
        <IconBtn icon={ChevronsRight} className="border bg-background" label="Next week" onClick={() => stepWeek(1)} />
      )}
      {showReset && <Btn kind="quiet" onClick={goToday}>{resetText}</Btn>}
    </div>
  )
}
