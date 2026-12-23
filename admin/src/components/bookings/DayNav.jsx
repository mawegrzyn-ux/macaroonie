// src/components/bookings/DayNav.jsx
//
// The day a page shows: a day back, the day itself (a tap opens the device's
// own calendar), a day on, and Today when it is another one. Bookings and the
// Timeline share it. `today` is the venue's (venueToday()).

import { addDays, format, parseISO } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Btn, DateButton, IconBtn } from '@/components/kit'

export default function DayNav({ date, today, onChange }) {
  const step = n => onChange(format(addDays(parseISO(date), n), 'yyyy-MM-dd'))
  const is = date === today
  return (
    <div className="flex items-center gap-1 shrink-0" data-testid="day-nav">
      <IconBtn icon={ChevronLeft} label="The day before" onClick={() => step(-1)} />
      <DateButton value={date} onChange={onChange} label="Day" text={(is ? 'Today, ' : '') + format(parseISO(date), 'EEE d MMM')} className="font-semibold" />
      <IconBtn icon={ChevronRight} label="The day after" onClick={() => step(1)} />
      {!is && <Btn onClick={() => onChange(today)}>Today</Btn>}
    </div>
  )
}

/** True while the screen is at least this wide: a booking opens beside the page, not over it. */
export function useWide(px = 1240) {
  const [wide, setWide] = useState(() => window.matchMedia(`(min-width: ${px}px)`).matches)
  useEffect(() => {
    const m = window.matchMedia(`(min-width: ${px}px)`)
    const fn = () => setWide(m.matches)
    m.addEventListener('change', fn)
    return () => m.removeEventListener('change', fn)
  }, [px])
  return wide
}
