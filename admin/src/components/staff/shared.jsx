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
// with Remove) and the words for rules and values.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation } from '@tanstack/react-query'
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
// kept, filled? }], replaces, past_weeks, wage_weeks, this_week_changes }.
// past_weeks are the weeks before this one; wage_weeks come only for a
// change that can move pay. A person's pay type, paid per and rate change
// together (the API's RULE_GROUPS: one it isn't sent comes back filled:
// true), so the words put them as one pay with its unit. "This week" is
// the API's (GET /setup's this_week, or a staff row's): the browser's date
// stands in only until it has arrived.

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

// A person's pay: its three rules, which change together, and the field
// each is on a staff row.
const PAY_FIELDS = { 'staff.pay_type': 'pay_type', 'staff.pay_basis': 'pay_basis', 'staff.default_rate': 'default_rate' }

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
    let found = null
    for (const c of person?.changes ?? []) {
      if (c.rule !== rule) continue
      const from = c.from_week === '-infinity' ? '' : String(c.from_week).slice(0, 10)
      if (from <= monday && (!found || from > found.from)) found = { from, value: c.value }
    }
    out[f] = found ? found.value : person?.[f]
  }
  return out
}

/**
 * Look-ups that name a rule's subjects, from the lists the page has. With
 * person (a staff row with its changes), payAt(monday) gives their pay that
 * week as it is before a save, so impactText() words pay with its unit.
 */
export function ruleNames({ shifts = [], roles = [], pots = [], sources = [], person = null } = {}) {
  const by = list => new Map(list.map(x => [x.id, x]))
  const s = by(shifts), r = by(roles), p = by(pots), src = by(sources)
  return {
    payAt: person ? monday => payIn(person, monday) : null,
    shift:  id => s.get(id)?.name ?? 'A shift',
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
    case 'staff.shift_rate':       return `${names.shift(subj.shift_id)} rate`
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
 * to in the week picked (every week: what it becomes). A change whose week
 * picked already has the new value only moves later changes back: then a
 * line for each later change it replaces that held another value says what
 * the weeks from it go from and to ("This week:" when that is only this
 * week). With the person known (names.payAt, ruleNames({ person })), their
 * pay type, paid per and rate are one line, "Pay", with its unit: they
 * change together, so every week from the start pays in the new unit.
 * head and sub: which weeks already on the rota change, by venue (venues
 * when more than one), and this week when it changes too; weeks that don't
 * run on are "between" the first and the last. notes: wages filled into
 * Cash Recon (only for pay, as the API gives wage_weeks: some of those past
 * weeks, named by venue, with three or more weeks in a row as a range), tip
 * moves and taps, what the weeks carry on, and the later changes it
 * replaces (a person's pay replaced from a week as one pay with its unit).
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
  const isPay = x => !!payAt && x.rule in PAY_FIELDS

  // The week picked already has the new value, so the change moves later
  // changes back: each of them ({ week, old }) that held another value goes
  // to the new one from its week.
  const movedBack = (label, later, to) => {
    const moved = later.filter(r => r.old !== to).sort(byWeek)
    if (moved.length === 1 && moved[0].week === impact.this_week) return [`This week: ${label}: ${moved[0].old} → ${to}.`]
    return moved.map(r => `From ${wcText(r.week)}: ${label}: ${r.old} → ${to}.`)
  }
  const lineOf = (label, was, to, later) => {
    if (every) return [`Every week: ${label} becomes ${to}.`]
    if (was !== to) return [`From ${wcText(from)}: ${label}: ${was} → ${to}.`]
    return movedBack(label, later(), to)
  }

  // The pay replaced from each later week ({ week, rules }), and the week
  // the changes' from and to are read at (setRules(): the start, else the
  // week picked, else this week).
  const payWeeks = []
  for (const r of replaces.filter(isPay)) {
    let w = payWeeks.find(x => x.week === r.from_week)
    if (!w) payWeeks.push(w = { week: r.from_week, rules: new Set() })
    w.rules.add(r.rule)
  }
  payWeeks.sort(byWeek)
  const at = (every ? impact.from_week : from) ?? impact.this_week

  const lines = []
  let paySaid = false
  for (const c of changes) {
    if (isPay(c)) {
      if (paySaid) continue
      paySaid = true
      // Both sides start from the pay the start week has: a field with no
      // change has its value in every week from it already.
      const start = payAt(at)
      const was = { ...start }, now = { ...start }
      for (const p of changes.filter(isPay)) {
        was[PAY_FIELDS[p.rule]] = p.from
        now[PAY_FIELDS[p.rule]] = p.to
      }
      lines.push(...lineOf('Pay', payText(was), payText(now),
        () => payWeeks.map(w => ({ week: w.week, old: payText(payAt(w.week)) }))))
      continue
    }
    const label = ruleLabel(c.rule, c.subj, names)
    const value = v => ruleValue(c.rule, v, names)
    lines.push(...lineOf(label, value(c.from), value(c.to),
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
  // The later changes it replaces, as the API lists them; a person's pay
  // replaced from a week is one pay, with the unit those weeks had, in week
  // order where the first of them is.
  let payNoted = false
  for (const r of replaces) {
    if (!isPay(r)) {
      notes.push(`It replaces the change from ${wcText(r.from_week)} (${ruleLabel(r.rule, r.subj, names)}: ${ruleValue(r.rule, r.value, names)}).`)
      continue
    }
    if (payNoted) continue
    payNoted = true
    for (const w of payWeeks) {
      const had = payAt(w.week)
      notes.push(w.rules.has('staff.pay_type')
        ? `It replaces the switch to ${had.pay_type === 'hourly' ? 'hourly' : 'fixed'} pay, ${payText(had)}, from ${wcText(w.week)}.`
        : `It replaces the change from ${wcText(w.week)} (Pay: ${payText(had)}).`)
    }
  }
  return { lines, head, sub, venues, notes }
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
 * a swipe over them scrolls.
 */
function ImpactWords({ week, impact, names }) {
  const t = impactText({ week, impact }, names)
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
 * the API's words in place of Yes, with the week field kept so a later
 * week can be picked; the same refusal on the write (422) shows under the
 * buttons. send(dated) makes the DELETE with from_week / dry_run in its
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
          <ImpactWords week={week} impact={reply} names={names} />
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

const fieldKey = c => c.rule + '|' + [c.shift_id, c.role_id, c.staff_id, c.pot_id, c.source_id].map(x => x ?? '').join(':')

/**
 * Rule changes by week, latest week first, each with Remove: the weeks it
 * covered go back to the value before it. The row for how a rule was
 * before its first change ('-infinity') isn't listed. A change with no
 * changed_by (the ones migration 342 made) shows only its date. Without
 * canRemove (View access) the list is read only.
 */
export function RuleChangeList({ changes, names, canRemove, onRemoved, empty = 'No rule has been changed from a week yet.' }) {
  const api = useApi()
  const remove = useMutation({
    mutationFn: id => api.delete(`/rota/rule-changes/${id}`),
    onSuccess: r => onRemoved?.(r),
  })
  const rows = (changes ?? []).filter(c => c.from_week !== '-infinity')
  if (!rows.length) return <p className="text-sm text-muted-foreground py-2">{empty}</p>
  return (
    <div className="space-y-2">
      <div className="rounded-lg border divide-y" data-testid="rule-changes">
        {rows.map(c => {
          const later = rows.some(o => o.id !== c.id && fieldKey(o) === fieldKey(c) && o.from_week > c.from_week)
          const was = ruleValue(c.rule, c.before, names)
          return (
            <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 min-h-[48px]">
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm">
                  <span className="font-medium">From {wcText(c.from_week)}</span>
                  {' · '}{ruleLabel(c.rule, c, names)}: {was} → {ruleValue(c.rule, c.value, names)}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  Changed {c.changed_at ? format(parseISO(String(c.changed_at)), 'd MMM yyyy') : ''}{c.changed_by ? `, ${c.changed_by}` : ''}
                </p>
              </div>
              {canRemove && (
                <ConfirmDelete big text="Remove" label={`Remove the change from ${wcText(c.from_week)}`} confirmLabel="Yes, remove"
                  disabled={remove.isPending} onConfirm={() => remove.mutate(c.id)}
                  message={`Weeks from ${wcText(c.from_week)}${later ? ' until the next change' : ''} go back to ${was}.`} />
              )}
            </div>
          )
        })}
      </div>
      <ErrorNote error={remove.error} />
    </div>
  )
}
