// src/components/foodSafety/readings.jsx
//
// The readings taken at set times of the day: fridges and freezers, and hot
// and cold holding stations. Each keeps its own set-up and its own records
// (KINDS); they are drawn and saved by the same parts. A tile for each check
// time holds every place to read then, so it is the round a person walks, and
// it fits a phone, a dashboard card and the page with no sideways scroll.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Minus, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useFormFill, FilledMark, FILLED_CLASS } from '@/components/forms/fill'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Chip, ErrorNote, IconBtn, Note, errorText } from '@/components/kit'
import { ReadingShown, Spinner, StateWord, TempBox, useFoodSafetyReadOnly } from './parts'
import { boxValue, degrees, rangeWords, readingFor, readingState, sameReading, taken, timeLabel } from './safetyWords'

const AUTOSAVE_DEBOUNCE_MS = 600

export const TYPE_LABELS = {
  fridge: 'Fridge', freezer: 'Freezer', hot_hold: 'Hot holding', cold_hold: 'Cold holding', other: 'Other',
}

// place: the reading's column for where it was taken; day: for the day.
const KINDS = {
  fridge: {
    places: ['fs-equipment', '/food-safety/equipment'], times: ['fs-capture-times', '/food-safety/capture-times'],
    logs: ['fs-temp-logs', '/food-safety/temp-logs'], place: 'equipment_id', day: 'log_date', type: 'equipment_type',
    none: 'No fridges or freezers are set up here yet.',
  },
  hold: {
    places: ['fs-hold-stations', '/food-safety/hold-stations'], times: ['fs-hold-capture-times', '/food-safety/hold-capture-times'],
    logs: ['fs-holds', '/food-safety/holds'], place: 'station_id', day: 'check_date', type: 'hold_type',
    none: 'No holding stations are set up here yet.',
  },
}

/** A day's readings of one kind ('fridge' or 'hold') at a venue, with the places and check times they are for. */
export function useReadings(kind, venueId, date) {
  const api = useApi()
  const k = KINDS[kind], enabled = !!venueId
  const places = useQuery({ queryKey: [k.places[0], venueId], queryFn: () => api.get(`${k.places[1]}?venue_id=${venueId}`), enabled })
  const times = useQuery({ queryKey: [k.times[0], venueId], queryFn: () => api.get(`${k.times[1]}?venue_id=${venueId}`), enabled })
  const logs = useQuery({ queryKey: [k.logs[0], venueId, date], queryFn: () => api.get(`${k.logs[1]}?venue_id=${venueId}&date=${date}`), enabled })
  const all = { places: places.data ?? [], times: times.data ?? [], logs: logs.data ?? [] }
  return {
    ...all, taken: taken({ ...all, key: k.place }),
    isLoading: enabled && (places.isLoading || times.isLoading || logs.isLoading),
    // One that failed to load: a later refresh that fails leaves what is shown.
    error: [places, times, logs].find(q => q.error && q.data === undefined)?.error,
  }
}

// One place at one check time. It starts at the low end of the safe range
// before a reading is taken, so the steppers have somewhere to start: only
// for show, and it looks not logged until it is. Typing or a step saves by
// itself a moment later, leaving the box saves that at once, and Enter logs
// the figure as it stands. Looking into a box and out again logs nothing: a
// record says somebody read the thermometer. An out of range reading saves
// like any other: what was done about it is asked for by the review
// (review.jsx), never here.
//   work   the save on its way or refused, { body, error }: until it is
//          settled the box shows its figure, not the one kept before it
// In a form sheet Pepper filled (components/forms/fill.jsx), `proposed` is
// the reading the person said: shown marked, saved only when they press OK or
// change it, never by being placed.
function ReadingCell({ place, name, log, onSave, work, readOnly, proposed, fill, fillKey }) {
  const pending = proposed != null && !!fill && fill.filled(fillKey)
  const pendingRef = useRef(pending)
  pendingRef.current = pending
  const start = () => boxValue(work ? work.body.temperature_c : log ? log.temperature_c : place.min_temp_c)
  const [value, setValue] = useState(() => (pending ? String(proposed) : start()))
  const timerRef = useRef(null)
  const waiting = useRef(null)   // the save the timer will make

  // Take the server's figure once it changes, but not over Pepper's reading
  // still waiting, nor over a step taken since that isn't saved yet.
  useEffect(() => {
    if (!pendingRef.current && !waiting.current) setValue(start())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, log?.id, log?.temperature_c, place.min_temp_c])

  function attemptSave(raw) {
    if (raw === '') return
    const temp = Number(raw)
    if (Number.isNaN(temp)) return
    if (pendingRef.current) fill.clear(fillKey)
    onSave(temp)
  }
  function drop() {
    clearTimeout(timerRef.current)
    waiting.current = null
  }
  function scheduleSave(raw) {
    drop()
    // Emptied to type another: nothing to save, and nothing may fill it meanwhile.
    if (raw === '') { waiting.current = () => {}; return }
    waiting.current = () => attemptSave(raw)
    timerRef.current = setTimeout(() => { const save = waiting.current; drop(); save?.() }, AUTOSAVE_DEBOUNCE_MS)
  }
  // Leaving the page or the day within that moment saves the step rather than losing it.
  useEffect(() => () => { const save = waiting.current; drop(); save?.() }, [])

  function flushSave() { const save = waiting.current; drop(); save?.() }
  function bump(delta) {
    const from = value === '' ? Number(place.target_temp_c ?? 0) : Number(value)
    const next = String(Math.round((from + delta) * 10) / 10)
    setValue(next)
    scheduleSave(next)
  }

  const state = readingState({ log, value, saving: !!work && !work.error, failed: !!work?.error })
  if (readOnly) {
    const kept = readingState({ log, value: log?.temperature_c })
    return <span className="flex flex-col items-center gap-1 shrink-0"><ReadingShown state={kept} value={boxValue(log?.temperature_c)} /><StateWord state={kept} /></span>
  }
  return (
    <div className="flex flex-col items-center gap-1 max-w-full">
      <div className="flex items-center gap-1 max-w-full">
        <IconBtn icon={Minus} label={`Decrease ${name} temperature`} className="border bg-background text-foreground" onClick={() => bump(-0.5)} />
        <TempBox value={value} state={state} label={name} className={cn('w-20 min-w-[52px] shrink', pending && FILLED_CLASS)}
          onType={v => { setValue(v); scheduleSave(v) }} onBlur={flushSave}
          onEnter={() => { drop(); attemptSave(value) }}
          onSet={v => { setValue(v); drop(); attemptSave(v) }} />
        <IconBtn icon={Plus} label={`Increase ${name} temperature`} className="border bg-background text-foreground" onClick={() => bump(0.5)} />
      </div>
      {pending ? <FilledMark fill={fill} k={fillKey} onAccept={() => attemptSave(value)} />
        : state.key === 'failed' ? <Btn onClick={() => attemptSave(value)}>Not saved. Try again</Btn>
          : <StateWord state={state} />}
    </div>
  )
}

function ReadingTiles({ kind, venueId, date, emptyState, showType }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  const k = KINDS[kind]
  const { places, times, logs, isLoading, error } = useReadings(kind, venueId, date)
  // Pepper's readings in a form sheet (components/forms/fill.jsx), by place and check time.
  const fill = useFormFill()
  const proposalOf = (placeId, timeId) => (fill?.values?.readings || [])
    .find(r => r[k.place] === placeId && (r.capture_time_id ?? null) === (timeId ?? null))

  // The readings being saved and those that failed, by place and check time:
  // { body, error }. A later save of the same one takes the place of the first.
  const [work, setWork] = useState({})
  const keyOf = body => body[k.day] + ':' + body[k.place] + ':' + (body.capture_time_id ?? '')
  // Done with one, unless a later reading of it has taken its place. `error`: it stays, as failed.
  const settle = (body, error) => setWork(w => {
    const was = w[keyOf(body)]
    if (was?.body !== body) return w
    const rest = { ...w }
    if (error) rest[keyOf(body)] = { ...was, error }
    else delete rest[keyOf(body)]
    return rest
  })
  const failed = Object.values(work).filter(w => w.error)
  const forget = () => setWork(w => Object.fromEntries(Object.entries(w).filter(([, x]) => !x.error)))
  useUnsavedWork(failed.length > 0, forget)
  // The day the save was for, not the one on screen when it comes back.
  const dayLogs = body => [k.logs[0], body.venue_id, body[k.day]]
  // One save at a time for each reading, in the order they were made. The
  // first makes the record; a later one corrects the reading that was on
  // screen (`kept`), or the one just made here when the list hasn't it yet.
  // Only the temperature is sent then, so what was done about it stays.
  const turns = useRef(new Map())   // key -> the save before, giving the reading's id
  function send({ kept, ...body }) {
    const key = keyOf(body)
    const turn = (turns.current.get(key) ?? Promise.resolve(null)).catch(() => null).then(async made => {
      const id = kept ?? made
      return (id ? await api.patch(k.logs[1] + '/' + id, { temperature_c: body.temperature_c }) : await api.post(k.logs[1], body)).id
    })
    turns.current.set(key, turn)
    return turn
  }
  const log = useMutation({
    mutationFn: send,
    // With its place's name: a failed one is still named after another venue or day is picked.
    onMutate: body => setWork(w => ({ ...w, [keyOf(body)]: { body, name: places.find(p => p.id === body[k.place])?.name || 'A reading' } })),
    onSuccess: async (_, body) => {
      const place = places.find(p => p.id === body[k.place])
      fill?.saved((place?.name || 'Reading') + ' ' + body.temperature_c + '°C')
      await qc.invalidateQueries({ queryKey: dayLogs(body) })
      settle(body)
    },
    onError: async (error, body) => {
      // The answer can be lost and the reading kept: the record says which.
      await qc.invalidateQueries({ queryKey: dayLogs(body) })
      const now = readingFor(qc.getQueryData(dayLogs(body)) ?? [], k.place, body[k.place], body.capture_time_id)
      settle(body, sameReading(now?.temperature_c, body.temperature_c) ? null : error)
    },
  })

  if (!venueId) return null
  if (isLoading) return <Spinner />
  if (error) return <ErrorNote error={error} />
  if (!places.length) return emptyState ?? <p className="text-sm text-muted-foreground py-6">{k.none}</p>

  // This venue's: a reading that failed at another is said there, where its fridge has a name.
  const isHere = w => w.body[k.day] === date && w.body.venue_id === venueId
  const here = failed.filter(isHere), away = failed.filter(w => !isHere(w))
  const lostWords = list => list.map(w => w.name + ' at ' + degrees(w.body.temperature_c)).join(', ') + (list.length === 1 ? " wasn't saved." : " weren't saved.")
  return (
    <div className="space-y-3">
      {here.length > 0 && (
        <ErrorNote error={lostWords(here) + ' ' + errorText(here[0].error)} />
      )}
      {away.length > 0 && (
        <Note tone="late" testid="readings-away">
          <span className="flex flex-wrap items-center gap-2">
            <span className="flex-1 min-w-[14rem]">
              {lostWords(away)} {away.some(w => w.body.venue_id !== venueId) ? (away.length === 1 ? 'It is' : 'They are') + ' from another venue' : (away.length === 1 ? 'It is' : 'They are') + ' from another day'}: go back there to try again.
            </span>
            <Btn onClick={forget}>Leave {away.length === 1 ? 'it' : 'them'} out</Btn>
          </span>
        </Note>
      )}
      {/* One tile for each check time set up (H&S settings); with none, one for the day. A narrow one
          (a dashboard's one column of four) gives its sides to the 156 px minus, figure and plus need: a
          percentage, never a container query, as Safari before 18.4 places the keypad's fixed window
          against a container and the next tile then covers its keys. */}
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(min(100%,20rem),1fr))]">
        {(times.length ? times : [null]).map(t => {
          const round = taken({ places, times: t ? [t] : [], logs, key: k.place })
          return (
            <section key={t?.id ?? 'day'} className="rounded-xl border bg-background" data-testid="reading-tile">
              <header className="flex items-center gap-2 px-3 py-2.5 border-b">
                <h3 className="flex-1 min-w-0 text-sm font-semibold break-words">
                  {t ? t.label : 'Once a day'}{t && <span className="ml-2 font-normal text-muted-foreground tabular-nums">{timeLabel(t.time_of_day)}</span>}
                </h3>
                {round.done === round.total ? <Chip tone="done">All taken</Chip>
                  : <span className="text-[13px] text-muted-foreground whitespace-nowrap">{round.done} of {round.total} taken</span>}
              </header>
              <ul className="divide-y">
                {places.map(p => {
                  const kept = readingFor(logs, k.place, p.id, t?.id)
                  const kindOf = showType ? TYPE_LABELS[p[k.type]] : '', range = rangeWords(p.min_temp_c, p.max_temp_c)
                  const base = { venue_id: p.venue_id, [k.place]: p.id, capture_time_id: t?.id ?? null, [k.day]: date }
                  return (
                    <li key={p.id + date} className="px-[clamp(4px,calc(50%_-_78px),12px)] py-2.5 flex flex-wrap items-start gap-x-2 gap-y-1" data-testid="reading">
                      <div className="flex-1 min-w-[6rem] pt-1.5">
                        <p className="text-sm font-semibold break-words leading-snug">{p.name}</p>
                        <p className="text-[13px] text-muted-foreground leading-snug">
                          {kindOf}{kindOf && range && ', '}<span className="whitespace-nowrap">{range}</span>
                        </p>
                      </div>
                      <ReadingCell place={p} name={p.name + (t ? ', ' + t.label : '')} log={kept} readOnly={readOnly}
                        work={work[keyOf(base)]} onSave={temp => log.mutate({ ...base, kept: kept?.id, temperature_c: temp })}
                        proposed={proposalOf(p.id, t?.id)?.temp ?? null} fill={fill} fillKey={'readings:' + p.id + ':' + (t?.id ?? '')} />
                      {kept?.corrective_action && <p className="basis-full text-[13px] text-amber-800 break-words">What was done: {kept.corrective_action}</p>}
                    </li>
                  )
                })}
              </ul>
            </section>
          )
        })}
      </div>
    </div>
  )
}

/** Every fridge and freezer at every check time of a day: Food safety's first tab, the dashboards' widget and the form sheet. */
export function TempChecksTable({ venueId, date, emptyState, showType = true }) {
  return <ReadingTiles kind="fridge" venueId={venueId} date={date} emptyState={emptyState} showType={showType} />
}

/** Every hot and cold holding station at every check time of a day, the same way. */
export function HoldChecksTable({ venueId, date, emptyState, showType = true }) {
  return <ReadingTiles kind="hold" venueId={venueId} date={date} emptyState={emptyState} showType={showType} />
}
