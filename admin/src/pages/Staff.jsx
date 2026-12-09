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

import { useEffect, useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format } from 'date-fns'
import { UsersRound, Plus, Loader2, LogOut, CalendarOff, ChevronDown, History } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { PlainForm } from '@/components/forms/PlainForm'
import { CustomFieldsCard } from '@/components/forms/CustomFields'
import { cn } from '@/lib/utils'
import { PAY_TYPES, staffRateLabel } from '@/pages/CashRecon'
import { PAY_METHODS, payMethodLabel } from '@shared/payMethod.js'
import {
  useVenues, useVenueChoice, useRotaSetup, PageHeader, VenuePicker, Segmented,
  SortableRows, Modal, Field, inputCls, ConfirmDelete, ErrorNote, PAY_BASES, hhmm,
  DateButton, fmtDay, addDay, staffStanding,
  wcText, RuleWeekField, useRuleSave, RuleSaveButtons, RuleChangeList, ruleNames, DeleteButton, useIntoView,
} from '@/components/staff/shared'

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
        <button type="button" onClick={onConfirm} disabled={busy}
          className="h-11 px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
          {busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {confirmLabel}
        </button>
        <button type="button" onClick={onCancel}
          className="h-11 px-3 rounded-lg border text-xs touch-manipulation hover:bg-muted">Cancel</button>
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
              <button type="button" onClick={startEdit}
                className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">Change date</button>
              <button type="button" onClick={() => setAskClear(true)}
                className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">Clear leaving date</button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-xs text-muted-foreground">
            For someone who has resigned or been let go. They stay on the rota up to their last working day, and earlier weeks keep showing them.
          </p>
          <button type="button" onClick={startEdit}
            className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">Set a leaving date</button>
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
              <button type="button" onClick={() => check.mutate()} disabled={!date || busy}
                className="h-11 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Save leaving date
              </button>
              <button type="button" onClick={() => { setOpen(false); check.reset(); apply.reset() }}
                className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">Cancel</button>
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
            {fmtDay(p.from_date, true)} to {fmtDay(p.to_date, true)}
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
        Dates they can't be put on the rota, e.g. long leave or a season away. Paid holiday still goes on the rota as PTO.
      </p>
      {current.length > 0 && <div className="rounded-lg border divide-y">{current.map(row)}</div>}
      {past.length > 0 && (
        <div className="space-y-2">
          <button type="button" onClick={() => setShowPast(v => !v)}
            className="h-11 px-2 -ml-2 rounded-lg text-xs text-muted-foreground touch-manipulation hover:bg-muted flex items-center gap-1">
            <ChevronDown className={cn('w-4 h-4 transition-transform', showPast && 'rotate-180')} />
            {showPast ? 'Hide' : 'Show'} {past.length} past period{past.length === 1 ? '' : 's'}
          </button>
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
              <button type="button" onClick={() => check.mutate()} disabled={bad || busy}
                className="h-11 px-3 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
                {busy && <Loader2 className="w-4 h-4 animate-spin" />} Add period
              </button>
              <button type="button" onClick={() => { setOpen(false); setPending(null); check.reset(); add.reset() }}
                className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted">Cancel</button>
            </div>
          )}
        </div>
      ) : (
        <button type="button" onClick={() => { setFrom(today); setTo(today); setNote(''); setDone(null); check.reset(); add.reset(); setOpen(true) }}
          className="h-11 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted flex items-center gap-1.5">
          <Plus className="w-4 h-4" /> Add a period off the rota
        </button>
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
      {s.left && <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Left {fmtDay(s.leftOn)}</span>}
      {s.leaving && <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Last day {fmtDay(s.leftOn)}</span>}
      {!s.left && s.offNow && (
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-amber-100 text-amber-900">Off rota until {fmtDay(s.offNow.to_date)}</span>
      )}
      {!s.left && !s.offNow && s.offNext && (
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">Off rota from {fmtDay(s.offNext.from_date)}</span>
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

const num = v => (v === '' || v == null ? null : Number(v))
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

const cents = v => (v === '' || v == null ? null : Math.round(Number(v) * 100))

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
    .map(([shift_id, rate]) => ({ shift_id, rate: Number(rate) }))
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
        {name} is deleted only if they have never had hours, pay or tips in any week. Otherwise they are made
        inactive instead, so the weeks they are in keep them.
      </p>
      <div ref={buttonsRef} className="flex flex-wrap gap-2">
        <button type="button" onClick={onYes} disabled={busy}
          className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
          {busy && <Loader2 className="w-4 h-4 animate-spin" />} Yes, delete
        </button>
        <button type="button" onClick={onCancel} disabled={busy}
          className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
          Cancel
        </button>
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
    <Modal title={`Edit ${initial.name}`} onClose={onClose}
      footer={<>
        <RuleSaveButtons rs={rs} week={week} dated={dated} disabled={!form.name.trim() || deleting} quiet={deleting} />
        <DeleteButton label="Delete staff member" disabled={remove.isPending || deleting}
          onClick={() => { rs.cancel(); setDeleting(true) }} />
      </>}>
      <Field label="Name">
        <input className={inputCls} value={form.name} onChange={e => set({ name: e.target.value })} maxLength={200} />
      </Field>
      <Field label="Role" hint={roles.length ? 'The role sets the tip points multiplier.' : 'Add roles on the Roles page.'}>
        <select className={inputCls} value={form.role_id ?? ''} onChange={e => set({ role_id: e.target.value || null })}>
          <option value="">No role</option>
          {roles.filter(r => r.is_active || r.id === form.role_id).map(r => (
            <option key={r.id} value={r.id}>{r.name} (×{r.points_multiplier})</option>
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
          onChange={e => set({ default_rate: e.target.value.replace(/[^0-9.]/g, '') })} placeholder="0.00" />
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
                  <input className="h-12 w-24 rounded-lg border bg-background px-2 text-sm text-right tabular-nums touch-manipulation"
                    inputMode="decimal" aria-label={`${s.name} rate`}
                    value={form.shift_rates[s.id] ?? ''} placeholder={form.default_rate || '0.00'}
                    onChange={e => set({ shift_rates: { ...form.shift_rates, [s.id]: e.target.value.replace(/[^0-9.]/g, '') } })} />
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
            onChange={e => set({ bank_amount: e.target.value.replace(/[^0-9.]/g, '') })} placeholder="0.00" />
        </Field>
      )}
      <RuleWeekField rs={rs} value={week} onChange={setWeek} show={dated && !deleting} names={names} label="Role and pay apply from"
        hint={w => `Weeks before ${wcText(w)} keep the role and pay they had. Name and Active apply to every week.`} />
      <label className="flex items-center gap-3 min-h-[48px] touch-manipulation">
        <input type="checkbox" className="w-5 h-5" checked={form.is_active} onChange={e => set({ is_active: e.target.checked })} />
        <span className="text-sm">Active (shown on the rota and new wage weeks)</span>
      </label>
      <p className="text-[11px] text-muted-foreground -mt-2">
        Turning Active off hides them from every week they have no hours, pay or tips in. To keep them on
        earlier weeks, set a leaving date below instead.
      </p>
      {deleting && (
        <StaffDelete name={initial.name} busy={remove.isPending} onYes={() => remove.mutate()}
          onCancel={() => setDeleting(false)} />
      )}
      <ErrorNote error={rs.error || remove.error} />
      {live && (
        <div className="space-y-3 pt-1">
          <p className="text-[11px] text-muted-foreground">These save straight away, separately from Save below.</p>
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

export default function Staff() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useVenueChoice(venues)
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
    const rate = staffRateLabel(s)
    const shiftRateCount = Object.keys(s.shift_rates ?? {}).length
    return (
      <button type="button" onClick={() => setEditing(s)} disabled={!canManage}
        className={cn('w-full min-h-[48px] flex flex-wrap items-center gap-x-3 gap-y-1 text-left rounded-lg px-2 py-1.5 hover:bg-muted disabled:hover:bg-transparent disabled:cursor-default touch-manipulation', !s.is_active && 'opacity-60')}>
        <span className="flex-1 basis-32 min-w-0 truncate text-sm font-medium">{s.name}</span>
        <StandingBadges person={s} today={today} />
        {role && <span className="text-[11px] px-2 py-0.5 rounded-full bg-primary/10 text-primary">{role.name}</span>}
        <span className="text-[11px] px-2 py-0.5 rounded-full bg-muted text-muted-foreground">
          {s.pay_type === 'hourly' ? 'Hourly' : `Fixed ${PAY_BASES.find(b => b.value === s.pay_basis)?.label.toLowerCase() ?? ''}`}
          {rate ? ` · ${rate}` : ''}
          {shiftRateCount > 0 ? ` · ${shiftRateCount} shift rate${shiftRateCount > 1 ? 's' : ''}` : ''}
        </span>
        {(s.pay_method ?? 'cash') !== 'cash' && (
          <span className="text-[11px] px-2 py-0.5 rounded-full bg-sky-100 text-sky-800">{payMethodLabel(s.pay_method, s.bank_amount)}</span>
        )}
        {!s.is_active && <span className="text-[11px] text-muted-foreground">Inactive</span>}
      </button>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader icon={UsersRound} title="Staff">
        <VenuePicker venues={venues} venueId={venueId} onChange={setVenueId} />
        {canManage && (
          <button type="button" onClick={() => setEditing('new')} disabled={!venueId}
            className="h-10 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
            <Plus className="w-4 h-4" /> Add staff
          </button>
        )}
      </PageHeader>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-4 space-y-3">
          {canManage ? (
            <p className="text-xs text-muted-foreground">
              Drag to change the order used on the rota and wages. Tap a person to edit their role and pay.
            </p>
          ) : <ReadOnlyNotice what="the staff list" />}
          {isLoading ? (
            <div className="flex justify-center py-12"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>
          ) : staff.length === 0 ? (
            <p className="text-sm text-muted-foreground py-8 text-center">No staff for this venue yet.</p>
          ) : current.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">Everyone on this venue's staff has left.</p>
          ) : (
            <SortableRows items={current} locked={!canManage} onReorder={ids => reorder.mutate(ids)} renderItem={personRow} />
          )}
          {current.length > 0 && (
            <p className="text-xs text-muted-foreground">
              {current.filter(s => s.is_active).length} active. Rates shown are each person's default; per-shift rates are set inside the person.
            </p>
          )}
          {left.length > 0 && (
            <div className="space-y-2 pt-2">
              <button type="button" onClick={() => setShowLeft(v => !v)} aria-expanded={showLeft}
                className="h-11 px-2 -ml-2 rounded-lg text-sm font-medium touch-manipulation hover:bg-muted flex items-center gap-1.5">
                <ChevronDown className={cn('w-4 h-4 transition-transform', showLeft && 'rotate-180')} />
                Left ({left.length})
              </button>
              {showLeft && (
                <>
                  <p className="text-xs text-muted-foreground">
                    Past their last working day: not on the rota or new wage weeks. Weeks up to their last day still show them.
                  </p>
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
        <Modal title="Add staff member" onClose={() => setEditing(null)}>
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
