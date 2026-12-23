// The kit's fields: a labelled row and the boxes that go in it.

import { useEffect, useState } from 'react'
import { CalendarDays } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { cn, openPicker } from '@/lib/utils'

/** The classes of a one-line box, a list and, with h-auto py-2, a text area. */
export const inputCls = 'h-[var(--control-h,2.75rem)] w-full rounded-lg border bg-background px-3 text-sm touch-manipulation disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-primary/40'

/**
 * A labelled form row. Pass `group` when the row holds buttons (choices,
 * chips, swatches) or an editor with a toolbar: a <label> forwards a tap on
 * its words to the first control inside it, which silently changes the
 * setting.
 */
export function Field({ label, hint, error, children, group, className }) {
  const Tag = group ? 'div' : 'label'
  return (
    <Tag className={cn('block', className)} {...(group ? { role: 'group', 'aria-label': typeof label === 'string' ? label : undefined } : {})}>
      <span className="block text-xs font-medium text-muted-foreground mb-1 office:text-sm office:text-foreground">{label}</span>
      {children}
      {hint && <span className="block text-[11px] text-muted-foreground mt-1">{hint}</span>}
      {error && <span className="block text-xs text-red-700 mt-1" role="alert">{error}</span>}
    </Tag>
  )
}

/** A choice from a list: the device's own list. */
export function Pick({ value, onChange, options, label, className, children, ...rest }) {
  return (
    <select {...rest} value={value} aria-label={label} onChange={e => onChange(e.target.value)} className={cn(inputCls, 'w-auto', className)}>
      {children ?? options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  )
}

/** A small number box that keeps what was typed while focused (empty is allowed). */
export function NumberBox({ value, onChange, decimals = 0, min = 0, max = 1e9, className, ariaLabel, placeholder }) {
  const [text, setText] = useState(value == null ? '' : String(value))
  const [focused, setFocused] = useState(false)
  useEffect(() => { if (!focused) setText(value == null ? '' : String(value)) }, [value, focused])
  return (
    <input inputMode={decimals ? 'decimal' : 'numeric'} value={text} aria-label={ariaLabel} placeholder={placeholder}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onChange={e => {
        const t = e.target.value.replace(decimals ? /[^0-9.]/g : /[^0-9]/g, '')
        setText(t)
        if (t === '') return onChange(null)
        const n = Number(t)
        if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, decimals ? Math.round(n * 10 ** decimals) / 10 ** decimals : Math.round(n))))
      }}
      className={cn(inputCls, 'w-24 tabular-nums', className)} />
  )
}

/**
 * Date as a styled button over an invisible date input (design rule 10).
 * `text` replaces the date shown (e.g. a week's name).
 */
export function DateButton({ value, onChange, min, max, label = 'Date', placeholder = 'Pick a date', text, dateFormat = 'EEE d MMM yyyy', className, iconClassName = 'text-muted-foreground', disabled, testid }) {
  return (
    <span className={cn('relative inline-flex items-center gap-2 h-[var(--control-h,2.75rem)] px-3 rounded-lg border bg-background text-sm touch-manipulation', disabled && 'opacity-60', className)}>
      <CalendarDays className={cn('w-4 h-4 shrink-0', iconClassName)} />
      <span className={cn('tabular-nums truncate', !value && !text && 'text-muted-foreground')}>
        {text ?? (value ? format(parseISO(String(value).slice(0, 10)), dateFormat) : placeholder)}
      </span>
      <input type="date" value={value || ''} min={min} max={max} aria-label={label} disabled={disabled} data-testid={testid} onClick={openPicker}
        onChange={e => e.target.value && onChange(e.target.value)}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" />
    </span>
  )
}
