// src/components/bookings/AskFirst.jsx
//
// A question in the page before a control that does damage at one tap: Walk In
// for another time, Cancelled, a day switched off. `ask` is what walkInAsk(),
// statusAsk() or the day switch rules answer: { title, text, yes, no }. It can
// open under the finger that asked, so a double tap must not answer it: taps
// in its first DOUBLE_TAP_MS do nothing.

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'

const DOUBLE_TAP_MS = 400

export default function AskFirst({ ask, onYes, onNo, testid, className }) {
  const box = useRef(null)
  const openedAt = useRef(Date.now())
  const answer = fn => () => { if (Date.now() - openedAt.current >= DOUBLE_TAP_MS) fn() }
  // It can open below the fold (the drawer's foot, the list's last row).
  useEffect(() => { box.current?.scrollIntoView({ block: 'nearest' }) }, [])
  return (
    <div ref={box} role="group" aria-label={ask.title} data-testid={testid}
      className={cn('rounded-lg border border-amber-300 bg-amber-50 text-amber-950 p-3 space-y-3', className)}>
      <p className="text-sm break-words"><span className="font-semibold">{ask.title}</span> {ask.text}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={answer(onYes)} data-testid={testid + '-yes'}
          className="px-4 min-h-[48px] rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
          {ask.yes}
        </button>
        <button type="button" onClick={answer(onNo)} data-testid={testid + '-no'}
          className="px-4 min-h-[48px] min-w-[48px] rounded-lg border bg-background text-foreground text-sm font-medium touch-manipulation">
          {ask.no}
        </button>
      </div>
    </div>
  )
}
