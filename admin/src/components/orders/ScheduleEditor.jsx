// components/orders/ScheduleEditor.jsx
//
// Date range + times-of-day editor shared by Menu times (pages/MenuTimes.jsx),
// Promotions and the menu screens' playlists. Rules and checks:
// shared/menuSchedule.js; the schedule in words: scheduleWords().

import { useState } from 'react'
import { Plus, Trash2, Clock, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { DAY_SHORT, isScheduled } from '@shared/menuSchedule.js'
import { Btn, DateButton, IconBtn, inputCls } from '@/components/kit'
import { scheduleWords } from './promotionWords'

export { scheduleWords }

const WEEK = [1, 2, 3, 4, 5, 6, 0]
const DAY_LONG = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const todayHere = () => new Date().toLocaleDateString('en-CA')

/** The first or last day: Any until one is picked, and a cross that takes it off again. */
function Day({ label, value, onChange }) {
  return (
    <span className="inline-flex items-center">
      <span className="text-sm mr-2">{label}</span>
      <DateButton label={label} value={value} onChange={onChange} placeholder="Any day" />
      {value && <IconBtn icon={X} label={`Clear ${label.toLowerCase()} date`} onClick={() => onChange(null)} />}
    </span>
  )
}

/**
 * Optional date range and time windows per day, in the shape of
 * shared/menuSchedule.js: ordering menus (migration 130) and promotions
 * (migration 131). onChange(null) = always on.
 */
export function ScheduleEditor({ value, onChange, className = '', alwaysLabel = 'Always available', resetLabel = 'Clear times and dates', datesLabel = 'Dates', alwaysOpen = false }) {
  const sched = value || { from: null, until: null, times: [] }
  const [opened, setOpen] = useState(false)
  // alwaysOpen: the editor itself, no button to open it (Menu times' window).
  const open = alwaysOpen || opened
  const times = sched.times || []
  const put = patch => onChange({ ...sched, ...patch })
  const setTime = (i, patch) => put({ times: times.map((t, j) => (j === i ? { ...t, ...patch } : t)) })
  function addTime() {
    const last = times[times.length - 1]
    put({ times: [...times, last
      ? { days: [...last.days], start: last.end, end: last.end < '21:00' ? '22:00' : '23:59' }
      : { days: [1, 2, 3, 4, 5, 6, 0], start: '11:00', end: '15:00' }] })
  }

  return (
    <div className={className}>
      {!alwaysOpen && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="inline-flex items-center gap-2 text-sm font-medium"><Clock className="w-4 h-4 text-muted-foreground shrink-0" /> {scheduleWords(sched, todayHere(), alwaysLabel)}</span>
          <Btn onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? 'Done' : isScheduled(sched) ? 'Change' : 'Set times and dates'}</Btn>
        </div>
      )}
      {open && (
        <div className={cn('space-y-4', !alwaysOpen && 'mt-3')}>
          <div className="space-y-2">
            <p className="text-sm font-semibold">Days and times {times.length ? '' : <span className="font-normal text-muted-foreground">None set: all day, every day.</span>}</p>
            {times.map((t, i) => (
              <div key={i} className="rounded-xl border bg-background p-3 space-y-3">
                <div className="flex flex-wrap gap-1" role="group" aria-label="Days">
                  {WEEK.map(d => {
                    const on = t.days.includes(d)
                    return (
                      <Btn key={d} aria-pressed={on} aria-label={DAY_LONG[d]} className={cn('w-12 px-0', on && 'bg-foreground text-background border-foreground hover:bg-foreground office:hover:bg-foreground')}
                        onClick={() => setTime(i, { days: on ? t.days.filter(x => x !== d) : [...t.days, d] })}>{DAY_SHORT[d]}</Btn>
                    )
                  })}
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span>From</span>
                  <input type="time" value={t.start} onChange={e => setTime(i, { start: e.target.value })} aria-label="Start" className={cn(inputCls, 'w-32')} />
                  <span>to</span>
                  <input type="time" value={t.end} onChange={e => setTime(i, { end: e.target.value })} aria-label="End" className={cn(inputCls, 'w-32')} />
                  <IconBtn icon={Trash2} label="Remove time" onClick={() => put({ times: times.filter((_, j) => j !== i) })} />
                </div>
              </div>
            ))}
            <Btn onClick={addTime}><Plus className="w-4 h-4" /> {times.length ? 'Add more times' : 'Add days and times'}</Btn>
          </div>
          <div className="space-y-2">
            <p className="text-sm font-semibold">{datesLabel}</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2">
              <Day label="From" value={sched.from} onChange={v => put({ from: v })} />
              <Day label="Until" value={sched.until} onChange={v => put({ until: v })} />
            </div>
          </div>
          {resetLabel && isScheduled(sched) && <Btn kind="quiet" className="-ml-3" onClick={() => onChange(null)}>{resetLabel}</Btn>}
        </div>
      )}
    </div>
  )
}
