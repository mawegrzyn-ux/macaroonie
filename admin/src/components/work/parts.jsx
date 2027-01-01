// Small things the How we work page draws in several places.

import { useEffect, useState } from 'react'
import { cn } from '@/lib/utils'
import { stationHex } from '@shared/work/steps.js'

/** A station: its colour and always its name. */
export function StationTag({ station, className }) {
  if (!station) return <span className={cn('inline-flex items-center h-7 px-2.5 rounded-md border border-dashed border-amber-700 text-amber-800 text-xs font-semibold whitespace-nowrap', className)}>No station</span>
  return (
    <span className={cn('inline-flex items-center min-h-7 px-2.5 py-1 rounded-md text-white text-xs leading-tight font-semibold max-w-[9rem] break-words', className)} style={{ backgroundColor: stationHex(station.colour) }}>
      <span className="min-w-0">{station.name}</span>
    </span>
  )
}

/** Wide enough for the steps and a panel side by side (the office from 1015 px). */
export function useWide(px = 900) {
  const query = `(min-width: ${px}px)`
  const [wide, setWide] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setWide(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return wide
}
