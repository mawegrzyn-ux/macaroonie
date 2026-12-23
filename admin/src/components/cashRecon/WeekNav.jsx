// src/components/cashRecon/WeekNav.jsx
//
// The week a page shows: a week back, the week itself (a tap opens the
// device's own calendar), a week on, and This week when it is another one.
// The cash-up and the Rota share it. `weekStart` is a Monday, YYYY-MM-DD, and
// onChange gets one.

import { addDays, addWeeks, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Btn, DateButton, IconBtn } from '@/components/kit'
import { getMonday } from './parts'

/** "21 to 27 Dec", "28 Dec to 3 Jan", with the year when it isn't this one. */
export function weekText(monday, now = new Date()) {
  const a = parseISO(monday), b = addDays(a, 6)
  return format(a, a.getMonth() === b.getMonth() ? 'd' : 'd MMM') + ' to ' + format(b, b.getFullYear() === now.getFullYear() ? 'd MMM' : 'd MMM yyyy')
}

export default function WeekNav({ weekStart, onChange }) {
  const now = getMonday(new Date())
  const step = n => onChange(getMonday(addWeeks(parseISO(weekStart), n)))
  return (
    <div className="flex items-center gap-1 shrink-0" data-testid="week-nav">
      <IconBtn icon={ChevronLeft} label="The week before" onClick={() => step(-1)} />
      <DateButton value={weekStart} label="Week" text={weekText(weekStart)} className="font-semibold" onChange={d => onChange(getMonday(parseISO(d)))} />
      <IconBtn icon={ChevronRight} label="The week after" onClick={() => step(1)} />
      {weekStart !== now && <Btn onClick={() => onChange(now)}>This week</Btn>}
    </div>
  )
}
