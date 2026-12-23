// src/components/forms/FormSheet.jsx
//
// The forms that open in a sheet over the page, each the same panel its own
// page uses and saving through the same routes (docs/CHAT_FIRST.md F1-F9).
// Opened by the tasks on Home (Home.jsx) and the phone's Today (MobileToday.jsx) and by
// Pepper's form cards (ChatView.jsx, the open_form tool, OUTSTANDING 44 item
// 3). `form` is { form, ref, task?, values? }: form is a key of FORMS; ref
// holds the day (date), the week (week) or the checklist (template);
// task.title names a checklist; values are Pepper's, from the open_form card
// (step 3b): the panel places them and marks each (./fill.jsx) until the
// person changes or accepts it, and saves through its own route as on its
// page. A form that keeps drafts (shared/forms.js drafts: true) restores the
// person's unsaved values when it opens and keeps them as they type
// (./useFormDraft.js, step 3d). Sold out opens the Online orders window of its
// own (AvailabilityModal) instead of a sheet, and so do a new booking
// (NewBookingModal) and a booking's details (BookingDrawer): FormOpener picks.
// A flat set-up form (shared/forms.js plain: true: a new supplier, staff
// member, expense or closure) is drawn by PlainForm from its route's schema
// (Pepper-first 8A3); the expense form has the day's list under it.

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2 } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { Btn, Modal, btnCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { TempChecksTable, HoldChecksTable, CookingChecksPanel, DeliveryChecksPanel, CorrectiveActionsPanel } from '@/components/foodSafety/shared'
import { ChecklistRunPanel } from '@/components/checklists/shared'
import { DayView, StatusBadge, SaveIndicator } from '@/pages/CashRecon'
import { WeekWagesEditor } from '@/components/cashRecon/WagesTable'
import { PettyCashPanel } from '@/pages/mobile/MobileExpenses'
import { RotaGrid, RotaDayList, useRotaPerms } from '@/components/staff/rota'
import { AvailabilityModal } from '@/components/orders/shared'
import { HSActionLogPanel } from '@/components/hsActionLog/shared'
import { OrderSheet } from '@/components/purchasing/ordering'
import NewBookingModal from '@/components/bookings/NewBookingModal'
import BookingDrawer from '@/components/bookings/BookingDrawer'
import { useApi } from '@/lib/api'
import { FORMS } from '@shared/forms.js'
import { FormFillProvider } from './fill'
import { useFormDraft } from './useFormDraft'
import { PlainForm } from './PlainForm'

const NO_VALUES = {}

const todayIso = () => new Date().toISOString().slice(0, 10)

// The forms (shared/forms.js, one list with Pepper's open_form): each one's
// title, module, full page (F8) and phone page.
export { FORMS }

/** A link inside the app, or (on the phone app's own host) to the office: linkFor maps it. */
export function Go({ to, linkFor, ...rest }) {
  const dest = linkFor ? linkFor(to) : { to }
  return dest.href ? <a href={dest.href} {...rest} /> : <Link to={dest.to} {...rest} />
}

/** A day of the rota: who is on, and the week's grid on that day (changes need Rota manage). */
function RotaDaySheet({ venueId, date }) {
  const { canEditRota } = useRotaPerms()
  const d = parseISO(date)
  const monday = format(new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7)), 'yyyy-MM-dd')
  return (
    <div className="space-y-4">
      <RotaDayList venueId={venueId} weekStart={monday} day={date} />
      <div className="overflow-x-auto">
        <RotaGrid venueId={venueId} weekStart={monday} canEdit={canEditRota} selectedDay={date} dense />
      </div>
    </div>
  )
}

/** The sheet's title: the task's own for a checklist, the day or week for Cash Recon. */
export function formTitle(form, meta, date = null) {
  if (form.form === 'checklist') return form.task?.title || form.ref?.template?.name || 'Checklist'
  if (form.form === 'cash_up') return 'Cash-up for ' + format(parseISO(form.ref.date), 'EEEE d MMMM')
  if (form.form === 'wages') return 'Wages for the week of ' + format(parseISO(form.ref.week), 'd MMMM')
  if (form.form === 'expense') return 'Expenses for ' + format(parseISO(form.ref.date), 'EEEE d MMMM')
  if (form.form === 'rota_day') return 'Rota for ' + format(parseISO(form.ref.date), 'EEEE d MMMM')
  if (form.form === 'delivery') return 'Delivery checks for ' + format(parseISO(form.ref?.date ?? date ?? todayIso()), 'EEEE d MMMM')
  if (form.form === 'corrective') return 'Corrective actions for ' + format(parseISO(form.ref?.date ?? date ?? todayIso()), 'EEEE d MMMM')
  return meta.title
}

/** F1-F9: the form for a task, the same panel its page uses, saving through
 *  the same routes. onSaved(summary): on closing, a line of what was saved
 *  while it was open (each panel says through ./fill.jsx), if anything was:
 *  Pepper's form card keeps it with the chat (F9). */
export function FormSheet({ form, venueId, date, onClose, onSaved, linkFor }) {
  const qc = useQueryClient()
  const { canUse: cashUse, canManage: cashManage } = usePermission('cash_recon')
  const meta = FORMS[form.form] || { title: form.task?.title || 'Form', path: '/' }
  const title = formTitle(form, meta, date)
  // The full page: on the phone a form may have a phone page of its own.
  const page = linkFor && meta.phone ? { to: meta.phone, linkFor: null } : { to: meta.path, linkFor }
  // A cash-up's state from DayView (status, saving, Submit): shown in the foot.
  const [day, setDay] = useState(null)
  const submitted = !!day?.isSubmitted
  useEffect(() => { if (submitted) qc.invalidateQueries({ queryKey: ['ops-today'] }) }, [submitted, qc])
  const cashUp = form.form === 'cash_up' && day?.ready
  // The wages editor saves only on Save: closing with changes waiting asks
  // first, so Done never throws a payment away without a word.
  const [wages, setWages] = useState(null)
  const unsaved = form.form === 'wages' && !!wages?.dirty
  const [asking, setAsking] = useState(false)
  useEffect(() => { if (!unsaved) setAsking(false) }, [unsaved])
  // What was saved while the sheet was open, by key: the latest line per key.
  const savedLines = useRef(new Map())
  const addSaved = useCallback((line, key = line) => { if (line) savedLines.current.set(key, line) }, [])
  // The person's draft of a form that keeps one (step 3d), with Pepper's values.
  const draft = useFormDraft({ form: form.form, venueId, day: form.ref?.date ?? form.ref?.week ?? date, pepper: form.values })
  // A form for one record (a delivery check, an expense): once it is saved,
  // its values are used up, and the draft goes.
  const [usedUp, setUsedUp] = useState(false)
  const panelSaved = useCallback((line, key) => {
    addSaved(line, key)
    if (draft.on) { draft.done(); setUsedUp(true) }
  }, [addSaved, draft])
  const finish = () => {
    const lines = [...savedLines.current.values()]
    if (lines.length) onSaved?.(lines.join('; '))
    onClose()
  }
  // The cash-up saves as it is typed, and is submitted from the foot.
  const wasSubmitted = useRef(null)
  useEffect(() => {
    if (form.form !== 'cash_up' || !day?.ready) return
    if (wasSubmitted.current === null) wasSubmitted.current = !!day.isSubmitted
    if (day.saved) addSaved('Cash-up figures saved', 'cash')
    if (day.isSubmitted !== wasSubmitted.current) {
      addSaved(day.isSubmitted ? 'Cash-up sent in' : 'Cash-up opened again', 'cash')
      wasSubmitted.current = !!day.isSubmitted
    }
  }, [form.form, day?.ready, day?.saved, day?.isSubmitted, addSaved])
  // The wages: changes waiting, then none and not saving = saved.
  const wagesDirty = useRef(false)
  useEffect(() => {
    if (form.form !== 'wages' || !wages) return
    if (wagesDirty.current && !wages.dirty && !wages.saving) addSaved('Wages saved', 'wages')
    wagesDirty.current = !!wages.dirty
  }, [form.form, wages, addSaved])
  const close = () => {
    // Escape leaves the cursor in its box, and a cash-up figure is saved as its box is left.
    document.activeElement?.blur?.()
    if (unsaved) setAsking(true)
    else finish()
  }
  const saveAndClose = async () => { if (await wages.save()) finish() }
  const foot = asking ? (
    <>
      <p className="basis-full text-sm font-semibold" data-testid="today-unsaved">The changes to the wages aren&apos;t saved.</p>
      <Btn kind="main" onClick={saveAndClose} busy={wages?.saving} data-testid="today-unsaved-save">Save and close</Btn>
      <Btn onClick={() => setAsking(false)} data-testid="today-unsaved-stay">Keep editing</Btn>
      <Btn kind="quiet" onClick={finish} data-testid="today-unsaved-discard">Close without saving</Btn>
    </>
  ) : (
    <>
      {cashUp && !day.isSubmitted && day.canSubmit
        ? <><Btn kind="main" onClick={day.submit} busy={day.submitPending} data-testid="today-cash-submit">Send in</Btn><Btn onClick={close} data-testid="today-form-done">Done</Btn></>
        : <Btn kind="main" onClick={close} data-testid="today-form-done">Done</Btn>}
      {cashUp && day.isSubmitted && day.canUnsubmit && <Btn onClick={day.unsubmit} busy={day.submitPending} data-testid="today-cash-unsubmit">Open it again</Btn>}
      {cashUp && (
        <span className="flex items-center gap-2 min-w-0" data-testid="today-cash-state" data-status={day.status}>
          <StatusBadge status={day.status} />
          <SaveIndicator saving={day.saving} saved={day.saved} error={day.saveErr} />
        </span>
      )}
      {cashUp && !day.isSubmitted && day.weekly && <span className="text-sm text-muted-foreground" data-testid="today-cash-weekly">The whole week is sent in at once.</span>}
      <Go to={page.to} linkFor={page.linkFor} className={btnCls('quiet', 'ml-auto')} data-testid="today-form-page">Open the page <ExternalLink className="w-4 h-4" /></Go>
    </>
  )
  return (
    // Closing with wages not saved asks in the foot, with Save and close: never the window's own question.
    <Modal title={title} onClose={close} dirty={false} wide footer={foot} testid="today-form">
      <div data-form={form.form}>
        <FormFillProvider values={usedUp ? NO_VALUES : draft.values} marked={draft.marked}
          onChange={draft.on ? draft.change : undefined} onSaved={panelSaved}>
        {!draft.ready ? (
          <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" data-testid="today-form-draft-loading" />
        ) : (
        <div>
          {form.form === 'temps' && <TempChecksTable venueId={venueId} date={date} />}
          {form.form === 'holds' && <HoldChecksTable venueId={venueId} date={date} />}
          {form.form === 'cooking' && <CookingChecksPanel venueId={venueId} date={date} />}
          {form.form === 'checklist' && <ChecklistRunPanel template={form.ref.template} date={date} />}
          {form.form === 'cash_up' && <DayView venueId={venueId} date={form.ref.date} hideHeader onStateChange={setDay} />}
          {meta.plain && (
            <PlainForm formKey={form.form} venueId={venueId} date={form.ref?.date ?? date} className={form.form === 'expense' ? 'mb-6' : ''} />
          )}
          {form.form === 'expense' && <PettyCashPanel venueId={venueId} date={form.ref.date} listOnly />}
          {form.form === 'delivery' && <DeliveryChecksPanel venueId={venueId} date={form.ref?.date ?? date} />}
          {form.form === 'rota_day' && <RotaDaySheet venueId={venueId} date={form.ref.date} />}
          {form.form === 'order' && <OrderSheet venueId={venueId} />}
          {form.form === 'corrective' && <CorrectiveActionsPanel venueId={venueId} date={form.ref?.date ?? date} />}
          {form.form === 'hs_action' && <HSActionLogPanel venueId={venueId} startNew day={form.ref?.date ?? date} />}
          {form.form === 'wages' && (
            <WeekWagesEditor venueId={venueId} weekStart={form.ref.week} readOnly={!cashUse} canSetDefault={cashManage}
              showBank={!linkFor} hidePaidOnForAll={!!linkFor} onStateChange={setWages} />
          )}
        </div>
        )}
        </FormFillProvider>
      </div>
    </Modal>
  )
}

/** A new booking in its own window (the 'booking' form): the Bookings page's
 *  NewBookingModal with Pepper's values (or a draft's) and the card's day. */
function BookingWindow({ form, venueId, date, onClose, onSaved }) {
  const qc = useQueryClient()
  const day = form.ref?.date ?? date
  const draft = useFormDraft({ form: 'booking', venueId, day, pepper: form.values })
  const lines = useRef([])
  if (!draft.ready) return null
  return (
    <FormFillProvider values={draft.values} marked={draft.marked} onChange={draft.change}
      onSaved={line => { lines.current.push(line); draft.done() }}>
      <NewBookingModal venueId={venueId} date={day} prefillTime={draft.values.time ?? null}
        onClose={onClose}
        onCreated={d => {
          qc.invalidateQueries({ queryKey: ['bookings', venueId, d] })
          if (lines.current.length) onSaved?.(lines.current.join('; '))
          onClose()
        }} />
    </FormFillProvider>
  )
}

/** A booking's details in their own window (the 'booking_change' form): the
 *  Timeline's BookingDrawer, from the day's list as the Timeline reads it. */
function BookingChangeWindow({ form, venueId, date, onClose, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const day = form.ref?.date ?? date
  const id = form.ref?.booking?.id
  const changed = useRef(false)
  const { data: bookings, isError } = useQuery({
    queryKey: ['bookings', venueId, day],
    queryFn: () => api.get(`/bookings?venue_id=${venueId}&date=${day}`),
    enabled: !!venueId && !!id,
  })
  const booking = (bookings || []).find(b => b.id === id)
  const close = () => {
    if (changed.current) onSaved?.('Changed the booking for ' + (booking?.guest_name || form.ref?.booking?.guest_name || 'the guest'))
    onClose()
  }
  if (!booking) {
    if (!bookings && !isError) return null
    return (
      <Modal title="It isn't there any more" onClose={onClose} dirty={false} testid="booking-change-missing" footer={<Btn kind="main" onClick={onClose}>Close</Btn>}>
        <p className="text-sm">That booking isn&apos;t on {day} now. It may have been moved or cancelled.</p>
      </Modal>
    )
  }
  return (
    <BookingDrawer key={booking.id} booking={booking} onClose={close}
      onUpdated={() => { changed.current = true; qc.invalidateQueries({ queryKey: ['bookings', venueId, day] }) }} />
  )
}

/** Sold out in the Online orders window (the 'sold_out' form), with Pepper's
 *  dishes marked; what was marked or put back is the card's saved line. */
function SoldOutWindow({ form, venueId, onClose, onSaved }) {
  const lines = useRef(new Map())
  const close = () => {
    if (lines.current.size) onSaved?.([...lines.current.values()].join('; '))
    onClose()
  }
  return (
    <FormFillProvider values={form.values || NO_VALUES} onSaved={(line, key = line) => { if (line) lines.current.set(key, line) }}>
      <AvailabilityModal venueId={venueId} onClose={close} />
    </FormFillProvider>
  )
}

/** A form from FORMS: the sheet, or a window of its own (FORMS[...].window):
 *  sold out (the Online orders window), a new booking, a booking's details. */
export function FormOpener({ form, venueId, date, onClose, onSaved, linkFor }) {
  if (form.form === 'sold_out') return <SoldOutWindow form={form} venueId={venueId} onClose={onClose} onSaved={onSaved} />
  if (form.form === 'booking') return <BookingWindow form={form} venueId={venueId} date={date} onClose={onClose} onSaved={onSaved} />
  if (form.form === 'booking_change') return <BookingChangeWindow form={form} venueId={venueId} date={date} onClose={onClose} onSaved={onSaved} />
  return <FormSheet form={form} venueId={venueId} date={date} onClose={onClose} onSaved={onSaved} linkFor={linkFor} />
}
