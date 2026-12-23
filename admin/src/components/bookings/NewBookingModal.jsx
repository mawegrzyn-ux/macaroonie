// src/components/bookings/NewBookingModal.jsx
//
// The office's New booking window: when, where and who on one screen, and the
// booking read back beside the button before it is made. Three ways, as on the
// phone: a free time, a table you choose, a walk-in now. How each works, the
// hold on a time and what a choice goes past are useNewBooking.js's.
//
// The Timeline's empty cell opens it on that table and time (prefillTableId,
// prefillTime with openManual). In a form sheet Pepper filled (Pepper's
// open_form 'booking', components/forms/fill.jsx) the day is the card's, and
// Pepper's time, covers, name, phone, email and notes go in, each marked until
// the person changes it or presses OK. The booking is still made only by Book.
//
// onCreated(day, booking) after it is made; the page says what was booked
// (BookedNote.jsx).

import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, TriangleAlert } from 'lucide-react'
import { addDays, format, parseISO } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useFormFill, FilledMark, PepperMark, filledClass } from '@/components/forms/fill'
import { Ask, Btn, Check, DateButton, Field, IconBtn, Modal, Note, NumberBox, Segmented, inputCls } from '@/components/kit'
import TablePicker, { UNALLOCATED } from '@/components/bookings/TablePicker'
import { KnownGuests } from '@/components/bookings/editors'
import { LimitsBox, RULE_TITLE } from '@/components/bookings/LimitsBox'
import { useNewBooking, MOST } from '@/components/bookings/useNewBooking'
import { guestsText } from '@/components/bookings/bookingText'
import { movesText, movedText } from '@/components/bookings/staffGrid'
import { venueTime } from '@/components/bookings/venueTime'
import { useState } from 'react'

const WAYS = [{ value: 'times', label: 'Free times' }, { value: 'table', label: 'Choose the table' }, { value: 'walkin', label: 'Walk-in now' }]

// On a tablet the keyboard would jump up over the window: a tap opens it there.
const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

const NONE = []

export default function NewBookingModal(props) {
  const api = useApi()
  const { data: venues } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  // The venue's clock decides today and what a typed time means: nothing starts before it is known.
  return venues ? <Window {...props} venues={venues} /> : null
}

function Window({ venues, venueId, date: startDate, prefillTime = null, prefillTableId = null, openManual = false, onClose, onCreated }) {
  const fill = useFormFill()
  const pv = fill?.values || {}
  const has = k => pv[k] !== undefined && pv[k] !== null
  const b = useNewBooking({
    venues, venueId, date: startDate,
    start: {
      mode: openManual ? 'table' : 'times', time: prefillTime, tables: prefillTableId ? [prefillTableId] : [], covers: pv.covers ?? 2,
      guest: { name: pv.name ?? '', phone: pv.phone ?? '', email: pv.email ?? '', notes: pv.notes ?? '' },
    },
    onBooked: (booking, day, _venue, { moved }) => {
      fill?.saved('Booked ' + (booking.source === 'walk_in' ? 'a walk-in' : booking.guest_name) + ', ' + booking.covers + ' covers on ' + day
        + (moved.length ? '. ' + movedText(moved) : ''), 'booking')
      onCreated(day, booking)
    },
  })
  const { mode, date, today, tz, covers, slot, picked, tables, guest, at, lines } = b
  const [typed, setTyped] = useState('')       // what the guest's fields last had typed, for Been here before?
  const put = k => e => {
    const v = e.target.value
    b.setGuest(g => ({ ...g, [k]: v }))
    if (k !== 'notes') setTyped(v)
    fill?.clear(k); fill?.change(k, v)
  }
  const setCovers = n => { b.change(() => b.setCovers(n)); fill?.clear('covers'); fill?.change('covers', n) }
  const setDay = day => b.change(() => { b.setDate(day); b.clearTables() })
  const step = n => setDay(format(addDays(parseISO(date), n), 'yyyy-MM-dd'))
  const box = k => cn(inputCls, 'h-12 text-base', filledClass(fill, k, has(k)))

  // The booking read back, as a person would say it to a caller.
  const labels = [...picked].map(id => tables.find(t => t.id === id)?.label).filter(Boolean)
  const placed = mode === 'times' ? slot && placeOf(slot, b) : picked.has(UNALLOCATED) ? 'no table yet' : labels.length ? (labels.length > 1 ? 'tables ' : 'table ') + labels.join(' + ') : null
  const start = b.startIso && venueTime(b.startIso, tz)
  const day = mode === 'walkin' ? 'Now' : (date === today ? 'Today, ' : '') + format(parseISO(date), 'EEEE d MMMM')
  const back = [day, start && start + ' to ' + venueTime(b.endIso, tz), guestsText(covers), placed].filter(Boolean).join(', ')
  const missing = { time: 'Pick a time.', table: 'Pick a table.', name: 'Add the guest\'s name.' }[b.missing]
  const wanted = mode === 'times' && b.wanted && b.slotsQ.data && !slot ? b.wanted.slice(0, 5) : null
  // A time picked is one tap to pick again; a guest typed is not.
  const holds = !!(guest.name || guest.phone || guest.email || guest.notes)

  return (
    <Modal title="New booking" wide onClose={onClose} dirty={holds} testid="new-booking-window"
      footer={(
        <div className="w-full space-y-3">
          {lines.length > 0 && (
            <div className="max-h-40 overflow-y-auto">
              <LimitsBox title={RULE_TITLE} lines={lines} testid="nbm-limits" onRetry={mode !== 'times' && b.limitsQ.failed ? b.limitsQ.retry : undefined} />
            </div>
          )}
          {b.problem && <Note tone="late" testid="nbm-error">{b.problem}</Note>}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <p className="flex-1 min-w-[14rem] text-base" data-testid="nbm-summary">
              <span className="font-semibold">{back}</span>
              {missing && <span className="block text-sm text-muted-foreground">{missing}</span>}
            </p>
            <Btn kind="main" className="h-[52px] px-6 text-base" busy={b.saving} disabled={!b.ready} onClick={b.go} data-testid="nbm-book">
              {mode === 'walkin' ? (lines.length ? 'Seat them anyway' : 'Seat them') : lines.length ? 'Book anyway' : 'Book'}
            </Btn>
          </div>
        </div>
      )}>
      <Segmented value={mode} options={WAYS} onChange={b.switchMode} label="How to book" testid="nbm-ways" />
      <div className="grid gap-x-8 gap-y-5 sm:grid-cols-2 items-start">
        <div className="space-y-4 min-w-0">
          {mode !== 'walkin' && (
            <div className="flex items-center gap-1 -ml-2">
              <IconBtn icon={ChevronLeft} label="The day before" onClick={() => step(-1)} />
              <DateButton value={date} onChange={setDay} label="Day" text={(date === today ? 'Today, ' : '') + format(parseISO(date), 'EEE d MMMM')} className="flex-1 justify-center font-semibold" />
              <IconBtn icon={ChevronRight} label="The day after" onClick={() => step(1)} />
            </div>
          )}
          <HowMany covers={covers} onChange={setCovers} />
          {fill && ((has('time') && fill.filled('time')) || (has('covers') && fill.filled('covers'))) && (
            <div className="flex flex-wrap items-center gap-2 text-sm rounded-lg px-3 py-2 border border-violet-300 bg-violet-50" data-testid="booking-pepper">
              <span className="font-medium">{[has('covers') && guestsText(pv.covers), has('time') && 'at ' + pv.time].filter(Boolean).join(' ')}</span>
              <PepperMark k="when" className="ml-auto" onAccept={() => { fill.clear('time'); fill.clear('covers') }} />
            </div>
          )}
          {mode === 'times'
            ? <Times b={b} wanted={wanted} onPick={s => { fill?.clear('time'); b.pick(s) }} />
            : <Places b={b} at={at} />}
        </div>

        <div className="space-y-4 min-w-0">
          {b.moved.length > 0 && b.hold && <Note testid="nbm-moved-note">{movedText(b.moved)}</Note>}
          <Field label={mode === 'walkin' ? 'Name, if they give one' : 'Name'}>
            <input value={guest.name} onChange={put('name')} maxLength={200} autoComplete="off" autoFocus={!IS_TOUCH && mode !== 'walkin'} className={box('name')} data-testid="nbm-name" />
          </Field>
          <FilledMark fill={fill} k="name" has={has('name')} />
          <Field label={mode === 'walkin' ? 'Phone, if they give one' : 'Phone'}>
            <input type="tel" inputMode="tel" value={guest.phone} onChange={put('phone')} maxLength={30} autoComplete="off" className={box('phone')} data-testid="nbm-phone" />
          </Field>
          <FilledMark fill={fill} k="phone" has={has('phone')} />
          <KnownGuests typed={typed} onPick={c => {
            b.setGuest(g => ({ ...g, name: c.name ?? g.name, email: c.email ?? '', phone: c.phone ?? '' }))
            for (const k of ['name', 'email', 'phone']) { fill?.clear(k); fill?.change(k, c[k] ?? '') }
            setTyped('')
          }} />
          {mode !== 'walkin' && (
            <>
              <Field label="Email" hint={guest.email ? null : 'With one, they are sent the confirmation.'} error={b.emailBad ? 'That email doesn\'t look right' : null}>
                <input type="email" inputMode="email" value={guest.email} onChange={put('email')} maxLength={254} autoComplete="off" className={box('email')} data-testid="nbm-email" />
              </Field>
              <FilledMark fill={fill} k="email" has={has('email')} />
              <Field label="Notes: allergies, occasion, high chair">
                <textarea value={guest.notes} onChange={put('notes')} rows={3} maxLength={1000} className={cn(inputCls, 'h-auto py-2 text-base', filledClass(fill, 'notes', has('notes')))} data-testid="nbm-notes" />
              </Field>
              <FilledMark fill={fill} k="notes" has={has('notes')} />
              {b.rules?.enable_unconfirmed_flow && (
                <Check checked={b.tentative} onChange={b.setTentative} label="Not confirmed yet" hint="Someone still has to say yes. It is listed under Not confirmed." testid="nbm-tentative" />
              )}
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}

/** "table T4", or a combination's name. */
function placeOf(s, { tables, combinations, hold }) {
  const from = hold ?? s
  if (s.moves) return 'tables chosen for them'
  const combo = from.combination_id && combinations.find(c => c.id === from.combination_id)
  if (combo) return 'tables ' + combo.name
  const t = tables.find(x => x.id === from.table_id)
  return t ? 'table ' + t.label : null
}

/** One to eight as keys, and a box for more. */
function HowMany({ covers, onChange }) {
  return (
    <Field group label="How many guests">
      <div className="grid grid-cols-5 gap-2" data-testid="nbm-covers">
        {[1, 2, 3, 4, 5, 6, 7, 8].map(n => (
          // kit-ok: a number to tap, as on a keypad
          <button key={n} type="button" aria-pressed={covers === n} onClick={() => onChange(n)}
            className={cn('h-12 rounded-lg border text-lg font-semibold tabular-nums touch-manipulation', covers === n ? 'bg-foreground text-background border-foreground' : 'bg-background hover:bg-accent')}>
            {n}
          </button>
        ))}
        <NumberBox value={covers > 8 ? covers : null} min={1} max={MOST} onChange={n => n && onChange(n)} ariaLabel="More than eight guests" placeholder="More" className={cn('col-span-2 w-full h-12 text-center', covers > 8 && 'border-foreground font-semibold')} />
      </div>
    </Field>
  )
}

/** The times to pick from: free, past a rule, and free if others move. */
function Times({ b, wanted, onPick }) {
  const { slotsQ, grid, tz, slot, askSlot, covers, startIso, endIso } = b
  const cell = s => {
    const on = slot?.slot_time === s.slot_time, past = s.limits?.length > 0, t = venueTime(s.slot_time, tz)
    return (
      // kit-ok: a time to tap, one of many
      <button key={s.slot_time} type="button" onClick={() => onPick(s)} aria-pressed={on} data-time={t} data-limits={past ? '1' : undefined} aria-label={past ? t + ', breaks a booking rule' : undefined}
        className={cn('h-12 rounded-lg border text-base font-semibold tabular-nums touch-manipulation',
          on ? 'bg-foreground text-background border-foreground' : past ? 'border-amber-400 bg-amber-50 text-amber-900' : 'bg-background hover:bg-accent')}>
        {t}
      </button>
    )
  }
  const end = endIso && venueTime(endIso, tz)
  const last = slot?.sitting_closes_at?.slice(0, 5), doors = slot?.sitting_doors_close?.slice(0, 5)
  const late = !slot ? null : doors && end > doors ? 'It ends at ' + end + ', after the doors close at ' + doors + '.' : last && end > last ? 'It ends at ' + end + ', after the last booking time (' + last + ').' : null
  return (
    <div className="space-y-3">
      {slotsQ.isLoading && <p className="text-sm text-muted-foreground">Looking for free tables…</p>}
      {slotsQ.error && <Note tone="late">{slotsQ.error.message}</Note>}
      {wanted && <Note testid="nbm-wanted">No table for {covers} is free at {wanted}. Pick another time, or choose the table yourself.</Note>}
      {slotsQ.data && !grid.withPlace.length && !grid.movable.length && (
        <p className="text-base" data-testid="nbm-no-times">
          {!slotsQ.data.slots.length ? 'Guests can\'t book this day. You can: choose the table yourself.'
            : !grid.shown.length ? 'Today\'s booking times have passed. Choose the table yourself.'
            : 'No table for ' + covers + ' is free on this day. Choose the table yourself.'}
        </p>
      )}
      {grid.free.length > 0 && <Field group label="Free times"><div className="grid grid-cols-4 gap-2" data-testid="nbm-times">{grid.free.map(cell)}</div></Field>}
      {grid.past.length > 0 && <Field group label="Free, but breaks a booking rule"><div className="grid grid-cols-4 gap-2" data-testid="nbm-past">{grid.past.map(cell)}</div></Field>}
      {grid.movable.length > 0 && (
        <Field group label="Free if others move">
          <div className="space-y-2" data-testid="nbm-moves">
            {grid.movable.map(s => {
              const on = slot?.slot_time === s.slot_time || askSlot?.slot_time === s.slot_time
              return (
                <div key={s.slot_time} className="space-y-2">
                  {/* kit-ok: the whole row is one tap target */}
                  <button type="button" onClick={() => onPick(s)} aria-pressed={slot?.slot_time === s.slot_time} data-time={venueTime(s.slot_time, tz)}
                    className={cn('w-full min-h-[48px] rounded-lg border px-3 py-1.5 text-left touch-manipulation flex items-center gap-3', on ? 'bg-foreground text-background border-foreground' : 'border-amber-300 bg-amber-50 text-amber-900')}>
                    <span className="text-base font-semibold tabular-nums shrink-0">{venueTime(s.slot_time, tz)}</span>
                    <span className="text-sm leading-snug min-w-0">{movesText(s.moves)}</span>
                  </button>
                  {askSlot?.slot_time === s.slot_time && (
                    <Ask title={'Move them to free ' + venueTime(s.slot_time, tz) + '?'} text={movesText(s.moves) + '. They move now, and stay moved.'} danger={false}
                      yes="Yes, move them" no="Leave them" onYes={() => onPick(s)} onNo={() => b.change(() => {})} testid="nbm-moves-ask" />
                  )}
                </div>
              )
            })}
          </div>
        </Field>
      )}
      {b.hold && startIso && <p className="text-sm text-muted-foreground" data-testid="nbm-held">{venueTime(startIso, tz)} is kept for a few minutes while you add the guest.</p>}
      {late && <p className="flex items-start gap-2 text-sm text-amber-800" data-testid="nbm-ends-late"><TriangleAlert className="w-4 h-4 mt-0.5 shrink-0" />{late}</p>}
    </div>
  )
}

/** A time you type (or now), and the tables. */
function Places({ b, at }) {
  const { mode, time, setTime, tables, near, picked, busy, askTable, tapTable, clearTables, unallocId, tz } = b
  const askT = askTable ? tables.find(t => t.id === askTable) : null
  const who = askTable ? busy.get(askTable) : null
  // A table already picked that someone has then: it came with the Timeline's cell, or the time changed.
  const taken = [...picked].filter(id => busy.has(id)).map(id => [tables.find(t => t.id === id), busy.get(id)])
  return (
    <div className="space-y-4">
      {mode === 'table'
        ? <Field label="Time"><input type="time" step={60} value={time} onChange={e => { setTime(e.target.value); if (!taken.length) return; clearTables() }} className={cn(inputCls, 'h-12 text-base w-40')} data-testid="nbm-time" /></Field>
        : <p className="text-base" data-testid="nbm-now">Seated now, at <span className="font-semibold tabular-nums">{b.nowAt?.time}</span>.</p>}
      <Field group label={mode === 'walkin' ? 'Where are they sitting?' : 'Table, or several to join them'}>
        {near.error ? <Note tone="late">{near.error.message}</Note> : near.isLoading ? <p className="text-sm text-muted-foreground">Seeing which tables are free…</p> : (
          <TablePicker tables={tables} picked={picked} busy={at ? busy : null} tz={tz} ask={askTable} onTap={tapTable} seats
            unallocatedId={unallocId} freeFirst={mode === 'walkin'} testid="nbm-tables" />
        )}
      </Field>
      {askT && who && <Note testid="nbm-table-ask">{askT.label} has {who.guest_name} ({who.covers}) from {venueTime(who.starts_at, tz)}. Tap it again to use it anyway.</Note>}
      {taken.length > 0 && <Note testid="nbm-table-taken">{taken.map(([t, x]) => t?.label + ' has ' + x.guest_name + ' (' + x.covers + ') from ' + venueTime(x.starts_at, tz)).join('. ')}.</Note>}
    </div>
  )
}
