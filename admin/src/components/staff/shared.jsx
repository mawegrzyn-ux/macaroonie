// src/components/staff/shared.jsx
//
// Building blocks shared by the Staff, Roles, Rota setup and Rota pages
// and the Rota dashboard widgets.
//
// Rules by week (migration 342): FromWeekField (the week a change applies
// from), useRuleSave() with RuleSaveButtons in a modal's footer and
// RuleWeekField / RuleSaveConfirm in its body (this week saves at once, an
// earlier week or every week asks first with what it changes), DeleteButton
// with RuleDelete (a delete that says first whether it deletes or switches
// off from a week what was used), RuleChangeList (changes by week, each
// with Remove, which asks the API first; a person's pay from a week is one
// entry) and the words for rules and values (impactText(), removeText()).

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Trash2, CalendarDays, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn, openPicker } from '@/lib/utils'
import { addDays as addYmd, mondayOf } from '@shared/reports/period.js'
import { PAY_METHODS } from '@shared/payMethod.js'

// ── Data ──────────────────────────────────────────────────────

export function useVenues() {
  const api = useApi()
  return useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
}

/** Venue choice shared by the staff pages, remembered per browser. */
export function useVenueChoice(venues) {
  const [venueId, setVenueIdRaw] = useState(() => {
    try { return localStorage.getItem('maca_staff_venue') || '' } catch { return '' }
  })
  const valid = venues.some(v => v.id === venueId)
  const effective = valid ? venueId : (venues[0]?.id ?? '')
  function setVenueId(id) {
    setVenueIdRaw(id)
    try { localStorage.setItem('maca_staff_venue', id) } catch { /* private mode */ }
  }
  return [effective, setVenueId]
}

/** Tenant-wide rota settings, shifts, roles, pots and the group's rule changes by week. */
export function useRotaSetup() {
  const api = useApi()
  return useQuery({ queryKey: ['rota-setup'], queryFn: () => api.get('/rota/setup') })
}

/** Every venue's Cash Recon service charge sources, with the pot each feeds this week. */
export function useScSources({ enabled = true } = {}) {
  const api = useApi()
  return useQuery({ queryKey: ['rota-sc-sources'], queryFn: () => api.get('/rota/sc-sources'), enabled })
}

// ── Formatting ────────────────────────────────────────────────

export const hhmm = t => (t ? String(t).slice(0, 5) : '')

export function toMin(t) {
  const [h, m] = hhmm(t).split(':').map(Number)
  return h * 60 + (m || 0)
}

export function fromMin(min) {
  const m = ((min % 1440) + 1440) % 1440
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`
}

/** "HH:MM" options across the day at the given step, e.g. 30 → 00:00, 00:30 … 23:30. */
export function timeOptions(step = 15) {
  return Array.from({ length: Math.floor(1440 / step) }, (_, i) => fromMin(i * step))
}

/** Minutes a range covers; end at or before start runs past midnight. */
export function rangeMinutes(start, end) {
  let d = toMin(end) - toMin(start)
  if (d <= 0) d += 1440
  return d
}

export function fmtHours(h) {
  const n = Number(h) || 0
  return `${Math.round(n * 100) / 100}h`
}

/** "Wed 4 Nov" from "YYYY-MM-DD" (no time zone shifts). */
export function fmtDay(d, withYear = false) {
  if (!d) return ''
  return format(parseISO(String(d).slice(0, 10)), withYear ? 'EEE d MMM yyyy' : 'EEE d MMM')
}

/** "YYYY-MM-DD" n days after `d`. */
export function addDay(d, n = 1) {
  const x = new Date(String(d).slice(0, 10) + 'T12:00:00Z')
  x.setUTCDate(x.getUTCDate() + n)
  return x.toISOString().slice(0, 10)
}

/**
 * This week's Monday ("YYYY-MM-DD") by the browser's date. The rule editors
 * use the API's this week (GET /setup's this_week, a staff row's) and this
 * only until that has arrived: the two can differ around Monday midnight.
 */
export const thisMonday = () => mondayOf(format(new Date(), 'yyyy-MM-dd'))

/** "w/c 7 Dec 2026", as the Rota page names a week. */
export const wcText = monday => (monday ? 'w/c ' + format(parseISO(String(monday).slice(0, 10)), 'd MMM yyyy') : '')

/** "7 Dec", a Monday on a button. */
export const shortWeek = monday => format(parseISO(String(monday).slice(0, 10)), 'd MMM')

/**
 * Where a person stands on `today` (migration 164): left (past their last
 * working day), leaving (last working day today or later), and their
 * current / next off-rota period. Dates are "YYYY-MM-DD".
 */
export function staffStanding(s, today) {
  const leftOn = s.left_on ? String(s.left_on).slice(0, 10) : null
  const periods = s.off_periods ?? []
  return {
    leftOn,
    left:    !!leftOn && leftOn < today,
    leaving: !!leftOn && leftOn >= today,
    offNow:  periods.find(p => p.from_date <= today && p.to_date >= today) ?? null,
    offNext: periods.filter(p => p.from_date > today).sort((a, b) => a.from_date.localeCompare(b.from_date))[0] ?? null,
  }
}

/** One-line reason a rota day is blocked: left, or an off-rota period. */
export function offDayText(off) {
  if (!off) return ''
  if (off.kind === 'left') return `Left. Last working day ${fmtDay(off.left_on)}${off.note ? ` (${off.note})` : ''}`
  return `Off the rota ${fmtDay(off.from)} to ${fmtDay(off.until)}${off.note ? ` (${off.note})` : ''}`
}

export const PAY_BASES = [
  { value: 'week',  label: 'Per week' },
  { value: 'day',   label: 'Per day' },
  { value: 'shift', label: 'Per shift' },
]

// ── UI ────────────────────────────────────────────────────────

export function PageHeader({ icon: Icon, title, children }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 max-lg:notouch:pl-14 border-b shrink-0 min-h-[56px] bg-background">
      {Icon && <Icon className="w-4 h-4 text-muted-foreground shrink-0" />}
      {/* A minimum width so a row of buttons wraps before the title shrinks to a letter or two.
          A long name beside a venue picker on a phone takes a second line rather than being cut. */}
      <h1 className="font-semibold text-sm flex-1 min-w-[6rem] leading-tight line-clamp-2 break-words" title={typeof title === 'string' ? title : undefined}>{title}</h1>
      {children}
    </div>
  )
}

export function VenuePicker({ venues, venueId, onChange }) {
  if (!venues.length) return null
  return (
    <select value={venueId} onChange={e => onChange(e.target.value)}
      aria-label="Venue"
      className="h-10 rounded-xl border bg-background px-3 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40">
      {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
    </select>
  )
}

export function Segmented({ value, options, onChange, disabled, className, testid }) {
  return (
    <div className={cn('inline-flex rounded-lg border overflow-hidden', className)} data-testid={testid}>
      {options.map(o => (
        <button key={o.value} type="button" disabled={disabled} aria-pressed={value === o.value} data-value={o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'h-11 px-3 text-sm font-medium touch-manipulation transition-colors disabled:opacity-50',
            value === o.value ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted',
          )}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function TimeSelect({ value, onChange, step = 15, disabled, label, className }) {
  const opts = timeOptions(step)
  const v = hhmm(value)
  const list = v && !opts.includes(v) ? [v, ...opts] : opts
  return (
    <select value={v} disabled={disabled} aria-label={label} onChange={e => onChange(e.target.value)}
      className={cn('h-11 rounded-lg border bg-background px-2 text-sm tabular-nums touch-manipulation disabled:opacity-50', className)}>
      {list.map(t => <option key={t} value={t}>{t}</option>)}
    </select>
  )
}

/**
 * Delete with an inline "Are you sure?" (design rule 6). `message` is said
 * beside the two buttons while asking; `text` puts a word on the button in
 * place of the bin (e.g. Remove, Switch off).
 */
export function ConfirmDelete({ onConfirm, label = 'Delete', confirmLabel = 'Yes, delete', disabled, big = false, message, text }) {
  const [asking, setAsking] = useState(false)
  // `big`: 48 px targets, for a page's own header (rows of a list keep 44).
  const h = big ? 'h-12' : 'h-11'
  if (asking) {
    return (
      <span className={cn('inline-flex items-center gap-1', message && 'flex-wrap justify-end')}>
        {message && <span className="basis-full text-xs text-muted-foreground text-right pb-1">{message}</span>}
        <button type="button" onClick={() => { setAsking(false); onConfirm() }} disabled={disabled}
          className={cn(h, 'px-3 rounded-lg bg-destructive text-destructive-foreground text-xs font-medium touch-manipulation disabled:opacity-50')}>
          {confirmLabel}
        </button>
        <button type="button" onClick={() => setAsking(false)}
          className={cn(h, 'px-3 rounded-lg border text-xs touch-manipulation hover:bg-muted')}>
          Cancel
        </button>
      </span>
    )
  }
  if (text) {
    return (
      <button type="button" onClick={() => setAsking(true)} disabled={disabled} aria-label={label} title={label}
        className={cn(h, 'px-3 shrink-0 rounded-lg border text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation disabled:opacity-50')}>
        {text}
      </button>
    )
  }
  return (
    <button type="button" onClick={() => setAsking(true)} disabled={disabled} aria-label={label} title={label}
      className={cn(h, big ? 'w-12' : 'w-11', 'flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation disabled:opacity-50')}>
      <Trash2 className="w-4 h-4" />
    </button>
  )
}

function SortableRow({ id, children }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }
  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-2 px-2 py-1.5 bg-background">
      <button type="button" {...attributes} {...listeners} aria-label="Drag to reorder"
        className="w-11 h-11 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-manipulation">
        <GripVertical className="w-4 h-4" />
      </button>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

/** Drag-reorder list (design rule 3). Calls onReorder(ids) after a drop. */
// `locked` (View access) shows the rows in order with no dragging.
export function SortableRows({ items, onReorder, renderItem, locked = false }) {
  const [order, setOrder] = useState(items)
  useEffect(() => setOrder(items), [items])
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
  )
  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const next = arrayMove(order, order.findIndex(i => i.id === active.id), order.findIndex(i => i.id === over.id))
    setOrder(next)
    onReorder(next.map(i => i.id))
  }
  if (locked) {
    return (
      <div className="rounded-xl border divide-y overflow-hidden">
        {order.map(item => <div key={item.id} className="px-2 py-1">{renderItem(item)}</div>)}
      </div>
    )
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={order.map(i => i.id)} strategy={verticalListSortingStrategy}>
        <div className="rounded-xl border divide-y overflow-hidden">
          {order.map(item => (
            <SortableRow key={item.id} id={item.id}>{renderItem(item)}</SortableRow>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}

export function Modal({ title, onClose, children, footer }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full sm:max-w-lg bg-background rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col max-h-[85vh]">
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0">
          <h2 className="text-sm font-semibold truncate">{title}</h2>
          <button type="button" onClick={onClose}
            className="h-12 min-w-[48px] px-3 rounded-lg text-sm text-muted-foreground hover:bg-muted touch-manipulation shrink-0">Close</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">{children}</div>
        {footer && <div className="px-4 py-3 border-t flex flex-wrap gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  )
}

/**
 * A labelled form row. Pass `group` when the row holds buttons (Segmented,
 * chips, colour swatches): a <label> forwards a tap on its text to the first
 * button inside it, which silently changes the setting.
 */
export function Field({ label, hint, children, group }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className="block" {...(group ? { role: 'group', 'aria-label': typeof label === 'string' ? label : undefined } : {})}>
      <span className="block text-xs font-medium text-muted-foreground mb-1">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground mt-1">{hint}</span>}
    </Tag>
  )
}

/**
 * Date as a styled button over an invisible date input (design rule 10).
 * `text` replaces the date shown (e.g. a week's name); `max` is the latest day.
 */
export function DateButton({ value, onChange, min, max, label = 'Date', placeholder = 'Pick a date', text, className, iconClassName = 'text-muted-foreground' }) {
  return (
    <span className={cn('relative inline-flex items-center gap-2 h-11 px-3 rounded-lg border bg-background text-sm touch-manipulation', className)}>
      <CalendarDays className={cn('w-4 h-4 shrink-0', iconClassName)} />
      <span className={cn('tabular-nums truncate', !value && !text && 'text-muted-foreground')}>{text ?? (value ? fmtDay(value, true) : placeholder)}</span>
      <input type="date" value={value || ''} min={min} max={max} aria-label={label} onClick={openPicker}
        onChange={e => e.target.value && onChange(e.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
    </span>
  )
}

export const inputCls ='h-11 w-full rounded-lg border bg-background px-3 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40'

export function ErrorNote({ error }) {
  if (!error) return null
  return <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error.message || String(error)}</p>
}

// ── Rules by week (migration 342) ─────────────────────────────
//
// A tip or pay rule changed from a week applies to that week and the weeks
// after it; earlier weeks keep the rule they had. The API (setRules() in
// services/rotaRules.js) takes from_week ('start' = every week, a day = its
// week, none = this week) and dry_run, and replies with the impact:
// { from_week, every_week, this_week, changes: [{ rule, subj, from, to,
// kept, filled?, none_from? }], replaces, past_weeks, wage_weeks,
// this_week_changes }. past_weeks are the weeks before this one; wage_weeks
// come only for a change that can move pay. A person's pay type, paid per,
// rate and own shift rates are one pay and change together (the API's
// RULE_GROUPS: one it isn't sent comes back filled: true), so the words put
// them as one pay with its unit, and each own rate in the unit the pay reads
// it in. none_from, on a source's pot change: the later week it feeds no pot
// from (the pot it goes back to is off from then). Removing a change
// (DELETE /rule-changes/:id) takes a dry run too, worded by removeText()
// from the first week each field moves (week, was, to), with off_pot, the
// pot that is off when a source is left in no pot, and left, the sources a
// pot's Off undo leaves as they are (changed since the switch-off). "This
// week" is the API's (GET /setup's this_week, or a staff row's): the
// browser's date stands in only until it has arrived.

const money = v => (v == null || v === '' ? null : '£' + Number(v).toFixed(2))
const ROUND_MODES = { nearest: 'nearest', up: 'always up', down: 'always down' }
const PAY_BASIS_WORDS = { week: 'per week', day: 'per day', shift: 'per shift' }
const POT_SHARED = { points: 'by points', manual: 'by hand', house: 'kept by the house' }
// Rules that change pay alone; the others change tip points or shares too.
const PAY_ONLY = new Set(['staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.pay_method',
  'staff.bank_amount', 'staff.shift_rate'])
// How a pot is paid out (cash or bank, to shares or to people) changes
// neither the shares nor what a week carries on (rotaCalc.js).
const PAYOUT = new Set(['pot.payout_method', 'pot.payout_to'])
// Rounding changes the shares paid, never what a week carries on: the
// carry is worked out from the exact shares (rotaCalc.js).
const ROUNDING = new Set(['tip_round_to', 'tip_round_mode'])

// A person's pay: pay type, paid per and rate (the field each is on a staff
// row), and their own rate for each shift (staff.shift_rate), read in the
// unit of the pay type. All four rules change together (RULE_GROUPS).
const PAY_FIELDS = { 'staff.pay_type': 'pay_type', 'staff.pay_basis': 'pay_basis', 'staff.default_rate': 'default_rate' }
const OWN_RATE = 'staff.shift_rate'
const inPayGroup = rule => rule in PAY_FIELDS || rule === OWN_RATE

/** Said when a source is left feeding no pot: its money is shared by nobody. */
export const NO_POT_TEXT = 'A source that feeds no pot shares its money with nobody until you tick it in a pot again.'

/** Pay with its unit: "£12.00 an hour", "£500.00 a week", "no rate". */
export function payText(p) {
  const amount = money(p?.default_rate)
  if (amount == null) return 'no rate'
  return p.pay_type === 'hourly' ? `${amount} an hour` : `${amount} a ${p.pay_basis || 'week'}`
}

/**
 * A person's pay type, paid per and rate in the week of `monday`, from a
 * staff row (GET .../staff): the latest of their changes by week from on or
 * before that Monday ('-infinity' = before every week), else the value set
 * up now (a field with no changes has it in every week).
 */
export function payIn(person, monday) {
  const out = {}
  for (const [rule, f] of Object.entries(PAY_FIELDS)) {
    out[f] = changeIn(person, c => c.rule === rule, monday, person?.[f])
  }
  return out
}

// The value of the latest of a person's changes that match, from on or
// before `monday`, else `now` (the value set up now).
function changeIn(person, match, monday, now) {
  let found = null
  for (const c of person?.changes ?? []) {
    if (!match(c)) continue
    const from = c.from_week === '-infinity' ? '' : String(c.from_week).slice(0, 10)
    if (from <= monday && (!found || from > found.from)) found = { from, value: c.value }
  }
  return found ? found.value : now
}

/** A person's own rate for a shift in the week of `monday`, as payIn(); null for none. */
export function ownRateIn(person, shiftId, monday) {
  return changeIn(person, c => c.rule === OWN_RATE && c.shift_id === shiftId, monday,
    person?.shift_rates?.[shiftId] ?? null)
}

/**
 * The shifts a person has an own rate for now or has own-rate changes of,
 * with any others given, in a steady order.
 */
function ownShifts(person, also = []) {
  return [...new Set([
    ...Object.keys(person?.shift_rates ?? {}),
    ...(person?.changes ?? []).filter(c => c.rule === OWN_RATE).map(c => c.shift_id),
    ...also,
  ])].filter(Boolean).sort()
}

/**
 * An own shift rate in the unit the pay reads it in (rotaCalc.js): an
 * hourly rate for hourly pay, an amount a shift for fixed pay by the shift;
 * fixed pay by the week or day doesn't use it.
 */
export function ownRateText(rate, pay) {
  const amount = money(rate)
  if (amount == null) return 'no own rate'
  if (pay?.pay_type === 'hourly') return `${amount} an hour`
  const basis = pay?.pay_basis || 'week'
  return basis === 'shift' ? `${amount} a shift` : `${amount}, not used with pay by the ${basis}`
}

/**
 * Look-ups that name a rule's subjects, from the lists the page has. With
 * person (a staff row with its changes), payAt(monday) gives their pay that
 * week as it is before a save, so impactText() words pay with its unit, and
 * person is kept for their own shift rates (ownRateIn()).
 */
export function ruleNames({ shifts = [], roles = [], pots = [], sources = [], person = null } = {}) {
  const by = list => new Map(list.map(x => [x.id, x]))
  const s = by(shifts), r = by(roles), p = by(pots), src = by(sources)
  return {
    person,
    payAt: person ? monday => payIn(person, monday) : null,
    shift:  id => s.get(id)?.name ?? 'A shift',
    ownRate: id => `Own rate for ${s.get(id)?.name ?? 'a shift'}`,
    role:   id => (id == null ? null : r.get(id)?.name ?? 'a role'),
    pot:    id => (id == null ? null : p.get(id)?.name ?? 'a tip pot'),
    source: id => {
      const x = src.get(id)
      return x ? `${x.name} (${x.venue_name})` : 'A service charge source'
    },
  }
}

/** What a rule change is of: "Tip rounding", "Dinner points", "Rate". */
export function ruleLabel(rule, subj = {}, names = ruleNames()) {
  switch (rule) {
    case 'tip_round_to':           return 'Tip rounding'
    case 'tip_round_mode':         return 'Rounding direction'
    case 'shift.points':           return `${names.shift(subj.shift_id)} points`
    case 'shift.start_time':       return `${names.shift(subj.shift_id)} start`
    case 'shift.end_time':         return `${names.shift(subj.shift_id)} end`
    case 'shift.active':           return names.shift(subj.shift_id)
    case 'role.points_multiplier': return `${names.role(subj.role_id)} multiplier`
    case 'staff.role_id':          return 'Role'
    case 'staff.pay_type':         return 'Pay type'
    case 'staff.pay_basis':        return 'Fixed pay'
    case 'staff.default_rate':     return 'Rate'
    case 'staff.pay_method':       return 'Paid by'
    case 'staff.bank_amount':      return 'Bank transfer each week'
    case 'staff.shift_rate':       return names.ownRate(subj.shift_id)
    case 'pot.distribution':       return `${names.pot(subj.pot_id)} shared`
    case 'pot.surcharges':         return `${names.pot(subj.pot_id)} fees`
    case 'pot.payout_method':      return `${names.pot(subj.pot_id)} paid in`
    case 'pot.payout_to':          return `${names.pot(subj.pot_id)} paid to`
    case 'pot.active':             return names.pot(subj.pot_id)
    case 'source.pot':             return `${names.source(subj.source_id)} tip pot`
    default:                       return rule
  }
}

/** A rule's value in words: "£0.50", "no rounding", "off the rota". */
export function ruleValue(rule, value, names = ruleNames()) {
  switch (rule) {
    case 'tip_round_to':           return value == null ? 'no rounding' : money(value)
    case 'tip_round_mode':         return ROUND_MODES[value] ?? String(value)
    case 'shift.points':           return `${Number(value)} pt${Number(value) === 1 ? '' : 's'}`
    case 'shift.start_time':
    case 'shift.end_time':         return hhmm(value)
    case 'shift.active':           return value ? 'on the rota' : 'off the rota'
    case 'role.points_multiplier': return `×${Number(value).toFixed(2)}`
    case 'staff.role_id':          return names.role(value) ?? 'no role'
    case 'staff.pay_type':         return value === 'hourly' ? 'hourly' : 'fixed'
    case 'staff.pay_basis':        return PAY_BASIS_WORDS[value] ?? String(value)
    case 'staff.default_rate':     return money(value) ?? 'no rate'
    case 'staff.pay_method':       return (PAY_METHODS.find(m => m.value === value)?.label ?? String(value)).toLowerCase()
    case 'staff.bank_amount':      return money(value) ?? 'none'
    case 'staff.shift_rate':       return money(value) ?? 'no own rate'
    case 'pot.distribution':       return POT_SHARED[value] ?? String(value)
    case 'pot.surcharges':         return value?.length ? value.map(s => `${s.name || 'Fee'} ${s.pct}%`).join(', ') : 'no fees'
    case 'pot.payout_method':      return value === 'bank' ? 'bank transfer' : 'cash'
    case 'pot.payout_to':          return value === 'people' ? 'specific people' : "each person's share"
    case 'pot.active':             return value ? 'on' : 'off'
    case 'source.pot':             return names.pot(value) ?? 'no pot'
    default:                       return JSON.stringify(value)
  }
}

const weeksText = n => `${n} week${n === 1 ? '' : 's'}`
// "w/c 5 Oct to w/c 23 Nov 2026": the year once when both weeks are in it.
const rangeText = (from, to) => {
  if (from === to) return wcText(from)
  const sameYear = String(from).slice(0, 4) === String(to).slice(0, 4)
  return `${sameYear ? `w/c ${shortWeek(from)}` : wcText(from)} to ${wcText(to)}`
}
// How many Mondays there are from one week to another, both included.
const mondaysIn = (from, to) => Math.round(
  (Date.parse(`${String(to).slice(0, 10)}T12:00:00Z`) - Date.parse(`${String(from).slice(0, 10)}T12:00:00Z`)) / (7 * 86400000)) + 1
// A venue's past weeks ({ from, to, weeks }): "w/c 19 Oct to w/c 30 Nov 2026"
// when they run on, else "between w/c 19 Oct and w/c 30 Nov 2026" (some
// week between has nothing the change moves). gap: they don't run on.
const spanOf = p => {
  const gap = p.from !== p.to && p.weeks < mondaysIn(p.from, p.to)
  if (!gap) return { gap, text: rangeText(p.from, p.to) }
  const sameYear = String(p.from).slice(0, 4) === String(p.to).slice(0, 4)
  return { gap, text: `between ${sameYear ? `w/c ${shortWeek(p.from)}` : wcText(p.from)} and ${wcText(p.to)}` }
}
/** "a, b and c". */
export const listText = items => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`)
// A venue's wage weeks, which need not follow on (a week typed into Cash
// Recon by hand, or one the change doesn't move, is left out): runs of
// three or more weeks in a row from when to when, shorter runs week by
// week, the year once when every week is in it, and how many weeks when a
// run was put as a range ("w/c 19 Oct to w/c 2 Nov, w/c 16 Nov and w/c 23
// Nov 2026, 5 weeks").
const wageWeeksText = mondays => {
  const weeks = [...new Set(mondays)].sort()
  const runs = []
  for (const w of weeks) {
    const run = runs[runs.length - 1]
    if (run && addYmd(run[run.length - 1], 7) === w) run.push(w)
    else runs.push([w])
  }
  const year = weeks.every(w => w.slice(0, 4) === weeks[0].slice(0, 4)) ? weeks[0].slice(0, 4) : null
  const day = w => (year ? `w/c ${shortWeek(w)}` : wcText(w))
  const parts = runs.flatMap(r => (r.length >= 3 ? [`${day(r[0])} to ${day(r[r.length - 1])}`] : r.map(day)))
  const text = listText(parts) + (year ? ` ${year}` : '')
  return runs.some(r => r.length >= 3) ? `${text}, ${weeksText(weeks.length)}` : text
}

/**
 * What a change from a week does, in words, from a dry run's impact:
 * { lines, head, sub, venues, notes }. lines: what each rule goes from and
 * to in the week picked (every week: what it becomes); a source going back
 * to a pot that is off from a later week feeds it only until then
 * (none_from: "Floor tips until w/c 21 Sep 2026, then no pot"). A change
 * whose week picked already has the new value only moves later changes
 * back: then a line for each later change it replaces that held another
 * value says what the weeks from it go from and to ("This week:" when that
 * is only this week). With the person known (names.payAt and names.person,
 * ruleNames({ person })), their pay type, paid per and rate are one line,
 * "Pay", with its unit, and each own shift rate whose words change at the
 * start (its amount, or the unit a new pay type reads it in) has a line,
 * "Own rate for Lunch: £11.00 an hour → £11.00 a shift": the pay and the own
 * rates change together, so every week from the start pays in one unit.
 * When the pay is moved back, each own rate gets a line for each later week
 * of replaced pay where it read otherwise. head and sub: which weeks already
 * on the rota change, by venue (venues when more than one), and this week
 * when it changes too; weeks that don't run on are "between" the first and
 * the last. notes: wages filled into Cash Recon (only for pay, as the API
 * gives wage_weeks: some of those past weeks, named by venue, with three or
 * more weeks in a row as a range), tip moves and taps, what the weeks carry
 * on, and the later changes it replaces (a person's pay replaced from a
 * week as one pay with its unit, and with it each own rate replaced that
 * week that read otherwise than it will: "Own rate for Lunch: £70.00 a
 * shift from w/c 21 Sep 2026 is removed; it is £11.00 an hour from w/c 14
 * Sep 2026."), and, when a source is left feeding no pot (to null, or
 * none_from), what that does (NO_POT_TEXT).
 */
export function impactText({ week, impact }, names) {
  const changes = impact.changes ?? []
  const replaces = impact.replaces ?? []
  const past = impact.past_weeks ?? []
  const every = week === 'start' || !!impact.every_week
  const from = impact.from_week ?? (week === 'start' ? null : week)
  const thisToo = impact.this_week_changes ? ', and this week too' : ''
  const field = x => x.rule + '|' + JSON.stringify(Object.entries(x.subj ?? {}).sort())
  const byWeek = (a, b) => String(a.week).localeCompare(String(b.week))
  // A person's pay, worded as one when the person is known.
  const payAt = names?.payAt ?? null
  const person = names?.person ?? null
  const isPay = x => !!payAt && x.rule in PAY_FIELDS
  const isOwn = x => !!payAt && x.rule === OWN_RATE

  // The week picked already has the new value, so the change moves later
  // changes back: each of them ({ week, old }) that held another value goes
  // to the new one from its week; one that reads as the week before it is
  // said by that week's line already.
  const movedBack = (label, later, to) => {
    const sorted = [...later].sort(byWeek)
    const moved = sorted.filter((r, i) => r.old !== to && !(i > 0 && sorted[i - 1].old === r.old))
    if (moved.length === 1 && moved[0].week === impact.this_week) return [`This week: ${label}: ${moved[0].old} → ${to}.`]
    return moved.map(r => `From ${wcText(r.week)}: ${label}: ${r.old} → ${to}.`)
  }
  const lineOf = (label, was, to, later) => {
    if (every) return [`Every week: ${label} becomes ${to}.`]
    if (was !== to) return [`From ${wcText(from)}: ${label}: ${was} → ${to}.`]
    return movedBack(label, later(), to)
  }

  // The pay replaced from each later week ({ week, rules, own: the own rate
  // changes replaced from it }), and the week the changes' from and to are
  // read at (setRules(): the start, else the week picked, else this week).
  const payWeeks = []
  for (const r of replaces.filter(x => isPay(x) || isOwn(x))) {
    let w = payWeeks.find(x => x.week === r.from_week)
    if (!w) payWeeks.push(w = { week: r.from_week, rules: new Set(), own: [] })
    if (isOwn(r)) w.own.push(r)
    else w.rules.add(r.rule)
  }
  payWeeks.sort(byWeek)
  const at = (every ? impact.from_week : from) ?? impact.this_week

  // The pay at the start, before and after: both from the pay the start week
  // has (a field with no change has its value in every week from it
  // already). Each own rate there ({ id, before, after, named }): the
  // person's (held now or with changes) and any the change names.
  const start = payAt ? payAt(at) : {}
  const was = { ...start }, now = { ...start }
  for (const p of changes.filter(isPay)) {
    was[PAY_FIELDS[p.rule]] = p.from
    now[PAY_FIELDS[p.rule]] = p.to
  }
  const own = new Map(changes.filter(isOwn).map(c => [c.subj?.shift_id, c]))
  const rates = payAt ? ownShifts(person, [...own.keys()]).map(id => {
    const c = own.get(id)
    const before = c ? c.from : ownRateIn(person, id, at)
    return { id, before, after: c ? c.to : before, named: !!c }
  }) : []
  // The pay reads the same at the start: the change moves later pay back.
  const back = payText(was) === payText(now)

  const lines = []
  let paySaid = false
  for (const c of changes) {
    if (isPay(c) || isOwn(c)) {
      if (paySaid) continue
      paySaid = true
      if (changes.some(isPay)) {
        lines.push(...lineOf('Pay', payText(was), payText(now),
          () => payWeeks.filter(w => w.rules.size).map(w => ({ week: w.week, old: payText(payAt(w.week)) }))))
      }
      for (const r of rates) {
        const label = names.ownRate(r.id)
        const a = ownRateText(r.before, was), b = ownRateText(r.after, now)
        if (every) {
          if (r.named || a !== b) lines.push(`Every week: ${label} becomes ${b}.`)
        } else if (a !== b) {
          lines.push(`From ${wcText(from)}: ${label}: ${a} → ${b}.`)
        } else if (back) {
          // Moved back: each later week of replaced pay where this own rate
          // read otherwise (its own change, or the unit that week's pay read it in).
          lines.push(...movedBack(label, payWeeks.map(w => ({
            week: w.week, old: ownRateText(ownRateIn(person, r.id, w.week), payAt(w.week)),
          })), b))
        }
      }
      continue
    }
    const label = ruleLabel(c.rule, c.subj, names)
    const value = v => ruleValue(c.rule, v, names)
    // A source going back to a pot that is off from a later week.
    const to = c.rule === 'source.pot' && c.to != null && c.none_from
      ? `${value(c.to)} until ${wcText(c.none_from)}, then no pot` : value(c.to)
    lines.push(...lineOf(label, value(c.from), to,
      () => replaces.filter(r => field(r) === field(c)).map(r => ({ week: r.from_week, old: value(r.value) }))))
  }

  const venueLine = p => {
    const span = spanOf(p)
    return `${p.venue_name}: ${weeksText(p.weeks)}${span.gap ? ' ' : ', '}${span.text}`
  }
  const pastText = verb => {
    if (past.length === 1) {
      const p = past[0]
      return `${verb} ${weeksText(p.weeks)} already on the rota at ${p.venue_name} (${spanOf(p).text})${thisToo}.`
    }
    if (past.length > 1) return `${verb} weeks already on the rota at ${past.length} venues${thisToo}:`
    return null
  }
  let head
  let sub = null
  if (week === 'start') {
    head = 'This changes every week, including weeks already paid.'
    sub = pastText('It changes')
  } else if (impact.every_week && from) {
    head = `Nothing is on the rota before ${wcText(from)}, so this applies to every week.`
    sub = pastText('It changes')
  } else {
    head = pastText('This changes')
      ?? (impact.this_week_changes ? 'No earlier week on the rota changes; this week does.' : 'No week already on the rota changes.')
  }
  const venues = past.length > 1 ? past.map(venueLine) : []

  const notes = []
  const wages = impact.wage_weeks ?? []
  if (wages.length) {
    // wage_weeks are weeks of past_weeks (the API names no other), so each
    // venue's name comes from there.
    const venueName = new Map(past.map(p => [p.venue_id, p.venue_name]))
    const byVenue = new Map()
    for (const w of wages) {
      if (!byVenue.has(w.venue_id)) byVenue.set(w.venue_id, [])
      byVenue.get(w.venue_id).push(String(w.week_start).slice(0, 10))
    }
    const parts = [...byVenue].map(([id, weeks]) => {
      const name = venueName.get(id)
      return name ? `${name} (${wageWeeksText(weeks)})` : wageWeeksText(weeks)
    })
    notes.push(`Wages already filled into Cash Recon keep their old figures for ${listText(parts)}. `
      + `To bring them up to date, tap Fill Cash Recon wages on the Rota page for ${wages.length === 1 ? 'that week' : 'each of those weeks'}.`)
  }
  const shares = changes.filter(c => !PAY_ONLY.has(c.rule) && !PAYOUT.has(c.rule))
  if (shares.length && past.length) notes.push('Tip moves and taps already made in those weeks may now be cut to 0.')
  if (past.length && shares.some(c => !ROUNDING.has(c.rule))) {
    notes.push('The tips those weeks carry into later weeks can change too.')
  }
  // A source left feeding no pot, from the start or from a later week.
  if (changes.some(c => c.rule === 'source.pot' && (c.to == null || c.none_from))) notes.push(NO_POT_TEXT)
  // The later changes it replaces, as the API lists them; a person's pay
  // replaced from a week is one pay, with the unit those weeks had, in week
  // order where the first of them is, each week with the own rates it
  // replaces there that read otherwise than they will from the start.
  const since = every ? ' in every week' : ` from ${wcText(from)}`
  let payNoted = false
  for (const r of replaces) {
    if (!isPay(r) && !isOwn(r)) {
      notes.push(`It replaces the change from ${wcText(r.from_week)} (${ruleLabel(r.rule, r.subj, names)}: ${ruleValue(r.rule, r.value, names)}).`)
      continue
    }
    if (payNoted) continue
    payNoted = true
    for (const w of payWeeks) {
      const had = payAt(w.week)
      const said = []
      if (w.rules.size) {
        said.push(w.rules.has('staff.pay_type')
          ? `It replaces the switch to ${had.pay_type === 'hourly' ? 'hourly' : 'fixed'} pay, ${payText(had)}, from ${wcText(w.week)}.`
          : `It replaces the change from ${wcText(w.week)} (Pay: ${payText(had)}).`)
      }
      for (const o of w.own) {
        const after = rates.find(x => x.id === o.subj?.shift_id)?.after ?? null
        const old = ownRateText(o.value, had), then = ownRateText(after, now)
        if (old === then) continue
        const label = names.ownRate(o.subj?.shift_id)
        said.push((o.value == null
          ? `${label}, taken off from ${wcText(w.week)}: that change is removed; `
          : `${label}: ${old} from ${wcText(w.week)} is removed; `)
          + (after == null ? `there is none${since}.` : `it is ${then}${since}.`))
      }
      if (said.length) notes.push(said.join(' '))
    }
  }
  return { lines, head, sub, venues, notes }
}

// A rule's field: its rule and subject, from a row's columns or a change's subj.
const keyOf = (rule, s = {}) => rule + '|' + [s.shift_id, s.role_id, s.staff_id, s.pot_id, s.source_id].map(x => x ?? '').join(':')
const fieldKey = c => keyOf(c.rule, c)
const ymd = w => (w === '-infinity' ? '' : String(w).slice(0, 10))

// Lines for a value over stretches of weeks: weeks are the Mondays it can
// change on (the first the change's), before(w) / after(w) its words in a
// week; stretches in a row that read the same are one, and only those whose
// words change get a line ("w/c 21 Sep to w/c 5 Oct 2026: Pay: a → b.", the
// last "From w/c 12 Oct 2026: ...").
function stretchLines(label, weeks, before, after) {
  const runs = []
  for (const w of weeks) {
    const a = before(w), b = after(w)
    const run = runs[runs.length - 1]
    if (run && run.a === a && run.b === b) continue
    runs.push({ week: w, a, b })
  }
  return runs.flatMap((r, i) => {
    if (r.a === r.b) return []
    const next = runs[i + 1]
    return [`${next ? rangeText(r.week, addYmd(next.week, -7)) : `From ${wcText(r.week)}`}: ${label}: ${r.a} → ${r.b}.`]
  })
}

/**
 * What removing a change does, in words, from the dry run of DELETE
 * /rule-changes/:id (removeRuleChange(): { rule, subj, value, from_week,
 * this_week, removed: [{ id, rule, subj, value, before }], changes: [{ rule,
 * subj, week, was, to, now, none_from?, off_pot? }], left: [{ source_id,
 * text }], blocked, past_weeks, wage_weeks, this_week_changes }), as
 * impactText() words a change: { blocked, what, lines, left, head, sub,
 * venues, notes }. A removed row's id is null where the field has no row
 * of its own in that week (a source a pot's Off undo puts back whose move
 * into the pot the switch-off deleted), and the same id can come twice.
 * blocked: the API's words when the Remove would move no week (a source's
 * no-pot row while the pot it fed is still off); the rest is then empty and
 * the confirm offers no Yes.
 * what: the rows it takes, when more than one, in a steady order: a
 * person's pay changes as one ("Their pay changes as one, so this removes
 * the whole pay change from w/c 21 Sep 2026: pay type, paid per, rate and
 * own rate for Lunch."), and a pot's switch-off goes with the sources it
 * changed, which go back as they were before it (every source.pot row
 * removed with the Off row, whatever its value in that week).
 * lines, for a person's pay (names.person): the pay, and each own rate,
 * over the stretches of weeks from the change on, read from their changes
 * without the ones removed, so a later change left in place shows how it
 * reads after ("From w/c 12 Oct 2026: Pay: £600.00 a week → £600.00 an
 * hour." for a later rate the removal leaves in the earlier unit). For any
 * other rule, one line from the first week the change moves (week), what
 * that week goes from and to (was, to), up to the next change of the same
 * rule that the Remove keeps in rows (the list's: not one removed, nor one
 * naming a pot the Remove switches off in that week, which the undo takes
 * out, nor one that would hold the same value). A source left feeding no
 * pot names the pot that is off (off_pot): "Kitchen → no pot (Floor tips is
 * off from then)", or "Kitchen → Floor tips until w/c 12 Oct 2026, then no
 * pot (Floor tips is off from then)" when that is a later week (none_from).
 * A line can't show a later row a pot's Off undo puts back that the list
 * no longer has (the switch-off deleted it): it shows that source's first
 * stretch only.
 * left: the API's words for each source a pot's Off undo leaves as it is
 * ("App tips (Ware) was changed after the switch-off, so it stays as it
 * is."), in its order.
 * head, sub, venues and notes as impactText().
 */
export function removeText(reply, names, rows = []) {
  if (reply.blocked) return { blocked: reply.blocked, what: null, lines: [], left: [], head: null, sub: null, venues: [], notes: [] }
  const t = impactText({ week: reply.from_week, impact: { ...reply, replaces: [] } }, names)
  const from = ymd(reply.from_week)
  const changes = reply.changes ?? []
  const removed = reply.removed ?? []
  // The list's rows it takes (a removed row with no row of its own has no id).
  const gone = new Set(removed.filter(r => r.id != null).map(r => r.id))
  const person = names?.payAt ? names.person : null
  const pay = !!person && changes.some(c => inPayGroup(c.rule))
  const lines = []

  if (pay) {
    // The person as they are after it: their changes without the rows removed.
    const after = { ...person, changes: (person.changes ?? []).filter(c => !gone.has(c.id)) }
    const weeks = [...new Set([from, ...(person.changes ?? [])
      .filter(c => inPayGroup(c.rule) && !gone.has(c.id) && ymd(c.from_week) > from)
      .map(c => ymd(c.from_week))])].sort()
    lines.push(...stretchLines('Pay', weeks, w => payText(payIn(person, w)), w => payText(payIn(after, w))))
    for (const id of ownShifts(person)) {
      lines.push(...stretchLines(names.ownRate(id), weeks,
        w => ownRateText(ownRateIn(person, id, w), payIn(person, w)),
        w => ownRateText(ownRateIn(after, id, w), payIn(after, w))))
    }
    if (!lines.length) lines.push(`The pay reads the same in every week from ${wcText(from)} without it.`)
  }

  // A pot's On and Off rows in the list that the Remove keeps.
  const potRows = potId => rows.filter(r => r.rule === 'pot.active' && r.pot_id === potId && !gone.has(r.id))
  // A pot whose On this Remove takes away is off again in some weeks: a
  // source's row naming it from such a week goes with the undo (the value
  // before it carries on), so it is no later change a line runs up to.
  const undonePot = reply.rule === 'pot.active' && reply.value === true ? reply.subj?.pot_id ?? null : null
  const undoneHere = r => r.rule === 'source.pot' && undonePot != null && r.value === undonePot
    && rowValueIn(potRows(undonePot), ymd(r.from_week)) === false
  let noPot = false

  // The API's order (rule by rule), each rule's lines by what they name.
  const ruleOrder = [...new Set(changes.map(c => c.rule))]
  const ordered = [...changes].sort((a, b) => ruleOrder.indexOf(a.rule) - ruleOrder.indexOf(b.rule)
    || ruleLabel(a.rule, a.subj, names).localeCompare(ruleLabel(b.rule, b.subj, names)))
  for (const c of ordered) {
    if (pay && inPayGroup(c.rule)) continue
    const label = ruleLabel(c.rule, c.subj, names)
    const value = v => ruleValue(c.rule, v, names)
    const week = ymd(c.week ?? reply.from_week)
    const was = 'was' in c ? c.was : c.from
    const source = c.rule === 'source.pot'
    // The field's rows in the list that the Remove keeps, and the first of
    // them after week w whose value isn't v: the change a line runs up to.
    const field = rows.filter(r => fieldKey(r) === keyOf(c.rule, c.subj))
    const kept = field.filter(r => !gone.has(r.id) && !undoneHere(r))
    const nextAfter = (w, v) => kept.filter(r => ymd(r.from_week) > w && !sameRef(r.value, v)).map(r => ymd(r.from_week)).sort()[0] ?? null
    const until = (w, v) => {
      const next = nextAfter(w, v)
      return next ? `, until the change from ${wcText(next)}` : ''
    }
    // A source back in a pot until a later week, then in no pot: the week
    // (none_from), or the first week that pot is off after the Remove when
    // no change of the source comes first (a source put back by undoing a
    // switch-off, into a pot switched off again later), and the pot that is
    // off then (off_pot).
    let none = source && c.none_from && ymd(c.none_from) > week ? ymd(c.none_from) : null
    let offPot = c.off_pot ?? null
    if (source && !none && c.to != null) {
      const off = potRows(c.to).filter(r => r.value === false && ymd(r.from_week) > week).map(r => ymd(r.from_week)).sort()[0]
      const next = nextAfter(week, c.to)
      if (off && (!next || off < next)) { none = off; offPot = c.to }
    }
    const offText = source && offPot != null ? ` (${names.pot(offPot)} is off from then)` : ''
    if (!none) {
      if (value(was) === value(c.to)) continue
      // In no pot from the week itself: the pot that is off, when it isn't
      // the one the line goes from.
      const off = source && c.to == null && !sameRef(offPot, was) ? offText : ''
      if (source && c.to == null) noPot = true
      lines.push(`From ${wcText(week)}: ${label}: ${value(was)} → ${value(c.to)}${off}${until(week, c.to)}.`)
      continue
    }
    noPot = true
    // The same pot in the week itself: only the later week moves.
    if (value(was) === value(c.to)) {
      lines.push(`From ${wcText(none)}: ${label}: ${value(c.to)} → no pot${offText}${until(none, null)}.`)
      continue
    }
    // A change kept between the two ends the first stretch, and the later
    // week has a line of its own.
    const mid = nextAfter(week, c.to)
    if (!mid || mid >= none) {
      lines.push(`From ${wcText(week)}: ${label}: ${value(was)} → ${value(c.to)} until ${wcText(none)}, then no pot${offText}${until(none, null)}.`)
      continue
    }
    lines.push(`From ${wcText(week)}: ${label}: ${value(was)} → ${value(c.to)}${until(week, c.to)}.`)
    const before = rowValueIn(field, none)
    if (before !== undefined) lines.push(`From ${wcText(none)}: ${label}: ${value(before)} → no pot${offText}${until(none, null)}.`)
  }
  // A source left in no pot: what that does (impactText() says it for a
  // change it can see, none_from or no pot).
  const notes = noPot && !t.notes.includes(NO_POT_TEXT) ? [...t.notes, NO_POT_TEXT] : t.notes

  const left = (reply.left ?? []).map(l => l.text)
  return { ...t, blocked: null, what: whatRemoved(reply, removed, names), lines, left, notes }
}

// Two rule values are the same (ids, numbers, flags, null).
const sameRef = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// A field's value in the week of `monday` from its rows in a list (the
// latest from on or before it; '-infinity' is before every week), else
// undefined when no row reaches it.
function rowValueIn(field, monday) {
  let found = null
  for (const r of field) if (ymd(r.from_week) <= monday && (!found || ymd(r.from_week) > ymd(found.from_week))) found = r
  return found ? found.value : undefined
}

// A person's pay parts in the order they are set: pay type, paid per, rate,
// then own rates by shift name.
const PAY_PART = { 'staff.pay_type': [0, 'pay type'], 'staff.pay_basis': [1, 'paid per'], 'staff.default_rate': [2, 'rate'] }

// The rows a Remove takes, when more than one, in words (removeText()'s what).
function whatRemoved(reply, removed, names) {
  if (removed.length < 2) return null
  const week = wcText(reply.from_week)
  if (removed.some(r => inPayGroup(r.rule))) {
    const parts = removed.map(r => {
      const [rank, word] = PAY_PART[r.rule] ?? [3, ruleLabel(r.rule, r.subj, names).replace(/^Own rate/, 'own rate')]
      return { rank, word }
    }).sort((a, b) => a.rank - b.rank || a.word.localeCompare(b.word))
    return `Their pay changes as one, so this removes the whole pay change from ${week}: ${listText(parts.map(p => p.word))}.`
  }
  // A pot's switch-off changed its sources: each goes back as it was before
  // it (a source left in no pot that week, or one whose move into the pot
  // the switch-off took away, from that week or a later one).
  const off = removed.find(r => r.rule === 'pot.active' && r.value === false)
  const back = removed.filter(r => r.rule === 'source.pot')
  if (off && back.length && back.length === removed.length - 1) {
    const pot = names.pot(off.subj?.pot_id)
    const sources = back.map(r => names.source(r.subj?.source_id)).sort((a, b) => a.localeCompare(b))
    return `Switching ${pot} off from ${week} also took ${listText(sources)} out of it, `
      + `so this puts ${sources.length === 1 ? 'that source' : 'those sources'} back as well.`
  }
  return `This removes the changes from ${week}: ${listText(removed.map(r => ruleLabel(r.rule, r.subj, names)))}.`
}

/**
 * Brings a panel that has just opened (or grown) into view in its scrolling
 * box: first its top, then its button row, so on a short screen the buttons
 * show even when the panel is taller than the box (the words above them
 * scroll back into view with the box). Returns [panelRef, buttonsRef].
 */
export function useIntoView(key) {
  const panel = useRef(null)
  const buttons = useRef(null)
  useEffect(() => {
    if (!key) return
    panel.current?.scrollIntoView?.({ block: 'nearest' })
    buttons.current?.scrollIntoView?.({ block: 'nearest' })
  }, [key])
  return [panel, buttons]
}

/**
 * The week a rule change applies from: this week (the default), last week,
 * or any earlier week picked (a day snaps to its Monday). value is a Monday
 * "YYYY-MM-DD", or null for this week; there are no later weeks. thisWeek
 * is the API's this week (the browser's until it arrives). every: the
 * change is for every week (asked for, or the API turned the week picked
 * into every week as nothing is on the rota before it), so no week shows as
 * picked and the hint is everyHint. hint may be a function of the week shown.
 */
export function FromWeekField({
  value, onChange, label = 'Applies from', hint, thisWeek, every = false,
  everyHint = 'Saving for every week, so earlier weeks change too.',
}) {
  const now = thisWeek || thisMonday()
  const last = addYmd(now, -7)
  const week = value && value < now ? value : now
  const on = w => !every && week === w
  const picked = !every && week !== now && week !== last
  const chip = pressed => cn('h-12 px-3 rounded-lg border text-sm touch-manipulation',
    pressed ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')
  const hintText = every
    ? everyHint
    : typeof hint === 'function' ? hint(week) : hint ?? `Weeks before ${wcText(week)} keep the rule they had.`
  return (
    <Field group label={label} hint={hintText}>
      <div className="flex flex-wrap items-center gap-2" data-testid="from-week">
        <button type="button" aria-pressed={on(now)} onClick={() => onChange(null)} className={chip(on(now))}>
          This week (w/c {shortWeek(now)})
        </button>
        <button type="button" aria-pressed={on(last)} onClick={() => onChange(last)} className={chip(on(last))}>
          Last week (w/c {shortWeek(last)})
        </button>
        {/* Any day of this week can be tapped: it snaps to this week. */}
        <DateButton value={picked ? week : ''} max={addYmd(now, 6)} label="Pick a week"
          text={picked ? wcText(week) : 'Pick a week'}
          onChange={d => { const m = mondayOf(d); onChange(m >= now ? null : m) }}
          className={chip(picked)} iconClassName={picked ? 'text-primary-foreground' : 'text-muted-foreground'} />
      </div>
    </Field>
  )
}

// A dry run that reaches weeks already on the rota or wage lists, or
// replaces a later change, is said before saving.
const reaches = impact => !!(impact?.past_weeks?.length || impact?.wage_weeks?.length || impact?.replaces?.length)

/**
 * Saving rules from a week. send(dated) makes the request with dated (
 * { from_week?, dry_run? }) added to its body or query, and returns the
 * reply. save(week): this week (or none) saves at once; an earlier week is
 * first a dry run, and waits for confirm() when it reaches weeks already
 * on the rota. saveEveryWeek() always asks first. The confirm saves what
 * was checked. done is { week, reply } after a save; onSaved(reply) too.
 * thisWeek: the API's this week (the browser's until it arrives), also
 * given back as rs.thisWeek. rs.asksEvery: the confirm open is for every
 * week (Save for every week, or a week the API turned into every week).
 */
export function useRuleSave(send, { onSaved, thisWeek } = {}) {
  const [asking, setAsking] = useState(null) // { week, impact, send }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)
  const now = thisWeek || thisMonday()

  async function run(fn) {
    setBusy(true)
    setError(null)
    try {
      return await fn()
    } catch (err) {
      setError(err)
      return undefined
    } finally {
      setBusy(false)
    }
  }
  async function commit(fn, week) {
    const reply = await fn(week === 'start' ? { from_week: 'start' } : week ? { from_week: week } : {})
    setAsking(null)
    setDone({ week, reply })
    onSaved?.(reply)
    return reply
  }
  function save(week) {
    const fn = send
    setAsking(null)
    setDone(null)
    return run(async () => {
      if (!week || week >= now) return commit(fn, null)
      const impact = await fn({ from_week: week, dry_run: true })
      if (reaches(impact)) { setAsking({ week, impact, send: fn }); return undefined }
      return commit(fn, week)
    })
  }
  function saveEveryWeek() {
    const fn = send
    setAsking(null)
    setDone(null)
    return run(async () => {
      const impact = await fn({ from_week: 'start', dry_run: true })
      setAsking({ week: 'start', impact, send: fn })
    })
  }
  return {
    save, saveEveryWeek, asking, busy, error, done, thisWeek: now,
    asksEvery: !!asking && (asking.week === 'start' || !!asking.impact?.every_week),
    confirm: () => asking && run(() => commit(asking.send, asking.week)),
    cancel:  () => setAsking(null),
  }
}

/**
 * The words of a dry run's impact (impactText()), as the confirms show them.
 * No scroll box of their own: they sit in an editor's scrolling body, which
 * a swipe over them scrolls. skip: a note said already above them.
 */
function ImpactWords({ week, impact, names, skip = null }) {
  const t = impactText({ week, impact }, names)
  if (skip) t.notes = t.notes.filter(n => n !== skip)
  return (
    <div className="space-y-1.5 text-xs text-amber-900">
      {t.lines.map(l => <p key={l} className="font-medium">{l}</p>)}
      <p className="font-medium">{t.head}</p>
      {t.sub && <p>{t.sub}</p>}
      {t.venues.length > 0 && (
        <ul className="list-disc pl-5 space-y-0.5">{t.venues.map(v => <li key={v}>{v}</li>)}</ul>
      )}
      {t.notes.map(n => <p key={n}>{n}</p>)}
    </div>
  )
}

/**
 * The amber "this changes weeks already on the rota" confirm of
 * useRuleSave(). It goes in the editor's scrolling body (not a modal's
 * footer, which doesn't scroll), and comes into view when it opens, its
 * buttons too.
 */
export function RuleSaveConfirm({ rs, names, yesFrom = 'Yes, change from', yesEvery = 'Yes, change every week' }) {
  const [ref, buttonsRef] = useIntoView(rs.asking)
  if (!rs.asking) return null
  const { week, impact } = rs.asking
  return (
    <div ref={ref} className="w-full rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="rule-confirm">
      <ImpactWords week={week} impact={impact} names={names} />
      <div ref={buttonsRef} className="flex flex-wrap gap-2">
        <button type="button" onClick={rs.confirm} disabled={rs.busy}
          className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
          {rs.busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {rs.asksEvery ? yesEvery : `${yesFrom} ${shortWeek(week)}`}
        </button>
        <button type="button" onClick={rs.cancel} disabled={rs.busy}
          className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Cancel</button>
      </div>
    </div>
  )
}

/**
 * An editor's week field with its confirm under it: FromWeekField (when
 * show), which cancels an open confirm when the week changes and shows no
 * week picked while a save for every week is asked (Save for every week, or
 * a week the API turned into every week), then RuleSaveConfirm. Put it in
 * the scrolling body; the Save buttons stay in the footer.
 */
export function RuleWeekField({ rs, value, onChange, show = true, names, ...field }) {
  return (
    <>
      {show && (
        <FromWeekField {...field} value={value} thisWeek={rs.thisWeek} every={rs.asksEvery}
          onChange={w => { onChange(w); rs.cancel() }} />
      )}
      <RuleSaveConfirm rs={rs} names={names} />
    </>
  )
}

/**
 * An editor's Save buttons for rules by week. With `dated` (a rule field
 * changed): "Save from 7 Dec" (the week picked; null = this week) and
 * "Save for every week"; else a plain Save. While useRuleSave() asks, they
 * wait for its confirm (RuleWeekField / RuleSaveConfirm in the body), and
 * while it asks for every week only "Save for every week" shows. quiet:
 * something else in the body has the main button (a delete panel), so Save
 * is drawn plain.
 */
export function RuleSaveButtons({ rs, week, dated, disabled, label = 'Save', grow = true, quiet = false }) {
  const from = week || rs.thisWeek
  const off = disabled || rs.busy || !!rs.asking
  const every = dated && rs.asksEvery
  return (
    <>
      <button type="button" onClick={() => rs.save(dated ? week : null)} disabled={off}
        className={cn(grow && 'flex-1', 'h-12 px-4 rounded-lg text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center justify-center gap-1.5',
          quiet ? 'border bg-background text-muted-foreground' : 'bg-primary text-primary-foreground')}>
        {rs.busy && <Loader2 className="w-4 h-4 animate-spin" />}{' '}
        {every ? `${label} for every week` : dated ? `${label} from ${shortWeek(from)}` : label}
      </button>
      {dated && !every && (
        <button type="button" onClick={() => rs.saveEveryWeek()} disabled={off}
          className="h-12 px-3 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
          {label} for every week
        </button>
      )}
    </>
  )
}

/** The note under a save that found nothing on the rota before its week. */
export function RuleSavedNote({ rs }) {
  const r = rs.done?.reply
  if (!r) return null
  const text = rs.done.week === 'start'
    ? 'Saved for every week.'
    : r.every_week && r.from_week
      ? `Saved. Nothing is on the rota before ${wcText(r.from_week)}, so this applies to every week.`
      : r.from_week ? `Saved from ${wcText(r.from_week)}.` : 'Saved.'
  return <span className="text-xs text-green-700">{text}</span>
}

/** The bin in an editor's footer that opens its RuleDelete panel. */
export function DeleteButton({ label, onClick, disabled }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
      className="h-12 w-12 shrink-0 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation disabled:opacity-50">
      <Trash2 className="w-4 h-4" />
    </button>
  )
}

/**
 * Delete for something rules by week name (a shift, a tip pot), as a panel
 * in the editor's scrolling body (DeleteButton in the footer opens it). The
 * API deletes it when nothing used it, else switches it off from the week
 * picked, so earlier weeks keep it. The panel asks the API which (a dry
 * run, again when the week changes) and says so before anything is done.
 * words(reply) gives its words for the dry run's reply ({ action, used,
 * already_off, off_from, changes, ... }; a pot's delete has changes too,
 * the sources it gives back):
 *   delete     never used: it is deleted
 *   switchOff  used (reply.used says how: 'rota' for a shift, 'money' or
 *              'source' for a pot), and the switch-off changes something
 *              from the week picked (reply.changes: its On, a pot's
 *              sources): it goes off from then
 *   already    used, and nothing to do from the week picked; the panel adds
 *              since when it is off (off_from: an earlier week picked moves
 *              the switch-off back to it), or that it is off in every week
 *   yesFrom, yesEvery  the Yes button's words, when not the switch-off's
 * The amber impact words show only for a week before this one, so anything
 * the words must say for this week too (a pot's sources) goes in words().
 * A switch-off the API refuses from the week picked (reply.blocked, a pot
 * with shares typed by hand in a week it would take money out of) shows
 * the API's words in place of Yes, with the week field kept: the words name
 * the week after the latest one typed ("Switch it off from w/c 30 Nov 2026
 * or later"), which the field can pick, or, when shares were typed this
 * week, say to clear them on the Rota page first (no week can be picked
 * then). The same refusal on the write (422) shows under the buttons. send(dated) makes the DELETE with from_week / dry_run in its
 * query; onDone() after it, onCancel() to close the panel.
 */
export function RuleDelete({ words, send, onDone, onCancel, thisWeek, names }) {
  const now = thisWeek || thisMonday()
  const [week, setWeek] = useState(null) // null = this week
  const [check, setCheck] = useState(null) // { week, reply } of the last dry run
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const reply = check && check.week === week ? check.reply : null
  // The panel, then its buttons, come into view when it opens and when an
  // answer arrives (it may have grown past the bottom of the body).
  const [ref, buttonsRef] = useIntoView(reply ?? 'open')

  // The dry run for the week shown (send is a new function each render, so
  // only the week starts one).
  useEffect(() => {
    let live = true
    setError(null)
    send({ dry_run: true, ...(week ? { from_week: week } : {}) })
      .then(r => { if (live) setCheck({ week, reply: r }) })
      .catch(err => { if (live) setError(err) })
    return () => { live = false }
  }, [week]) // eslint-disable-line react-hooks/exhaustive-deps

  async function go() {
    setBusy(true)
    setError(null)
    try {
      await send(reply?.action === 'switch_off' && week ? { from_week: week } : {})
      onDone?.()
    } catch (err) {
      setError(err)
    } finally {
      setBusy(false)
    }
  }

  // The layout follows the last answer while the next week is checked; Yes
  // waits for the answer for the week shown.
  const known = reply ?? check?.reply ?? null
  const w = known ? words(known) : {}
  const switchOff = known?.action === 'switch_off'
  // A switch-off that changes something from the week picked.
  const planned = switchOff && (known.changes?.length ?? 0) > 0
  // Nothing to do from the week picked: off since a week (an earlier one can
  // still be picked), or in every week.
  const offSince = switchOff && !planned && known.already_off !== false ? known.off_from ?? null : null
  const nothing = switchOff && !planned && !offSince
  const every = !!reply?.every_week
  const from = reply?.from_week ?? week ?? now
  // Refused from the week picked: the API says why, and no Yes is offered.
  const blocked = switchOff ? known.blocked ?? null : null
  const yes = !known || blocked || !(known.action === 'delete' || planned) ? null
    : known.action === 'delete' ? 'Yes, delete'
      : every ? w.yesEvery ?? 'Yes, switch off for every week'
        : `${w.yesFrom ?? 'Yes, switch off from'} ${shortWeek(from)}`

  return (
    <div ref={ref} className="w-full rounded-lg border border-red-200 bg-red-50 p-3 space-y-3" data-testid="rule-delete">
      {!known && !error && (
        <p className="text-xs text-red-900 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking what this would change.
        </p>
      )}
      {known?.action === 'delete' && <p className="text-xs text-red-900">{w.delete}</p>}
      {planned && <p className="text-xs text-red-900">{w.switchOff}</p>}
      {offSince && (
        <p className="text-xs text-red-900">
          {w.already} It has been off since {wcText(offSince)}. To switch it off from an earlier week, pick that week.
        </p>
      )}
      {nothing && <p className="text-xs text-red-900">{w.already} It is off in every week already.</p>}
      {switchOff && !nothing && (
        <FromWeekField value={week} onChange={setWeek} label="Switch off from" thisWeek={now} every={every}
          everyHint={`Nothing is on the rota before ${wcText(from)}, so it goes off in every week.`}
          hint={d => (offSince && d >= offSince ? `It is off from ${wcText(offSince)} already.` : `Weeks before ${wcText(d)} keep it.`)} />
      )}
      {planned && !blocked && week && reply && reaches(reply) && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
          {/* words() says what a source left in no pot does already. */}
          <ImpactWords week={week} impact={reply} names={names} skip={NO_POT_TEXT} />
        </div>
      )}
      {/* The refusal sits with the buttons, so it comes into view with them. */}
      <div ref={buttonsRef} className="space-y-2">
        {blocked && <p className="text-xs font-medium text-red-900" data-testid="rule-delete-blocked">{blocked}</p>}
        <div className="flex flex-wrap gap-2">
          {yes && (
            <button type="button" onClick={go} disabled={busy || !reply}
              className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
              {(busy || !reply) && <Loader2 className="w-4 h-4 animate-spin" />} {yes}
            </button>
          )}
          <button type="button" onClick={onCancel} disabled={busy}
            className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
            {switchOff && !planned ? 'Close' : 'Cancel'}
          </button>
        </div>
      </div>
      <ErrorNote error={error} />
    </div>
  )
}

/** The query string of a rules-by-week DELETE. */
export function datedQuery(dated) {
  const q = new URLSearchParams()
  if (dated.from_week) q.set('from_week', dated.from_week)
  if (dated.dry_run) q.set('dry_run', 'true')
  const s = q.toString()
  return s ? `?${s}` : ''
}

/**
 * The list's entries, in its order: each change on its own, except a
 * person's pay, whose changes from one week (pay type, paid per, rate, own
 * rates) are one entry, removed as one.
 */
function changeEntries(rows) {
  const out = []
  const pay = new Map()
  for (const c of rows) {
    if (!inPayGroup(c.rule)) { out.push({ key: c.id, rows: [c] }); continue }
    const k = `pay|${c.staff_id}|${ymd(c.from_week)}`
    if (!pay.has(k)) { const e = { key: k, pay: true, rows: [] }; pay.set(k, e); out.push(e) }
    pay.get(k).rows.push(c)
  }
  return out
}

/**
 * An entry's words, one line each. A week's pay (with the person known): the
 * pay before and from it with their units, and each own rate whose words
 * change ("Pay: £10.00 an hour → £500.00 a week", "Own rate for Lunch:
 * £11.00 an hour → £70.00 a shift"); any other change, its value before and
 * from then.
 */
function entryWords(e, names) {
  const one = c => `${ruleLabel(c.rule, c, names)}: ${ruleValue(c.rule, c.before, names)} → ${ruleValue(c.rule, c.value, names)}`
  if (!e.pay || !names?.payAt) return e.rows.map(one)
  const person = names.person
  const week = ymd(e.rows[0].from_week)
  const prev = addYmd(week, -7)
  const a = names.payAt(prev), b = names.payAt(week)
  const out = []
  if (payText(a) !== payText(b)) out.push(`Pay: ${payText(a)} → ${payText(b)}`)
  for (const id of ownShifts(person)) {
    const x = ownRateText(ownRateIn(person, id, prev), a), y = ownRateText(ownRateIn(person, id, week), b)
    if (x !== y) out.push(`${names.ownRate(id)}: ${x} → ${y}`)
  }
  return out.length ? out : [`Pay stays ${payText(b)}`]
}

/**
 * Remove's confirm, under its entry: it asks the API first (DELETE
 * /rule-changes/:id with dry_run) and says what removing does
 * (removeText()), then Yes, remove does it: what goes back, then each
 * source a pot's Off undo leaves as it is (left). A Remove that would move no
 * week (reply.blocked: a source's no-pot row while the pot it fed is still
 * off) shows the API's words in place of Yes, with only Close. It comes
 * into view when it opens and when the answer arrives, its buttons too.
 */
function RemoveConfirm({ entry, rows, names, onDone, onCancel }) {
  const api = useApi()
  const id = entry.rows[0].id
  const [reply, setReply] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [ref, buttonsRef] = useIntoView(reply ?? 'open')

  useEffect(() => {
    let live = true
    setReply(null)
    setError(null)
    api.delete(`/rota/rule-changes/${id}?dry_run=true`)
      .then(r => { if (live) setReply(r) })
      .catch(err => { if (live) setError(err) })
    return () => { live = false }
  }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  async function yes() {
    setBusy(true)
    setError(null)
    try {
      onDone(await api.delete(`/rota/rule-changes/${id}`))
    } catch (err) {
      setError(err)
      setBusy(false)
    }
  }

  const t = reply ? removeText(reply, names, rows) : null
  return (
    <div ref={ref} className="basis-full rounded-lg border border-red-200 bg-red-50 p-3 space-y-2" data-testid="rule-remove">
      {!reply && !error && (
        <p className="text-xs text-red-900 flex items-center gap-1.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin" /> Checking what this would change.
        </p>
      )}
      {t && !t.blocked && (
        <div className="space-y-1.5 text-xs text-red-900">
          {t.what && <p>{t.what}</p>}
          {t.lines.map(l => <p key={l} className="font-medium">{l}</p>)}
          {t.left.map(l => <p key={l} data-testid="rule-remove-left">{l}</p>)}
          <p className="font-medium">{t.head}</p>
          {t.sub && <p>{t.sub}</p>}
          {t.venues.length > 0 && (
            <ul className="list-disc pl-5 space-y-0.5">{t.venues.map(v => <li key={v}>{v}</li>)}</ul>
          )}
          {t.notes.map(n => <p key={n}>{n}</p>)}
        </div>
      )}
      {/* The refusal sits with the buttons, so it comes into view with them. */}
      <div ref={buttonsRef} className="space-y-2">
        {t?.blocked && <p className="text-xs font-medium text-red-900" data-testid="rule-remove-blocked">{t.blocked}</p>}
        <div className="flex flex-wrap gap-2">
          {reply && !t.blocked && (
            <button type="button" onClick={yes} disabled={busy}
              className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
              {busy && <Loader2 className="w-4 h-4 animate-spin" />} Yes, remove
            </button>
          )}
          <button type="button" onClick={onCancel} disabled={busy}
            className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
            {t?.blocked ? 'Close' : 'Cancel'}
          </button>
        </div>
      </div>
      <ErrorNote error={error} />
    </div>
  )
}

/**
 * Rule changes by week, latest week first, each with Remove: the weeks it
 * covered go back to the value before it. A person's pay changed from one
 * week (pay type, paid per, rate and own shift rates) is one entry worded
 * with its units, and its Remove takes all of it (the API removes a week's
 * pay as one). Remove asks the API first and says what each week goes back
 * to, before Yes, remove (RemoveConfirm). The row for how a rule was before
 * its first change ('-infinity') isn't listed. A change with no changed_by
 * (the ones migration 342 made) shows only its date. Without canRemove
 * (View access) the list is read only.
 */
export function RuleChangeList({ changes, names, canRemove, onRemoved, empty = 'No rule has been changed from a week yet.' }) {
  const [asking, setAsking] = useState(null) // the entry whose Remove is open
  const all = changes ?? []
  const rows = all.filter(c => c.from_week !== '-infinity')
  if (!rows.length) return <p className="text-sm text-muted-foreground py-2">{empty}</p>
  return (
    <div className="rounded-lg border divide-y" data-testid="rule-changes">
      {changeEntries(rows).map(e => {
        const c = e.rows[0]
        const words = entryWords(e, names)
        const last = e.rows.reduce((x, y) => (String(y.changed_at ?? '') > String(x.changed_at ?? '') ? y : x))
        return (
          <div key={e.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 min-h-[48px]">
            <div className="flex-1 min-w-[12rem]">
              <p className="text-sm">
                <span className="font-medium">From {wcText(c.from_week)}</span>{' · '}{words[0]}
              </p>
              {words.slice(1).map(w => <p key={w} className="text-sm">{w}</p>)}
              <p className="text-[11px] text-muted-foreground truncate">
                Changed {last.changed_at ? format(parseISO(String(last.changed_at)), 'd MMM yyyy') : ''}{last.changed_by ? `, ${last.changed_by}` : ''}
              </p>
            </div>
            {canRemove && asking !== e.key && (
              <button type="button" onClick={() => setAsking(e.key)}
                aria-label={`Remove the ${e.pay ? 'pay ' : ''}change from ${wcText(c.from_week)}`}
                className="h-12 px-3 shrink-0 rounded-lg border text-xs font-medium text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation">
                Remove
              </button>
            )}
            {canRemove && asking === e.key && (
              <RemoveConfirm entry={e} rows={all} names={names} onCancel={() => setAsking(null)}
                onDone={r => { setAsking(null); onRemoved?.(r) }} />
            )}
          </div>
        )
      })}
    </div>
  )
}
