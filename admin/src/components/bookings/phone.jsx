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
import { statusChoices } from '@/components/bookings/statuses'
import { tableIdsOf } from '@/components/bookings/tableRuns'
import { venueToday, venueDay, venueTime } from '@/components/bookings/venueTime'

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

export function BookingSheet({ booking: initial, bookings, onClose }) {
  // The open booking follows the day's list, so a change shows straight away.
  const booking = bookings?.find(b => b.id === initial.id) ?? initial
  const { canManage } = usePermission('bookings')
  const { data: rules } = useBookingRules(booking.venue_id)
  const { data: tables } = useVenueTables(booking.venue_id)
  const setStatus = useSetStatus()
  const [asking, setAsking] = useState(null)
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
            <Fact label="Time" value={`${venueTime(booking.starts_at, tz)}–${venueTime(booking.ends_at, tz)}`} />
            <Fact label="Covers" value={booking.covers} />
            <Fact label={tableIdsOf(booking).length > 1 ? 'Tables' : 'Table'} value={tableText(booking, tables) || '–'} />
          </div>
          <div className="flex items-center gap-2"><span className="text-xs text-muted-foreground">Status</span><StatusPill status={booking.status} /></div>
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
          {booking.operator_notes && <Note label="Staff notes" text={booking.operator_notes} />}
          {booking.payment_amount != null && (
            <p className="text-sm text-muted-foreground">Deposit {(Number(booking.payment_amount) / 100).toFixed(2)} {booking.payment_currency?.toUpperCase()} ({booking.payment_status})</p>
          )}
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
        </div>
      </div>
    </div>
  )
}

function Fact({ label, value }) {
  return (
    <div className="rounded-lg border px-2 py-2 min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="text-sm font-semibold tabular-nums truncate">{value}</p>
    </div>
  )
}

function Note({ label, text }) {
  return (
    <div className="rounded-lg bg-muted/50 px-3 py-2">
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
  const emailBad = guest.email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email.trim())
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
