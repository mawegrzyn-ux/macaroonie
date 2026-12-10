// src/components/bookings/phone.jsx
//
// The parts the phone's booking pages share (pages/mobile/MobileTimeline.jsx,
// MobileGuestList.jsx): the venue and day bar, the day's bookings, a
// booking's sheet with its status buttons, and the new booking sheet. Every
// read and change goes through the routes the office uses:
//   GET   /bookings?venue_id=&date=     the venue's day (query key ['bookings', venue, date],
//                                       the Timeline's and Bookings page's, so the
//                                       booking socket refreshes all of them)
//   PATCH /bookings/:id/status          a status (statuses.js: what the venue offers)
//   GET   /venues/:id/slots             times free for the covers (get_available_slots())
//   POST  /bookings/holds, POST /bookings   hold the time, then book it, as the
//                                       office's New booking does (no deposit on the
//                                       staff path; the table is the one the time came with)
// The booking sheet's four editors (bookings Manage) save through the routes
// the office's booking drawer uses, with the drawer's results (no email, no
// reminder change, no limits check):
//   PATCH /bookings/:id/guest           name, phone, email (blank is none), covers
//   PATCH /bookings/:id/move            a new day and time, on the booking's table
//   PATCH /bookings/:id/relocate        one table (moves who is in the way, as a drag)
//   PATCH /bookings/:id/tables          tables joined, or Unallocated
//   PATCH /bookings/:id/notes           staff notes
// The phone's venue: the one picked on these pages, else the venue this device
// is shared for, else the Today page's, else the first. Every time shown or
// typed is the venue's clock (venueTime.js), whatever the phone's zone is.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO, addDays } from 'date-fns'
import { ChevronLeft, ChevronRight, CalendarDays, Loader2, Phone, Mail, TriangleAlert, X, Minus, Plus, StickyNote } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, STATUS_LABELS, STATUS_COLOURS, openPicker } from '@/lib/utils'
import { sharedDevice } from '@/lib/sharedDevice'
import { useRealtimeBookings } from '@/hooks/useRealtimeBookings'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { statusChoices, INACTIVE_STATUSES } from '@/components/bookings/statuses'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { venueToday, venueDay, venueTime, venueClock, venueInstantIso } from '@/components/bookings/venueTime'

// Today at a venue moved to venueTime.js with the rest of the venue clock;
// kept here too for the pages and the badge that import it from this file.
export { venueToday } from '@/components/bookings/venueTime'

const VENUE_KEY = 'maca_phone_bookings_venue'
const TODAY_VENUE_KEY = 'maca_today_venue' // the Today page's venue (pages/Home.jsx VENUE_KEY)
const read = k => { try { return localStorage.getItem(k) || '' } catch { return '' } }
const keep = (k, v) => { try { localStorage.setItem(k, v) } catch { /* private mode */ } }

/** [venueId, setVenueId, venues, venue] for the phone's booking pages. */
export function usePhoneVenue() {
  const api = useApi()
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [picked, setPicked] = useState(() => read(VENUE_KEY))
  const ok = id => !!id && venues.some(v => v.id === id)
  const venueId = [picked, sharedDevice()?.venue_id, read(TODAY_VENUE_KEY)].find(ok) ?? venues[0]?.id ?? ''
  function setVenueId(id) { setPicked(id); keep(VENUE_KEY, id) }
  return [venueId, setVenueId, venues, venues.find(v => v.id === venueId)]
}

/** The day's bookings at a venue, kept fresh by the booking socket (and a minute's poll). */
export function useDayBookings(venueId, date) {
  const api = useApi()
  useRealtimeBookings(venueId)
  return useQuery({
    queryKey: ['bookings', venueId, date],
    queryFn: () => api.get(`/bookings?venue_id=${venueId}&date=${date}`),
    enabled: !!venueId && !!date,
    refetchInterval: 60_000,
  })
}

export function useBookingRules(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['rules', venueId], queryFn: () => api.get(`/venues/${venueId}/rules`), enabled: !!venueId })
}

/** A status change, refreshing every list of that day. */
export function useSetStatus() {
  const api = useApi()
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }) => api.patch(`/bookings/${id}/status`, { status }),
    onSuccess: b => qc.invalidateQueries({ queryKey: ['bookings', b.venue_id] }),
  })
}

// Words in a guest's notes that need the kitchen told: the 14 allergens and
// the usual ways guests write about allergies and intolerances.
const ALLERGY_RE = /\b(allerg\w*|anaphyla\w*|epi-?pen|coeliac|celiac|intoleran\w*|gluten|wheat|nuts?|peanuts?|tree ?nuts?|dairy|lactose|milk|eggs?|fish|shellfish|crustaceans?|molluscs?|sesame|soya?|mustard|celery|lupin|sulphites?|sulfites?)\b/i
/** Whether a booking's notes mention an allergy or intolerance. */
export function allergyIn(booking) {
  return ALLERGY_RE.test(booking?.guest_notes || '') || ALLERGY_RE.test(booking?.operator_notes || '')
}

export function StatusPill({ status, className }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', STATUS_COLOURS[status], className)}>
      {STATUS_LABELS[status] ?? status}
    </span>
  )
}

/** A venue's tables (the Tables page's and the office Timeline's query). */
export function useVenueTables(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['tables', venueId], queryFn: () => api.get(`/venues/${venueId}/tables`), enabled: !!venueId })
}

/**
 * The table (or tables) a booking sits at. A combination is named by its
 * tables ("T4 + T5", sort order) when the venue's tables are given: its own
 * name is whatever was typed on the Tables page and may not say which.
 */
export function tableText(b, tables) {
  if (b.table_is_unallocated) return 'Unallocated'
  const ids = tableIdsOf(b)
  if (ids.length > 1 && tables?.length) {
    const labels = ids.map(id => tables.find(t => t.id === id)?.label).filter(Boolean)
    if (labels.length === ids.length) return labels.join(' + ')
  }
  return b.combination_name || b.table_label || ''
}

// ── The venue and day bar ──────────────────────────────────────

export function VenueDayBar({ venues, venueId, setVenueId, date, setDate, today, onNew, canAdd }) {
  const step = n => setDate(format(addDays(parseISO(date), n), 'yyyy-MM-dd'))
  return (
    <div className="space-y-2">
      {venues.length > 1 && (
        <select value={venueId} onChange={e => setVenueId(e.target.value)} aria-label="Restaurant" data-testid="mbk-venue"
          className="w-full border rounded-lg px-3 min-h-[48px] text-sm bg-background touch-manipulation">
          {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
        </select>
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={() => step(-1)} aria-label="Previous day" data-testid="mbk-prev"
          className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg border bg-background touch-manipulation">
          <ChevronLeft className="w-5 h-5" />
        </button>
        {/* The day as a button over an invisible date input: a tap opens the phone's own picker. */}
        <label className="relative flex-1 min-w-0 h-12 flex items-center justify-center gap-1.5 rounded-lg border bg-background text-sm font-semibold touch-manipulation">
          <CalendarDays className="w-4 h-4 shrink-0 text-muted-foreground" />
          <span className="truncate" data-testid="mbk-date">{date === today ? 'Today, ' : ''}{format(parseISO(date), 'EEE d MMM')}</span>
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} onClick={openPicker}
            aria-label="Day" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
        </label>
        <button type="button" onClick={() => step(1)} aria-label="Next day" data-testid="mbk-next"
          className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg border bg-background touch-manipulation">
          <ChevronRight className="w-5 h-5" />
        </button>
        {canAdd && (
          <button type="button" onClick={onNew} aria-label="New booking" data-testid="mbk-new"
            className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg bg-primary text-primary-foreground touch-manipulation">
            <Plus className="w-5 h-5" />
          </button>
        )}
      </div>
      {date !== today && (
        <button type="button" onClick={() => setDate(today)} className="w-full min-h-[40px] text-xs text-primary underline underline-offset-2 touch-manipulation">Back to today</button>
      )}
    </div>
  )
}

// ── A booking ─────────────────────────────────────────────────

// Statuses that end the booking for the day, so a tap asks twice (rule 6).
const ASK_TWICE = new Set(['cancelled', 'no_show'])

// What an email box must look like before it is sent (the API checks it too).
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The sheet's editors, one open at a time (bookings Manage).
const EDITORS = [['guest', 'Guest'], ['time', 'Time'], ['table', 'Table'], ['notes', 'Notes']]

/**
 * A booking's sheet: its details and status buttons and, with bookings
 * Manage, an Edit row whose four editors save through the drawer's routes.
 * `day` is the page's day; when a time save takes the booking to another
 * venue day, `onDay(that day)` lets the page follow it (the sheet stays open).
 */
export function BookingSheet({ booking: initial, bookings, day, onDay, onClose }) {
  // The open booking follows the day's list, so a change shows straight away.
  // While the list of a day the booking was just moved to loads, the sheet
  // shows what the editors saved over the booking it was opened with.
  const [saved, setSaved] = useState(null)
  const booking = bookings?.find(b => b.id === initial.id) ?? (saved ? { ...initial, ...saved } : initial)
  const { canManage } = usePermission('bookings')
  const { data: rules } = useBookingRules(booking.venue_id)
  const { data: tables } = useVenueTables(booking.venue_id)
  const setStatus = useSetStatus()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const [editing, setEditing] = useState(null)   // null | 'guest' | 'time' | 'table' | 'notes'
  const [moved, setMoved] = useState([])         // bookings the last table save moved (/relocate's displaced)
  const choices = statusChoices(rules, booking.status)
  const email = booking.guest_email
  // The venue's clock, whatever the phone's zone is (venueTime.js).
  const tz = booking.venue_timezone
  function tap(s) {
    if (s === booking.status) return
    if (ASK_TWICE.has(s) && asking !== s) { setAsking(s); return }
    setAsking(null)
    setStatus.mutate({ id: booking.id, status: s })
  }
  function open(key) { setMoved([]); setAsking(null); setEditing(key) }
  // After an editor saves: every list of the venue's days refreshes (the
  // phone's and the office's), the editor closes unless told not to, and the
  // page goes to the booking's new day when a time save moved it there.
  function afterSave(row, { close = true, displaced } = {}) {
    qc.invalidateQueries({ queryKey: ['bookings', booking.venue_id] })
    if (row) setSaved(s => ({ ...s, ...row }))
    if (displaced) setMoved(displaced)
    if (close) setEditing(null)
    const to = row?.starts_at ? venueDay(row.starts_at, tz) : null
    if (to && day && to !== day) onDay?.(to)
  }
  // Where a booking the cascade moved went: its table, or its tables once the
  // day's list has it on the combination it was moved to.
  function placeOf(d) {
    const t = tables?.find(x => x.id === d.table_id)
    if (t?.is_unallocated) return 'Unallocated'
    const now = d.combination_id && bookings?.find(b => b.id === d.id && b.combination_id === d.combination_id)
    return (now && tableText(now, tables)) || t?.label || ''
  }
  const editorProps = { booking, tz, onSaved: afterSave, onCancel: () => setEditing(null) }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" role="dialog" aria-modal="true" aria-label={booking.guest_name}
      onClick={e => e.target === e.currentTarget && onClose()} data-testid="mbk-sheet">
      <div className="w-full max-w-lg bg-background rounded-t-2xl shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-center gap-2 px-4 py-3 border-b">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold truncate" data-testid="mbk-sheet-name">{booking.guest_name}</h2>
            <p className="text-xs text-muted-foreground" data-testid="mbk-sheet-day">{format(parseISO(venueDay(booking.starts_at, tz)), 'EEE d MMM')}</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="w-12 h-12 shrink-0 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <div className="grid grid-cols-3 gap-2 text-center">
            <Fact label="Time" value={`${venueTime(booking.starts_at, tz)}–${venueTime(booking.ends_at, tz)}`} testid="mbk-sheet-time" />
            <Fact label="Covers" value={booking.covers} testid="mbk-sheet-covers" />
            <Fact label={tableIdsOf(booking).length > 1 ? 'Tables' : 'Table'} value={tableText(booking, tables) || '–'} testid="mbk-sheet-table" />
          </div>

          {editing === 'guest' && <GuestEditor {...editorProps} />}
          {editing === 'time' && <TimeEditor {...editorProps} tables={tables} />}
          {editing === 'table' && <TableEditor {...editorProps} tables={tables} bookings={bookings} />}
          {editing === 'notes' && <NotesEditor {...editorProps} />}

          {!editing && (
            <>
              {moved.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-3 py-2 text-sm space-y-0.5" data-testid="mbk-moved">
                  {moved.map(d => <p key={d.id}>Moved: {d.guest_name} to {placeOf(d)}</p>)}
                </div>
              )}
              <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Status</span><StatusPill status={booking.status} /></div>
              {canManage && (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-muted-foreground">Change status</p>
                  <div className="grid grid-cols-2 gap-2" data-testid="mbk-statuses">
                    {choices.map(s => (
                      <button key={s} type="button" onClick={() => tap(s)} disabled={setStatus.isPending} data-status={s} aria-pressed={s === booking.status}
                        className={cn('min-h-[48px] rounded-lg border text-sm font-medium touch-manipulation disabled:opacity-60',
                          s === booking.status ? cn(STATUS_COLOURS[s], 'ring-2 ring-current/40') : asking === s ? 'bg-red-600 text-white border-red-600' : 'bg-background')}>
                        {asking === s ? 'Tap again: ' + STATUS_LABELS[s] : STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>
                  {setStatus.error && <p className="text-xs text-red-700">{setStatus.error.message}</p>}
                </div>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {booking.guest_phone && (
                  <a href={'tel:' + booking.guest_phone} className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-lg border text-sm touch-manipulation">
                    <Phone className="w-4 h-4" /> {booking.guest_phone}
                  </a>
                )}
                {email ? (
                  <a href={'mailto:' + email} className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-lg border text-sm touch-manipulation min-w-0">
                    <Mail className="w-4 h-4 shrink-0" /> <span className="truncate">{email}</span>
                  </a>
                ) : (
                  <span className="inline-flex items-center gap-1.5 px-1 text-sm text-muted-foreground" data-testid="mbk-no-email">
                    <Mail className="w-4 h-4 shrink-0" /> No email
                  </span>
                )}
              </div>
              {allergyIn(booking) && (
                <p className="flex items-center gap-2 rounded-lg bg-red-50 border border-red-200 text-red-800 px-3 py-2 text-sm font-medium" data-testid="mbk-allergy">
                  <TriangleAlert className="w-4 h-4 shrink-0" /> Allergy or intolerance in the notes
                </p>
              )}
              {booking.guest_notes && <Note label="Guest's notes" text={booking.guest_notes} />}
              {booking.operator_notes && <Note label="Staff notes" text={booking.operator_notes} testid="mbk-staff-notes" />}
              {booking.payment_amount != null && (
                <p className="text-sm text-muted-foreground">Deposit {(Number(booking.payment_amount) / 100).toFixed(2)} {booking.payment_currency?.toUpperCase()} ({booking.payment_status})</p>
              )}
              {canManage ? (
                booking.status === 'cancelled' ? (
                  <p className="text-sm text-muted-foreground" data-testid="mbk-edit-closed">Cancelled bookings can't be changed</p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">Edit</p>
                    <div className="grid grid-cols-4 gap-2" data-testid="mbk-edit">
                      {EDITORS.map(([key, label]) => (
                        <button key={key} type="button" onClick={() => open(key)} data-edit={key}
                          className="min-h-[48px] rounded-lg border bg-background text-sm font-medium touch-manipulation active:bg-muted">
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                )
              ) : (
                <ReadOnlyNotice what="this booking" />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ── The sheet's editors ──────────────────────────────────────
//
// Each one is seeded from the booking when it opens, sends only what was
// changed since then, and closes on Save (nothing changed sends nothing).
// A refusal shows under Save in the API's words and the fields stay as typed.

/** Save and Cancel under an editor's fields, and the refusal under them. */
function EditorFrame({ title, children, saveLabel = 'Save', canSave = true, pending, problem, onSave, onCancel, testid }) {
  return (
    <section className="space-y-3" data-testid={testid}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
      <div className="grid grid-cols-2 gap-2 pt-1">
        <button type="button" onClick={onSave} disabled={!canSave || pending} data-testid="mbk-edit-save"
          className="min-h-[48px] rounded-lg bg-primary text-primary-foreground text-sm font-semibold touch-manipulation disabled:opacity-50">
          {pending ? 'Saving…' : saveLabel}
        </button>
        <button type="button" onClick={onCancel} disabled={pending} data-testid="mbk-edit-cancel"
          className="min-h-[48px] rounded-lg border bg-background text-sm font-medium touch-manipulation disabled:opacity-50">
          Cancel
        </button>
      </div>
      {problem && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" data-testid="mbk-edit-problem">{problem}</p>}
    </section>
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

/** Name, phone and email (blank is no email), to PATCH /bookings/:id/guest. */
function GuestEditor({ booking, onSaved, onCancel }) {
  const api = useApi()
  const [seed] = useState(() => ({ name: booking.guest_name ?? '', phone: booking.guest_phone ?? '', email: booking.guest_email ?? '' }))
  const [f, setF] = useState(seed)
  const { pending, problem, run } = useEditorSave()
  const email = f.email.trim()
  const emailBad = email && !EMAIL_RE.test(email)
  function save() {
    const body = {}
    if (f.name.trim() !== seed.name) body.guest_name = f.name.trim()
    if (f.phone.trim() !== seed.phone) body.guest_phone = f.phone.trim() || null
    // A blank box is sent blank: the API stores no email (NULL).
    if (email !== seed.email) body.guest_email = email
    if (!Object.keys(body).length) { onCancel(); return }
    run(async () => onSaved(await api.patch(`/bookings/${booking.id}/guest`, body)))
  }
  return (
    <EditorFrame title="Guest" testid="mbk-edit-guest" canSave={!!f.name.trim() && !emailBad} pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      <Input label="Name" value={f.name} onChange={v => setF(x => ({ ...x, name: v }))} maxLength={200} autoComplete="off" testid="mbk-edit-name" />
      <Input label="Phone" type="tel" inputMode="tel" value={f.phone} onChange={v => setF(x => ({ ...x, phone: v }))} maxLength={30} testid="mbk-edit-phone" />
      <Input label="Email (leave blank for no email)" type="email" inputMode="email" value={f.email} onChange={v => setF(x => ({ ...x, email: v }))} maxLength={254} testid="mbk-edit-email"
        error={emailBad ? 'That email doesn\'t look right' : null} />
    </EditorFrame>
  )
}

/**
 * Day, time and covers. A new day or time moves the booking on its table
 * (PATCH /move, as the drawer: any time, its length kept); then new covers
 * go to PATCH /guest. When the table is taken then, nothing is changed.
 */
function TimeEditor({ booking, tz, tables, onSaved, onCancel }) {
  const api = useApi()
  const [seed] = useState(() => ({ ...venueClock(booking.starts_at, tz), covers: booking.covers }))
  const [day, setDay] = useState(seed.date)
  const [time, setTime] = useState(seed.time)
  const [covers, setCovers] = useState(seed.covers)
  const { pending, problem, run } = useEditorSave()
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}/.test(time)
  // The table's (or combination's) seats, as the drawer warns.
  const max = booking.combination_max_covers ?? booking.table_max_covers ?? null
  const several = tableIdsOf(booking).length > 1
  function save() {
    const moveIt = day !== seed.date || time.slice(0, 5) !== seed.time
    const coversIt = covers !== seed.covers
    if (!moveIt && !coversIt) { onCancel(); return }
    run(async () => {
      let row = null
      if (moveIt) {
        try {
          row = await api.patch(`/bookings/${booking.id}/move`, { table_id: booking.table_id, starts_at: venueInstantIso(day, time, tz) })
        } catch (e) {
          if (e.status === 409) throw new Error('That table is taken then')
          throw e
        }
      }
      if (coversIt) {
        try {
          row = await api.patch(`/bookings/${booking.id}/guest`, { covers })
        } catch (e) {
          if (row) onSaved(row, { close: false })   // the move went through: show it
          throw e
        }
      }
      onSaved(row)
    })
  }
  return (
    <EditorFrame title="Time and covers" testid="mbk-edit-time" canSave={valid} pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      <div className="grid grid-cols-2 gap-2">
        {/* The day as a button over an invisible date input: a tap opens the phone's own picker. */}
        <label className="relative h-12 flex items-center justify-center gap-1.5 rounded-lg border bg-background text-sm font-medium touch-manipulation">
          <CalendarDays className="w-4 h-4 shrink-0 text-muted-foreground" />
          <span className="truncate" data-testid="mbk-edit-day">{valid ? format(parseISO(day), 'EEE d MMM') : 'Pick a day'}</span>
          <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} onClick={openPicker}
            aria-label="Day" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
        </label>
        <input type="time" step={300} value={time} onChange={e => setTime(e.target.value)} aria-label="Time" data-testid="mbk-edit-clock"
          className="h-12 w-full min-w-0 rounded-lg border px-3 text-base bg-background touch-manipulation" />
      </div>
      <div className="flex items-center gap-3">
        <span className="text-sm font-medium flex-1">Covers</span>
        <button type="button" aria-label="Fewer covers" disabled={covers <= 1} onClick={() => setCovers(c => Math.max(1, c - 1))}
          className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Minus className="w-5 h-5" /></button>
        <span className="w-10 text-center text-xl font-semibold tabular-nums" data-testid="mbk-edit-covers">{covers}</span>
        <button type="button" aria-label="More covers" disabled={covers >= 99} onClick={() => setCovers(c => Math.min(99, c + 1))}
          className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Plus className="w-5 h-5" /></button>
      </div>
      {max != null && covers > max && (
        <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="mbk-edit-capacity">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{tableText(booking, tables) || (several ? 'The tables' : 'The table')} {several ? 'seat' : 'seats'} up to {max}; the booking is for {covers}.</span>
        </p>
      )}
    </EditorFrame>
  )
}

/**
 * The venue's tables by section, the booking's own ticked and each busy one
 * marked with who has it then (from the day's list). One table goes to
 * PATCH /relocate (who is in the way is moved, as a drag on the timeline,
 * and listed on the sheet after); two or more are joined with PATCH /tables;
 * Unallocated goes to PATCH /tables too.
 */
function TableEditor({ booking, tz, tables = [], bookings, onSaved, onCancel }) {
  const api = useApi()
  const unalloc = tables.find(t => t.is_unallocated)
  const [seed] = useState(() => tableIdsOf(booking))
  const [picked, setPicked] = useState(() => new Set(seed))
  const { pending, problem, run } = useEditorSave()
  const groups = useMemo(() => {
    const by = new Map()
    for (const t of tables.filter(x => x.is_active && !x.is_unallocated)) {
      const k = t.section_name || ''
      if (!by.has(k)) by.set(k, [])
      by.get(k).push(t)
    }
    return [...by]
  }, [tables])
  // Who has each table while this booking is on: overlapping bookings that
  // take a table (not cancelled, no-show or checked out), this one left out.
  const busy = useMemo(() => {
    const s = new Date(booking.starts_at)
    const e = new Date(booking.ends_at)
    const by = new Map()
    for (const b of bookings ?? []) {
      if (b.id === booking.id || INACTIVE_STATUSES.has(b.status)) continue
      if (!(new Date(b.starts_at) < e && s < new Date(b.ends_at))) continue
      for (const id of tableIdsOf(b)) if (!by.has(id)) by.set(id, b)
    }
    return by
  }, [bookings, booking.id, booking.starts_at, booking.ends_at])
  const ids = [...picked]
  const seats = ids.reduce((n, id) => n + (tables.find(t => t.id === id)?.max_covers ?? 0), 0)
  const toUnalloc = !!unalloc && ids.length === 1 && ids[0] === unalloc.id
  function toggle(id) {
    setPicked(prev => {
      if (unalloc && id === unalloc.id) return new Set([id])
      const next = new Set(prev)
      if (unalloc) next.delete(unalloc.id)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }
  function save() {
    if (ids.length === seed.length && ids.every(id => seed.includes(id))) { onCancel(); return }
    run(async () => {
      if (toUnalloc) {
        onSaved(await api.patch(`/bookings/${booking.id}/tables`, { table_ids: ids }))
      } else if (ids.length === 1) {
        const res = await api.patch(`/bookings/${booking.id}/relocate`, { target_table_id: ids[0], starts_at: booking.starts_at })
        onSaved(res.moved, { displaced: res.displaced ?? [] })
      } else {
        try {
          onSaved(await api.patch(`/bookings/${booking.id}/tables`, { table_ids: ids }))
        } catch (e) {
          if (e.status === 409) throw new Error('Those tables aren\'t all free then')
          throw e
        }
      }
    })
  }
  function chip(t, label, sub) {
    const on = picked.has(t.id)
    return (
      <button key={t.id} type="button" onClick={() => toggle(t.id)} aria-pressed={on} data-table={label} data-busy={sub ? '1' : undefined}
        className={cn('min-h-[56px] rounded-lg border-2 px-2 py-1 text-left touch-manipulation flex flex-col justify-center min-w-0',
          on ? 'border-primary bg-primary/10' : 'border-border bg-background')}>
        <span className="text-sm font-semibold truncate">{label}</span>
        {sub && <span className="text-[11px] leading-tight text-amber-800 truncate">{sub}</span>}
      </button>
    )
  }
  const busyText = t => { const b = busy.get(t.id); return b ? `${b.guest_name} ${venueTime(b.starts_at, tz)}` : null }
  return (
    <EditorFrame title="Table" testid="mbk-edit-table" saveLabel={ids.length > 1 ? 'Join tables' : 'Save'} canSave={ids.length > 0}
      pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      {!tables.length && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      {groups.map(([section, list]) => (
        <div key={section || '-'} className="space-y-1.5">
          {(section || groups.length > 1) && <p className="text-xs font-semibold text-muted-foreground">{section || 'Other tables'}</p>}
          <div className="grid grid-cols-3 gap-2">{list.map(t => chip(t, t.label, busyText(t)))}</div>
        </div>
      ))}
      {unalloc && <div className="grid grid-cols-3 gap-2">{chip(unalloc, 'Unallocated', null)}</div>}
      {!toUnalloc && ids.length > 0 && Number(booking.covers) > seats && (
        <p className="flex items-start gap-2 text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="mbk-edit-capacity">
          <TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />
          <span>{ids.length > 1 ? 'These tables seat' : 'This table seats'} up to {seats}; the booking is for {booking.covers}.</span>
        </p>
      )}
    </EditorFrame>
  )
}

/** Staff notes, to PATCH /bookings/:id/notes; the guest's own notes are shown, not changed. */
function NotesEditor({ booking, onSaved, onCancel }) {
  const api = useApi()
  const [seed] = useState(() => booking.operator_notes ?? '')
  const [text, setText] = useState(seed)
  const { pending, problem, run } = useEditorSave()
  function save() {
    if (text === seed) { onCancel(); return }
    run(async () => onSaved(await api.patch(`/bookings/${booking.id}/notes`, { operator_notes: text })))
  }
  return (
    <EditorFrame title="Staff notes" testid="mbk-edit-notes" pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      {booking.guest_notes && <Note label="Guest's notes" text={booking.guest_notes} />}
      <label className="block">
        <span className="text-xs font-medium text-muted-foreground">Only staff see these</span>
        <textarea value={text} onChange={e => setText(e.target.value)} rows={4} maxLength={2000} data-testid="mbk-edit-staff-notes"
          className="mt-1 w-full rounded-lg border px-3 py-2 text-base bg-background" />
      </label>
    </EditorFrame>
  )
}

function Fact({ label, value, testid }) {
  return (
    <div className="rounded-lg border px-2 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums truncate" data-testid={testid}>{value}</p>
    </div>
  )
}

function Note({ label, text, testid }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2" data-testid={testid}>
      <p className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1"><StickyNote className="w-3 h-3" /> {label}</p>
      <p className="text-sm whitespace-pre-wrap break-words">{text}</p>
    </div>
  )
}

// ── A new booking ─────────────────────────────────────────────

/**
 * The phone's New booking, full screen: restaurant, day, covers, then the
 * times free for them (GET /venues/:id/slots), then the guest. Picking a
 * time holds its table (POST /bookings/holds, as the office does) so it
 * can't go while the details are typed; Book confirms the hold
 * (POST /bookings); leaving lets the hold go. Times another booking would
 * have to move for are left to the office's New booking.
 */
export function NewBookingSheet({ venues, venueId: startVenue, date: startDate, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [venueId, setVenueId] = useState(startVenue)
  const venue = venues.find(v => v.id === venueId)
  const today = venueToday(venue?.timezone)
  const [date, setDate] = useState(startDate && startDate >= today ? startDate : today)
  const [covers, setCovers] = useState(2)
  const [slot, setSlot] = useState(null)
  const [hold, setHold] = useState(null)
  const holdRef = useRef(null)
  const [guest, setGuest] = useState({ name: '', phone: '', email: '', notes: '' })
  const [problem, setProblem] = useState(null)
  const { data: rules } = useBookingRules(venueId)
  const min = rules?.min_covers ?? 1
  const max = rules?.max_covers ?? 20

  const slotsQ = useQuery({
    queryKey: ['slots', venueId, date, covers],
    queryFn: () => api.get(`/venues/${venueId}/slots?date=${date}&covers=${covers}`),
    enabled: !!venueId && !!date,
  })
  const times = (slotsQ.data?.slots ?? []).filter(s => s.available && (s.table_id || s.combination_id))
  // Times are the venue's clock (venueTime.js), whatever the phone's zone is.
  const tz = venue?.timezone ?? slotsQ.data?.timezone
  const { data: tables = [] } = useVenueTables(venueId)
  const heldAt = hold && !hold.combination_id ? tables.find(t => t.id === hold.table_id)?.label : null

  // Let a hold go: on a new time, a change of day or covers, and on leaving.
  function letGo() {
    const h = holdRef.current
    holdRef.current = null
    setHold(null)
    if (h) api.delete(`/bookings/holds/${h.id}`).catch(() => {})
  }
  useEffect(() => () => letGo(), []) // eslint-disable-line react-hooks/exhaustive-deps
  function change(fn) { letGo(); setSlot(null); setProblem(null); fn() }

  const holdIt = useMutation({
    mutationFn: s => api.post('/bookings/holds', {
      venue_id: venueId,
      ...(s.table_id ? { table_id: s.table_id } : { combination_id: s.combination_id }),
      starts_at: s.slot_time, covers, guest_name: 'TBC',
    }),
    onSuccess: h => { holdRef.current = h; setHold(h) },
    onError: e => { setSlot(null); setProblem(e.message); slotsQ.refetch() },
  })
  function pick(s) {
    if (slot?.slot_time === s.slot_time) return
    letGo(); setProblem(null); setSlot(s); holdIt.mutate(s)
  }

  const book = useMutation({
    mutationFn: () => api.post('/bookings', {
      hold_id: holdRef.current.id,
      guest_name: guest.name.trim(),
      ...(guest.email.trim() ? { guest_email: guest.email.trim() } : {}),
      guest_phone: guest.phone.trim() || null,
      covers,
      guest_notes: guest.notes.trim() || null,
      status: 'confirmed',
    }),
    onSuccess: b => {
      holdRef.current = null
      qc.invalidateQueries({ queryKey: ['bookings', b.venue_id] })
      onCreated?.(b, date, venueId)
    },
    onError: e => setProblem(e.message),
  })
  const emailBad = guest.email.trim() && !EMAIL_RE.test(guest.email.trim())
  const ready = hold && guest.name.trim() && !emailBad && !book.isPending

  return (
    <div className="fixed inset-0 z-50 bg-page flex flex-col" role="dialog" aria-modal="true" aria-label="New booking" data-testid="mbk-new-sheet">
      <div className="flex items-center gap-2 px-2 h-14 border-b bg-background shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <button type="button" onClick={onClose} className="h-12 px-3 rounded-lg text-sm touch-manipulation hover:bg-muted">Cancel</button>
        <h2 className="flex-1 text-center text-base font-semibold">New booking</h2>
        <span className="w-[72px]" />
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-3 pb-28">
        <section className="border rounded-xl bg-background p-3 space-y-3">
          {venues.length > 1 && (
            <select value={venueId} onChange={e => change(() => setVenueId(e.target.value))} aria-label="Restaurant" data-testid="mbk-new-venue"
              className="w-full border rounded-lg px-3 min-h-[48px] text-sm bg-background touch-manipulation">
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          )}
          <label className="relative flex items-center gap-2 h-12 px-3 rounded-lg border bg-background text-sm font-medium touch-manipulation">
            <CalendarDays className="w-4 h-4 text-muted-foreground" />
            <span className="flex-1" data-testid="mbk-new-date">{date === today ? 'Today, ' : ''}{format(parseISO(date), 'EEEE d MMMM')}</span>
            <span className="text-xs text-primary">Change</span>
            <input type="date" value={date} min={today} onClick={openPicker} aria-label="Day"
              onChange={e => e.target.value && change(() => setDate(e.target.value))}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
          </label>
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium flex-1">Covers</span>
            <button type="button" aria-label="Fewer covers" disabled={covers <= min} onClick={() => change(() => setCovers(c => Math.max(min, c - 1)))}
              className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Minus className="w-5 h-5" /></button>
            <span className="w-10 text-center text-xl font-semibold tabular-nums" data-testid="mbk-covers">{covers}</span>
            <button type="button" aria-label="More covers" disabled={covers >= max} onClick={() => change(() => setCovers(c => Math.min(max, c + 1)))}
              className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Plus className="w-5 h-5" /></button>
          </div>
        </section>

        <section className="border rounded-xl bg-background p-3 space-y-2">
          <h3 className="text-sm font-semibold">Time</h3>
          {slotsQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
          {slotsQ.error && <p className="text-sm text-red-700">{slotsQ.error.message}</p>}
          {slotsQ.data && !times.length && <p className="text-sm text-muted-foreground" data-testid="mbk-no-times">No times free for {covers} on this day.</p>}
          <div className="grid grid-cols-4 gap-2" data-testid="mbk-times">
            {times.map(s => {
              const on = slot?.slot_time === s.slot_time
              return (
                <button key={s.slot_time} type="button" onClick={() => pick(s)} aria-pressed={on} data-time={venueTime(s.slot_time, tz)}
                  className={cn('min-h-[48px] rounded-lg border text-sm font-medium tabular-nums touch-manipulation', on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>
                  {venueTime(s.slot_time, tz)}
                </button>
              )
            })}
          </div>
          {holdIt.isPending && <p className="text-xs text-muted-foreground">Holding the table…</p>}
          {hold && slot && (
            <p className="text-xs text-muted-foreground" data-testid="mbk-held">
              {venueTime(slot.slot_time, tz)} held for a few minutes while you add the guest: {heldAt ? 'table ' + heldAt : 'tables chosen for you'}.
            </p>
          )}
        </section>

        <section className="border rounded-xl bg-background p-3 space-y-3">
          <h3 className="text-sm font-semibold">Guest</h3>
          <Input label="Name" value={guest.name} onChange={v => setGuest(g => ({ ...g, name: v }))} autoComplete="off" testid="mbk-name" />
          <Input label="Phone" type="tel" inputMode="tel" value={guest.phone} onChange={v => setGuest(g => ({ ...g, phone: v }))} testid="mbk-phone" />
          <Input label="Email (optional)" type="email" inputMode="email" value={guest.email} onChange={v => setGuest(g => ({ ...g, email: v }))} testid="mbk-email"
            error={emailBad ? 'That email doesn\'t look right' : null} />
          <label className="block">
            <span className="text-xs font-medium text-muted-foreground">Notes: allergies, occasion, high chair</span>
            <textarea value={guest.notes} onChange={e => setGuest(g => ({ ...g, notes: e.target.value }))} rows={3} maxLength={1000} data-testid="mbk-notes"
              className="mt-1 w-full rounded-lg border px-3 py-2 text-base bg-background" />
          </label>
        </section>
        {problem && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" data-testid="mbk-problem">{problem}</p>}
      </div>
      <div className="fixed bottom-0 inset-x-0 p-3 bg-background border-t" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        <button type="button" disabled={!ready} onClick={() => book.mutate()} data-testid="mbk-book"
          className="w-full min-h-[52px] rounded-lg bg-primary text-primary-foreground text-base font-semibold touch-manipulation disabled:opacity-50">
          {book.isPending ? 'Booking…' : !slot ? 'Pick a time' : !guest.name.trim() ? 'Add the guest\'s name' : `Book ${covers} at ${venueTime(slot.slot_time, tz)}`}
        </button>
      </div>
    </div>
  )
}

function Input({ label, value, onChange, error, testid, ...rest }) {
  return (
    <label className="block">
      <span className="text-xs font-medium text-muted-foreground">{label}</span>
      <input value={value} onChange={e => onChange(e.target.value)} data-testid={testid} {...rest}
        className={cn('mt-1 w-full h-12 rounded-lg border px-3 text-base bg-background', error && 'border-red-500')} />
      {error && <span className="text-xs text-red-700">{error}</span>}
    </label>
  )
}

/** Bookings that still count for the day (not cancelled, not a no-show). */
export function activeOf(list) {
  return list.filter(b => b.status !== 'cancelled' && b.status !== 'no_show')
}

/** The day's figures: bookings and covers still on, and how many are in. */
export function useDayFigures(list) {
  return useMemo(() => {
    const active = activeOf(list)
    return {
      bookings: active.length,
      covers: active.reduce((t, b) => t + (b.covers ?? 0), 0),
      in: active.filter(b => ['arrived', 'seated'].includes(b.status)).length,
    }
  }, [list])
}
