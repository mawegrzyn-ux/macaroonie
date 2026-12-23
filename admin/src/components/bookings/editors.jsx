// src/components/bookings/editors.jsx
//
// The editors of one booking, shared by the office's panel (BookingDrawer.jsx)
// and the phone's sheet (phone.jsx): who the guest is, when it is, when it
// ends, which table, and the staff notes. Each is seeded from the booking when
// it opens, sends only what was changed since then, and closes on Save (nothing
// changed sends nothing). A refusal shows under Save in the API's words and the
// fields stay as typed. `onSaved(row, { displaced })` gets the API's row.
//
// With `office`: the end sits beside the start and follows it until someone
// types another; a tap on a table moves the booking there, and joining tables
// is the choice beside it; every table says its seats; and typing a guest's
// name offers the people the restaurant knows.
//
// What a change goes past is named before saving (LimitsBox.jsx, BK2 R1), and
// the ticks email the guest (R6). Times are the venue's clock (venueTime.js).

import { useEffect, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Minus, Plus, TriangleAlert, UserSearch } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, DateButton, Field, IconBtn, Note, Segmented, inputCls } from '@/components/kit'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { placeWord, tableText } from '@/components/bookings/bookingText'
import { venueClock, venueDay, venueInstantIso, venueTime } from '@/components/bookings/venueTime'
import { useLimits, LimitsBox, EmailTick, RULE_TITLE } from '@/components/bookings/LimitsBox'
import { pickerLines } from '@/components/bookings/pickerLines'
import TablePicker, { useNearbyBookings, busyTables, togglePicked, UNALLOCATED } from '@/components/bookings/TablePicker'
import { canEmailGuest, isNewEmail } from '@shared/bookingEmail.js'
import { addDays } from '@shared/localInfo.js'

// What an email box must look like before it is sent (the API checks it too).
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const BIG = 'h-12 text-base'

/** A venue's tables (the Tables page's and the office Timeline's query). */
export function useVenueTables(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['tables', venueId], queryFn: () => api.get(`/venues/${venueId}/tables`), enabled: !!venueId })
}

/** A venue's combinations with their members (the office New booking's query). */
export function useVenueCombinations(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['combinations', venueId], queryFn: () => api.get(`/venues/${venueId}/combinations`), enabled: !!venueId })
}

// When a booking row was last changed (its updated_at as a number; 0 when unknown).
const changedAt = b => Date.parse(b?.updated_at ?? '') || 0

/**
 * The booking to show, and `keep(row)` for what an editor here just saved: it
 * shows over the day's list until the list catches up (the later updated_at wins).
 */
export function useFreshBooking(base) {
  const [saved, setSaved] = useState(null)
  const booking = saved && changedAt(saved) > changedAt(base) ? { ...base, ...saved } : base
  return [booking, row => row && setSaved(s => ({ ...s, ...row }))]
}

/**
 * Which editor is open, and whether the booking was changed on another device
 * since it opened (`stale`): `loadLatest()` seeds the editor again from the
 * booking as it is now. `at` is the key to give the open editor.
 */
export function useEditing(booking) {
  const [editing, setEditing] = useState(null)
  const [openedAt, setOpenedAt] = useState(null)
  const [seeded, setSeeded] = useState(0)
  const mark = () => setOpenedAt(booking.updated_at ?? null)
  return {
    editing, at: editing + ':' + seeded,
    open: key => { mark(); setEditing(key) },
    close: () => setEditing(null),
    // A change made from here while an editor is open (the status, Keep it on this table) is not another device's.
    mine: row => { if (row?.updated_at) setOpenedAt(o => o && row.updated_at) },
    stale: !!editing && !!openedAt && !!booking.updated_at && changedAt(booking) !== Date.parse(openedAt),
    loadLatest: () => { mark(); setSeeded(n => n + 1) },
  }
}

/** Save and Cancel under an editor's fields, and the refusal under them. `dirty` (the office): leaving the page asks first. */
function EditorFrame({ title, children, saveLabel = 'Save', canSave = true, dirty = false, pending, problem, onSave, onCancel, testid, above = null }) {
  useUnsavedWork(dirty)
  return (
    <form className="space-y-3" data-testid={testid} onSubmit={e => { e.preventDefault(); if (canSave && !pending) onSave() }}>
      {title && <h3 className="text-sm font-semibold">{title}</h3>}
      {children}
      {above}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <Btn kind="main" type="submit" busy={pending} disabled={!canSave} className="h-12" data-testid="mbk-edit-save">{saveLabel}</Btn>
        <Btn onClick={onCancel} disabled={pending} className="h-12" data-testid="mbk-edit-cancel">Cancel</Btn>
      </div>
      {problem && <Note tone="late" testid="mbk-edit-problem">{problem}</Note>}
    </form>
  )
}

/** An editor's save: one at a time, its refusal kept for the frame. */
function useEditorSave() {
  const [pending, setPending] = useState(false)
  const [problem, setProblem] = useState(null)
  async function run(fn) {
    setPending(true)
    setProblem(null)
    try { await fn() } catch (e) { setProblem(e.message) } finally { setPending(false) }
  }
  return { pending, problem, run }
}

/** What was typed, once the typing has stopped for a moment: a search asks the server then, not at every letter. */
export function useSettled(text, ms = 300) {
  const [settled, setSettled] = useState(text)
  useEffect(() => {
    const t = setTimeout(() => setSettled(text), ms)
    return () => clearTimeout(t)
  }, [text, ms])
  return settled
}

/** The people the restaurant knows by what was just typed; a tap fills them in. */
export function KnownGuests({ typed, onPick }) {
  const api = useApi()
  const q = useSettled(typed.trim())
  const { data = [] } = useQuery({
    queryKey: ['customers-search', q],
    queryFn: () => api.get(`/customers?q=${encodeURIComponent(q)}&limit=4`),
    enabled: q.length >= 2,
    staleTime: 10_000,
  })
  if (!data.length || !typed.trim()) return null
  return (
    <div className="rounded-lg border bg-background overflow-hidden" data-testid="known-guests">
      <p className="px-3 pt-2 text-xs text-muted-foreground flex items-center gap-1.5"><UserSearch className="w-4 h-4" /> Been here before?</p>
      {data.map(c => (
        // kit-ok: the whole row is one tap target
        <button key={c.id} type="button" onClick={() => onPick(c)} className="w-full text-left px-3 py-2 min-h-[48px] hover:bg-accent border-t touch-manipulation">
          <span className="block text-sm font-medium">{c.name}</span>
          <span className="block text-xs text-muted-foreground">{[c.phone, c.email].filter(Boolean).join(', ')}</span>
        </button>
      ))}
    </div>
  )
}

/**
 * Name, phone, email (blank is no email) and the guest's own notes, to PATCH
 * /bookings/:id/guest. A new email on a booking still ahead offers to send
 * the confirmation there (on by default, send_confirmation); otherwise a
 * changed name, phone or email offers the tick that emails the guest the new
 * details (off by default, notify). The notes alone send no email (the
 * server's modification goes only when a watched field changed), so a
 * change to the notes alone offers no tick.
 */
export function GuestEditor({ booking, onSaved, onCancel, office = false }) {
  const api = useApi()
  const [seed] = useState(() => ({ name: booking.guest_name ?? '', phone: booking.guest_phone ?? '', email: booking.guest_email ?? '', notes: booking.guest_notes ?? '' }))
  const [f, setF] = useState(seed)
  const [typed, setTyped] = useState('')
  const [confirmNew, setConfirmNew] = useState(true)
  const [notify, setNotify] = useState(false)
  const { pending, problem, run } = useEditorSave()
  const put = k => e => { const v = e.target.value; setF(x => ({ ...x, [k]: v })); if (k !== 'notes') setTyped(v) }
  const email = f.email.trim()
  const emailBad = email && !EMAIL_RE.test(email)
  const newEmail = !emailBad && isNewEmail(booking, email)
  const offerConfirm = newEmail && canEmailGuest(booking, { email })
  const detailsChanged = f.name.trim() !== seed.name || f.phone.trim() !== seed.phone || email !== seed.email
  const offerNotify = detailsChanged && !offerConfirm && canEmailGuest(booking, { email: email && !emailBad ? email : null })
  function save() {
    const body = {}
    if (f.name.trim() !== seed.name) body.guest_name = f.name.trim()
    if (f.phone.trim() !== seed.phone) body.guest_phone = f.phone.trim() || null
    // A blank box is sent blank: the API stores no email (NULL).
    if (email !== seed.email) body.guest_email = email
    if (f.notes.trim() !== seed.notes.trim()) body.guest_notes = f.notes.trim() || null
    if (!Object.keys(body).length) { onCancel(); return }
    if (offerConfirm && confirmNew) body.send_confirmation = true
    else if (offerNotify && notify) body.notify = true
    run(async () => onSaved(await api.patch(`/bookings/${booking.id}/guest`, body)))
  }
  return (
    <EditorFrame title={office ? null : 'Guest'} testid="mbk-edit-guest" canSave={!!f.name.trim() && !emailBad} dirty={office && JSON.stringify(f) !== JSON.stringify(seed)}
      pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      <Field label="Name"><input value={f.name} onChange={put('name')} maxLength={200} autoComplete="off" className={cn(inputCls, BIG)} data-testid="mbk-edit-name" /></Field>
      <Field label="Phone"><input type="tel" inputMode="tel" value={f.phone} onChange={put('phone')} maxLength={30} className={cn(inputCls, BIG)} data-testid="mbk-edit-phone" /></Field>
      <Field label="Email (leave blank for no email)" error={emailBad ? 'That email doesn\'t look right' : null}>
        <input type="email" inputMode="email" value={f.email} onChange={put('email')} maxLength={254} className={cn(inputCls, BIG, emailBad && 'border-red-500')} data-testid="mbk-edit-email" />
      </Field>
      {office && (
        <KnownGuests typed={typed} onPick={c => {
          setF(x => ({ ...x, name: c.name ?? x.name, email: c.email ?? '', phone: c.phone ?? '' }))
          setTyped('')
        }} />
      )}
      {offerConfirm && (
        <EmailTick on={confirmNew} onChange={setConfirmNew} label="Send the booking confirmation to the new address" testid="mbk-edit-confirm-tick" />
      )}
      <Field label="Guest's notes: allergies, occasion, high chair">
        <textarea value={f.notes} onChange={put('notes')} rows={3} maxLength={1000} className={cn(inputCls, BIG, 'h-auto py-2')} data-testid="mbk-edit-guest-notes" />
      </Field>
      {offerNotify && <EmailTick on={notify} onChange={setNotify} email={email || seed.email} testid="mbk-edit-notify" />}
    </EditorFrame>
  )
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const CLOCK = /^\d{2}:\d{2}/

/** "1 h 30 min" between two instants. */
export function lengthText(from, to) {
  const mins = Math.round((Date.parse(to) - Date.parse(from)) / 60_000)
  return mins >= 60 ? `${Math.floor(mins / 60)} h${mins % 60 ? ' ' + (mins % 60) + ' min' : ''}` : `${mins} min`
}

/**
 * Day, time, party size and, in the office, the end. A new day or time moves
 * the booking on its table (PATCH /move: any time, its length kept unless an
 * end was typed), with a new party size in the same request, so they are saved
 * together or not at all; a new party size alone goes to PATCH /guest. When the
 * table is taken then, nothing is changed. What changed is decided on the
 * wall-clock text, never on instants: an hour that happens twice (the autumn
 * clock change) can't be told apart from its instant.
 * The limits the change goes past are named first (GET /bookings/limits for
 * this booking); the tick emails the guest the new details (notify, one email
 * for the whole change).
 */
export function TimeEditor({ booking, tz, tables, onSaved, onCancel, office = false }) {
  const api = useApi()
  const [seed] = useState(() => ({ ...venueClock(booking.starts_at, tz), covers: booking.covers, end: venueTime(booking.ends_at, tz) }))
  const [day, setDay] = useState(seed.date)
  const [time, setTime] = useState(seed.time)
  const [covers, setCovers] = useState(seed.covers)
  const [endTyped, setEndTyped] = useState(null)
  const [notify, setNotify] = useState(true)
  const { pending, problem, run } = useEditorSave()
  const valid = DAY.test(day) && CLOCK.test(time)
  const moveIt = valid && (day !== seed.date || time.slice(0, 5) !== seed.time)
  const coversIt = covers !== seed.covers
  const limits = useLimits({ venueId: booking.venue_id, date: day, time, covers, bookingId: booking.id, enabled: valid && (moveIt || coversIt) })
  const startIso = moveIt ? venueInstantIso(day, time, tz) : booking.starts_at
  // The end keeps the booking's length until another is typed. One at or
  // before the start's time is the next day (a booking past midnight).
  const kept = new Date(Date.parse(startIso) + Date.parse(booking.ends_at) - Date.parse(booking.starts_at)).toISOString()
  const keptClock = venueTime(kept, tz)
  const endOk = endTyped == null || CLOCK.test(endTyped)
  const endIt = endTyped != null && endOk && endTyped.slice(0, 5) !== keptClock
  const endIso = endIt ? venueInstantIso(endTyped.slice(0, 5) <= time.slice(0, 5) ? addDays(day, 1) : day, endTyped, tz) : kept
  const changed = moveIt || coversIt || endIt
  const offerNotify = changed && canEmailGuest(booking, { startsAt: startIso })
  // The table's (or combination's) seats.
  const max = booking.combination_max_covers ?? booking.table_max_covers ?? null
  const several = tableIdsOf(booking).length > 1
  function save() {
    if (!changed) { onCancel(); return }
    const tell = offerNotify && notify ? { notify: true } : {}
    run(async () => {
      if (!moveIt && !endIt) { onSaved(await api.patch(`/bookings/${booking.id}/guest`, { covers, ...tell })); return }
      try {
        // The end alone doesn't place the booking again, so it can be changed on a table that is out of use.
        if (!moveIt && !coversIt) { onSaved(await api.patch(`/bookings/${booking.id}/duration`, { ends_at: new Date(endIso).toISOString(), ...tell })); return }
        onSaved(await api.patch(`/bookings/${booking.id}/move`, {
          table_id: booking.table_id, starts_at: new Date(startIso).toISOString(),
          ...(endIt ? { ends_at: new Date(endIso).toISOString() } : {}), ...(coversIt ? { covers } : {}), ...tell,
        }))
      } catch (e) {
        if (e.status === 409) throw new Error('That table is taken then')
        throw e
      }
    })
  }
  const word = office ? 'Guests' : 'Covers'
  return (
    <EditorFrame title={office ? null : 'Time and covers'} testid="mbk-edit-time" canSave={valid && endOk && !limits.loading} dirty={office && changed}
      pending={pending} problem={problem} onSave={save} onCancel={onCancel}
      saveLabel={limits.lines.length ? (office ? 'Save anyway' : 'Save past the limits') : 'Save'}
      above={<>
        {offerNotify && <EmailTick on={notify} onChange={setNotify} email={booking.guest_email} testid="mbk-edit-notify" />}
        <LimitsBox title={office ? RULE_TITLE : undefined} lines={limits.lines} testid="mbk-edit-limits" onRetry={limits.failed ? limits.retry : undefined} />
      </>}>
      <div className="grid grid-cols-2 gap-2">
        <DateButton value={day} onChange={setDay} label="Day" dateFormat="EEE d MMM" placeholder="Pick a day" className={cn('h-12 justify-center font-medium', office && 'col-span-2')} />
        {office ? (
          <>
            <Field label="Starts"><input type="time" step={60} value={time} onChange={e => setTime(e.target.value)} className={cn(inputCls, BIG)} data-testid="mbk-edit-clock" /></Field>
            <Field label="Ends"><input type="time" step={60} value={endTyped ?? keptClock} onChange={e => setEndTyped(e.target.value)} className={cn(inputCls, BIG)} data-testid="mbk-edit-end" /></Field>
          </>
        ) : (
          <input type="time" step={60} value={time} onChange={e => setTime(e.target.value)} aria-label="Time" className={cn(inputCls, BIG, 'min-w-0')} data-testid="mbk-edit-clock" />
        )}
      </div>
      {office && valid && endOk && (
        <p className="text-sm text-muted-foreground" data-testid="mbk-edit-length">{lengthText(startIso, endIso)}{venueDay(endIso, tz) !== day && ', ending the next day'}</p>
      )}
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium flex-1">{word}</span>
        <IconBtn icon={Minus} label={'Fewer ' + word.toLowerCase()} disabled={covers <= 1} onClick={() => setCovers(c => Math.max(1, c - 1))} className="border text-foreground" />
        <span className="w-10 text-center text-xl font-semibold tabular-nums" data-testid="mbk-edit-covers">{covers}</span>
        <IconBtn icon={Plus} label={'More ' + word.toLowerCase()} disabled={covers >= 99} onClick={() => setCovers(c => Math.min(99, c + 1))} className="border text-foreground" />
      </div>
      {max != null && covers > max && (
        <Note testid="mbk-edit-capacity" className="flex items-start gap-2">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{tableText(booking, tables) || (several ? 'The tables' : 'The table')} {several ? 'seat' : 'seats'} up to {max}; the booking is for {covers}.</span>
        </Note>
      )}
    </EditorFrame>
  )
}

/**
 * The phone's end time, to PATCH /bookings/:id/duration. An end at or before
 * the start's time is the next day. The end is no guest limit, so no lines
 * (edge 4); the tick emails the guest the new details (notify, on by default,
 * R6). A table taken then is 409. Sent only when the time typed differs from
 * the one the editor opened with (R15), so a change made on another device
 * since is never sent back.
 */
export function EndsEditor({ booking, tz, onSaved, onCancel }) {
  const api = useApi()
  const start = venueClock(booking.starts_at, tz)
  const [seed] = useState(() => venueTime(booking.ends_at, tz))
  const [time, setTime] = useState(seed)
  const [notify, setNotify] = useState(true)
  const { pending, problem, run } = useEditorSave()
  const valid = CLOCK.test(time)
  const hm = valid ? time.slice(0, 5) : ''
  const nextDay = valid && hm <= start.time
  const endIso = valid ? venueInstantIso(nextDay ? addDays(start.date, 1) : start.date, hm, tz) : null
  const changed = !!endIso && hm !== seed
  const offerNotify = changed && canEmailGuest(booking)
  function save() {
    if (!changed) { onCancel(); return }
    run(async () => {
      try {
        onSaved(await api.patch(`/bookings/${booking.id}/duration`, { ends_at: endIso, ...(offerNotify && notify ? { notify: true } : {}) }))
      } catch (e) {
        if (e.status === 409) throw new Error('The table is taken before then')
        throw e
      }
    })
  }
  return (
    <EditorFrame title="Ends" testid="mbk-edit-ends" canSave={valid} pending={pending} problem={problem} onSave={save} onCancel={onCancel}
      above={offerNotify ? <EmailTick on={notify} onChange={setNotify} email={booking.guest_email} testid="mbk-edit-notify" /> : null}>
      <div className="grid grid-cols-2 gap-2 items-center">
        <p className="text-sm text-muted-foreground">Starts {start.time}</p>
        <input type="time" step={60} value={time} onChange={e => setTime(e.target.value)} aria-label="Ends at" className={cn(inputCls, BIG, 'min-w-0')} data-testid="mbk-edit-end" />
      </div>
      {valid && <p className="text-sm" data-testid="mbk-edit-length">{lengthText(booking.starts_at, endIso)}{nextDay ? ', ending the next day' : ''}</p>}
    </EditorFrame>
  )
}

/**
 * The venue's tables (TablePicker.jsx), the booking's own picked and each
 * busy one marked with who has it then (the day before, the day and the day
 * after). One table goes to PATCH /relocate (who is in the way is moved, as
 * a drag on the timeline, and listed after); each pick of one table runs it
 * first with dry_run, and the box says who would move, and where the booking
 * goes when the table is too small for it alone, before Save; Save sends the
 * box's list (expect_displaced), so it moves only those or is refused (409)
 * and the box is checked again. Two or more are joined with PATCH /tables;
 * No table yet goes to PATCH /tables with none (the API finds or makes its row).
 */
export function TableEditor({ booking, tz, tables = [], onSaved, onCancel, office = false }) {
  const api = useApi()
  const { data: combinations = [] } = useVenueCombinations(booking.venue_id)
  const [notify, setNotify] = useState(false)
  // In the office a tap moves the booking; joining is the deliberate act. The phone's taps always join.
  const [joining, setJoining] = useState(!office)
  const noTable = tables.find(t => t.is_unallocated)?.id ?? UNALLOCATED
  const [seed] = useState(() => tableIdsOf(booking))
  const [picked, setPicked] = useState(() => new Set(seed))
  const { pending, problem, run } = useEditorSave()
  // Who has each table while this booking is on, this one left out.
  const near = useNearbyBookings(booking.venue_id, venueDay(booking.starts_at, tz))
  const busy = useMemo(() => busyTables(near.bookings, booking.starts_at, booking.ends_at, booking.id),
    [near.bookings, booking.id, booking.starts_at, booking.ends_at])
  const ids = [...picked]
  const toUnalloc = ids.length === 1 && ids[0] === noTable
  const same = ids.length === seed.length && ids.every(id => seed.includes(id))
  const offerNotify = canEmailGuest(booking)
  // One table: what the move would do, before Save (nothing is changed).
  const oneTable = ids.length === 1 && !toUnalloc && !same ? ids[0] : null
  const dry = useQuery({
    queryKey: ['relocate-dry-run', booking.id, oneTable, booking.starts_at, booking.updated_at],
    queryFn: () => api.patch(`/bookings/${booking.id}/relocate`, { target_table_id: oneTable, starts_at: booking.starts_at, dry_run: true }),
    enabled: !!oneTable,
    retry: false,
    gcTime: 0,
  })
  // Where the booking itself would go: a table too small for the party grows
  // into a combination with it that fits (/relocate), named by the dry run.
  const pickedLabel = oneTable ? tables.find(t => t.id === oneTable)?.label ?? null : null
  const goesTo = oneTable && dry.data?.moved?.table && dry.data.moved.table !== pickedLabel ? dry.data.moved.table : null
  // What the choice goes past (R5): a new join, the party outside the seats;
  // none once the dry run has found the combination that fits.
  const lines = toUnalloc || goesTo ? [] : pickerLines(ids, booking.covers, tables, combinations)
  function save() {
    if (same) { onCancel(); return }
    const tell = offerNotify && notify ? { notify: true } : {}
    run(async () => {
      if (toUnalloc) {
        onSaved(await api.patch(`/bookings/${booking.id}/tables`, { table_ids: [], ...tell }))
      } else if (ids.length === 1) {
        // Save moves only who the box listed: when that has changed the
        // server answers 409 moves_changed, and the box is checked again.
        const listed = dry.data?.displaced ? { expect_displaced: dry.data.displaced.map(d => d.id) } : {}
        try {
          const res = await api.patch(`/bookings/${booking.id}/relocate`, { target_table_id: ids[0], starts_at: booking.starts_at, ...listed, ...tell })
          onSaved(res.moved, { displaced: res.displaced ?? [] })
        } catch (e) {
          if (e.status === 409) dry.refetch()
          throw e
        }
      } else {
        try {
          onSaved(await api.patch(`/bookings/${booking.id}/tables`, { table_ids: ids, ...tell }))
        } catch (e) {
          if (e.status === 409) throw new Error('Those tables aren\'t all free then')
          throw e
        }
      }
    })
  }
  const moves = dry.data?.displaced ?? []
  const tap = t => setPicked(p => (joining ? togglePicked(p, t.id, noTable) : new Set([t.id])))
  return (
    <EditorFrame title={office ? null : 'Table'} testid="mbk-edit-table" canSave={ids.length > 0 && !(oneTable && dry.isLoading)} dirty={office && !same}
      saveLabel={lines.length ? (office ? 'Save anyway' : 'Save past the limits') : ids.length > 1 ? 'Join tables' : office && oneTable ? 'Move to ' + (goesTo ?? pickedLabel) : 'Save'}
      pending={pending} problem={problem} onSave={save} onCancel={onCancel}
      above={<>
        {oneTable && (
          <div className="rounded-lg border px-3 py-2 text-sm bg-background" data-testid="mbk-dry-run">
            {dry.isLoading ? <span className="text-muted-foreground">Checking who is in the way…</span>
              : dry.error ? <span className="text-red-700">{dry.error.message}</span>
              : (
                <div className="space-y-0.5">
                  {goesTo && <p className="font-medium" data-testid="mbk-dry-goes">Goes to {goesTo}</p>}
                  {moves.length ? (
                    <div className="space-y-0.5 text-amber-900">
                      <p className="font-medium">Saving moves:</p>
                      {moves.map(d => <p key={d.id}>{d.guest_name} ({d.covers}) {placeWord(d.from)} to {placeWord(d.to)}</p>)}
                    </div>
                  ) : <p className="text-muted-foreground">No one else moves.</p>}
                </div>
              )}
          </div>
        )}
        {offerNotify && <EmailTick on={notify} onChange={setNotify} email={booking.guest_email} testid="mbk-edit-notify" />}
        <LimitsBox title={office ? RULE_TITLE : undefined} lines={lines} testid="mbk-edit-limits" />
      </>}>
      {!tables.length && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      {office && (
        <Segmented value={joining ? 'join' : 'one'} label="One table, or several joined" testid="mbk-edit-join"
          options={[{ value: 'one', label: 'One table' }, { value: 'join', label: 'Join tables' }]}
          onChange={v => { setJoining(v === 'join'); if (v === 'one' && ids.length > 1) setPicked(new Set(seed)) }} />
      )}
      <TablePicker tables={tables} picked={picked} busy={busy} tz={tz} unallocatedId={noTable} seats={office} onTap={tap} />
    </EditorFrame>
  )
}

/** Staff notes, to PATCH /bookings/:id/notes; the guest's own notes are shown, not changed. */
export function NotesEditor({ booking, onSaved, onCancel, office = false }) {
  const api = useApi()
  const [seed] = useState(() => booking.operator_notes ?? '')
  const [text, setText] = useState(seed)
  const { pending, problem, run } = useEditorSave()
  function save() {
    if (text === seed) { onCancel(); return }
    run(async () => onSaved(await api.patch(`/bookings/${booking.id}/notes`, { operator_notes: text })))
  }
  return (
    <EditorFrame title={office ? null : 'Staff notes'} testid="mbk-edit-notes" dirty={office && text !== seed} pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      {!office && booking.guest_notes && <NoteCard label="Guest's notes" text={booking.guest_notes} />}
      <Field label="Only staff see these">
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={2000} className={cn(inputCls, BIG, 'h-auto py-2')} data-testid="mbk-edit-staff-notes" />
      </Field>
    </EditorFrame>
  )
}

/** Notes to read: whose they are, then the words. */
export function NoteCard({ label, text, testid }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2" data-testid={testid}>
      <p className="text-xs font-semibold text-muted-foreground">{label}</p>
      <p className="text-sm whitespace-pre-wrap break-words">{text}</p>
    </div>
  )
}
