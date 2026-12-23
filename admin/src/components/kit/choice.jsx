// The kit's choices: a few options side by side, a page's tabs, a switch and
// a tick. In the office the one chosen is ink, never the group's colour: the
// filled button is the only thing drawn in that.

import { cn } from '@/lib/utils'

const TRAY = 'inline-flex rounded-lg border overflow-hidden office:flex-wrap office:gap-1 office:p-1 office:border-0 office:bg-accent'
const cell = on => cn(
  'h-12 min-w-[48px] px-3 text-sm font-medium touch-manipulation transition-colors disabled:opacity-50 inline-flex items-center justify-center gap-2 whitespace-nowrap office:h-10 office:px-4 office:rounded-md',
  // The tray's own edge answers too: 48 px to tap, 40 to see.
  "office:relative office:before:absolute office:before:inset-x-0 office:before:-inset-y-1 office:before:content-['']",
  on ? 'bg-primary text-primary-foreground office:bg-foreground office:text-background'
    : 'bg-background hover:bg-muted office:bg-transparent office:hover:bg-background',
)

/** Added to a Btn that is an answer picked, for answers too long to sit side by side in Segmented. */
export const pickedCls = 'bg-primary text-primary-foreground border-primary hover:bg-primary office:bg-foreground office:text-background office:border-foreground office:hover:bg-foreground'

/** One of a few choices. options: [{ value, label, icon, disabled, testid }]. */
export function Segmented({ value, options, onChange, disabled, className, testid, label }) {
  return (
    <div className={cn(TRAY, className)} data-testid={testid} role="group" aria-label={label}>
      {options.map(({ value: v, label: words, icon: Icon, disabled: off, testid: id }) => (
        <button key={v} type="button" disabled={disabled || off} aria-pressed={value === v} data-value={v} data-testid={id}
          onClick={() => onChange(v)} className={cell(value === v)}>
          {Icon && <Icon className="w-4 h-4" />}{words}
        </button>
      ))}
    </div>
  )
}

/** A page's parts. The arrow keys move along them. tabs: [{ key, label, icon, count }]. */
export function Tabs({ value, tabs, onChange, label = 'Sections of this page', className, testid }) {
  function onKeyDown(e) {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const i = tabs.findIndex(t => t.key === value)
    const next = tabs[(i + step + tabs.length) % tabs.length]
    onChange(next.key)
    e.currentTarget.querySelector('[data-key="' + next.key + '"]')?.focus()
  }
  return (
    <div role="tablist" aria-label={label} onKeyDown={onKeyDown} className={cn(TRAY, className)} data-testid={testid}>
      {tabs.map(({ key, label: words, icon: Icon, count }) => (
        <button key={key} type="button" role="tab" aria-selected={value === key} tabIndex={value === key ? 0 : -1} data-key={key}
          onClick={() => onChange(key)} className={cell(value === key)}>
          {Icon && <Icon className="w-4 h-4" />}{words}
          {count ? <span className="text-xs tabular-nums opacity-80">{count}</span> : null}
        </button>
      ))}
    </div>
  )
}

/**
 * On or off, 48 px to tap. `words` puts On or Off beside it. A switch that
 * changes something for other people asks first, or waits for the section's
 * Save: it never saves by itself.
 */
export function Switch({ checked, onChange, label, words = false, disabled, testid, className }) {
  return (
    <button type="button" role="switch" aria-checked={!!checked} aria-label={label} disabled={disabled} data-testid={testid}
      onClick={() => onChange(!checked)}
      className={cn('inline-flex items-center gap-2 min-h-[48px] min-w-[56px] justify-center rounded-lg touch-manipulation disabled:opacity-50', className)}>
      {words && <span className="text-sm font-medium text-muted-foreground w-7 text-right">{checked ? 'On' : 'Off'}</span>}
      <span className={cn('relative w-12 h-7 rounded-full transition-colors', checked ? 'bg-primary' : 'bg-muted-foreground/40')}>
        <span className={cn('absolute top-[3px] left-[3px] w-[22px] h-[22px] rounded-full bg-white shadow transition-transform', checked && 'translate-x-5')} />
      </span>
    </button>
  )
}

/** A tick box with its words, the whole row to tap. */
export function Check({ checked, onChange, label, hint, disabled, testid, className }) {
  return (
    <label className={cn('flex items-start gap-3 min-h-[48px] py-2 cursor-pointer touch-manipulation', disabled && 'opacity-50', className)}>
      <input type="checkbox" checked={!!checked} disabled={disabled} onChange={e => onChange(e.target.checked)}
        className="w-5 h-5 mt-0.5 shrink-0 accent-[hsl(var(--primary-ink,var(--primary)))]" data-testid={testid} />
      <span className="text-sm">
        <span className="font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
    </label>
  )
}
