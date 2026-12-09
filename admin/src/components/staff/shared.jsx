// src/components/staff/shared.jsx
//
// Building blocks shared by the Staff, Roles, Rota setup and Rota pages
// and the Rota dashboard widgets.
//
// Rules by week (migration 342): FromWeekField (the week a change applies
// from), useRuleSave() with RuleSaveButtons (this week saves at once, an
// earlier week or every week asks first with what it changes), RuleDelete
// (a delete that switches off from a week what was used), RuleChangeList
// (changes by week, each with Remove) and the words for rules and values.

import { useEffect, useState } from 'react'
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

/** This week's Monday ("YYYY-MM-DD"), by the browser's date. */
export const thisMonday = () => mondayOf(format(new Date(), 'yyyy-MM-dd'))

/** "w/c 8 Dec 2026", as the Rota page names a week. */
export const wcText = monday => (monday ? 'w/c ' + format(parseISO(String(monday).slice(0, 10)), 'd MMM yyyy') : '')

/** "8 Dec", a Monday on a button. */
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
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b">
          <h2 className="text-sm font-semibold truncate">{title}</h2>
          <button type="button" onClick={onClose}
            className="h-12 min-w-[48px] px-3 rounded-lg text-sm text-muted-foreground hover:bg-muted touch-manipulation shrink-0">Close</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">{children}</div>
        {footer && <div className="px-4 py-3 border-t flex flex-wrap gap-2">{footer}</div>}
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
// { from_week, every_week, this_week, changes, replaces, past_weeks, wage_weeks }.

const money = v => (v == null || v === '' ? null : '£' + Number(v).toFixed(2))
const ROUND_MODES = { nearest: 'nearest', up: 'always up', down: 'always down' }
const PAY_BASIS_WORDS = { week: 'per week', day: 'per day', shift: 'per shift' }
const POT_SHARED = { points: 'by points', manual: 'by hand', house: 'kept by the house' }
// Rules that change pay alone; the others change tip points or shares too.
const PAY_ONLY = new Set(['staff.pay_type', 'staff.pay_basis', 'staff.default_rate', 'staff.pay_method',
  'staff.bank_amount', 'staff.shift_rate'])

/** Look-ups that name a rule's subjects, from the lists the page has. */
export function ruleNames({ shifts = [], roles = [], pots = [], sources = [] } = {}) {
  const by = list => new Map(list.map(x => [x.id, x]))
  const s = by(shifts), r = by(roles), p = by(pots), src = by(sources)
  return {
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
const rangeText = (from, to) => (from === to ? wcText(from) : `${wcText(from)} to ${wcText(to)}`)

/**
 * What a change from a week does, in words, from a dry run's impact:
 * { head, venues: [line], notes: [line] }.
 */
export function impactText({ week, impact }, names) {
  const every = week === 'start'
  const tips = (impact.changes ?? []).some(c => !PAY_ONLY.has(c.rule))
  const carry = tips ? ', and the tips they carry into later weeks' : ''
  const past = impact.past_weeks ?? []
  const venueLine = p => `${p.venue_name}: ${weeksText(p.weeks)}, ${rangeText(p.from, p.to)}`
  const notes = []
  let head
  let venues = []
  if (every) {
    head = past.length
      ? `This changes every week, including weeks already paid${carry}:`
      : 'This changes every week, including weeks already paid.'
    venues = past.map(venueLine)
  } else {
    if (impact.every_week && impact.from_week) {
      notes.push(`Nothing is on the rota before ${wcText(impact.from_week)}, so this applies to every week.`)
    }
    if (past.length === 1) {
      const p = past[0]
      head = `This changes ${weeksText(p.weeks)} already on the rota at ${p.venue_name} (${rangeText(p.from, p.to)})${carry}.`
    } else if (past.length > 1) {
      head = `This changes weeks already on the rota at ${past.length} venues${carry}:`
      venues = past.map(venueLine)
    } else {
      head = 'No week already on the rota changes.'
    }
  }
  const wages = impact.wage_weeks?.length ?? 0
  if (wages) {
    notes.push(`Wages filled into Cash Recon for ${wages} of those weeks stay as they are until you fill them again from the Rota page.`)
  }
  if (tips && past.length) notes.push('Tip moves and taps already made in those weeks may now be cut to 0.')
  for (const r of impact.replaces ?? []) {
    notes.push(`It replaces the change from ${wcText(r.from_week)} (${ruleLabel(r.rule, r.subj, names)}: ${ruleValue(r.rule, r.value, names)}).`)
  }
  return { head, venues, notes }
}

/**
 * The week a rule change applies from: this week (the default), last week,
 * or any earlier week picked (a day snaps to its Monday). `value` is a
 * Monday "YYYY-MM-DD"; there are no later weeks.
 */
export function FromWeekField({ value, onChange, label = 'Applies from', hint }) {
  const now = thisMonday()
  const last = addYmd(now, -7)
  const week = value || now
  const picked = week !== now && week !== last
  const chip = on => cn('h-12 px-3 rounded-lg border text-sm touch-manipulation',
    on ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')
  return (
    <Field group label={label} hint={hint ?? `Weeks before ${wcText(week)} keep the rule they had.`}>
      <div className="flex flex-wrap items-center gap-2" data-testid="from-week">
        <button type="button" aria-pressed={week === now} onClick={() => onChange(now)} className={chip(week === now)}>
          This week ({wcText(now)})
        </button>
        <button type="button" aria-pressed={week === last} onClick={() => onChange(last)} className={chip(week === last)}>
          Last week
        </button>
        <DateButton value={picked ? week : ''} max={now} label="Pick a week"
          text={picked ? wcText(week) : 'Pick a week'}
          onChange={d => { const m = mondayOf(d); onChange(m > now ? now : m) }}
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
 */
export function useRuleSave(send, { onSaved } = {}) {
  const [asking, setAsking] = useState(null) // { week, impact, send }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [done, setDone] = useState(null)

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
      if (!week || week >= thisMonday()) return commit(fn, null)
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
    save, saveEveryWeek, asking, busy, error, done,
    confirm: () => asking && run(() => commit(asking.send, asking.week)),
    cancel:  () => setAsking(null),
  }
}

/** The amber "this changes weeks already on the rota" confirm of useRuleSave(). */
export function RuleSaveConfirm({ rs, names, yesFrom = 'Yes, change from', yesEvery = 'Yes, change every week' }) {
  if (!rs.asking) return null
  const { week } = rs.asking
  const t = impactText(rs.asking, names)
  return (
    <div className="basis-full w-full rounded-lg border border-amber-300 bg-amber-50 p-3 space-y-2" data-testid="rule-confirm">
      <div className="max-h-[30vh] overflow-y-auto space-y-1.5 text-xs text-amber-900">
        <p className="font-medium">{t.head}</p>
        {t.venues.length > 0 && (
          <ul className="list-disc pl-5 space-y-0.5">{t.venues.map(v => <li key={v}>{v}</li>)}</ul>
        )}
        {t.notes.map(n => <p key={n}>{n}</p>)}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={rs.confirm} disabled={rs.busy}
          className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
          {rs.busy && <Loader2 className="w-4 h-4 animate-spin" />}
          {week === 'start' ? yesEvery : `${yesFrom} ${shortWeek(week)}`}
        </button>
        <button type="button" onClick={rs.cancel} disabled={rs.busy}
          className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Cancel</button>
      </div>
    </div>
  )
}

/**
 * An editor's Save buttons for rules by week. With `dated` (a rule field
 * changed): "Save from 8 Dec" (the week picked) and "Save for every week";
 * else a plain Save. While useRuleSave() asks, its confirm takes their place.
 */
export function RuleSaveButtons({ rs, week, dated, disabled, label = 'Save', names, grow = true }) {
  if (rs.asking) return <RuleSaveConfirm rs={rs} names={names} />
  const from = week || thisMonday()
  return (
    <>
      <button type="button" onClick={() => rs.save(dated ? from : null)} disabled={disabled || rs.busy}
        className={cn(grow && 'flex-1', 'h-12 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center justify-center gap-1.5')}>
        {rs.busy && <Loader2 className="w-4 h-4 animate-spin" />} {dated ? `${label} from ${shortWeek(from)}` : label}
      </button>
      {dated && (
        <button type="button" onClick={() => rs.saveEveryWeek()} disabled={disabled || rs.busy}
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

/**
 * Delete for something rules by week name (a shift, a tip pot): the API
 * deletes it when nothing used it, else switches it off from the week
 * picked, so earlier weeks keep it. send(dated) makes the DELETE with
 * from_week / dry_run in its query; onDone() after.
 */
export function RuleDelete({ label, note, send, onDone, disabled }) {
  const [open, setOpen] = useState(false)
  const [week, setWeek] = useState(thisMonday)
  const rs = useRuleSave(send, { onSaved: onDone })
  if (!open) {
    return (
      <button type="button" onClick={() => { setWeek(thisMonday()); rs.cancel(); setOpen(true) }} disabled={disabled}
        aria-label={label} title={label}
        className="h-12 w-12 shrink-0 flex items-center justify-center rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 touch-manipulation disabled:opacity-50">
        <Trash2 className="w-4 h-4" />
      </button>
    )
  }
  return (
    <div className="basis-full w-full rounded-lg border border-red-200 bg-red-50 p-3 space-y-3" data-testid="rule-delete">
      <p className="text-xs text-red-900">{note}</p>
      <FromWeekField value={week} onChange={w => { setWeek(w); rs.cancel() }} label="Switch off from"
        hint={`Weeks before ${wcText(week)} keep it.`} />
      {rs.asking ? (
        <RuleSaveConfirm rs={rs} yesFrom="Yes, switch off from" />
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => rs.save(week)} disabled={rs.busy || disabled}
            className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation disabled:opacity-50 flex items-center gap-1.5">
            {rs.busy && <Loader2 className="w-4 h-4 animate-spin" />} Yes, delete
          </button>
          <button type="button" onClick={() => { rs.cancel(); setOpen(false) }} disabled={rs.busy}
            className="h-12 px-4 rounded-lg border bg-background text-sm touch-manipulation hover:bg-muted disabled:opacity-50">Cancel</button>
        </div>
      )}
      <ErrorNote error={rs.error} />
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
 * Rule changes by week, newest first, each with Remove: the weeks it
 * covered go back to the value before it. The row for how a rule was
 * before its first change ('-infinity') isn't listed. Without canRemove
 * (View access) the list is read only.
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
