// The office asks before a move drops work not saved (rules: leaveRule.js).
//
// A page says it holds some with useUnsavedWork(dirty): a beforeunload
// listener while `dirty`, the app's one signal for it, read by
// leaveGuarded(window) (shared/signIn.js). The designers that add such a
// listener themselves are read the same way.
//
// AppShell holds the question (useLeaveGuardRoot()). The menu's links and a
// page picked in the search go through useShellLeave(); a page asks for a
// link of its own with useLeaveQuestion().
//
// Not asked: the browser's Back and Forward (BrowserRouter has no blocker),
// other links inside a page, and the phone pages (no provider there: moves go
// at once). A reload and a closed tab get the browser's own question. Another
// restaurant and signing out are asked about here first (goNow()).

import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useLocation, useNavigate } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { leaveGuarded } from '@shared/signIn.js'
import { ANSWER_AFTER_MS, LEAVE_QUESTION, holdLeave, keptText, leavesPage, plainClick, goer } from './leaveRule.js'

/** Runs a move that takes the whole page away, with no question from the browser (leaveRule.js goer()): ask first. */
export const goNow = typeof window === 'undefined' ? go => go() : goer(window)

// ask(go): true when the question is up and `go` waits for Leave without
// saving; false when nothing is unsaved and the caller goes by itself.
const LeaveContext = createContext(null)

// The onLeave of each part holding work not saved.
const leavers = new Set()

// Work kept in memory while people move about the office (the rota's drafts of
// other weeks): only taking the whole page away loses it.
const keepers = new Set()
/** For a module that keeps such work: `what()` names it ("The rota"), or gives null while there is none. */
export function keptWork(what) { keepers.add(what) }

/** Whether a fresh start of the whole page would lose something now: this page's, or kept from another. */
export const holdsWork = () => typeof window !== 'undefined' && (leaveGuarded(window) || [...keepers].some(what => what()))

/**
 * For a page with something to save: `dirty` is what puts "Unsaved changes" on
 * its screen. While true, the shell asks before it leaves the page, a reload
 * or a closed tab asks, and the sign-in renewal stays put.
 *
 * `onLeave` (optional) runs on Leave without saving, just before the move: for
 * a draft kept somewhere that outlives the page (the rota's), so that "they're
 * lost" is true.
 */
export function useUnsavedWork(dirty, onLeave) {
  const leave = useRef(onLeave)
  leave.current = onLeave
  // A layout effect: the listener is on before the change is on screen.
  useLayoutEffect(() => {
    if (!dirty || typeof window === 'undefined') return undefined
    // Its own functions, so two parts can hold at once.
    const hold = e => holdLeave(e)
    const drop = () => leave.current?.()
    window.addEventListener('beforeunload', hold)
    leavers.add(drop)
    return () => {
      window.removeEventListener('beforeunload', hold)
      leavers.delete(drop)
    }
  }, [dirty])
}

/** For a page's own link that closes its editor: leave(go) runs `go` at once, or after the question. */
export function useLeaveQuestion() {
  const ask = useContext(LeaveContext)
  return useCallback(go => { if (!ask || !ask(go)) go() }, [ask])
}

/**
 * For the shell's own moves. link(to): the onClick of a link to `to`.
 * held(to, go): for a move made in code, true when it waits for the question,
 * false when the caller should go by itself.
 */
export function useShellLeave() {
  const ask = useContext(LeaveContext)
  const location = useLocation()
  const navigate = useNavigate()
  return useMemo(() => ({
    link: to => e => {
      if (!ask || !plainClick(e) || !leavesPage(location, to)) return
      if (ask(() => navigate(to))) e.preventDefault()
    },
    held: (to, go) => !!ask && leavesPage(location, to) && ask(go),
  }), [ask, location, navigate])
}

/** For AppShell: `ask` for LeaveGuardProvider's value, and the question to draw. */
export function useLeaveGuardRoot() {
  const [pending, setPending] = useState(null) // { go, text }
  const { pathname, search } = useLocation()
  // `everything`: the move takes the whole page away, so what is kept goes too.
  const ask = useCallback((go, { everything = false } = {}) => {
    if (typeof window === 'undefined') return false
    const kept = everything ? [...keepers].map(what => what()).filter(Boolean) : []
    const here = leaveGuarded(window)
    if (!here && !kept.length) return false
    setPending({ go, text: here ? LEAVE_QUESTION.text : keptText(kept) })
    return true
  }, [])
  // The page changed under the question (the browser's Back).
  useEffect(() => { setPending(null) }, [pathname, search])
  const question = pending && (
    <LeaveQuestion text={pending.text}
      onStay={() => setPending(null)}
      onLeave={() => {
        const { go } = pending
        setPending(null)
        for (const drop of [...leavers]) { try { drop() } catch { /* one part never stops the move */ } }
        go()
      }} />
  )
  return { ask, question }
}

export function LeaveGuardProvider({ value, children }) {
  return <LeaveContext.Provider value={value}>{children}</LeaveContext.Provider>
}

// Over the menu's panel (z-30), windows and Pepper's drawer (z-50); under a
// shared device's Who is this? (z-70) and the sign-in renewal box (z-200).
function LeaveQuestion({ text, onStay, onLeave }) {
  const boxRef = useRef(null)
  // It opens under the finger that asked: the second tap of a double tap answers nothing.
  const openedAt = useRef(Date.now())
  const answer = fn => () => { if (Date.now() - openedAt.current >= ANSWER_AFTER_MS) fn() }
  const stayRef = useRef(null)
  const stay = useRef(onStay)
  stay.current = onStay
  // Focus starts on Keep editing, stays inside while the question is open and
  // goes back after. Escape means stay, taken first so nothing under it closes.
  useEffect(() => {
    const before = document.activeElement
    stayRef.current?.focus()
    function onKey(e) {
      const box = boxRef.current
      if (!box) return
      // A window opened over the question (the sign-in renewal box) keeps its own keys.
      const over = document.activeElement?.closest?.('[role="dialog"], [role="alertdialog"]')
      if (over && over !== box) return
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopImmediatePropagation()
        stay.current()
        return
      }
      if (e.key !== 'Tab') return
      const items = [...box.querySelectorAll('button')]
      if (!items.length) return
      const first = items[0], last = items[items.length - 1]
      const inside = box.contains(document.activeElement)
      if (e.shiftKey && (!inside || document.activeElement === first)) { e.preventDefault(); last.focus() }
      else if (!e.shiftKey && (!inside || document.activeElement === last)) { e.preventDefault(); first.focus() }
    }
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      if (before && before.isConnected && typeof before.focus === 'function') before.focus()
    }
  }, [])
  return createPortal(
    <div className="fixed inset-0 z-[55] bg-black/40 flex items-center justify-center p-4" onClick={answer(onStay)} data-testid="leave-question">
      <div ref={boxRef} role="alertdialog" aria-modal="true" aria-labelledby="office-leave-title" aria-describedby="office-leave-text"
        onClick={e => e.stopPropagation()}
        className="w-full max-w-md max-h-[85vh] overflow-y-auto bg-background rounded-xl border shadow-xl p-5 space-y-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
          <div className="space-y-1">
            <h2 id="office-leave-title" className="text-base font-semibold">{LEAVE_QUESTION.title}</h2>
            <p id="office-leave-text" className="text-sm text-muted-foreground">{text}</p>
          </div>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <button ref={stayRef} type="button" onClick={answer(onStay)} data-testid="leave-stay"
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium hover:bg-accent touch-manipulation">
            {LEAVE_QUESTION.stay}
          </button>
          <button type="button" onClick={answer(onLeave)} data-testid="leave-go"
            className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
            {LEAVE_QUESTION.leave}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
