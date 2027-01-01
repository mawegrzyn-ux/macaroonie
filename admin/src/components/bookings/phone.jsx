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

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO, addDays } from 'date-fns'
import { ChevronLeft, ChevronRight, CalendarDays, Loader2, Phone, Mail, TriangleAlert, X, Minus, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, STATUS_LABELS, STATUS_COLOURS, openPicker } from '@/lib/utils'
import { sharedDevice } from '@/lib/sharedDevice'
import { useRealtimeBookings } from '@/hooks/useRealtimeBookings'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { statusChoices } from '@/components/bookings/statuses'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { venueDay, venueTime } from '@/components/bookings/venueTime'
import { allergyIn, movedLine, tableText } from '@/components/bookings/bookingText'
import {
  useVenueTables, useFreshBooking, useEditing, GuestEditor, TimeEditor, EndsEditor, TableEditor, NotesEditor, NoteCard,
} from '@/components/bookings/editors'
import { LimitsBox } from '@/components/bookings/LimitsBox'
import TablePicker from '@/components/bookings/TablePicker'
import { useNewBooking, LEAST, MOST } from '@/components/bookings/useNewBooking'
import { movesText, movedText } from '@/components/bookings/staffGrid'
import { WalkInChip } from '@/components/bookings/walkIn'
import { GuestAnswerChip } from '@/components/bookings/guestAnswer'
import DepositRequestPanel, { DepositChip } from '@/components/bookings/DepositRequestPanel'

// Today at a venue moved to venueTime.js with the rest of the venue clock;
// kept here too for the pages and the badge that import it from this file,
// as are the words and the tables the office shares (bookingText.js, editors.jsx).
export { venueToday } from '@/components/bookings/venueTime'
export { allergyIn, tableText, useVenueTables }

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

export function StatusPill({ status, className }) {
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold whitespace-nowrap', STATUS_COLOURS[status], className)}>
      {STATUS_LABELS[status] ?? status}
    </span>
  )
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
  // The open booking follows the day's list, so a change shows straight away.
  // What this phone's editors saved shows over it until the list catches up
  // (the later updated_at wins), and over the booking the sheet was opened
  // with while the list of a day it was just moved to loads. A booking that
  // is not in the day's loaded list (moved to another day on another device)
  // is read by its id, so an open editor still learns of the change (R15).
  const listRow = bookings?.find(b => b.id === initial.id) ?? null
  const gone = Array.isArray(bookings) && !listRow
  const { data: oneRow } = useQuery({
    queryKey: ['bookings', initial.venue_id, 'one', initial.id],
    queryFn: () => api.get(`/bookings/${initial.id}`),
    enabled: gone,
  })
  const base = listRow ?? (gone && oneRow ? oneRow : initial)
  const [booking, keep] = useFreshBooking(base)
  // null | 'guest' | 'time' | 'ends' | 'table' | 'notes'
  const { editing, at: ek, open: openEditor, close: closeEditor, stale, loadLatest } = useEditing(booking)
  const { canManage } = usePermission('bookings')
  const { data: rules } = useBookingRules(booking.venue_id)
  const { data: tables } = useVenueTables(booking.venue_id)
  const setStatus = useSetStatus()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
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
  function open(key) { setMoved([]); setAsking(null); openEditor(key) }
  // After an editor saves: every list of the venue's days refreshes (the
  // phone's and the office's), the editor closes, and the page goes to the
  // booking's new day when a time save moved it there.
  function afterSave(row, { displaced } = {}) {
    qc.invalidateQueries({ queryKey: ['bookings', booking.venue_id] })
    keep(row)
    if (displaced) setMoved(displaced)
    closeEditor()
    const to = row?.starts_at ? venueDay(row.starts_at, tz) : null
    if (to && day && to !== day) onDay?.(to)
  }
  const editorProps = { booking, tz, onSaved: afterSave, onCancel: closeEditor }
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
              <GuestAnswerChip booking={booking} />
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
                  {moved.map(d => <p key={d.id}>{movedLine(d, tables, bookings)}</p>)}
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
              {booking.guest_notes && <NoteCard label="Guest's notes" text={booking.guest_notes} />}
              {booking.operator_notes && <NoteCard label="Staff notes" text={booking.operator_notes} testid="mbk-staff-notes" />}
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

function Fact({ label, value, testid }) {
  return (
    <div className="rounded-lg border px-2 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums truncate" data-testid={testid}>{value}</p>
    </div>
  )
}

// ── A new booking ─────────────────────────────────────────────

// New booking's three ways to book.
const NEW_MODES = [['times', 'Free times'], ['table', 'Choose a table'], ['walkin', 'Walk-in']]

/**
 * The phone's New booking, full screen, three ways (bookings Manage): free
 * times, a table you choose, a walk-in now. What each does, the hold and the
 * limits named before Book are useNewBooking.js's, shared with the office.
 */
export function NewBookingSheet({ venues, venueId: startVenue, date: startDate, onClose, onCreated }) {
  const {
    mode, switchMode, venueId, setVenueId, today, tz, date, setDate, covers, setCovers, change,
    slotsQ, grid, slot, asking, askSlot, pick, hold, holding, moved,
    time, setTime, at, nowAt, tables, near, busy, picked, askTable, tapTable, clearTables, unallocId,
    guest, setGuest, emailBad, limitsQ, lines, problem, missing, ready, saving, go,
  } = useNewBooking({ venues, venueId: startVenue, date: startDate, onBooked: onCreated })
  const { shown: slots, withPlace: times, movable } = grid
  const heldAt = hold && !hold.combination_id ? tables.find(t => t.id === hold.table_id)?.label : null
  const askT = askTable ? tables.find(t => t.id === askTable) : null
  const askB = askTable ? busy.get(askTable) : null
  const [lo, hi] = [LEAST, MOST]
  const label = saving ? (mode === 'walkin' ? 'Seating…' : 'Booking…')
    : missing ? { time: 'Pick a time', table: 'Pick a table', name: 'Add the guest\'s name' }[missing]
    : lines.length ? 'Book past the limits' : mode === 'walkin' ? 'Seat now'
    : `Book ${covers} at ${mode === 'times' ? venueTime(slot.slot_time, tz) : at}`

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
            {holding && <p className="text-xs text-muted-foreground">Holding the table…</p>}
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
