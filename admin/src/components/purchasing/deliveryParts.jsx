// src/components/purchasing/deliveryParts.jsx
//
// What the Deliveries side of Supplier orders is drawn with besides the kit: a row
// that is one tap target (to open something, or to pick one of a list), a box that
// finds, the bar a long form ends with, what a window says once the order changed
// under it, and whether there is a connection.

import { useSyncExternalStore } from 'react'
import { Check, ChevronRight, Loader2, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, ErrorNote, IconBtn, Modal, inputCls, pickedCls } from '@/components/kit'

export const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-6" aria-label="Loading" />

/**
 * A row to tap: its name, a line under it, and on the right what it does. `on` (true or false) makes it
 * one of a choice, ticked when it is the one; without it the row opens something. `end` takes the arrow's place.
 */
export function RowBtn({ icon: Icon, title, hint, on, danger = false, end, className, children, ...rest }) {
  return (
    // kit-ok: the whole row is one tap target
    <button type="button" {...(on === undefined ? {} : { 'aria-pressed': on })} {...rest}
      className={cn('w-full text-left px-4 py-2.5 min-h-[56px] flex items-center gap-3 touch-manipulation hover:bg-muted office:hover:bg-accent disabled:opacity-50', on && 'bg-muted office:bg-accent', className)}>
      {Icon && <Icon className={cn('w-5 h-5 shrink-0', danger ? 'text-red-700' : 'text-muted-foreground')} />}
      <span className="flex-1 min-w-0">
        <span className={cn('block text-sm font-semibold', danger && 'text-red-700')}>{title}</span>
        {hint && <span className="block text-[13px] text-muted-foreground">{hint}</span>}
        {children}
      </span>
      {end ?? (on === undefined ? <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
        : <span className={cn('w-6 h-6 rounded-full border-2 shrink-0 flex items-center justify-center', on ? 'bg-foreground border-foreground text-background' : 'border-muted-foreground/50')}>{on && <Check className="w-4 h-4" />}</span>)}
    </button>
  )
}

/** Rows that belong together. */
export const Rows = ({ className, ...rest }) => <div {...rest} className={cn('rounded-xl border bg-background divide-y overflow-hidden', className)} />

/** One of a few answers with long words: side by side where there is room, under each other on a phone. */
export function Choices({ value, onChange, options, label }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map(o => <Btn key={o.value} aria-pressed={value === o.value} onClick={() => onChange(o.value)} className={cn('!h-auto min-h-[48px] !shrink py-2 text-left', value === o.value && pickedCls)}>{o.label}</Btn>)}
    </div>
  )
}

export function FindBox({ value, onChange, placeholder, label = placeholder, testid, autoFocus }) {
  return (
    <div className="relative w-full">
      <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
      <input type="search" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} aria-label={label} data-testid={testid} autoFocus={autoFocus}
        className={cn(inputCls, 'pl-9 pr-12 [&::-webkit-search-cancel-button]:hidden')} />
      {value && <IconBtn icon={X} label="Clear" onClick={() => onChange('')} className="absolute right-0 top-1/2 -translate-y-1/2" />}
    </div>
  )
}

/**
 * The windows that take part of an order (another day, another supplier, sent back) work on the order as it was
 * when they opened, and say how many there were of each line then (`of`). Once that isn't so any more nothing is
 * done (409 changed_meanwhile): somebody else changed the order, or this window's own first try got there though
 * its answer never came. Then the window has nothing left to send: this takes its place, and closing it shows the
 * order as it is now.
 */
export const changedMeanwhile = error => error?.body?.code === 'changed_meanwhile'

export function ChangedMeanwhile({ title, error, see = 'See the order now', onClose }) {
  return (
    <Modal title={title} onClose={onClose} dirty={false} testid="changed-meanwhile" footer={<Btn kind="main" onClick={onClose} data-testid="changed-see">{see}</Btn>}>
      <ErrorNote error={error} />
    </Modal>
  )
}

/** What a long form ends with, always on screen: at the foot of the office's page, over the foot of the phone. */
export function EndBar({ phone, children, testid }) {
  return (
    <div data-testid={testid}
      className={cn('bg-background border-t flex flex-wrap items-center gap-x-3 gap-y-2 z-20', phone ? 'fixed bottom-0 inset-x-0 px-3 pt-3' : 'sticky -bottom-10 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3')}
      style={phone ? { paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' } : undefined}>
      {children}
    </div>
  )
}

const listen = fn => {
  window.addEventListener('online', fn)
  window.addEventListener('offline', fn)
  return () => { window.removeEventListener('online', fn); window.removeEventListener('offline', fn) }
}
/** Whether the device says it has a connection. */
export const useOnline = () => useSyncExternalStore(listen, () => navigator.onLine !== false)
