// src/components/foodSafety/review.jsx
//
// Readings out of range, and what was done about them. Fridge, holding and
// cooking readings all save by themselves, out of range ones too, with no
// question in the middle of a round. What was done is asked for here instead,
// for every reading of the day still waiting for it.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { venueTime } from '@/components/bookings/venueTime'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'
import { Btn, ErrorNote, Field, Modal, inputCls } from '@/components/kit'
import { Spinner, useFoodSafetyReadOnly, useVenueZone } from './parts'
import { degrees, nextWaiting, rangeWords } from './safetyWords'

const EXAMPLE = 'e.g. Turned the fridge down, moved the stock, called the engineer'

/** The day's readings out of range with nothing said about them yet (fridge,
 *  holding and cooking), each with the route that takes its action: the one
 *  list EndOfDayReview and CorrectiveActionsPanel work through. */
export function useUnresolvedReadings(venueId, date) {
  const api = useApi()
  const tz = useVenueZone(venueId)
  const enabled = !!venueId

  const { data: tempLogs = [], isLoading: l1 } = useQuery({
    queryKey: ['fs-temp-logs', venueId, date],
    queryFn: () => api.get(`/food-safety/temp-logs?venue_id=${venueId}&date=${date}`),
    enabled,
  })
  const { data: holds = [], isLoading: l2 } = useQuery({
    queryKey: ['fs-holds', venueId, date],
    queryFn: () => api.get(`/food-safety/holds?venue_id=${venueId}&date=${date}`),
    enabled,
  })
  const { data: cooking = [], isLoading: l3 } = useQuery({
    queryKey: ['fs-cooking', venueId, date],
    queryFn: () => api.get(`/food-safety/cooking?venue_id=${venueId}&date=${date}`),
    enabled,
  })

  const unresolved = useMemo(() => {
    const waiting = rows => rows.filter(r => r.is_within_range === false && !r.corrective_action)
    const item = (r, kind, path, key, name, temp, range) => ({
      key: kind + ':' + r.id, name, temp: Number(temp), range, at: venueTime(r.recorded_at, tz),
      endpoint: `/food-safety/${path}/${r.id}`, day: [venueId, date],
    })
    return [
      ...waiting(tempLogs).map(l => item(l, 'temp', 'temp-logs', 'fs-temp-logs', l.equipment_name, l.temperature_c, rangeWords(l.min_temp_c, l.max_temp_c))),
      ...waiting(holds).map(h => item(h, 'hold', 'holds', 'fs-holds', h.station_name, h.temperature_c, rangeWords(h.min_temp_c, h.max_temp_c))),
      ...waiting(cooking).map(c => item(c, 'cooking', 'cooking', 'fs-cooking', c.dish_name, c.core_temp_c, '75°C or hotter')),
    ]
  }, [tempLogs, holds, cooking, venueId, date, tz])
  return { unresolved, isLoading: enabled && (l1 || l2 || l3) }
}

function useWriteAction(onSaved) {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ item, text }) => api.patch(item.endpoint, { corrective_action: text }),
    // Every kind of reading is read again before going on: somebody else may have put the next one right.
    onSuccess: async (_, sent) => {
      await Promise.all(['fs-temp-logs', 'fs-holds', 'fs-cooking'].map(key => qc.invalidateQueries({ queryKey: [key, ...sent.item.day] })))
      onSaved?.(sent)
    },
  })
}

const Reading = ({ item }) => (
  <p className="text-sm">
    <strong>{item.name}</strong> was <strong className="text-red-700">{degrees(item.temp)}</strong> at {item.at}. It should be {item.range}.
  </p>
)

/**
 * One button for the day's readings still waiting for an action, there only
 * when there is one (the page's sentence says all clear, or what is missing).
 * It goes through them one at a time, past any that somebody else has put
 * right meanwhile; what is left waits until next time.
 */
export function EndOfDayReview({ venueId, date, kind = 'main' }) {
  const readOnly = useFoodSafetyReadOnly()
  const { unresolved } = useUnresolvedReadings(venueId, date)
  // The readings as they were when it opened: the list above gets shorter as each is saved.
  const [queue, setQueue] = useState(null)
  const [index, setIndex] = useState(0)
  const [action, setAction] = useState('')
  const isLast = !queue || index + 1 >= queue.length
  const [savedAt, setSavedAt] = useState(null)   // the place in the queue just put right
  const save = useWriteAction(() => { setAction(''); setSavedAt(index) })
  // On to the next one, once the list drawn is the one read after the save.
  useEffect(() => {
    if (savedAt === null) return
    setSavedAt(null)
    const next = nextWaiting(queue ?? [], savedAt, new Set(unresolved.map(u => u.key)))
    if (next < 0) setQueue(null)
    else setIndex(next)
  }, [savedAt, queue, unresolved])

  const n = unresolved.length
  const item = queue?.[index]
  if (!venueId || readOnly || (!n && !item)) return null
  return (
    <>
      <Btn kind={kind} data-testid="put-right" onClick={() => { save.reset(); setQueue(unresolved); setIndex(0); setAction('') }}>
        Put {n} {n === 1 ? 'reading' : 'readings'} right
      </Btn>
      {item && (
        <Modal title={'Out of range' + (queue.length > 1 ? ', ' + (index + 1) + ' of ' + queue.length : '')} onClose={() => setQueue(null)} dirty={!!action.trim()} testid="put-right-window"
          footer={<>
            <Btn kind="main" busy={save.isPending} disabled={!action.trim()} onClick={() => save.mutate({ item, text: action.trim() })}>{isLast ? 'Save' : 'Save, then the next one'}</Btn>
            <Btn onClick={() => setQueue(null)} disabled={save.isPending}>Do this later</Btn>
          </>}>
          <Reading item={item} />
          <Field label="What did you do about it?">
            <textarea key={item.key} value={action} onChange={e => setAction(e.target.value)} rows={3} maxLength={2000} autoFocus placeholder={EXAMPLE}
              className={cn(inputCls, 'h-auto py-2 resize-y')} />
          </Field>
          <ErrorNote error={save.error} />
        </Modal>
      )}
    </>
  )
}

// The day's actions in one panel (the form sheet's 'corrective' form,
// Pepper-first step 3e): every reading still waiting, from the same list, each
// with its own box and Save. In a sheet Pepper filled, its action goes in the
// box of the reading it names (fridge, station or dish; the first when it
// names none), marked.
export function CorrectiveActionsPanel({ venueId, date }) {
  const readOnly = useFoodSafetyReadOnly()
  const fill = useFormFill()
  const { unresolved, isLoading } = useUnresolvedReadings(venueId, date)
  const [texts, setTexts] = useState({})
  const placed = useRef(false)
  const pepperKey = useMemo(() => {
    const v = fill?.values
    if (!v?.action || !unresolved.length) return null
    const want = String(v.reading || '').trim().toLowerCase()
    const hit = want
      ? unresolved.find(u => String(u.name).toLowerCase() === want) || unresolved.find(u => String(u.name).toLowerCase().includes(want))
      : unresolved[0]
    return hit?.key ?? null
  }, [fill, unresolved])
  useEffect(() => {
    if (placed.current || !pepperKey) return
    placed.current = true
    setTexts(t => ({ ...t, [pepperKey]: fill.values.action }))
  }, [pepperKey, fill])
  const save = useWriteAction(({ item, text }) => fill?.saved(item.name + ': ' + text, item.key))

  if (!venueId) return null
  if (isLoading) return <Spinner />
  if (!unresolved.length) {
    return (
      <p className="text-sm py-6 text-emerald-700 flex items-center gap-2" data-testid="corrective-none">
        <Check className="w-4 h-4 shrink-0" /> Nothing is waiting for an action: every reading logged that day is in range, or says what was done.
      </p>
    )
  }
  return (
    <div className="space-y-3">
      {readOnly && <ReadOnlyNotice what="these readings" />}
      {unresolved.map(item => {
        const text = texts[item.key] ?? ''
        const mine = item.key === pepperKey
        const now = save.variables?.item.key === item.key
        return (
          <div key={item.key} className="rounded-xl border bg-background p-3 space-y-3" data-testid="corrective-item">
            <Reading item={item} />
            <Field label={<span className="inline-flex flex-wrap items-center gap-2">What did you do about it? <FilledMark fill={fill} k="action" has={mine} /></span>}>
              <textarea value={text} rows={2} maxLength={2000} disabled={readOnly} placeholder={EXAMPLE}
                onChange={e => {
                  setTexts(t => ({ ...t, [item.key]: e.target.value }))
                  if (mine) { fill?.clear('action'); fill?.change('action', e.target.value); fill?.change('reading', item.name) }
                }}
                className={cn(inputCls, 'h-auto py-2 resize-y', filledClass(fill, 'action', mine))} />
            </Field>
            {now && <ErrorNote error={save.error} />}
            {!readOnly && (
              <Btn kind="main" busy={save.isPending && now} disabled={!text.trim() || save.isPending}
                onClick={() => { fill?.clear('action'); save.mutate({ item, text: text.trim() }) }}>Save</Btn>
            )}
          </div>
        )
      })}
    </div>
  )
}
