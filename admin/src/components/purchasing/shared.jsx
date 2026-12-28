// src/components/purchasing/shared.jsx
//
// Building blocks for the purchasing pages (Supplier orders and its phone
// version, Items and prices, Order lists, Suppliers); NumInput is the recipes'
// and stock pages' number box too. Pack maths and prices come from
// shared/procurement.js, the same file the API uses.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Minus, Plus, Snowflake, Thermometer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, DateButton as KitDate, ErrorNote, IconBtn, Section, Switch, btnCls, inputCls, pickedCls } from '@/components/kit'
import { DAY_LABELS, PO_STATUSES } from '@shared/procurement.js'
import { numberFrom } from './orderWords'

export const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

export const money = n => (n == null || n === '' ? '' : '£' + Number(n).toFixed(2))

export const fmtDate = d => (d ? format(parseISO(String(d).slice(0, 10)), 'EEE d MMM') : '')
export const fmtDateLong = d => (d ? format(parseISO(String(d).slice(0, 10)), 'EEEE d MMMM yyyy') : '')

// ── Data ──────────────────────────────────────────────────────

export function usePurchasingMeta() {
  const api = useApi()
  return useQuery({ queryKey: ['purchasing-meta'], queryFn: () => api.get('/purchasing/meta'), staleTime: 60_000 })
}

/**
 * A page that can't be drawn, because something it needs couldn't be read: what went wrong, and reading it
 * again. Reads that failed aren't tried again by themselves while the page stays open.
 */
export function LoadFailed({ error }) {
  const qc = useQueryClient()
  const [busy, setBusy] = useState(false)
  const again = () => {
    setBusy(true)
    qc.refetchQueries({ type: 'active', predicate: q => q.state.status === 'error' }).finally(() => setBusy(false))
  }
  return (
    <div className="space-y-3" data-testid="load-failed">
      <ErrorNote error={error} />
      <Btn onClick={again} busy={busy}>Try again</Btn>
    </div>
  )
}

export function useCategories(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['inv-categories'], queryFn: () => api.get('/inventory/categories'), enabled })
}

export function useSuppliers(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['suppliers'], queryFn: () => api.get('/suppliers'), enabled })
}

/**
 * The venue's open orders (not sent yet, or on their way): the Deliveries tab's list, and what the
 * tabs and the Order tab say is waiting. One key, so they are read once. Read again by itself while
 * an order's email is on its way.
 */
export function useOpenOrders(venueId, { enabled = true } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: ['purchase-orders', venueId, false],
    queryFn: () => api.get(`/purchasing/pos?venue_id=${venueId}&status=to_send,sent&limit=200`),
    enabled: !!venueId && enabled,
    refetchInterval: q => {
      const all = q.state.data || []
      if (all.some(p => ['waiting', 'sending'].includes(p.email_status))) return 3000
      return all.some(p => p.email_status === 'late') ? 15000 : false
    },
  })
}

// ── Inputs ────────────────────────────────────────────────────

/**
 * A number box that keeps what's typed while focused (so it can be cleared
 * and retyped) and reports a number, or null when empty, on every change. Read
 * by the one rule for a typed amount: numberFrom() in orderWords.js.
 */
export function NumInput({ value, onChange, className, allowNegative = false, ...props }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const focused = useRef(false)
  useEffect(() => {
    if (!focused.current) setText(value == null ? '' : String(value))
  }, [value])
  return (
    <input
      {...props}
      type="text"
      inputMode="decimal"
      value={text}
      onFocus={e => { focused.current = true; props.onFocus?.(e) }}
      onBlur={e => { focused.current = false; setText(value == null ? '' : String(value)); props.onBlur?.(e) }}
      onChange={e => {
        const t = numberFrom(e.target.value, { minus: allowNegative })
        if (!t) return
        setText(t.text)
        onChange(t.value)
      }}
      className={cn(inputCls, 'tabular-nums', className)}
    />
  )
}

/**
 * − qty + with a typed box in the middle (48px targets). With `min` (a
 * supplier's minimum order), + from nothing goes straight to the minimum
 * and − below it goes to 0: there is no orderable amount in between.
 * `max` stops + there (moving part of a line).
 */
export function QtyStepper({ value, onChange, step = 1, min = 0, max = null, disabled, label, className }) {
  const box = useRef(null)
  const v = Number(value) || 0
  const r = n => Math.round(n * 1000) / 1000
  const lo = Number(min) || 0
  // A tap on − or + first leaves the box: an iPad doesn't by itself, and the box kept the figure typed in it.
  const tap = n => { box.current?.querySelector('input')?.blur(); onChange(n) }
  const up = () => tap(max != null ? Math.min(max, v < lo ? lo : r(v + step)) : v < lo ? lo : r(v + step))
  const down = () => { const n = r(v - step); tap(n < lo - 1e-9 || n < 0 ? 0 : n) }
  return (
    <div ref={box} className={cn('inline-flex items-center rounded-xl border bg-background overflow-hidden', className)}>
      <IconBtn icon={Minus} label={`Less ${label || ''}`} onClick={down} disabled={disabled || v <= 0} className="rounded-none text-foreground disabled:opacity-30" />
      <NumInput value={v || null} onChange={n => onChange(n ?? 0)} disabled={disabled} placeholder="0"
        aria-label={label ? `Quantity of ${label}` : 'Quantity'}
        className={cn('w-14 h-12 rounded-none border-0 border-x px-1 text-center text-lg font-bold', v > 0 && 'bg-foreground/5')} />
      <IconBtn icon={Plus} label={`More ${label || ''}`} onClick={up} disabled={disabled || (max != null && v >= max - 1e-9)} className="rounded-none text-foreground disabled:opacity-30" />
    </div>
  )
}

/** Seven toggles, Monday first. value: int[] (0 = Sunday). */
export function DayPicker({ value, onChange, disabled }) {
  const set = new Set(value || [])
  return (
    <div className="flex flex-wrap gap-1.5">
      {[1, 2, 3, 4, 5, 6, 0].map(d => (
        <Btn key={d} aria-pressed={set.has(d)} disabled={disabled}
          onClick={() => {
            const next = new Set(set)
            next.has(d) ? next.delete(d) : next.add(d)
            onChange([...next].sort())
          }}
          className={cn('h-12 min-w-[52px] px-2', set.has(d) && pickedCls)}>
          {DAY_LABELS[d]}
        </Btn>
      ))}
    </div>
  )
}

export const daysLabel = days => (days?.length
  ? [1, 2, 3, 4, 5, 6, 0].filter(d => days.includes(d)).map(d => DAY_LABELS[d]).join(', ')
  : 'Any day')

/**
 * A delivery day: the date button plus the supplier's next delivery days as
 * chips. `exclude` leaves a day out of the chips (the first order's day when
 * splitting).
 */
export function DeliveryDayPicker({ value, onChange, choices, min, exclude, label }) {
  const chips = choices.filter(d => d !== exclude)
  return (
    <div className="space-y-2">
      <DateButton value={value} min={min} onChange={onChange} label={label} />
      {chips.length > 1 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[13px] text-muted-foreground">Their delivery days:</span>
          {chips.map(d => (
            <Btn key={d} aria-pressed={value === d} onClick={() => onChange(d)} className={cn('h-12 px-3', value === d && pickedCls)}>{fmtDate(d)}</Btn>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Badges ────────────────────────────────────────────────────

/** Kept cold, so a temperature is asked for as it arrives. */
export function StorageBadge({ storage }) {
  if (storage === 'chilled') return <Chip tone="info" className="gap-1"><Thermometer className="w-3.5 h-3.5" />Chilled</Chip>
  if (storage === 'frozen') return <Chip tone="info" className="gap-1"><Snowflake className="w-3.5 h-3.5" />Frozen</Chip>
  return null
}

/**
 * A supplier's product code (MEA161), set apart so it can be read off the
 * screen into their website or app. Nothing when there is none.
 */
export function CodeTag({ code, className }) {
  if (!code) return null
  return (
    <span data-testid="supplier-code"
      className={cn('inline-block font-mono text-[13px] leading-5 px-1 rounded bg-muted office:bg-accent text-foreground/80 align-middle', className)}>
      {code}
    </span>
  )
}

const PO_TONES = { to_send: 'due', sent: 'info', received: 'done', cancelled: 'plain' }

/** An order's status; `big` for the order's own page (beside the supplier's reference). */
export function PoStatusBadge({ status, big = false }) {
  const chip = <Chip tone={PO_TONES[status]} className={cn(big && 'text-base font-semibold px-4 py-1.5')}>{PO_STATUSES[status] ?? status}</Chip>
  return big ? <span data-testid="po-status" data-status={status}>{chip}</span> : chip
}

// ── The plain parts: the office kit's (components/kit); new code imports them from there ──

export { Drawer } from '@/components/kit'
export const DateButton = props => <KitDate dateFormat="EEE d MMM" {...props} />
export const Card = ({ bodyClass, ...props }) => <Section bodyClass={cn('space-y-0', bodyClass)} {...props} />
export const Toggle = ({ label, ...props }) => (label
  // A label: its words work the switch too.
  ? <label className={cn('inline-flex items-center gap-1 touch-manipulation', !props.disabled && 'cursor-pointer')}><Switch label={label} {...props} /><span className="text-sm" aria-hidden="true">{label}</span></label>
  : <Switch {...props} />)
// 48 px on the phone too, where the kit's --control-h isn't set.
export const btn = { primary: btnCls('main', 'min-h-[48px]'), outline: btnCls('plain', 'min-h-[48px]'), ghost: btnCls('quiet', 'min-h-[48px]') }

// ── Printing ──────────────────────────────────────────────────

/** Print an HTML document through a hidden iframe. */
export function printHtml(html) {
  const frame = document.createElement('iframe')
  frame.setAttribute('aria-hidden', 'true')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden'
  document.body.appendChild(frame)
  const cleanup = () => { if (frame.parentNode) frame.parentNode.removeChild(frame) }
  frame.onload = () => {
    const win = frame.contentWindow
    win.addEventListener('afterprint', () => setTimeout(cleanup, 100))
    win.focus()
    win.print()
    setTimeout(cleanup, 60_000)
  }
  frame.srcdoc = html
}

/** Read a File as base64 (no data: prefix). */
export function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).split(',')[1] || '')
    r.onerror = () => reject(r.error)
    r.readAsDataURL(file)
  })
}
