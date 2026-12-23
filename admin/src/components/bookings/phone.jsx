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
// New booking's three ways (bookings Manage). Staff go past the guest limits
// (BK2): every limit passed is named in the amber box (LimitsBox.jsx) before
// Book, which then reads Book past the limits:
//   GET   /bookings/slots               Free times: the staff grid (every time of an open
//                                       day, with its limits) and, per time, moves when
//                                       moving others frees it
//   POST  /bookings/holds, POST /bookings   hold the time, then book it, as the
//                                       office's New booking does (no deposit on the
//                                       staff path; the table is the one the time came with);
//                                       move_others on the hold moves the others, as the widget
//   GET   /bookings/limits              Choose a table and Walk-in: the lines for the day,
//                                       time and covers (walk_in=true for a walk-in), with
//                                       the picker's lines (pickerLines.js)
//   POST  /bookings/admin-override      Choose a table and Walk-in: { date, time } on the
//                                       venue's clock, the tables picked (none: Unallocated);
//                                       Walk-in sends walk_in: true (source walk_in, BK2 R13)
// Free if others move names who moves and where (moves.bookings, R14), and
// after the hold who was moved (the hold's moved list); staffGrid.js has both.
// The booking sheet's five editors (bookings Manage) save through the routes
// the office's booking drawer uses. The Time editor names the limits a change
// goes past (GET /bookings/limits with booking_id), the Table editor the
// picker's lines; each editor but Notes has the tick that emails the guest
// the new details (notify, on the last call), and a new email the tick that
// sends the confirmation there (send_confirmation). Each editor keeps the
// booking's updated_at from when it opened: a change saved elsewhere since
// shows "Changed on another device" with Load the latest (R15).
//   PATCH /bookings/:id/guest           name, phone, email (blank is none), covers, guest's notes
//   PATCH /bookings/:id/move            a new day and time, on the booking's table
//   PATCH /bookings/:id/duration        Ends: a new end (after the start; past midnight is the next day)
//   PATCH /bookings/:id/relocate        one table (moves who is in the way, as a drag); each
//                                       pick first runs it with dry_run, to show who would move
//   PATCH /bookings/:id/tables          tables joined, or Unallocated
//   PATCH /bookings/:id/notes           staff notes (no email)
// The tables are TablePicker.jsx's, its busy marks from the day before, the
// day and the day after (a booking past midnight marks both days).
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
import { statusChoices } from '@/components/bookings/statuses'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { venueToday, venueDay, venueTime, venueClock, venueInstantIso } from '@/components/bookings/venueTime'
import { useLimits, LimitsBox, EmailTick } from '@/components/bookings/LimitsBox'
import { pickerLines } from '@/components/bookings/pickerLines'
import TablePicker, { UNALLOCATED, useNearbyBookings, busyTables, togglePicked } from '@/components/bookings/TablePicker'
import { staffTimes, movesText, movedText } from '@/components/bookings/staffGrid'
import { WalkInChip } from '@/components/bookings/walkIn'
import DepositRequestPanel, { DepositChip } from '@/components/bookings/DepositRequestPanel'
import { canEmailGuest, isNewEmail } from '@shared/bookingEmail.js'
import { addDays as addDay } from '@shared/localInfo.js'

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

/** A venue's combinations with their members (the office New booking's query). */
export function useVenueCombinations(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['combinations', venueId], queryFn: () => api.get(`/venues/${venueId}/combinations`), enabled: !!venueId })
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

// When a booking row was last changed (its updated_at as a number; 0 when unknown).
const changedAt = b => Date.parse(b?.updated_at ?? '') || 0

// The sheet's editors, one open at a time (bookings Manage).
const EDITORS = [['guest', 'Guest'], ['time', 'Time'], ['ends', 'Ends'], ['table', 'Table'], ['notes', 'Notes']]

/**
 * A booking's sheet: its details and status buttons and, with bookings
 * Manage, an Edit row whose five editors save through the drawer's routes.
 * `day` is the page's day; when a time save takes the booking to another
 * venue day, `onDay(that day)` lets the page follow it (the sheet stays open).
 */
export function BookingSheet({ booking: initial, bookings, day, onDay, onClose }) {
  const api = useApi()
  const [editing, setEditing] = useState(null)   // null | 'guest' | 'time' | 'ends' | 'table' | 'notes'
  // The open booking follows the day's list, so a change shows straight away.
  // What this phone's editors saved shows over it until the list catches up
  // (the later updated_at wins), and over the booking the sheet was opened
  // with while the list of a day it was just moved to loads. A booking that
  // is not in the day's loaded list (moved to another day on another device)
  // is read by its id, so an open editor still learns of the change (R15).
  const [saved, setSaved] = useState(null)
  const listRow = bookings?.find(b => b.id === initial.id) ?? null
  const gone = Array.isArray(bookings) && !listRow
  const { data: oneRow } = useQuery({
    queryKey: ['bookings', initial.venue_id, 'one', initial.id],
    queryFn: () => api.get(`/bookings/${initial.id}`),
    enabled: gone,
  })
  const base = listRow ?? (gone && oneRow ? oneRow : initial)
  const booking = saved && changedAt(saved) > changedAt(base) ? { ...base, ...saved } : base
  const { canManage } = usePermission('bookings')
  const { data: rules } = useBookingRules(booking.venue_id)
  const { data: tables } = useVenueTables(booking.venue_id)
  const setStatus = useSetStatus()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const [moved, setMoved] = useState([])         // bookings the last table save moved (/relocate's displaced)
  // The booking as the open editor was seeded (its updated_at), and a count
  // that seeds it again from the booking as it is now (Load the latest).
  const [openedAt, setOpenedAt] = useState(null)
  const [seeded, setSeeded] = useState(0)
  const stale = !!editing && !!openedAt && !!booking.updated_at && changedAt(booking) !== Date.parse(openedAt)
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
  function open(key) { setMoved([]); setAsking(null); setOpenedAt(booking.updated_at ?? null); setEditing(key) }
  function loadLatest() { setOpenedAt(booking.updated_at ?? null); setSeeded(n => n + 1) }
  // After an editor saves: every list of the venue's days refreshes (the
  // phone's and the office's), the editor closes unless told not to, and the
  // page goes to the booking's new day when a time save moved it there.
  function afterSave(row, { close = true, displaced } = {}) {
    qc.invalidateQueries({ queryKey: ['bookings', booking.venue_id] })
    if (row) setSaved(s => ({ ...s, ...row }))
    if (displaced) setMoved(displaced)
    if (close) setEditing(null)
    else if (row?.updated_at) setOpenedAt(row.updated_at)   // this editor's own save is not another device's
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
  const ek = editing + ':' + seeded   // a new key seeds the editor again
  // A tap on the dark area closes the sheet, except while an editor is open:
  // then it only puts the keyboard away, so typed changes are never thrown
  // away without Save or Cancel.
  function tapOutside(e) {
    if (e.target !== e.currentTarget) return
    if (editing) { document.activeElement?.blur?.(); return }
    onClose()
  }
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40" role="dialog" aria-modal="true" aria-label={booking.guest_name}
      onClick={tapOutside} data-testid="mbk-sheet">
      <div className="w-full max-w-lg bg-background rounded-t-2xl shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-center gap-2 px-4 py-3 border-b">
          <div className="flex-1 min-w-0">
            <h2 className="text-base font-semibold flex items-center gap-2 min-w-0" data-testid="mbk-sheet-name">
              <span className="truncate">{booking.guest_name}</span>
              <WalkInChip booking={booking} />
              <DepositChip booking={booking} />
            </h2>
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

          {stale && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2 text-sm" data-testid="mbk-changed">
              <span className="flex-1 min-w-[10rem]">Changed on another device</span>
              <button type="button" onClick={loadLatest} data-testid="mbk-load-latest"
                className="min-h-[48px] px-3 rounded-lg border border-amber-400 bg-background text-sm font-medium touch-manipulation">
                Load the latest
              </button>
            </div>
          )}
          {editing === 'guest' && <GuestEditor key={ek} {...editorProps} />}
          {editing === 'time' && <TimeEditor key={ek} {...editorProps} tables={tables} />}
          {editing === 'ends' && <EndsEditor key={ek} {...editorProps} />}
          {editing === 'table' && <TableEditor key={ek} {...editorProps} tables={tables} />}
          {editing === 'notes' && <NotesEditor key={ek} {...editorProps} />}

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
                <p className="text-sm text-muted-foreground" data-testid="mbk-deposit">
                  {booking.payment_kind === 'no_show' ? 'No-show fee' : booking.payment_kind === 'late_cancel' ? 'Late cancel fee' : 'Deposit'}{' '}
                  {(Number(booking.payment_amount) || 0).toFixed(2)} {booking.payment_currency?.toUpperCase()} ({booking.payment_status})
                </p>
              )}
              {/* A pay link, a card hold, the no-show fee (bookings wave 4). */}
              {(booking.deposit_request || (!booking.payment_id && !['cancelled', 'no_show', 'checked_out'].includes(booking.status))) && (
                <DepositRequestPanel booking={booking} tz={tz} onUpdated={() => qc.invalidateQueries({ queryKey: ['bookings', booking.venue_id] })} />
              )}
              {canManage ? (
                booking.status === 'cancelled' ? (
                  <p className="text-sm text-muted-foreground" data-testid="mbk-edit-closed">Cancelled bookings can't be changed</p>
                ) : (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">Edit</p>
                    <div className="grid grid-cols-5 gap-1.5" data-testid="mbk-edit">
                      {EDITORS.map(([key, label]) => (
                        <button key={key} type="button" onClick={() => open(key)} data-edit={key}
                          className="min-h-[48px] rounded-lg border bg-background text-sm font-medium px-0.5 touch-manipulation active:bg-muted">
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
function EditorFrame({ title, children, saveLabel = 'Save', canSave = true, pending, problem, onSave, onCancel, testid, above = null }) {
  return (
    <section className="space-y-3" data-testid={testid}>
      <h3 className="text-sm font-semibold">{title}</h3>
      {children}
      {above}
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

/**
 * Name, phone, email (blank is no email) and the guest's own notes, to PATCH
 * /bookings/:id/guest. A new email on a booking still ahead offers to send
 * the confirmation there (on by default, send_confirmation); otherwise a
 * changed name, phone or email offers the tick that emails the guest the new
 * details (off by default, notify). The notes alone send no email (the
 * server's modification goes only when a watched field changed), so a
 * change to the notes alone offers no tick.
 */
function GuestEditor({ booking, onSaved, onCancel }) {
  const api = useApi()
  const [seed] = useState(() => ({ name: booking.guest_name ?? '', phone: booking.guest_phone ?? '', email: booking.guest_email ?? '', notes: booking.guest_notes ?? '' }))
  const [f, setF] = useState(seed)
  const [confirmNew, setConfirmNew] = useState(true)
  const [notify, setNotify] = useState(false)
  const { pending, problem, run } = useEditorSave()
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
    <EditorFrame title="Guest" testid="mbk-edit-guest" canSave={!!f.name.trim() && !emailBad} pending={pending} problem={problem} onSave={save} onCancel={onCancel}>
      <Input label="Name" value={f.name} onChange={v => setF(x => ({ ...x, name: v }))} maxLength={200} autoComplete="off" testid="mbk-edit-name" />
      <Input label="Phone" type="tel" inputMode="tel" value={f.phone} onChange={v => setF(x => ({ ...x, phone: v }))} maxLength={30} testid="mbk-edit-phone" />
      <Input label="Email (leave blank for no email)" type="email" inputMode="email" value={f.email} onChange={v => setF(x => ({ ...x, email: v }))} maxLength={254} testid="mbk-edit-email"
        error={emailBad ? 'That email doesn\'t look right' : null} />
      {offerConfirm && (
        <EmailTick on={confirmNew} onChange={setConfirmNew} label="Send the booking confirmation to the new address" testid="mbk-edit-confirm-tick" />
      )}
      <label className="block">
        <span className="text-xs font-medium text-muted-foreground">Guest's notes: allergies, occasion, high chair</span>
        <textarea value={f.notes} onChange={e => setF(x => ({ ...x, notes: e.target.value }))} rows={3} maxLength={1000} data-testid="mbk-edit-guest-notes"
          className="mt-1 w-full rounded-lg border px-3 py-2 text-base bg-background" />
      </label>
      {offerNotify && <EmailTick on={notify} onChange={setNotify} email={email || seed.email} testid="mbk-edit-notify" />}
    </EditorFrame>
  )
}

/**
 * Day, time and covers. A new day or time moves the booking on its table
 * (PATCH /move, as the drawer: any time, its length kept), with new covers
 * in the same request, so the two are saved together or not at all; new
 * covers alone go to PATCH /guest. When the table is taken then, nothing is
 * changed.
 * The limits the change goes past are named first (GET /bookings/limits for
 * this booking); the tick emails the guest the new details (notify, sent on
 * the last call only, so one email carries the whole change).
 */
function TimeEditor({ booking, tz, tables, onSaved, onCancel }) {
  const api = useApi()
  const [seed] = useState(() => ({ ...venueClock(booking.starts_at, tz), covers: booking.covers }))
  const [day, setDay] = useState(seed.date)
  const [time, setTime] = useState(seed.time)
  const [covers, setCovers] = useState(seed.covers)
  const [notify, setNotify] = useState(true)
  const { pending, problem, run } = useEditorSave()
  const valid = /^\d{4}-\d{2}-\d{2}$/.test(day) && /^\d{2}:\d{2}/.test(time)
  const moveIt = valid && (day !== seed.date || time.slice(0, 5) !== seed.time)
  const coversIt = covers !== seed.covers
  const limits = useLimits({ venueId: booking.venue_id, date: day, time, covers, bookingId: booking.id, enabled: valid && (moveIt || coversIt) })
  const startIso = valid ? venueInstantIso(day, time, tz) : booking.starts_at
  const offerNotify = (moveIt || coversIt) && canEmailGuest(booking, { startsAt: startIso })
  // The table's (or combination's) seats, as the drawer warns.
  const max = booking.combination_max_covers ?? booking.table_max_covers ?? null
  const several = tableIdsOf(booking).length > 1
  function save() {
    if (!moveIt && !coversIt) { onCancel(); return }
    const tell = offerNotify && notify ? { notify: true } : {}
    run(async () => {
      let row
      if (moveIt) {
        try {
          row = await api.patch(`/bookings/${booking.id}/move`, {
            table_id: booking.table_id, starts_at: startIso, ...(coversIt ? { covers } : {}), ...tell,
          })
        } catch (e) {
          if (e.status === 409) throw new Error('That table is taken then')
          throw e
        }
      } else {
        row = await api.patch(`/bookings/${booking.id}/guest`, { covers, ...tell })
      }
      onSaved(row)
    })
  }
  return (
    <EditorFrame title="Time and covers" testid="mbk-edit-time" canSave={valid && !limits.loading} pending={pending} problem={problem} onSave={save} onCancel={onCancel}
      saveLabel={limits.lines.length ? 'Save past the limits' : 'Save'}
      above={<>
        {offerNotify && <EmailTick on={notify} onChange={setNotify} email={booking.guest_email} testid="mbk-edit-notify" />}
        <LimitsBox lines={limits.lines} testid="mbk-edit-limits" onRetry={limits.failed ? limits.retry : undefined} />
      </>}>
      <div className="grid grid-cols-2 gap-2">
        {/* The day as a button over an invisible date input: a tap opens the phone's own picker. */}
        <label className="relative h-12 flex items-center justify-center gap-1.5 rounded-lg border bg-background text-sm font-medium touch-manipulation">
          <CalendarDays className="w-4 h-4 shrink-0 text-muted-foreground" />
          <span className="truncate" data-testid="mbk-edit-day">{valid ? format(parseISO(day), 'EEE d MMM') : 'Pick a day'}</span>
          <input type="date" value={day} onChange={e => e.target.value && setDay(e.target.value)} onClick={openPicker}
            aria-label="Day" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
        </label>
        <input type="time" step={60} value={time} onChange={e => setTime(e.target.value)} aria-label="Time" data-testid="mbk-edit-clock"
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
 * The end time on the venue's clock, to PATCH /bookings/:id/duration. An end
 * at or before the start's time is the next day (a booking past midnight).
 * The end is no guest limit, so no lines (edge 4); the tick emails the guest
 * the new details (notify, on by default, R6). A table taken then is 409.
 * Sent only when the time typed differs from the one the editor opened with
 * (R15), so a change made on another device since is never sent back.
 */
function EndsEditor({ booking, tz, onSaved, onCancel }) {
  const api = useApi()
  const start = venueClock(booking.starts_at, tz)
  const [seed] = useState(() => venueTime(booking.ends_at, tz))
  const [time, setTime] = useState(seed)
  const [notify, setNotify] = useState(true)
  const { pending, problem, run } = useEditorSave()
  const valid = /^\d{2}:\d{2}/.test(time)
  const hm = valid ? time.slice(0, 5) : ''
  const nextDay = valid && hm <= start.time
  const endIso = valid ? venueInstantIso(nextDay ? addDay(start.date, 1) : start.date, hm, tz) : null
  const changed = !!endIso && hm !== seed
  const mins = endIso ? Math.round((Date.parse(endIso) - Date.parse(booking.starts_at)) / 60_000) : 0
  const length = mins >= 60 ? `${Math.floor(mins / 60)} h${mins % 60 ? ' ' + (mins % 60) + ' min' : ''}` : `${mins} min`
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
        <input type="time" step={60} value={time} onChange={e => setTime(e.target.value)} aria-label="Ends at" data-testid="mbk-edit-end"
          className="h-12 w-full min-w-0 rounded-lg border px-3 text-base bg-background touch-manipulation" />
      </div>
      {valid && (
        <p className="text-sm" data-testid="mbk-edit-length">
          {length}{nextDay ? ', ending the next day' : ''}
        </p>
      )}
    </EditorFrame>
  )
}

/**
 * The venue's tables (TablePicker.jsx), the booking's own picked and each
 * busy one marked with who has it then (the day before, the day and the day
 * after). One table goes to PATCH /relocate (who is in the way is moved, as
 * a drag on the timeline, and listed on the sheet after); each pick of one
 * table runs it first with dry_run, and the box says who would move, and
 * where the booking goes when the table is too small for it alone, before
 * Save; Save sends the box's list (expect_displaced), so it moves only those
 * or is refused (409) and the box is checked again. Two or more are joined with PATCH /tables; Unallocated goes to PATCH
 * /tables too.
 */
function TableEditor({ booking, tz, tables = [], onSaved, onCancel }) {
  const api = useApi()
  const { data: combinations = [] } = useVenueCombinations(booking.venue_id)
  const [notify, setNotify] = useState(false)
  const unalloc = tables.find(t => t.is_unallocated)
  const [seed] = useState(() => tableIdsOf(booking))
  const [picked, setPicked] = useState(() => new Set(seed))
  const { pending, problem, run } = useEditorSave()
  // Who has each table while this booking is on, this one left out.
  const near = useNearbyBookings(booking.venue_id, venueDay(booking.starts_at, tz))
  const busy = useMemo(() => busyTables(near.bookings, booking.starts_at, booking.ends_at, booking.id),
    [near.bookings, booking.id, booking.starts_at, booking.ends_at])
  const ids = [...picked]
  const toUnalloc = !!unalloc && ids.length === 1 && ids[0] === unalloc.id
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
        onSaved(await api.patch(`/bookings/${booking.id}/tables`, { table_ids: ids, ...tell }))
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
  return (
    <EditorFrame title="Table" testid="mbk-edit-table" saveLabel={lines.length ? 'Save past the limits' : ids.length > 1 ? 'Join tables' : 'Save'} canSave={ids.length > 0}
      pending={pending} problem={problem} onSave={save} onCancel={onCancel}
      above={<>
        {oneTable && (
          <div className="rounded-lg border px-3 py-2 text-sm" data-testid="mbk-dry-run">
            {dry.isLoading ? <span className="text-muted-foreground">Checking who is in the way…</span>
              : dry.error ? <span className="text-red-700">{dry.error.message}</span>
              : (
                <div className="space-y-0.5">
                  {goesTo && <p className="font-medium" data-testid="mbk-dry-goes">Goes to {goesTo}</p>}
                  {moves.length ? (
                    <div className="space-y-0.5 text-amber-900">
                      <p className="font-medium">Saving moves:</p>
                      {moves.map(d => <p key={d.id}>{d.guest_name} ({d.covers}) {d.from} to {d.to}</p>)}
                    </div>
                  ) : <p className="text-muted-foreground">No one else moves.</p>}
                </div>
              )}
          </div>
        )}
        {offerNotify && <EmailTick on={notify} onChange={setNotify} email={booking.guest_email} testid="mbk-edit-notify" />}
        <LimitsBox lines={lines} testid="mbk-edit-limits" />
      </>}>
      {!tables.length && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
      <TablePicker tables={tables} picked={picked} busy={busy} tz={tz} unallocatedId={unalloc?.id ?? null}
        onTap={t => setPicked(p => togglePicked(p, t.id, unalloc?.id ?? null))} />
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

// New booking's three ways to book.
const NEW_MODES = [['times', 'Free times'], ['table', 'Choose a table'], ['walkin', 'Walk-in']]

/** Minutes past midnight on the venue's clock now. */
function venueMinutesNow(tz) {
  const [h, m] = venueTime(new Date(), tz).split(':').map(Number)
  return h * 60 + m
}
const hhmm = mins => String(Math.floor(mins / 60)).padStart(2, '0') + ':' + String(mins % 60).padStart(2, '0')
/** The next quarter hour on the venue's clock ('' past the last one of the day). */
function nextQuarter(tz) {
  const q = (Math.floor(venueMinutesNow(tz) / 15) + 1) * 15
  return q < 24 * 60 ? hhmm(q) : ''
}
/**
 * A walk-in's moment: the venue's day and its clock rounded down to 5
 * minutes, both read from the same instant (so a sheet open over midnight
 * never pairs the new day with the old time).
 */
function walkInNow(tz) {
  const c = venueClock(new Date(), tz)
  const [h, m] = c.time.split(':').map(Number)
  return { day: c.date, time: hhmm(Math.floor((h * 60 + m) / 5) * 5) }
}

/**
 * The phone's New booking, full screen, three ways (bookings Manage). Staff
 * go past the guest limits: any party size (1 to 99), any day (no minimum),
 * any minute; what a choice goes past is named in the amber box before Book,
 * which then reads Book past the limits (BK2 R1).
 * - Free times: the times with a place for the covers (GET /bookings/slots,
 *   the staff grid), from now on today: plain chips inside every limit,
 *   amber chips with a "!" past one (their row's limits fill the box).
 *   Picking one holds its table (POST /bookings/holds, as the office does)
 *   so it can't go while the guest is typed; Book confirms the hold
 *   (POST /bookings); leaving lets it go. A time free only if others move
 *   names who moves and where (R14), asks twice, then holds with
 *   move_others: the bookings in the way are moved to other tables at once,
 *   as the widget's hold moves them, and stay moved if the hold is let go;
 *   the Guest card names who was moved (the hold's moved list).
 * - Choose a table: a day, a time and the tables (TablePicker.jsx, busy ones
 *   marked, asking twice; Unallocated too, which admin-override makes),
 *   booked through POST /bookings/admin-override ({ date, time }); the box
 *   holds GET /bookings/limits' lines and the picker's (pickerLines.js).
 * - Walk-in: now on the venue's clock and the tables (busy as of now, free
 *   ones first), seated at once (admin-override with walk_in: true, status
 *   seated, no email), as the office's Walk In; the server names a walk-in
 *   with no name Walk In. The box holds the walk-in's limits (walk_in=true)
 *   and the picker's lines.
 */
export function NewBookingSheet({ venues, venueId: startVenue, date: startDate, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [mode, setMode] = useState('times')
  const [venueId, setVenueId] = useState(startVenue)
  const venue = venues.find(v => v.id === venueId)
  const today = venueToday(venue?.timezone)
  const [date, setDate] = useState(startDate || today)
  const [covers, setCovers] = useState(2)
  const [slot, setSlot] = useState(null)
  const [hold, setHold] = useState(null)
  const holdRef = useRef(null)
  const [asking, setAsking] = useState(null)        // an amber time tapped once (its slot_time)
  const [moved, setMoved] = useState([])            // who the hold moved (its moved list)
  const [time, setTime] = useState('')              // Choose a table's time
  const [nowAt, setNowAt] = useState(null)          // Walk-in's { day, time }, kept to the venue's clock
  const [picked, setPicked] = useState(() => new Set())
  const [askTable, setAskTable] = useState(null)    // a busy table tapped once
  const [guest, setGuest] = useState({ name: '', phone: '', email: '', notes: '' })
  const [problem, setProblem] = useState(null)
  const { data: rules } = useBookingRules(venueId)
  // Any party size every way: one outside the venue's range is named in the box.
  const [lo, hi] = [1, 99]

  const slotsQ = useQuery({
    queryKey: ['staff-slots', venueId, date, covers],
    queryFn: () => api.get(`/bookings/slots?venue_id=${venueId}&date=${date}&covers=${covers}`),
    enabled: mode === 'times' && !!venueId && !!date,
  })
  // The staff grid: a place is a table or a combination free then; a row's
  // limits are what booking it goes past. Today starts at the time running now.
  const grid = staffTimes(slotsQ.data?.slots, { date, today })
  const slots = grid.shown
  const times = grid.withPlace
  const movable = grid.movable
  const askSlot = asking ? movable.find(s => s.slot_time === asking) : null
  // Times are the venue's clock (venueTime.js), whatever the phone's zone is.
  const tz = venue?.timezone ?? slotsQ.data?.timezone
  const { data: tables = [] } = useVenueTables(venueId)
  const { data: combinations = [] } = useVenueCombinations(venueId)
  const heldAt = hold && !hold.combination_id ? tables.find(t => t.id === hold.table_id)?.label : null

  // Walk-in's "Now" follows the venue's clock while the sheet is open (every
  // 30 seconds, as the phone timeline's now line, and when the phone wakes),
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
  const tableDay = mode === 'walkin' ? (nowAt?.day ?? today) : date
  const near = useNearbyBookings(mode !== 'times' ? venueId : null, tableDay)
  const timeOk = /^\d{2}:\d{2}/.test(time)
  const at = mode === 'table' ? (timeOk ? time.slice(0, 5) : '') : mode === 'walkin' ? (nowAt?.time ?? '') : ''
  const startIso = at ? venueInstantIso(tableDay, at, tz) : null
  const endIso = startIso ? new Date(Date.parse(startIso) + (rules?.slot_duration_mins ?? 90) * 60_000).toISOString() : null
  const busy = useMemo(() => busyTables(near.bookings, startIso, endIso), [near.bookings, startIso, endIso])
  // Choose a table offers Unallocated (admin-override makes the table).
  const unallocId = mode === 'table' ? UNALLOCATED : null
  const askT = askTable ? tables.find(t => t.id === askTable) : null
  const askB = askTable ? busy.get(askTable) : null
  // What the choice goes past (R1): a time's row's limits, else the server's
  // lines for the day, time and covers with the picker's (R5).
  const limitsQ = useLimits({ venueId, date: tableDay, time: at, covers, walkIn: mode === 'walkin', enabled: mode !== 'times' && !!at })
  const chosenSlot = slot ?? askSlot
  const lines = mode === 'times'
    ? (chosenSlot?.limits ?? []).map(l => l.text)
    : [...limitsQ.lines, ...pickerLines([...picked], covers, tables, combinations)]

  // Let a hold go: on a new time, a change of day, covers or way, and on leaving.
  function letGo() {
    const h = holdRef.current
    holdRef.current = null
    setHold(null)
    setMoved([])
    if (h) api.delete(`/bookings/holds/${h.id}`).catch(() => {})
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

  const holdIt = useMutation({
    mutationFn: s => api.post('/bookings/holds', {
      venue_id: venueId,
      ...(s.moves ? { combination_id: s.moves.combination_id, move_others: true }
        : s.table_id ? { table_id: s.table_id } : { combination_id: s.combination_id }),
      starts_at: s.slot_time, covers, guest_name: 'TBC',
    }),
    onSuccess: h => {
      holdRef.current = h
      setHold(h)
      // The hold names who it moved: no one when the time had come free
      // since it was listed, and then nothing is said about moves.
      if (h.moved?.length) {
        setMoved(h.moved)
        qc.invalidateQueries({ queryKey: ['bookings', venueId] })
      }
    },
    onError: e => { setSlot(null); setProblem(e.message); slotsQ.refetch() },
  })
  // A free time holds at once; a time free only if others move asks first.
  function pick(s) {
    if (slot?.slot_time === s.slot_time) return
    if (s.moves && asking !== s.slot_time) { setAsking(s.slot_time); setProblem(null); return }
    setAsking(null); letGo(); setProblem(null); setSlot(s); holdIt.mutate(s)
  }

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

  function booked(b) {
    holdRef.current = null
    qc.invalidateQueries({ queryKey: ['bookings', b.venue_id] })
    onCreated?.(b, venueDay(b.starts_at, tz), venueId)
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
    onSuccess: booked,
    onError: e => setProblem(e.message),
  })
  // Choose a table and Walk-in: Manual allocation, as the office's.
  const place = useMutation({
    mutationFn: body => api.post('/bookings/admin-override', body),
    onSuccess: booked,
    onError: e => setProblem(e.message),
  })
  const email = guest.email.trim()
  const emailBad = email && !EMAIL_RE.test(email)
  const name = guest.name.trim()

  let ready, label, go
  if (mode === 'times') {
    ready = hold && name && !emailBad && !book.isPending
    label = book.isPending ? 'Booking…' : !slot ? 'Pick a time' : !name ? 'Add the guest\'s name'
      : lines.length ? 'Book past the limits' : `Book ${covers} at ${venueTime(slot.slot_time, tz)}`
    go = () => book.mutate()
  } else if (mode === 'table') {
    ready = at && picked.size > 0 && name && !emailBad && !place.isPending && !limitsQ.loading
    label = place.isPending ? 'Booking…' : !at ? 'Pick a time' : !picked.size ? 'Pick a table' : !name ? 'Add the guest\'s name'
      : lines.length ? 'Book past the limits' : `Book ${covers} at ${at}`
    go = () => place.mutate({
      venue_id: venueId, date, time: at, covers, table_ids: picked.has(UNALLOCATED) ? [] : [...picked],
      guest_name: name, guest_email: email || null, guest_phone: guest.phone.trim() || null, guest_notes: guest.notes.trim() || null,
    })
  } else {
    ready = at && picked.size > 0 && !place.isPending && !limitsQ.loading
    label = place.isPending ? 'Seating…' : !picked.size ? 'Pick a table' : lines.length ? 'Book past the limits' : 'Seat now'
    // Seat now is now: the moment is read again at the tap (day and time
    // together), and the Now line shows what was sent.
    go = () => {
      const n = walkInNow(tz)
      setNowAt(n)
      place.mutate({
        venue_id: venueId, date: n.day, time: n.time, covers, table_ids: [...picked], walk_in: true,
        guest_name: name || undefined, guest_email: null, guest_phone: guest.phone.trim() || null, status: 'seated',
      })
    }
  }

  const dayButton = (
    <label className="relative flex items-center gap-2 h-12 px-3 rounded-lg border bg-background text-sm font-medium touch-manipulation min-w-0">
      <CalendarDays className="w-4 h-4 shrink-0 text-muted-foreground" />
      <span className="flex-1 truncate" data-testid="mbk-new-date">
        {date === today ? 'Today, ' : ''}{format(parseISO(date), mode === 'times' ? 'EEEE d MMMM' : 'EEE d MMM')}
      </span>
      {mode === 'times' && <span className="text-xs text-primary">Change</span>}
      <input type="date" value={date} onClick={openPicker} aria-label="Day"
        onChange={e => e.target.value && change(() => { setDate(e.target.value); clearTables() })}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
    </label>
  )

  return (
    <div className="fixed inset-0 z-50 bg-page flex flex-col" role="dialog" aria-modal="true" aria-label="New booking" data-testid="mbk-new-sheet">
      <div className="flex items-center gap-2 px-2 h-14 border-b bg-background shrink-0" style={{ paddingTop: 'env(safe-area-inset-top)' }}>
        <button type="button" onClick={onClose} className="h-12 px-3 rounded-lg text-sm touch-manipulation hover:bg-muted">Cancel</button>
        <h2 className="flex-1 text-center text-base font-semibold">New booking</h2>
        <span className="w-[72px]" />
      </div>
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        <div className="grid grid-cols-3 gap-1 rounded-xl border bg-background p-1" data-testid="mbk-modes">
          {NEW_MODES.map(([key, text]) => (
            <button key={key} type="button" onClick={() => switchMode(key)} aria-pressed={mode === key} data-mode={key}
              className={cn('min-h-[48px] rounded-lg px-1 text-sm font-medium leading-tight touch-manipulation',
                mode === key ? 'bg-primary text-primary-foreground' : 'bg-background')}>
              {text}
            </button>
          ))}
        </div>

        <section className="border rounded-xl bg-background p-3 space-y-3">
          {venues.length > 1 && (
            <select value={venueId} onChange={e => change(() => { setVenueId(e.target.value); clearTables() })} aria-label="Restaurant" data-testid="mbk-new-venue"
              className="w-full border rounded-lg px-3 min-h-[48px] text-sm bg-background touch-manipulation">
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          )}
          {mode === 'times' && dayButton}
          {mode === 'table' && (
            <div className="grid grid-cols-2 gap-2">
              {dayButton}
              <input type="time" step={60} value={time} onChange={e => { setTime(e.target.value); clearTables() }} aria-label="Time" data-testid="mbk-new-time"
                className="h-12 w-full min-w-0 rounded-lg border px-3 text-base bg-background touch-manipulation" />
            </div>
          )}
          {mode === 'walkin' && (
            <p className="h-12 flex items-center px-3 rounded-lg bg-muted/50 text-sm font-semibold" data-testid="mbk-now">Now {nowAt?.time}</p>
          )}
          <div className="flex items-center gap-3">
            <span className="text-sm font-medium flex-1">Covers</span>
            <button type="button" aria-label="Fewer covers" disabled={covers <= lo} onClick={() => change(() => setCovers(c => Math.max(lo, c - 1)))}
              className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Minus className="w-5 h-5" /></button>
            <span className="w-10 text-center text-xl font-semibold tabular-nums" data-testid="mbk-covers">{covers}</span>
            <button type="button" aria-label="More covers" disabled={covers >= hi} onClick={() => change(() => setCovers(c => Math.min(hi, c + 1)))}
              className="w-12 h-12 rounded-lg border flex items-center justify-center touch-manipulation disabled:opacity-40"><Plus className="w-5 h-5" /></button>
          </div>
        </section>

        {mode === 'times' && (
          <section className="border rounded-xl bg-background p-3 space-y-2">
            <h3 className="text-sm font-semibold">Time</h3>
            {slotsQ.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
            {slotsQ.error && <p className="text-sm text-red-700">{slotsQ.error.message}</p>}
            {slotsQ.data && !times.length && !movable.length && (
              <p className="text-sm text-muted-foreground" data-testid="mbk-no-times">
                {/* Closed (no times at all), every time today already begun, or times with no table free. */}
                {!slotsQ.data.slots.length ? 'Closed on this day in the schedule: use Choose a table.'
                  : !slots.length ? 'The booking times today have passed: use Choose a table.'
                  : `No table free for ${covers} on this day.`}
              </p>
            )}
            <div className="grid grid-cols-4 gap-2" data-testid="mbk-times">
              {times.map(s => {
                const on = slot?.slot_time === s.slot_time
                const past = s.limits?.length > 0
                return (
                  <button key={s.slot_time} type="button" onClick={() => pick(s)} aria-pressed={on} data-time={venueTime(s.slot_time, tz)}
                    data-limits={past ? '1' : undefined} aria-label={past ? venueTime(s.slot_time, tz) + ', past the usual limits' : undefined}
                    className={cn('relative min-h-[48px] rounded-lg border text-sm font-medium tabular-nums touch-manipulation',
                      on ? (past ? 'bg-amber-500 text-white border-amber-500' : 'bg-primary text-primary-foreground border-primary')
                        : past ? 'border-amber-400 text-amber-800 bg-background' : 'bg-background')}>
                    {venueTime(s.slot_time, tz)}
                    {past && <span className="absolute top-0.5 right-1 text-[10px] font-bold leading-none" aria-hidden="true">!</span>}
                  </button>
                )
              })}
            </div>
            {movable.length > 0 && (
              <>
                <h4 className="text-xs font-semibold text-amber-800 pt-1">Free if others move</h4>
                <div className="space-y-2" data-testid="mbk-moves">
                  {movable.map(s => {
                    const on = slot?.slot_time === s.slot_time || asking === s.slot_time
                    return (
                      <button key={s.slot_time} type="button" onClick={() => pick(s)} aria-pressed={slot?.slot_time === s.slot_time} data-time={venueTime(s.slot_time, tz)}
                        className={cn('w-full min-h-[48px] rounded-lg border px-3 py-1.5 text-left text-sm touch-manipulation flex items-center gap-3',
                          on ? 'bg-amber-500 text-white border-amber-500' : 'border-amber-300 bg-amber-50 text-amber-900')}>
                        <span className="font-semibold tabular-nums shrink-0">{venueTime(s.slot_time, tz)}</span>
                        <span className="text-xs leading-snug min-w-0">Free if others move: {movesText(s.moves)}</span>
                      </button>
                    )
                  })}
                </div>
                {askSlot && (
                  <div className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 space-y-2" data-testid="mbk-moves-ask">
                    <p className="text-sm text-amber-900">To free {venueTime(askSlot.slot_time, tz)}, these bookings move to other tables now: {movesText(askSlot.moves)}.</p>
                    <button type="button" onClick={() => pick(askSlot)} data-testid="mbk-moves-go"
                      className="w-full min-h-[48px] rounded-lg bg-amber-500 text-white text-sm font-semibold touch-manipulation">
                      Tap again to move them and hold it
                    </button>
                  </div>
                )}
              </>
            )}
            <LimitsBox lines={lines} testid="mbk-limits" />
            {holdIt.isPending && <p className="text-xs text-muted-foreground">Holding the table…</p>}
            {hold && slot && (
              <p className="text-xs text-muted-foreground" data-testid="mbk-held">
                {venueTime(slot.slot_time, tz)} held for a few minutes while you add the guest: {heldAt ? 'table ' + heldAt : 'tables chosen for you'}.
              </p>
            )}
          </section>
        )}

        {mode !== 'times' && (
          <section className="border rounded-xl bg-background p-3 space-y-2" data-testid="mbk-tables">
            <h3 className="text-sm font-semibold">Tables</h3>
            {!tables.length && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
            {mode === 'table' && !at && <p className="text-xs text-muted-foreground">Pick a time to see which tables are busy then.</p>}
            {near.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
            {near.error && <p className="text-sm text-red-700">{near.error.message}</p>}
            {!near.isLoading && (
              <TablePicker tables={tables} picked={picked} busy={busy} tz={tz} ask={askTable} onTap={tapTable}
                unallocatedId={unallocId} freeFirst={mode === 'walkin'} testid="mbk-table-picker" />
            )}
            {askT && askB && (
              <p className="text-sm text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2" data-testid="mbk-table-ask">
                {askT.label} is busy at {at}: {askB.guest_name} ({askB.covers}). Tap again to {mode === 'walkin' ? 'seat them there' : 'book it'} anyway.
              </p>
            )}
          </section>
        )}

        <section className="border rounded-xl bg-background p-3 space-y-3">
          <h3 className="text-sm font-semibold">Guest</h3>
          {mode === 'times' && moved.length > 0 && hold && (
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="mbk-moved-note">
              {movedText(moved)}
            </p>
          )}
          {mode === 'walkin' ? (
            <Input label="Name (optional)" placeholder="Walk In" value={guest.name} onChange={v => setGuest(g => ({ ...g, name: v }))} maxLength={200} autoComplete="off" testid="mbk-name" />
          ) : (
            <Input label="Name" value={guest.name} onChange={v => setGuest(g => ({ ...g, name: v }))} maxLength={200} autoComplete="off" testid="mbk-name" />
          )}
          <Input label={mode === 'walkin' ? 'Phone (optional)' : 'Phone'} type="tel" inputMode="tel" value={guest.phone} onChange={v => setGuest(g => ({ ...g, phone: v }))}
            maxLength={mode === 'times' ? undefined : 30} testid="mbk-phone" />
          {mode !== 'walkin' && (
            <>
              <Input label="Email (optional)" type="email" inputMode="email" value={guest.email} onChange={v => setGuest(g => ({ ...g, email: v }))} maxLength={254} testid="mbk-email"
                error={emailBad ? 'That email doesn\'t look right' : null} />
              <label className="block">
                <span className="text-xs font-medium text-muted-foreground">Notes: allergies, occasion, high chair</span>
                <textarea value={guest.notes} onChange={e => setGuest(g => ({ ...g, notes: e.target.value }))} rows={3} maxLength={1000} data-testid="mbk-notes"
                  className="mt-1 w-full rounded-lg border px-3 py-2 text-base bg-background" />
              </label>
            </>
          )}
        </section>
      </div>
      <div className="shrink-0 p-3 bg-background border-t space-y-2" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
        {mode !== 'times' && (
          <div className="max-h-40 overflow-y-auto"><LimitsBox lines={lines} testid="mbk-limits" onRetry={limitsQ.failed ? limitsQ.retry : undefined} /></div>
        )}
        {problem && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" data-testid="mbk-problem">{problem}</p>}
        <button type="button" disabled={!ready} onClick={go} data-testid="mbk-book"
          className="w-full min-h-[52px] rounded-lg bg-primary text-primary-foreground text-base font-semibold touch-manipulation disabled:opacity-50">
          {label}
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
