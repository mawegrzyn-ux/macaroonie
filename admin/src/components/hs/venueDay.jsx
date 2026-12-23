// The day a Health and safety page is on (Food safety, Checklists): the
// venue's own today, held from when the person came to it. A closing round
// goes on past midnight, so the page never moves to the next day by itself:
// a line says a new day has begun, and the person moves on.

import { useEffect, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { venueToday } from '@/components/bookings/venueTime'
import { Btn, Note } from '@/components/kit'
import { dayShown, newDayBegan } from './dayRules'

const dayWords = day => format(parseISO(day), 'EEEE d MMMM')

/** venue: the one the page is on, or none while they load. pick(day) moves to a day, today included. */
export function useVenueDay(venue) {
  const [picked, setPicked] = useState(null)       // another day than today, or null
  const [held, setHeld] = useState(null)           // { id, day }: today at that venue when the person came to it
  const [, setClock] = useState(null)
  const id = venue?.id, zone = venue?.timezone
  const today = venueToday(zone)
  useEffect(() => { if (id) setHeld({ id, day: venueToday(zone) }) }, [id, zone])
  // Draws the page again once the day has changed, if nothing else does.
  useEffect(() => { const t = setInterval(() => setClock(venueToday(zone)), 30_000); return () => clearInterval(t) }, [zone])
  const at = { picked, opened: held?.id === id ? held?.day : null, today }
  return {
    date: dayShown(at), today, newDay: newDayBegan(at),
    pick: day => { setPicked(day && day !== today ? day : null); if (id) setHeld({ id, day: today }) },
  }
}

export function NewDayNote({ day }) {
  if (!day.newDay) return null
  return (
    <Note testid="new-day" className="flex flex-wrap items-center gap-3">
      <span className="flex-1 min-w-[14rem]" role="status">A new day has begun. You are still on {dayWords(day.date)}, so you can finish it.</span>
      <Btn onClick={() => day.pick(day.today)}>Go to {dayWords(day.today)}</Btn>
    </Note>
  )
}
