// src/components/cashRecon/parts.jsx
//
// What the cash-up's screens share: the money and date helpers, the wage
// entries made for a week, the week's sums (reconCalc()), and the small parts
// a day, a week and the wages are drawn with. pages/CashRecon.jsx hands on
// what other areas use.

import { createContext, useContext, useId, useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { addDays, format, parseISO, startOfISOWeek } from 'date-fns'
import { Check as Tick, CreditCard, Loader2, MessageSquare } from 'lucide-react'
import { splitPay } from '@shared/payMethod.js'
import { cashDay, cashWeek, isSales, reconSetup } from '@shared/cashRecon.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, Modal, Pick, inputCls } from '@/components/kit'
import { STATUS_WORDS, amountKeys, readAmount } from './cashWords'

// True inside a part of the cash-up the person can only view (Cash-up = View,
// or a day that is sent in): boxes become read-only and the ways to change
// things go. The API refuses the changes too.
export const CashReadOnly = createContext(false)

export function fmt(amount) {
  if (amount == null || amount === '' || isNaN(Number(amount))) return '—'
  const n = Number(amount)
  return (Math.round(n * 100) < 0 ? '-' : '') + '£' + Math.abs(n).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

export const parseNum = readAmount

/** Today, by this device's clock. */
export const todayStr = () => format(new Date(), 'yyyy-MM-dd')

export function getMonday(date) {
  // returns YYYY-MM-DD string for Monday of the ISO week containing `date`
  return format(startOfISOWeek(date instanceof Date ? date : new Date(date)), 'yyyy-MM-dd')
}

export function isoWeekDates(weekStartStr) {
  const start = parseISO(weekStartStr)
  return Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'))
}

// "Paid on" day for a cash wage: which day of the week the cash came out of
// the till (cash_wage_entries.paid_date). That day's variance adds it back.
// '' = no day, so the wage only balances in the week's variance.
export function PaidDaySelect({ weekStart, value, onChange, disabled, className, allowEmpty = true, emptyLabel = 'No day' }) {
  const days = weekStart ? isoWeekDates(weekStart) : []
  return (
    <Pick value={value ?? ''} disabled={disabled} onChange={v => onChange(v || null)} label="Paid on" className={className}>
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {days.map(d => <option key={d} value={d}>{format(parseISO(d), 'EEE d')}</option>)}
    </Pick>
  )
}

// A petty cash expense paid by card rather than from the till: still recorded,
// but left out of every sum (Total expenses and the variance).
export function PaidByCardToggle({ checked, onChange }) {
  return <Check checked={checked} onChange={onChange} label="Paid by card" hint="It didn't come out of the till, so the cash-up leaves it out." />
}

export function CardBadge() {
  return <Chip><CreditCard className="w-3 h-3 mr-1" />Card</Chip>
}

// A service-charge/tips source can independently add to, subtract from, or
// sit out of each side of the reconciliation-variance adjustment (Takings
// and Income) — e.g. a source that's counted in Takings but needs to be
// DEDUCTED (not the usual "add") because it was refunded out of the till
// separately. The figures themselves are worked out in shared/cashRecon.js.
export const SC_EFFECTS = [
  { value: 'none',     label: 'No effect' },
  { value: 'add',      label: 'Add' },
  { value: 'subtract', label: 'Take off' },
]

export function ScEffectBadge({ effect, label, colourClass }) {
  if (effect === 'none') return null
  const sign = effect === 'add' ? '+' : '−'
  return <span className={cn('ml-1 text-xs', colourClass)}>↳ {label} {sign}</span>
}

/**
 * How an income source counts, beside its name in the grids: left out of
 * reconciliation, or counted but not sales (counts_as_sales false: other
 * money in, never in Total Income). Nothing for a sales source.
 */
export function SourceTag({ source, className }) {
  if (source.exclude_from_recon) return <span className={cn('text-xs text-muted-foreground shrink-0', className)}>(not counted)</span>
  if (!isSales(source)) return <span className={cn('text-xs text-muted-foreground shrink-0', className)}>(not sales)</span>
  return null
}

// ── Staff pay type + week wage entries ───────────────────────────────────────
//
// cash_staff.pay_type decides what default_rate means: £ per hour for hourly
// staff, £ per week for fixed staff. These helpers are the one place that
// turns a staff member (or the venue's default wage list) into wage entries
// for a week, shared by WagesView, MobileWages and the Cash Dashboard's week
// staff widget.

export const PAY_TYPES = [
  { value: 'fixed',  label: 'Fixed' },
  { value: 'hourly', label: 'Hourly' },
]

const BASIS_SUFFIX = { week: '/wk', day: '/day', shift: '/shift' }

export function staffRateLabel(staff) {
  if (staff?.default_rate == null || staff.default_rate === '') return null
  return (staff.pay_type ?? 'fixed') === 'hourly'
    ? `${fmt(staff.default_rate)}/hr`
    : `${fmt(staff.default_rate)}${BASIS_SUFFIX[staff.pay_basis ?? 'week'] ?? '/wk'}`
}

/** A fresh wage entry for one staff member, seeded from their pay type and default rate. */
export function wageEntryForStaff(staff, entryType = staff.pay_type ?? 'fixed') {
  const hourly = entryType === 'hourly'
  const rate = staff.default_rate != null ? String(staff.default_rate) : ''
  // A per-day or per-shift fixed rate isn't a week's pay: leave the amount
  // blank (the Rota's "Fill wages" works it out from the shifts worked).
  const weekly = !hourly && (staff.pay_basis ?? 'week') === 'week'
  return {
    staff_id:    staff.id,
    name:        staff.name,
    entry_type:  entryType,
    hours:       '',
    rate:        hourly ? rate : '',
    total:       weekly ? rate : '',
    bank_amount: weekly && rate ? String(splitPay(rate, staff.pay_method, staff.bank_amount).bank || '') : '',
    cash_amount: '',
    notes:       '',
  }
}

/**
 * True when the person's last working day (cash_staff.left_on, migration
 * 164) is before the week starting `weekStart`: they aren't offered for it.
 * left_on comes from `SELECT *`, so it may be a full timestamp string.
 */
export function leftBeforeWeek(staff, weekStart) {
  const leftOn = staff?.left_on ? String(staff.left_on).slice(0, 10) : null
  return !!leftOn && !!weekStart && leftOn < weekStart
}

/**
 * Entries for a week with nothing saved yet: the venue's default wage list
 * if one has been set, otherwise every active staff member. People who left
 * before the week are left out of both.
 */
export function defaultWageEntries(config, weekStart) {
  const defaults = config?.wage_defaults ?? []
  if (defaults.length > 0) {
    const staffById = Object.fromEntries((config?.staff ?? []).map(s => [s.id, s]))
    return defaults
      .filter(d => !leftBeforeWeek(staffById[d.staff_id], weekStart))
      .map(d => wageEntryForStaff(
        staffById[d.staff_id] ?? { id: d.staff_id, name: d.staff_name, default_rate: d.staff_default_rate },
        d.entry_type ?? 'fixed',
      ))
  }
  return (config?.staff ?? []).filter(s => s.is_active && !leftBeforeWeek(s, weekStart)).map(s => wageEntryForStaff(s))
}

// ── What a day, a week and the wages are drawn with ──────────────────────────

/** Where a day has got to: not started, not sent in, sent in. */
export function StatusBadge({ status }) {
  const { words, tone } = STATUS_WORDS[status] || STATUS_WORDS.none
  return <Chip tone={tone}>{words}</Chip>
}

// `error`: DayView's saveErr, "Not saved" and why (saveFailedWords()).
export function SaveIndicator({ saving, saved, error }) {
  if (saving) return <span className="inline-flex items-center gap-1 text-sm text-muted-foreground"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Saving…</span>
  if (error) return <span className="text-sm text-red-700" role="alert" data-testid="cash-save-failed">{error}</span>
  if (saved) return <span className="inline-flex items-center gap-1 text-sm font-medium text-emerald-700" role="status"><Tick className="w-4 h-4" /> Saved</span>
  return null
}

/**
 * An amount of money. A text box, not a number one, which a scroll over it
 * changes. What is typed stays as typed ("1,234.50", "12,50"): parseNum()
 * reads it (readAmount() in cashWords.js).
 * `notSaved`: the day's last save was refused, so what it shows isn't saved.
 */
export function AmountInput({ value, onChange, onBlur, placeholder = '0.00', label, className, notSaved = false }) {
  const readOnly = useContext(CashReadOnly)
  return (
    <span className={cn('relative block', className)}>
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground pointer-events-none">£</span>
      <input type="text" inputMode="decimal" placeholder={placeholder} aria-label={label} value={value} readOnly={readOnly}
        aria-invalid={notSaved || undefined}
        onChange={e => onChange(amountKeys(e.target.value))}
        onBlur={readOnly ? undefined : onBlur}
        className={cn(inputCls, 'h-12 pl-7 text-right text-base tabular-nums',
          readOnly && 'bg-muted/40 focus:ring-0', notSaved && !readOnly && 'border-destructive bg-destructive/5')} />
    </span>
  )
}

export function TextInput({ value, onChange, placeholder, label, className }) {
  const readOnly = useContext(CashReadOnly)
  return (
    <input type="text" placeholder={placeholder} aria-label={label} value={value} readOnly={readOnly}
      onChange={e => onChange(e.target.value)}
      className={cn(inputCls, 'h-12 text-base', readOnly && 'bg-muted/40 focus:ring-0', className)} />
  )
}

/** The note on one figure: a button that shows there is one, and the window it is written in. */
export function NoteButton({ label, value, onSave }) {
  const readOnly = useContext(CashReadOnly)
  const [draft, setDraft] = useState(null) // the words while the window is open
  const hasNote = !!(value && value.trim())
  const id = useId()
  // View only: a note can be read, and there is nothing to open without one.
  if (readOnly && !hasNote) return <span className="h-12 w-12 shrink-0" />
  const close = () => setDraft(null)
  return (
    <>
      {/* kit-ok: a note's own amber mark */}
      <button type="button" title={hasNote ? value : 'Add a note'} aria-label={(hasNote ? 'The note on ' : 'Add a note to ') + label} onClick={() => setDraft(value ?? '')}
        className={cn('h-12 w-12 shrink-0 rounded-lg flex items-center justify-center touch-manipulation hover:bg-muted',
          hasNote ? 'bg-amber-100 text-amber-900' : 'text-muted-foreground')}>
        <MessageSquare className={cn('w-4 h-4', hasNote && 'fill-current')} />
      </button>
      {draft !== null && (
        <Modal title={'Note on ' + label} onClose={close} dirty={!readOnly && draft !== (value ?? '')}
          footer={readOnly ? <Btn onClick={close}>Close</Btn> : (
            <><Btn onClick={close}>Cancel</Btn><Btn kind="main" onClick={() => { onSave(draft); close() }}>Save note</Btn></>
          )}>
          <textarea id={id} autoFocus={!readOnly} readOnly={readOnly} value={draft} rows={4} aria-label={'Note on ' + label}
            onChange={e => setDraft(e.target.value)} placeholder="Why it is what it is, for whoever checks it"
            className={cn(inputCls, 'h-auto py-2.5 resize-none')} />
        </Modal>
      )}
    </>
  )
}

// ── WEEK RECON MATHS (shared) ─────────────────────────────────────────────────
//
// The one implementation of the week grid's figures: day/week totals and
// the variance. SpreadsheetView calls it with its
// own override-aware cell reader (uncommitted edits); the Cash Recon
// Dashboard widgets (components/cashRecon/widgets.jsx) call it through
// useReconWeek() with the saved values only. Keep any change to these
// formulas here so the grid and the dashboard can never disagree.

export function savedCellVal(detail, date, cat, id) {
  const day = detail?.days?.[date]
  if (!day) return ''
  if (cat === 'income')  return String(day.income.find(r => r.source_id  === id)?.gross_amount ?? '')
  if (cat === 'sc')      return String(day.sc.find(r => r.source_id      === id)?.amount       ?? '')
  if (cat === 'takings') return String(day.takings.find(r => r.channel_id === id)?.amount      ?? '')
  return ''
}

export function reconCalc({ config, detail, weekStart, getCellVal }) {
  const readCell = getCellVal ?? ((date, cat, id) => savedCellVal(detail, date, cat, id))

  const dates        = detail?.dates     ?? isoWeekDates(weekStart)
  const visibleDates = detail?.open_dates ?? dates   // only days the venue is open

  // Active sources and channels only; card, voucher and online channels
  // never become cash in the till (counts_as_cash). otherSources count in
  // the cash-up but aren't sales (counts_as_sales false): other money in.
  const setup = reconSetup(config)
  const { sources: activeSources, sc: activeSc, channels: activeChannels, cash: cashChannels, other: otherSources } = setup

  function cellNum(date, cat, id) { return parseNum(readCell(date, cat, id)) }

  function dayExpenses(date) { return parseNum(detail?.days?.[date]?.total_expenses ?? 0) }
  function dayCardExpenses(date) { return parseNum(detail?.days?.[date]?.total_card_expenses ?? 0) }
  // Cash wages paid out of the till on this day (cash_wage_entries.paid_date).
  function dayWages(date) { return parseNum(detail?.wages_cash_by_date?.[date] ?? 0) }

  // A day's figures: the one rule in shared/cashRecon.js (variance = takings
  // + cash expenses + cash wages paid that day − (income + other money in +
  // SC adjustment); positive = surplus, negative = shortfall).
  function dayOf(date) {
    return cashDay(setup, {
      amount: (kind, id) => cellNum(date, kind, id),
      expenses: dayExpenses(date),
      cardExpenses: dayCardExpenses(date),
      wagesPaid: dayWages(date),
    })
  }

  // Day totals
  function dayTotal(date, cat) {
    if (cat === 'income')  return dayOf(date).income
    if (cat === 'other')   return dayOf(date).other_in
    if (cat === 'sc')      return dayOf(date).service_charges
    if (cat === 'takings') return dayOf(date).takings
    return 0
  }
  function variance(date) { return dayOf(date).variance }
  function cashTakingsTotal(date) { return dayOf(date).cash_takings }

  // Week totals
  function weekTotal(cat, id) {
    return visibleDates.reduce((s, d) => s + cellNum(d, cat, id), 0)
  }
  function weekDayTotal(cat) { return visibleDates.reduce((s, d) => s + dayTotal(d, cat), 0) }
  function weekExpenses()    { return visibleDates.reduce((s, d) => s + dayExpenses(d), 0) }
  function weekCardExpenses() { return visibleDates.reduce((s, d) => s + dayCardExpenses(d), 0) }
  function weekCashTakings() { return visibleDates.reduce((s, d) => s + cashTakingsTotal(d), 0) }
  function weekCashWages()   { return parseNum(detail?.wages_cash_total ?? 0) }
  // The week's variance: the open days' variances + cash wages not paid on
  // one of them (no paid_date, or a date outside the visible days).
  function weekOf() { return cashWeek(visibleDates.map(dayOf), weekCashWages()) }
  function weekUnassignedWages() { return weekOf().wages_off_days }
  function weekVariance()    { return weekOf().variance }

  return {
    dates, visibleDates, activeSources, activeSc, activeChannels, cashChannels, otherSources,
    cellNum, dayTotal, dayExpenses, dayCardExpenses, dayWages, variance, cashTakingsTotal,
    weekTotal, weekDayTotal, weekExpenses, weekCardExpenses, weekCashTakings, weekVariance,
    weekCashWages, weekUnassignedWages,
  }
}

/** Config + week-detail queries (same cache keys as the week grid) plus reconCalc on saved values. */
export function useReconWeek(venueId, weekStart) {
  const api = useApi()
  const { data: config } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled:  !!venueId,
  })
  const { data: detail, isLoading } = useQuery({
    queryKey: ['cash-recon-week-detail', venueId, weekStart],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/week-detail/${weekStart}`),
    enabled:  !!venueId && !!weekStart,
    staleTime: 0,
  })
  const calc = useMemo(() => reconCalc({ config, detail, weekStart }), [config, detail, weekStart])
  return { config, detail, isLoading, calc }
}
