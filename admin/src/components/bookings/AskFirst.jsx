// src/components/bookings/AskFirst.jsx
//
// A question in the page before a control that does damage at one tap: Walk In
// for another time, Cancelled, a day switched off. `ask` is what walkInAsk(),
// statusAsk() or the day switch rules answer: { title, text, yes, no }. It can
// open under the finger that asked, so a double tap must not answer it: taps
// in its first DOUBLE_TAP_MS do nothing.

import { useEffect, useRef } from 'react'
import { cn } from '@/lib/utils'
import { Btn } from '@/components/kit'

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
        <Btn kind="danger" onClick={answer(onYes)} data-testid={testid + '-yes'}>
          {ask.yes}
        </Btn>
        <Btn onClick={answer(onNo)} data-testid={testid + '-no'}>
          {ask.no}
        </Btn>
      </div>
    </div>
  )
}
