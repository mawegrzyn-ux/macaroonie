// src/components/bookings/walkIn.jsx
//
// A walk-in is a booking whose source is 'walk_in' (BK2 R13): every walk-in
// button sends walk_in: true to POST /bookings/admin-override or POST
// /bookings, which store it. Screens read the source, never the name (a guest
// may be called "Walk In", and a walk-in may be given a name).

import { cn } from '@/lib/utils'

/** Whether a booking came in as a walk-in. */
export const isWalkIn = b => b?.source === 'walk_in'

/** The Walk-in chip: the timeline tile, the lists, the phone sheet, the drawer. */
export function WalkInChip({ booking, className }) {
  if (!isWalkIn(booking)) return null
  return (
    <span data-testid="walk-in-chip"
      className={cn('inline-flex items-center rounded-full border border-green-300 bg-green-50 text-green-800 px-1.5 py-0.5 text-[10px] font-semibold leading-none whitespace-nowrap shrink-0', className)}>
      Walk-in
    </span>
  )
}
