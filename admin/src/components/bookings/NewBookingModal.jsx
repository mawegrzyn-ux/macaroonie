// src/components/bookings/NewBookingModal.jsx
// Admin creates a booking on behalf of a guest.
// Flow: pick table + slot → fill guest details → confirm (bypasses payment for admin)
//
// Touch-optimised:
//  A1. Date rendered as a prominent button (overlay trick) — taps open OS date picker
//  A2. Covers buttons are 48px (finger-sized) with `touch-manipulation`
//  A3. Phone field uses type="tel" / inputMode="tel" for numeric keypad on tablets
//  A4. Covers in guest form: +/− stepper; tapping the value shows a custom numeric
//      keypad popup (touch devices only, inputMode="none" suppresses native keyboard)
//
// Every time here is the venue's clock (venues.timezone, venueTime.js), whatever
// the browser's zone is: the slot labels, the time the office Timeline's click
// hands in (prefillTime, an axis time), and the day and time typed in Manual
// allocation, which go to the API as { date, time } on that clock.
//
// Staff go past the guest limits (BK2 R1): the amber box (LimitsBox.jsx)
// names what the choice goes past before saving: on the slot step the chosen
// time's own limits (its staff grid row), on the guest step GET
// /bookings/limits (the held day and time, the guest step's covers) above
// Book, and in Manual allocation (its day, time and covers, with the
// picker's lines, pickerLines.js) above Walk In and Continue.
//
// The slot step is the staff grid (GET /bookings/slots, R12, the phone's
// New booking's too; staffGrid.js): any party size 1 to 99, and from the
// venue's now on for today, three groups: free times, times past the usual
// limits (amber), and Free if others move (who moves where, R14). Continue
// holds the time (POST /bookings/holds; move_others for a moves time, which
// moves those bookings at once, named on the guest step); Book confirms the
// hold (POST /bookings). A refused save shows the server's words under the
// buttons, and the times load again after a 409. Every Walk In sends
// walk_in: true (source walk_in, R13); the server names it Walk In.
//
// Walk In for a time that is not now asks first, in place of the buttons, on
// the slot step and in Manual allocation (walkInAsk.js).

import { useState, useEffect, useRef, useMemo } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { X, ChevronRight, Calendar, UserSearch, TriangleAlert } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, STATUS_LABELS, STATUS_COLOURS } from '@/lib/utils'
import { useFormFill, FilledMark, PepperMark, filledClass } from '@/components/forms/fill'
import { safeZone, venueTime, venueClock, venueToday } from '@/components/bookings/venueTime'
import { useLimits, LimitsBox } from '@/components/bookings/LimitsBox'
import { pickerLines } from '@/components/bookings/pickerLines'
import { staffTimes, hasPlace, movesText, movedText } from '@/components/bookings/staffGrid'
import { walkInAsk } from '@/components/bookings/walkInAsk'
import AskFirst from '@/components/bookings/AskFirst'
import { zonedInstant } from '@shared/localInfo.js'

// Statuses an operator can assign when creating a booking
const NEW_BOOKING_STATUSES = ['unconfirmed', 'confirmed', 'reconfirmed', 'arrived', 'seated']

// A walk-in's booking: seated, no guest details, walk_in (source walk_in,
// R13); with no name the server names it Walk In.
const WALK_IN = covers => ({ walk_in: true, guest_email: null, covers, guest_notes: '', guest_phone: null, status: 'seated' })

// Detect touch-capable device (tablet / phone) once at module load.
// navigator.maxTouchPoints > 0 is true on every iOS/Android device.
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

const GuestSchema = z.object({
  guest_name:  z.string().min(1, 'Required'),
  guest_email: z.string().email('Valid email required').or(z.literal('')).optional(),
  guest_phone: z.string().optional(),
  guest_notes: z.string().optional(),
  covers:      z.coerce.number().int().min(1),
})

// In a form sheet Pepper filled (Pepper's open_form 'booking', components/forms/
// fill.jsx), the day is the card's, and Pepper's time (prefillTime), covers,
// name, phone, email and notes go in, each marked until the person changes it
// or presses OK. The booking is still made only by Confirm, through the same
// routes as here.
export default function NewBookingModal({ venueId, date: initialDate, prefillTime = null, prefillTableId = null, openManual = false, onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const fill = useFormFill()
  const pv = fill?.values || {}
  const pHas = key => pv[key] !== undefined && pv[key] !== null
  const [step,          setStep]       = useState('slot')
  const [bookingDate,   setBookingDate] = useState(initialDate)
  const [tableId,       setTableId]   = useState(null)
  const [combinationId, setComboId]   = useState(null)
  const [selectedSlot,  setSlot]      = useState(null)
  const [covers,        setCovers]    = useState(pv.covers ?? 2)
  // Who was booked, for the sheet's line of what was saved (with who a
  // walk-in's hold moved, R14).
  const bookedRef = useRef(null)
  const created = date => {
    const g = bookedRef.current
    if (g) fill?.saved('Booked ' + (g.walk_in ? 'a walk-in' : g.guest_name) + ', ' + g.covers + ' covers on ' + date
      + (g.moved?.length ? '. ' + movedText(g.moved) : ''), 'booking')
    onCreated(date)
  }
  // A walk-in booked on a Free if others move time: the modal stays open on
  // who was moved (R14) until Done, as the guest step would have said it.
  const [done, setDone] = useState(null)   // { date, covers, moved }
  // The question a walk-in for another time must answer; gone with the choice it was about.
  const [walkAsk, setWalkAsk] = useState(null)
  const touched = (key, value) => { fill?.clear(key); fill?.change(key, value) }
  const [holdData,      setHoldData]  = useState(null)
  // Manual allocation state — set when admin bypasses the slot resolver
  const [manualAlloc,     setManualAlloc]     = useState(null)  // { date, time, tableIds, unallocated }
  const [showManualAlloc, setShowManualAlloc] = useState(openManual)
  const [bookingStatus,   setBookingStatus]   = useState('confirmed')
  // Who the hold moved for a Free if others move time (the hold's moved list).
  const [moved,           setMoved]           = useState([])

  // Customer search — debounced query driven by guest form fields
  const [customerQ,    setCustomerQ]    = useState('')
  const customerQTimer = useRef(null)

  function selectTable(id) { setTableId(id); setComboId(null) }
  function selectCombo(id)  { setComboId(id); setTableId(null) }

  // When the operator picks a different date, clear any selected slot so
  // the slot list refreshes for the new date.
  function handleDateChange(newDate) {
    setBookingDate(newDate)
    setSlot(null)
    autoSelectedRef.current = false
  }
  // A new party size: the times are those for it (the clicked time picked again).
  function changeCovers(n) {
    setCovers(n)
    touched('covers', n)
    setSlot(null)
    autoSelectedRef.current = false
  }

  const { register, handleSubmit, reset, setValue, watch, formState: { errors } } = useForm({
    resolver: zodResolver(GuestSchema),
    defaultValues: {
      covers,
      guest_name: pv.name ?? '', guest_email: pv.email ?? '', guest_phone: pv.phone ?? '', guest_notes: pv.notes ?? '',
    },
  })
  const formCovers   = watch('covers')      ?? covers
  const watchedName  = watch('guest_name')  ?? ''
  const watchedEmail = watch('guest_email') ?? ''
  const watchedPhone = watch('guest_phone') ?? ''

  // Sync covers into guest form whenever step changes to 'guest'
  useEffect(() => {
    if (step === 'guest') reset(v => ({ ...v, covers }))
  }, [step])

  // Track which guest field the operator is currently typing in.
  // Search fires only for the active field — ignoring whatever is in the others.
  const [activeSearchField, setActiveSearchField] = useState(null)

  useEffect(() => {
    if (step !== 'guest' || !activeSearchField) return
    const term = activeSearchField === 'email' ? watchedEmail
               : activeSearchField === 'phone' ? watchedPhone
               : watchedName
    clearTimeout(customerQTimer.current)
    customerQTimer.current = setTimeout(() => setCustomerQ(term.length >= 2 ? term : ''), 300)
    return () => clearTimeout(customerQTimer.current)
  }, [watchedEmail, watchedName, watchedPhone, step, activeSearchField])

  const { data: customerSuggestions = [] } = useQuery({
    queryKey: ['customers', 'search', customerQ],
    queryFn:  () => api.get(`/customers?q=${encodeURIComponent(customerQ)}&limit=8`),
    enabled:  customerQ.length >= 2 && step === 'guest',
    staleTime: 10_000,
  })

  function handleCustomerSelect(customer) {
    setValue('guest_name',  customer.name,         { shouldValidate: true })
    setValue('guest_email', customer.email ?? '',  { shouldValidate: true })
    setValue('guest_phone', customer.phone ?? '',  { shouldValidate: true })
    setCustomerQ('')
    setActiveSearchField(null)
  }

  // Fetch tables + combinations
  const { data: tables = [] } = useQuery({
    queryKey: ['tables', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/tables`),
    enabled:  !!venueId,
  })

  const { data: combinations = [] } = useQuery({
    queryKey: ['combinations', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/combinations`),
    enabled:  !!venueId,
  })

  // The venue's time zone (the venues list, the Timeline's and the phone's query)
  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  // The staff grid: every time of an open day with its limits, and moves
  // when moving others frees it (R12, R14).
  // IMPORTANT: this must be declared BEFORE the auto-select useEffect below,
  // because the dep array [placeSlots, …] is evaluated during render and
  // referencing a const before its declaration is a TDZ error.
  const { data: slotsRes, isLoading: loadingSlots, refetch: refetchSlots } = useQuery({
    queryKey: ['staff-slots', venueId, bookingDate, covers],
    queryFn:  () => api.get(`/bookings/slots?venue_id=${venueId}&date=${bookingDate}&covers=${covers}`),
    enabled:  !!venueId && step === 'slot',
  })
  // The venue's clock: from the venues list, else the slots' own answer.
  const tz = venues.find(v => v.id === venueId)?.timezone ?? slotsRes?.timezone
  const today = venueToday(tz)
  // Today from the time running now on; the three groups (staffGrid.js).
  const grid = useMemo(() => staffTimes(slotsRes?.slots, { date: bookingDate, today }), [slotsRes, bookingDate, today])
  const placeSlots = grid.withPlace

  const { data: rulesRes } = useQuery({
    queryKey: ['booking-rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/rules`),
    enabled:  !!venueId,
  })
  const slotDuration = rulesRes?.slot_duration_mins ?? 90


  // Refs for Walk-In-from-slot-step flow (avoids async state issues):
  //   walkInModeRef      — when true, holdMutation.onSuccess auto-confirms as Walk In instead of advancing to guest step
  //   walkInManualRef    — stores manual alloc data synchronously so confirmOverrideMutation reads it before React re-renders
  //   holdDataRef        — sync mirror of holdData state so confirmMutation can read hold.id the same tick holdMutation.onSuccess fires
  const walkInModeRef    = useRef(false)
  const walkInManualRef  = useRef(null)
  const holdDataRef      = useRef(null)

  // Each step opens at its top: the guest step's first line can be who moved,
  // and the slot step is long enough to be scrolled when Continue is tapped.
  const bodyRef = useRef(null)
  useEffect(() => { if (bodyRef.current) bodyRef.current.scrollTop = 0 }, [step, manualAlloc])
  useEffect(() => { setWalkAsk(null) }, [selectedSlot, bookingDate, covers, step])

  // Auto-select the time matching prefillTime when the times arrive (canvas
  // click flow): a time with a free place, plain or past the limits.
  const autoSelectedRef = useRef(false)
  useEffect(() => {
    if (!prefillTime || autoSelectedRef.current || !placeSlots.length || selectedSlot) return
    const match = placeSlots.find(s => venueTime(s.slot_time, tz) === prefillTime)
    if (match) {
      autoSelectedRef.current = true
      setSlot(match)
    }
  }, [placeSlots, prefillTime, selectedSlot, tz])

  // Release the active hold (fire-and-forget DELETE) — called on Close, Cancel, and Back.
  // Bookings a move_others hold moved stay moved.
  function releaseHold() {
    if (holdData) {
      api.delete(`/bookings/holds/${holdData.id}`).catch(() => {})
      setHoldData(null)
    }
    setMoved([])
  }

  // Wrap onClose so any active hold is always released before the modal unmounts.
  // After a walk-in that moved others the booking is made: closing is Done.
  function handleClose() {
    if (done) { created(done.date); return }
    releaseHold()
    onClose()
  }

  // Create hold
  const holdMutation = useMutation({
    mutationFn: (data) => api.post('/bookings/holds', data),
    onSuccess: (hold) => {
      holdDataRef.current = hold
      setHoldData(hold)
      // A move_others hold names who it moved (none when the time had come
      // free since it was listed); they are moved already, so the lists refresh.
      if (hold.moved?.length) {
        setMoved(hold.moved)
        qc.invalidateQueries({ queryKey: ['bookings', venueId] })
      }
      if (walkInModeRef.current) {
        // Walk In clicked from slot step — confirm immediately without going to guest step
        walkInModeRef.current = false
        bookedRef.current = { ...WALK_IN(covers), moved: hold.moved ?? [] }
        confirmMutation.mutate(WALK_IN(covers))
      } else {
        setStep('guest')
      }
    },
    // Taken since it was listed: the times load again.
    onError: (e) => {
      walkInModeRef.current = false
      if (e.status === 409) { setSlot(null); refetchSlots() }
    },
  })

  // Confirm booking — send full guest details so the booking record is correct
  const confirmMutation = useMutation({
    mutationFn: (guestData) => api.post('/bookings', {
      hold_id:     (holdDataRef.current ?? holdData).id,
      ...(guestData.walk_in ? { walk_in: true } : {}),
      guest_name:  guestData.guest_name,
      guest_email: guestData.guest_email,
      guest_phone: guestData.guest_phone ?? null,
      covers:      guestData.covers,
      guest_notes: guestData.guest_notes ?? null,
      status:      guestData.status ?? bookingStatus,
    }),
    // Hold consumed by confirm_hold() — clear so handleClose doesn't try to delete it again
    onSuccess: () => {
      holdDataRef.current = null
      setHoldData(null)
      const g = bookedRef.current
      if (g?.walk_in && g.moved?.length) { setDone({ date: bookingDate, covers: g.covers, moved: g.moved }); setStep('done'); return }
      created(bookingDate)
    },
    // A walk-in from the slot step never reaches the guest step, so its hold
    // goes (who it moved stays listed under the buttons: they stay moved).
    // Taken since it was listed (409): the times load again (R12).
    onError: (e, guestData) => {
      if (guestData?.walk_in) {
        const h = holdDataRef.current ?? holdData
        if (h) api.delete(`/bookings/holds/${h.id}`).catch(() => {})
        holdDataRef.current = null
        setHoldData(null)
      }
      if (e.status === 409) { setSlot(null); refetchSlots() }
    },
  })

  // Admin override — the tables and time picked, past any guest limit (named
  // first in the box). The day and time are the venue's wall clock, sent as
  // { date, time }: the server makes the start on the venue's zone.
  // walkInManualRef is read synchronously when Walk In is triggered from ManualAllocModal
  // (state not yet updated when called directly from that modal's footer).
  const confirmOverrideMutation = useMutation({
    mutationFn: (guestData) => {
      const alloc = walkInManualRef.current ?? manualAlloc
      return api.post('/bookings/admin-override', {
        venue_id:    venueId,
        date:        alloc.date,
        time:        String(alloc.time).slice(0, 5),
        covers:      guestData.covers,
        table_ids:   alloc.unallocated ? [] : alloc.tableIds,
        ...(guestData.walk_in ? { walk_in: true } : {}),
        guest_name:  guestData.guest_name,
        guest_email: guestData.guest_email,
        guest_phone: guestData.guest_phone ?? null,
        guest_notes: guestData.guest_notes ?? null,
        status:      guestData.status ?? bookingStatus,
      })
    },
    onSuccess: () => {
      const date = (walkInManualRef.current ?? manualAlloc)?.date ?? bookingDate
      walkInManualRef.current = null
      created(date)
    },
  })

  // A time picked: the last refusal goes with the time it was about, and so
  // does who a refused walk-in's hold moved.
  function clearRefusals() {
    holdMutation.reset()
    confirmMutation.reset()
    confirmOverrideMutation.reset()
    if (!holdDataRef.current) setMoved([])
  }
  function pickSlot(slot) {
    setSlot(slot)
    fill?.clear('time')
    clearRefusals()
  }

  // Continue: hold the time's place, or for a Free if others move time its
  // combination with move_others (the bookings in the way move now).
  function handleSlotConfirm() {
    if (!selectedSlot) return
    clearRefusals()
    const s = selectedSlot
    const place = hasPlace(s)
      ? (s.table_id ? { table_id: s.table_id } : { combination_id: s.combination_id })
      : s.moves ? { combination_id: s.moves.combination_id, move_others: true } : null
    if (!place) return
    holdMutation.mutate({ venue_id: venueId, ...place, starts_at: s.slot_time, covers, guest_name: 'TBC' })
  }

  function onGuestSubmit(data) {
    bookedRef.current = data
    if (manualAlloc) confirmOverrideMutation.mutate(data)
    else             confirmMutation.mutate(data)
  }

  // Walk In: a time that is not now asks first.
  function handleWalkIn() {
    if (!selectedSlot) return
    const ask = walkInAsk({
      date: bookingDate, time: venueTime(selectedSlot.slot_time, tz), startMs: new Date(selectedSlot.slot_time).getTime(),
      today: venueToday(tz), nowMs: Date.now(),
    })
    if (ask) setWalkAsk(ask)
    else seatWalkIn()
  }

  // The walk-in from the slot step: hold the time, then book it at once as a
  // walk-in (holdMutation.onSuccess), seated, no guest details.
  function seatWalkIn() {
    setWalkAsk(null)
    if (!selectedSlot) return
    bookedRef.current = WALK_IN(covers)
    walkInModeRef.current = true
    handleSlotConfirm()
  }

  // Back to the slot step: the hold goes, and any refusal shown with it.
  function backToSlots() {
    releaseHold()
    setStep('slot')
    setManualAlloc(null)
    confirmMutation.reset()
    confirmOverrideMutation.reset()
  }

  const showSuggestions = step === 'guest' && customerSuggestions.length > 0

  // What the choice goes past (R1): the chosen time's own limits on the slot
  // step (its staff grid row); on the guest step the held (or typed) day and
  // time with the guest step's covers, and for Manual allocation the
  // picker's lines too (R5). The guest step's own hold is left out of the
  // covers count (hold_id): its covers are this booking's, so a party that
  // fits is never named over the limit.
  const slotLines = (selectedSlot?.limits ?? []).map(l => l.text)
  const heldAt = manualAlloc ? { date: manualAlloc.date, time: manualAlloc.time }
    : holdData ? venueClock(holdData.starts_at, tz) : null
  const heldHoldId = !manualAlloc && holdData ? holdData.id : null
  const guestLimits = useLimits({ venueId, date: heldAt?.date, time: heldAt?.time, covers: Number(formCovers), holdId: heldHoldId, enabled: step === 'guest' && !!heldAt })
  const guestLines = [
    ...guestLimits.lines,
    ...(manualAlloc && !manualAlloc.unallocated ? pickerLines(manualAlloc.tableIds, Number(formCovers), tables, combinations) : []),
  ]
  const footLines = step === 'guest' ? guestLines : step === 'slot' ? slotLines : []
  const footLoading = step === 'guest' && guestLimits.loading
  const footCheck = step === 'guest' ? guestLimits : null
  // A refused save, in the server's words, under the buttons (R12).
  const saveError = (step === 'slot' ? holdMutation.error : null) ?? confirmMutation.error ?? confirmOverrideMutation.error
  const confirming = confirmMutation.isPending || confirmOverrideMutation.isPending
  const slotLabel = s => s.combination_id
    ? (combinations.find(c => c.id === s.combination_id)?.name ?? 'combo')
    : (tables.find(t => t.id === s.table_id)?.label ?? '')

  return (
    <>
      <div className="fixed inset-0 bg-black/30 z-40" onClick={handleClose} />
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
        {/* Relative wrapper — modal stays centred; suggestions panel anchors to its right edge */}
        <div className="relative w-full max-w-md">
        <div className="bg-background rounded-xl shadow-2xl w-full flex flex-col max-h-[85vh]">

          {/* Header */}
          <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
            <div>
              <p className="font-semibold">New booking</p>

              {/* A1: Date as a prominent, finger-sized button.
                  An invisible <input type="date"> overlays the styled label so the
                  OS date picker opens on tap (iOS/Android) and on desktop click. */}
              <label className="relative mt-1 inline-flex items-center gap-2 px-3 py-2
                rounded-lg border border-border hover:bg-accent transition-colors cursor-pointer">
                <Calendar className="w-4 h-4 text-primary shrink-0" />
                <span className="text-sm font-medium">{bookingDate}</span>
                <input
                  type="date"
                  value={bookingDate}
                  onChange={e => handleDateChange(e.target.value)}
                  onClick={e => { try { e.target.showPicker() } catch (_) {} }}
                  className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                />
              </label>
            </div>
            <button onClick={handleClose} className="p-1.5 rounded hover:bg-accent">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Step indicator */}
          <div className="flex items-center gap-1 px-5 py-3 text-xs border-b shrink-0">
            <span className={cn('font-medium', step === 'slot' ? 'text-primary' : 'text-muted-foreground')}>
              {manualAlloc ? 'Manual allocation' : 'Select slot'}
            </span>
            <ChevronRight className="w-3 h-3 text-muted-foreground" />
            <span className={cn('font-medium', step === 'guest' ? 'text-primary' : 'text-muted-foreground')}>
              Guest details
            </span>
          </div>

          <div ref={bodyRef} className="flex-1 overflow-y-auto p-5">

            {/* ── Step 1: Slot selection ─────────────────── */}
            {step === 'slot' && (
              <div className="space-y-4">

                {/* Pepper's time and covers (a form sheet): marked until changed or OK'd */}
                {fill && ((pHas('time') && fill.filled('time')) || (pHas('covers') && fill.filled('covers'))) && (
                  <div className="flex flex-wrap items-center gap-2 text-xs rounded-lg px-3 py-2 border border-violet-300 bg-violet-50" data-testid="booking-pepper">
                    <span className="font-medium">{[pHas('covers') && pv.covers + ' covers', pHas('time') && 'at ' + pv.time].filter(Boolean).join(' ')}</span>
                    <PepperMark k="when" className="ml-auto" onAccept={() => { fill.clear('time'); fill.clear('covers') }} />
                  </div>
                )}

                {/* Prefill hint when opened via canvas click (Pepper's time has its own line above) */}
                {prefillTime && !pHas('time') && (
                  <div className="flex items-center gap-2 text-xs text-primary bg-primary/5 border border-primary/20 rounded-lg px-3 py-2">
                    <span className="font-medium">Clicked time:</span>
                    <span className="font-mono">{prefillTime}</span>
                    {!selectedSlot && (
                      <span className="text-muted-foreground ml-auto italic">
                        {placeSlots.some(s => venueTime(s.slot_time, tz) === prefillTime) ? 'Auto-selected ↓' : 'No free table at this time'}
                      </span>
                    )}
                  </div>
                )}

                {/* A2: Covers — 48px (finger-sized) circular buttons for 1 to 8,
                    and any party size 1 to 99 in the stepper under them (R12) */}
                <div>
                  <label className="text-sm font-medium block mb-2">Covers</label>
                  <div className="flex gap-2 flex-wrap" data-testid="nbm-covers">
                    {[1,2,3,4,5,6,7,8].map(n => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => changeCovers(n)}
                        className={cn(
                          'w-12 h-12 rounded-full text-base font-medium border transition-colors touch-manipulation',
                          covers === n
                            ? 'bg-primary text-primary-foreground border-primary'
                            : 'hover:bg-accent active:bg-accent/70'
                        )}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                  <div className="mt-2 flex items-center gap-3">
                    <CoversInput value={covers} onChange={changeCovers} keypadBelow testid="nbm-covers-input" />
                    {covers > 8 && <span className="text-xs text-muted-foreground">{covers} people</span>}
                  </div>
                </div>

                {/* The staff grid's times (R12): free, past the usual limits (amber),
                    and free if others move (who moves where, R14) */}
                <div>
                  <label className="text-sm font-medium block mb-1.5">Time slot</label>
                  {loadingSlots ? (
                    <p className="text-sm text-muted-foreground">Loading slots…</p>
                  ) : !placeSlots.length && !grid.movable.length ? (
                    <p className="text-sm text-muted-foreground" data-testid="nbm-no-times">
                      {!slotsRes?.slots?.length ? 'Closed on this day in the schedule: use Manual allocation.'
                        : !grid.shown.length ? 'The booking times today have passed: use Manual allocation.'
                        : `No table free for ${covers} on this day: use Manual allocation.`}
                    </p>
                  ) : null}
                  {grid.free.length > 0 && (
                    <div className="grid grid-cols-4 gap-1.5" data-testid="nbm-times">
                      {grid.free.map(slot => (
                        <SlotTile key={slot.slot_time} slot={slot} tz={tz} label={slotLabel(slot)}
                          on={selectedSlot?.slot_time === slot.slot_time}
                          onPick={() => pickSlot(slot)} />
                      ))}
                    </div>
                  )}
                  {grid.past.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs font-medium text-amber-800 mb-1.5">Past the usual limits</p>
                      <div className="grid grid-cols-4 gap-1.5" data-testid="nbm-past">
                        {grid.past.map(slot => (
                          <SlotTile key={slot.slot_time} slot={slot} tz={tz} label={slotLabel(slot)} past
                            on={selectedSlot?.slot_time === slot.slot_time}
                            onPick={() => pickSlot(slot)} />
                        ))}
                      </div>
                    </div>
                  )}
                  {grid.movable.length > 0 && (
                    <div className="mt-3">
                      <p className="text-xs font-medium text-amber-800 mb-1.5">Free if others move</p>
                      <div className="space-y-1.5" data-testid="nbm-moves">
                        {grid.movable.map(slot => {
                          const on = selectedSlot?.slot_time === slot.slot_time
                          return (
                            <button
                              key={'m-' + slot.slot_time}
                              type="button"
                              onClick={() => pickSlot(slot)}
                              aria-pressed={on}
                              data-time={venueTime(slot.slot_time, tz)}
                              className={cn(
                                'w-full min-h-[48px] flex items-center gap-3 px-3 py-1.5 rounded-lg border text-left text-sm transition-colors touch-manipulation',
                                on ? 'bg-amber-500 text-white border-amber-500'
                                  : 'border-amber-300 bg-amber-50/60 text-amber-900 hover:bg-amber-100 active:bg-amber-200'
                              )}
                            >
                              <span className="font-semibold tabular-nums shrink-0">{venueTime(slot.slot_time, tz)}</span>
                              <span className="text-xs leading-snug min-w-0">Free if others move: {movesText(slot.moves)}</span>
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {selectedSlot && (() => {
                    const movesSlot   = !hasPlace(selectedSlot) && selectedSlot.moves
                    const slotEndMs   = new Date(selectedSlot.slot_time).getTime() + slotDuration * 60_000
                    const endHHMM     = venueTime(new Date(slotEndMs), tz)
                    const closesAt    = selectedSlot.sitting_closes_at?.slice(0, 5)
                    const doorsClose  = selectedSlot.sitting_doors_close?.slice(0, 5)
                    const overLastOrder = closesAt   && endHHMM > closesAt
                    const overDoors     = doorsClose && endHHMM > doorsClose
                    return (
                      <>
                        {movesSlot ? (
                          <p className="text-xs text-amber-900 mt-2" data-testid="nbm-moves-note">
                            Continue or Walk In moves these bookings to other tables now: {movesText(selectedSlot.moves)}.
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground mt-2">
                            Table:{' '}
                            <span className="font-medium text-foreground">{slotLabel(selectedSlot) || '—'}</span>
                          </p>
                        )}
                        {overDoors && (
                          <div className="flex items-start gap-2 mt-2 px-3 py-2 rounded-lg bg-destructive/10 border border-destructive/30 text-xs text-destructive">
                            <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>This booking ends at <strong>{endHHMM}</strong>, after doors close ({doorsClose}).</span>
                          </div>
                        )}
                        {!overDoors && overLastOrder && (
                          <div className="flex items-start gap-2 mt-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-700">
                            <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                            <span>This booking ends at <strong>{endHHMM}</strong>, after last orders ({closesAt}).</span>
                          </div>
                        )}
                      </>
                    )
                  })()}
                </div>
              </div>
            )}

            {/* ── Step 2: Guest details ──────────────────── */}
            {step === 'guest' && (
              <form id="guest-form" onSubmit={handleSubmit(onGuestSubmit)} className="space-y-4">
                {moved.length > 0 && (
                  <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="nbm-moved-note">
                    {movedText(moved)}
                  </p>
                )}
                {/* Booking status */}
                <div>
                  <label className="text-sm font-medium block mb-2">Booking status</label>
                  <div className="flex flex-wrap gap-2">
                    {NEW_BOOKING_STATUSES.map(s => (
                      <button
                        key={s}
                        type="button"
                        onClick={() => setBookingStatus(s)}
                        className={cn(
                          'px-3 py-1.5 rounded-full text-xs font-semibold touch-manipulation transition-all',
                          bookingStatus === s
                            ? cn(STATUS_COLOURS[s], 'ring-2 ring-offset-1 ring-current/50')
                            : 'bg-muted text-muted-foreground hover:bg-muted/60',
                        )}
                      >
                        {STATUS_LABELS[s]}
                      </button>
                    ))}
                  </div>
                </div>

                <Field label="Full name" error={errors.guest_name?.message}>
                  {/* autoFocus only on desktop — on iOS/Android it would instantly pop the keyboard */}
                  <input {...register('guest_name', { onChange: e => touched('name', e.target.value) })} onFocus={() => setActiveSearchField('name')}
                    className={cn('input', filledClass(fill, 'name', pHas('name')))} placeholder="Jane Smith" autoFocus={!IS_TOUCH} />
                  <FilledMark fill={fill} k="name" has={pHas('name')} className="mt-1" />
                </Field>
                <Field label="Email" error={errors.guest_email?.message}>
                  <input {...register('guest_email', { onChange: e => touched('email', e.target.value) })} onFocus={() => setActiveSearchField('email')} type="email" inputMode="email"
                    className={cn('input', filledClass(fill, 'email', pHas('email')))} placeholder="jane@example.com" />
                  <FilledMark fill={fill} k="email" has={pHas('email')} className="mt-1" />
                </Field>

                {/* A3: Phone — type="tel" triggers numeric keypad on iOS/Android */}
                <Field label="Phone" error={errors.guest_phone?.message}>
                  <input
                    {...register('guest_phone', { onChange: e => touched('phone', e.target.value) })}
                    onFocus={() => setActiveSearchField('phone')}
                    type="tel"
                    inputMode="tel"
                    className={cn('input', filledClass(fill, 'phone', pHas('phone')))}
                    placeholder="+44 7700 900000"
                  />
                  <FilledMark fill={fill} k="phone" has={pHas('phone')} className="mt-1" />
                </Field>

                {/* Mobile customer suggestions — shown inline below fields on small screens */}
                {showSuggestions && (
                  <div className="sm:hidden border rounded-lg overflow-hidden bg-background">
                    <div className="flex items-center gap-2 px-3 py-2 border-b">
                      <UserSearch className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                      <span className="text-xs font-medium text-muted-foreground flex-1">Matching customers</span>
                      <button
                        type="button"
                        onMouseDown={e => e.preventDefault()}
                        onClick={() => { setCustomerQ(''); setActiveSearchField(null) }}
                        className="p-0.5 rounded hover:bg-accent touch-manipulation"
                        title="Dismiss"
                      >
                        <X className="w-3.5 h-3.5 text-muted-foreground" />
                      </button>
                    </div>
                    <div className="max-h-48 overflow-y-auto">
                      {customerSuggestions.map(c => (
                        <button
                          key={c.id}
                          type="button"
                          onMouseDown={e => e.preventDefault()}
                          onClick={() => handleCustomerSelect(c)}
                          className="w-full text-left px-3 py-2.5 hover:bg-accent border-b last:border-b-0 touch-manipulation transition-colors"
                        >
                          <p className="text-sm font-medium truncate">{c.name}</p>
                          {c.email && <p className="text-xs text-muted-foreground truncate">{c.email}</p>}
                          {c.phone && <p className="text-xs text-muted-foreground">{c.phone}</p>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* A4: Covers stepper — +/− buttons flanking a tappable value.
                    On touch devices the value opens a custom numeric keypad
                    (inputMode="none" inside CoversInput suppresses the native keyboard). */}
                <Field label="Covers" error={errors.covers?.message}>
                  <CoversInput
                    value={Number(formCovers) || 1}
                    onChange={v => { setValue('covers', v, { shouldValidate: true }); touched('covers', v) }}
                  />
                </Field>

                <Field label="Guest notes (optional)">
                  <textarea {...register('guest_notes', { onChange: e => touched('notes', e.target.value) })}
                    className={cn('input min-h-20 resize-none', filledClass(fill, 'notes', pHas('notes')))}
                    placeholder="Dietary requirements, celebration, accessibility needs…" />
                  <FilledMark fill={fill} k="notes" has={pHas('notes')} className="mt-1" />
                </Field>
              </form>
            )}

            {/* ── Done: a walk-in whose hold moved others (R14) ── */}
            {step === 'done' && done && (
              <div className="space-y-3" data-testid="nbm-done">
                <p className="text-sm font-medium">Booked a walk-in, {done.covers} {done.covers === 1 ? 'cover' : 'covers'}.</p>
                <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="nbm-moved-note">
                  {movedText(done.moved)}
                </p>
              </div>
            )}
          </div>

          {/* Footer: the amber box over the buttons */}
          <div className="px-5 py-4 border-t shrink-0 space-y-3">
          {footLines.length > 0 && (
            <div className="max-h-40 overflow-y-auto"><LimitsBox lines={footLines} testid="nbm-limits" onRetry={footCheck?.failed ? footCheck.retry : undefined} /></div>
          )}
          {walkAsk && step === 'slot' ? (
            <AskFirst ask={walkAsk} onYes={seatWalkIn} onNo={() => setWalkAsk(null)} testid="nbm-walk-in-ask" />
          ) : (
          <div className="flex items-center justify-end gap-3 flex-wrap">
            {step === 'done' ? (
              <button
                type="button"
                onClick={handleClose}
                data-testid="nbm-done-button"
                className="text-sm px-6 min-h-[48px] bg-primary text-primary-foreground rounded-lg touch-manipulation"
              >
                Done
              </button>
            ) : step === 'guest' ? (
              // Guest step: Back + Confirm
              <>
                <button
                  type="button"
                  onClick={backToSlots}
                  className="text-sm px-4 min-h-[48px] border rounded-lg hover:bg-accent touch-manipulation"
                >
                  Back
                </button>
                <button
                  type="submit"
                  form="guest-form"
                  data-testid="nbm-confirm"
                  disabled={confirming || footLoading}
                  className="text-sm px-4 min-h-[48px] bg-primary text-primary-foreground rounded-lg disabled:opacity-40 touch-manipulation"
                >
                  {confirming ? 'Confirming…'
                    : footLines.length ? 'Book past the limits' : 'Confirm booking'}
                </button>
              </>
            ) : (
              // Slot step: Cancel + Manual allocation + Walk In + Continue
              <>
                <button type="button" onClick={handleClose} className="text-sm px-4 min-h-[48px] border rounded-lg hover:bg-accent touch-manipulation">
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualAlloc(true)}
                  className="text-sm px-4 min-h-[48px] border border-amber-400 text-amber-700 bg-amber-50 hover:bg-amber-100 rounded-lg touch-manipulation"
                >
                  Manual allocation
                </button>
                <button
                  type="button"
                  onClick={handleWalkIn}
                  data-testid="nbm-walk-in"
                  disabled={!selectedSlot || holdMutation.isPending || confirming}
                  className="text-sm px-4 min-h-[48px] border border-green-500 text-green-700 bg-green-50 hover:bg-green-100 rounded-lg disabled:opacity-40 touch-manipulation"
                >
                  {(holdMutation.isPending && walkInModeRef.current) || confirming ? 'Confirming…'
                    : footLines.length ? 'Walk In past the limits' : 'Walk In'}
                </button>
                <button
                  type="button"
                  onClick={handleSlotConfirm}
                  data-testid="nbm-continue"
                  disabled={!selectedSlot || holdMutation.isPending || confirming || (!hasPlace(selectedSlot) && !selectedSlot?.moves)}
                  className="text-sm px-4 min-h-[48px] bg-primary text-primary-foreground rounded-lg disabled:opacity-40 touch-manipulation"
                >
                  {holdMutation.isPending && !walkInModeRef.current ? 'Holding…' : 'Continue'}
                </button>
              </>
            )}
          </div>
          )}
          {step === 'slot' && moved.length > 0 && (
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="nbm-moved-note">{movedText(moved)}</p>
          )}
          {saveError && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2" role="alert" data-testid="nbm-error">{saveError.message}</p>
          )}
          </div>
        </div>

        {/* Customer suggestions — desktop/tablet: panel to the right of the modal.
            Hidden on mobile (sm:hidden screens use the inline panel inside the form). */}
        {showSuggestions && (
          <div className="hidden sm:flex absolute left-[calc(100%+12px)] top-0 bg-background rounded-xl shadow-2xl border w-64 flex-col overflow-hidden max-h-[70vh]">
            <div className="flex items-center gap-2 px-3 py-2.5 border-b shrink-0">
              <UserSearch className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
              <span className="text-xs font-medium text-muted-foreground">Matching customers</span>
            </div>
            <div className="overflow-y-auto">
              {customerSuggestions.map(c => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => handleCustomerSelect(c)}
                  className="w-full text-left px-3 py-2.5 hover:bg-accent border-b last:border-b-0 touch-manipulation transition-colors"
                >
                  <p className="text-sm font-medium truncate">{c.name}</p>
                  {c.email && <p className="text-xs text-muted-foreground truncate">{c.email}</p>}
                  {c.phone && <p className="text-xs text-muted-foreground">{c.phone}</p>}
                </button>
              ))}
            </div>
          </div>
        )}

        </div>{/* end relative wrapper */}
      </div>

      <style>{`.input { width: 100%; border: 1px solid hsl(var(--border)); border-radius: 0.5rem; padding: 0.5rem 0.625rem; font-size: 0.875rem; outline: none; background: hsl(var(--background)); } .input:focus { border-color: hsl(var(--primary)); }`}</style>

      {/* Manual allocation modal — sits above the booking modal (z-[60]) */}
      {showManualAlloc && (
        <ManualAllocModal
          venueId={venueId}
          initialDate={bookingDate}
          initialTime={selectedSlot ? venueTime(selectedSlot.slot_time, tz) : prefillTime ?? '12:00'}
          tz={tz}
          initialTableIds={prefillTableId ? [prefillTableId] : []}
          covers={covers}
          tables={tables}
          combinations={combinations}
          api={api}
          onClose={() => { setShowManualAlloc(false); if (openManual) onClose() }}
          onConfirm={(alloc) => {
            setManualAlloc(alloc)
            setShowManualAlloc(false)
            setStep('guest')
          }}
          onWalkIn={(alloc) => {
            walkInManualRef.current = alloc
            setShowManualAlloc(false)
            bookedRef.current = WALK_IN(covers)
            confirmOverrideMutation.mutate(WALK_IN(covers))
          }}
        />
      )}
    </>
  )
}

// ── Covers stepper (+/− with custom keypad on touch) ──────────
function CoversInput({ value, onChange, keypadBelow = false, testid }) {
  const [showKeypad, setShowKeypad] = useState(false)

  return (
    <div className="relative inline-block" data-testid={testid}>
      <div className="flex items-center gap-3">
        {/* Decrement */}
        <button
          type="button"
          onClick={() => onChange(Math.max(1, value - 1))}
          className="w-12 h-12 rounded-full border text-2xl font-light flex items-center justify-center
            hover:bg-accent active:bg-accent/70 touch-manipulation select-none transition-colors"
        >
          −
        </button>

        {/* Value — tap to open keypad on touch devices; plain input on desktop */}
        {IS_TOUCH ? (
          <button
            type="button"
            onClick={() => setShowKeypad(true)}
            className="w-16 h-12 rounded-lg border text-xl font-semibold flex items-center justify-center
              bg-background hover:bg-accent touch-manipulation transition-colors"
          >
            {value}
          </button>
        ) : (
          <input
            type="number"
            value={value}
            onChange={e => {
              const n = parseInt(e.target.value, 10)
              if (!isNaN(n) && n >= 1 && n <= 99) onChange(n)
            }}
            className="w-16 h-12 rounded-lg border text-xl font-semibold text-center bg-background
              focus:outline-none focus:border-primary"
            min={1}
            max={99}
          />
        )}

        {/* Increment */}
        <button
          type="button"
          onClick={() => onChange(Math.min(99, value + 1))}
          className="w-12 h-12 rounded-full border text-2xl font-light flex items-center justify-center
            hover:bg-accent active:bg-accent/70 touch-manipulation select-none transition-colors"
        >
          +
        </button>
      </div>

      {/* Custom numeric keypad popup (touch only) */}
      {showKeypad && (
        <>
          {/* Tap-outside dismisses */}
          <div className="fixed inset-0 z-[60]" onClick={() => setShowKeypad(false)} />
          <div className={cn('absolute left-0 z-[70] bg-background border rounded-2xl shadow-2xl p-4 w-56', keypadBelow ? 'top-full mt-2' : 'bottom-full mb-2')}>
            <NumericKeypad
              initialValue={value}
              onConfirm={v => { onChange(v); setShowKeypad(false) }}
              onClose={() => setShowKeypad(false)}
            />
          </div>
        </>
      )}
    </div>
  )
}

// ── Numeric keypad (3×4 grid) ──────────────────────────────────
// Keys: 1-9, backspace, 0, confirm
function NumericKeypad({ initialValue, onConfirm, onClose }) {
  const [draft, setDraft] = useState(String(initialValue))

  function press(key) {
    if (key === '⌫') {
      setDraft(v => v.length > 1 ? v.slice(0, -1) : '')
    } else if (key === '✓') {
      const n = parseInt(draft, 10)
      onConfirm(isNaN(n) || n < 1 ? 1 : Math.min(n, 99))
    } else {
      // digit
      setDraft(v => {
        const next = v === '' ? key : v + key
        return parseInt(next, 10) > 99 ? v : next
      })
    }
  }

  const keys = ['1','2','3','4','5','6','7','8','9','⌫','0','✓']

  return (
    <>
      {/* Current value display */}
      <div className="text-center text-3xl font-bold mb-3 py-2 rounded-xl bg-muted/40 min-h-[3rem] flex items-center justify-center">
        {draft !== '' ? draft : <span className="text-muted-foreground text-2xl">—</span>}
      </div>

      {/* Key grid */}
      <div className="grid grid-cols-3 gap-2">
        {keys.map(k => (
          <button
            key={k}
            type="button"
            onClick={() => press(k)}
            className={cn(
              'h-14 rounded-xl text-xl font-medium border transition-all active:scale-95 touch-manipulation select-none',
              k === '✓'
                ? 'bg-primary text-primary-foreground border-primary text-base'
                : k === '⌫'
                  ? 'text-destructive hover:bg-destructive/10 border-border'
                  : 'hover:bg-accent border-border'
            )}
          >
            {k}
          </button>
        ))}
      </div>
    </>
  )
}

// ── A time on the slot step: its time and place; amber with "!" past a limit ──
function SlotTile({ slot, tz, label, past = false, on, onPick }) {
  const time = venueTime(slot.slot_time, tz)
  return (
    <button
      type="button"
      onClick={onPick}
      aria-pressed={on}
      data-time={time}
      data-limits={past ? '1' : undefined}
      aria-label={past ? time + ', past the usual limits' : undefined}
      title={label ? `Table: ${label}` : undefined}
      className={cn(
        'relative min-h-[48px] text-sm py-1.5 px-1 rounded-lg border text-center transition-colors touch-manipulation',
        on ? (past ? 'bg-amber-500 text-white border-amber-500' : 'bg-primary text-primary-foreground border-primary')
          : past ? 'border-amber-400 text-amber-900 bg-amber-50/60 hover:bg-amber-100' : 'hover:bg-accent active:bg-accent/70'
      )}
    >
      <p className="font-medium tabular-nums">{time}</p>
      {label && <p className="text-[10px] opacity-70 leading-tight truncate">{label}</p>}
      {past && <span className="absolute top-0.5 right-1 text-[10px] font-bold leading-none" aria-hidden="true">!</span>}
    </button>
  )
}

// ── Generic labelled field ─────────────────────────────────────
function Field({ label, error, children }) {
  return (
    <div>
      <label className="text-sm font-medium block mb-1.5">{label}</label>
      {children}
      {error && <p className="text-xs text-destructive mt-1">{error}</p>}
    </div>
  )
}

// ── Manual allocation modal ─────────────────────────────────────
// Lets admins pick any date, time, and tables (or unallocated) without
// being constrained by schedule, capacity, or booking-window rules.
function ManualAllocModal({ venueId, initialDate, initialTime, initialTableIds = [], covers, tables, combinations = [], api, tz, onConfirm, onWalkIn, onClose }) {
  const [date,        setDate]        = useState(initialDate)
  const [time,        setTime]        = useState(initialTime || '12:00')
  const [selTableIds, setSelTableIds] = useState(new Set(initialTableIds))
  const [unallocated, setUnallocated] = useState(false)

  // Fetch same-day bookings to show "Booked" indicator on each table
  const { data: dayBookings = [] } = useQuery({
    queryKey: ['bookings-manualalloc', venueId, date],
    queryFn:  () => api.get(`/bookings?venue_id=${venueId}&date=${date}`),
    enabled:  !!venueId && !!date,
  })

  // Fetch rules for slot duration (needed for overlap window)
  const { data: rules } = useQuery({
    queryKey: ['booking-rules', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/rules`),
    enabled:  !!venueId,
  })
  const slotDuration = rules?.slot_duration_mins ?? 90

  // Group real tables by section (exclude the virtual unallocated row)
  const sections = useMemo(() => {
    const real = tables.filter(t => !t.is_unallocated)
    const map  = new Map()
    real.forEach(t => {
      const sec = t.section_name || 'Tables'
      if (!map.has(sec)) map.set(sec, [])
      map.get(sec).push(t)
    })
    return [...map.entries()]
  }, [tables])

  function isBooked(table) {
    if (!date || !time || !dayBookings.length) return false
    // The day and time typed are the venue's clock.
    const start = zonedInstant(date, time, safeZone(tz))
    const end   = new Date(start.getTime() + slotDuration * 60_000)
    return dayBookings.some(b => {
      const uses = b.table_id === table.id ||
                   (Array.isArray(b.member_table_ids) && b.member_table_ids.includes(table.id))
      return uses && new Date(b.starts_at) < end && new Date(b.ends_at) > start
    })
  }

  function toggleTable(id) {
    if (unallocated) return
    setSelTableIds(prev => {
      const next = new Set(prev)
      next.has(id) ? next.delete(id) : next.add(id)
      return next
    })
  }

  // What the day, time, covers and tables go past (R1, R5), named above the buttons.
  const limits = useLimits({ venueId, date, time, covers })
  const lines = [...limits.lines, ...(unallocated ? [] : pickerLines([...selTableIds], covers, tables, combinations))]
  const canConfirm = date && time && (unallocated || selTableIds.size > 0) && !limits.loading

  // Walk In for a time that is not now asks first, as on the slot step.
  const [walkAsk, setWalkAsk] = useState(null)
  useEffect(() => { setWalkAsk(null) }, [date, time, selTableIds, unallocated])
  const seatWalkIn = () => canConfirm && onWalkIn({ date, time, tableIds: [...selTableIds], unallocated })
  function handleWalkIn() {
    const ask = walkInAsk({ date, time, startMs: zonedInstant(date, time, safeZone(tz)).getTime(), today: venueToday(tz), nowMs: Date.now() })
    if (ask) setWalkAsk(ask)
    else seatWalkIn()
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50">
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-md flex flex-col max-h-[85vh]">

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b shrink-0">
          <div>
            <h2 className="font-semibold">Manual allocation</h2>
            <p className="text-xs text-amber-600 mt-0.5">Books any table at any time: what it goes past is listed below.</p>
          </div>
          <button onClick={onClose} className="p-1.5 rounded hover:bg-accent">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">

          {/* Date + Time */}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-sm font-medium block mb-1.5">Date</label>
              <input
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:border-primary"
              />
            </div>
            <div>
              <label className="text-sm font-medium block mb-1.5">Time</label>
              <input
                type="time"
                step="60"
                value={time}
                onChange={e => setTime(e.target.value)}
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:border-primary"
              />
            </div>
          </div>

          {/* Tables */}
          <div>
            <label className="text-sm font-medium block mb-2">Tables</label>
            <div className="space-y-4">
              {sections.map(([sectionName, sectionTables]) => (
                <div key={sectionName}>
                  <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">
                    {sectionName}
                  </p>
                  <div className="space-y-1.5">
                    {sectionTables.map(table => {
                      const booked  = isBooked(table)
                      const checked = selTableIds.has(table.id)
                      return (
                        <label
                          key={table.id}
                          onClick={(e) => { e.preventDefault(); toggleTable(table.id) }}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer select-none transition-colors',
                            checked ? 'border-primary bg-primary/5' : 'border-border',
                            unallocated && 'pointer-events-none opacity-40',
                            !unallocated && !checked && 'hover:bg-muted/50',
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            readOnly
                            className="w-4 h-4 shrink-0 pointer-events-none"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-sm font-medium">{table.label}</span>
                            <span className="text-xs text-muted-foreground ml-2">
                              {table.min_covers}–{table.max_covers} covers
                            </span>
                          </div>
                          {booked && (
                            <span className="text-xs font-medium text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded shrink-0">
                              Booked
                            </span>
                          )}
                        </label>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Unallocated option */}
            <div className="mt-3 pt-3 border-t">
              <label
                onClick={() => {
                  setUnallocated(v => !v)
                  if (!unallocated) setSelTableIds(new Set())
                }}
                className={cn(
                  'flex items-center gap-3 px-3 py-2.5 rounded-lg border cursor-pointer select-none transition-colors',
                  unallocated ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted/50',
                )}
              >
                <input
                  type="checkbox"
                  checked={unallocated}
                  readOnly
                  className="w-4 h-4 shrink-0 pointer-events-none"
                />
                <div>
                  <p className="text-sm font-medium">Unallocated</p>
                  <p className="text-xs text-muted-foreground">No specific table — assign from timeline later</p>
                </div>
              </label>
            </div>
          </div>
        </div>

        {/* Footer: the amber box over the buttons */}
        <div className="px-5 py-4 border-t shrink-0 space-y-3">
        {lines.length > 0 && (
          <div className="max-h-40 overflow-y-auto"><LimitsBox lines={lines} testid="manual-limits" onRetry={limits.failed ? limits.retry : undefined} /></div>
        )}
        {walkAsk ? (
          <AskFirst ask={walkAsk} onYes={seatWalkIn} onNo={() => setWalkAsk(null)} testid="manual-walk-in-ask" />
        ) : (
        <div className="flex items-center justify-end gap-2 flex-wrap">
          <button
            onClick={onClose}
            className="text-sm px-4 py-2 border rounded-lg hover:bg-accent touch-manipulation"
          >
            Cancel
          </button>
          <button
            onClick={handleWalkIn}
            disabled={!canConfirm}
            data-testid="manual-walk-in"
            className="text-sm px-4 py-2 border border-green-500 text-green-700 bg-green-50 hover:bg-green-100 rounded-lg disabled:opacity-40 touch-manipulation"
          >
            {lines.length ? 'Walk In past the limits' : 'Walk In'}
          </button>
          <button
            onClick={() => canConfirm && onConfirm({ date, time, tableIds: [...selTableIds], unallocated })}
            disabled={!canConfirm}
            className="text-sm px-4 py-2 bg-primary text-primary-foreground rounded-lg disabled:opacity-40 touch-manipulation"
          >
            Continue to guest details
          </button>
        </div>
        )}
        </div>
      </div>
    </div>
  )
}
