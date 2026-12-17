// components/emails/PepperAssist.jsx (emails)
//
// Pepper writes words in the guest email designer (the Pepper assist spec
// 7.1, 7.2, 7.3.8 and 7.5.5). Two places: Write the email with Pepper in the
// designer's header bar (the subject, the inbox line and every heading, text,
// button and footer) and Write this with Pepper under a text or footer
// block's words (BlockInspector.jsx). Words only: pictures, links, the
// details, the look and the blocks themselves never change.
//
//   usePepperWords({ api, draft, setDraft, loadKey, loaded, venueId, kind, setNote })
//     -> { ask(scope, { blockId, brief }), writing, done, edited, undo(), close(), stop() }
//     ask posts the draft to POST /api/ai/email-templates/words and loads the
//     proposal into the draft as unsaved changes: Save stays the only save.
//     The answer is put in only while the same email is open (loaded.current,
//     the save's own guard), the person hasn't pressed Stop waiting and the
//     draft is still the one sent (the editor is read only while Pepper
//     writes, so that holds unless the email was switched). done lasts until
//     Save, a load (another email, location or Reset), the next ask, Undo or
//     Close; editing does not end it, and Undo then takes the edits out too.
//   AskRow      the brief (up to BRIEF_MAX characters), the four quick words
//               that add their sentence to it (ASSIST_PICKS, addToBrief() in
//               shared/emailAssist.js) and Write it.
//   PepperStrip under the header bar: Pepper is writing... with Stop waiting,
//               then what Pepper wrote, its notes (three, then Show N more),
//               Undo Pepper's words and Close.
//   failWords(e) the words for a failed ask (7.3.8): the server's, else the
//               long wait's for a 502 or 504 without a body or no answer.
//
// The rule that decides what may change is shared/emailAssist.js
// (applyWords(), on the server); nothing here trusts the model.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Loader2, Sparkles, X } from 'lucide-react'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { ASSIST_PICKS, BRIEF_MAX, addToBrief } from '@shared/emailAssist.js'

export const WAIT_WORDS = ASSISTANT_NAME + ' took too long to answer. Nothing was changed: try again.'
export const STOPPED_WORDS = 'Stopped waiting. ' + ASSISTANT_NAME + '\'s answer won\'t be put in (it still counts towards the AI allowance).'
const NOTES_SHOWN = 3

/** The words for an ask that failed (7.3.8). The draft is never changed by one. */
export function failWords(e) {
  const said = e?.body?.error
  if (typeof said === 'string' && said.trim()) return said
  // nginx's 504 page, a 502 with no body, or no answer at all (fetch's TypeError).
  if (e instanceof TypeError || e?.status === 502 || e?.status === 504) return WAIT_WORDS
  if (e?.status) return ASSISTANT_NAME + ' couldn\'t answer (error ' + e.status + '). Nothing was changed: try again.'
  return e?.message || WAIT_WORDS
}

// 'a', 'a and b', 'a, b and c'.
function andList(parts) {
  return parts.length <= 1 ? (parts[0] || '') : parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]
}

/** "Pepper wrote new words for the subject, the inbox line and 3 blocks. ..." from the answer's changed list. */
export function wroteWords(changed) {
  const list = Array.isArray(changed) ? changed : []
  const parts = []
  if (list.some(c => c.where === 'subject')) parts.push('the subject')
  if (list.some(c => c.where === 'preheader')) parts.push('the inbox line')
  const blocks = list.filter(c => c.where === 'block')
  if (blocks.length === 1) parts.push(blocks[0].name || 'a block')
  else if (blocks.length > 1) parts.push(blocks.length + ' blocks')
  return ASSISTANT_NAME + ' wrote new words for ' + (andList(parts) || 'the email') + '. Not saved: check them in the preview, then Save.'
}

/**
 * The designer's ask: see the file's header. kind is the kind object (its
 * id is sent); loaded is the designer's ref of the email now open.
 */
export function usePepperWords({ api, draft, setDraft, loadKey, loaded, venueId, kind, setNote }) {
  const [writing, setWriting] = useState(null)   // { key, sent, scope, blockId, id }
  const [done, setDone] = useState(null)         // { id, before, after, changed, notes }
  const seq = useRef(0)
  const waiting = useRef(null)                   // the id of the ask whose answer is still wanted
  const now = useRef(draft)
  now.current = draft

  // Another email, location or a Reset: what Pepper wrote belongs to the
  // email that was open, and an answer still on its way is dropped.
  useEffect(() => {
    waiting.current = null
    setWriting(null)
    setDone(null)
  }, [loadKey])

  /** Resolves true when the answer was put in the draft. */
  async function ask(scope, { blockId = null, brief }) {
    if (!kind || !draft || waiting.current) return false
    const id = ++seq.current
    const w = { key: loadKey, sent: JSON.stringify(draft), scope, blockId: scope === 'block' ? blockId : null, id }
    waiting.current = id
    setWriting(w)
    setDone(null)
    setNote(null)
    try {
      const res = await api.post('/ai/email-templates/words', {
        venue_id: venueId, kind: kind.id,
        subject: draft.subject, preheader: draft.preheader, design: draft.design,
        scope, block_id: w.blockId, brief,
      })
      if (waiting.current !== id) return false
      waiting.current = null
      setWriting(null)
      if (loaded.current !== w.key || JSON.stringify(now.current) !== w.sent) return false
      const p = res?.proposal || {}
      const next = { subject: p.subject ?? '', preheader: p.preheader ?? '', design: p.design }
      setDone({ id, before: now.current, after: JSON.stringify(next), changed: res.changed || [], notes: res.notes || [] })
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
 * What to write: the four quick words, the brief and Write it. The brief is
 * the row's own; writing: this row's ask is the one Pepper is writing; busy:
 * any ask is (one at a time).
 */
export function AskRow({ placeholder, onWrite, writing = false, busy = false, testId }) {
  const [brief, setBrief] = useState('')
  const ready = !!brief.trim()
  return (
    <div className="space-y-2" data-testid={testId}>
      <div className="flex flex-wrap gap-2" role="group" aria-label="Quick words">
        {ASSIST_PICKS.map(p => (
          <button key={p.label} type="button" disabled={busy} data-pick={p.label}
            onClick={() => setBrief(b => addToBrief(b, p.words))}
            className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation disabled:opacity-50">
            {p.label}
          </button>
        ))}
      </div>
      <textarea value={brief} rows={2} maxLength={BRIEF_MAX} readOnly={busy}
        onChange={e => setBrief(e.target.value.slice(0, BRIEF_MAX))}
        aria-label={'What should ' + ASSISTANT_NAME + ' write?'} placeholder={placeholder}
        data-testid={testId && testId + '-brief'}
        className="w-full min-h-[48px] border rounded-md px-3 py-2 text-sm bg-background touch-manipulation" />
      <button type="button" onClick={() => onWrite(brief.trim())} disabled={!ready || busy}
        data-testid={testId && testId + '-write'}
        className="h-12 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium inline-flex items-center gap-1.5 disabled:opacity-50 touch-manipulation">
        {writing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
        {writing ? ASSISTANT_NAME + ' is writing...' : 'Write it'}
      </button>
    </div>
  )
}

/** Under the header bar: the wait with Stop waiting, then what Pepper wrote with Undo and Close. */
export function PepperStrip({ pepper }) {
  const [all, setAll] = useState(false)
  if (pepper.writing) {
    return (
      <div className="flex flex-wrap items-center gap-2" role="status" data-testid="email-pepper-writing">
        <span className="text-sm inline-flex items-center gap-1.5">
          <Loader2 className="w-4 h-4 animate-spin" />{ASSISTANT_NAME} is writing...
        </span>
        <button type="button" onClick={pepper.stop} data-testid="email-pepper-stop"
          className="min-h-[48px] px-3 rounded-md border text-sm hover:bg-accent touch-manipulation">
          Stop waiting
        </button>
      </div>
    )
  }
  const done = pepper.done
  if (!done) return null
  const notes = done.notes || []
  const shown = all ? notes : notes.slice(0, NOTES_SHOWN)
  const more = notes.length - NOTES_SHOWN
  return (
    <div className="rounded-md border border-primary/30 bg-primary/5 p-3 flex items-start gap-2" role="status" data-testid="email-pepper-done">
      <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-primary" />
      <div className="flex-1 min-w-0 space-y-2">
        <p className="text-sm">{wroteWords(done.changed)}</p>
        {shown.length > 0 && (
          <ul className="list-disc ml-5 space-y-1 text-xs text-muted-foreground" data-testid="email-pepper-notes">
            {shown.map((n, i) => <li key={i}>{n}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {more > 0 && (
            <button type="button" onClick={() => setAll(a => !a)} aria-expanded={all} data-testid="email-pepper-more"
              className="min-h-[48px] px-3 rounded-md text-sm text-primary hover:bg-accent touch-manipulation">
              {all ? 'Show fewer' : 'Show ' + more + ' more'}
            </button>
          )}
          <button type="button" onClick={pepper.undo} data-testid="email-pepper-undo"
            className="min-h-[48px] px-3 rounded-md border bg-background text-sm hover:bg-accent touch-manipulation">
            Undo {ASSISTANT_NAME}&apos;s words
          </button>
        </div>
        {pepper.edited && (
          <p className="text-xs text-muted-foreground" data-testid="email-pepper-edited">
            This also takes out what you changed after {ASSISTANT_NAME} wrote.
          </p>
        )}
      </div>
      <button type="button" onClick={pepper.close} aria-label="Close" data-testid="email-pepper-close"
        className="w-12 h-12 shrink-0 -mt-2 -mr-2 inline-flex items-center justify-center rounded-md hover:bg-accent touch-manipulation">
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}
