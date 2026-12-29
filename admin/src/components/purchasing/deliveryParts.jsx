// src/components/purchasing/deliveryParts.jsx
//
// What the Deliveries side of Supplier orders is drawn with besides the kit: a row
// that is one tap target (to open something, or to pick one of a list), a box that
// finds, the bar a long form ends with, what a window says once the order changed
// under it, and whether there is a connection.

import { useSyncExternalStore } from 'react'
import { Check, ChevronRight, Loader2, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { fmtNum } from '@shared/procurement.js'
import { Btn, ErrorNote, IconBtn, Modal, inputCls, pickedCls } from '@/components/kit'
import { packSplit } from './deliveryWords'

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

/**
 * A quantity and its unit, side by side, wherever an order, a delivery or a return is read: people check
 * goods by how many of what pack. The figure is the biggest thing on the line.
 */
export function QtyCell({ qty, className, children, testid }) {
  return (
    <span className={cn('block text-right tabular-nums', className)}>
      <strong className="block text-2xl font-extrabold leading-7" data-testid={testid}>{fmtNum(qty)}</strong>
      {children}
    </span>
  )
}

export function UnitCell({ label, className }) {
  const [name, size] = packSplit(label)
  return (
    <span className={cn('block min-w-0', className)} data-testid="line-unit">
      <span className="block text-base font-semibold leading-7">{name}</span>
      {size && <span className="block text-sm leading-tight">{size}</span>}
    </span>
  )
}

// The same columns on every line of a list, so they line up: item, quantity, unit, then the money at the
// end. The unit takes what is left over, which keeps the quantity beside the item however wide the page is.
// Where a line has less than 40rem (a phone, a narrow window) the item has a line of its own, with the rest
// under it: the line's own width decides, not the screen's.
const LINE_COLS = {
  plain: 'grid-cols-[2.75rem_minmax(0,1fr)_auto] [@container_(min-width:40rem)]:grid-cols-[minmax(0,22rem)_3.5rem_minmax(6.5rem,1fr)]',
  money: 'grid-cols-[2.75rem_minmax(0,1fr)_auto] [@container_(min-width:40rem)]:grid-cols-[minmax(0,22rem)_3.5rem_minmax(6.5rem,1fr)_4.5rem_5.5rem]',
  edit: 'grid-cols-[9.75rem_minmax(0,1fr)_auto] [@container_(min-width:40rem)]:grid-cols-[minmax(0,22rem)_9.75rem_minmax(6.5rem,1fr)]',
  editMoney: 'grid-cols-[9.75rem_minmax(0,1fr)_auto] [@container_(min-width:40rem)]:grid-cols-[minmax(0,22rem)_9.75rem_minmax(6.5rem,1fr)_4.5rem_5.5rem]',
}
const lineBox = 'block flex-1 min-w-0 [container-type:inline-size]'
const lineCols = (prices, editing) => cn('grid items-start gap-x-3 gap-y-1.5', LINE_COLS[editing ? (prices ? 'editMoney' : 'edit') : prices ? 'money' : 'plain'])

/** The columns' names, over the lines, where they stand side by side. */
export function LineHead({ prices = false, editing = false }) {
  return (
    <div className="[container-type:inline-size]" data-testid="line-head">
      <div className="hidden [@container_(min-width:42rem)]:flex border-b px-4 py-2 text-[13px] text-muted-foreground">
        <span className={lineBox}>
          <span className={lineCols(prices, editing)}>
            <span>Item</span>
            <span className={editing ? 'text-center' : 'text-right'}>Qty</span>
            <span>Unit</span>
            {prices && <><span className="text-right">Each</span><span className="text-right">Total</span></>}
          </span>
        </span>
      </div>
    </div>
  )
}

/**
 * One line's columns: `item` (its name and what is said about it), how many of what pack, what one costs and
 * what it comes to. `stepper` takes the figure's place while quantities are changed; `under` goes below the
 * figure; `total` can be words (No price yet).
 */
export function LineCells({ item, qty, label, prices = false, each = null, total = null, stepper = null, under, qtyTestid, qtyClass }) {
  return (
    <span className={lineBox}>
      <span className={lineCols(prices, !!stepper)}>
        <span className="block col-span-3 [@container_(min-width:40rem)]:col-span-1 min-w-0 pt-[3px]">{item}</span>
        {stepper || <QtyCell qty={qty} testid={qtyTestid} className={qtyClass}>{under}</QtyCell>}
        <UnitCell label={label} />
        {prices && <span className="hidden [@container_(min-width:40rem)]:block text-right text-sm leading-7 tabular-nums text-muted-foreground" data-testid="line-each">{each}</span>}
        {prices && (
          <span className="text-right text-base font-semibold leading-7 tabular-nums" data-testid="line-total">
            {total}
            {each && !stepper && Number(qty) !== 1 && <span className="[@container_(min-width:40rem)]:hidden block text-[13px] font-normal leading-tight text-muted-foreground">{each} each</span>}
          </span>
        )}
      </span>
    </span>
  )
}

/** A line of its own. */
export function LineRow({ className, item, qty, label, prices, each, total, stepper, under, qtyTestid, ...rest }) {
  return (
    <div {...rest} className={cn('flex px-4 py-3', className)}>
      <LineCells {...{ item, qty, label, prices, each, total, stepper, under, qtyTestid }} />
    </div>
  )
}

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
