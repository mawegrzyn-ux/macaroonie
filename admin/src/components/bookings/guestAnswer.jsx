// src/components/bookings/guestAnswer.jsx
//
// What the guest said to the text that asks them to confirm on the day
// (docs/TEXT_MESSAGES.md 4): two marks on a booking, whatever its status is.
// Moving the booking clears both (migration 444).

import { cn } from '@/lib/utils'

const OVER = new Set(['arrived', 'seated', 'checked_out', 'no_show', 'cancelled'])

/** 'confirmed' | 'asked' | null */
export const guestAnswer = b => (!b || OVER.has(b.status) ? null : b.guest_confirmed_at ? 'confirmed' : b.confirm_asked_at ? 'asked' : null)

const LOOK = {
  confirmed: ['Guest confirmed', 'border-emerald-300 bg-emerald-50 text-emerald-800'],
  asked: ['Asked to confirm', 'border-amber-300 bg-amber-50 text-amber-900'],
}

export function GuestAnswerChip({ booking, className }) {
  const a = guestAnswer(booking)
  if (!a) return null
  return (
    <span data-testid="guest-answer-chip" data-answer={a}
      className={cn('inline-flex items-center rounded-full border px-2 py-1 text-[11px] font-semibold leading-none whitespace-nowrap shrink-0', LOOK[a][1], className)}>
      {LOOK[a][0]}
    </span>
  )
}
