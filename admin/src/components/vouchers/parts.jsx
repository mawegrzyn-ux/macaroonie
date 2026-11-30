// src/components/vouchers/parts.jsx
//
// Small building blocks of the Gift vouchers page (pages/Vouchers.jsx):
// a card with an accent header, a switch, a tick box, a whole-number box,
// the button styles and money in words. Touch first: 44 to 48 px targets.

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { moneyShort } from '@shared/vouchers.js'

export const btn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-4 rounded-lg border text-sm bg-background hover:bg-muted touch-manipulation disabled:opacity-50'
export const primaryBtn = 'inline-flex items-center justify-center gap-2 min-h-[48px] px-5 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-40'
export const textareaCls = 'w-full rounded-lg border bg-background px-3 py-2 text-sm touch-manipulation focus:outline-none focus:ring-2 focus:ring-primary/40'

// The vouchers' one way to write an amount (shared/vouchers.js moneyShort()): £50, £1,500, £12.50.
export const pounds = moneyShort

/** A white card whose header row carries the site's accent (design rule 12). */
export function Card({ title, icon: Icon, children, actions, testId }) {
  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid={testId}>
      <div className="px-4 py-3 section-head font-semibold text-sm flex flex-wrap items-center gap-2 min-h-[52px]">
        {Icon && <Icon className="w-4 h-4" />}
        <span className="flex-1 min-w-0">{title}</span>
        {actions}
      </div>
      <div className="p-4 space-y-4">{children}</div>
    </section>
  )
}

export function Switch({ checked, onChange, label, testId, disabled }) {
  return (
    <button type="button" role="switch" aria-checked={!!checked} aria-label={label} onClick={() => onChange(!checked)} disabled={disabled}
      data-testid={testId} className="w-14 h-12 shrink-0 flex items-center justify-center touch-manipulation disabled:opacity-50">
      <span className={cn('relative w-11 h-6 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted-foreground/30')}>
        <span className={cn('absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all', checked ? 'left-[22px]' : 'left-0.5')} />
      </span>
    </button>
  )
}

export function Check({ checked, onChange, children, hint, testId, disabled }) {
  return (
    <label className={cn('flex items-start gap-3 min-h-[48px] py-1 cursor-pointer touch-manipulation', disabled && 'opacity-60 cursor-default')}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        className="w-5 h-5 mt-1 shrink-0 touch-manipulation" data-testid={testId} />
      <span className="text-sm">{children}{hint && <span className="block text-xs text-muted-foreground">{hint}</span>}</span>
    </label>
  )
}

/** A whole number between min and max, written in freely and settled when the box is left. */
export function IntInput({ value, onChange, min = 0, max, className, placeholder, ...rest }) {
  const [text, setText] = useState(null)
  const shown = text ?? (value == null ? '' : String(value))
  return (
    <input {...rest} type="text" inputMode="numeric" value={shown} placeholder={placeholder}
      onFocus={() => setText(value == null ? '' : String(value))}
      onChange={e => setText(e.target.value.replace(/[^\d]/g, ''))}
      onBlur={() => {
        const n = text === '' || text == null ? min : Number(text)
        setText(null)
        onChange(Math.max(min, max != null ? Math.min(max, n) : n))
      }}
      className={cn('h-12 border rounded-lg px-3 bg-background text-sm touch-manipulation tabular-nums', className)} />
  )
}

/** One of a few choices as a row of buttons, 48 px tall (design rule 1). */
export function Segmented({ value, options, onChange, disabled, testid }) {
  return (
    <div className="inline-flex flex-wrap rounded-lg border overflow-hidden" data-testid={testid}>
      {options.map(o => (
        <button key={o.value} type="button" disabled={disabled} aria-pressed={value === o.value} data-value={o.value}
          onClick={() => onChange(o.value)}
          className={cn('h-12 px-4 text-sm font-medium touch-manipulation transition-colors disabled:opacity-50',
            value === o.value ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function StatusChip({ tone = 'muted', children, testId }) {
  const tones = {
    green: 'bg-emerald-100 text-emerald-800',
    amber: 'bg-amber-100 text-amber-900',
    muted: 'bg-muted text-muted-foreground',
    blue: 'bg-sky-100 text-sky-900',
  }
  return <span className={cn('text-xs rounded-full px-2 py-0.5 whitespace-nowrap', tones[tone])} data-testid={testId}>{children}</span>
}

export function Note({ tone = 'amber', children, testId }) {
  const tones = {
    amber: 'border-amber-200 bg-amber-50 text-amber-900',
    blue: 'border-sky-200 bg-sky-50 text-sky-900',
  }
  return <div className={cn('rounded-lg border px-3 py-2 text-sm', tones[tone])} data-testid={testId}>{children}</div>
}
