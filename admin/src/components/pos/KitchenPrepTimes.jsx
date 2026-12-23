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

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, Search, RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, ErrorNote, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { count, listWords } from './kitchenWords'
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
  if (own) return own + ' dish' + (own === 1 ? ' was' : 'es were') + ' timed on ' + (own === 1 ? 'its' : 'their') + ' own in the last ' + days + ' days, and will be learned from tonight, or now with Learn now.'
  if (timed) return 'the ' + timed + ' dish' + (timed === 1 ? '' : 'es') + ' timed at prep stations in the last ' + days + ' days ' + (timed === 1 ? 'was' : 'were') + ' finished with the rest of the ticket, which doesn\'t time a dish on its own. Tap dishes done one by one to time them.'
  return 'no dish has been timed at a prep station in the last ' + days + ' days.'
}

/** Where learning stands, in words: when times were last learned, or why nothing is learned yet. */
export function learnStatus(learn) {
  if (learn?.at) return 'Last learned on ' + learnedTime(learn.at) + '.'
  return 'Nothing learned yet: ' + nothingYet(learn)
}

/** What Learn now did, in words, from its answer (the view with `learned`, the dishes learned at their stations). */
export function learnedNowWords(res) {
  const n = Number(res?.learned) || 0
  if (n) return 'Learned again just now: times for ' + count(n, 'dish', 'dishes') + '. Each is used once the dish has been timed ' + PREP_LEARN_MIN + ' times.'
  return 'There was nothing to learn from yet: ' + nothingYet(res?.learn)
}

/** What was learned, in words: "3:12 from 24 dishes", "2:40 from 6 dishes, needs 10", "Nothing yet". */
export function learnedWords(row) {
  const n = Number(row?.learned_n) || 0
  if (!n || row?.learned_secs == null) return 'Nothing yet'
  return prepTimeText(row.learned_secs) + ' from ' + n + ' dish' + (n === 1 ? '' : 'es') + (n < PREP_LEARN_MIN ? ', needs ' + PREP_LEARN_MIN : '')
}

/**
 * A prep time typed as "4:30" or minutes ("4.5", "4"); empty = none. The
 * keyboard's own (inputMode text): the number pads of Android and iPad have
 * no ":" key, so "4:30" couldn't be typed on them.
 */
export function PrepTimeBox({ text, onChange, placeholder, label, testid, disabled }) {
  const bad = Number.isNaN(parsePrepTime(text))
  return (
    <input inputMode="text" enterKeyHint="done" autoComplete="off" spellCheck={false}
      value={text} placeholder={placeholder} aria-label={label} aria-invalid={bad || undefined} data-testid={testid} disabled={disabled}
      onChange={e => onChange(e.target.value.replace(/[^0-9:.,]/g, '').slice(0, 7))}
      className={cn(inputCls, 'w-24 tabular-nums', bad && 'border-red-500 ring-1 ring-red-300')} />
  )
}

/** The time used once a box's text is saved (the typed time, else the learned one from enough dishes). */
const usedWith = (row, text) => {
  const typed = parsePrepTime(text)
  return usedPrepSecs({ ...row, set_secs: Number.isNaN(typed) ? row.set_secs : typed })
}

/** One dish at one station: learned, a box to set a time, the time used. */
function TimeCells({ row, text, onText, label, testid, disabled }) {
  const used = usedWith(row, text)
  return (
    <>
      <span className="text-sm text-muted-foreground" data-testid={testid + '-learned'}>{learnedWords(row)}</span>
      <PrepTimeBox text={text} onChange={onText} placeholder={row.learned_n >= PREP_LEARN_MIN ? prepTimeText(row.learned_secs) : 'm:ss'} label={label} testid={testid + '-set'} disabled={disabled} />
      <span className={cn('text-sm tabular-nums', used == null && 'text-amber-800')} data-testid={testid + '-used'}>{used == null ? 'None' : prepTimeText(used)}</span>
    </>
  )
}

const GRID = 'grid grid-cols-[minmax(0,1fr)_6.5rem_4rem] sm:grid-cols-[minmax(0,1fr)_11rem_6.5rem_4rem] gap-x-3 gap-y-1 items-center'

/**
 * Store tech > Kitchen screens > Prep times: for each prep station, the
 * dishes the flow in use sends there (or every dish), what was learned, a
 * time to set over it and the time used. Save saves the boxes changed, at
 * every station.
 */
export function PrepTimesCard({ venueId, canManage = true, onStations }) {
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
    mutationFn: sent => api.put(`/pos/venues/${venueId}/prep-times`, { times: sent.times }),
    onSuccess: (next, sent) => {
      qc.setQueryData(['prep-times', venueId], next)
      // A time typed while it was saving stays, to be saved next.
      setEdits(e => Object.fromEntries(Object.entries(e).filter(([k, text]) => sent.edits[k] !== text)))
    },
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
  if (q.isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  // A check in the background that failed leaves what is on screen, and what was typed, where it is.
  if (q.error && !data) return <ErrorNote error={q.error} />
  if (!station) {
    return (
      <EmptyPage title="No prep stations yet" text="Prep times are how long each dish takes at each prep station, so that a Sleeper can make an order finish together.">
        {canManage && onStations && <Btn kind="main" onClick={onStations}>Add a station</Btn>}
      </EmptyPage>
    )
  }
  return (
    <Section title="How long each dish takes"
      hint={'Only used when a Sleeper makes dishes finish together. Learned every night from the kitchen screens, over the last ' + PREP_LEARN_DAYS + ' days, once a dish has been timed ' + PREP_LEARN_MIN + ' times. Type a time to use yours instead.'}
      actions={canManage && (
        <Btn busy={learn.isPending} onClick={() => learn.mutate()} data-testid="prep-learn">
          {!learn.isPending && <RefreshCw className="w-4 h-4" />} Learn now
        </Btn>
      )}>
      <div className="space-y-4" data-testid="prep-times">
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground" data-testid="prep-learn-status">{learnStatus(data.learn)}</p>
          {learnNote && <p className="text-sm font-medium" role="status" data-testid="prep-learned-now">{learnNote}</p>}
          <ErrorNote error={learn.error || q.error} />
        </div>
        <Segmented value={station.id} options={stations.map(s => ({ value: s.id, label: s.name }))} onChange={setStationId} label="Prep station" testid="prep-station" />
        <div className="flex flex-wrap items-center gap-3">
          <label className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input type="search" className={cn(inputCls, 'pl-9')} value={search} onChange={e => setSearch(e.target.value)} placeholder="Find a dish" aria-label="Find a dish" data-testid="prep-find" />
          </label>
          <Segmented value={every ? 'every' : 'here'} onChange={v => setEvery(v === 'every')} label="Dishes listed" testid="prep-which"
            options={[{ value: 'here', label: 'Dishes sent here' }, { value: 'every', label: 'Every dish' }]} />
        </div>
        {!dishes.length
          ? <p className="text-sm text-muted-foreground">{search ? 'No dish has that name.' : every ? 'There are no dishes on the menus yet.' : 'The kitchen flow in use sends no dish to ' + station.name + ' yet.'}</p>
          : (
            <div className="rounded-xl border bg-background divide-y">
              <div className="hidden sm:grid grid-cols-[minmax(0,1fr)_11rem_6.5rem_4rem] gap-3 px-4 py-2 text-sm font-medium text-muted-foreground">
                <span>Dish</span><span>Learned</span><span>Your time</span><span>Used</span>
              </div>
              {dishes.map(d => (
                <div key={d.id} className={cn(GRID, 'px-4 py-2')} data-testid="prep-row">
                  <span className="min-w-0 col-span-3 sm:col-span-1">
                    <span className="block text-sm font-medium break-words">{d.name}</span>
                    {d.section && <span className="block text-sm text-muted-foreground truncate">{d.section}</span>}
                  </span>
                  <TimeCells row={timeRow(data, station.id, d.id)} text={textOf(d)} label={'Prep time for ' + d.name + ' at ' + station.name} disabled={!canManage}
                    onText={t => setEdits(e => ({ ...e, [pairKey(station.id, d.id)]: t }))} testid="prep" />
                </div>
              ))}
            </div>
          )}
        <p className="text-sm text-muted-foreground" data-testid="prep-extra">
          {station.extra_mins ? station.name + ' adds ' + count(station.extra_mins, 'minute') + ' to each of these. ' : ''}
          A change counts for dishes sent after it.
        </p>
        {canManage && (
          <SaveRow testid="prep-save" label="Save the prep times" dirty={times.length > 0 || bad} mutation={{ ...save, isSuccess: save.isSuccess && !times.length && !bad }} disabled={bad}
            refused={bad ? <span className="text-red-700">Type a time as 4:30, or in minutes (4.5), up to 240 minutes.</span>
              : <span className="text-amber-800">{count(times.length, 'time')} not saved yet</span>}
            onSave={() => save.mutate({ times, edits })} />
        )}
      </div>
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
  if (!station) return <p className="text-sm text-muted-foreground">Add the Sleeper and link it in the kitchen flow: the dishes it holds show here, with their prep times.</p>
  if (q.isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  if (q.error && !data) return <ErrorNote error={q.error} />
  const z = (data?.sleepers || []).find(s => s.id === station.id)
  if (!z || !z.dishes.length) {
    return <p className="text-sm text-muted-foreground" data-testid="sleeper-dishes-none">No dish goes through it in the kitchen flow in use yet. In the Kitchen flow designer, link Orders in to it, and it to the prep stations.</p>
  }
  const names = Object.fromEntries((data.stations || []).map(s => [s.id, s.name]))
  const extra = Object.fromEntries((data.stations || []).map(s => [s.id, s.extra_mins || 0]))
  const dishName = Object.fromEntries((data.dishes || []).map(d => [d.id, d.name]))
  const sleeperName = Object.fromEntries((data.sleepers || []).map(s => [s.id, s.name]))
  const notHeld = z.dishes.filter(d => d.finish_secs == null && !d.before)
  // Held by a Finish together Sleeper before this one: it goes straight through here.
  const finishWords = d => (d.before
    ? 'Held at ' + (sleeperName[d.before] || 'the Sleeper before it') + ' first, so it goes straight on here'
    : d.finish_secs == null
      ? 'Not held: no prep time at ' + listWords(d.missing.map(id => names[id] || 'a station'))
      : d.stations.length ? prepTimeText(d.finish_secs) + ' to finish after it' : 'Nothing to make: it waits for the slowest dish')
  return (
    <div className="space-y-2" data-testid="sleeper-dishes">
      <p className="text-sm text-muted-foreground">
        {count(z.dishes.length, 'dish goes', 'dishes go')} through it in the flow in use.
        {notHeld.length ? ' ' + count(notHeld.length, 'has', 'have') + ' no prep time, so not held: give one here.' : ''}
        {' '}These are the times on the Prep times tab: a change here changes them there.
      </p>
      <div className="rounded-xl border bg-background divide-y">
        {z.dishes.map(d => (
          <div key={d.item_id} className="px-3 py-2 space-y-1" data-testid="sleeper-dish">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <span className="text-sm font-medium flex-1 min-w-[8rem] break-words">{dishName[d.item_id] || 'A dish'}</span>
              <span className={cn('text-sm', d.finish_secs == null && !d.before ? 'text-amber-800' : 'text-muted-foreground')} data-testid="sleeper-dish-finish">
                {finishWords(d)}
              </span>
            </div>
            {d.stations.map(sid => {
              const k = pairKey(sid, d.item_id)
              const row = timeRow(data, sid, d.item_id)
              return (
                <div key={sid} className={GRID}>
                  <span className="text-sm text-muted-foreground col-span-3 sm:col-span-1">
                    At {names[sid] || 'a station'}{extra[sid] ? ', and ' + extra[sid] + ' min extra' : ''}
                  </span>
                  <TimeCells row={row} text={k in edits ? edits[k] : setText(row)} label={'Prep time for ' + (dishName[d.item_id] || 'the dish') + ' at ' + (names[sid] || 'the station')}
                    onText={t => onEdit(k, t)} testid="sleeper-prep" />
                </div>
              )
            })}
          </div>
        ))}
      </div>
      <p className="text-sm text-muted-foreground">The slowest dish sent goes straight on, and each quicker one waits the difference, {capMins || 0} minutes at most. Times to finish show what is saved.</p>
    </div>
  )
}
