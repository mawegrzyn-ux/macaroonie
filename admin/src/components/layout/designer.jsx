// The top row every designer has (docs/OFFICE_UI.md, the kiosk, the menu
// screen's board, receipts and tickets, the till's and the kitchen's): Back, the design's name, whether it
// is saved, Undo and Redo, the designer's own tools, and one filled Save.
//
//   const history = useUndo(draft, setDraft, { key: id })
//   <DesignerBar name={draft.name} back="Kiosk designs" onBack={...} dirty={dirty}
//     history={history} save={save} onSave={...} onDiscard={...} perm={perm}>tools</DesignerBar>
//
// Back asks first when something isn't saved (leaveGuard.jsx): the designer
// says so with useUnsavedWork(). Discard is a step like any other, so Undo
// brings back what it threw away (not when it shows what someone else saved:
// that starts a new history). Under it, why a Save didn't work, and with
// `others` ('this design') that someone else saved it under changes made here
// (freshCopy() in undoRule.js: Discard then shows theirs).

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, Redo2, Undo2 } from 'lucide-react'
import { Btn, Chip, IconBtn, Note, ViewOnly, WorkBar, errorText } from '@/components/kit'
import { useLeaveQuestion } from './leaveGuard'
import { emptyHistory, historyAfter, noted, othersSaved, stepBack, stepForward, undoKey } from './undoRule.js'

export { freshCopy, othersSaved } from './undoRule.js'

/**
 * Undo and Redo over a draft kept in state: every change made to it, by
 * anyone, is a step. `key` is the design open now: another one starts a new
 * history, so change it in the same go as the draft. `off` while the draft may
 * not change (Pepper is writing).
 * quietly(fn): fn changes the draft with no step of its own (the server's
 * tidied copy after a save, something worked out from the change before it).
 * takeIn({ draft, fresh }, fn): fn puts the server's copy on screen
 * (freshCopy() said 'take'): someone else's starts a new history.
 * startOver(fn): fn changes the draft, and there is no way back past it.
 */
export function useUndo(draft, setDraft, { key, off = false } = {}) {
  const at = useRef({ key, last: draft, history: emptyHistory(), mute: false })
  const [, redraw] = useState(0)
  useLayoutEffect(() => {
    const s = at.current
    if (s.key !== key || s.last == null) {
      at.current = { key, last: draft, history: emptyHistory(), mute: false }
      redraw(n => n + 1)
      return
    }
    if (s.last === draft) return
    const before = s.last
    s.last = draft
    if (s.mute) { s.mute = false; return }
    const next = noted(s.history, before, draft, Date.now())
    if (next !== s.history) { s.history = next; redraw(n => n + 1) }
  }, [draft, key])
  const go = step => {
    const s = at.current
    const to = off ? null : step(s.history, s.last)
    if (!to) return null
    s.history = to.history
    s.last = to.draft
    setDraft(to.draft)
    redraw(n => n + 1)
    return to.draft
  }
  const undo = () => go(stepBack)
  const redo = () => go(stepForward)
  const keys = useRef(null)
  keys.current = { undo, redo }
  useEffect(() => {
    const onKey = e => {
      const what = undoKey(e)
      // Not under a window or a question.
      if (!what || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      e.preventDefault()
      keys.current[what]()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
  const quietly = fn => {
    const s = at.current
    s.mute = true
    fn()
    // Nothing changed after all: the next change is a step again.
    setTimeout(() => { s.mute = false }, 200)
  }
  const becomes = (history, fn) => {
    if (history !== at.current.history) { at.current.history = history; redraw(n => n + 1) }
    quietly(fn)
  }
  return {
    undo, redo, quietly,
    canUndo: !off && at.current.history.past.length > 0,
    canRedo: !off && at.current.history.future.length > 0,
    takeIn: (is, fn) => becomes(historyAfter(at.current.history, is), fn),
    startOver: fn => becomes(emptyHistory(), fn),
  }
}

export function DesignerBar({ name, back, onBack, backTestid, dirty, history, save, onSave, saveOff = false, saveTestid, onDiscard, discardTestid, others, perm, children }) {
  const leave = useLeaveQuestion()
  const { canManage } = perm
  // Discard is a step like any other, unless it is how someone else's version comes on screen: a step back
  // from there would put the old draft over theirs. The page's own onDiscard then drops `others`.
  const discard = () => (others && history?.startOver ? history.startOver(onDiscard) : onDiscard())
  return (
    <div className="shrink-0">
      <WorkBar className="flex-wrap gap-1.5 office:border-b-0" title={<span className="flex items-center gap-1 min-w-0">
        <IconBtn icon={ArrowLeft} label={back} onClick={() => leave(onBack)} data-testid={backTestid} className="-ml-3" />
        <span className="truncate max-w-[9rem] sm:max-w-[11rem] xl:max-w-[24rem]" title={name}>{name}</span>
      </span>}>
        <ViewOnly perm={perm} />
        <span role="status" className="hidden md:block shrink-0">{canManage && dirty && <Chip tone="due">Not saved yet</Chip>}</span>
        {canManage && history && (
          <span className="flex items-center">
            <IconBtn icon={Undo2} label="Undo" disabled={!history.canUndo} onClick={history.undo} data-testid="designer-undo" />
            <IconBtn icon={Redo2} label="Redo" disabled={!history.canRedo} onClick={history.redo} data-testid="designer-redo" />
          </span>
        )}
        <span className="flex-1" />
        {children}
        {canManage && dirty && onDiscard && <Btn kind="quiet" disabled={save.isPending || saveOff} onClick={discard} data-testid={discardTestid} className="hidden sm:inline-flex">Discard changes</Btn>}
        {canManage && (
          <Btn kind={dirty ? 'main' : 'plain'} busy={save.isPending} disabled={!dirty || saveOff} onClick={onSave} data-testid={saveTestid}>
            {dirty ? 'Save changes' : 'Saved'}
          </Btn>
        )}
      </WorkBar>
      {save.isError && (
        <p role="alert" className="mx-4 mb-2 office:mx-6 rounded-lg border border-red-200 bg-red-50 text-red-800 px-3 py-2 text-sm" data-testid="designer-not-saved">
          <strong>Not saved.</strong> {errorText(save.error)}
        </p>
      )}
      {canManage && dirty && others && (
        <div className="px-4 pb-2 office:px-6"><Note testid="designer-others">{othersSaved(others)}</Note></div>
      )}
    </div>
  )
}
