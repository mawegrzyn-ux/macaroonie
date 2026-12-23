// The kit's window and drawer: something to finish before going on. Escape
// and a tap beside it close it, unless something was typed in it: then it
// asks first, so a slip never loses work. The keyboard stays inside while it
// is open and goes back where it was after (windowRule.js holds the rules).

import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { losesWork, outsideAction, picksSomething, windowStack, wrapFocus } from './windowRule'

const open = windowStack()
const REACH = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [contenteditable="true"], [tabindex]:not([tabindex="-1"])'

function useWindow(onClose) {
  const id = useId()
  const box = useRef(null)
  const typed = useRef(false)
  const down = useRef(false)
  const close = useRef(onClose)
  close.current = onClose
  const [asking, setAsking] = useState(false)
  function leave() {
    if (outsideAction({ typed: typed.current }) === 'ask') setAsking(true)
    else close.current()
  }
  const leaveNow = useRef(leave)
  leaveNow.current = leave
  useEffect(() => {
    const before = document.activeElement
    open.add(id)
    // The box itself, not its first field: a tablet's keyboard stays down until someone taps one.
    if (!box.current?.contains(document.activeElement)) box.current?.focus({ preventScroll: true })
    function onKey(e) {
      if (!open.isTop(id) || e.defaultPrevented) return
      if (e.key === 'Escape') { e.preventDefault(); leaveNow.current(); return }
      if (e.key !== 'Tab' || !box.current) return
      const items = [...box.current.querySelectorAll(REACH)].filter(el => el.getClientRects().length)
      const to = wrapFocus(items, document.activeElement, e.shiftKey)
      if (to) { e.preventDefault(); to.focus() }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      open.remove(id)
      document.removeEventListener('keydown', onKey)
      if (before?.isConnected && typeof before.focus === 'function') before.focus({ preventScroll: true })
    }
  }, [id])
  return {
    asking, leave,
    keep: () => setAsking(false),
    discard: () => close.current(),
    boxProps: {
      ref: box, tabIndex: -1,
      onInput: e => { if (losesWork(e.target)) typed.current = true },
      onClickCapture: e => { if (picksSomething(e.target)) typed.current = true },
    },
    // Only a press that both starts and ends beside the box: letting go there
    // after selecting words inside it is not a wish to close.
    besideProps: {
      onPointerDown: e => { down.current = e.target === e.currentTarget },
      onClick: e => { if (down.current && e.target === e.currentTarget) leave() },
    },
  }
}

function LeaveStrip({ w }) {
  if (!w.asking) return null
  return (
    <div role="alertdialog" aria-label="Close without saving?" data-testid="window-leave"
      className="shrink-0 border-t border-amber-300 bg-amber-50 text-amber-900 px-4 py-3 flex flex-wrap items-center gap-2">
      <p className="text-sm flex-1 min-w-[12rem]"><span className="font-semibold">Close without saving?</span> What you typed here is lost.</p>
      <button type="button" onClick={w.keep} autoFocus className="h-12 px-4 rounded-lg border bg-background text-foreground text-sm font-medium touch-manipulation">Keep editing</button>
      <button type="button" onClick={w.discard} className="h-12 px-4 rounded-lg bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">Close without saving</button>
    </div>
  )
}

/** A window over the page. `footer` holds its buttons; `wide` for a table or a preview. */
export function Modal({ title, onClose, children, footer, wide = false, testid }) {
  const w = useWindow(onClose)
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 p-0 sm:p-4" {...w.besideProps}
      role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} data-testid={testid}>
      <div {...w.boxProps} className={cn('w-full bg-background rounded-t-2xl sm:rounded-2xl shadow-xl flex flex-col max-h-[85vh] outline-none overflow-hidden', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b shrink-0 office:px-5 office:border-b-0 office:pb-1">
          <h2 className="text-sm font-semibold truncate office:text-lg office:font-extrabold office:whitespace-normal">{title}</h2>
          <button type="button" onClick={onClose}
            className="h-12 min-w-[48px] px-3 rounded-lg text-sm text-muted-foreground hover:bg-muted touch-manipulation shrink-0">Close</button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4 office:px-5">{children}</div>
        <LeaveStrip w={w} />
        {footer && <div className="px-4 py-3 border-t flex flex-wrap gap-2 shrink-0 office:px-5 office:py-4">{footer}</div>}
      </div>
    </div>
  )
}

/** A panel from the right (full width on a phone), scrollable. */
export function Drawer({ title, subtitle, onClose, children, footer, wide }) {
  const w = useWindow(onClose)
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : undefined} {...w.besideProps}>
      <div {...w.boxProps} className={cn('h-full w-full bg-page shadow-2xl flex flex-col outline-none', wide ? 'sm:w-[720px]' : 'sm:w-[560px]')}>
        <div className="flex items-center gap-2 px-4 min-h-14 py-1 border-b bg-background shrink-0 office:border-b-0 office:pt-3">
          <div className="flex-1 min-w-0">
            <h2 className="text-sm font-semibold truncate office:text-lg office:font-extrabold">{title}</h2>
            {subtitle && <p className="text-xs text-muted-foreground truncate">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label="Close"
            className="w-12 h-12 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-4 space-y-4">{children}</div>
        <LeaveStrip w={w} />
        {footer && <div className="px-4 py-3 border-t bg-background flex flex-wrap gap-2 shrink-0">{footer}</div>}
      </div>
    </div>
  )
}
