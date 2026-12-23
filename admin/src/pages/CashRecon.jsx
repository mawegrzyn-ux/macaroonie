// src/pages/CashRecon.jsx
//
// Cash Reconciliation — daily declaration, weekly wages, and config management.
//
// View state machine:
//   'week'     — week overview grid (default)
//   'day'      — daily declaration form for a specific date
//   'wages'    — weekly wages form
//   'settings' — config management (income sources, payment channels, SC, staff)

import { useState, useEffect, useRef, useCallback, useMemo, createContext, useContext } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  format, addWeeks, subWeeks, startOfISOWeek, addDays, parseISO,
} from 'date-fns'
import {
  ArrowLeft, Settings, ChevronLeft, ChevronRight,
  Plus, Trash2, Pencil, Check, Camera, X, Loader2,
  ChevronUp, ChevronDown, Lock, MessageSquare, Table2,
  AlertTriangle, CreditCard, Link2,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { useTimelineSettings } from '@/contexts/TimelineSettingsContext'
import { WeekWagesEditor } from '@/components/cashRecon/WagesTable'
import { LoyverseSettings } from '@/components/cashRecon/Loyverse'
import { GloriaFoodSettings, GloriaFoodOrdersButton } from '@/components/cashRecon/GloriaFood'
import { RetrieveButton, RetrieveSettings } from '@/components/cashRecon/Retrieve'
import { ReadReceiptButton, ReceiptNote, applyReceipt } from '@/components/cashRecon/ReceiptRead'
import { splitPay } from '@shared/payMethod.js'
import { reconSetup, cashDay, cashWeek, isSales, weekSubmitPlan, DAY_SUBMITTED } from '@shared/cashRecon.js'
import {
  submitWeekQuestion, unsubmitWeekQuestion, submittedWords, unsubmittedWords,
  DAY_SUBMITTED_YOURS, saveFailedWords,
} from '@/components/cashRecon/submitWords'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { photoCapture } from '../lib/officeApp'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'

// ── Helpers ──────────────────────────────────────────────────────────────────

// True inside a part of Cash Recon the person can only view (Cash
// reconciliation = View): inputs become read-only, toggles are disabled and
// add / edit / delete controls are hidden. The API refuses the changes too.
const CashReadOnly = createContext(false)

// "Paid on" day for a cash wage: which day of the week the cash came out of
// the till (cash_wage_entries.paid_date). That day's variance adds it back.
// '' = no day, so the wage only balances in the week's variance.
export function PaidDaySelect({ weekStart, value, onChange, disabled, className, allowEmpty = true, emptyLabel = 'No day' }) {
  const days = weekStart ? isoWeekDates(weekStart) : []
  return (
    <select
      value={value ?? ''}
      disabled={disabled}
      onChange={e => onChange(e.target.value || null)}
      aria-label="Paid on"
      className={cn('h-10 rounded-lg border bg-background px-2 text-sm touch-manipulation disabled:opacity-50', className)}
    >
      {allowEmpty && <option value="">{emptyLabel}</option>}
      {days.map(d => <option key={d} value={d}>{format(parseISO(d), 'EEE d')}</option>)}
    </select>
  )
}

// Checkbox-style toggle for a petty cash expense paid by card rather than from
// the till. Card-paid expenses are still recorded but excluded from every cash
// reconciliation (Total Expenses and the variance).
export function PaidByCardToggle({ checked, onChange }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      onClick={() => onChange(!checked)}
      className={cn(
        'w-full min-h-[44px] flex items-center gap-3 rounded-xl border px-3 py-2 text-left touch-manipulation transition-colors',
        checked ? 'border-primary bg-primary/5' : 'hover:bg-muted',
      )}
    >
      <span className={cn(
        'w-5 h-5 shrink-0 rounded border flex items-center justify-center',
        checked ? 'bg-primary border-primary text-primary-foreground' : 'bg-background',
      )}>
        {checked && <Check className="w-3.5 h-3.5" />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-medium">Paid by card</span>
        <span className="block text-xs text-muted-foreground">Not taken from the till, so left out of the cash reconciliation</span>
      </span>
      <CreditCard className="w-4 h-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

export function CardBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium border bg-muted/40 text-muted-foreground">
      <CreditCard className="w-3 h-3" /> Card
    </span>
  )
}

export function fmt(amount) {
  if (amount == null || amount === '' || isNaN(Number(amount))) return '—'
  const n = Number(amount)
  return (Math.round(n * 100) < 0 ? '-' : '') + `£${Math.abs(n).toFixed(2)}`
}

export function parseNum(v) {
  const n = parseFloat(v)
  return isNaN(n) ? 0 : n
}

// A service-charge/tips source can independently add to, subtract from, or
// sit out of each side of the reconciliation-variance adjustment (Takings
// and Income) — e.g. a source that's counted in Takings but needs to be
// DEDUCTED (not the usual "add") because it was refunded out of the till
// separately. The figures themselves are worked out in shared/cashRecon.js.
const SC_EFFECTS = [
  { value: 'none',     label: 'No effect' },
  { value: 'add',      label: 'Add' },
  { value: 'subtract', label: 'Deduct' },
]

export function ScEffectBadge({ effect, label, colourClass }) {
  if (effect === 'none') return null
  const sign = effect === 'add' ? '+' : '−'
  return <span className={cn('ml-1 text-[10px]', colourClass)}>↳ {label} {sign}</span>
}

/**
 * How an income source counts, beside its name in the grids: left out of
 * reconciliation, or counted but not sales (counts_as_sales false: other
 * money in, never in Total Income). Nothing for a sales source.
 */
export function SourceTag({ source, className }) {
  if (source.exclude_from_recon) return <span className={cn('text-[10px] text-muted-foreground shrink-0', className)}>(excl.)</span>
  if (!isSales(source)) return <span className={cn('text-[10px] text-muted-foreground shrink-0', className)}>(not sales)</span>
  return null
}

export function getMonday(date) {
  // returns YYYY-MM-DD string for Monday of the ISO week containing `date`
  return format(startOfISOWeek(date instanceof Date ? date : new Date(date)), 'yyyy-MM-dd')
}

export function isoWeekDates(weekStartStr) {
  const start = parseISO(weekStartStr)
  return Array.from({ length: 7 }, (_, i) => format(addDays(start, i), 'yyyy-MM-dd'))
}

function todayStr() {
  return format(new Date(), 'yyyy-MM-dd')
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

// ── Shared UI primitives ─────────────────────────────────────────────────────

// The header bar is the app-wide `section-head` (index.css): the tenant's
// own website brand accent colour, falling back to the site's default
// pink, so record-heavy sections read as clearly divided cards. The footer (when present) is deliberately plain —
// an earlier version coloured it to match the header, but that read as
// too heavy/repetitive for a running total row.
function SectionCard({ title, children, action, footer }) {
  return (
    <div className="rounded-2xl border shadow-sm overflow-hidden">
      <div className="px-4 py-3 flex items-center justify-between gap-3 section-head">
        <span className="text-sm font-semibold">{title}</span>
        {action}
      </div>
      <div className="p-4 bg-background">{children}</div>
      {footer && (
        <div className="px-4 py-3 flex items-center justify-between gap-3 text-sm font-semibold bg-muted/30 border-t">
          {footer}
        </div>
      )}
    </div>
  )
}

export function StatusBadge({ status }) {
  if (!status || status === 'none') {
    return <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground">—</span>
  }
  if (status === 'draft') {
    return <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-amber-100 text-amber-700">Draft</span>
  }
  if (status === 'submitted') {
    return <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-green-100 text-green-700">Submitted</span>
  }
  return <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-muted text-muted-foreground">{status}</span>
}

// A setting worth seeing on a settings list row (an income source's "Not sales").
function MetaPill({ children }) {
  return <span className="rounded-full px-2 py-0.5 text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200">{children}</span>
}

function TypeBadge({ type }) {
  // Keys are DB values (lowercase/underscore); labels come from TYPE_LABELS map
  const colours = {
    pos:             'bg-blue-100 text-blue-700',
    delivery:        'bg-purple-100 text-purple-700',
    cash:            'bg-green-100 text-green-700',
    card:            'bg-indigo-100 text-indigo-700',
    voucher:         'bg-yellow-100 text-yellow-700',
    online:          'bg-cyan-100 text-cyan-700',
    tips:            'bg-pink-100 text-pink-700',
    service_charge:  'bg-orange-100 text-orange-700',
    other:           'bg-gray-100 text-gray-600',
  }
  const label = TYPE_LABELS[type] ?? type
  return (
    <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium', colours[type] ?? 'bg-muted text-muted-foreground')}>
      {label}
    </span>
  )
}

// `error`: DayView's saveErr, "Save failed" and why (saveFailedWords()).
export function SaveIndicator({ saving, saved, error }) {
  if (saving) return <span className="flex items-center gap-1 text-xs text-muted-foreground"><Loader2 className="w-3 h-3 animate-spin" /> Saving…</span>
  if (error)  return <span className="text-xs text-destructive" role="alert" data-testid="cash-save-failed">{error}</span>
  if (saved)  return <span className="flex items-center gap-1 text-xs text-green-600"><Check className="w-3 h-3" /> Saved</span>
  return null
}

// `notSaved`: the day's last save was refused, so what the box shows isn't saved.
function AmountInput({ value, onChange, onBlur, placeholder = '0.00', className, notSaved = false }) {
  const readOnly = useContext(CashReadOnly)
  return (
    <input
      type="number"
      inputMode="decimal"
      step="0.01"
      placeholder={placeholder}
      value={value}
      readOnly={readOnly}
      aria-invalid={notSaved || undefined}
      onChange={e => onChange(e.target.value)}
      onBlur={readOnly ? undefined : onBlur}
      className={cn(
        'h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation',
        'focus:outline-none focus:ring-2 focus:ring-primary/40',
        readOnly && 'bg-muted/40 focus:ring-0',
        notSaved && !readOnly && 'border-destructive bg-destructive/5',
        className
      )}
    />
  )
}

function TextInput({ value, onChange, onBlur, placeholder, className }) {
  const readOnly = useContext(CashReadOnly)
  return (
    <input
      type="text"
      placeholder={placeholder}
      value={value}
      readOnly={readOnly}
      onChange={e => onChange(e.target.value)}
      onBlur={readOnly ? undefined : onBlur}
      className={cn(
        'h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation',
        'focus:outline-none focus:ring-2 focus:ring-primary/40',
        readOnly && 'bg-muted/40 focus:ring-0',
        className
      )}
    />
  )
}

function Toggle({ checked, onChange, label, disabled }) {
  const readOnly = useContext(CashReadOnly) || disabled
  return (
    <label className={cn('flex items-center gap-2 touch-manipulation select-none', readOnly ? 'cursor-default' : 'cursor-pointer')}>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={readOnly}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative inline-flex h-6 w-11 rounded-full transition-colors touch-manipulation disabled:opacity-60',
          checked ? 'bg-primary' : 'bg-muted'
        )}
      >
        <span className={cn(
          'absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform',
          checked ? 'translate-x-5' : 'translate-x-0'
        )} />
      </button>
      {label && <span className="text-sm">{label}</span>}
    </label>
  )
}

function IconBtn({ onClick, disabled, title, className, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={cn(
        'flex items-center justify-center w-10 h-10 rounded-xl touch-manipulation',
        'hover:bg-muted transition-colors disabled:opacity-40',
        className
      )}
    >
      {children}
    </button>
  )
}

// ── Notes modal ─────────────────────────────────────────────────────────────

function NoteModal({ label, value, onSave, onClose, readOnly }) {
  const [draft, setDraft] = useState(value ?? '')
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-4"
      onClick={e => { if (e.target === e.currentTarget) onClose() }}>
      <div className="bg-background rounded-2xl shadow-xl w-full max-w-md p-5 space-y-4">
        <div className="flex items-center justify-between">
          <span className="font-semibold text-base">Note{label ? ` — ${label}` : ''}</span>
          <IconBtn onClick={onClose}><X className="w-5 h-5" /></IconBtn>
        </div>
        <textarea
          autoFocus={!readOnly}
          readOnly={readOnly}
          value={draft}
          onChange={e => setDraft(e.target.value)}
          placeholder="Add a note for this entry…"
          rows={4}
          className="w-full rounded-xl border bg-background px-3 py-2.5 text-sm resize-none touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-10 px-4 rounded-xl border text-sm font-medium touch-manipulation hover:bg-muted"
          >
            {readOnly ? 'Close' : 'Cancel'}
          </button>
          {!readOnly && (
            <button
              type="button"
              onClick={() => { onSave(draft); onClose() }}
              className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation hover:bg-primary/90"
            >
              Save Note
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function NoteButton({ label, value, onSave }) {
  const readOnly = useContext(CashReadOnly)
  const [open, setOpen] = useState(false)
  const hasNote = !!(value && value.trim())
  // View only: a note can be read, and there is nothing to open without one.
  if (readOnly && !hasNote) return <span className="mt-1 h-9 w-9 shrink-0" />
  return (
    <>
      <button
        type="button"
        title={hasNote ? value : 'Add note'}
        onClick={() => setOpen(true)}
        className={cn(
          'mt-1 h-9 w-9 shrink-0 rounded-lg border flex items-center justify-center touch-manipulation transition-colors',
          hasNote
            ? 'bg-amber-50 border-amber-300 text-amber-600 hover:bg-amber-100'
            : 'bg-background text-muted-foreground hover:bg-muted'
        )}
      >
        <MessageSquare className="w-4 h-4" />
      </button>
      {open && (
        <NoteModal
          label={label}
          value={value}
          readOnly={readOnly}
          onClose={() => setOpen(false)}
          onSave={onSave}
        />
      )}
    </>
  )
}

// ── Venue selector ───────────────────────────────────────────────────────────

function VenueSelector({ venues, venueId, setVenueId }) {
  return (
    <select
      value={venueId ?? ''}
      onChange={e => setVenueId(e.target.value)}
      className="h-10 rounded-xl border bg-background px-3 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40"
    >
      {venues.map(v => (
        <option key={v.id} value={v.id}>{v.name}</option>
      ))}
    </select>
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

function savedCellVal(detail, date, cat, id) {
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

// ── WEEK SUBMIT ───────────────────────────────────────────────────────────────
//
// Submits the week in one go (POST .../week/:monday/submit, migration 259):
// the days up to today with a report, and with "Allow bulk week submission"
// the open days with none. At a venue that submits weekly it is the only
// submit there is; owners and admins can unsubmit the week there too.
//
// It asks first, under the button, and says which days it will send and
// which of them have nothing entered: weekSubmitPlan() (shared/cashRecon.js),
// the server's own rule, over the week route's answer, read again at the tap.
// `beforeSubmit` saves what the host still holds (the grid's edited cells).

export function WeekSubmitButton(props) {
  // The question and what was said are about one week: another starts clean.
  return <WeekSubmit key={props.venueId + '|' + props.weekStart} {...props} />
}

function WeekSubmit({ venueId, weekStart, beforeSubmit, compact = false, className }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canUse, canManage, isOwnerOrAdmin } = usePermission('cash_recon')
  const weekQuery = {
    queryKey: ['cash-recon-week', venueId, weekStart],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/week/${weekStart}`),
    staleTime: 0, // what the button would send changes with every save and with the settings
  }
  const { data: week } = useQuery({ ...weekQuery, enabled: !!venueId && !!weekStart })
  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [asking, setAsking] = useState(null) // 'submit' | 'unsubmit' while the question shows
  const [said, setSaid]     = useState(null) // what the last one did
  const [error, setError]   = useState(null)
  const failed = e => { setAsking(null); setError(e?.body?.error || e?.message || 'Something went wrong') }

  const ask = useMutation({
    mutationFn: async action => {
      setSaid(null); setError(null)
      if (action === 'submit') await beforeSubmit?.()
      await qc.fetchQuery(weekQuery)
    },
    onSuccess: (_, action) => setAsking(action),
    onError: failed,
  })
  const send = useMutation({
    mutationFn: async action => {
      if (action === 'submit') await beforeSubmit?.()
      return api.post(`/venues/${venueId}/cash-recon/week/${weekStart}/${action}`, {})
    },
    onSuccess: async (res, action) => {
      qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      qc.invalidateQueries({ queryKey: ['cash-recon-daily'] })
      qc.invalidateQueries({ queryKey: ['ops-today'] })
      await qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
      setAsking(null)
      setSaid(action === 'submit' ? submittedWords(res.submitted) : unsubmittedWords(res.unsubmitted))
    },
    onError: failed,
  })

  if (!canUse || !week) return null
  const plan = weekSubmitPlan({ days: week.days, today: week.today, bulk: week.allow_bulk_submit, openDates: week.open_dates })
  const canSubmit = plan.submit.length > 0
  const canUnsubmitWeek = week.submit_mode === 'weekly' && canManage && isOwnerOrAdmin && plan.already.length > 0 && !canSubmit
  if (!canSubmit && !canUnsubmitWeek && !said && !error) return null

  const venueName = venues.find(v => v.id === venueId)?.name ?? 'this venue'
  const question = asking === 'submit' ? submitWeekQuestion(plan, venueName)
    : asking === 'unsubmit' ? unsubmitWeekQuestion(week.days.filter(d => d.status === 'submitted').map(d => d.date), venueName)
    : null
  const busy = ask.isPending || send.isPending
  const size = compact ? 'h-8 px-3 text-xs rounded-lg' : 'min-h-[48px] px-4 text-sm rounded-xl'
  return (
    <span className={cn('relative inline-flex flex-col items-end gap-1', className)}>
      {canSubmit && (
        <button type="button" onClick={() => ask.mutate('submit')} disabled={busy || !!question} data-testid="cash-week-submit"
          className={cn(size, 'bg-primary text-primary-foreground font-semibold touch-manipulation hover:bg-primary/90 disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap')}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Submit week
        </button>
      )}
      {canUnsubmitWeek && (
        <button type="button" onClick={() => ask.mutate('unsubmit')} disabled={busy || !!question} data-testid="cash-week-unsubmit"
          className={cn(size, 'border font-medium touch-manipulation hover:bg-muted disabled:opacity-50 whitespace-nowrap')}>
          {busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Unsubmit week'}
        </button>
      )}
      {said && <span className="text-xs text-green-700 whitespace-nowrap" role="status" data-testid="cash-week-said">{said}</span>}
      {error && <span className="text-xs text-destructive max-w-[16rem] text-right" role="alert" data-testid="cash-week-error">{error}</span>}
      {question && (
        <div role="group" aria-label={question.yes} data-testid="cash-week-ask"
          className="absolute right-0 top-full z-30 mt-1 w-[22rem] max-w-[calc(100vw-2rem)] flex flex-wrap gap-2 rounded-lg border border-amber-300 bg-amber-50 text-foreground p-3 text-left text-sm shadow-lg">
          <p className="w-full"><span className="font-medium">{question.ask}</span> {question.detail}</p>
          <button type="button" onClick={() => send.mutate(asking)} disabled={busy} data-testid="cash-week-ask-yes"
            className="min-h-[48px] px-4 rounded-lg bg-primary text-primary-foreground font-medium touch-manipulation disabled:opacity-50">
            {question.yes}
          </button>
          <button type="button" onClick={() => setAsking(null)} disabled={busy} data-testid="cash-week-ask-no"
            className="min-h-[48px] px-4 rounded-lg border bg-background font-medium touch-manipulation disabled:opacity-50">
            Cancel
          </button>
        </div>
      )}
    </span>
  )
}

// ── SPREADSHEET VIEW ──────────────────────────────────────────────────────────
//
// `hideHeader` drops the venue/week/submit toolbar so the grid can be
// embedded (Cash Recon Dashboard's grid widget), where the host supplies
// the venue and week instead.

export function SpreadsheetView({ venueId, venues, setVenueId, weekStart, setWeekStart, onSelectDay, onSelectWages, onSettings, onToggleMode, hideHeader }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canUse } = usePermission('cash_recon')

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

  // Per-cell local overrides (uncommitted edits)
  const [overrides,     setOverrides]     = useState({})
  const [editCell,      setEditCell]      = useState(null)   // { date, cat, id }
  const [editVal,       setEditVal]       = useState('')
  const [saving,        setSaving]        = useState({})      // { date: bool }
  const [notSaved,      setNotSaved]      = useState({})      // { date: why its last save was refused }
  const held = Object.keys(notSaved).some(d => notSaved[d] && overrides[d])
  useUnsavedWork(held)
  const leave = useLeaveQuestion() // for the ways out of the grid that empty it

  useEffect(() => { setOverrides({}); setEditCell(null); setNotSaved({}) }, [weekStart])

  // Get cell value: local override → loaded data → ''
  function getCellVal(date, cat, id) {
    const ov = overrides[date]?.[cat]?.[id]
    if (ov != null) return ov
    return savedCellVal(detail, date, cat, id)
  }

  const {
    visibleDates, activeSources, activeSc, activeChannels, otherSources,
    cellNum, dayTotal, dayExpenses, dayCardExpenses, dayWages, variance,
    weekTotal, weekDayTotal, weekExpenses, weekCardExpenses, weekVariance, weekUnassignedWages,
  } = reconCalc({ config, detail, weekStart, getCellVal })

  function startEdit(date, cat, id) {
    if (!canUse || detail?.days?.[date]?.status === 'submitted') return
    setEditCell({ date, cat, id })
    setEditVal(getCellVal(date, cat, id))
  }

  async function commitEdit(date, cat, id, val) {
    const next = { ...overrides, [date]: { ...(overrides[date] ?? {}), [cat]: { ...(overrides[date]?.[cat] ?? {}), [id]: val } } }
    setOverrides(next)
    setEditCell(null)
    await saveDay(date, next)
  }

  // Null, or why it was refused: what was typed then stays in its cell, in red.
  async function saveDay(date, ovr = overrides) {
    let why = null
    setSaving(p => ({ ...p, [date]: true }))
    try {
      const day = detail?.days?.[date]

      const getV = (cat, id) => parseNum(ovr[date]?.[cat]?.[id] ?? getCellVal(date, cat, id))

      const income = activeSources.map(s => {
        const gross = getV('income', s.id)
        const vr    = parseNum(s.vat_rate ?? 0) / 100
        let vat = 0, net = gross
        if (vr > 0) {
          if (s.vat_inclusive) { vat = gross - gross / (1 + vr); net = gross / (1 + vr) }
          else                 { vat = gross * vr }
        }
        const iNotes = day?.income.find(r => r.source_id === s.id)?.notes ?? ''
        return { source_id: s.id, gross_amount: gross, vat_amount: +(vat.toFixed(2)), net_amount: +(net.toFixed(2)), notes: iNotes }
      })

      const sc = activeSc.map(s => ({
        source_id: s.id,
        amount: getV('sc', s.id),
        notes: day?.sc.find(r => r.source_id === s.id)?.notes ?? '',
      }))

      const takings = activeChannels.map(c => ({
        channel_id: c.id,
        amount: getV('takings', c.id),
        notes: day?.takings.find(r => r.channel_id === c.id)?.notes ?? '',
      }))

      const expenses = (day?.expenses ?? []).map(e => ({
        id: e.id, description: e.description, category: e.category ?? null,
        category_id: e.category_id ?? null, amount: parseFloat(e.amount ?? 0),
        vat_amount: parseFloat(e.vat_amount ?? 0), paid_by_card: !!e.paid_by_card, notes: e.notes ?? null,
      }))

      await api.put(`/venues/${venueId}/cash-recon/daily/${date}`, { income, sc, takings, expenses })
      qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
      // What Submit week would send (WeekSubmitButton reads the week route).
      qc.invalidateQueries({ queryKey: ['cash-recon-week', venueId, weekStart] })
    } catch (e) {
      why = saveFailedWords(e)
      // Submitted meanwhile: the figure can't be kept, so the grid shows what is there.
      if (e?.status === 422) {
        setOverrides(p => ({ ...p, [date]: undefined }))
        qc.invalidateQueries({ queryKey: ['cash-recon-week-detail', venueId, weekStart] })
      }
    }
    setSaving(p => ({ ...p, [date]: false }))
    setNotSaved(p => ({ ...p, [date]: why }))
    return why
  }

  const openDay = date => leave(() => onSelectDay(date))

  // Before the week is submitted (WeekSubmitButton): save the cells edited
  // here and not saved yet, each day's whole payload as saveDay() builds it.
  // One that can't be saved stops it, or the week would go without the figure.
  async function flushOverrides() {
    for (const date of Object.keys(overrides).filter(d => overrides[d])) {
      if (detail?.days?.[date]?.status === 'submitted') continue
      const why = await saveDay(date, overrides)
      if (why) throw new Error(format(parseISO(date), 'EEE d MMM') + ': ' + why)
    }
    setOverrides({})
    setNotSaved({})
  }

  // ── Cell renderers ────────────────────────────────────────────────────────

  function EditableCell({ date, cat, id }) {
    const isEdit = editCell?.date === date && editCell?.cat === cat && editCell?.id === id
    const submitted = detail?.days?.[date]?.status === 'submitted'
    const locked = submitted || !canUse
    const val = getCellVal(date, cat, id)
    const num = parseNum(val)

    if (isEdit) {
      return (
        <td className="px-1.5 py-0 border-r border-border/60 w-[86px] min-w-[86px]">
          <input
            autoFocus
            type="number"
            step="0.01"
            value={editVal}
            onChange={e => setEditVal(e.target.value)}
            onBlur={() => commitEdit(date, cat, id, editVal)}
            onKeyDown={e => {
              if (e.key === 'Enter') { e.currentTarget.blur() }
              if (e.key === 'Escape') { setEditCell(null) }
            }}
            className="w-full h-7 bg-primary/10 border border-primary rounded px-1.5 text-xs text-right focus:outline-none"
          />
        </td>
      )
    }

    return (
      <td
        onClick={() => !locked && startEdit(date, cat, id)}
        className={cn(
          'px-2 py-1 text-xs text-right border-r border-border/60 w-[86px] min-w-[86px] tabular-nums',
          !locked && 'cursor-pointer hover:bg-muted/60',
          submitted && 'text-muted-foreground',
          num === 0 && 'text-muted-foreground/40',
          notSaved[date] && overrides[date]?.[cat]?.[id] != null && 'bg-destructive/10 text-destructive font-semibold'
        )}
      >
        {num !== 0 ? fmt(num) : '—'}
      </td>
    )
  }

  function TotalCell({ value, highlight }) {
    const n = parseNum(value)
    return (
      <td className={cn(
        'px-2 py-1 text-xs text-right font-semibold border-r border-border/60 w-[86px] min-w-[86px] tabular-nums',
        highlight === 'pos' && n > 0 && 'text-green-700',
        highlight === 'neg' && n < 0 && 'text-red-600',
        highlight === 'var' && (n > 0 ? 'text-amber-600' : n < 0 ? 'text-red-600' : 'text-green-700'),
        n === 0 && 'text-muted-foreground/40'
      )}>
        {n !== 0 ? fmt(n) : '—'}
      </td>
    )
  }

  function SectionRow({ label }) {
    return (
      <tr className="bg-muted/70 border-y border-border">
        <td className="sticky left-0 bg-muted px-3 py-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground z-10 min-w-[150px]">
          {label}
        </td>
        {visibleDates.map(d => <td key={d} className="border-r border-border/60 w-[86px] min-w-[86px]" />)}
        <td className="w-[86px] min-w-[86px]" />
      </tr>
    )
  }

  // ── Render ────────────────────────────────────────────────────────────────

  if (isLoading && !detail) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      {/* Header */}
      {!hideHeader && (
        <div className="sticky top-0 z-20 bg-background border-b px-4 max-lg:notouch:pl-14 py-2 flex items-center gap-2 shrink-0">
          <VenueSelector venues={venues} venueId={venueId} setVenueId={setVenueId} />
          <div className="flex items-center gap-1">
            <button type="button" onClick={() => leave(() => setWeekStart(getMonday(subWeeks(parseISO(weekStart), 1))))}
              className="flex items-center justify-center w-8 h-8 rounded-lg touch-manipulation hover:bg-muted"><ChevronLeft className="w-4 h-4" /></button>
            <span className="text-sm font-medium px-1 whitespace-nowrap">
              {format(parseISO(weekStart), 'd MMM')}–{format(addDays(parseISO(weekStart), 6), 'd MMM yyyy')}
            </span>
            <button type="button" onClick={() => leave(() => setWeekStart(getMonday(addWeeks(parseISO(weekStart), 1))))}
              className="flex items-center justify-center w-8 h-8 rounded-lg touch-manipulation hover:bg-muted"><ChevronRight className="w-4 h-4" /></button>
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <RetrieveButton compact venueId={venueId} dates={isoWeekDates(weekStart)} onApplied={() => { setOverrides({}); setNotSaved({}) }} />
            <WeekSubmitButton compact venueId={venueId} weekStart={weekStart} beforeSubmit={flushOverrides} />
            <button type="button" onClick={() => leave(onToggleMode)} title="Card view"
              className="flex items-center justify-center w-9 h-9 rounded-xl touch-manipulation hover:bg-muted">
              <ChevronDown className="w-4 h-4 rotate-0" />
            </button>
            <button type="button" onClick={() => leave(onSettings)} title="Settings" aria-label="Cash Recon settings"
              className="flex items-center justify-center w-9 h-9 rounded-xl touch-manipulation hover:bg-muted">
              <Settings className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="flex-1 overflow-auto bg-background">
        {!canUse && <ReadOnlyNotice what="the reconciliation" className="m-3 w-fit" />}
        {Object.entries(notSaved).filter(([, why]) => why).map(([date, why]) => (
          <p key={date} role="alert" data-testid="cash-grid-not-saved" className="m-3 w-fit rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {format(parseISO(date), 'EEE d MMM')}: {why}
          </p>
        ))}
        <table className="w-max border-collapse text-sm">
          {/* Column headers */}
          <thead className="sticky top-0 z-10 bg-background shadow-[0_1px_0_hsl(var(--border))]">
            <tr>
              <th className="sticky left-0 bg-background px-3 py-2 text-left text-xs font-medium text-muted-foreground border-r border-b border-border min-w-[150px] z-20" />
              {visibleDates.map((date) => {
                const day = detail?.days?.[date]
                const isToday = date === todayStr()
                return (
                  <th key={date}
                    onClick={() => openDay(date)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={e => e.key === 'Enter' && openDay(date)}
                    className={cn(
                      'px-2 py-2.5 text-center border-r border-b border-border w-[86px] min-w-[86px]',
                      'cursor-pointer select-none touch-manipulation transition-colors',
                      'hover:bg-primary/10 active:bg-primary/20',
                      isToday && 'bg-primary/5'
                    )}
                  >
                    <div className="text-xs font-semibold">{format(parseISO(date), 'EEE')}</div>
                    <div className="text-[10px] text-muted-foreground">{format(parseISO(date), 'd MMM')}</div>
                    <div className="mt-0.5">
                      {saving[date]
                        ? <span className="inline-flex items-center gap-0.5 text-[9px] text-muted-foreground"><Loader2 className="w-2.5 h-2.5 animate-spin" /></span>
                        : day?.status === 'submitted'
                          ? <span className="inline-block rounded-full px-1.5 py-px text-[9px] font-medium bg-green-100 text-green-700">Subm</span>
                          : day?.status === 'draft'
                            ? <span className="inline-block rounded-full px-1.5 py-px text-[9px] font-medium bg-amber-100 text-amber-700">Draft</span>
                            : <span className="text-[9px] text-muted-foreground/40">—</span>
                      }
                    </div>
                    <div className="mt-1 flex items-center justify-center gap-0.5 text-[9px] font-medium text-primary/70">
                      Open <ChevronRight className="w-2.5 h-2.5" />
                    </div>
                  </th>
                )
              })}
              <th className="px-2 py-2 text-center border-b border-border w-[86px] min-w-[86px] bg-muted/30">
                <div className="text-xs font-bold text-muted-foreground">WEEK</div>
              </th>
            </tr>
          </thead>

          <tbody>
            {/* ── INCOME ── */}
            <SectionRow label="Income" />
            {activeSources.map(s => (
              <tr key={s.id} className="border-b border-border/40 hover:bg-muted/20">
                <td className="sticky left-0 bg-background px-3 py-1 text-xs border-r border-border/60 min-w-[150px] z-10 whitespace-nowrap">
                  <span className="font-medium">{s.name}</span>
                  <SourceTag source={s} className="ml-1" />
                </td>
                {visibleDates.map(date => <EditableCell key={date} date={date} cat="income" id={s.id} />)}
                <td className="px-2 py-1 text-xs text-right font-semibold bg-muted/20 tabular-nums w-[86px] min-w-[86px]">
                  {weekTotal('income', s.id) !== 0 ? fmt(weekTotal('income', s.id)) : '—'}
                </td>
              </tr>
            ))}
            <tr className="border-b border-border bg-muted/10">
              <td className="sticky left-0 bg-background px-3 py-1.5 text-xs font-bold border-r border-border/60 min-w-[150px] z-10">Total Income</td>
              {visibleDates.map(d => <TotalCell key={d} value={dayTotal(d, 'income')} />)}
              <td className="px-2 py-1.5 text-xs text-right font-bold bg-muted/30 tabular-nums">{fmt(weekDayTotal('income'))}</td>
            </tr>
            {otherSources.length > 0 && (
              <tr className="border-b border-border bg-muted/10">
                <td className="sticky left-0 bg-background px-3 py-1.5 text-xs font-semibold border-r border-border/60 min-w-[150px] z-10"
                  title="Counted in the cash-up but not sales, so not in Total Income">Other money in</td>
                {visibleDates.map(d => <TotalCell key={d} value={dayTotal(d, 'other')} />)}
                <td className="px-2 py-1.5 text-xs text-right font-semibold bg-muted/30 tabular-nums">{fmt(weekDayTotal('other'))}</td>
              </tr>
            )}

            {/* ── SERVICE CHARGES ── */}
            {activeSc.length > 0 && <>
              <SectionRow label="Service Charges" />
              {activeSc.map(s => (
                <tr key={s.id} className="border-b border-border/40 hover:bg-muted/20">
                  <td className="sticky left-0 bg-background px-3 py-1 text-xs border-r border-border/60 min-w-[150px] z-10 whitespace-nowrap">
                    <span className="font-medium">{s.name}</span>
                    <ScEffectBadge effect={s.takings_effect} label="takings" colourClass="text-amber-600" />
                    <ScEffectBadge effect={s.income_effect} label="income" colourClass="text-emerald-600" />
                  </td>
                  {visibleDates.map(date => <EditableCell key={date} date={date} cat="sc" id={s.id} />)}
                  <td className="px-2 py-1 text-xs text-right font-semibold bg-muted/20 tabular-nums w-[86px] min-w-[86px]">
                    {weekTotal('sc', s.id) !== 0 ? fmt(weekTotal('sc', s.id)) : '—'}
                  </td>
                </tr>
              ))}
              <tr className="border-b border-border bg-muted/10">
                <td className="sticky left-0 bg-background px-3 py-1.5 text-xs font-bold border-r border-border/60 min-w-[150px] z-10">Total SC</td>
                {visibleDates.map(d => <TotalCell key={d} value={activeSc.reduce((s, r) => s + cellNum(d, 'sc', r.id), 0)} />)}
                <td className="px-2 py-1.5 text-xs text-right font-bold bg-muted/30 tabular-nums">{fmt(visibleDates.reduce((s, d) => s + activeSc.reduce((s2, r) => s2 + cellNum(d, 'sc', r.id), 0), 0))}</td>
              </tr>
            </>}

            {/* ── TAKINGS ── */}
            <SectionRow label="Takings" />
            {activeChannels.map(c => (
              <tr key={c.id} className="border-b border-border/40 hover:bg-muted/20">
                <td className="sticky left-0 bg-background px-3 py-1 text-xs border-r border-border/60 min-w-[150px] z-10 whitespace-nowrap">
                  <span className="font-medium">{c.name}</span>
                  {c.counts_as_cash === false && (
                    <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground align-middle">Non-cash</span>
                  )}
                </td>
                {visibleDates.map(date => <EditableCell key={date} date={date} cat="takings" id={c.id} />)}
                <td className="px-2 py-1 text-xs text-right font-semibold bg-muted/20 tabular-nums w-[86px] min-w-[86px]">
                  {weekTotal('takings', c.id) !== 0 ? fmt(weekTotal('takings', c.id)) : '—'}
                </td>
              </tr>
            ))}
            <tr className="border-b border-border bg-muted/10">
              <td className="sticky left-0 bg-background px-3 py-1.5 text-xs font-bold border-r border-border/60 min-w-[150px] z-10">Total Takings</td>
              {visibleDates.map(d => <TotalCell key={d} value={dayTotal(d, 'takings')} />)}
              <td className="px-2 py-1.5 text-xs text-right font-bold bg-muted/30 tabular-nums">{fmt(weekDayTotal('takings'))}</td>
            </tr>

            {/* ── PAID OUT OF THE TILL (before the cash is counted) ── */}
            <SectionRow label="Paid out of till" />
            <tr className="border-b border-border/40">
              <td className="sticky left-0 bg-background px-3 py-1 text-xs font-medium border-r border-border/60 min-w-[150px] z-10">
                Total Expenses (cash)
              </td>
              {visibleDates.map(d => (
                <td key={d}
                  onClick={() => openDay(d)}
                  className="px-2 py-1 text-xs text-right border-r border-border/60 w-[86px] min-w-[86px] tabular-nums cursor-pointer hover:bg-muted/60">
                  {dayExpenses(d) !== 0 ? fmt(dayExpenses(d)) : '—'}
                </td>
              ))}
              <td className="px-2 py-1 text-xs text-right font-semibold bg-muted/20 tabular-nums">{fmt(weekExpenses())}</td>
            </tr>
            {weekCardExpenses() > 0 && (
              <tr className="border-b border-border/40 text-muted-foreground">
                <td className="sticky left-0 bg-background px-3 py-1 text-xs border-r border-border/60 min-w-[150px] z-10">
                  Paid by card (not in recon)
                </td>
                {visibleDates.map(d => (
                  <td key={d}
                    onClick={() => openDay(d)}
                    className="px-2 py-1 text-xs text-right border-r border-border/60 w-[86px] min-w-[86px] tabular-nums cursor-pointer hover:bg-muted/60">
                    {dayCardExpenses(d) !== 0 ? fmt(dayCardExpenses(d)) : '—'}
                  </td>
                ))}
                <td className="px-2 py-1 text-xs text-right bg-muted/20 tabular-nums">{fmt(weekCardExpenses())}</td>
              </tr>
            )}

            <tr className="border-b border-border/40">
              <td className="sticky left-0 bg-background px-3 py-1 text-xs font-medium border-r border-border/60 min-w-[150px] z-10">
                <span className="flex items-center gap-1">
                  Wages (cash paid)
                  {parseNum(detail?.wages_total) !== parseNum(detail?.wages_cash_total) && (
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-amber-600"
                      title={`Total wages ${fmt(parseNum(detail?.wages_total))} does not match cash paid ${fmt(parseNum(detail?.wages_cash_total))}`}
                    />
                  )}
                </span>
              </td>
              {visibleDates.map(d => (
                <td key={d}
                  onClick={onSelectWages}
                  className="px-2 py-1 text-xs text-right border-r border-border/60 w-[86px] min-w-[86px] tabular-nums cursor-pointer hover:bg-muted/60">
                  {dayWages(d) !== 0 ? fmt(dayWages(d)) : '—'}
                </td>
              ))}
              <td
                title={weekUnassignedWages() > 0.004 ? `${fmt(weekUnassignedWages())} has no paid on day, so it only balances in the week total` : undefined}
                onClick={onSelectWages}
                className="px-2 py-1 text-xs text-right font-semibold bg-muted/20 tabular-nums cursor-pointer hover:bg-muted/40">
                {detail?.wages_cash_total ? fmt(detail.wages_cash_total) : '—'}
                {weekUnassignedWages() > 0.004 && (
                  <div className="text-[10px] font-normal text-amber-700">{fmt(weekUnassignedWages())} no day</div>
                )}
              </td>
            </tr>
            {/* ── SUMMARY: variance only. Week = day variances + cash wages. ── */}
            <SectionRow label="Summary" />
            <tr className="border-b-2 border-border">
              <td className="sticky left-0 bg-background px-3 py-2 text-xs font-bold border-r border-border/60 min-w-[150px] z-10">Variance</td>
              {visibleDates.map(d => <TotalCell key={d} value={variance(d)} highlight="var" />)}
              <td className="px-2 py-2 text-xs text-right font-bold bg-muted/20 tabular-nums">
                <span className={cn(weekVariance() > 0 ? 'text-amber-600' : weekVariance() < 0 ? 'text-red-600' : 'text-green-700')}>
                  {fmt(weekVariance())}
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── WEEK VIEW ────────────────────────────────────────────────────────────────

function WeekView({ venueId, venues, setVenueId, weekStart, setWeekStart, onSelectDay, onSelectWages, onSettings, onToggleMode }) {
  const api = useApi()
  const { data: weekData } = useQuery({
    queryKey: ['cash-recon-week', venueId, weekStart],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/week/${weekStart}`),
    enabled: !!venueId && !!weekStart,
  })

  const days = isoWeekDates(weekStart)
  const dayNames = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
  const today = todayStr()

  function getDayData(dateStr) {
    return weekData?.days?.find(d => d.date === dateStr)
  }

  function getWagesData() {
    return weekData?.wages
  }

  const isThisWeek = weekStart === getMonday(new Date())

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background border-b px-4 max-lg:notouch:pl-14 py-3 flex items-center gap-2">
        <VenueSelector venues={venues} venueId={venueId} setVenueId={setVenueId} />
        <div className="flex items-center gap-1 ml-auto">
          <IconBtn onClick={() => setWeekStart(format(subWeeks(parseISO(weekStart), 1), 'yyyy-MM-dd'))} title="Previous week">
            <ChevronLeft className="w-4 h-4" />
          </IconBtn>
          <button
            type="button"
            className="h-10 px-3 rounded-xl border text-sm font-medium touch-manipulation hover:bg-muted transition-colors whitespace-nowrap"
          >
            {format(parseISO(weekStart), 'dd MMM yyyy')}
          </button>
          <IconBtn onClick={() => setWeekStart(format(addWeeks(parseISO(weekStart), 1), 'yyyy-MM-dd'))} title="Next week">
            <ChevronRight className="w-4 h-4" />
          </IconBtn>
        </div>
        {!isThisWeek && (
          <button
            type="button"
            onClick={() => setWeekStart(getMonday(new Date()))}
            className="h-10 px-3 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation"
          >
            This week
          </button>
        )}
        <WeekSubmitButton venueId={venueId} weekStart={weekStart} />
        <RetrieveButton venueId={venueId} dates={days} />
        <button type="button" onClick={onToggleMode} title="Spreadsheet view"
          className="flex items-center justify-center w-10 h-10 rounded-xl touch-manipulation hover:bg-muted transition-colors">
          <Table2 className="w-5 h-5" />
        </button>
        <IconBtn onClick={onSettings} title="Settings">
          <Settings className="w-4 h-4" />
        </IconBtn>
      </div>

      <div className="p-4 space-y-3">
        {/* Week label */}
        <p className="text-xs text-muted-foreground">Week of {format(parseISO(weekStart), 'EEEE d MMMM yyyy')}</p>

        {/* 7 day cards — single column on mobile, 2-col sm, 7-col xl */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-7 gap-3">
          {days.map((dateStr, i) => {
            const d = getDayData(dateStr)
            const isToday = dateStr === today
            // Server computes the day variance (Takings + cash expenses − Income, SC-adjusted).
            const variance = d?.total_income != null ? d.variance : null
            return (
              <button
                key={dateStr}
                type="button"
                onClick={() => onSelectDay(dateStr)}
                className={cn(
                  'rounded-2xl border bg-card shadow-sm p-4 text-left touch-manipulation transition-colors hover:border-primary/60',
                  isToday && 'ring-2 ring-primary/30'
                )}
              >
                <div className="flex items-center justify-between mb-2">
                  <span className="text-sm font-semibold">{dayNames[i]}</span>
                  <StatusBadge status={d?.status ?? 'none'} />
                </div>
                <div className="text-xs text-muted-foreground mb-1">{format(parseISO(dateStr), 'd MMM')}</div>
                {d?.total_income != null ? (
                  <>
                    <div className="text-base font-bold">{fmt(d.total_income)}</div>
                    {variance !== null && variance !== 0 && (
                      <div className={cn('text-xs mt-1', variance < 0 ? 'text-red-600' : 'text-amber-600')}>
                        {variance > 0 ? '+' : ''}{fmt(variance)} variance
                      </div>
                    )}
                    {variance === 0 && (
                      <div className="text-xs mt-1 text-green-600 flex items-center gap-0.5"><Check className="w-3 h-3" /> Balanced</div>
                    )}
                  </>
                ) : (
                  <div className="text-xs text-muted-foreground mt-1">No report</div>
                )}
              </button>
            )
          })}
        </div>

        {/* Wages card */}
        {(() => {
          const w = getWagesData()
          return (
            <button
              type="button"
              onClick={onSelectWages}
              className="w-full rounded-2xl border bg-card shadow-sm p-4 text-left touch-manipulation transition-colors hover:border-primary/60"
            >
              <div className="flex items-center justify-between mb-1">
                <span className="text-sm font-semibold flex items-center gap-1">
                  Wages — Week of {format(parseISO(weekStart), 'd MMM')}
                  {w != null && parseNum(w.total_wages) !== parseNum(w.total_cash_wages) && (
                    <AlertTriangle
                      className="w-3.5 h-3.5 text-amber-600"
                      title={`Total wages ${fmt(parseNum(w.total_wages))} does not match cash paid ${fmt(parseNum(w.total_cash_wages))}`}
                    />
                  )}
                </span>
              </div>
              {w?.total_wages != null
                ? (
                  <div>
                    <div className="text-base font-bold">{fmt(w.total_cash_wages)} <span className="text-xs font-normal text-muted-foreground">cash paid</span></div>
                    {parseNum(w.total_wages) !== parseNum(w.total_cash_wages) && (
                      <div className="text-xs text-muted-foreground">{fmt(w.total_wages)} total wages</div>
                    )}
                  </div>
                )
                : <div className="text-xs text-muted-foreground">No wages recorded</div>
              }
            </button>
          )
        })()}
      </div>
    </div>
  )
}

// ── DAY VIEW ─────────────────────────────────────────────────────────────────

export function DayView({ venueId, date, onBack, hideHeader, onStateChange }) {
  const api = useApi()
  const qc  = useQueryClient()
  const { canUse, canManage, isOwnerOrAdmin } = usePermission('cash_recon')
  // Unsubmitting also stays owner / admin on the API.
  const canUnsubmit = canManage && isOwnerOrAdmin

  const [saving, setSaving]   = useState(false)
  const [saved,  setSaved]    = useState(false)
  const [saveErr, setSaveErr] = useState(false) // or why the last save was refused, saveFailedWords()
  const leave = useLeaveQuestion()
  const saveTimerRef = useRef(null)

  const { data: config, isLoading: configLoading } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled:  !!venueId,
  })

  const { data: daily, isLoading: dailyLoading } = useQuery({
    queryKey: ['cash-recon-daily', venueId, date],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/daily/${date}`),
    enabled:  !!venueId && !!date,
    // Never the copy from the last time the day was open: the form fills from
    // it and saves every box, so figures saved since would be wiped.
    gcTime:   0,
  })

  // Cash wages paid out of the till on this day (same query as the week grid).
  const weekOfDay = date ? getMonday(parseISO(date)) : null
  const { data: weekDetail } = useQuery({
    queryKey: ['cash-recon-week-detail', venueId, weekOfDay],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/week-detail/${weekOfDay}`),
    enabled:  !!venueId && !!weekOfDay,
    staleTime: 0,
  })
  const wagesPaidToday = parseNum(weekDetail?.wages_cash_by_date?.[date] ?? 0)
  // The week's wage entries, to list who was paid today and flag cash paid
  // with no Paid on day (that only counts in the week's variance).
  const { data: weekWages } = useQuery({
    queryKey: ['cash-recon-wages', venueId, weekOfDay],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/wages/${weekOfDay}`),
    enabled:  !!venueId && !!weekOfDay,
  })
  const wageEntries = weekWages?.entries ?? []
  const paidTodayEntries = wageEntries.filter(e => e.paid_date === date && parseNum(e.cash_amount) > 0)
  const paidNoDay = wageEntries
    .filter(e => !e.paid_date && parseNum(e.cash_amount) > 0)
    .reduce((s, e) => s + parseNum(e.cash_amount), 0)

  // Local form state
  const [incomeValues,  setIncomeValues]  = useState({})
  const [incomeNotes,   setIncomeNotes]   = useState({})
  const [scValues,      setScValues]      = useState({})
  const [scNotes,       setScNotes]       = useState({})
  const [takingsValues, setTakingsValues] = useState({})
  const [takingsNotes,  setTakingsNotes]  = useState({})
  const [expenses,      setExpenses]      = useState([])
  const [addExpOpen,    setAddExpOpen]    = useState(false)
  const [editExpId,     setEditExpId]     = useState(null)

  // Populate from server data
  // NOTE: loadDailyReport returns income_entries / sc_entries / takings_entries (not income/sc/takings)
  useEffect(() => {
    if (!daily) return
    const inc = {}; const incN = {}
    ;(daily.income_entries ?? []).forEach(r => { inc[r.source_id] = r.gross_amount ?? ''; incN[r.source_id] = r.notes ?? '' })
    setIncomeValues(inc); setIncomeNotes(incN)

    const sc = {}; const scN = {}
    ;(daily.sc_entries ?? []).forEach(r => { sc[r.source_id] = r.amount ?? ''; scN[r.source_id] = r.notes ?? '' })
    setScValues(sc); setScNotes(scN)

    const tak = {}; const takN = {}
    ;(daily.takings_entries ?? []).forEach(r => { tak[r.channel_id] = r.amount ?? ''; takN[r.channel_id] = r.notes ?? '' })
    setTakingsValues(tak); setTakingsNotes(takN)

    setExpenses(daily.expenses ?? [])
  }, [daily])

  // Pepper's amounts in a form sheet it filled (open_form's cash_up values,
  // components/forms/fill.jsx): shown in their boxes and marked, but kept out
  // of every save and of the figures until the person presses OK (or types
  // over one), so a Submit never sends an amount nobody checked.
  const fill = useFormFill()
  const [saveSoon, setSaveSoon] = useState(0)
  const pepperKey = (kind, id) => 'amounts:' + kind + ':' + id
  const pepperAmount = (kind, id) => {
    if (!fill || !canUse || daily?.status === 'submitted') return null
    const a = (fill.values?.amounts ?? []).find(x => x.kind === kind && x.id === id)
    return a && fill.filled(pepperKey(kind, id)) ? a : null
  }
  const setterOf = kind => (kind === 'income' ? setIncomeValues : kind === 'sc' ? setScValues : setTakingsValues)
  const notesSetterOf = kind => (kind === 'income' ? setIncomeNotes : kind === 'sc' ? setScNotes : setTakingsNotes)
  function acceptAmount(kind, id) {
    const a = pepperAmount(kind, id)
    if (!a) return
    setterOf(kind)(p => ({ ...p, [id]: String(a.amount) }))
    if (a.notes) notesSetterOf(kind)(p => ({ ...p, [id]: p[id] ? p[id] : a.notes }))
    setSaveSoon(n => n + 1)
  }
  // An accepted amount is saved once its state is in (the payload reads it).
  useEffect(() => {
    if (saveSoon) triggerSave(buildPayload())
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveSoon])
  /** An amount box, with Pepper's amount in it while it waits for OK. */
  function amountBox(kind, id, values, setValues) {
    const p = pepperAmount(kind, id)
    return (
      <>
        <AmountInput
          notSaved={!!saveErr}
          value={p ? String(p.amount) : (values[id] ?? '')}
          onChange={v => { if (p) fill.clear(pepperKey(kind, id)); setValues(prev => ({ ...prev, [id]: v })) }}
          onBlur={() => triggerSave(buildPayload())}
          className={filledClass(fill, pepperKey(kind, id), !!p)}
        />
        <FilledMark fill={fill} k={pepperKey(kind, id)} has={!!p} className="mt-1 flex-wrap" onAccept={() => acceptAmount(kind, id)} />
      </>
    )
  }

  const activeSources   = useMemo(() => (config?.income_sources    ?? []).filter(s => s.is_active), [config])
  const activeSc        = useMemo(() => (config?.sc_sources        ?? []).filter(s => s.is_active), [config])
  const activeChannels  = useMemo(() => (config?.payment_channels  ?? []).filter(s => s.is_active), [config])

  // VAT computation
  function computeVat(source, rawAmount) {
    const amount = parseNum(rawAmount)
    if (!source.vat_rate || source.vat_rate === 0) return { net: amount, vat: 0 }
    if (source.vat_inclusive) {
      const net = amount / (1 + source.vat_rate / 100)
      return { net: parseFloat(net.toFixed(2)), vat: parseFloat((amount - net).toFixed(2)) }
    } else {
      const vat = amount * (source.vat_rate / 100)
      return { net: amount, vat: parseFloat(vat.toFixed(2)) }
    }
  }

  // The day's figures, by the same rule as the week grid (shared/cashRecon.js):
  // income leaves out excluded sources and the ones that aren't sales (other
  // money in, still expected in the till), the SC adjustment applies each
  // source's effect on Takings and Income, only till-paid expenses count, and
  // expenses and wages paid today come out of the till before the cash is
  // counted, so they are added back. Positive = surplus, negative = shortfall.
  const setup = useMemo(() => reconSetup(config), [config])
  const figures = useMemo(() => cashDay(setup, {
    amount: (kind, id) => parseNum((kind === 'income' ? incomeValues : kind === 'sc' ? scValues : takingsValues)[id] ?? 0),
    expenses: expenses.filter(e => !e.paid_by_card).reduce((sum, e) => sum + parseNum(e.amount ?? 0), 0),
    wagesPaid: wagesPaidToday,
  }), [setup, incomeValues, scValues, takingsValues, expenses, wagesPaidToday])
  const totalIncome   = figures.income
  const otherIn       = figures.other_in
  const hasOther      = setup.other.length > 0
  const scAdjustment  = figures.sc_adjustment
  const totalSc       = figures.service_charges
  const totalTakings  = figures.takings
  const totalExpenses = figures.expenses
  const variance      = figures.variance
  // Kept for display context only.
  const totalScIncluded = useMemo(() =>
    activeSc.filter(s => s.takings_effect !== 'none').reduce((sum, s) => sum + parseNum(scValues[s.id] ?? 0), 0),
    [activeSc, scValues]
  )

  // Auto-save on blur (debounced 800ms)
  function triggerSave(data) {
    clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(async () => {
      setSaving(true); setSaved(false); setSaveErr(false)
      try {
        await api.put(`/venues/${venueId}/cash-recon/daily/${date}`, data)
        qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
        setSaved(true)
        setTimeout(() => setSaved(false), 2000)
      } catch (e) {
        setSaveErr(saveFailedWords(e))
        // Submitted meanwhile: read the day again, so the form shows the
        // saved figures and locks. Any other time what was typed stays, marked.
        if (e?.status === 422) qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
      } finally {
        setSaving(false)
      }
    }, 800)
  }

  function buildPayload({ iNotesOvr, sNotesOvr, tNotesOvr } = {}) {
    const iNotes = iNotesOvr ?? incomeNotes
    const sNotes = sNotesOvr ?? scNotes
    const tNotes = tNotesOvr ?? takingsNotes
    const sourceById = Object.fromEntries(
      (config?.income_sources ?? []).map(s => [s.id, s])
    )
    return {
      income: activeSources.map(s => {
        const gross   = parseNum(incomeValues[s.id] ?? 0)
        const src     = sourceById[s.id] ?? {}
        const vatRate = parseNum(src.vat_rate ?? 0) / 100
        let vat = 0, net = gross
        if (vatRate > 0) {
          if (src.vat_inclusive) {
            vat = gross - gross / (1 + vatRate)
            net = gross / (1 + vatRate)
          } else {
            vat = gross * vatRate
            net = gross
          }
        }
        return {
          source_id:    s.id,
          gross_amount: gross,
          vat_amount:   Math.round(vat * 100) / 100,
          net_amount:   Math.round(net * 100) / 100,
          notes:        iNotes[s.id] ?? '',
        }
      }),
      sc: activeSc.map(s => ({
        source_id: s.id,
        amount:    parseNum(scValues[s.id] ?? 0),
        notes:     sNotes[s.id] ?? '',
      })),
      takings: activeChannels.map(c => ({
        channel_id: c.id,
        amount:     parseNum(takingsValues[c.id] ?? 0),
        notes:      tNotes[c.id] ?? '',
      })),
      expenses: expenses,
    }
  }

  // Submit / unsubmit
  const submitMutation = useMutation({
    mutationFn: async (action) => {
      clearTimeout(saveTimerRef.current) // cancel any pending debounce
      // Only flush a save when submitting — unsubmit must NOT save first (report is locked)
      if (action === 'submit') {
        await api.put(`/venues/${venueId}/cash-recon/daily/${date}`, buildPayload())
      }
      return api.post(`/venues/${venueId}/cash-recon/daily/${date}/${action}`)
    },
    onSuccess: () => {
      setSaveErr(false)
      qc.invalidateQueries({ queryKey: ['cash-recon-daily', venueId, date] })
      qc.invalidateQueries({ queryKey: ['cash-recon-week'] })
    },
  })

  const currentStatus = daily?.status ?? 'none'
  // The API refuses changes to a submitted day: its boxes are read-only, with
  // a line saying why and what to do.
  const isSubmitted = currentStatus === 'submitted'
  // What the last save refused is on the screen and nowhere else.
  useUnsavedWork(!!saveErr && !isSubmitted)
  // A venue that submits once a week (migration 259): the day is saved, and
  // submitted with its week (the week grid, the phone's Cash Up list, Pepper).
  const weekly = config?.venue_settings?.submit_mode === 'weekly'
  // Submitting saves the form first, so it waits until the day has loaded: a
  // Submit before then would save an empty day over the real figures. (The
  // form is filled from the day in an effect above, which runs before the one
  // that tells the host, so Submit never shows ahead of the figures.)
  const ready = config !== undefined && daily !== undefined

  // hideHeader hosts (e.g. MobileCashUp) render their own header combining
  // this state with their own back/logout affordances — same "hideHeader +
  // onStateChange" pattern as ChecklistRunPanel.
  useEffect(() => {
    onStateChange?.({
      status: currentStatus,
      ready,
      saving, saved, saveErr,
      isSubmitted,
      weekly,
      canSubmit: canUse && ready && !weekly,
      canUnsubmit,
      submitPending: submitMutation.isPending,
      submit:   () => submitMutation.mutate('submit'),
      unsubmit: () => submitMutation.mutate('unsubmit'),
    })
  }, [currentStatus, ready, saving, saved, saveErr, isSubmitted, weekly, canUse, canUnsubmit, submitMutation.isPending, onStateChange])

  if (configLoading || dailyLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      {!hideHeader && (
        <div className="sticky top-0 z-10 bg-background border-b px-4 max-lg:notouch:pl-14 py-3 flex items-center gap-3">
          <IconBtn onClick={() => leave(onBack)} title="Back to week"><ArrowLeft className="w-5 h-5" /></IconBtn>
          <div>
            <div className="text-sm font-semibold">{format(parseISO(date), 'EEEE d MMMM yyyy')}</div>
            <div className="flex items-center gap-2 mt-0.5">
              <StatusBadge status={currentStatus} />
              <SaveIndicator saving={saving} saved={saved} error={saveErr} />
            </div>
          </div>
          <div className="ml-auto flex flex-wrap justify-end items-center gap-2">
            <GloriaFoodOrdersButton venueId={venueId} date={date} />
            {!isSubmitted && <RetrieveButton venueId={venueId} dates={[date]} />}
            {canUse && !isSubmitted && weekly && (
              <span className="text-xs text-muted-foreground max-w-[12rem] text-right" data-testid="cash-day-weekly-note">
                Saved as you go. This venue submits the whole week from the week view.
              </span>
            )}
            {canUse && !isSubmitted && !weekly && (
              <button
                type="button"
                disabled={submitMutation.isPending}
                onClick={() => submitMutation.mutate('submit')}
                className="h-10 px-4 rounded-xl bg-green-600 text-white text-sm font-medium touch-manipulation hover:bg-green-700 disabled:opacity-50"
              >
                {submitMutation.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Submit Declaration'}
              </button>
            )}
            {canUnsubmit && isSubmitted && (
              <button
                type="button"
                disabled={submitMutation.isPending}
                onClick={() => submitMutation.mutate('unsubmit')}
                className="h-10 px-4 rounded-xl border text-sm font-medium touch-manipulation hover:bg-muted disabled:opacity-50"
              >
                Unsubmit
              </button>
            )}
          </div>
        </div>
      )}

      <CashReadOnly.Provider value={!canUse || isSubmitted}>
      <div className="p-4 space-y-4 pb-32">
        {!canUse && <ReadOnlyNotice what="this day" />}
        {canUse && isSubmitted && (
          <p className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 text-amber-900 px-3 py-2 text-sm" data-testid="cash-day-locked">
            <Lock className="w-4 h-4 shrink-0" />
            <span>{canUnsubmit ? DAY_SUBMITTED_YOURS : DAY_SUBMITTED}</span>
          </p>
        )}
        {(fill?.values?.amounts ?? []).some(a => pepperAmount(a.kind, a.id)) && (
          <p className="text-sm text-violet-800 bg-violet-50 border border-violet-300 rounded-xl px-3 py-2" data-testid="pepper-cash-note">
            Pepper&apos;s amounts are marked. They aren&apos;t in the totals or saved until you press OK beside each one, or type over it.
          </p>
        )}

        {hideHeader && (
          <div className="flex flex-wrap justify-end gap-2 empty:hidden">
            <GloriaFoodOrdersButton venueId={venueId} date={date} />
            {!isSubmitted && <RetrieveButton venueId={venueId} dates={[date]} />}
          </div>
        )}

        {/* Section 1: Income */}
        <SectionCard
          title="Income"
          footer={
            <div className="flex-1 min-w-0 space-y-1">
              <div className="flex items-center justify-between gap-3">
                <span className="flex items-center gap-1.5 flex-wrap">
                  Total Income
                  {activeSources.some(s => s.exclude_from_recon) && (
                    <span className="text-xs font-normal text-muted-foreground">(excl. excluded sources)</span>
                  )}
                </span>
                <span>{fmt(totalIncome)}</span>
              </div>
              {hasOther && (
                <div className="flex items-center justify-between gap-3" data-figure="other-in">
                  <span className="flex items-center gap-1.5 flex-wrap">
                    Other money in
                    <span className="text-xs font-normal text-muted-foreground">(counted, not sales)</span>
                  </span>
                  <span>{fmt(otherIn)}</span>
                </div>
              )}
            </div>
          }
        >
          <div className="space-y-3">
            {activeSources.length === 0 && (
              <p className="text-sm text-muted-foreground">No income sources configured. Add them in Settings.</p>
            )}
            {activeSources.map(source => {
              const { net, vat } = computeVat(source, incomeValues[source.id] ?? '')
              const hasVat = source.vat_rate > 0
              const excluded = !!source.exclude_from_recon
              const notSales = setup.other.includes(source)
              return (
                <div key={source.id} className={cn('flex items-start gap-2', excluded && 'opacity-70')}>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-medium">{source.name}</span>
                      {excluded && (
                        <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-500 border border-slate-200">
                          Excluded from recon
                        </span>
                      )}
                      {notSales && (
                        <span className="rounded-full px-2 py-0.5 text-xs font-medium bg-slate-100 text-slate-600 border border-slate-200">
                          Not sales
                        </span>
                      )}
                    </div>
                    {source.tooltip && (
                      <div className="text-xs text-muted-foreground mt-0.5">{source.tooltip}</div>
                    )}
                    {hasVat && parseNum(incomeValues[source.id]) > 0 && (
                      <div className="text-xs text-muted-foreground mt-0.5">
                        incl. VAT @{source.vat_rate}%
                        {source.vat_inclusive ? ` — Net: ${fmt(net)}, VAT: ${fmt(vat)}` : ` — VAT: ${fmt(vat)}, Total: ${fmt(net + vat)}`}
                      </div>
                    )}
                  </div>
                  <NoteButton
                    label={source.name}
                    value={incomeNotes[source.id] ?? ''}
                    onSave={draft => {
                      setIncomeNotes(prev => {
                        const next = { ...prev, [source.id]: draft }
                        triggerSave(buildPayload({ iNotesOvr: next }))
                        return next
                      })
                    }}
                  />
                  <div className="w-28 shrink-0">
                    {amountBox('income', source.id, incomeValues, setIncomeValues)}
                  </div>
                </div>
              )
            })}
          </div>
        </SectionCard>

        {/* Section 2: Service Charges & Tips */}
        <SectionCard
          title="Service Charges & Tips"
          footer={<><span>Total</span><span>{fmt(totalSc)}</span></>}
        >
          <div className="space-y-3">
            {activeSc.length === 0 && (
              <p className="text-sm text-muted-foreground">No service charge sources configured.</p>
            )}
            {activeSc.map(source => (
              <div key={source.id} className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{source.name}</span>
                  </div>
                  {source.tooltip && (
                    <div className="text-xs text-muted-foreground mt-0.5">{source.tooltip}</div>
                  )}
                </div>
                <NoteButton
                  label={source.name}
                  value={scNotes[source.id] ?? ''}
                  onSave={draft => {
                    setScNotes(prev => {
                      const next = { ...prev, [source.id]: draft }
                      triggerSave(buildPayload({ sNotesOvr: next }))
                      return next
                    })
                  }}
                />
                <div className="w-28 shrink-0">
                  {amountBox('sc', source.id, scValues, setScValues)}
                </div>
              </div>
            ))}
          </div>
        </SectionCard>

        {/* Section 3: Takings */}
        <SectionCard
          title="Takings"
          footer={<><span>Total Takings</span><span>{fmt(totalTakings)}</span></>}
        >
          <div className="space-y-3">
            {activeChannels.length === 0 && (
              <p className="text-sm text-muted-foreground">No payment channels configured.</p>
            )}
            {activeChannels.map(channel => (
              <div key={channel.id} className="flex items-start gap-2">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-medium">{channel.name}</span>
                    {channel.counts_as_cash === false && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground">Non-cash</span>
                    )}
                  </div>
                  {channel.tooltip && (
                    <div className="text-xs text-muted-foreground mt-0.5">{channel.tooltip}</div>
                  )}
                </div>
                <NoteButton
                  label={channel.name}
                  value={takingsNotes[channel.id] ?? ''}
                  onSave={draft => {
                    setTakingsNotes(prev => {
                      const next = { ...prev, [channel.id]: draft }
                      triggerSave(buildPayload({ tNotesOvr: next }))
                      return next
                    })
                  }}
                />
                <div className="w-28 shrink-0">
                  {amountBox('takings', channel.id, takingsValues, setTakingsValues)}
                </div>
              </div>
            ))}
            <p className="text-xs text-muted-foreground pt-2 border-t">Should balance with total income{hasOther ? ' and other money in' : ''}{totalScIncluded > 0 ? ', adjusted for service charges' : ''}.</p>
          </div>
        </SectionCard>

        {/* Section 4: Petty Cash Expenses */}
        <ExpensesSection
          venueId={venueId}
          date={date}
          expenses={expenses}
          setExpenses={setExpenses}
          onSaved={() => qc.invalidateQueries({ queryKey: ['cash-recon-week'] })}
          config={config}
          receiptsOnly={canUse && isSubmitted}
        />

        {/* Wages paid from the till today (cash_wage_entries.paid_date).
            Read-only here: wages are edited on the Wages page. */}
        <SectionCard
          title="Wages paid today"
          footer={<><span>Total wages paid today</span><span>{fmt(wagesPaidToday)}</span></>}
        >
          {paidTodayEntries.length === 0 ? (
            <p className="text-sm text-muted-foreground">No cash wages paid on this day.</p>
          ) : (
            <div className="divide-y">
              {paidTodayEntries.map(e => (
                <div key={e.id} className="flex items-center justify-between py-1.5 text-sm">
                  <span className="font-medium">{e.name}</span>
                  <span className="tabular-nums">{fmt(parseNum(e.cash_amount))}</span>
                </div>
              ))}
            </div>
          )}
          {paidNoDay > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-700 mt-2">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {fmt(paidNoDay)} of this week's cash wages has no Paid on day, so it only counts in the week, not in a day's variance. Set the day on the Wages page.
            </p>
          )}
          <p className="text-xs text-muted-foreground mt-2">Record wages on the Wages page; they count in the variance of the day they were paid.</p>
        </SectionCard>

        {/* Summary: the day's variance, including cash expenses and the
            wages paid from the till today. */}
        <div className="rounded-2xl border bg-card shadow-sm p-4 space-y-1">
          <div className={cn('flex justify-between text-sm font-semibold', variance === 0 ? 'text-green-600' : 'text-red-600')}>
            <span>Variance</span>
            <span className="flex items-center gap-1">
              {variance === 0 ? <Check className="w-4 h-4" /> : null}
              {variance === 0 ? 'Balanced' : `${variance > 0 ? '+' : ''}${fmt(variance)}`}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            Takings plus cash expenses and wages paid from the till today, against income{hasOther ? ' and other money in' : ''}.
            {wagesPaidToday > 0 && ` Includes ${fmt(wagesPaidToday)} wages paid today.`}
          </p>
        </div>
      </div>
      </CashReadOnly.Provider>
    </div>
  )
}

// ── Expenses section (extracted for clarity) ─────────────────────────────────

// `receiptsOnly`: read-only because the day is submitted, when the API still
// takes a receipt.
function ExpensesSection({ venueId, date, expenses, setExpenses, onSaved, config, receiptsOnly = false }) {
  const api = useApi()
  const readOnly = useContext(CashReadOnly)
  const [addOpen,   setAddOpen]   = useState(false)
  const [editId,    setEditId]    = useState(null)
  const [newForm,   setNewForm]   = useState({ description: '', category_id: null, amount: '', vat_amount: '', paid_by_card: false, notes: '' })
  const [newPhoto,  setNewPhoto]  = useState(null)   // { file, preview }
  const [editForm,  setEditForm]  = useState({})
  const [editPhoto, setEditPhoto] = useState(null)   // { file, preview }
  const [newRead,   setNewRead]   = useState(null)   // what Pepper read off the receipt
  const [editRead,  setEditRead]  = useState(null)
  const [uploading, setUploading] = useState({})
  // Delete asks on the row first: { id, blocked } (blocked: it still has a receipt).
  const [asking, setAsking] = useState(null)
  const newFileRef  = useRef(null)
  const editFileRef = useRef(null)
  const fileInputRefs = useRef({})

  const categories = useMemo(
    () => (config?.expense_categories ?? []).filter(c => c.is_active),
    [config]
  )

  function pickPhoto(file, setSetter) {
    if (!file) return
    const preview = URL.createObjectURL(file)
    setSetter({ file, preview })
  }

  async function handleAdd() {
    if (!newForm.description || !newForm.amount) return
    try {
      const created = await api.post(`/venues/${venueId}/cash-recon/expenses`, { ...newForm, date })
      // upload photo if selected
      if (newPhoto?.file) {
        setUploading(p => ({ ...p, [created.id]: true }))
        try {
          const result = await api.upload(`/venues/${venueId}/cash-recon/expenses/${created.id}/receipt`, newPhoto.file)
          created.receipt_url = result.url
        } catch {}
        setUploading(p => ({ ...p, [created.id]: false }))
      }
      setExpenses(p => [...p, created])
      setNewForm({ description: '', category_id: null, amount: '', vat_amount: '', paid_by_card: false, notes: '' })
      if (newPhoto?.preview) URL.revokeObjectURL(newPhoto.preview)
      setNewPhoto(null)
      setNewRead(null)
      setAddOpen(false)
      onSaved?.()
    } catch {}
  }

  async function handleEditSave(expId) {
    try {
      const updated = await api.put(`/venues/${venueId}/cash-recon/expenses/${expId}`, editForm)
      let final = updated
      if (editPhoto?.file) {
        setUploading(p => ({ ...p, [expId]: true }))
        try {
          const result = await api.upload(`/venues/${venueId}/cash-recon/expenses/${expId}/receipt`, editPhoto.file)
          final = { ...final, receipt_url: result.url }
        } catch {}
        setUploading(p => ({ ...p, [expId]: false }))
      }
      setExpenses(p => p.map(e => e.id === expId ? final : e))
      if (editPhoto?.preview) URL.revokeObjectURL(editPhoto.preview)
      setEditPhoto(null)
      setEditId(null)
      onSaved?.()
    } catch {}
  }

  function askDelete(expId) {
    const exp = expenses.find(e => e.id === expId)
    setAsking({ id: expId, blocked: !!exp?.receipt_url })
  }

  async function handleDelete(expId) {
    setAsking(null)
    try {
      await api.delete(`/venues/${venueId}/cash-recon/expenses/${expId}`)
      setExpenses(p => p.filter(e => e.id !== expId))
      onSaved?.()
    } catch {}
  }

  async function handleDeleteReceipt(expId) {
    try {
      await api.delete(`/venues/${venueId}/cash-recon/expenses/${expId}/receipt`)
      setExpenses(p => p.map(e => e.id === expId ? { ...e, receipt_url: null } : e))
      onSaved?.()
    } catch {}
  }

  async function handleReceiptUpload(expId, file) {
    setUploading(p => ({ ...p, [expId]: true }))
    try {
      const result = await api.upload(`/venues/${venueId}/cash-recon/expenses/${expId}/receipt`, file)
      setExpenses(p => p.map(e => e.id === expId ? { ...e, receipt_url: result.url } : e))
      onSaved?.()
    } catch {}
    setUploading(p => ({ ...p, [expId]: false }))
  }

  function CategoryChips({ selected, onSelect }) {
    if (categories.length === 0) return null
    return (
      <div className="flex flex-wrap gap-2">
        {categories.map(cat => {
          const active = selected === cat.id
          return (
            <button
              key={cat.id}
              type="button"
              onClick={() => onSelect(active ? null : cat.id)}
              style={active && cat.colour ? { backgroundColor: cat.colour + '33', borderColor: cat.colour, color: cat.colour } : {}}
              className={cn(
                'h-8 px-3 rounded-full text-xs font-medium border touch-manipulation transition-colors',
                active
                  ? 'bg-primary/10 border-primary text-primary'
                  : 'bg-background text-muted-foreground hover:bg-muted'
              )}
            >
              {cat.name}
            </button>
          )
        })}
      </div>
    )
  }

  function PhotoInput({ photo, setPhoto, fileRef, label = 'Add photo' }) {
    return (
      <div>
        <input
          type="file"
          accept="image/*"
          capture={photoCapture()}
          ref={fileRef}
          className="hidden"
          onChange={e => pickPhoto(e.target.files[0], setPhoto)}
        />
        {photo?.preview ? (
          <div className="relative inline-block">
            <img src={photo.preview} alt="Preview" className="h-20 w-20 object-cover rounded-xl border" />
            <button
              type="button"
              onClick={() => { URL.revokeObjectURL(photo.preview); setPhoto(null) }}
              className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-destructive text-white flex items-center justify-center touch-manipulation"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="flex items-center gap-2 h-10 px-3 rounded-xl border text-sm text-muted-foreground touch-manipulation hover:bg-muted"
          >
            <Camera className="w-4 h-4" /> {label}
          </button>
        )}
      </div>
    )
  }

  const catById = useMemo(() => Object.fromEntries((config?.expense_categories ?? []).map(c => [c.id, c])), [config])

  return (
    <SectionCard title="Petty Cash Expenses">
      <div className="space-y-3">
        {expenses.length === 0 && !addOpen && (
          <p className="text-sm text-muted-foreground">No expenses recorded.</p>
        )}

        {expenses.map(exp => {
          const cat = catById[exp.category_id]
          if (editId === exp.id) {
            return (
              <div key={exp.id} className="rounded-xl border p-3 bg-muted/20 space-y-2">
                <ReadReceiptButton venueId={venueId} onRead={(r, file) => {
                  setEditForm(p => applyReceipt(p, r)); pickPhoto(file, setEditPhoto); setEditRead(r)
                }} />
                <ReceiptNote read={editRead} date={date} />
                <TextInput placeholder="Description *" value={editForm.description ?? ''} onChange={v => setEditForm(p => ({ ...p, description: v }))} />
                <CategoryChips selected={editForm.category_id ?? null} onSelect={id => setEditForm(p => ({ ...p, category_id: id }))} />
                <div className="grid grid-cols-2 gap-2">
                  <AmountInput placeholder="Gross amount" value={editForm.amount ?? ''} onChange={v => setEditForm(p => ({ ...p, amount: v }))} />
                  <AmountInput placeholder="VAT amount" value={editForm.vat_amount ?? ''} onChange={v => setEditForm(p => ({ ...p, vat_amount: v }))} />
                </div>
                <PaidByCardToggle checked={!!editForm.paid_by_card} onChange={v => setEditForm(p => ({ ...p, paid_by_card: v }))} />
                <TextInput placeholder="Notes" value={editForm.notes ?? ''} onChange={v => setEditForm(p => ({ ...p, notes: v }))} />
                <PhotoInput photo={editPhoto} setPhoto={setEditPhoto} fileRef={editFileRef} label={exp.receipt_url ? 'Replace photo' : 'Add photo'} />
                <div className="flex gap-2">
                  <button type="button" onClick={() => handleEditSave(exp.id)}
                    disabled={uploading[exp.id]}
                    className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center justify-center gap-2">
                    {uploading[exp.id] ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Save'}
                  </button>
                  <button type="button" onClick={() => { setEditId(null); setEditPhoto(null); setEditRead(null) }}
                    className="flex-1 h-10 rounded-xl border text-sm touch-manipulation hover:bg-muted">Cancel</button>
                </div>
              </div>
            )
          }

          return (
            <div key={exp.id} className="rounded-xl border p-3 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">{exp.description}</div>
                  {cat && (
                    <span
                      style={cat.colour ? { backgroundColor: cat.colour + '22', borderColor: cat.colour + '88', color: cat.colour } : {}}
                      className="inline-block rounded-full px-2 py-0.5 text-xs font-medium border bg-muted/40 text-muted-foreground mt-0.5"
                    >
                      {cat.name}
                    </span>
                  )}
                  {!cat && exp.category && <div className="text-xs text-muted-foreground">{exp.category}</div>}
                  {exp.paid_by_card && <div className="mt-0.5"><CardBadge /></div>}
                  {exp.notes && <div className="text-xs text-muted-foreground mt-0.5">{exp.notes}</div>}
                </div>
                <div className="text-right shrink-0">
                  <div className="text-sm font-semibold">{fmt(exp.amount)}</div>
                  {parseNum(exp.vat_amount) > 0 && (
                    <div className="text-xs text-muted-foreground">VAT {fmt(exp.vat_amount)}</div>
                  )}
                </div>
              </div>

              {/* Receipt thumbnail */}
              {exp.receipt_url && (
                <a href={exp.receipt_url} target="_blank" rel="noopener noreferrer" className="block">
                  <img src={exp.receipt_url} alt="Receipt" className="h-16 w-16 object-cover rounded-lg border" />
                </a>
              )}

              {(!readOnly || receiptsOnly) && (
              <div className="flex items-center gap-2 flex-wrap">
                {!exp.receipt_url && (
                  <>
                    <input
                      type="file"
                      accept="image/*"
                      capture={photoCapture()}
                      ref={el => { fileInputRefs.current[exp.id] = el }}
                      className="hidden"
                      onChange={e => { if (e.target.files[0]) handleReceiptUpload(exp.id, e.target.files[0]) }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRefs.current[exp.id]?.click()}
                      disabled={uploading[exp.id]}
                      className="flex items-center gap-1 h-8 px-3 rounded-lg border text-xs touch-manipulation hover:bg-muted disabled:opacity-50"
                    >
                      {uploading[exp.id] ? <Loader2 className="w-3 h-3 animate-spin" /> : <Camera className="w-3 h-3" />}
                      Add receipt
                    </button>
                  </>
                )}
                {exp.receipt_url && (
                  <button type="button" onClick={() => handleDeleteReceipt(exp.id)}
                    className="text-xs text-destructive touch-manipulation hover:underline">
                    Remove receipt
                  </button>
                )}
                {!readOnly && (
                <div className="ml-auto flex items-center gap-1">
                  <IconBtn onClick={() => {
                    setEditId(exp.id)
                    setEditPhoto(null)
                    setEditRead(null)
                    setEditForm({ description: exp.description, category_id: exp.category_id ?? null, amount: exp.amount ?? '', vat_amount: exp.vat_amount ?? '', paid_by_card: !!exp.paid_by_card, notes: exp.notes ?? '' })
                  }} title="Edit">
                    <Pencil className="w-4 h-4" />
                  </IconBtn>
                  <IconBtn onClick={() => askDelete(exp.id)} title="Delete" className="text-destructive hover:bg-destructive/10">
                    <Trash2 className="w-4 h-4" />
                  </IconBtn>
                </div>
                )}
              </div>
              )}
              {asking?.id === exp.id && (
                <div className="mt-2 rounded-lg border border-destructive/40 bg-destructive/5 p-2.5 flex flex-wrap items-center gap-2" data-testid="expense-delete-confirm">
                  <p className="flex-1 min-w-[180px] text-sm">
                    {asking.blocked ? 'Remove the receipt first, then delete the expense.' : 'Delete this expense?'}
                  </p>
                  {!asking.blocked && (
                    <button type="button" onClick={() => handleDelete(exp.id)}
                      className="min-h-[48px] px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">Yes, delete</button>
                  )}
                  <button type="button" onClick={() => setAsking(null)}
                    className="min-h-[48px] px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">{asking.blocked ? 'OK' : 'Cancel'}</button>
                </div>
              )}
            </div>
          )
        })}

        {/* Add expense form */}
        {readOnly ? null : addOpen ? (
          <div className="rounded-xl border p-3 bg-muted/20 space-y-2">
            <ReadReceiptButton venueId={venueId} onRead={(r, file) => {
              setNewForm(p => applyReceipt(p, r)); pickPhoto(file, setNewPhoto); setNewRead(r)
            }} />
            <ReceiptNote read={newRead} date={date} />
            <TextInput placeholder="Description *" value={newForm.description} onChange={v => setNewForm(p => ({ ...p, description: v }))} />
            <CategoryChips selected={newForm.category_id} onSelect={id => setNewForm(p => ({ ...p, category_id: id }))} />
            <div className="grid grid-cols-2 gap-2">
              <AmountInput placeholder="Gross amount *" value={newForm.amount} onChange={v => setNewForm(p => ({ ...p, amount: v }))} />
              <AmountInput placeholder="VAT amount" value={newForm.vat_amount} onChange={v => setNewForm(p => ({ ...p, vat_amount: v }))} />
            </div>
            <PaidByCardToggle checked={!!newForm.paid_by_card} onChange={v => setNewForm(p => ({ ...p, paid_by_card: v }))} />
            <TextInput placeholder="Notes" value={newForm.notes} onChange={v => setNewForm(p => ({ ...p, notes: v }))} />
            <PhotoInput photo={newPhoto} setPhoto={setNewPhoto} fileRef={newFileRef} />
            <div className="flex gap-2">
              <button type="button" onClick={handleAdd}
                className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation">Save</button>
              <button type="button" onClick={() => {
                setAddOpen(false)
                setNewForm({ description: '', category_id: null, amount: '', vat_amount: '', paid_by_card: false, notes: '' })
                if (newPhoto?.preview) URL.revokeObjectURL(newPhoto.preview)
                setNewPhoto(null)
                setNewRead(null)
              }} className="flex-1 h-10 rounded-xl border text-sm touch-manipulation hover:bg-muted">Cancel</button>
            </div>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="w-full h-12 rounded-xl border-2 border-dashed text-sm text-muted-foreground touch-manipulation hover:border-primary/60 hover:text-foreground transition-colors flex items-center justify-center gap-2"
          >
            <Plus className="w-4 h-4" /> Add expense
          </button>
        )}
      </div>
    </SectionCard>
  )
}

// ── WAGES VIEW ───────────────────────────────────────────────────────────────

// Wages for the week: the shared WeekWagesEditor (Name, Total, Paid, Paid
// on, Notes, explicit Save), the same editor the Cash Dashboard wage widgets
// and /mobile/wages use. Wages aren't submitted; the days are.
function WagesView({ venueId, weekStart, onBack }) {
  const { canUse, canManage } = usePermission('cash_recon')
  return (
    <div className="flex flex-col h-full overflow-y-auto">
      <div className="sticky top-0 z-10 bg-background border-b px-4 max-lg:notouch:pl-14 py-3 flex items-center gap-3">
        <IconBtn onClick={onBack} title="Back"><ArrowLeft className="w-5 h-5" /></IconBtn>
        <div className="text-sm font-semibold">Wages — Week of {format(parseISO(weekStart), 'd MMMM yyyy')}</div>
      </div>
      <div className="p-4 pb-32 max-w-5xl">
        <SectionCard title="Staff wages">
          <p className="text-xs text-muted-foreground mb-3">
            Cash wages come out of the till on the <strong>Paid on</strong> day, so that day's variance counts them.
            Anything not paid in full carries to next week's rota pay.
          </p>
          {!canUse && <ReadOnlyNotice what="the wages" className="mb-3" />}
          <WeekWagesEditor venueId={venueId} weekStart={weekStart} showWeekNotes readOnly={!canUse} canSetDefault={canManage} />
        </SectionCard>
      </div>
    </div>
  )
}

// ── SETTINGS VIEW ─────────────────────────────────────────────────────────────

// Option arrays: value = what the API/DB stores, label = what the UI shows
const INCOME_TYPES  = [
  { value: 'pos',      label: 'POS' },
  { value: 'delivery', label: 'Delivery' },
  { value: 'other',    label: 'Other' },
]
const CHANNEL_TYPES = [
  { value: 'cash',    label: 'Cash' },
  { value: 'card',    label: 'Card' },
  { value: 'voucher', label: 'Voucher' },
  { value: 'online',  label: 'Online' },
  { value: 'other',   label: 'Other' },
]
const SC_TYPES = [
  { value: 'tips',           label: 'Tips' },
  { value: 'service_charge', label: 'Service Charge' },
]

// Maps from DB value → display label (used in TypeBadge)
const TYPE_LABELS = Object.fromEntries([
  ...INCOME_TYPES, ...CHANNEL_TYPES, ...SC_TYPES,
].map(o => [o.value, o.label]))

function SettingsView({ venueId, onBack }) {
  const [tab, setTab] = useState('general')
  const api = useApi()
  const qc  = useQueryClient()
  const { canManage } = usePermission('cash_recon')

  const { data: config, isLoading } = useQuery({
    queryKey: ['cash-recon-config', venueId],
    queryFn:  () => api.get(`/venues/${venueId}/cash-recon/config`),
    enabled:  !!venueId,
  })

  function refetchConfig() {
    qc.invalidateQueries({ queryKey: ['cash-recon-config', venueId] })
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  const TABS = [
    { key: 'general',  label: 'General' },
    { key: 'income',   label: 'Income Sources' },
    { key: 'channels', label: 'Payment Channels' },
    { key: 'sc',       label: 'Service Charges' },
    { key: 'expenses', label: 'Categories' },
    { key: 'loyverse', label: 'Loyverse' },
    { key: 'gloriafood', label: 'GloriaFood' },
  ]

  return (
    <div className="flex flex-col h-full overflow-y-auto">
      {/* Header */}
      <div className="sticky top-0 z-10 bg-background border-b px-4 max-lg:notouch:pl-14 py-3 flex items-center gap-3">
        <IconBtn onClick={onBack} title="Back"><ArrowLeft className="w-5 h-5" /></IconBtn>
        <span className="text-sm font-semibold">Cash Recon Settings</span>
      </div>

      {/* Tabs */}
      <div className="border-b px-4">
        <div className="flex gap-1 -mb-px overflow-x-auto">
          {TABS.map(t => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'py-3 px-3 text-sm font-medium whitespace-nowrap border-b-2 touch-manipulation transition-colors',
                tab === t.key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground'
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="p-4">
        {!canManage && <ReadOnlyNotice what="these settings" className="mb-4" />}
        <CashReadOnly.Provider value={!canManage}>
        {tab === 'general'  && <GeneralTab           venueId={venueId} venueSettings={config?.venue_settings} onRefetch={refetchConfig} api={api} />}
        {tab === 'income'   && <IncomeSourcesTab     venueId={venueId} items={config?.income_sources      ?? []} onRefetch={refetchConfig} api={api} onOpenTab={setTab} />}
        {tab === 'channels' && <PaymentChannelsTab   venueId={venueId} items={config?.payment_channels  ?? []} onRefetch={refetchConfig} api={api} onOpenTab={setTab} />}
        {tab === 'sc'       && <ScSourcesTab         venueId={venueId} items={config?.sc_sources        ?? []} onRefetch={refetchConfig} api={api} onOpenTab={setTab} />}
        {tab === 'expenses' && <ExpenseCategoriesTab venueId={venueId} items={config?.expense_categories ?? []} onRefetch={refetchConfig} api={api} />}
        {tab === 'loyverse' && <LoyverseSettings venueId={venueId} config={config} />}
        {tab === 'gloriafood' && <GloriaFoodSettings venueId={venueId} config={config} />}
        </CashReadOnly.Provider>
      </div>
    </div>
  )
}

// ── General settings tab ──────────────────────────────────────────────────────

function GeneralTab({ venueId, venueSettings, onRefetch, api }) {
  const [saving, setSaving] = useState(false)
  // Cash Recon settings are owner / admin on the API, as well as manage.
  const { isOwnerOrAdmin } = usePermission('cash_recon')
  const allowBulk = venueSettings?.allow_bulk_submit ?? false
  const submitMode = venueSettings?.submit_mode ?? 'daily'
  const [modeSaving, setModeSaving] = useState(false)
  const [modeError, setModeError] = useState(null)

  async function toggle(val) {
    setSaving(true)
    try {
      await api.patch(`/venues/${venueId}/cash-recon/settings`, { allow_bulk_submit: val })
      onRefetch()
    } catch {}
    setSaving(false)
  }

  async function pickMode(mode) {
    if (mode === submitMode) return
    setModeSaving(true)
    setModeError(null)
    try {
      await api.patch(`/venues/${venueId}/cash-recon/settings`, { submit_mode: mode })
      onRefetch()
    } catch (e) { setModeError(e?.body?.error || e?.message || 'Something went wrong') }
    setModeSaving(false)
  }

  return (
    <div className="space-y-4">
      <SectionCard title="How days are submitted">
        <div className="space-y-3" data-testid="cash-submit-mode" data-mode={submitMode}>
          <p className="text-xs text-muted-foreground leading-relaxed">
            <strong>Each day</strong>: every day is submitted on its own when it is counted.{' '}
            <strong>Once a week</strong>: days are filled in and saved as you go, and the whole week is
            submitted in one go from the week (or the phone&apos;s Cash Up list, or Pepper). A day can&apos;t be
            submitted by itself, and Home asks for last week from the Monday.
          </p>
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="How days are submitted">
            {[['daily', 'Each day'], ['weekly', 'Once a week']].map(([value, label]) => (
              <button key={value} type="button" disabled={!isOwnerOrAdmin || modeSaving} onClick={() => pickMode(value)}
                aria-pressed={submitMode === value} data-testid={'cash-submit-mode-' + value}
                className={cn('min-h-[48px] px-4 rounded-xl border text-sm font-medium touch-manipulation disabled:opacity-60',
                  submitMode === value ? 'bg-primary text-primary-foreground border-primary' : 'hover:bg-muted')}>
                {label}
              </button>
            ))}
            {modeSaving && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
          </div>
          {modeError && <p className="text-xs text-destructive">{modeError}</p>}
        </div>
      </SectionCard>
      <RetrieveSettings venueId={venueId} onSaved={onRefetch} SectionCard={SectionCard} Toggle={Toggle} />
      <SectionCard title="Week Submission">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-sm font-medium">Allow bulk week submission</p>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              When <strong>on</strong>, Submit week submits every open day up to today, including days
              with no data yet (creates an empty report and marks it submitted).
              When <strong>off</strong>, only days that already have draft data are submitted.
            </p>
          </div>
          <div className="shrink-0 mt-0.5">
            {saving
              ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
              : <Toggle checked={allowBulk} onChange={toggle} disabled={!isOwnerOrAdmin} />
            }
          </div>
        </div>
      </SectionCard>
    </div>
  )
}

// ── Fields filled by other systems ──────────────────────────────────────────
//
// GET .../cash-recon/links (services/reconLinks.js): which income sources,
// payment channels and SC sources tills and kiosks, Loyverse or GloriaFood
// fill, and with what. Read on every tab visit, since the Loyverse and
// GloriaFood tabs change it.

function useReconLinks(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['cash-recon-links', venueId],
    queryFn: () => api.get(`/venues/${venueId}/cash-recon/links`),
    enabled: !!venueId,
    staleTime: 0,
  }).data
}

/** "Net sales − Refunds", "Card machine + Card". */
const linkTermsText = terms => terms
  .map((t, i) => (i === 0 ? (t.sign < 0 ? '− ' : '') : (t.sign < 0 ? ' − ' : ' + ')) + t.label)
  .join('')

/** Under a field's name: what fills it. */
function LinkedFrom({ entries }) {
  if (!entries?.length) return null
  return (
    <div className="mt-1 space-y-0.5" data-testid="recon-linked">
      {entries.map(e => (
        <p key={e.source} className="text-xs text-muted-foreground flex items-start gap-1" data-source={e.source}>
          <Link2 className="w-3 h-3 mt-0.5 shrink-0" />
          <span><span className="font-medium text-foreground">Filled by {e.label}:</span> {linkTermsText(e.terms)}</span>
        </p>
      ))}
    </div>
  )
}

/** Above a tab's list: the systems that fill its fields and where to change that. */
function LinkedSystems({ links, group, onOpenTab }) {
  const used = new Set(Object.entries(links?.fields || {})
    .filter(([key]) => key.startsWith(group + ':'))
    .flatMap(([, entries]) => entries.map(e => e.source)))
  const sources = (links?.sources || []).filter(s => used.has(s.key))
  if (!sources.length) return null
  const btn = 'min-h-[48px] px-3 py-2 rounded-xl border text-left touch-manipulation hover:bg-muted flex flex-col justify-center'
  return (
    <div className="rounded-xl border p-3 mb-3" data-testid="recon-linked-systems">
      <p className="text-sm font-medium">Filled from other systems</p>
      <p className="text-xs text-muted-foreground mt-0.5 mb-2">
        Fields marked <Link2 className="w-3 h-3 inline -mt-0.5" /> below are filled by these systems; the rest are typed in on the day.
        Change what fills a field where it is set up.
      </p>
      <div className="flex flex-wrap gap-2">
        {sources.map(src => {
          const body = (
            <>
              <span className="text-sm font-medium">{src.label}</span>
              <span className="text-xs text-muted-foreground">{[src.note, 'set in ' + src.where.label].filter(Boolean).join(' · ')}</span>
            </>
          )
          return src.where.route
            ? <Link key={src.key} to={src.where.route} className={btn} data-source={src.key}>{body}</Link>
            : <button key={src.key} type="button" onClick={() => onOpenTab?.(src.where.tab)} className={btn} data-source={src.key}>{body}</button>
        })}
      </div>
    </div>
  )
}

// ── Generic list manager for settings tabs ────────────────────────────────────

function SettingsListManager({ items, onMove, onToggleActive, onDelete, onSave, renderForm, renderMeta, emptyLabel, addLabel, linksFor }) {
  const readOnly = useContext(CashReadOnly)
  const [editId,  setEditId]  = useState(null)
  const [editVals, setEditVals] = useState({})
  const [addOpen, setAddOpen] = useState(false)
  const [newVals, setNewVals] = useState({})
  const [saving,  setSaving]  = useState(false)

  async function handleSave(id, vals) {
    setSaving(true)
    try {
      await onSave(id, vals)
      setEditId(null)
    } catch {}
    setSaving(false)
  }

  async function handleAdd(vals) {
    setSaving(true)
    try {
      await onSave(null, vals)
      setAddOpen(false)
      setNewVals({})
    } catch {}
    setSaving(false)
  }

  return (
    <div className="space-y-2">
      {items.length === 0 && !addOpen && (
        <p className="text-sm text-muted-foreground py-4 text-center">{emptyLabel}</p>
      )}

      {items.map((item, idx) => {
        if (editId === item.id) {
          return (
            <div key={item.id} className="rounded-xl border p-3 bg-muted/20 space-y-3">
              {renderForm({
                vals: editVals,
                setVals: setEditVals,
              })}
              <div className="flex gap-2">
                <button type="button" onClick={() => handleSave(item.id, editVals)} disabled={saving}
                  className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">
                  {saving ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Save'}
                </button>
                <button type="button" onClick={() => setEditId(null)}
                  className="flex-1 h-10 rounded-xl border text-sm touch-manipulation hover:bg-muted">Cancel</button>
              </div>
            </div>
          )
        }

        return (
          <div key={item.id} className={cn('rounded-xl border p-3 flex items-center gap-2', !item.is_active && 'opacity-60')}>
            {/* Up/down order controls */}
            {!readOnly && <div className="flex flex-col gap-0.5 shrink-0">
              <button type="button" onClick={() => onMove(idx, -1)} disabled={idx === 0}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-muted touch-manipulation disabled:opacity-30">
                <ChevronUp className="w-3 h-3" />
              </button>
              <button type="button" onClick={() => onMove(idx, 1)} disabled={idx === items.length - 1}
                className="w-6 h-6 flex items-center justify-center rounded hover:bg-muted touch-manipulation disabled:opacity-30">
                <ChevronDown className="w-3 h-3" />
              </button>
            </div>}

            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-medium">{item.name}</span>
                {item.type && <TypeBadge type={item.type} />}
                {renderMeta?.(item)}
              </div>
              <LinkedFrom entries={linksFor?.(item)} />
            </div>

            <Toggle checked={item.is_active} onChange={() => onToggleActive(item.id, !item.is_active)} />
            {!readOnly && (
              <>
                <IconBtn onClick={() => { setEditId(item.id); setEditVals({ ...item }) }} title="Edit">
                  <Pencil className="w-4 h-4" />
                </IconBtn>
                <IconBtn onClick={() => onDelete(item.id)} title="Delete" className="text-destructive hover:bg-destructive/10">
                  <Trash2 className="w-4 h-4" />
                </IconBtn>
              </>
            )}
          </div>
        )
      })}

      {readOnly ? null : addOpen ? (
        <div className="rounded-xl border p-3 bg-muted/20 space-y-3">
          {renderForm({ vals: newVals, setVals: setNewVals })}
          <div className="flex gap-2">
            <button type="button" onClick={() => handleAdd(newVals)} disabled={saving}
              className="flex-1 h-10 rounded-xl bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">
              {saving ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : 'Add'}
            </button>
            <button type="button" onClick={() => { setAddOpen(false); setNewVals({}) }}
              className="flex-1 h-10 rounded-xl border text-sm touch-manipulation hover:bg-muted">Cancel</button>
          </div>
        </div>
      ) : (
        <button type="button" onClick={() => setAddOpen(true)}
          className="w-full h-12 rounded-xl border-2 border-dashed text-sm text-muted-foreground touch-manipulation hover:border-primary/60 hover:text-foreground transition-colors flex items-center justify-center gap-2">
          <Plus className="w-4 h-4" /> {addLabel}
        </button>
      )}
    </div>
  )
}

// ── Income Sources tab ───────────────────────────────────────────────────────

function IncomeSourcesTab({ venueId, items, onRefetch, api, onOpenTab }) {
  const links = useReconLinks(venueId)
  const [localItems, setLocalItems] = useState(items)
  useEffect(() => setLocalItems(items), [items])

  async function handleSave(id, vals) {
    if (id) {
      await api.put(`/venues/${venueId}/cash-recon/config/income-sources/${id}`, vals)
    } else {
      await api.post(`/venues/${venueId}/cash-recon/config/income-sources`, { ...vals, sort_order: localItems.length })
    }
    onRefetch()
  }

  async function handleDelete(id) {
    await api.delete(`/venues/${venueId}/cash-recon/config/income-sources/${id}`)
    onRefetch()
  }

  async function handleToggleActive(id, val) {
    await api.patch(`/venues/${venueId}/cash-recon/config/income-sources/${id}`, { is_active: val })
    onRefetch()
  }

  async function handleMove(idx, dir) {
    const next = [...localItems]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    setLocalItems(next)
    await api.put(`/venues/${venueId}/cash-recon/config/income-sources/reorder`, { ids: next.map(i => i.id) })
    onRefetch()
  }

  function renderForm({ vals, setVals }) {
    return (
      <>
        <TextInput placeholder="Name *" value={vals.name ?? ''} onChange={v => setVals(p => ({ ...p, name: v }))} />
        <select value={vals.type ?? ''} onChange={e => setVals(p => ({ ...p, type: e.target.value }))}
          className="h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
          <option value="">Select type…</option>
          {INCOME_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">VAT Rate %</label>
          <AmountInput placeholder="0" value={vals.vat_rate ?? '0'} onChange={v => setVals(p => ({ ...p, vat_rate: v }))} />
        </div>
        {parseNum(vals.vat_rate) > 0 && (
          <Toggle checked={!!vals.vat_inclusive} onChange={v => setVals(p => ({ ...p, vat_inclusive: v }))} label="VAT Inclusive (tax already in price)" />
        )}
        <Toggle checked={!!vals.exclude_from_recon} onChange={v => setVals(p => ({ ...p, exclude_from_recon: v }))} label="Exclude from reconciliation totals" />
        {!vals.exclude_from_recon && <>
          <Toggle checked={isSales(vals)} onChange={v => setVals(p => ({ ...p, counts_as_sales: v }))} label="Counts as sales" />
          <p className="text-xs text-muted-foreground -mt-2">Turn off for money in that isn&apos;t a sale, such as gift vouchers sold. It still counts in the cash-up, so the day balances, but shows as Other money in and stays out of Total Income.</p>
        </>}
        <div>
          <label className="text-xs text-muted-foreground block mb-1">Description / tooltip shown in daily view</label>
          <TextInput placeholder="e.g. Net sales from POS terminal" value={vals.tooltip ?? ''} onChange={v => setVals(p => ({ ...p, tooltip: v || null }))} />
        </div>
        <Toggle checked={vals.is_active !== false} onChange={v => setVals(p => ({ ...p, is_active: v }))} label="Active" />
      </>
    )
  }

  return (
    <>
    <LinkedSystems links={links} group="income" onOpenTab={onOpenTab} />
    <SettingsListManager
      linksFor={item => links?.fields?.['income:' + item.id]}
      renderMeta={item => item.exclude_from_recon
        ? <MetaPill>Excluded from recon</MetaPill>
        : !isSales(item) ? <MetaPill>Not sales</MetaPill> : null}
      items={localItems}
      onMove={handleMove}
      onToggleActive={handleToggleActive}
      onDelete={handleDelete}
      onSave={handleSave}
      renderForm={renderForm}
      emptyLabel="No income sources yet."
      addLabel="Add income source"
    />
    </>
  )
}

// ── Payment Channels tab ─────────────────────────────────────────────────────

function PaymentChannelsTab({ venueId, items, onRefetch, api, onOpenTab }) {
  const links = useReconLinks(venueId)
  const [localItems, setLocalItems] = useState(items)
  useEffect(() => setLocalItems(items), [items])

  async function handleSave(id, vals) {
    if (id) {
      await api.put(`/venues/${venueId}/cash-recon/config/payment-channels/${id}`, vals)
    } else {
      await api.post(`/venues/${venueId}/cash-recon/config/payment-channels`, { ...vals, sort_order: localItems.length })
    }
    onRefetch()
  }

  async function handleDelete(id) {
    await api.delete(`/venues/${venueId}/cash-recon/config/payment-channels/${id}`)
    onRefetch()
  }

  async function handleToggleActive(id, val) {
    await api.patch(`/venues/${venueId}/cash-recon/config/payment-channels/${id}`, { is_active: val })
    onRefetch()
  }

  async function handleMove(idx, dir) {
    const next = [...localItems]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    setLocalItems(next)
    await api.put(`/venues/${venueId}/cash-recon/config/payment-channels/reorder`, { ids: next.map(i => i.id) })
    onRefetch()
  }

  function renderForm({ vals, setVals }) {
    return (
      <>
        <TextInput placeholder="Name *" value={vals.name ?? ''} onChange={v => setVals(p => ({ ...p, name: v }))} />
        <select value={vals.type ?? ''} onChange={e => setVals(p => ({ ...p, type: e.target.value }))}
          className="h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
          <option value="">Select type…</option>
          {CHANNEL_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">Description / tooltip shown in daily view</label>
          <TextInput placeholder="e.g. Till 1 card machine" value={vals.tooltip ?? ''} onChange={v => setVals(p => ({ ...p, tooltip: v || null }))} />
        </div>
        <Toggle
          checked={vals.counts_as_cash ?? (vals.type ? vals.type === 'cash' : true)}
          onChange={v => setVals(p => ({ ...p, counts_as_cash: v }))}
          label="Counted as cash"
        />
        <p className="text-xs text-muted-foreground -mt-2">Cash that is counted and banked. Turn off for channels that never become physical cash in the till (card, voucher, online links).</p>
        <Toggle checked={vals.is_active !== false} onChange={v => setVals(p => ({ ...p, is_active: v }))} label="Active" />
      </>
    )
  }

  return (
    <>
    <LinkedSystems links={links} group="takings" onOpenTab={onOpenTab} />
    <SettingsListManager
      linksFor={item => links?.fields?.['takings:' + item.id]}
      items={localItems}
      onMove={handleMove}
      onToggleActive={handleToggleActive}
      onDelete={handleDelete}
      onSave={handleSave}
      renderForm={renderForm}
      emptyLabel="No payment channels yet."
      addLabel="Add payment channel"
    />
    </>
  )
}

// ── Service Charges tab ──────────────────────────────────────────────────────

function ScSourcesTab({ venueId, items, onRefetch, api, onOpenTab }) {
  const links = useReconLinks(venueId)
  const [localItems, setLocalItems] = useState(items)
  useEffect(() => setLocalItems(items), [items])

  async function handleSave(id, vals) {
    if (id) {
      await api.put(`/venues/${venueId}/cash-recon/config/sc-sources/${id}`, vals)
    } else {
      await api.post(`/venues/${venueId}/cash-recon/config/sc-sources`, { ...vals, sort_order: localItems.length })
    }
    onRefetch()
  }

  async function handleDelete(id) {
    await api.delete(`/venues/${venueId}/cash-recon/config/sc-sources/${id}`)
    onRefetch()
  }

  async function handleToggleActive(id, val) {
    await api.patch(`/venues/${venueId}/cash-recon/config/sc-sources/${id}`, { is_active: val })
    onRefetch()
  }

  async function handleMove(idx, dir) {
    const next = [...localItems]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    setLocalItems(next)
    await api.put(`/venues/${venueId}/cash-recon/config/sc-sources/reorder`, { ids: next.map(i => i.id) })
    onRefetch()
  }

  function renderForm({ vals, setVals }) {
    return (
      <>
        <TextInput placeholder="Name *" value={vals.name ?? ''} onChange={v => setVals(p => ({ ...p, name: v }))} />
        <select value={vals.type ?? ''} onChange={e => setVals(p => ({ ...p, type: e.target.value }))}
          className="h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
          <option value="">Select type…</option>
          {SC_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
        </select>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">Effect on Takings (reconciliation)</label>
          <select value={vals.takings_effect ?? 'none'} onChange={e => setVals(p => ({ ...p, takings_effect: e.target.value }))}
            className="h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
            {SC_EFFECTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">Effect on Income (reconciliation)</label>
          <select value={vals.income_effect ?? 'none'} onChange={e => setVals(p => ({ ...p, income_effect: e.target.value }))}
            className="h-12 w-full rounded-xl border bg-background px-3 text-base touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
            {SC_EFFECTS.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select>
        </div>
        <div>
          <label className="text-xs text-muted-foreground block mb-1">Description / tooltip shown in daily view</label>
          <TextInput placeholder="e.g. 12.5% added to all covers" value={vals.tooltip ?? ''} onChange={v => setVals(p => ({ ...p, tooltip: v || null }))} />
        </div>
        <Toggle checked={vals.is_active !== false} onChange={v => setVals(p => ({ ...p, is_active: v }))} label="Active" />
      </>
    )
  }

  return (
    <>
    <LinkedSystems links={links} group="sc" onOpenTab={onOpenTab} />
    <SettingsListManager
      linksFor={item => links?.fields?.['sc:' + item.id]}
      items={localItems}
      onMove={handleMove}
      onToggleActive={handleToggleActive}
      onDelete={handleDelete}
      onSave={handleSave}
      renderForm={renderForm}
      emptyLabel="No service charge sources yet."
      addLabel="Add service charge source"
    />
    </>
  )
}

// ── Expense Categories tab ────────────────────────────────────────────────────

function ExpenseCategoriesTab({ venueId, items, onRefetch, api }) {
  const [localItems, setLocalItems] = useState(items)
  useEffect(() => setLocalItems(items), [items])

  async function handleSave(id, vals) {
    if (id) {
      await api.put(`/venues/${venueId}/cash-recon/config/expense-categories/${id}`, vals)
    } else {
      await api.post(`/venues/${venueId}/cash-recon/config/expense-categories`, { ...vals, sort_order: localItems.length })
    }
    onRefetch()
  }

  async function handleDelete(id) {
    await api.delete(`/venues/${venueId}/cash-recon/config/expense-categories/${id}`)
    onRefetch()
  }

  async function handleToggleActive(id, val) {
    await api.patch(`/venues/${venueId}/cash-recon/config/expense-categories/${id}`, { is_active: val })
    onRefetch()
  }

  async function handleMove(idx, dir) {
    const next = [...localItems]
    const swapIdx = idx + dir
    if (swapIdx < 0 || swapIdx >= next.length) return;
    [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]]
    setLocalItems(next)
    await api.put(`/venues/${venueId}/cash-recon/config/expense-categories/reorder`, { ids: next.map(i => i.id) })
    onRefetch()
  }

  function renderForm({ vals, setVals }) {
    const PRESET_COLOURS = ['#ef4444','#f97316','#eab308','#22c55e','#3b82f6','#8b5cf6','#ec4899','#6b7280']
    return (
      <>
        <TextInput placeholder="Category name *" value={vals.name ?? ''} onChange={v => setVals(p => ({ ...p, name: v }))} />
        <div>
          <label className="text-xs text-muted-foreground block mb-2">Colour</label>
          <div className="flex flex-wrap gap-2 items-center">
            {PRESET_COLOURS.map(c => (
              <button
                key={c}
                type="button"
                onClick={() => setVals(p => ({ ...p, colour: p.colour === c ? null : c }))}
                style={{ backgroundColor: c }}
                className={cn(
                  'w-8 h-8 rounded-full border-2 touch-manipulation transition-transform',
                  vals.colour === c ? 'border-foreground scale-110' : 'border-transparent'
                )}
              />
            ))}
            <button
              type="button"
              onClick={() => setVals(p => ({ ...p, colour: null }))}
              className={cn(
                'h-8 px-2 rounded-full border text-xs touch-manipulation',
                !vals.colour ? 'bg-muted font-medium' : 'text-muted-foreground hover:bg-muted'
              )}
            >
              None
            </button>
          </div>
        </div>
        <Toggle checked={vals.is_active !== false} onChange={v => setVals(p => ({ ...p, is_active: v }))} label="Active" />
      </>
    )
  }

  return (
    <SettingsListManager
      items={localItems}
      onMove={handleMove}
      onToggleActive={handleToggleActive}
      onDelete={handleDelete}
      onSave={handleSave}
      renderForm={renderForm}
      emptyLabel="No expense categories yet."
      addLabel="Add category"
    />
  )
}

// ── ROOT PAGE ────────────────────────────────────────────────────────────────

export default function CashRecon() {
  const api = useApi()
  const { venueId: tlVenueId, setVenueId: setTlVenueId } = useTimelineSettings()

  const [view,       setView]      = useState('week')
  const [weekStart,  setWeekStart] = useState(getMonday(new Date()))
  const [dayDate,    setDayDate]   = useState(null)
  const [venueId,    setVenueIdL]  = useState(tlVenueId ?? null)
  const [spreadMode, setSpreadMode] = useState(true)
  usePepperPage(view === 'day' ? { venueId, date: dayDate } : { venueId, week: weekStart })

  // Keep local venueId in sync with TimelineSettings context
  function setVenueId(id) {
    setVenueIdL(id)
    setTlVenueId(id)
  }

  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  // Auto-select first venue when list loads
  useEffect(() => {
    if (!venueId && venues.length > 0) {
      setVenueId(venues[0].id)
    }
  }, [venues, venueId])

  // ?venue=&date=&week=&tab= from a link (Pepper's open_page, lib/deepLink.js):
  // set once, a venue only when it is one of the tenant's (after the default
  // above, so the link's venue wins). A date opens that day; tab=wages the
  // week's wages, tab=week the week (of the date when there is one).
  useDeepLink('/cash-recon', {
    ready: venuesLoaded,
    apply: l => {
      if (l.venue && venues.some(v => v.id === l.venue)) setVenueId(l.venue)
      const week = l.date ? getMonday(parseISO(l.date)) : l.week
      if (week) setWeekStart(week)
      if (l.tab === 'wages') setView('wages')
      else if (l.date && l.tab !== 'week') { setDayDate(l.date); setView('day') }
      else if (l.tab || l.week) setView('week')
    },
  })

  function goDay(date) {
    setDayDate(date)
    setView('day')
  }

  function goWages() {
    setView('wages')
  }

  function goSettings() {
    setView('settings')
  }

  function goBack() {
    setView('week')
  }

  if (!venueId) {
    return (
      <div className="flex items-center justify-center h-full">
        <Loader2 className="w-6 h-6 animate-spin text-muted-foreground" />
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col">
      {view === 'week' && (
        spreadMode
          ? <SpreadsheetView
              key={venueId} // the cells typed at one venue never go to another
              venueId={venueId}
              venues={venues}
              setVenueId={setVenueId}
              weekStart={weekStart}
              setWeekStart={setWeekStart}
              onSelectDay={goDay}
              onSelectWages={goWages}
              onSettings={goSettings}
              onToggleMode={() => setSpreadMode(false)}
            />
          : <WeekView
              venueId={venueId}
              venues={venues}
              setVenueId={setVenueId}
              weekStart={weekStart}
              setWeekStart={setWeekStart}
              onSelectDay={goDay}
              onSelectWages={goWages}
              onSettings={goSettings}
              onToggleMode={() => setSpreadMode(true)}
            />
      )}
      {view === 'day' && dayDate && (
        <DayView
          venueId={venueId}
          date={dayDate}
          onBack={goBack}
        />
      )}
      {view === 'wages' && (
        <WagesView
          venueId={venueId}
          weekStart={weekStart}
          onBack={goBack}
        />
      )}
      {view === 'settings' && (
        <SettingsView
          venueId={venueId}
          onBack={goBack}
        />
      )}
    </div>
  )
}
