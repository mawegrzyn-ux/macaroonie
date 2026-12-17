// components/ai/PepperAssist.jsx (pepper, public)
//
// "Write with Pepper" in a designer: the parts every designer shares (the
// Pepper in the designers spec, 2.0 and 4.2; the email designer was the
// first, components/emails/). Pepper's answer is a proposal: it goes into the
// designer's draft as unsaved changes, and Save stays the only save.
//
//   usePepperProposal({ draft, setDraft, loadKey, loaded, setNote, send })
//     -> { ask(scope, opts), writing, done, edited, undo(), close(), stop() }
//     ask calls send(draft, scope, opts), the designer's own POST, which
//     resolves { next, changed, notes }: next is the draft with Pepper's
//     words in. It is put in only while the same design is open
//     (loaded.current === the loadKey the ask began with, the save's own
//     guard), the person hasn't pressed Stop waiting and the draft is still
//     the one sent (the designer is read only while Pepper writes, so that
//     holds unless the design was switched). done lasts until Save, a load
//     (another design, a new loadKey), the next answer put in, Undo or Close;
//     editing does not end it, and Undo then takes the edits out too. A
//     designer changes loadKey wherever it replaces the draft from outside,
//     and calls close() on Save and on Discard (guard rail 16). An ask leaves
//     done (and the note line) where they are, greyed out while Pepper
//     writes: a failed or stopped ask changes nothing, so its Undo still
//     holds. writing is { ...opts, key, sent, scope, id } while an ask waits.
//   AskRow      the quick words (picks: ASSIST_PICKS), the brief (up to max:
//               BRIEF_MAX characters) and Write it; with fillTick, an "Also
//               fill empty boxes" tick, off until ticked, whose value goes to
//               onWrite(brief, { fillEmpty }) (2.0.1); with onStop, Stop
//               waiting beside Write it while this row's ask is the one waited for.
//   PepperStrip under the designer's top bar: Pepper is writing... with Stop
//               waiting for an ask of waitScope (an ask for one box waits in
//               its own row), then summary(changed) and saveLine, the notes
//               (three, then Show N more; below 1015 px every note is behind
//               Show N notes, so the edit pane keeps the screen), Undo
//               Pepper's words and Close. testId names every part
//               (testId-writing, -stop, -done, -notes, -more, -undo, -edited, -close).
//   failWords(e), WAIT_WORDS, STOPPED_WORDS   the words for a failed or stopped ask.
//
// The rule that decides what may change is each designer's, on the server,
// through applyBoxes() (shared/pepperAssist.js); nothing here trusts the model.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { ASSIST_PICKS, BRIEF_MAX, addToBrief } from '@shared/pepperAssist.js'

export const WAIT_WORDS = ASSISTANT_NAME + ' took too long to answer. Nothing was changed: try again.'
export const STOPPED_WORDS = 'Stopped waiting. ' + ASSISTANT_NAME + '\'s answer won\'t be put in (it still counts towards the AI allowance).'
const NOTES_SHOWN = 3

/** The words for an ask that failed. The draft is never changed by one. */
export function failWords(e) {
  const said = e?.body?.error
  if (typeof said === 'string' && said.trim()) return said
  // nginx's 504 page, a 502 with no body, or no answer at all (fetch's TypeError).
  if (e instanceof TypeError || e?.status === 502 || e?.status === 504) return WAIT_WORDS
  if (e?.status) return ASSISTANT_NAME + ' couldn\'t answer (error ' + e.status + '). Nothing was changed: try again.'
  return e?.message || WAIT_WORDS
}

/**
 * A designer's ask: see the file's header. loaded is the designer's ref of
 * the design now open (its loadKey once loaded); send(draft, scope, opts)
 * posts the draft and resolves { next, changed, notes }.
 */
export function usePepperProposal({ draft, setDraft, loadKey, loaded, setNote, send }) {
  const [writing, setWriting] = useState(null)   // { ...opts, key, sent, scope, id }
  const [done, setDone] = useState(null)         // { id, before, after, changed, notes }
  const seq = useRef(0)
  const waiting = useRef(null)                   // the id of the ask whose answer is still wanted
  const now = useRef(draft)
  now.current = draft

  // Another design or a reload: what Pepper wrote belongs to the design that
  // was open, and an answer still on its way is dropped.
  useEffect(() => {
    waiting.current = null
    setWriting(null)
    setDone(null)
  }, [loadKey])

  /** Resolves true when the answer was put in the draft. */
  async function ask(scope, opts = {}) {
    if (!draft || waiting.current) return false
    const id = ++seq.current
    const w = { ...opts, key: loadKey, sent: JSON.stringify(draft), scope, id }
    waiting.current = id
    setWriting(w)
    try {
      const res = await send(draft, scope, opts)
      if (waiting.current !== id) return false
      waiting.current = null
      setWriting(null)
      if (loaded.current !== w.key || JSON.stringify(now.current) !== w.sent) return false
      const next = res?.next
      setDone({ id, before: now.current, after: JSON.stringify(next), changed: res?.changed || [], notes: res?.notes || [] })
      setNote(null)
      setDraft(next)
      return true
    } catch (e) {
      if (waiting.current !== id) return false
      waiting.current = null
      setWriting(null)
      if (loaded.current === w.key) setNote({ kind: 'error', text: failWords(e) })
      return false
    }
  }

  function undo() {
    if (!done) return
    setDraft(done.before)
    setDone(null)
  }

  function close() { setDone(null) }

  function stop() {
    if (!waiting.current) return
    waiting.current = null
    setWriting(null)
    setNote({ kind: 'info', text: STOPPED_WORDS })
  }

  const edited = useMemo(() => !!done && JSON.stringify(draft) !== done.after, [draft, done])

  return { ask, writing, done, edited, undo, close, stop }
}

/**
 * What to write: the quick words, the brief and Write it. The brief is the
 * row's own; writing: this row's ask is the one Pepper is writing; busy: any
 * ask is (one at a time). onStop: Stop waiting beside Write it while this
 * row's ask is the one being written (a box's row; the whole design's wait
 * is in PepperStrip). fillTick: the "Also fill empty boxes" tick (2.0.1),
 * off until ticked; onWrite(brief, { fillEmpty }).
 */
export function AskRow({ placeholder, onWrite, onStop, writing = false, busy = false, testId, picks = ASSIST_PICKS, max = BRIEF_MAX, fillTick = false }) {
  const [brief, setBrief] = useState('')
  const [fillEmpty, setFillEmpty] = useState(false)
  const ready = !!brief.trim()
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick words">
        {picks.map(p => (
          <button key={p.label} type="button" disabled={busy} data-pick={p.label}
            onClick={() => setBrief(b => addToBrief(b, p.words))}
            className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation disabled:opacity-50">
            {p.label}
          </button>
        ))}
      </div>
      <textarea value={brief} rows={2} maxLength={max} readOnly={busy}
        onChange={e => setBrief(e.target.value.slice(0, max))}
        aria-label={'What should ' + ASSISTANT_NAME + ' write?'} placeholder={placeholder}
        data-testid={testId && testId + '-brief'}
        className="w-full min-h-[48px] border rounded-md px-3 py-2 text-sm bg-background touch-manipulation" />
      {fillTick && (
        <label className="min-h-[48px] inline-flex items-center gap-2 text-sm touch-manipulation">
          <input type="checkbox" checked={fillEmpty} disabled={busy} onChange={e => setFillEmpty(e.target.checked)}
            data-testid={testId && testId + '-fill'} className="w-5 h-5 touch-manipulation" />
          Also fill empty boxes
        </label>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={() => onWrite(brief.trim(), { fillEmpty: fillTick && fillEmpty })} disabled={!ready || busy}
          data-testid={testId && testId + '-write'}
          className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
          {writing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          {writing ? ASSISTANT_NAME + ' is writing...' : 'Write it'}
        </button>
        {writing && onStop && (
          <button type="button" onClick={onStop} data-testid={testId && testId + '-stop'}
            className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation">
            Stop waiting
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * Under the designer's top bar: the whole design's wait with Stop waiting,
 * then what Pepper wrote with Undo and Close. pepper: usePepperProposal()'s
 * result. waitScope: the ask whose wait shows here (the whole design's).
 * summary(changed): what Pepper wrote, in the designer's words; saveLine:
 * what Save will do, after it. undoLabel: the Undo button's words ("Undo
 * the new order" for the till's reorder). wide: the designer is 1015 px or
 * wider; below that the strip stays short (every note behind Show N notes,
 * the list held to a sixth of the screen, the button just Undo), so the
 * edit pane under it keeps the screen.
 */
export function PepperStrip({ pepper, wide = true, testId = 'pepper', waitScope = 'design', summary, saveLine,
  undoLabel = 'Undo ' + ASSISTANT_NAME + '\'s words' }) {
  const [all, setAll] = useState(false)
  const id = part => testId + '-' + part
  // An ask for one box waits in its own row (AskRow's Stop waiting), with the
  // last answer's strip kept below, so nothing above the box moves.
  if (pepper.writing?.scope === waitScope) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="status" data-testid={id('writing')}>
        <span className="text-sm inline-flex items-center gap-1.5">
          <Loader2 className="w-4 h-4 animate-spin" />{ASSISTANT_NAME} is writing...
        </span>
        <button type="button" onClick={pepper.stop} data-testid={id('stop')}
          className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation">
          Stop waiting
        </button>
      </div>
    )
  }
  const done = pepper.done
  if (!done) return null
  const words = [summary ? summary(done.changed) : ASSISTANT_NAME + ' wrote new words.', saveLine].filter(Boolean).join(' ')
  // Kept while Pepper writes one box (greyed out, its buttons off) until the answer replaces it.
  const busy = !!pepper.writing
  const notes = done.notes || []
  const first = wide ? NOTES_SHOWN : 0
  const shown = all ? notes : notes.slice(0, first)
  const more = notes.length - first
  const list = shown.length > 0 && (
    <ul className={cn('list-disc ml-5 space-y-1 text-xs text-muted-foreground', !wide && 'max-h-[15vh] overflow-y-auto')}
      data-testid={id('notes')}>
      {shown.map((n, i) => <li key={i}>{n}</li>)}
    </ul>
  )
  const close = (
    <button type="button" onClick={pepper.close} aria-label="Close" disabled={busy} data-testid={id('close')}
      className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation disabled:opacity-50',
        wide ? '-mt-2 -mr-2' : 'ml-auto')}>
      <X className="w-4 h-4" />
    </button>
  )
  // Below 1015 px Close sits at the end of the button row, so the words take the strip's whole width.
  const buttons = (
    <div className={cn('flex items-center gap-2', wide && 'flex-wrap')}>
      {more > 0 && (
        <button type="button" onClick={() => setAll(a => !a)} aria-expanded={all} disabled={busy} data-testid={id('more')}
          className={cn('min-h-[48px] rounded-md text-sm text-primary hover:bg-accent touch-manipulation disabled:opacity-50', wide ? 'px-3' : 'px-2 whitespace-nowrap')}>
          {wide
            ? (all ? 'Show fewer' : 'Show ' + more + ' more')
            : (all ? 'Hide the notes' : 'Show ' + more + (more === 1 ? ' note' : ' notes'))}
        </button>
      )}
      {/* Below 1015 px just Undo, so the row stays one line beside Show N notes and Close. */}
      <button type="button" onClick={pepper.undo} disabled={busy} data-testid={id('undo')}
        aria-label={undoLabel}
        className={cn('min-h-[48px] rounded-md border bg-background text-sm hover:bg-accent touch-manipulation disabled:opacity-50', wide ? 'px-3' : 'px-4 whitespace-nowrap')}>
        {wide ? undoLabel : 'Undo'}
      </button>
      {!wide && close}
    </div>
  )
  const edited = pepper.edited && (
    <p className="text-xs text-muted-foreground" data-testid={id('edited')}>
      This also takes out what you changed after {ASSISTANT_NAME} wrote.
    </p>
  )
  if (!wide) {
    // Short, so the edit pane under it keeps the screen: the words, the notes
    // folded (held to a sixth of the screen when shown), one row of buttons.
    return (
      <div className={cn('rounded-md border border-primary/30 bg-primary/5 p-2 space-y-1', busy && 'opacity-60')} role="status" data-testid={id('done')}>
        <p className="text-xs">{words}</p>
        {list}
        {buttons}
        {edited}
      </div>
    )
  }
  return (
    <div className={cn('rounded-md border border-primary/30 bg-primary/5 p-3 flex items-start gap-2', busy && 'opacity-60')} role="status" data-testid={id('done')}>
      <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-sm">{words}</p>
        {list}
        {buttons}
        {edited}
      </div>
      {close}
    </div>
  )
}
