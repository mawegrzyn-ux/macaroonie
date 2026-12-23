// The kit's buttons (docs/OFFICE_UI.md, section 7). Heights come from
// --control-h, which only the office sets (index.css); elsewhere they are 44 px.

import { forwardRef, useRef } from 'react'
import { Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { answersNow } from './rules'

const BASE = 'inline-flex items-center justify-center gap-2 px-4 rounded-lg text-sm font-medium touch-manipulation disabled:opacity-50 shrink-0 h-[var(--control-h,2.75rem)]'

const KINDS = {
  // The one thing most people came to do: one a screen.
  main:   'bg-primary text-primary-foreground hover:bg-primary/90',
  plain:  'border bg-background hover:bg-muted office:hover:bg-accent',
  // The step after the main one, when both are on screen.
  next:   'border-2 border-foreground bg-background font-semibold hover:bg-muted',
  quiet:  'px-3 hover:bg-muted office:hover:bg-accent',
  danger: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
}

/** The classes of a button of this kind, for a link that is drawn as one. */
export const btnCls = (kind = 'plain', className) => cn(BASE, KINDS[kind] || KINDS.plain, className)

/**
 * A button. `busy` shows a spinner and stops a second tap: also the second of
 * a fast double tap, which lands before the page has drawn it as busy (it
 * made an event twice). A button that isn't given `busy` answers every tap.
 */
export const Btn = forwardRef(function Btn({ kind = 'plain', busy, disabled, type = 'button', className, title, children, onClick, ...rest }, ref) {
  const at = useRef(0)
  const once = e => {
    if (!answersNow(at.current, Date.now())) return e.preventDefault()   // a submit button's second tap too
    at.current = Date.now()
    onClick?.(e)
  }
  return (
    <button ref={ref} {...rest} type={type} title={title} aria-label={rest['aria-label'] ?? title} disabled={disabled || !!busy}
      onClick={busy === undefined ? onClick : once}
      className={btnCls(kind, className)}>
      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
      {children}
    </button>
  )
})

/** A button that is only an icon everyone knows (close, back, a bin): `label` is what it says to a screen reader. */
export const IconBtn = forwardRef(function IconBtn({ icon: Icon, label, danger = false, className, ...rest }, ref) {
  return (
    <button ref={ref} type="button" {...rest} aria-label={label} title={label}
      className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-lg text-muted-foreground touch-manipulation disabled:opacity-50',
        danger ? 'hover:text-destructive hover:bg-destructive/10' : 'hover:bg-muted office:hover:bg-accent', className)}>
      <Icon className="w-5 h-5" />
    </button>
  )
})
