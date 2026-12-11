// src/components/bookings/LimitsBox.jsx
//
// What a staff booking or change goes past, named before saving (BK2 R1),
// and the guest email tick on the staff editors (R6). Shared by the phone's
// New booking and editors, the booking drawer and the office New booking.
//   useLimits()   GET /bookings/limits: the server's lines (bookingLimits(),
//                 one rule, fixed order and words) for a day, time and party
//                 size; with bookingId an edit of that booking, with walkIn a
//                 walk-in. While they load, `loading` is true: a screen keeps
//                 its save button off until the lines are known.
//   LimitsBox     the amber box above a save button ("Past the usual
//                 limits", one line each); nothing when there are no lines.
//   EmailTick     "Email the guest the new details", with the address under it.
//   canEmailGuest whether a booking can be emailed about a change: it has an
//                 email, it is not closed, arrived or seated, and its start
//                 (after the change) is still ahead.

import { useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useApi } from '@/lib/api'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}/

/** { lines, loading } for a staff choice, from GET /bookings/limits. */
export function useLimits({ venueId, date, time, covers, bookingId = null, walkIn = false, enabled = true }) {
  const api = useApi()
  const hhmm = String(time ?? '').slice(0, 5)
  const n = Number(covers)
  const ready = enabled && !!venueId && DAY.test(date ?? '') && TIME.test(hhmm) && Number.isInteger(n) && n >= 1 && n <= 999
  const q = useQuery({
    queryKey: ['booking-limits', venueId, date, hhmm, n, bookingId, walkIn],
    queryFn: () => {
      const p = new URLSearchParams({ venue_id: venueId, date, time: hhmm, covers: String(n) })
      if (bookingId) p.set('booking_id', bookingId)
      if (walkIn) p.set('walk_in', 'true')
      return api.get('/bookings/limits?' + p.toString())
    },
    enabled: ready,
    staleTime: 15_000,
  })
  return {
    lines: ready ? (q.data?.limits ?? []).map(l => l.text) : [],
    loading: ready && q.isFetching && !q.data,
    error: ready ? q.error : null,
  }
}

/** The amber box above a staff save button; nothing without lines. */
export function LimitsBox({ lines, testid = 'limits-box' }) {
  if (!lines?.length) return null
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid={testid} role="status">
      <p className="flex items-center gap-1.5 font-semibold">
        <TriangleAlert className="w-4 h-4 shrink-0" /> Past the usual limits
      </p>
      <ul className="mt-1 space-y-0.5 list-disc pl-5">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
    </div>
  )
}

const NO_EMAIL = new Set(['cancelled', 'no_show', 'checked_out', 'arrived', 'seated'])

/**
 * Whether the guest can be emailed about a change to `booking`: an email
 * (after the change: `email`, else the booking's), a status not closed,
 * arrived or seated, and a start (after the change: `startsAt`) still ahead.
 */
export function canEmailGuest(booking, { email, startsAt } = {}) {
  const to = email === undefined ? booking?.guest_email : email
  if (!booking || !to || NO_EMAIL.has(booking.status)) return false
  return new Date(startsAt ?? booking.starts_at).getTime() > Date.now()
}

/** A 48px tick row, with the line under it when on. */
export function EmailTick({ on, onChange, email, label = 'Email the guest the new details', testid = 'email-tick' }) {
  return (
    <div data-testid={testid}>
      <label className="flex items-center gap-3 min-h-[48px] text-sm font-medium touch-manipulation cursor-pointer">
        <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} className="w-5 h-5 shrink-0 touch-manipulation" />
        <span>{label}</span>
      </label>
      {on && email && <p className="text-xs text-muted-foreground -mt-1">The guest is emailed at {email}.</p>}
    </div>
  )
}
