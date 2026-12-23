// src/components/reports/PeriodPicker.jsx
//
// The period a report is run for (docs/REPORTS.md 5.5): a named period
// ("Last week", "Last 28 days") that moves with the calendar, or two dates.
// The names and what they mean on a given day come from
// shared/reports/period.js, the same file the engine reads.
//
//   value     { relative, n? } | { from, to }
//   onChange  called with the new period
//   today     the day it is at the venues ('YYYY-MM-DD'), from the last
//             result; the picker's dates are worked out from it
//
// The window opens on the part that holds the period showing: up to now,
// coming up (bookings and orders ahead) or two dates of the person's own.

import { useRef, useState } from 'react'
import { CalendarRange } from 'lucide-react'
import {
  PERIOD_LABELS, MAX_N_DAYS, normalisePeriod, periodText, resolvePeriod, rangeText, todayIn,
} from '@shared/reports/period.js'
import { Btn, DateButton, Field, Modal, Segmented, inputCls, pickedCls } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { ChoiceButton } from '@/components/reports/shared'
import { cn } from '@/lib/utils'

const named = (...keys) => keys.map(k => ({ label: PERIOD_LABELS[k], period: { relative: k } }))
const days = (relative, word, ...list) => list.map(n => ({ label: word + ' ' + n + ' days', period: { relative, n } }))
const PAST = [
  { title: 'Days', choices: named('today', 'yesterday') },
  { title: 'The last few days, up to yesterday', choices: days('last_n_days', 'Last', 7, 14, 28, 90), count: true },
  { title: 'Weeks, Monday to Sunday', choices: named('week_to_date', 'this_week', 'last_week') },
  { title: 'Months', choices: named('month_to_date', 'this_month', 'last_month') },
  { title: 'Quarters and years', choices: named('quarter_to_date', 'this_quarter', 'last_quarter', 'year_to_date', 'this_year', 'last_year') },
]
const AHEAD = [
  { title: 'Bookings and orders ahead', choices: [...named('tomorrow', 'next_week', 'next_month'), ...days('next_n_days', 'Next', 7, 14, 28)] },
]
const PARTS = [{ value: 'past', label: 'Up to now' }, { value: 'ahead', label: 'Coming up' }, { value: 'dates', label: 'Your own dates' }]
/** The part of the window a period is on. */
const partOf = p => (p && !p.relative ? 'dates' : /^(tomorrow|next_)/.test(p?.relative || '') ? 'ahead' : 'past')

const same = (a, b) => JSON.stringify(normalisePeriod(a)) === JSON.stringify(normalisePeriod(b))

function Choice({ period, today, current, onPick, label }) {
  const r = resolvePeriod(period, today)
  const on = same(period, current)
  return (
    <Btn onClick={() => onPick(period)} aria-pressed={on} data-testid="period-choice"
      className={cn('h-auto min-h-[48px] flex-col items-start justify-center gap-0.5 px-3 py-1.5 text-left', on && pickedCls)}>
      <span className="leading-tight">{label}</span>
      {r && <span className={cn('text-xs font-normal leading-tight', !on && 'text-muted-foreground')}>{rangeText(r.from, r.to)}</span>}
    </Btn>
  )
}

// A number of days typed in. The box keeps what was typed while it is being
// typed (an empty box is allowed on the way to another number).
function DaysBox({ onPick }) {
  const [text, setText] = useState('')
  const n = Math.round(Number(text))
  const ok = text !== '' && Number.isFinite(n) && n >= 1 && n <= MAX_N_DAYS
  return (
    <form className="mt-2 flex flex-wrap items-center gap-2 text-sm" onSubmit={e => { e.preventDefault(); e.stopPropagation(); if (ok) onPick(n) }}>
      <span>Or the last</span>
      <input inputMode="numeric" value={text} aria-label="Another number of days back" onChange={e => setText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3))}
        className={cn(inputCls, 'w-20 tabular-nums')} />
      <span>days</span>
      <Btn type="submit" disabled={!ok}>Show them</Btn>
      {n > MAX_N_DAYS && <span className="basis-full text-xs text-red-700" role="alert">{MAX_N_DAYS} days at most. Pick two dates of your own for longer.</span>}
    </form>
  )
}

export default function PeriodPicker({ value, onChange, today, label = 'Period' }) {
  const [open, setOpen] = useState(false)
  const day = today || todayIn('Europe/London')
  const current = normalisePeriod(value)
  const now = resolvePeriod(current, day)
  const [part, setPart] = useState('past')
  const [from, setFrom] = useState(now?.from || day)
  const [to, setTo] = useState(now?.to || day)
  // The window opens under the finger: the second tap of a double tap picks nothing.
  const openedAt = useRef(0)
  // Opening the window starts the two dates from the period showing: set
  // with the tap that opens it, so it never shows the last visit's dates first.
  const show = () => {
    if (now) { setFrom(now.from); setTo(now.to) }
    setPart(partOf(current))
    openedAt.current = Date.now()
    setOpen(true)
  }
  const pick = p => {
    if (!answersNow(openedAt.current, Date.now())) return
    onChange(normalisePeriod(p))
    setOpen(false)
  }

  // Two dates picked and not shown yet: closing asks. A named period is picked with its tap.
  const changed = part === 'dates' && (from !== (now?.from || day) || to !== (now?.to || day))

  return (
    <>
      <ChoiceButton icon={CalendarRange} label={label} words={periodText(current, day) || 'Pick a period'} onClick={show} data-testid="period-button" />

      {open && (
        <Modal title={label} onClose={() => setOpen(false)} dirty={changed}
          footer={part === 'dates' && <Btn kind="main" onClick={() => pick({ from, to })} data-testid="period-dates-apply">Show these dates</Btn>}>
          <Segmented value={part} options={PARTS} onChange={setPart} label="Which dates" testid="period-parts" />
          {(part === 'past' ? PAST : part === 'ahead' ? AHEAD : []).map(g => (
            <section key={g.title} role="group" aria-label={g.title}>
              <h3 className="text-sm font-medium mb-1.5">{g.title}</h3>
              <div className={cn('grid grid-cols-2 gap-2', g.choices.length !== 4 && 'sm:grid-cols-3')}>
                {g.choices.map(c => <Choice key={c.label} {...c} today={day} current={current} onPick={pick} />)}
              </div>
              {g.count && <DaysBox onPick={n => pick({ relative: 'last_n_days', n })} />}
            </section>
          ))}
          {part === 'dates' && (
            <div role="group" aria-label="Your own dates" className="space-y-3">
              <div className="flex flex-wrap gap-4">
                <Field group label="From"><DateButton value={from} onChange={setFrom} label="From" /></Field>
                <Field group label="To"><DateButton value={to} onChange={setTo} label="To" /></Field>
              </div>
              <p className="text-sm text-muted-foreground">Your own dates stay as picked. A named period, such as Last week, moves on with the calendar each time the report is opened.</p>
            </div>
          )}
        </Modal>
      )}
    </>
  )
}
