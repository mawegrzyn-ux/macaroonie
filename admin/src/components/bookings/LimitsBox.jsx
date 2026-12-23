// src/components/bookings/LimitsBox.jsx
//
// What a staff booking or change goes past, named before saving (BK2 R1),
// and the guest email tick on the staff editors (R6). Shared by the phone's
// New booking and editors, the booking drawer and the office New booking.
//   useLimits()   GET /bookings/limits: the server's lines (bookingLimits(),
//                 one rule, fixed order and words) for a day, time and party
//                 size; with bookingId an edit of that booking, with holdId
//                 the staff member's own hold (left out of the covers count),
//                 with walkIn a walk-in. While they load, `loading` is true: a
//                 screen keeps its save button off until the lines are known.
//                 When the check fails, `failed` is true and the lines hold
//                 one line saying so (never an empty box that reads as "no
//                 limits"); `retry` asks again.
//   LimitsBox     the amber box above a save button ("Past the usual
//                 limits" on the phone, RULE_TITLE in the office, one line
//                 each); nothing when there are no lines.
//                 With onRetry, a Check again button under the lines.
//   EmailTick     "Email the guest the new details", with the address under it.
// Whether a booking can be emailed about a change is canEmailGuest() in
// shared/bookingEmail.js (the API and Pepper read the same rule).

import { useQuery } from '@tanstack/react-query'
import { TriangleAlert, RotateCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn } from '@/components/kit'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const TIME = /^\d{2}:\d{2}/

/** { lines, loading, failed, retry } for a staff choice, from GET /bookings/limits. */
export function useLimits({ venueId, date, time, covers, bookingId = null, holdId = null, walkIn = false, enabled = true }) {
  const api = useApi()
  const hhmm = String(time ?? '').slice(0, 5)
  const n = Number(covers)
  const ready = enabled && !!venueId && DAY.test(date ?? '') && TIME.test(hhmm) && Number.isInteger(n) && n >= 1 && n <= 999
  const q = useQuery({
    queryKey: ['booking-limits', venueId, date, hhmm, n, bookingId, holdId, walkIn],
    queryFn: () => {
      const p = new URLSearchParams({ venue_id: venueId, date, time: hhmm, covers: String(n) })
      if (bookingId) p.set('booking_id', bookingId)
      if (holdId) p.set('hold_id', holdId)
      if (walkIn) p.set('walk_in', 'true')
      return api.get('/bookings/limits?' + p.toString())
    },
    enabled: ready,
    staleTime: 15_000,
  })
  const loading = ready && q.isFetching && !q.data
  // A failed check is named, so a save never passes a limit unseen (R1).
  const failed = ready && q.isError && !loading
  return {
    lines: !ready ? [] : failed
      ? ["Couldn't check the usual limits (" + (q.error?.message || 'no answer') + ')']
      : (q.data?.limits ?? []).map(l => l.text),
    loading,
    failed,
    retry: () => q.refetch(),
  }
}

/** The box's title in the office. */
export const RULE_TITLE = 'This breaks a booking rule'

/** The amber box above a staff save button; nothing without lines. */
export function LimitsBox({ lines, testid = 'limits-box', onRetry, title = 'Past the usual limits' }) {
  if (!lines?.length) return null
  return (
    <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" data-testid={testid} role="status">
      <p className="flex items-center gap-1.5 font-semibold">
        <TriangleAlert className="w-4 h-4 shrink-0" /> {title}
      </p>
      <ul className="mt-1 space-y-0.5 list-disc pl-5">
        {lines.map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      {onRetry && (
        <Btn onClick={onRetry} data-testid={testid + '-retry'} className="mt-2">
          <RotateCw className="w-4 h-4" /> Check again
        </Btn>
      )}
    </div>
  )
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
