// src/components/bookings/BookingDrawer.jsx
// Redesigned booking detail panel.
//
// Layout (top to bottom):
//   Header : ref # · Cancel (when editing) · Save · ×
//   Guest  : name / email / phone — click anywhere to edit inline
//   Pills  : [Start date & time] → [End time]   (click to expand editor below)
//   Row    : − covers + · [Table ▾]             (covers triggers guest edit; table opens picker)
//   Notes  : guest note (read-only) · operator notes (click to edit)
//   Status : pill buttons
//   Payment: if applicable
//   Delete : destructive confirmation
//
// Touch-friendly: 48 px touch targets, touch-manipulation on every button.
//
// Times are the venue's clock (booking.venue_timezone, venueTime.js), whatever
// the browser's zone is: shown, seeded into the date and time editor, and the
// typed day and times turned back into instants on that clock when saved.
//
// Staff go past the guest limits (BK2): what an edit goes past is named in
// the amber box (LimitsBox.jsx) before saving, and Save reads Save past the
// limits: the date and time edit and the guest edit's covers from GET
// /bookings/limits (with booking_id), the table edit from pickerLines.js.
// The date, time, guest and table edits have the tick that emails the guest
// the new details (notify; on by default for a new start, end or covers);
// a new email the tick that sends the confirmation there (send_confirmation).
// The date and time save runs /move, then /duration, awaited, notify on the
// last request sent, so one email carries the whole change.

import { useState, useRef, useEffect } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
import {
  X, Users, Clock, CreditCard,
  TriangleAlert, Trash2, UserSearch, ChevronDown, Calendar,
  Lock, Unlock,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn, STATUS_LABELS, STATUS_COLOURS } from '@/lib/utils'
import { statusChoices } from '@/components/bookings/statuses'
import { safeZone, venueClock, venueTime, venueInstantIso } from '@/components/bookings/venueTime'
import { useLimits, LimitsBox, EmailTick } from '@/components/bookings/LimitsBox'
import { pickerLines } from '@/components/bookings/pickerLines'
import { addDays } from '@shared/localInfo.js'
import { canEmailGuest, isNewEmail } from '@shared/bookingEmail.js'


const STATUS_DOT = {
  unconfirmed:     'bg-amber-500',
  confirmed:       'bg-blue-500',
  reconfirmed:     'bg-indigo-500',
  pending_payment: 'bg-yellow-500',
  arrived:         'bg-cyan-500',
  seated:          'bg-green-500',
  checked_out:     'bg-gray-400',
  cancelled:       'bg-red-500',
  no_show:         'bg-gray-400',
}

// editMode values:
//   null    — viewing
//   'guest' — editing name / email / phone / covers inline
//   'start' — editing start date + time
//   'end'   — editing end time only
//   'table' — picking table(s)
//   'notes' — editing operator notes

export default function BookingDrawer({ booking, onClose, onUpdated, panelMode = false, inlineMode = false }) {
  const api = useApi()
  // Bookings = View: the booking is shown as it is; nothing opens for
  // editing and the status, lock, refund and delete controls are hidden.
  // Deleting also stays owner / admin on the API.
  const { canManage, isOwnerOrAdmin } = usePermission('bookings')

  const [editMode,      setEditModeRaw]   = useState(null)
  const setEditMode = canManage ? setEditModeRaw : () => {}
  const [confirmDelete, setConfirmDelete] = useState(false)

  // ── Guest fields ───────────────────────────────────────────
  const [guestFields, setGuestFields] = useState({
    guest_name:  booking.guest_name  ?? '',
    guest_email: booking.guest_email ?? '',
    guest_phone: booking.guest_phone ?? '',
    covers:      booking.covers      ?? 2,
  })

  // ── Operator notes ─────────────────────────────────────────
  const [notes, setNotes] = useState(booking.operator_notes ?? '')

  // ── Customer search ────────────────────────────────────────
  const [customerQ,    setCustomerQ]    = useState('')
  const customerQTimer                  = useRef(null)

  const { data: custSuggestions } = useQuery({
    queryKey: ['customers-search', customerQ],
    queryFn:  () => api.get(`/customers?q=${encodeURIComponent(customerQ)}&limit=6`),
    enabled:  editMode === 'guest' && customerQ.length >= 2,
    staleTime: 10_000,
  })

  // Trigger customer search using whatever field was just modified.
  // Called with only the changed value so email editing doesn't silently
  // use the existing name or phone as the query.
  function handleCustSearch(changedValue) {
    clearTimeout(customerQTimer.current)
    if (!changedValue || changedValue.length < 2) {
      setCustomerQ('')
      return
    }
    customerQTimer.current = setTimeout(() => setCustomerQ(changedValue), 300)
  }

  function handleCustomerSelect(c) {
    setGuestFields(p => ({
      ...p,
      guest_name:  c.name  ?? p.guest_name,
      guest_email: c.email ?? '',
      guest_phone: c.phone ?? '',
    }))
    setCustomerQ('')
  }

  // ── Table picker ───────────────────────────────────────────
  const [pickedTableIds, setPickedTableIds] = useState(
    () => new Set(
      Array.isArray(booking.member_table_ids) && booking.member_table_ids.length > 0
        ? booking.member_table_ids.filter(Boolean)
        : booking.table_id ? [booking.table_id] : []
    )
  )

  // ── Start date / time, on the venue's clock ───────────────
  const tz = booking.venue_timezone
  const [rescheduleDate, setRescheduleDate] = useState(() => venueClock(booking.starts_at, tz).date)
  const [rescheduleTime, setRescheduleTime] = useState(() => venueClock(booking.starts_at, tz).time)

  // ── End time ───────────────────────────────────────────────
  const [endTimeValue, setEndTimeValue] = useState(() => venueTime(booking.ends_at, tz))

  // ── Venue rules — controls which statuses are shown ────────
  const { data: rules } = useQuery({
    queryKey: ['rules', booking.venue_id],
    queryFn:  () => api.get(`/venues/${booking.venue_id}/rules`),
  })

  const selectableStatuses = statusChoices(rules, booking.status)

  // ── Tables for picker ─────────────────────────────────────
  const { data: tables = [] } = useQuery({
    queryKey: ['tables', booking.venue_id],
    queryFn:  () => api.get(`/venues/${booking.venue_id}/tables`),
  })
  const { data: combinations = [] } = useQuery({
    queryKey: ['combinations', booking.venue_id],
    queryFn:  () => api.get(`/venues/${booking.venue_id}/combinations`),
  })

  const unallocatedTable = tables.find(t => t.is_unallocated)
  const isCurrentlyUnallocated = !!(
    booking.table_id && unallocatedTable && booking.table_id === unallocatedTable.id
  )

  // Capacity warning for current assignment (shown outside edit mode too)
  const currentTableMax = booking.combination_max_covers ?? booking.table_max_covers ?? null
  const hasCapacityIssue = currentTableMax !== null && booking.covers > currentTableMax

  const currentCovers      = Number(guestFields.covers ?? booking.covers)
  const combinedMaxCovers  = [...pickedTableIds].reduce((sum, id) => {
    const t = tables.find(x => x.id === id)
    return sum + (t?.max_covers ?? 0)
  }, 0)

  // ── What an edit goes past (R1, R5), and the guest's email (R6) ──
  const isDay  = v => /^\d{4}-\d{2}-\d{2}$/.test(v)
  const isTime = v => /^\d{2}:\d{2}/.test(v)
  const wasClock = venueClock(booking.starts_at, tz)
  const startChanged = isDay(rescheduleDate) && isTime(rescheduleTime)
    && (rescheduleDate !== wasClock.date || rescheduleTime.slice(0, 5) !== wasClock.time)
  const endChanged = isTime(endTimeValue) && endTimeValue.slice(0, 5) !== venueTime(booking.ends_at, tz)
  const coversChanged = Number(guestFields.covers) >= 1 && Number(guestFields.covers) !== Number(booking.covers)
  // The date and time edit: the new start (the end change is not a limit).
  const timeLimits = useLimits({
    venueId: booking.venue_id, date: rescheduleDate, time: rescheduleTime, covers: booking.covers,
    bookingId: booking.id, enabled: editMode === 'datetime' && startChanged,
  })
  // The guest edit's covers: the booking's own day and time, the new covers.
  const guestLimits = useLimits({
    venueId: booking.venue_id, date: wasClock.date, time: wasClock.time, covers: guestFields.covers,
    bookingId: booking.id, enabled: editMode === 'guest' && coversChanged,
  })
  const tableLines = editMode === 'table' && !(unallocatedTable && pickedTableIds.size === 1 && pickedTableIds.has(unallocatedTable.id))
    ? pickerLines([...pickedTableIds], booking.covers, tables, combinations)
    : []
  const editLines = editMode === 'datetime' ? timeLimits.lines
    : editMode === 'guest' ? guestLimits.lines
    : editMode === 'table' ? tableLines : []
  const editLoading = (editMode === 'datetime' && timeLimits.loading) || (editMode === 'guest' && guestLimits.loading)

  const newStartIso = startChanged ? venueInstantIso(rescheduleDate, rescheduleTime, tz) : booking.starts_at
  const [notifyTime,  setNotifyTime]  = useState(true)
  const [notifyGuest, setNotifyGuest] = useState(null)   // null: on when the covers change
  const [confirmNew,  setConfirmNew]  = useState(true)
  const [notifyTable, setNotifyTable] = useState(false)
  // Each edit starts from R6's defaults, after a save as after a cancel: the
  // drawer stays open across saves, and a tick left from the last edit must
  // not carry over to the next.
  useEffect(() => {
    setNotifyTime(true)
    setNotifyGuest(null)
    setConfirmNew(true)
    setNotifyTable(false)
  }, [editMode])
  const typedEmail = String(guestFields.guest_email ?? '').trim()
  const emailOk = !typedEmail || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(typedEmail)
  const newEmail = emailOk && isNewEmail(booking, typedEmail)
  const offerConfirm = newEmail && canEmailGuest(booking, { email: typedEmail })
  const offerGuestNotify = !offerConfirm && canEmailGuest(booking, { email: emailOk ? (typedEmail || null) : booking.guest_email })
  const guestNotifyOn = notifyGuest ?? coversChanged
  const offerTimeNotify = (startChanged || endChanged) && canEmailGuest(booking, { startsAt: newStartIso })
  const offerTableNotify = canEmailGuest(booking)

  function toggleTable(id) {
    setPickedTableIds(prev => {
      const next = new Set(prev)
      // Deselect unallocated when picking a real table
      if (unallocatedTable) next.delete(unallocatedTable.id)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // ── Display helpers (the venue's clock) ────────────────────
  function fmtDate(iso) {
    return new Date(iso).toLocaleDateString('en-GB', { timeZone: safeZone(tz), weekday: 'short', day: 'numeric', month: 'short' })
  }
  function fmtTime(iso) {
    return venueTime(iso, tz)
  }

  // ── Mutations ──────────────────────────────────────────────
  const statusMutation = useMutation({
    mutationFn: (status) => api.patch(`/bookings/${booking.id}/status`, { status }),
    onSuccess:  onUpdated,
  })

  const notesMutation = useMutation({
    mutationFn: () => api.patch(`/bookings/${booking.id}/notes`, { operator_notes: notes }),
    onSuccess:  () => { setEditMode(null); onUpdated() },
  })

  const guestMutation = useMutation({
    mutationFn: (data) => api.patch(`/bookings/${booking.id}/guest`, data),
    onSuccess:  () => { setEditMode(null); onUpdated() },
  })

  const tablesMutation = useMutation({
    mutationFn: (data) => {
      if (data.target_table_id) {
        return api.patch(`/bookings/${booking.id}/relocate`, data)
      }
      return api.patch(`/bookings/${booking.id}/tables`, data)
    },
    onSuccess: () => { setEditMode(null); onUpdated() },
  })

  const lockMutation = useMutation({
    mutationFn: (locked) => api.patch(`/bookings/${booking.id}/lock`, { locked }),
    onSuccess:  () => onUpdated(),
  })

  // Deposit refunds (services/depositSvc.js): all that is left, or a part.
  const [refund, setRefund] = useState(null)   // null | { amount: 'text' }
  const refundMutation = useMutation({
    mutationFn: (amount_pence) => api.post(`/payments/${booking.payment_id}/refund`, amount_pence ? { amount_pence } : {}),
    onSuccess:  () => { setRefund(null); onUpdated() },
  })

  // The date and time save is one request, so one email carries the whole
  // change (R6) and a refusal leaves the booking as it was: /move with the
  // new start, and the new end with it when that changed too; /duration for
  // a new end alone.
  const dateTimeMutation = useMutation({
    mutationFn: ({ startsAt, endsAt, notify }) => {
      const tell = notify ? { notify: true } : {}
      if (startsAt) {
        return api.patch(`/bookings/${booking.id}/move`, {
          table_id:  booking.table_id,
          starts_at: startsAt,
          ...(endsAt ? { ends_at: endsAt } : {}),
          ...tell,
        })
      }
      return api.patch(`/bookings/${booking.id}/duration`, { ends_at: endsAt, ...tell })
    },
    onSuccess: () => { setEditMode(null); onUpdated() },
  })

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/bookings/${booking.id}`),
    onSuccess:  () => { onUpdated(); onClose() },
  })

  // ── Save handlers ──────────────────────────────────────────
  function handleGuestSave() {
    const payload = {}
    if (guestFields.guest_name  !== booking.guest_name)  payload.guest_name  = guestFields.guest_name
    // A blank box is sent blank: the API stores no email (NULL).
    if (guestFields.guest_email !== (booking.guest_email ?? '')) payload.guest_email = guestFields.guest_email
    if (guestFields.guest_phone !== (booking.guest_phone ?? ''))
      payload.guest_phone = guestFields.guest_phone || null
    if (Number(guestFields.covers) !== booking.covers)   payload.covers      = Number(guestFields.covers)
    if (!Object.keys(payload).length) { setEditMode(null); return }
    if (offerConfirm && confirmNew) payload.send_confirmation = true
    else if (offerGuestNotify && guestNotifyOn) payload.notify = true
    guestMutation.mutate(payload)
  }

  // Unified save for the datetime editor — fires move and/or duration
  // mutations depending on which values actually changed. The day and times
  // typed are the venue's wall clock, turned into instants on it. What
  // changed is decided on the wall-clock text, against the booking's own,
  // before any instant is made: on the autumn clock change a wall time
  // happens twice and zonedInstant() picks the later one, so a booking in
  // the first of the two hours would never make its own instant again and
  // an untouched Save would move it an hour.
  function handleDateTimeSave() {
    if (!isTime(endTimeValue)) return
    if (!startChanged && !endChanged) { setEditMode(null); return }

    // The end is on the start's venue day: the new start's when the start
    // changes, else the booking's own. An end at or before the start is the
    // next day (a booking past midnight).
    const day   = startChanged ? rescheduleDate : wasClock.date
    const start = new Date(startChanged ? newStartIso : booking.starts_at)
    let newEnd = null
    if (endChanged) {
      newEnd = new Date(venueInstantIso(day, endTimeValue, tz))
      if (newEnd <= start) newEnd = new Date(venueInstantIso(addDays(day, 1), endTimeValue, tz))
    }

    dateTimeMutation.mutate({
      startsAt: startChanged ? new Date(newStartIso).toISOString() : null,
      endsAt:   newEnd ? newEnd.toISOString() : null,
      notify:   offerTimeNotify && notifyTime,
    })
  }

  function handleTableSave() {
    if (pickedTableIds.size === 0) return
    const ids = [...pickedTableIds]
    // If unallocated is selected, assign directly without relocate
    const tell = offerTableNotify && notifyTable ? { notify: true } : {}
    if (unallocatedTable && ids.length === 1 && ids[0] === unallocatedTable.id) {
      tablesMutation.mutate({ table_ids: ids, ...tell })
    } else if (ids.length === 1) {
      tablesMutation.mutate({ target_table_id: ids[0], starts_at: booking.starts_at, ...tell })
    } else {
      tablesMutation.mutate({ table_ids: ids, ...tell })
    }
  }

  // ── Header save action ─────────────────────────────────────
  const headerAction = (() => {
    if (editMode === 'notes') return {
      label:    notesMutation.isPending    ? 'Saving…'  : 'Save notes',
      onClick:  () => notesMutation.mutate(),
      disabled: notesMutation.isPending,
    }
    const past = editLines.length > 0
    if (editMode === 'guest') return {
      label:    guestMutation.isPending    ? 'Saving…'  : past ? 'Save past the limits' : 'Save details',
      onClick:  handleGuestSave,
      disabled: guestMutation.isPending || editLoading,
    }
    if (editMode === 'table') return {
      label:    tablesMutation.isPending   ? 'Saving…'  : past ? 'Save past the limits' : 'Assign table',
      onClick:  handleTableSave,
      disabled: tablesMutation.isPending || pickedTableIds.size === 0,
    }
    if (editMode === 'datetime') return {
      label:    dateTimeMutation.isPending ? 'Saving…' : past ? 'Save past the limits' : 'Save',
      onClick:  handleDateTimeSave,
      disabled: dateTimeMutation.isPending || editLoading,
    }
    return null
  })()

  function cancelEdit() {
    setEditMode(null)
    setGuestFields({
      guest_name:  booking.guest_name  ?? '',
      guest_email: booking.guest_email ?? '',
      guest_phone: booking.guest_phone ?? '',
      covers:      booking.covers      ?? 2,
    })
    setNotes(booking.operator_notes ?? '')
    setCustomerQ('')
    const s = venueClock(booking.starts_at, tz)
    setRescheduleDate(s.date)
    setRescheduleTime(s.time)
    setEndTimeValue(venueTime(booking.ends_at, tz))
  }

  return (
    <>
      {/* Backdrop — overlay mode only */}
      {!panelMode && !inlineMode && (
        <div className="fixed inset-0 bg-black/20 z-40" onClick={onClose} />
      )}

      <div className={cn(
        'relative bg-background border-l flex flex-col overflow-hidden',
        inlineMode
          ? 'w-[420px] shrink-0 h-full'
          : 'fixed right-0 top-0 bottom-0 w-full sm:w-[420px]',
        !inlineMode && (panelMode ? 'z-30' : 'z-50 shadow-xl'),
      )}>

        {/* ── Header ───────────────────────────────────────── */}
        <div className="flex items-center px-4 h-14 border-b shrink-0 gap-2">
          <p className="text-xs font-mono text-muted-foreground shrink-0 mr-auto">
            #{booking.reference}
          </p>
          {editMode && (
            <>
              <button
                onClick={cancelEdit}
                className="text-sm px-3 min-h-[48px] rounded-lg border text-muted-foreground touch-manipulation"
              >
                Cancel
              </button>
              {headerAction && (
                <button
                  onClick={headerAction.onClick}
                  disabled={headerAction.disabled}
                  data-testid="drawer-save"
                  className="text-sm px-3 min-h-[48px] bg-primary text-primary-foreground rounded-lg disabled:opacity-40 whitespace-nowrap touch-manipulation"
                >
                  {headerAction.label}
                </button>
              )}
            </>
          )}
          <button onClick={onClose} aria-label="Close" data-testid="drawer-close" className="p-2 rounded-lg hover:bg-accent touch-manipulation">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">

          {/* ── Guest block — click to edit ───────────────── */}
          <div
            className={cn(
              'px-5 py-4 border-b transition-colors',
              editMode === 'guest'
                ? 'bg-muted/20'
                : 'cursor-pointer hover:bg-muted/30',
            )}
            onClick={() => editMode === null && setEditMode('guest')}
          >
            {editMode === 'guest' ? (
              <div className="space-y-3" onClick={e => e.stopPropagation()}>
                <InlineInput
                  label="Name"
                  value={guestFields.guest_name}
                  autoFocus
                  onChange={v => {
                    setGuestFields(p => ({ ...p, guest_name: v }))
                    handleCustSearch(v)
                  }}
                  onBlur={() => setTimeout(() => setCustomerQ(''), 200)}
                />
                <InlineInput
                  label="Email"
                  type="email"
                  value={guestFields.guest_email}
                  onChange={v => {
                    setGuestFields(p => ({ ...p, guest_email: v }))
                    handleCustSearch(v)
                  }}
                  onBlur={() => setTimeout(() => setCustomerQ(''), 200)}
                />
                <InlineInput
                  label="Phone"
                  type="tel"
                  value={guestFields.guest_phone}
                  placeholder="+44 7700 900000"
                  onChange={v => {
                    setGuestFields(p => ({ ...p, guest_phone: v }))
                    handleCustSearch(v)
                  }}
                  onBlur={() => setTimeout(() => setCustomerQ(''), 200)}
                />
                {offerConfirm && (
                  <EmailTick on={confirmNew} onChange={setConfirmNew} label="Send the booking confirmation to the new address" testid="drawer-confirm-tick" />
                )}
                {offerGuestNotify && (
                  <EmailTick on={guestNotifyOn} onChange={setNotifyGuest} email={typedEmail || booking.guest_email} testid="drawer-guest-notify" />
                )}
                <LimitsBox lines={guestLimits.lines} testid="drawer-guest-limits" onRetry={guestLimits.failed ? guestLimits.retry : undefined} />
                {guestMutation.isError && (
                  <p className="text-xs text-destructive">
                    {guestMutation.error?.message ?? 'Failed to save'}
                  </p>
                )}
              </div>
            ) : (
              <>
                <p className="font-semibold text-base leading-tight" data-testid="drawer-guest-name">{booking.guest_name}</p>
                <p className="text-sm text-muted-foreground mt-0.5" data-testid="drawer-guest-email">{booking.guest_email || 'No email'}</p>
                {booking.guest_phone && (
                  <p className="text-sm text-muted-foreground">{booking.guest_phone}</p>
                )}
              </>
            )}
          </div>

          <div className="px-5 py-4 space-y-5">

            {/* ── Date / time ───────────────────────────────── */}
            {editMode === 'datetime' ? (
              /* Edit mode — single inline card with all three pickers */
              <div className="bg-muted/30 rounded-xl p-3 space-y-3">
                <div className="flex gap-2 flex-wrap">
                  <div className="flex-1 min-w-[120px]">
                    <label className="text-[11px] text-muted-foreground block mb-1">Date</label>
                    <input
                      type="date"
                      value={rescheduleDate}
                      onChange={e => setRescheduleDate(e.target.value)}
                      onClick={e => { try { e.target.showPicker() } catch (_) {} }}
                      className="w-full text-sm border rounded-lg px-2.5 py-2 outline-none focus:border-primary bg-background touch-manipulation"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted-foreground block mb-1">Start</label>
                    <input
                      type="time"
                      step="60"
                      value={rescheduleTime}
                      onChange={e => setRescheduleTime(e.target.value)}
                      className="text-sm border rounded-lg px-2.5 py-2 outline-none focus:border-primary bg-background touch-manipulation"
                    />
                  </div>
                  <div className="flex items-end pb-2 text-muted-foreground text-sm select-none">→</div>
                  <div>
                    <label className="text-[11px] text-muted-foreground block mb-1">End</label>
                    <input
                      type="time"
                      step="60"
                      value={endTimeValue}
                      min={rescheduleTime}
                      onChange={e => setEndTimeValue(e.target.value)}
                      className="text-sm border rounded-lg px-2.5 py-2 outline-none focus:border-primary bg-background touch-manipulation"
                    />
                  </div>
                </div>
                {offerTimeNotify && (
                  <EmailTick on={notifyTime} onChange={setNotifyTime} email={booking.guest_email} testid="drawer-time-notify" />
                )}
                <LimitsBox lines={timeLimits.lines} testid="drawer-time-limits" onRetry={timeLimits.failed ? timeLimits.retry : undefined} />
                {dateTimeMutation.isError && (
                  <p className="text-xs text-destructive">
                    {dateTimeMutation.error?.message ?? 'Failed to save'}
                  </p>
                )}
              </div>
            ) : (
              /* View mode — two clickable pills */
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  onClick={() => setEditMode('datetime')}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full text-sm border border-border hover:border-primary/50 hover:bg-muted/50 transition-colors touch-manipulation"
                >
                  <Calendar className="w-3.5 h-3.5 shrink-0" />
                  {fmtDate(booking.starts_at)}, {fmtTime(booking.starts_at)}
                </button>
                <span className="text-muted-foreground text-sm select-none">→</span>
                <button
                  onClick={() => setEditMode('datetime')}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-full text-sm border border-border hover:border-primary/50 hover:bg-muted/50 transition-colors touch-manipulation"
                >
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  {fmtTime(booking.ends_at)}
                </button>
              </div>
            )}

            {/* ── Covers stepper + Table pill ───────────────── */}
            <div className="flex items-center gap-3 flex-wrap">
              {/* Covers stepper */}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setGuestFields(p => ({ ...p, covers: Math.max(1, Number(p.covers) - 1) }))
                    setEditMode('guest')
                  }}
                  className="w-10 h-10 rounded-lg border text-lg font-bold flex items-center justify-center hover:bg-accent active:bg-accent/80 touch-manipulation select-none"
                >−</button>
                <div className="flex items-center gap-1.5 text-sm min-w-0">
                  <Users className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <input
                    type="tel"
                    inputMode="numeric"
                    value={guestFields.covers}
                    onChange={e => {
                      const v = parseInt(e.target.value, 10)
                      if (!isNaN(v) && v >= 1 && v <= 99)
                        setGuestFields(p => ({ ...p, covers: v }))
                      else if (e.target.value === '')
                        setGuestFields(p => ({ ...p, covers: '' }))
                    }}
                    onBlur={e => {
                      const v = parseInt(e.target.value, 10)
                      setGuestFields(p => ({ ...p, covers: isNaN(v) || v < 1 ? 1 : v }))
                      setEditMode('guest')
                    }}
                    onClick={() => setEditMode('guest')}
                    className="w-10 text-center text-sm font-semibold tabular-nums border-b border-transparent focus:border-primary outline-none bg-transparent touch-manipulation"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setGuestFields(p => ({ ...p, covers: Math.min(99, Number(p.covers) + 1) }))
                    setEditMode('guest')
                  }}
                  className="w-10 h-10 rounded-lg border text-lg font-bold flex items-center justify-center hover:bg-accent active:bg-accent/80 touch-manipulation select-none"
                >+</button>
              </div>

              {/* Table pill */}
              <button
                onClick={() => setEditMode(m => m === 'table' ? null : 'table')}
                className={cn(
                  'flex items-center gap-1.5 px-3 py-2 rounded-full text-sm border transition-colors touch-manipulation',
                  editMode === 'table'
                    ? 'border-primary bg-primary/5 text-primary'
                    : 'border-border hover:border-primary/50 hover:bg-muted/50',
                )}
              >
                {isCurrentlyUnallocated
                  ? <span className="text-orange-700 font-medium">Unallocated</span>
                  : (booking.combination_name ?? booking.table_label ?? '—')
                }
                <ChevronDown className="w-3.5 h-3.5 shrink-0" />
              </button>

              {/* Table lock toggle — prevents cascade displacement by /relocate */}
              <button
                onClick={() => lockMutation.mutate(!booking.table_locked)}
                disabled={lockMutation.isPending || !canManage}
                title={booking.table_locked
                  ? 'Table is locked — click to allow the system to move this booking'
                  : 'Table is unlocked — click to prevent the system from moving this booking'}
                className={cn(
                  'w-9 h-9 rounded-full border flex items-center justify-center transition-colors touch-manipulation shrink-0',
                  booking.table_locked
                    ? 'border-amber-400 bg-amber-50 text-amber-600 hover:bg-amber-100'
                    : 'border-border text-muted-foreground hover:bg-muted/50',
                )}
              >
                {booking.table_locked
                  ? <Lock className="w-4 h-4" />
                  : <Unlock className="w-4 h-4" />
                }
              </button>
            </div>

            {/* Always-visible capacity warning (outside edit mode) */}
            {hasCapacityIssue && editMode !== 'table' && (
              <div className="flex items-start gap-2 text-xs text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2.5 mt-1">
                <TriangleAlert className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                <span>Table seats up to {currentTableMax} — booking has {booking.covers} covers</span>
              </div>
            )}

            {/* Table picker */}
            {editMode === 'table' && (
              <div className="space-y-2">
                <LimitsBox lines={tableLines} testid="drawer-table-limits" />
                {offerTableNotify && (
                  <EmailTick on={notifyTable} onChange={setNotifyTable} email={booking.guest_email} testid="drawer-table-notify" />
                )}
                {tables.length === 0 ? (
                  <p className="text-xs text-muted-foreground">Loading tables…</p>
                ) : (
                  <div className="space-y-1.5">
                    {/* Unallocated option */}
                    {unallocatedTable && (
                      <label
                        className={cn(
                          'flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 cursor-pointer text-sm transition-colors',
                          pickedTableIds.has(unallocatedTable.id)
                            ? 'border-orange-400 bg-orange-50'
                            : 'border-transparent bg-muted/50 hover:bg-muted',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="accent-primary w-4 h-4 shrink-0"
                          checked={pickedTableIds.has(unallocatedTable.id)}
                          onChange={() => {
                            setPickedTableIds(new Set([unallocatedTable.id]))
                          }}
                        />
                        <span className="font-medium text-orange-700">Unallocated</span>
                        <span className="text-xs text-muted-foreground ml-auto shrink-0">No table</span>
                      </label>
                    )}
                    {tables.filter(t => t.is_active && !t.is_unallocated).map(t => {
                      const selected = pickedTableIds.has(t.id)
                      return (
                        <label
                          key={t.id}
                          className={cn(
                            'flex items-center gap-3 px-3 py-2.5 rounded-xl border-2 cursor-pointer text-sm transition-colors',
                            selected
                              ? 'border-primary bg-primary/5'
                              : 'border-transparent bg-muted/50 hover:bg-muted',
                          )}
                        >
                          <input
                            type="checkbox"
                            className="accent-primary w-4 h-4 shrink-0"
                            checked={selected}
                            onChange={() => toggleTable(t.id)}
                          />
                          <span className="font-medium">{t.label}</span>
                          {t.section_name && (
                            <span className="text-xs text-muted-foreground">{t.section_name}</span>
                          )}
                          <span className="text-xs text-muted-foreground ml-auto shrink-0">
                            {t.min_covers}–{t.max_covers} cov
                          </span>
                        </label>
                      )
                    })}
                  </div>
                )}
                {pickedTableIds.size > 1 && (
                  <p className="text-xs text-muted-foreground">
                    Combined: up to {combinedMaxCovers} covers
                    {currentCovers <= combinedMaxCovers && <span className="text-green-700 ml-1">✓</span>}
                  </p>
                )}
                {tablesMutation.isError && (
                  <p className="text-xs text-destructive">
                    {tablesMutation.error?.message ?? 'Failed to assign table'}
                  </p>
                )}
              </div>
            )}

            {/* ── Guest note (read-only, from widget) ──────── */}
            {booking.guest_notes && (
              <div className="text-sm text-muted-foreground bg-muted rounded-lg p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wide mb-1">Guest note</p>
                {booking.guest_notes}
              </div>
            )}

            {/* ── Operator notes ────────────────────────────── */}
            <div>
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Notes</p>
              {editMode === 'notes' ? (
                <div className="space-y-2">
                  <textarea
                    value={notes}
                    onChange={e => setNotes(e.target.value)}
                    className="w-full text-sm border rounded-lg p-3 resize-none min-h-24 outline-none focus:border-primary"
                    placeholder="Internal notes…"
                    autoFocus
                  />
                  {notesMutation.isError && (
                    <p className="text-xs text-destructive">
                      {notesMutation.error?.message ?? 'Failed to save'}
                    </p>
                  )}
                </div>
              ) : (
                <div
                  onClick={() => setEditMode('notes')}
                  className="text-sm text-muted-foreground cursor-text min-h-10 hover:bg-muted rounded-lg p-2 -mx-2 transition-colors"
                >
                  {notes || <span className="italic">{canManage ? 'Tap to add notes…' : 'No notes'}</span>}
                </div>
              )}
            </div>

            {/* ── Status buttons ────────────────────────────── */}
            <div>
              <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Status</p>
              <div className="flex flex-wrap gap-2">
                {selectableStatuses.map(s => {
                  const isActive = s === booking.status
                  return (
                    <button
                      key={s}
                      onClick={() => !isActive && statusMutation.mutate(s)}
                      disabled={statusMutation.isPending || (!canManage && !isActive)}
                      className={cn(
                        'flex items-center gap-1.5 px-3 py-2 rounded-full text-xs font-semibold touch-manipulation transition-all disabled:opacity-50',
                        isActive
                          ? cn(STATUS_COLOURS[s], 'ring-2 ring-offset-1 ring-current/60 cursor-default')
                          : 'bg-muted text-muted-foreground hover:bg-muted/60',
                      )}
                    >
                      <span className={cn(
                        'w-2 h-2 rounded-full shrink-0',
                        isActive ? STATUS_DOT[s] : 'bg-current opacity-40',
                      )} />
                      {statusMutation.isPending && isActive ? 'Updating…' : STATUS_LABELS[s]}
                    </button>
                  )
                })}
              </div>
              {statusMutation.isError && (
                <p className="text-xs text-destructive mt-2">
                  {statusMutation.error?.message ?? 'Failed to update status'}
                </p>
              )}
            </div>

            {/* ── Deposit ───────────────────────────────────── */}
            {booking.payment_id && (() => {
              const cur = booking.payment_currency || 'GBP'
              const fmt = v => { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur }).format(Number(v) || 0) } catch { return (Number(v) || 0).toFixed(2) } }
              const paid = Number(booking.payment_amount) || 0
              const back = Number(booking.payment_refunded) || 0
              const left = Math.round((paid - back) * 100)
              const hours = booking.payment_refund_hours_before
              const typed = refund ? Math.round(Number(String(refund.amount).replace(',', '.')) * 100) : 0
              const typedOk = refund && (refund.amount === '' || (typed > 0 && typed <= left))
              return (
                <div data-testid="drawer-deposit">
                  <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide mb-2">Deposit</p>
                  <div className="flex items-center gap-2 text-sm">
                    <CreditCard className="w-4 h-4 text-muted-foreground shrink-0" />
                    <span>
                      {fmt(paid)} paid
                      {back > 0 && <span className="text-muted-foreground"> · {booking.payment_status === 'refunded' ? 'refunded' : fmt(back) + ' refunded'}</span>}
                    </span>
                  </div>
                  {booking.payment_status !== 'refunded' && (
                    <p className="text-xs text-muted-foreground mt-1">
                      {hours == null ? 'Kept if the guest cancels.' : 'Refunded by itself if the guest cancels at least ' + hours + (hours === 1 ? ' hour' : ' hours') + ' before.'}
                    </p>
                  )}
                  {canManage && isOwnerOrAdmin && left > 0 && !refund && (
                    <button
                      onClick={() => setRefund({ amount: '' })}
                      className="mt-2 min-h-[44px] px-3 rounded-md border text-sm text-destructive touch-manipulation"
                      data-testid="drawer-refund"
                    >
                      Refund…
                    </button>
                  )}
                  {refund && (
                    <div className="mt-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 space-y-2">
                      <label className="block text-xs text-muted-foreground" htmlFor="refund-amount">
                        Amount to refund (empty = all {fmt(left / 100)})
                      </label>
                      <input
                        id="refund-amount"
                        type="text" inputMode="decimal" placeholder={(left / 100).toFixed(2)}
                        value={refund.amount}
                        onChange={e => setRefund({ amount: e.target.value })}
                        className="w-32 border rounded-md px-3 py-2 text-sm min-h-[44px]"
                        data-testid="drawer-refund-amount"
                      />
                      {!typedOk && <p className="text-xs text-destructive">Up to {fmt(left / 100)}</p>}
                      <p className="text-sm">
                        Refund {refund.amount === '' ? fmt(left / 100) : typedOk ? fmt(typed / 100) : '…'} to the guest&apos;s card?
                      </p>
                      <div className="flex gap-2">
                        <button
                          onClick={() => refundMutation.mutate(refund.amount === '' ? null : typed)}
                          disabled={!typedOk || refundMutation.isPending}
                          className="min-h-[44px] px-3 rounded-md bg-destructive text-white text-sm disabled:opacity-50 touch-manipulation"
                          data-testid="drawer-refund-yes"
                        >
                          {refundMutation.isPending ? 'Refunding…' : 'Yes, refund'}
                        </button>
                        <button
                          onClick={() => { setRefund(null); refundMutation.reset() }}
                          className="min-h-[44px] px-3 rounded-md border text-sm touch-manipulation"
                        >
                          Cancel
                        </button>
                      </div>
                      {refundMutation.isError && <p className="text-xs text-destructive">{refundMutation.error?.message}</p>}
                    </div>
                  )}
                </div>
              )
            })()}

            {/* ── Delete booking ────────────────────────────── */}
            {canManage && isOwnerOrAdmin && <div className="pt-2 border-t">
              {!confirmDelete ? (
                <button
                  onClick={() => setConfirmDelete(true)}
                  className="flex items-center gap-2 text-sm text-destructive hover:text-destructive/80 touch-manipulation py-1"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete booking
                </button>
              ) : (
                <div className="rounded-lg border border-destructive/40 bg-destructive/5 p-4 space-y-3">
                  <p className="text-sm font-medium text-destructive">
                    Permanently delete this booking?
                  </p>
                  <p className="text-xs text-muted-foreground">
                    This cannot be undone. The booking record will be removed completely.
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={() => deleteMutation.mutate()}
                      disabled={deleteMutation.isPending}
                      className="flex-1 py-2 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 touch-manipulation"
                    >
                      {deleteMutation.isPending ? 'Deleting…' : 'Yes, delete'}
                    </button>
                    <button
                      onClick={() => setConfirmDelete(false)}
                      disabled={deleteMutation.isPending}
                      className="flex-1 py-2 rounded-lg border text-sm touch-manipulation"
                    >
                      Cancel
                    </button>
                  </div>
                  {deleteMutation.isError && (
                    <p className="text-xs text-destructive">
                      {deleteMutation.error?.message ?? 'Delete failed'}
                    </p>
                  )}
                </div>
              )}
            </div>}

          </div>
        </div>

      </div>

      {/* ── Customer suggestion panel ─────────────────────────────
          Rendered OUTSIDE the overflow-hidden drawer div as a fixed
          sibling so it is never clipped. Appears to the left of the
          420 px drawer on sm+ screens; hidden on mobile (no room). */}
      {custSuggestions?.length > 0 && editMode === 'guest' && (
        <div className="hidden sm:block fixed right-[420px] top-14 w-64 bg-background rounded-xl shadow-2xl border z-[60] overflow-hidden max-h-[60vh] mr-2">
          <p className="text-[10px] text-muted-foreground font-medium px-3 pt-2 pb-1 flex items-center gap-1">
            <UserSearch className="w-3 h-3" />Customer match
          </p>
          {custSuggestions.slice(0, 6).map(c => (
            <button
              key={c.id}
              type="button"
              onMouseDown={e => e.preventDefault()}
              onClick={() => handleCustomerSelect(c)}
              className="w-full text-left px-3 py-2 hover:bg-accent transition-colors touch-manipulation border-t border-border/40"
            >
              <p className="text-sm font-medium">{c.name}</p>
              <p className="text-xs text-muted-foreground">{[c.email, c.phone].filter(Boolean).join(' · ')}</p>
            </button>
          ))}
        </div>
      )}
    </>
  )
}

// ── Sub-components ───────────────────────────────────────────────

function InlineInput({ label, value, onChange, onBlur, type = 'text', placeholder, autoFocus = false }) {
  return (
    <div>
      <label className="text-[11px] text-muted-foreground block mb-0.5">{label}</label>
      <input
        type={type}
        value={value}
        onChange={e => onChange(e.target.value)}
        onBlur={onBlur}
        placeholder={placeholder}
        autoFocus={autoFocus}
        className="w-full text-sm bg-transparent border-b border-border pb-1 outline-none focus:border-primary transition-colors"
      />
    </div>
  )
}
