// src/components/purchasing/shared.jsx
//
// Building blocks for the purchasing pages (Inventory, Suppliers, Order
// lists, Purchasing and its phone version). Pack maths and prices come from
// shared/procurement.js, the same file the API uses.

import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { Minus, Plus, Snowflake, Thermometer } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { DateButton as KitDate, Section, Switch, btnCls, inputCls } from '@/components/kit'
import { DAY_LABELS, PO_STATUSES, perUnitLabel, unitPrice } from '@shared/procurement.js'

export const IS_TOUCH = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0

export const money = n => (n == null || n === '' ? '' : '£' + Number(n).toFixed(2))

/** Price per kg / litre / each, e.g. "£2.10 / kg". */
export function perUnit(price, packBase, baseUnit) {
  const p = unitPrice(price, packBase, baseUnit)
  if (p == null) return ''
  return `£${p < 1 ? p.toFixed(3) : p.toFixed(2)} / ${perUnitLabel(baseUnit)}`
}

export const fmtDate = d => (d ? format(parseISO(String(d).slice(0, 10)), 'EEE d MMM') : '')
export const fmtDateLong = d => (d ? format(parseISO(String(d).slice(0, 10)), 'EEEE d MMMM yyyy') : '')

// ── Data ──────────────────────────────────────────────────────

export function usePurchasingMeta() {
  const api = useApi()
  return useQuery({ queryKey: ['purchasing-meta'], queryFn: () => api.get('/purchasing/meta'), staleTime: 60_000 })
}

export function useCategories(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['inv-categories'], queryFn: () => api.get('/inventory/categories'), enabled })
}

export function useSuppliers(enabled = true) {
  const api = useApi()
  return useQuery({ queryKey: ['suppliers'], queryFn: () => api.get('/suppliers'), enabled })
}

// ── Inputs ────────────────────────────────────────────────────

/**
 * A number box that keeps what's typed while focused (so it can be cleared
 * and retyped) and reports a number, or null when empty, on every change.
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
        const t = e.target.value.replace(',', '.')
        if (!(allowNegative ? /^-?\d*\.?\d*$/ : /^\d*\.?\d*$/).test(t)) return
        setText(t)
        const n = parseFloat(t)
        onChange(t === '' || t === '-' || Number.isNaN(n) ? null : n)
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
  const v = Number(value) || 0
  const r = n => Math.round(n * 1000) / 1000
  const lo = Number(min) || 0
  const up = () => onChange(max != null ? Math.min(max, v < lo ? lo : r(v + step)) : v < lo ? lo : r(v + step))
  const down = () => { const n = r(v - step); onChange(n < lo - 1e-9 || n < 0 ? 0 : n) }
  return (
    <div className={cn('inline-flex items-center rounded-xl border bg-background overflow-hidden', className)}>
      <button type="button" disabled={disabled || v <= 0} aria-label={`Less ${label || ''}`} onClick={down}
        className="w-12 h-12 flex items-center justify-center hover:bg-muted disabled:opacity-30 touch-manipulation">
        <Minus className="w-4 h-4" />
      </button>
      <NumInput value={v || null} onChange={n => onChange(n ?? 0)} disabled={disabled} placeholder="0"
        aria-label={label ? `Quantity of ${label}` : 'Quantity'}
        className={cn('w-14 h-12 rounded-none border-0 border-x px-1 text-center text-base font-semibold', v > 0 && 'bg-primary/5')} />
      <button type="button" disabled={disabled || (max != null && v >= max - 1e-9)} aria-label={`More ${label || ''}`} onClick={up}
        className="w-12 h-12 flex items-center justify-center hover:bg-muted disabled:opacity-30 touch-manipulation">
        <Plus className="w-4 h-4" />
      </button>
    </div>
  )
}

/** Seven toggles, Monday first. value: int[] (0 = Sunday). */
export function DayPicker({ value, onChange, disabled }) {
  const set = new Set(value || [])
  return (
    <div className="flex flex-wrap gap-1.5">
      {[1, 2, 3, 4, 5, 6, 0].map(d => (
        <button key={d} type="button" disabled={disabled}
          onClick={() => {
            const next = new Set(set)
            next.has(d) ? next.delete(d) : next.add(d)
            onChange([...next].sort())
          }}
          className={cn('h-12 w-12 rounded-lg border text-sm font-medium touch-manipulation disabled:opacity-50',
            set.has(d) ? 'bg-primary text-primary-foreground border-primary' : 'bg-background hover:bg-muted')}>
          {DAY_LABELS[d]}
        </button>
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
          {chips.map(d => {
            const on = value === d
            return (
              // kit-ok: moved here from ordering.jsx unchanged: day chips beside the date, none of them the kit's segments
              <button key={d} type="button" aria-pressed={on} onClick={() => onChange(d)}
                className={cn('h-12 px-3 rounded-lg border text-sm touch-manipulation',
                  on ? 'bg-foreground text-background border-foreground' : 'hover:bg-muted')}>
                {fmtDate(d)}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Badges ────────────────────────────────────────────────────

export function StorageBadge({ storage }) {
  if (storage === 'chilled') {
    return <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-sky-100 text-sky-800"><Thermometer className="w-3 h-3" />Chilled</span>
  }
  if (storage === 'frozen') {
    return <span className="inline-flex items-center gap-1 text-[11px] px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800"><Snowflake className="w-3 h-3" />Frozen</span>
  }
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
      className={cn('inline-block font-mono text-[11px] leading-4 px-1 rounded bg-muted text-foreground/80 align-middle', className)}>
      {code}
    </span>
  )
}

const PO_COLOURS = {
  to_send: 'bg-amber-100 text-amber-900',
  sent: 'bg-blue-100 text-blue-900',
  received: 'bg-green-100 text-green-900',
  cancelled: 'bg-muted text-muted-foreground line-through',
}

/** An order's status; `big` for the order's own page (beside the supplier's reference). */
export function PoStatusBadge({ status, big = false }) {
  return (
    <span data-testid={big ? 'po-status' : undefined} data-status={big ? status : undefined}
      className={cn('font-medium rounded-full whitespace-nowrap', big ? 'text-base font-semibold px-4 py-1.5' : 'text-[11px] px-2 py-0.5', PO_COLOURS[status])}>
      {PO_STATUSES[status] ?? status}
    </span>
  )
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
