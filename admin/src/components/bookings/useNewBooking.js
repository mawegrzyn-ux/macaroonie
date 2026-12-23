// src/components/bookings/useNewBooking.js
//
// How a new booking is made, for the phone's sheet (phone.jsx) and the
// office's window (NewBookingModal.jsx), three ways (`mode`):
//   times    the times with a place for the party (GET /bookings/slots, the
//            staff grid), from now on today. Picking one holds its table
//            (POST /bookings/holds) so it can't go while the guest is typed;
//            Book confirms the hold (POST /bookings); leaving lets it go. A
//            time free only if others move names who moves and where (R14),
//            asks first, then holds with move_others: those bookings move to
//            other tables at once, as the widget's hold moves them, and stay
//            moved if the hold is let go (`moved`, the hold's own list).
//   table    a day, a time and the tables (busy ones marked, asking first;
//            Unallocated too), booked through POST /bookings/admin-override
//            ({ date, time } on the venue's clock).
//   walkin   now on the venue's clock and the tables, seated at once
//            (admin-override with walk_in: true, no email); the server names
//            a walk-in with no name Walk In.
// Staff go past the guest limits: any party size (1 to 99), any day, any
// minute. `lines` is what the choice goes past (BK2 R1, R5), named before Book.
// Times are the venue's clock (venueTime.js), whatever the device's zone is.
//
// The office starts one with a day, a time, a table or a guest already in
// (`start`): the Timeline's empty cell, Pepper's form. A time put in that way
// is picked but not held: Book holds it and books it in one go.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { UNALLOCATED, useNearbyBookings, busyTables, togglePicked } from '@/components/bookings/TablePicker'
import { EMAIL_RE, useVenueCombinations, useVenueTables } from '@/components/bookings/editors'
import { useLimits } from '@/components/bookings/LimitsBox'
import { pickerLines } from '@/components/bookings/pickerLines'
import { staffTimes } from '@/components/bookings/staffGrid'
import { nextQuarter, venueDay, venueInstantIso, venueTime, venueToday, walkInNow } from '@/components/bookings/venueTime'

export const LEAST = 1
export const MOST = 99

const NO_GUEST = { name: '', phone: '', email: '', notes: '' }

/**
 * venues: GET /venues; start: { mode, time, tables, covers, guest };
 * onBooked(booking, day, venueId, { moved }).
 */
export function useNewBooking({ venues, venueId: startVenue, date: startDate, start = {}, onBooked }) {
  const api = useApi()
  const qc = useQueryClient()
  const [mode, setMode] = useState(start.mode ?? 'times')
  const [venueId, setVenueId] = useState(startVenue)
  const venue = venues.find(v => v.id === venueId)
  const today = venueToday(venue?.timezone)
  const [date, setDate] = useState(startDate || today)
  const [covers, setCovers] = useState(start.covers ?? 2)
  const [slot, setSlot] = useState(null)
  const [hold, setHold] = useState(null)
  const holdRef = useRef(null)
  const [asking, setAsking] = useState(null)        // a time that moves others, tapped once (its slot_time)
  const [moved, setMoved] = useState([])            // who the hold moved (its moved list)
  const [time, setTime] = useState(start.mode === 'table' ? start.time ?? '' : '')   // Choose a table's time
  const [nowAt, setNowAt] = useState(null)          // Walk-in's { day, time }, kept to the venue's clock
  const [picked, setPicked] = useState(() => new Set(start.tables ?? []))
  const [askTable, setAskTable] = useState(null)    // a busy table tapped once
  const [guest, setGuest] = useState({ ...NO_GUEST, ...start.guest })
  const [asked, setTentative] = useState(null)      // the Not confirmed yet tick, once someone touches it
  const [problem, setProblem] = useState(null)
  const { data: rules } = useQuery({ queryKey: ['rules', venueId], queryFn: () => api.get(`/venues/${venueId}/rules`), enabled: !!venueId })

  const slotsQ = useQuery({
    queryKey: ['staff-slots', venueId, date, covers],
    queryFn: () => api.get(`/bookings/slots?venue_id=${venueId}&date=${date}&covers=${covers}`),
    enabled: mode === 'times' && !!venueId && !!date,
  })
  // The staff grid: a place is a table or a combination free then; a row's
  // limits are what booking it goes past. Today starts at the time running now.
  const grid = useMemo(() => staffTimes(slotsQ.data?.slots, { date, today }), [slotsQ.data, date, today])
  const askSlot = asking ? grid.movable.find(s => s.slot_time === asking) : null
  const tz = venue?.timezone ?? slotsQ.data?.timezone
  const { data: tables = [] } = useVenueTables(venueId)
  const { data: combinations = [] } = useVenueCombinations(venueId)

  // Walk-in's "Now" follows the venue's clock while it is open (every 30
  // seconds, as the phone timeline's now line, and when the device wakes),
  // and its day comes from the same moment as its time.
  useEffect(() => {
    if (mode !== 'walkin') return
    const tick = () => setNowAt(n => {
      const f = walkInNow(tz)
      return n && n.day === f.day && n.time === f.time ? n : f
    })
    tick()
    const t = setInterval(tick, 30_000)
    document.addEventListener('visibilitychange', tick)
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', tick) }
  }, [mode, tz])

  // Choose a table and Walk-in: who has each table then, from the lists of
  // the day before, the day and the day after (the pages' queries), for the
  // booking's length at the venue.
  const length = (rules?.slot_duration_mins ?? 90) * 60_000
  const tableDay = mode === 'walkin' ? (nowAt?.day ?? today) : date
  const near = useNearbyBookings(mode !== 'times' ? venueId : null, tableDay)
  const timeOk = /^\d{2}:\d{2}/.test(time)
  const at = mode === 'table' ? (timeOk ? time.slice(0, 5) : '') : mode === 'walkin' ? (nowAt?.time ?? '') : ''
  const startIso = mode === 'times' ? slot?.slot_time ?? null : at ? venueInstantIso(tableDay, at, tz) : null
  const endIso = startIso ? new Date(Date.parse(startIso) + length).toISOString() : null
  const busy = useMemo(() => busyTables(near.bookings, startIso, endIso), [near.bookings, startIso, endIso])
  // Choose a table offers Unallocated (admin-override makes the table).
  const unallocId = mode === 'table' ? UNALLOCATED : null
  // What the choice goes past (R1): a time's row's limits, else the server's
  // lines for the day, time and covers with the picker's (R5).
  const limitsQ = useLimits({ venueId, date: tableDay, time: at, covers, walkIn: mode === 'walkin', enabled: mode !== 'times' && !!at })
  const chosen = slot ?? askSlot
  const lines = mode === 'times'
    ? (chosen?.limits ?? []).map(l => l.text)
    : [...limitsQ.lines, ...pickerLines([...picked], covers, tables, combinations)]

  // One hold at a time, in the order they were asked for: `turn` goes up with
  // every new pick and every letting go, and a hold answered for an older one
  // is let go as it comes, before the next is asked for. Two quick taps on two
  // times would else keep the first, and refuse the second because of it.
  const turn = useRef(0)
  const line = useRef(Promise.resolve())
  // Let a hold go: on a new time, a change of day, covers or way, and on leaving.
  function letGo() {
    const h = holdRef.current
    turn.current++
    holdRef.current = null
    setHold(null)
    setMoved([])
    if (h) line.current = line.current.then(() => api.delete(`/bookings/holds/${h.id}`)).catch(() => {})
  }
  useEffect(() => () => letGo(), []) // eslint-disable-line react-hooks/exhaustive-deps
  function change(fn) { letGo(); setSlot(null); setAsking(null); setProblem(null); fn() }
  // A new day, time or way starts the tables again, so a table busy then is asked about.
  function clearTables() { setPicked(new Set()); setAskTable(null) }
  function switchMode(m) {
    if (m === mode) return
    change(() => {
      setMode(m)
      clearTables()
      if (m === 'table' && !time && date === today) setTime(nextQuarter(tz))
      if (m === 'walkin') setNowAt(walkInNow(tz))
    })
  }

  function holdPlace(s) {
    const mine = turn.current
    const stillWanted = () => { if (mine !== turn.current) throw Object.assign(new Error('Another time was picked'), { old: true }) }
    const run = line.current.then(async () => {
      stillWanted()
      const h = await api.post('/bookings/holds', {
        venue_id: venueId,
        ...(s.moves ? { combination_id: s.moves.combination_id, move_others: true }
          : s.table_id ? { table_id: s.table_id } : { combination_id: s.combination_id }),
        starts_at: s.slot_time, covers, guest_name: 'TBC',
      })
      if (mine !== turn.current) await api.delete(`/bookings/holds/${h.id}`).catch(() => {})
      stillWanted()
      return kept(h)
    })
    line.current = run.catch(() => {})
    return run
  }
  function kept(h) {
    holdRef.current = h
    setHold(h)
    // The hold names who it moved: no one when the time had come free since
    // it was listed, and then nothing is said about moves.
    if (h.moved?.length) {
      setMoved(h.moved)
      qc.invalidateQueries({ queryKey: ['bookings', venueId] })
    }
    return h
  }
  const holdIt = useMutation({ mutationFn: holdPlace, onError: taken })
  // Taken since it was listed, here or by the time Book was pressed: the times load again.
  function taken(e) {
    if (e.old) return // for a time that is no longer the one picked
    setProblem(e.status === 409 ? 'That time was just taken. Pick another.' : e.message)
    if (e.status === 409) letGo()
    if (!holdRef.current) { setSlot(null); setWanted(null); slotsQ.refetch() }
  }
  // A free time holds at once; a time free only if others move asks first.
  function pick(s) {
    if (slot?.slot_time === s.slot_time && (holdRef.current || holdIt.isPending)) return
    if (s.moves && asking !== s.slot_time) { setAsking(s.slot_time); setProblem(null); return }
    setAsking(null); letGo(); setProblem(null); setWanted(null); setSlot(s); holdIt.mutate(s)
  }

  // A time already in when it opened: picked when the times are known, and
  // again for another day or party, until someone picks a time themselves.
  const [wanted, setWanted] = useState(start.mode === 'table' ? null : start.time ?? null)
  useEffect(() => {
    if (!wanted || !slotsQ.data || mode !== 'times' || slot) return
    const s = grid.withPlace.find(x => venueTime(x.slot_time, tz) === wanted.slice(0, 5))
    if (s) setSlot(s)
  }, [wanted, slotsQ.data, grid, mode, slot, tz])

  // A busy table asks first; a tap on a picked one takes it off; Unallocated
  // is picked alone.
  function tapTable(t) {
    setProblem(null)
    if (picked.has(t.id)) {
      setPicked(p => { const n = new Set(p); n.delete(t.id); return n })
      return
    }
    if (busy.has(t.id) && askTable !== t.id) { setAskTable(t.id); return }
    setAskTable(null)
    setPicked(p => togglePicked(p, t.id, unallocId))
  }

  const name = guest.name.trim()
  const phone = guest.phone.trim() || null
  const email = guest.email.trim()
  const emailBad = !!email && !EMAIL_RE.test(email)
  // At a venue that rings each guest to confirm, a booking starts as Not
  // confirmed (the API's rule when no status is sent): the tick says so, and is
  // sent only when someone changed it.
  const tentative = !!rules?.enable_unconfirmed_flow && (asked ?? true)
  const status = rules?.enable_unconfirmed_flow && asked != null ? { status: asked ? 'unconfirmed' : 'confirmed' } : {}
  function booked(b, by) {
    holdRef.current = null
    qc.invalidateQueries({ queryKey: ['bookings', b.venue_id] })
    onBooked?.(b, venueDay(b.starts_at, tz), venueId, { moved: by })
  }
  const book = useMutation({
    mutationFn: async () => {
      const send = h => api.post('/bookings', {
        hold_id: h.id, guest_name: name, ...(email ? { guest_email: email } : {}), guest_phone: phone,
        covers, guest_notes: guest.notes.trim() || null, ...status,
      })
      let h = holdRef.current ?? await holdPlace(slot)
      try { return { b: await send(h), by: h.moved ?? [] } } catch (e) {
        // The hold ran out while the details were typed: the same time is held
        // again and booked, unless someone has it by now.
        if (e.status !== 404 && !(e.status === 422 && /hold/i.test(e.message))) throw e
        holdRef.current = null
        setHold(null)
        h = await holdPlace(slot)
        return { b: await send(h), by: h.moved ?? [] }
      }
    },
    onSuccess: r => booked(r.b, r.by),
    onError: taken,
  })
  const place = useMutation({
    mutationFn: body => api.post('/bookings/admin-override', body),
    onSuccess: b => booked(b, []),
    onError: e => setProblem(e.message),
  })
  const saving = book.isPending || place.isPending
  // What is still to be said, in the order it is asked for.
  const missing = mode === 'times' ? (!slot ? 'time' : !name ? 'name' : null)
    : !at ? 'time' : !picked.size ? 'table' : mode === 'table' && !name ? 'name' : null
  const ready = !missing && !emailBad && !saving && !holdIt.isPending && !(mode !== 'times' && limitsQ.loading)
  function go() {
    setProblem(null)
    if (mode === 'times') { book.mutate(); return }
    if (mode === 'table') {
      place.mutate({
        venue_id: venueId, date, time: at, covers, table_ids: picked.has(UNALLOCATED) ? [] : [...picked],
        guest_name: name, guest_email: email || null, guest_phone: phone, guest_notes: guest.notes.trim() || null, ...status,
      })
      return
    }
    // Seat now is now: the moment is read again at the tap (day and time
    // together), and the Now line shows what was sent.
    const n = walkInNow(tz)
    setNowAt(n)
    place.mutate({
      venue_id: venueId, date: n.day, time: n.time, covers, table_ids: [...picked], walk_in: true,
      guest_name: name || undefined, guest_email: null, guest_phone: phone, status: 'seated',
    })
  }

  return {
    mode, switchMode, venueId, setVenueId, venue, today, tz, rules, date, setDate, covers, setCovers, change,
    slotsQ, grid, slot, asking, askSlot, pick, hold, holding: holdIt.isPending, moved, wanted,
    time, setTime, at, nowAt, tables, combinations, near, busy, picked, askTable, tapTable, clearTables, unallocId,
    guest, setGuest, emailBad, tentative, setTentative, startIso, endIso, limitsQ, lines, problem, missing, ready, saving, go,
  }
}
