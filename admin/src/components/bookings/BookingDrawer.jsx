// src/components/bookings/BookingDrawer.jsx
//
// One booking in the office: beside the list or the Timeline (inlineMode), or
// in a panel over the page (the Timeline without its side panel, Pepper's
// booking form).
//   - its status first: the step that usually comes next as the big button,
//     every other status under it. Cancelled asks (statusAsk() in statuses.js)
//   - then what it is, a row each: when, which table, who, notes. A tap on a
//     row opens its editor in its place, with Save under it. The editors are
//     the phone's too (editors.jsx): what a change goes past is named before
//     saving, and the ticks email the guest
//   - the deposit, and Delete for owners and admins
// Bookings = View: the same rows, nothing opens and nothing changes.
//
// Times are the venue's clock (booking.venue_timezone, venueTime.js), whatever
// the browser's zone is. `onUpdated(row)` gets the API's row after a change.

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Armchair, CalendarDays, CreditCard, Mail, Pencil, Phone, StickyNote, Trash2, TriangleAlert, User, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn, STATUS_LABELS, STATUS_COLOURS } from '@/lib/utils'
import { Ask, Btn, Check, Drawer, ErrorNote, Field, IconBtn, Note, inputCls } from '@/components/kit'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { statusChoices, statusAsk, nextStatus, STATUS_ACTIONS } from '@/components/bookings/statuses'
import { safeZone, venueDay, venueTime, venueToday } from '@/components/bookings/venueTime'
import { allergyIn, guestsText, movedLine, placeText } from '@/components/bookings/bookingText'
import {
  useVenueTables, useFreshBooking, useEditing, lengthText, GuestEditor, TimeEditor, TableEditor, NotesEditor,
} from '@/components/bookings/editors'
import { WalkInChip } from '@/components/bookings/walkIn'
import { GuestAnswerChip } from '@/components/bookings/guestAnswer'
import DepositRequestPanel, { DepositChip } from '@/components/bookings/DepositRequestPanel'

const dayText = (iso, tz) => new Date(iso).toLocaleDateString('en-GB', { timeZone: safeZone(tz), weekday: 'long', day: 'numeric', month: 'long' })

export default function BookingDrawer({ booking: given, onClose, onUpdated, inlineMode = false }) {
  const leave = useLeaveQuestion()
  const [booking, keep] = useFreshBooking(given)
  const sub = (
    <span className="inline-flex flex-wrap items-center gap-2">
      <span className="tabular-nums">#{booking.reference}</span>
      <WalkInChip booking={booking} />
      <GuestAnswerChip booking={booking} />
      <DepositChip booking={booking} />
    </span>
  )
  const body = <Details booking={booking} keep={keep} onUpdated={onUpdated} onClose={onClose} />
  // The editors say what isn't saved (useUnsavedWork), so every way out asks when one holds something, and only then.
  if (!inlineMode) return <Drawer title={booking.guest_name} subtitle={sub} dirty={false} onClose={() => leave(onClose)}>{body}</Drawer>
  return (
    <aside className="h-full w-full bg-background flex flex-col overflow-hidden" aria-label={booking.guest_name} data-testid="booking-panel"
      onKeyDown={e => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); leave(onClose) } }}>
      <div className="flex items-start gap-2 pl-5 pr-2 pt-3 pb-2 shrink-0">
        <div className="flex-1 min-w-0 pt-1.5">
          <h2 className="text-xl font-extrabold leading-tight break-words" data-testid="drawer-guest-name">{booking.guest_name}</h2>
          <div className="text-sm text-muted-foreground mt-1">{sub}</div>
        </div>
        <IconBtn icon={X} label="Close" onClick={() => leave(onClose)} data-testid="drawer-close" />
      </div>
      <div className="flex-1 overflow-y-auto px-5 pb-6 pt-2 space-y-4">{body}</div>
    </aside>
  )
}

function Details({ booking, keep, onUpdated, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // Deleting and refunds stay with owners and admins on the API too.
  const { canManage, isOwnerOrAdmin } = usePermission('bookings')
  const tz = booking.venue_timezone
  const { data: rules } = useQuery({ queryKey: ['rules', booking.venue_id], queryFn: () => api.get(`/venues/${booking.venue_id}/rules`) })
  const { data: tables = [] } = useVenueTables(booking.venue_id)
  const { editing, at, open, close, mine, stale, loadLatest } = useEditing(booking)
  const [moved, setMoved] = useState([])        // the bookings the last table save moved
  const done = row => {
    keep(row)
    mine(row)
    qc.invalidateQueries({ queryKey: ['bookings', booking.venue_id] })
    onUpdated?.(row)
  }
  const saved = (row, { displaced } = {}) => { setMoved(displaced ?? []); close(); done(row) }
  const lock = useMutation({ mutationFn: locked => api.patch(`/bookings/${booking.id}/lock`, { locked }), onSuccess: done })

  // A cancelled booking has no table to keep: it is put back first.
  const canEdit = canManage && booking.status !== 'cancelled'
  const editor = { booking, tz, onSaved: saved, onCancel: close, office: true }
  const row = { editing, canEdit, onOpen: key => { setMoved([]); open(key) } }
  const max = booking.combination_max_covers ?? booking.table_max_covers ?? null
  const cancelable = !['cancelled', 'no_show', 'checked_out'].includes(booking.status)

  return (
    <>
      <Status booking={booking} rules={rules} tz={tz} canManage={canManage} onDone={done} />

      {stale && (
        <Note testid="drawer-changed" className="flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[10rem]">Changed on another device.</span>
          <Btn onClick={loadLatest}>Load the latest</Btn>
        </Note>
      )}
      {moved.length > 0 && (
        <Note testid="drawer-moved">{moved.map(d => <p key={d.id}>{movedLine(d, tables, qc.getQueryData(['bookings', booking.venue_id, venueDay(booking.starts_at, tz)]))}</p>)}</Note>
      )}

      <div className="rounded-xl bg-muted p-2 space-y-1">
        <Fact {...row} name="time" icon={CalendarDays} what="the day, time or guests"
          title={dayText(booking.starts_at, tz) + ', ' + venueTime(booking.starts_at, tz)}
          text={guestsText(booking.covers) + ', until ' + venueTime(booking.ends_at, tz) + ' (' + lengthText(booking.starts_at, booking.ends_at) + ')'}>
          <TimeEditor key={at} {...editor} tables={tables} />
        </Fact>
        <Fact {...row} name="table" icon={Armchair} what="the table"
          title={placeText(booking, tables)}
          text={[booking.section_name, booking.table_locked && 'kept on this table'].filter(Boolean).join(', ')}
          note={max != null && booking.covers > max && (
            <span className="flex items-start gap-1.5 text-sm text-amber-800"><TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />Seats up to {max}, and this is for {booking.covers}.</span>
          )}>
          <TableEditor key={at} {...editor} tables={tables} />
          <div className="border-t mt-3 pt-1">
            <Check checked={booking.table_locked} disabled={lock.isPending} onChange={v => lock.mutate(v)} label="Keep it on this table"
              hint="Nothing moves it to make room for another booking." testid="drawer-lock" />
            <ErrorNote error={lock.error} />
          </div>
        </Fact>
        <Fact {...row} name="guest" icon={booking.guest_phone ? Phone : booking.guest_email ? Mail : User} what="the guest's details"
          title={booking.guest_phone || booking.guest_email || 'No phone or email'}
          text={booking.guest_phone ? booking.guest_email || 'No email' : null}>
          <GuestEditor key={at} {...editor} />
        </Fact>
        {booking.guest_notes && editing !== 'guest' && (
          <div className={cn('rounded-lg px-3 py-2.5', allergyIn({ guest_notes: booking.guest_notes }) ? 'bg-red-50 text-red-800' : 'bg-background')} data-testid="drawer-guest-notes">
            <p className="text-xs font-semibold">{allergyIn({ guest_notes: booking.guest_notes }) ? 'From the guest: read this' : 'From the guest'}</p>
            <p className="text-base whitespace-pre-wrap break-words">{booking.guest_notes}</p>
          </div>
        )}
        <Fact {...row} name="notes" icon={StickyNote} what="the staff notes" title={booking.operator_notes || (canEdit ? 'Add a note for staff' : 'No staff notes')} quiet={!booking.operator_notes}
          text={booking.operator_notes ? 'Only staff see this' : null}>
          <NotesEditor key={at} {...editor} />
        </Fact>
      </div>
      {canManage && booking.status === 'cancelled' && <p className="text-sm text-muted-foreground">A cancelled booking can&apos;t be changed. Set it back to Confirmed first.</p>}

      {booking.payment_id && <Paid booking={booking} canRefund={canManage && isOwnerOrAdmin} onDone={done} />}
      {(booking.deposit_request || (!booking.payment_id && cancelable)) && (
        <DepositRequestPanel booking={booking} tz={tz} onUpdated={() => done(null)} />
      )}
      {canManage && isOwnerOrAdmin && <Remove booking={booking} onGone={() => { done(null); onClose() }} />}
    </>
  )
}

/** One thing about the booking; a tap opens its editor in its place. */
function Fact({ name, icon: Icon, title, text, note, what, quiet = false, editing, canEdit, onOpen, children }) {
  const isOpen = editing === name
  const box = useRef(null)
  const was = useRef(false)
  // The keyboard goes into the editor when it opens (its box, so a tablet's
  // own keyboard stays down) and back to the row when it closes.
  useEffect(() => {
    if (isOpen !== was.current) box.current?.focus({ preventScroll: true })
    was.current = isOpen
  }, [isOpen])
  if (isOpen) return <div ref={box} tabIndex={-1} className="rounded-lg bg-background p-3 outline-none" data-testid={'drawer-edit-' + name}>{children}</div>
  const inside = (
    <>
      <Icon className="w-5 h-5 mt-0.5 shrink-0 text-muted-foreground" />
      <span className="flex-1 min-w-0">
        <span className={cn('block text-base break-words whitespace-pre-wrap', quiet ? 'text-muted-foreground' : 'font-semibold')}>{title}</span>
        {text && <span className="block text-sm text-muted-foreground break-words">{text}</span>}
        {note}
      </span>
      {canEdit && !editing && <Pencil className="w-4 h-4 mt-1 shrink-0 text-muted-foreground" />}
    </>
  )
  const look = 'w-full flex items-start gap-3 rounded-lg px-3 py-2.5 min-h-[56px] text-left'
  if (!canEdit) return <div className={look} data-testid={'drawer-' + name}>{inside}</div>
  return (
    // kit-ok: the whole row is one tap target
    <button ref={box} type="button" disabled={!!editing} onClick={() => onOpen(name)} data-testid={'drawer-' + name}
      className={cn(look, 'touch-manipulation hover:bg-background focus-visible:bg-background')}>
      {inside}
      <span className="sr-only">Change {what}</span>
    </button>
  )
}

/** The status, the step that usually comes next, and every other one. */
function Status({ booking, rules, tz, canManage, onDone }) {
  const api = useApi()
  const [asked, setAsked] = useState(null)
  const set = useMutation({ mutationFn: status => api.patch(`/bookings/${booking.id}/status`, { status }), onSuccess: onDone })
  const question = asked ? statusAsk(booking, asked) : null
  const next = nextStatus(rules, booking.status, venueDay(booking.starts_at, tz) === venueToday(tz))
  const others = statusChoices(rules, booking.status).filter(s => s !== booking.status && s !== next)
  const pick = s => { if (statusAsk(booking, s)) { setAsked(s); return } setAsked(null); set.mutate(s) }
  return (
    <div className="space-y-2" data-testid="drawer-status">
      <div className="flex items-stretch gap-2">
        <span className={cn('flex-1 min-w-0 inline-flex items-center justify-center rounded-lg px-3 min-h-[52px] text-base font-bold', STATUS_COLOURS[booking.status])} data-testid="drawer-status-now">
          {STATUS_LABELS[booking.status]}
        </span>
        {canManage && next && (
          <Btn kind="next" className="flex-1 h-auto min-h-[52px] text-base" busy={set.isPending && set.variables === next} disabled={set.isPending} onClick={() => pick(next)} data-testid="drawer-next">
            {STATUS_ACTIONS[next]}
          </Btn>
        )}
      </div>
      {canManage && (
        <div className="grid grid-cols-2 gap-2" data-testid="drawer-statuses">
          {others.map(s => (
            <Btn key={s} className="px-2" busy={set.isPending && set.variables === s} disabled={set.isPending} onClick={() => pick(s)} data-status={s}>{STATUS_LABELS[s]}</Btn>
          ))}
        </div>
      )}
      {question && (
        <Ask title={question.title} text={question.text} yes={question.yes} no={question.no} testid="drawer-status-ask"
          onYes={() => { setAsked(null); set.mutate(asked) }} onNo={() => setAsked(null)} />
      )}
      <ErrorNote error={set.error} />
    </div>
  )
}

const KIND_WORDS = { no_show: 'No-show fee', late_cancel: 'Late cancel fee' }

/** What was paid, and giving it back: all that is left, or a part (services/depositSvc.js). */
function Paid({ booking, canRefund, onDone }) {
  const api = useApi()
  const [amount, setAmount] = useState(null)     // null, or the text typed
  const refund = useMutation({
    mutationFn: pence => api.post(`/payments/${booking.payment_id}/refund`, pence ? { amount_pence: pence } : {}),
    onSuccess: () => { setAmount(null); onDone(null) },
  })
  const cur = booking.payment_currency || 'GBP'
  const fmt = v => { try { return new Intl.NumberFormat('en-GB', { style: 'currency', currency: cur }).format(Number(v) || 0) } catch { return (Number(v) || 0).toFixed(2) } }
  const paid = Number(booking.payment_amount) || 0
  const back = Number(booking.payment_refunded) || 0
  const left = Math.round((paid - back) * 100)
  const hours = booking.payment_refund_hours_before
  const typed = amount ? Math.round(Number(amount.replace(',', '.')) * 100) : 0
  const ok = amount === '' || (typed > 0 && typed <= left)
  const deposit = (booking.payment_kind || 'deposit') === 'deposit'
  return (
    <div className="rounded-xl bg-muted p-4 space-y-3" data-testid="drawer-deposit">
      <div className="flex items-start gap-3">
        <CreditCard className="w-5 h-5 mt-0.5 text-muted-foreground shrink-0" />
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold">{KIND_WORDS[booking.payment_kind] ?? 'Deposit'}: {fmt(paid)} paid</p>
          {back > 0 && <p className="text-sm text-muted-foreground">{booking.payment_status === 'refunded' ? 'All given back' : fmt(back) + ' given back'}</p>}
          {booking.payment_status !== 'refunded' && deposit && (
            <p className="text-sm text-muted-foreground">
              {hours == null ? 'Kept if the guest cancels.' : 'Given back by itself if the guest cancels at least ' + hours + (hours === 1 ? ' hour' : ' hours') + ' before.'}
            </p>
          )}
        </div>
        {canRefund && left > 0 && amount == null && <Btn onClick={() => setAmount('')} data-testid="drawer-refund">Refund</Btn>}
      </div>
      {amount != null && (
        <>
          <Field label={'How much? Leave empty for all ' + fmt(left / 100)} error={ok ? null : 'Up to ' + fmt(left / 100)}>
            <input type="text" inputMode="decimal" placeholder={(left / 100).toFixed(2)} value={amount} onChange={e => setAmount(e.target.value)} className={cn(inputCls, 'w-36')} data-testid="drawer-refund-amount" />
          </Field>
          <Ask title={'Refund ' + (amount === '' ? fmt(left / 100) : ok ? fmt(typed / 100) : 'this') + '?'} text="It goes back to the guest's card." yes="Yes, refund it" no="Don't refund" busy={refund.isPending} error={refund.error}
            onYes={() => ok && refund.mutate(amount === '' ? null : typed)} onNo={() => { setAmount(null); refund.reset() }} testid="drawer-refund" />
        </>
      )}
    </div>
  )
}

function Remove({ booking, onGone }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const remove = useMutation({ mutationFn: () => api.delete(`/bookings/${booking.id}`), onSuccess: onGone })
  if (!asking) return <Btn kind="quiet" className="text-destructive" onClick={() => setAsking(true)} data-testid="drawer-delete"><Trash2 className="w-4 h-4" /> Delete the booking</Btn>
  return (
    <Ask title="Delete this booking for good?" yes="Yes, delete it" no="Keep it" busy={remove.isPending} error={remove.error} testid="drawer-delete-ask"
      text={'Nothing of it is left and the guest is not told.' + (booking.status === 'cancelled' ? '' : ' If they can\'t come, use Cancelled instead.')}
      onYes={() => remove.mutate()} onNo={() => setAsking(false)} />
  )
}
