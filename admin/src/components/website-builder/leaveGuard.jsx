// The website's leave guard (website builder step E1, docs/WEBSITE_BUILDER.md).
// Each part of the Website page with something to save (a page builder, an
// extra page's details) says whether it has changes not saved; the page asks
// before anything that would close it (another section, another location,
// the rail's links, an extra page's Back to list), with its own question on
// the page, never a browser pop-up. A reload or a closed browser tab asks
// through beforeunload (PageBuilder.jsx). The app's sidebar and
// the search read the same listener (components/layout/leaveGuard.jsx). The
// browser's Back leaves without asking: the app has no router blocker.

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react'
import { AlertTriangle } from 'lucide-react'

const LeaveGuardContext = createContext(null)

// For the Website page: { value } for <LeaveGuardProvider>, guard(fn) to run
// fn now or after the question, and the question itself to render.
export function useLeaveGuardRoot() {
  // The parts that have changes not saved, by their id.
  const unsaved = useRef(new Set())
  const [pending, setPending] = useState(null)
  const setUnsaved = useCallback((id, on) => {
    if (on) unsaved.current.add(id)
    else unsaved.current.delete(id)
  }, [])
  const isUnsaved = useCallback(() => unsaved.current.size > 0, [])
  const guard = useCallback(fn => {
    if (unsaved.current.size) setPending(() => fn)
    else fn()
  }, [])
  const value = useMemo(() => ({ setUnsaved, isUnsaved, guard }), [setUnsaved, isUnsaved, guard])
  // Leaving doesn't clear what was reported: a part that closes stops
  // reporting itself, one that stays open still has its changes.
  const question = pending && (
    <LeaveQuestion
      onStay={() => setPending(null)}
      onLeave={() => { const fn = pending; setPending(null); fn() }} />
  )
  return { value, guard, question }
}

export function LeaveGuardProvider({ value, children }) {
  return <LeaveGuardContext.Provider value={value}>{children}</LeaveGuardContext.Provider>
}

// For a part with something to save: report whether it has changes not saved.
export function useReportUnsaved(dirty) {
  const ctx = useContext(LeaveGuardContext)
  const id = useId()
  useEffect(() => { ctx?.setUnsaved(id, !!dirty) }, [ctx, id, dirty])
  useEffect(() => () => ctx?.setUnsaved(id, false), [ctx, id])
}

// For anything inside the Website page that closes a part.
export function useGuard() {
  const ctx = useContext(LeaveGuardContext)
  return ctx ? ctx.guard : (fn => fn())
}

// Whether any part has changes not saved now (Publish says so).
export function useUnsavedCheck() {
  const ctx = useContext(LeaveGuardContext)
  return ctx ? ctx.isUnsaved : () => false
}

function LeaveQuestion({ onStay, onLeave }) {
  const boxRef = useRef(null)
  const stayRef = useRef(null)
  const stay = useRef(onStay)
  stay.current = onStay
  // Focus on Keep editing once, kept inside the question while it is open
  // (Tab and Shift+Tab go round its buttons), and back where it was after.
  // Escape is taken first, so the block settings under it don't close too.
  useEffect(() => {
    const before = document.activeElement
    stayRef.current?.focus()
    function onKey(e) {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        stay.current()
        return
      }
      if (e.key !== 'Tab' || !boxRef.current) return
      const items = [...boxRef.current.querySelectorAll('button')]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      const inside = boxRef.current.contains(document.activeElement)
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (before && before.isConnected && typeof before.focus === 'function') before.focus()
    }
  }, [])
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onStay}>
      <div ref={boxRef} role="alertdialog" aria-modal="true" aria-labelledby="leave-q-title" aria-describedby="leave-q-text"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto bg-background rounded-xl border shadow-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 id="leave-q-title" className="text-base font-semibold">Leave without saving?</h2>
            <p id="leave-q-text" className="text-sm text-muted-foreground">
              Your changes on this page aren&apos;t saved. If you leave now, they&apos;re lost.
            </p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={stayRef} type="button" onClick={onStay}
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
            Keep editing
          </button>
          <button type="button" onClick={onLeave}
            className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
            Leave without saving
          </button>
        </div>
      </div>
    </div>
  )
}
