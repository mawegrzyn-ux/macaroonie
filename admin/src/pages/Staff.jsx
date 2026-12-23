// src/pages/Staff.jsx
//
// Staff list per venue (/staff, `staff` module): name, role, pay type and
// rates. Moved out of Cash Recon settings into its own menu entry. The
// staff rows are the same cash_staff records Cash Recon wages use.
//
// Pay model (see services/rotaCalc.js in the API):
//   Hourly  default hourly rate, optional different hourly rate per shift
//   Fixed   per week, per day, or per shift (optional amount per shift)
// Paid by (migration 140): cash in hand, bank transfer, or a split (a fixed
// amount by bank each week, the rest cash); see shared/payMethod.js.
// Leaving and off-rota periods (migration 164): a leaving date (last working
// day) or a period off takes the person off the rota for those days only;
// weeks outside them still show them. Each has its own button in the editor
// and saves straight away, after saying how many rota entries it clears.
// Role and pay by week (migration 342): a change of role, pay type, rate,
// paid by or a per-shift rate applies from a week (this week unless an
// earlier one is picked); earlier weeks keep what they had. Save sends only
// the role and paid-by fields changed, with from_week, except the pay: pay
// type, paid per, rate and the own shift rates are one (the API's
// RULE_GROUPS, an own rate being read in the unit of the pay type), so when
// any part of it changed all of it is sent as the form shows it, the own
// rates as the whole shift_rates list. What the form shows is then the pay
// from the week picked. The person's changes are listed with Remove (a
// week's pay as one entry, removed as one).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { Plus, Loader2, LogOut, CalendarOff, ChevronDown, History } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { PlainForm } from '@/components/forms/PlainForm'
import { CustomFieldsCard } from '@/components/forms/CustomFields'
import { cn } from '@/lib/utils'
import { PAY_TYPES } from '@/pages/CashRecon'
import { PAY_METHODS } from '@shared/payMethod.js'
import { amountKeys, readAmount } from '@shared/amounts.js'
import {
  useVenues, useVenueChoice, useRotaSetup, PageHeader, Segmented,
  SortableRows, Modal, Field, inputCls, ConfirmDelete, ErrorNote, PAY_BASES, hhmm,
  DateButton, fmtDay, addDay, staffStanding,
  wcText, RuleWeekField, useRuleSave, RuleSaveButtons, RuleChangeList, ruleNames, DeleteButton, useIntoView,
} from '@/components/staff/shared'
import { Btn, Chip, EmptyPage, Check } from '@/components/kit'
import { payWords, staffSentence } from '@/components/staff/rotaWords'
import { inRole } from '@/components/InRole'

const todayStr = () => format(new Date(), 'yyyy-MM-dd')

/** Everything that shows who is on the rota, refreshed after a leaving / off-rota change. */
function useStaffInvalidate(venueId) {
  const qc = useQueryClient()
  return () => {
    qc.invalidateQueries({ queryKey: ['rota-staff', venueId] })
    qc.invalidateQueries({ queryKey: ['cash-recon-config', venueId] })
    qc.invalidateQueries({ queryKey: ['rota-week'] })
    qc.invalidateQueries({ queryKey: ['rota-pay'] })
  }
}

const entriesText = n => `${n} rota entr${n === 1 ? 'y' : 'ies'}`

/** Inline "this clears N entries" confirm before a leaving date or period is saved. */
function ClearConfirm({ text, confirmLabel, onConfirm, onCancel, busy }) {
  return (
    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2">
      <p className="text-xs text-amber-900">{text}</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="danger" busy={busy} onClick={onConfirm} disabled={busy}>
           {confirmLabel}
        </Btn>
        <Btn onClick={onCancel}>Cancel</Btn>
      </div>
    </div>
  )
}

/**
 * Leaving date (cash_staff.left_on = last working day). Setting it takes the
 * person's rota entries after that day off the rota; weeks up to it still
 * show them. Clearing it doesn't bring those entries back.
 */
function LeavingSection({ venueId, person }) {
  const api = useApi()
  const refresh = useStaffInvalidate(venueId)
  const today = todayStr()
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState(person.left_on ?? today)
  const [note, setNote] = useState(person.left_note ?? '')
  const [pending, setPending] = useState(null) // { entries } waiting for confirm
  const [askClear, setAskClear] = useState(false)
  const [done, setDone] = useState(null)

  const url = `/rota/venues/${venueId}/staff/${person.id}/leaving`
  const check = useMutation({
    mutationFn: () => api.put(url, { left_on: date, note: note.trim() || null, dry_run: true }),
    onSuccess: r => { if (r.entries > 0) setPending(r); else apply.mutate() },
  })
  const apply = useMutation({
    mutationFn: () => api.put(url, { left_on: date, note: note.trim() || null }),
    onSuccess: r => {
      setPending(null); setOpen(false); refresh()
      setDone(r.removed_entries > 0 ? `${entriesText(r.removed_entries)} after ${fmtDay(date)} taken off the rota.` : null)
    },
  })
  const clear = useMutation({
    mutationFn: () => api.put(url, { left_on: null }),
    onSuccess: () => { setAskClear(false); setDone(null); refresh() },
  })
  const busy = check.isPending || apply.isPending || clear.isPending

  function startEdit() {
    setDate(person.left_on ?? today); setNote(person.left_note ?? ''); setPending(null); setDone(null)
    check.reset(); apply.reset(); clear.reset(); setOpen(true)
  }

  return (
    <section className="rounded-xl border p-3 space-y-3">
      <div className="flex items-center gap-2">
        <LogOut className="w-4 h-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold flex-1">Leaving</h3>
      </div>
      {!open && (person.left_on ? (
        <div className="space-y-2">
          <p className="text-sm">
            Last working day <span className="font-medium">{fmtDay(person.left_on, true)}</span>
            {person.left_on < today
              ? <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Left</span>
              : <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Leaving</span>}
          </p>
          {person.left_note && <p className="text-xs text-muted-foreground">{person.left_note}</p>}
          <p className="text-xs text-muted-foreground">
            Off the rota from {fmtDay(addDay(person.left_on), true)}. Weeks up to their last day still show them.
          </p>
          {askClear ? (
            <ClearConfirm busy={busy} confirmLabel="Yes, clear leaving date" onConfirm={() => clear.mutate()} onCancel={() => setAskClear(false)}
              text={`${person.name} goes back on the rota from ${fmtDay(addDay(person.left_on))}. Rota entries taken off when the date was set are not put back.`} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Btn onClick={startEdit}>Change date</Btn>
              <Btn onClick={() => setAskClear(true)}>Clear leaving date</Btn>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            For someone who has resigned or been let go. They stay on the rota up to their last working day, and earlier weeks keep showing them.
          </p>
          <Btn onClick={startEdit}>Set a leaving date</Btn>
        </div>
      ))}
      {open && (
        <div className="space-y-3">
          <Field label="Last working day" hint={`Not on the rota from ${fmtDay(addDay(date), true)}.`}>
            <DateButton value={date} onChange={v => { setDate(v); setPending(null) }} label="Last working day" className="w-full" />
          </Field>
          <Field label="Reason (optional)">
            <input className={inputCls} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. Resigned, end of contract" />
          </Field>
          {pending ? (
            <ClearConfirm busy={busy} confirmLabel="Yes, set leaving date" onConfirm={() => apply.mutate()} onCancel={() => setPending(null)}
              text={`This takes ${entriesText(pending.entries)} after ${fmtDay(date)} off the rota. Clearing the date later doesn't put them back.`} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Btn kind="main" busy={busy} onClick={() => check.mutate()} disabled={!date || busy}>
                 Save leaving date
              </Btn>
              <Btn onClick={() => { setOpen(false); check.reset(); apply.reset() }}>Cancel</Btn>
            </div>
          )}
        </div>
      )}
      {done && <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{done}</p>}
      <ErrorNote error={check.error || apply.error || clear.error} />
    </section>
  )
}

/**
 * Off-rota periods (staff_rota_off): days the person isn't on the rota, e.g.
 * long leave or a season away. Adding one takes their rota entries in it off.
 */
function OffPeriodsSection({ venueId, person }) {
  const api = useApi()
  const refresh = useStaffInvalidate(venueId)
  const today = todayStr()
  const [open, setOpen] = useState(false)
  const [from, setFrom] = useState(today)
  const [to, setTo] = useState(today)
  const [note, setNote] = useState('')
  const [pending, setPending] = useState(null)
  const [showPast, setShowPast] = useState(false)
  const [done, setDone] = useState(null)

  const periods = person.off_periods ?? []
  const current = periods.filter(p => p.to_date >= today)
  const past = periods.filter(p => p.to_date < today).reverse()
  const url = `/rota/venues/${venueId}/staff/${person.id}/off-periods`
  const body = () => ({ from_date: from, to_date: to, note: note.trim() || null })

  const check = useMutation({
    mutationFn: () => api.post(url, { ...body(), dry_run: true }),
    onSuccess: r => { if (r.entries > 0) setPending(r); else add.mutate() },
  })
  const add = useMutation({
    mutationFn: () => api.post(url, body()),
    onSuccess: r => {
      setPending(null); setOpen(false); setNote(''); refresh()
      setDone(r.removed_entries > 0 ? `${entriesText(r.removed_entries)} in that period taken off the rota.` : null)
    },
  })
  const remove = useMutation({
    mutationFn: id => api.delete(`${url}/${id}`),
    onSuccess: () => { setDone(null); refresh() },
  })
  const busy = check.isPending || add.isPending
  const bad = !from || !to || to < from

  function row(p) {
    const now = p.from_date <= today && p.to_date >= today
    return (
      <div key={p.id} className="flex items-center gap-2 px-3 py-1.5">
        <div className="flex-1 min-w-0">
          <div className="text-sm">
            {fmtDay(p.from_date, true)}{p.to_date !== p.from_date && ' to ' + fmtDay(p.to_date, true)}
            {now && <span className="ml-2 text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Now</span>}
          </div>
          {p.note && <div className="text-xs text-muted-foreground truncate">{p.note}</div>}
        </div>
        <ConfirmDelete onConfirm={() => remove.mutate(p.id)} disabled={remove.isPending}
          label="Remove this period" confirmLabel="Yes, remove" />
      </div>
    )
  }

  return (
    <section className="rounded-xl border p-3 space-y-3">
      <div className="flex items-center gap-2">
        <CalendarOff className="w-4 h-4 text-muted-foreground" />
        <h3 className="text-sm font-semibold flex-1">Off the rota</h3>
      </div>
      <p className="text-xs text-muted-foreground">
        Dates they can't be put on the rota, e.g. long leave or a season away. Mark paid holiday on the rota instead, so it is paid.
      </p>
      {current.length > 0 && <div className="rounded-lg border divide-y">{current.map(row)}</div>}
      {past.length > 0 && (
        <div className="space-y-2">
          <Btn kind="quiet" onClick={() => setShowPast(v => !v)} className="-ml-2">
            <ChevronDown className={cn('w-4 h-4 transition-transform', showPast && 'rotate-180')} />
            {showPast ? 'Hide' : 'Show'} {past.length} past period{past.length === 1 ? '' : 's'}
          </Btn>
          {showPast && <div className="rounded-lg border divide-y">{past.map(row)}</div>}
        </div>
      )}
      {current.length > 0 && <p className="text-[11px] text-muted-foreground">Removing a period doesn't put back rota entries it took off.</p>}
      {open ? (
        <div className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <Field label="From">
              <DateButton value={from} onChange={v => { setFrom(v); if (to < v) setTo(v); setPending(null) }} label="Off the rota from" className="w-full" />
            </Field>
            <Field label="To (included)">
              <DateButton value={to} min={from} onChange={v => { setTo(v); setPending(null) }} label="Off the rota until" className="w-full" />
            </Field>
          </div>
          <Field label="Reason (optional)">
            <input className={inputCls} value={note} maxLength={200} onChange={e => setNote(e.target.value)} placeholder="e.g. Maternity leave, back home for the summer" />
          </Field>
          {pending ? (
            <ClearConfirm busy={busy} confirmLabel="Yes, add period" onConfirm={() => add.mutate()} onCancel={() => setPending(null)}
              text={`This takes ${entriesText(pending.entries)} between ${fmtDay(from)} and ${fmtDay(to)} off the rota. Removing the period later doesn't put them back.`} />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Btn kind="main" busy={busy} onClick={() => check.mutate()} disabled={bad || busy}>
                 Add period
              </Btn>
              <Btn onClick={() => { setOpen(false); setPending(null); check.reset(); add.reset() }}>Cancel</Btn>
            </div>
          )}
        </div>
      ) : (
        <Btn onClick={() => { setFrom(today); setTo(today); setNote(''); setDone(null); check.reset(); add.reset(); setOpen(true) }}>
          <Plus className="w-4 h-4" /> Add a period off the rota
        </Btn>
      )}
      {done && <p className="text-xs text-green-800 bg-green-50 border border-green-200 rounded-lg px-3 py-2">{done}</p>}
      <ErrorNote error={check.error || add.error || remove.error} />
    </section>
  )
}

/** Small badges for the staff list: leaving / left and off-rota periods. */
function StandingBadges({ person, today }) {
  const s = staffStanding(person, today)
  return (
    <>
      {s.left && <Chip>Left {fmtDay(s.leftOn)}</Chip>}
      {s.leaving && <Chip tone="due">Last day {fmtDay(s.leftOn)}</Chip>}
      {!s.left && s.offNow && (
        <Chip tone="due">Off the rota until {fmtDay(s.offNow.to_date)}</Chip>
      )}
      {!s.left && !s.offNow && s.offNext && (
        <Chip>Off the rota from {fmtDay(s.offNext.from_date)}</Chip>
      )}
    </>
  )
}

const EMPTY = {
  name: '', role_id: null, pay_type: 'fixed', pay_basis: 'week', default_rate: '',
  pay_method: 'cash', bank_amount: '', is_active: true, shift_rates: {},
}

function rateLabel(payType, basis) {
  if (payType === 'hourly') return 'Hourly rate (£ per hour)'
  if (basis === 'day') return 'Amount per day worked (£)'
  if (basis === 'shift') return 'Default amount per shift (£)'
  return 'Amount per week worked (£)'
}

const num = v => (v === '' || v == null ? null : readAmount(v))
// Pay type, paid per and rate: with the own shift rates, one pay, saved together.
const PAY_GROUP = ['pay_type', 'pay_basis', 'default_rate']
const paysPerShift = p => p.pay_type === 'hourly' || p.pay_basis === 'shift'

/** A person's role and pay as the API keeps them, from the form or a loaded row. */
function payOf(p) {
  const method = p.pay_method ?? 'cash'
  return {
    role_id:      p.role_id || null,
    pay_type:     p.pay_type,
    pay_basis:    p.pay_basis,
    default_rate: num(p.default_rate),
    pay_method:   method,
    bank_amount:  method === 'split' ? num(p.bank_amount) : null,
  }
}

const cents = v => (v === '' || v == null ? null : Math.round(readAmount(v) * 100))

/**
 * The own shift rates the form has, as they apply: paid hourly or per shift,
 * the rates in the form; otherwise they are hidden and not used, so
 * changing the pay away from hourly or per shift takes them all off, and
 * hidden rates are otherwise kept as the person has them.
 */
function formRates(form, base) {
  if (paysPerShift(form)) return form.shift_rates ?? {}
  return paysPerShift(base) ? {} : base.shift_rates ?? {}
}

/** Whether the own shift rates the form has differ from the person's as loaded. */
function ratesEdited(form, base) {
  const was = base.shift_rates ?? {}
  const now = formRates(form, base)
  return [...new Set([...Object.keys(was), ...Object.keys(now)])].some(id => cents(now[id]) !== cents(was[id]))
}

/**
 * The whole shift_rates list the API takes: the own rates the form has
 * (formRates(); a blank is no own rate). Sent with the rest of the pay, so
 * every own rate from the week picked is what the form shows; a shift left
 * out has no own rate from then.
 */
function ratesList(form, base) {
  return Object.entries(formRates(form, base))
    .filter(([, rate]) => rate != null && rate !== '')
    .map(([shift_id, rate]) => ({ shift_id, rate: readAmount(rate) }))
}

/** The form's role and pay fields, from a loaded row. */
const payForm = p => ({
  role_id:      p.role_id ?? null,
  pay_type:     p.pay_type,
  pay_basis:    p.pay_basis,
  default_rate: p.default_rate ?? '',
  pay_method:   p.pay_method ?? 'cash',
  bank_amount:  p.bank_amount ?? '',
  shift_rates:  p.shift_rates ?? {},
})

/**
 * The staff delete's confirm, in the editor's scrolling body. The API
 * deletes someone only when no week has anything of theirs; anyone else is
 * made inactive (the same reply both ways), so the confirm says so first.
 */
function StaffDelete({ name, busy, onYes, onCancel }) {
  const [ref, buttonsRef] = useIntoView('open')
  return (
    <div ref={ref} className="w-full rounded-lg border border-red-200 bg-red-50 p-3 space-y-3" data-testid="staff-delete">
      <p className="text-xs text-red-900">
        {name} is deleted only if they have never had hours, pay or tips in any week. Otherwise they are
        taken off new rotas instead, so the weeks they are in keep them.
      </p>
      <div ref={buttonsRef} className="flex flex-wrap gap-2">
        <Btn kind="danger" busy={busy} onClick={onYes} disabled={busy}>
           Yes, delete
        </Btn>
        <Btn onClick={onCancel} disabled={busy}>
          Cancel
        </Btn>
      </div>
    </div>
  )
}

function StaffEditor({ venueId, initial, live, roles, shifts, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [form, setForm] = useState(() => ({ ...EMPTY, ...initial, ...payForm({ ...EMPTY, ...initial }) }))
  // What the dated fields are compared with: the person as loaded (or after a Remove).
  const [base, setBase] = useState(initial)
  const [week, setWeek] = useState(null) // null = this week
  const [deleting, setDeleting] = useState(false)
  // This week as the API has it (the venue's zone).
  const thisWeek = live?.this_week ?? initial.this_week
  const perShift = paysPerShift(form)
  const activeShifts = shifts.filter(s => s.is_active || form.shift_rates[s.id] != null)
  // The person as loaded words their pay in the confirm with its unit.
  const person = live ?? initial
  const names = useMemo(() => ruleNames({ shifts, roles, person }), [shifts, roles, person])

  const opened = useRef(JSON.stringify(form)) // as the window opened: what differs is not saved
  const pay = payOf(form)
  const basePay = payOf(base)
  const changedPay = Object.fromEntries(Object.entries(pay).filter(([k, v]) => v !== basePay[k]))
  // Any part of the pay changed (pay type, paid per, rate or an own shift
  // rate): all of it as the form shows it, own rates too, so the pay from
  // the week picked is the form's. Sent in part, the API would fill in the
  // rest at that week's values, which could read an own rate of £11.00 an
  // hour as £11.00 a shift.
  const payChanged = PAY_GROUP.some(k => k in changedPay) || ratesEdited(form, base)
  if (payChanged) for (const k of PAY_GROUP) changedPay[k] = pay[k]
  const dated = Object.keys(changedPay).length > 0
  // Back to this week once nothing dated is changed.
  useEffect(() => { if (!dated) setWeek(null) }, [dated])

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['cash-recon-config', venueId] })
    qc.invalidateQueries({ queryKey: ['rota-week'] })
    qc.invalidateQueries({ queryKey: ['rota-pay'] })
    return qc.invalidateQueries({ queryKey: ['rota-staff', venueId] })
  }
  const rs = useRuleSave(d => api.patch(`/rota/venues/${venueId}/staff/${initial.id}`, {
    name: form.name.trim(),
    is_active: form.is_active,
    ...changedPay,
    ...(payChanged ? { shift_rates: ratesList(form, base) } : {}),
    ...d,
  }), { onSaved: () => { refresh(); onClose() }, thisWeek })
  const set = patch => { setForm(f => ({ ...f, ...patch })); rs.cancel() }

  // A change removed: its weeks went back, and so may this week's role and
  // pay. Start the form's role and pay again from the person as they are now.
  async function afterRemove() {
    rs.cancel()
    await refresh()
    const fresh = qc.getQueryData(['rota-staff', venueId])?.find(x => x.id === initial.id)
    if (fresh) {
      setBase(fresh)
      setForm(f => ({ ...f, ...payForm(fresh) }))
      opened.current = JSON.stringify({ ...JSON.parse(opened.current), ...payForm(fresh) })
    }
  }

  const remove = useMutation({
    mutationFn: () => api.delete(`/rota/venues/${venueId}/staff/${initial.id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['rota-staff', venueId] })
      qc.invalidateQueries({ queryKey: ['cash-recon-config', venueId] })
      onClose()
    },
  })

  return (
    <Modal title={initial.name} onClose={onClose} dirty={JSON.stringify(form) !== opened.current && !deleting}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} disabled={!form.name.trim() || deleting} quiet={deleting} />
        <DeleteButton label="Delete staff member" disabled={remove.isPending || deleting}
          onClick={() => { rs.cancel(); setDeleting(true) }} />
      </>}>
      <Field label="Name">
        <input className={inputCls} value={form.name} onChange={e => set({ name: e.target.value })} maxLength={200} />
      </Field>
      <Field label="Job role" hint={roles.length ? 'It says how many tip points they earn.' : 'Add roles on the Job roles page.'}>
        <select className={inputCls} value={form.role_id ?? ''} onChange={e => set({ role_id: e.target.value || null })}>
          <option value="">No role</option>
          {roles.filter(r => r.is_active || r.id === form.role_id).map(r => (
            <option key={r.id} value={r.id}>{r.name}</option>
          ))}
        </select>
      </Field>
      <Field group label="Pay type">
        <Segmented value={form.pay_type} options={PAY_TYPES} onChange={v => set({ pay_type: v })} />
      </Field>
      {form.pay_type === 'fixed' && (
        <Field group label="Fixed pay is">
          <Segmented value={form.pay_basis} options={PAY_BASES} onChange={v => set({ pay_basis: v })} />
        </Field>
      )}
      <Field label={rateLabel(form.pay_type, form.pay_basis)}>
        <input className={inputCls} inputMode="decimal" value={form.default_rate ?? ''}
          onChange={e => set({ default_rate: amountKeys(e.target.value, { minus: false }) })} placeholder="0.00" />
      </Field>
      {perShift && (
        <Field group label={form.pay_type === 'hourly' ? 'Hourly rate per shift (blank = default rate)' : 'Amount per shift (blank = default amount)'}
          hint="Part of the pay: these apply from the same week as it.">
          {activeShifts.length === 0 ? (
            <p className="text-xs text-muted-foreground">No shifts yet. Add them on the Rota setup page.</p>
          ) : (
            <div className="rounded-lg border divide-y">
              {activeShifts.map(s => (
                <div key={s.id} className="flex items-center gap-3 px-3 py-1.5">
                  <span className="flex-1 min-w-0 text-sm truncate">
                    {s.name} <span className="text-xs text-muted-foreground">{hhmm(s.start_time)}–{hhmm(s.end_time)}</span>
                  </span>
                  <span className="text-sm text-muted-foreground">£</span>
                  <input className={cn(inputCls, 'w-24 text-right tabular-nums')}
                    inputMode="decimal" aria-label={`${s.name} rate`}
                    value={form.shift_rates[s.id] ?? ''} placeholder={form.default_rate || '0.00'}
                    onChange={e => set({ shift_rates: { ...form.shift_rates, [s.id]: amountKeys(e.target.value, { minus: false }) } })} />
                </div>
              ))}
            </div>
          )}
        </Field>
      )}
      <Field group label="Paid by" hint={form.pay_method === 'split'
        ? 'This amount goes by bank transfer each week; the rest is cash in hand. A week that pays less goes all to the bank.'
        : 'Shown on the rota pay and wages as bank transfer or cash in hand.'}>
        <Segmented value={form.pay_method} options={PAY_METHODS} onChange={v => set({ pay_method: v })} />
      </Field>
      {form.pay_method === 'split' && (
        <Field label="Bank transfer each week (£)">
          <input className={inputCls} inputMode="decimal" value={form.bank_amount ?? ''}
            onChange={e => set({ bank_amount: amountKeys(e.target.value, { minus: false }) })} placeholder="0.00" />
        </Field>
      )}
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated && !deleting} names={names} label="Role and pay apply from"
        hint={w => `Weeks before ${wcText(w)} keep the role and pay they had. The name, and whether they are on the rota, apply to every week.`} />
      <Check checked={form.is_active} onChange={v => set({ is_active: v })} label="On the rota and in new wage weeks" />
      <p className="text-[11px] text-muted-foreground -mt-2">
        Off, they are hidden from every week they have no hours, pay or tips in. For someone who is leaving,
        set a leaving date below instead.
      </p>
      {deleting && (
        <StaffDelete name={initial.name} busy={remove.isPending} onYes={() => remove.mutate()}
          onCancel={() => setDeleting(false)} />
      )}
      <ErrorNote error={rs.error || remove.error} />
      {live && (
        <div className="space-y-3 pt-1">
          <p className="text-sm text-muted-foreground">Each of these saves by itself, not with the Save below.</p>
          <section className="rounded-xl border p-3 space-y-3" data-testid="staff-rule-changes">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-muted-foreground" />
              <h3 className="text-sm font-semibold flex-1">Role and pay changes</h3>
            </div>
            <p className="text-xs text-muted-foreground">
              Changes made from a week, latest week first. A week's pay (pay type, paid per, rate and own shift
              rates) is one entry. Remove one to put its weeks back to what they had before it; it shows what that changes first.
            </p>
            <RuleChangeList changes={live.changes} names={names} canRemove onRemoved={afterRemove}
              empty="No role or pay change from a week yet." />
          </section>
          <LeavingSection venueId={venueId} person={live} />
          <OffPeriodsSection venueId={venueId} person={live} />
          <CustomFieldsCard objectKey="staff.people" values={live.custom} canEdit
            onSave={async custom => {
              await api.patch('/rota/venues/' + venueId + '/staff/' + live.id, { custom })
              qc.invalidateQueries({ queryKey: ['rota-staff', venueId] })
            }} />
        </div>
      )}
    </Modal>
  )
}

function Staff() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useVenues()
  const [venueId] = useVenueChoice(venues)
  const { data: setup } = useRotaSetup()
  const [editing, setEditing] = useState(null) // null | 'new' | staff row
  const [showLeft, setShowLeft] = useState(false)
  // Staff & rota setup = View: the list can be read, not changed.
  const { canManage } = usePermission('staff')

  const { data: staff = [], isLoading } = useQuery({
    queryKey: ['rota-staff', venueId],
    queryFn:  () => api.get(`/rota/venues/${venueId}/staff`),
    enabled:  !!venueId,
  })
  const roles = setup?.roles ?? []
  const shifts = setup?.shifts ?? []
  const roleById = useMemo(() => Object.fromEntries(roles.map(r => [r.id, r])), [roles])
  // People past their last working day go in their own group under the list.
  const today = todayStr()
  const current = useMemo(() => staff.filter(s => !staffStanding(s, today).left), [staff, today])
  const left = useMemo(() => staff.filter(s => staffStanding(s, today).left), [staff, today])
  // The editor reads the person from the list, so leaving / off-rota changes show at once.
  const live = editing && editing !== 'new' ? staff.find(s => s.id === editing.id) ?? null : null

  const reorder = useMutation({
    // Left people keep their place after everyone current.
    mutationFn: ids => api.put(`/rota/venues/${venueId}/staff/reorder`, { ids: [...ids, ...left.map(s => s.id)] }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['rota-staff', venueId] }),
  })

  function personRow(s) {
    const role = s.role_id ? roleById[s.role_id] : null
    return (
      // kit-ok: the whole row is one tap target
      <button type="button" onClick={() => setEditing(s)} disabled={!canManage} data-staff={s.name}
        className="w-full min-h-[60px] flex flex-wrap items-center gap-x-4 gap-y-1 text-left rounded-lg px-2 py-2 hover:bg-muted disabled:hover:bg-transparent disabled:cursor-default touch-manipulation">
        <span className="flex-1 basis-40 min-w-0">
          <span className="flex flex-wrap items-center gap-2 text-base font-semibold">{s.name}<StandingBadges person={s} today={today} />{!s.is_active && <Chip>Not on the rota</Chip>}</span>
          <span className="block text-sm text-muted-foreground">{role?.name ?? 'No job role'}</span>
        </span>
        <span className="text-sm text-right">{payWords(s)}</span>
      </button>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader title="Staff" says={isLoading ? ' ' : staffSentence(staff, today)}>
        {canManage && (
          <Btn kind="main" onClick={() => setEditing('new')} disabled={!venueId}>
            <Plus className="w-4 h-4" /> Add someone
          </Btn>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl px-4 sm:px-6 pt-1 pb-10 space-y-3">
          {!canManage && <ReadOnlyNotice what="the staff list" />}
          {isLoading ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : staff.length === 0 ? (
            <EmptyPage title="Nobody here yet" text="Add the people who work at this venue. They go on the rota, and their pay is worked out from it.">
              {canManage && <Btn kind="next" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> Add someone</Btn>}
            </EmptyPage>
          ) : current.length > 0 && (
            <>
              <SortableRows items={current} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={personRow} />
              {canManage && <p className="text-sm text-muted-foreground">Tap someone to change their job role, pay, leaving date or time off. Drag them into the order the rota and the wages show.</p>}
            </>
          )}
          {left.length > 0 && (
            <div className="space-y-2 pt-2">
              <Btn kind="quiet" onClick={() => setShowLeft(v => !v)} aria-expanded={showLeft} className="-ml-2">
                <ChevronDown className={cn('w-4 h-4 transition-transform', showLeft && 'rotate-180')} />
                {left.length === 1 ? '1 person who left' : left.length + ' people who left'}
              </Btn>
              {showLeft && (
                <>
                  <p className="text-sm text-muted-foreground">They are not on new rotas or wages. The weeks up to their last day still show them.</p>
                  <div className="rounded-xl border divide-y overflow-hidden">
                    {left.map(s => <div key={s.id} className="px-2 py-1">{personRow(s)}</div>)}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      </div>

      {/* A new staff member: the plain form drawn from the route's schema (the
          same one Pepper's open_form opens, Pepper-first 8A3); per-shift rates,
          leaving dates and time off are set by opening them afterwards. */}
      {editing === 'new' && (
        <Modal title="Add someone" onClose={() => setEditing(null)}>
          <PlainForm formKey="staff_member" venueId={venueId} onSaved={() => setEditing(null)} onCancel={() => setEditing(null)} />
        </Modal>
      )}
      {editing && editing !== 'new' && (
        <StaffEditor venueId={venueId} initial={editing} live={live}
          roles={roles} shifts={shifts} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

export default inRole('staff', 'Staff', Staff)
