// src/components/pos/KitchenPrepTimes.jsx
//
// Prep times (migration 323): how long each dish takes at each prep station,
// for a Sleeper set to Finish together (shared/pos/kitchen.js finishAfter(),
// decideHolds(): the dishes sent together finish together). One set of
// values per venue, station and dish (kds_prep_times), learned from the
// kitchen's dish times every night (or Learn now) and set by a person over
// that; the time used is usedPrepSecs(). Two places edit the SAME values
// through PUT /pos/venues/:id/prep-times:
//   PrepTimesCard   Store tech > Kitchen screens > Prep times: station by
//                   station, the dishes the flow in use sends there
//   SleeperDishes   a Finish together Sleeper's editor (StationModal): the
//                   dishes it holds, at the prep stations after it
// Each has an explicit Save (the card's own; the Sleeper's with the station).
// A time changed counts for dishes fired after it: a dish already held keeps
// its hold (item.holds).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Search, RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Section, Btn, ErrorNote, inputCls } from './shared'
import { prepTimeText, parsePrepTime, usedPrepSecs, PREP_LEARN_MIN, PREP_LEARN_DAYS } from '@shared/pos/kitchen.js'

/** GET /pos/venues/:id/prep-times (kitchenSvc.js prepTimesView()). */
export function usePrepTimes(venueId, enabled = true) {
  const api = useApi()
  return useQuery({
    queryKey: ['prep-times', venueId],
    queryFn: () => api.get(`/pos/venues/${venueId}/prep-times`),
    enabled: !!venueId && enabled,
  })
}

const pairKey = (stationId, itemId) => stationId + '|' + itemId

/** The saved row for a station and dish, or an empty one. */
export function timeRow(data, stationId, itemId) {
  return (data?.times || []).find(t => t.station_id === stationId && t.item_id === itemId)
    || { station_id: stationId, item_id: itemId, learned_secs: null, learned_n: 0, set_secs: null }
}

/** What a set box shows for a saved row. */
const setText = row => (row?.set_secs != null ? prepTimeText(row.set_secs) : '')

/**
 * The typed times that differ from what is saved, as PUT's body list, and
 * whether every one of them reads as a time. edits = { 'station|item': text }.
 */
export function changedTimes(data, edits) {
  const times = []
  let bad = false
  for (const [k, text] of Object.entries(edits || {})) {
    const [station_id, item_id] = k.split('|')
    const secs = parsePrepTime(text)
    if (Number.isNaN(secs)) { bad = true; continue }
    if ((timeRow(data, station_id, item_id).set_secs ?? null) !== secs) times.push({ station_id, item_id, set_secs: secs })
  }
  return { times, bad }
}

const learnedTime = iso => new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Why nothing is learned, from the view's learn ({ own, timed, days }: the dishes timed lately). */
function nothingYet(learn) {
  const own = Number(learn?.own) || 0
  const timed = Number(learn?.timed) || 0
  const days = learn?.days || PREP_LEARN_DAYS
  if (own) return own + ' dish' + (own === 1 ? ' was' : 'es were') + ' timed on ' + (own === 1 ? 'its' : 'their') + ' own in the last ' + days + ' days, to be learned from tonight (or now, with Learn now).'
  if (timed) return 'the ' + timed + ' dish' + (timed === 1 ? '' : 'es') + ' timed at prep stations in the last ' + days + ' days ' + (timed === 1 ? 'was' : 'were') + ' bumped with the rest of the ticket, which doesn\'t time a dish on its own. Tap dishes done one by one (or bump a ticket with one dish) to time them.'
  return 'no dish has been timed at a prep station in the last ' + days + ' days.'
}

/** Where learning stands, in words: when times were last learned, or why nothing is learned yet. */
export function learnStatus(learn) {
  if (learn?.at) return 'Last learned ' + learnedTime(learn.at) + '.'
  return 'Nothing learned yet: ' + nothingYet(learn)
}

/** What Learn now did, in words, from its answer (the view with `learned`, the dishes learned at their stations). */
export function learnedNowWords(res) {
  const n = Number(res?.learned) || 0
  if (n) return 'Learned again now: times for ' + n + ' dish' + (n === 1 ? '' : 'es') + ' at their stations (each used once it has ' + PREP_LEARN_MIN + ' of its own times).'
  return 'Learned again now, with nothing to learn from yet: ' + nothingYet(res?.learn)
}

/** What was learned, in words: "3:12 from 24 dishes", "2:40 from 6 dishes (needs 10)", "Nothing yet". */
export function learnedWords(row) {
  const n = Number(row?.learned_n) || 0
  if (!n || row?.learned_secs == null) return 'Nothing yet'
  return prepTimeText(row.learned_secs) + ' from ' + n + ' dish' + (n === 1 ? '' : 'es') + (n < PREP_LEARN_MIN ? ' (needs ' + PREP_LEARN_MIN + ')' : '')
}

/**
 * A prep time typed as "4:30" or minutes ("4.5", "4"); empty = none. The
 * keyboard's own (inputMode text): the number pads of Android and iPad have
 * no ":" key, so "4:30" couldn't be typed on them.
 */
export function PrepTimeBox({ text, onChange, placeholder, label, testid }) {
  const bad = Number.isNaN(parsePrepTime(text))
  return (
    <input inputMode="text" enterKeyHint="done" autoComplete="off" spellCheck={false}
      value={text} placeholder={placeholder} aria-label={label} aria-invalid={bad || undefined} data-testid={testid}
      onChange={e => onChange(e.target.value.replace(/[^0-9:.,]/g, '').slice(0, 7))}
      className={cn(inputCls, 'h-12 w-24 tabular-nums', bad && 'border-red-500 ring-1 ring-red-300')} />
  )
}

/**
 * Pick one of (48 px high, tap only): the stations, which dishes to list.
 * Not <button>s: Store tech is a disabled fieldset for View users, who must
 * still be able to look at every station's times, so these are divs with
 * the radio role (Enter or Space picks one from the keyboard).
 */
function Choice({ value, options, onChange, label, testid }) {
  const pick = v => { if (v !== value) onChange(v) }
  return (
    <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={label} data-testid={testid}>
      {options.map(o => (
        <div key={o.value} role="radio" tabIndex={0} aria-checked={value === o.value} onClick={() => pick(o.value)}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(o.value) } }}
          className={cn('h-12 min-w-[48px] px-4 rounded-lg border text-sm font-medium touch-manipulation select-none cursor-pointer flex items-center justify-center',
            value === o.value ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
          {o.label}
        </div>
      ))}
    </div>
  )
}

/**
 * The dish search. Store tech is a disabled fieldset for View users, which
 * disables every <input> in it, and they must still be able to look a dish
 * up: so this is a box you type in that isn't a form control (a plain-text
 * contentEditable with the searchbox role), not an <input>.
 */
function FindBox({ value, onChange, label, testid }) {
  const ref = useRef(null)
  useEffect(() => { if (ref.current && ref.current.textContent !== value) ref.current.textContent = value }, [value])
  return (
    <div className="relative flex-1 min-w-[200px]">
      <Search className="w-4 h-4 absolute left-3 top-4 text-muted-foreground pointer-events-none" />
      {!value && <span className="absolute left-9 top-0 h-12 flex items-center text-sm text-muted-foreground pointer-events-none" aria-hidden="true">{label}</span>}
      <div ref={ref} role="searchbox" aria-label={label} tabIndex={0} contentEditable="plaintext-only" suppressContentEditableWarning
        spellCheck={false} enterKeyHint="search" data-testid={testid}
        onInput={e => onChange((e.currentTarget.textContent || '').slice(0, 60))}
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault() }}
        className={cn(inputCls, 'h-12 pl-9 flex items-center whitespace-nowrap overflow-hidden cursor-text touch-manipulation')} />
    </div>
  )
}

/** The time used once a box's text is saved (the typed time, else the learned one from enough dishes). */
const usedWith = (row, text) => {
  const typed = parsePrepTime(text)
  return usedPrepSecs({ ...row, set_secs: Number.isNaN(typed) ? row.set_secs : typed })
}

/** One dish at one station: learned, a box to set a time, the time used. */
function TimeCells({ row, text, onText, label, testid }) {
  const used = usedWith(row, text)
  return (
    <>
      <span className="text-xs text-muted-foreground" data-testid={testid + '-learned'}>{learnedWords(row)}</span>
      <PrepTimeBox text={text} onChange={onText} placeholder={row.learned_n >= PREP_LEARN_MIN ? prepTimeText(row.learned_secs) : 'm:ss'} label={label} testid={testid + '-set'} />
      <span className={cn('text-sm tabular-nums', used == null && 'text-amber-700')} data-testid={testid + '-used'}>{used == null ? 'None' : prepTimeText(used)}</span>
    </>
  )
}

/**
 * Store tech > Kitchen screens > Prep times: for each prep station, the
 * dishes the flow in use sends there (or every dish), what was learned, a
 * time to set over it and the time used. Save saves the boxes changed.
 */
export function PrepTimesCard({ venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const q = usePrepTimes(venueId)
  const data = q.data
  const [stationId, setStationId] = useState(null)
  const [search, setSearch] = useState('')
  const [every, setEvery] = useState(false)
  const [edits, setEdits] = useState({})
  // What the last Learn now did (its answer's `learned`), shown until the next one.
  const [learnNote, setLearnNote] = useState(null)
  const stations = data?.stations || []
  const station = stations.find(s => s.id === stationId) || stations[0] || null
  useEffect(() => { if (station && station.id !== stationId) setStationId(station.id) }, [station?.id]) // eslint-disable-line react-hooks/exhaustive-deps
  const { times, bad } = changedTimes(data, edits)
  const save = useMutation({
    mutationFn: () => api.put(`/pos/venues/${venueId}/prep-times`, { times }),
    onSuccess: next => { qc.setQueryData(['prep-times', venueId], next); setEdits({}) },
  })
  const learn = useMutation({
    mutationFn: () => api.post(`/pos/venues/${venueId}/prep-times/learn`, {}),
    onMutate: () => setLearnNote(null),
    onSuccess: next => {
      const { learned, ...view } = next
      qc.setQueryData(['prep-times', venueId], view)
      setLearnNote(learnedNowWords(next))
    },
  })
  const dishes = useMemo(() => {
    if (!data || !station) return []
    const reach = new Set(data.reach?.[station.id] || [])
    const withRow = new Set((data.times || []).filter(t => t.station_id === station.id).map(t => t.item_id))
    const term = search.trim().toLowerCase()
    return data.dishes.filter(d => (every || reach.has(d.id) || withRow.has(d.id)) && (!term || d.name.toLowerCase().includes(term)))
  }, [data, station, every, search])
  const textOf = d => {
    const k = pairKey(station.id, d.id)
    return k in edits ? edits[k] : setText(timeRow(data, station.id, d.id))
  }
  return (
    <Section title="Prep times"
      hint={'How long each dish takes at each prep station, for a Sleeper set to Finish together. Learned every night from the kitchen screens: the middle of the dish\'s own times there over the last ' + PREP_LEARN_DAYS + ' days, used from ' + PREP_LEARN_MIN + ' dishes. Type a time (4:30, or minutes) to use it instead; empty uses the learned one. A change counts for dishes sent after it.'}
      actions={
        <Btn onClick={() => learn.mutate()} disabled={learn.isPending || !data} className="h-12" data-testid="prep-learn">
          {learn.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Learn now
        </Btn>
      }>
      {q.isLoading && <p className="text-sm text-muted-foreground"><Loader2 className="w-4 h-4 inline animate-spin" /> Loading the prep times…</p>}
      <ErrorNote error={q.error} />
      {data && !stations.length && <p className="text-sm text-muted-foreground">No prep stations yet: add one under Stations.</p>}
      {data && station && (
        <div className="space-y-3" data-testid="prep-times">
          <Choice value={station.id} options={stations.map(s => ({ value: s.id, label: s.name }))} onChange={setStationId}
            label="Prep station" testid="prep-station" />
          <p className="text-xs text-muted-foreground" data-testid="prep-extra">
            {station.extra_mins
              ? station.name + ' adds ' + station.extra_mins + ' minute' + (station.extra_mins === 1 ? '' : 's') + ' to every dish here (Edit station to change it).'
              : 'No extra time at ' + station.name + ' (Edit station to add some for every dish here).'}
          </p>
          <p className="text-xs text-muted-foreground" data-testid="prep-learn-status">{learnStatus(data.learn)}</p>
          {learnNote && <p className="text-xs text-foreground" role="status" data-testid="prep-learned-now">{learnNote}</p>}
          <div className="flex flex-wrap items-center gap-3">
            <FindBox value={search} onChange={setSearch} label="Find a dish" testid="prep-find" />
            <Choice value={every ? 'every' : 'here'} onChange={v => setEvery(v === 'every')} label="Dishes listed" testid="prep-which"
              options={[{ value: 'here', label: 'Dishes sent here' }, { value: 'every', label: 'Every dish' }]} />
          </div>
          {!dishes.length
            ? <p className="text-sm text-muted-foreground">{every || search ? 'No dish matches.' : 'The flow in use sends no dish to ' + station.name + ' yet.'}</p>
            : (
              <div className="rounded-lg border divide-y">
                <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_10rem_6.5rem_4rem] gap-3 px-3 py-2 text-xs font-medium text-muted-foreground">
                  <span>Dish</span><span>Learned</span><span>Set</span><span>Used</span>
                </div>
                {dishes.map(d => (
                  <div key={d.id} className="grid grid-cols-[minmax(0,1fr)_6.5rem_4rem] sm:grid-cols-[minmax(0,1fr)_10rem_6.5rem_4rem] gap-x-3 gap-y-1 items-center px-3 py-2" data-testid="prep-row">
                    <span className="min-w-0 col-span-3 sm:col-span-1">
                      <span className="block text-sm font-medium truncate">{d.name}</span>
                      {d.section && <span className="block text-xs text-muted-foreground truncate">{d.section}</span>}
                    </span>
                    <TimeCells row={timeRow(data, station.id, d.id)} text={textOf(d)} label={'Prep time for ' + d.name + ' at ' + station.name}
                      onText={t => setEdits(e => ({ ...e, [pairKey(station.id, d.id)]: t }))} testid="prep" />
                  </div>
                ))}
              </div>
            )}
          {bad && <p className="text-xs text-red-700">Type a time as 4:30, or in minutes (4.5): up to 240 minutes.</p>}
          <div className="flex flex-wrap items-center gap-3">
            <Btn variant="primary" className="h-12" disabled={!times.length || bad || save.isPending} onClick={() => save.mutate()} data-testid="prep-save">
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save prep times
            </Btn>
            {times.length > 0 && <span className="text-xs text-muted-foreground">{times.length} change{times.length === 1 ? '' : 's'} not saved</span>}
          </div>
          <ErrorNote error={save.error || learn.error} />
        </div>
      )}
    </Section>
  )
}

/**
 * A Finish together Sleeper's dishes (StationModal): the dishes the flow in
 * use sends through it, each at the prep stations after it with the time
 * learned, a box to set one and the time used, its time to finish, and the
 * dishes with no prep time (not held). The boxes edit the same values as
 * PrepTimesCard; StationModal saves them with the station (changedTimes()).
 */
export function SleeperDishes({ venueId, station, capMins, edits, onEdit }) {
  const q = usePrepTimes(venueId, !!station)
  const data = q.data
  if (!station) return <p className="text-xs text-muted-foreground">Save the Sleeper and link it in the kitchen flow: the dishes it holds show here with their prep times.</p>
  if (q.isLoading) return <p className="text-sm text-muted-foreground"><Loader2 className="w-4 h-4 inline animate-spin" /> Loading the dishes it holds…</p>
  if (q.error) return <ErrorNote error={q.error} />
  const z = (data?.sleepers || []).find(s => s.id === station.id)
  if (!z || !z.dishes.length) {
    return <p className="text-xs text-muted-foreground" data-testid="sleeper-dishes-none">No dish goes through it in the kitchen flow in use yet: link Orders in to it, and it to the prep stations, in the flow designer.</p>
  }
  const names = Object.fromEntries((data.stations || []).map(s => [s.id, s.name]))
  const extra = Object.fromEntries((data.stations || []).map(s => [s.id, s.extra_mins || 0]))
  const dishName = Object.fromEntries((data.dishes || []).map(d => [d.id, d.name]))
  const sleeperName = Object.fromEntries((data.sleepers || []).map(s => [s.id, s.name]))
  const notHeld = z.dishes.filter(d => d.finish_secs == null && !d.before)
  // Held by a Finish together Sleeper before this one: it goes straight through here.
  const finishWords = d => (d.before
    ? 'Held at ' + (sleeperName[d.before] || 'the Sleeper before it') + ' first: goes straight on here'
    : d.finish_secs == null
      ? 'No prep time at ' + d.missing.map(id => names[id] || 'a station').join(', ') + ': not held'
      : d.stations.length ? prepTimeText(d.finish_secs) + ' to finish after it' : 'Nothing to make: waits for the slowest dish, and goes on once it is done')
  return (
    <div className="space-y-2" data-testid="sleeper-dishes">
      <p className="text-xs text-muted-foreground">
        {z.dishes.length} dish{z.dishes.length === 1 ? '' : 'es'} go through it in the flow in use.
        {notHeld.length ? ' ' + notHeld.length + ' with no prep time aren\'t held: give them one here or under Prep times.' : ''}
        {' '}The times are the same as under Prep times: a change here changes them there.
      </p>
      <div className="rounded-lg border divide-y">
        {z.dishes.map(d => (
          <div key={d.item_id} className="px-3 py-2 space-y-1" data-testid="sleeper-dish">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium flex-1 min-w-0 truncate">{dishName[d.item_id] || 'A dish'}</span>
              <span className={cn('text-xs', d.finish_secs == null && !d.before ? 'text-amber-700' : 'text-muted-foreground')} data-testid="sleeper-dish-finish">
                {finishWords(d)}
              </span>
            </div>
            {d.stations.map(sid => {
              const k = pairKey(sid, d.item_id)
              const row = timeRow(data, sid, d.item_id)
              return (
                <div key={sid} className="grid grid-cols-[minmax(0,1fr)_6.5rem_4rem] sm:grid-cols-[minmax(0,1fr)_10rem_6.5rem_4rem] gap-x-3 gap-y-1 items-center">
                  <span className="text-xs text-muted-foreground col-span-3 sm:col-span-1">
                    At {names[sid] || 'a station'}{extra[sid] ? ' (+' + extra[sid] + ' min extra)' : ''}
                  </span>
                  <TimeCells row={row} text={k in edits ? edits[k] : setText(row)} label={'Prep time for ' + (dishName[d.item_id] || 'the dish') + ' at ' + (names[sid] || 'the station')}
                    onText={t => onEdit(k, t)} testid="sleeper-prep" />
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">Dishes sent together: the slowest goes straight on, each quicker one waits the difference (at most {capMins || 0} minutes). Times to finish show what is saved.</p>
    </div>
  )
}
