// What a guest does on a customer display (docs/CUSTOMER_DISPLAY.md 3 and 5): types an
// email address, signs, or answers a question, over the whole screen. What they type
// or draw is this sheet's own state and nothing else's: the sheet goes, and it is gone.
// DisplayApp.jsx takes the sheet away when the order changes; a minute untouched
// clears it here (a sheet the guest opened closes, one staff asked for starts again).

import { useEffect, useRef, useState } from 'react'
import { cleanSignature, ENTRY_IDLE_MS, SIGNATURE } from '@shared/customerDisplay.js'
import { isEmail } from '@shared/kiosk.js'
import { MAIL_ROWS, mailEnds } from '../lib/emailKeys.js'
import { sendEntry } from './store.js'

const DONE_MS = 4000

/** Clears after ENTRY_IDLE_MS with nobody touching the screen. */
function useIdle(onIdle, on = true) {
  const fn = useRef(onIdle)
  fn.current = onIdle
  useEffect(() => {
    if (!on) return undefined
    let t
    const again = () => { clearTimeout(t); t = setTimeout(() => fn.current(), ENTRY_IDLE_MS) }
    again()
    window.addEventListener('pointerdown', again, true)
    window.addEventListener('keydown', again, true)
    return () => { clearTimeout(t); window.removeEventListener('pointerdown', again, true); window.removeEventListener('keydown', again, true) }
  }, [on])
}

/** Sends once, says what came of it, and closes. */
function useSend({ base, onClose, onSent, onSending, onFailed }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [said, setSaid] = useState(null)
  const alive = useRef(true)
  useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
  const send = async (body, words) => {
    if (busy) return
    setBusy(true)
    setError(null)
    onSending?.()
    const r = await sendEntry({ ...base, ...body })
    if (!alive.current) return
    setBusy(false)
    if (r.over) return onClose()
    if (!r.ok) { onFailed?.(); return setError(r.error) }
    if (!words) return onClose()
    setSaid(words(r))
    onSent?.()
    setTimeout(() => { if (alive.current) onClose() }, DONE_MS)
  }
  return { busy, error, said, send }
}

const Said = ({ children }) => <div className="cd-sheet cd-sheet-said" role="status" data-testid="cd-said">{children}</div>

function No({ asked, send, busy, onClose, words = 'No thanks' }) {
  return <button type="button" className="cd-button" disabled={busy} data-testid="cd-no" onClick={() => (asked ? send({ kind: 'none' }) : onClose())}>{words}</button>
}

export function EmailSheet({ purpose, title, news, newsText, base, asked, onClose, onSent, onSending, onFailed }) {
  const [value, setValue] = useState('')
  const [agreed, setAgreed] = useState(false)
  const { busy, error, said, send } = useSend({ base, onClose, onSent, onSending, onFailed })
  const newsletter = purpose === 'newsletter'
  useIdle(() => { setValue(''); setAgreed(false); if (!asked) onClose() }, !said)
  const type = t => setValue(v => (v + t).slice(0, 254))
  const ok = isEmail(value) && (!newsletter || agreed)
  const go = () => {
    if (!ok) return
    send({ kind: purpose, email: value, agreed }, r => (newsletter ? 'Thank you. You are on the list.'
      : r.sent_to ? 'Your receipt is on its way to ' + r.sent_to : 'Your receipt will be sent once the order is paid'))
  }
  // The end of a long address stays in sight.
  const box = useRef(null)
  useEffect(() => { if (box.current) box.current.scrollLeft = box.current.scrollWidth }, [value])
  // A keyboard plugged in types too.
  const keys = useRef(null)
  keys.current = e => {
    if (e.ctrlKey || e.metaKey || e.altKey || said || busy) return
    if (e.key === 'Enter') go()
    else if (e.key === 'Backspace') setValue(v => v.slice(0, -1))
    else if (/^[\x21-\x7e]$/.test(e.key)) type(e.key)
  }
  useEffect(() => {
    const on = e => keys.current(e)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [])
  if (said) return <Said>{said}</Said>
  return (
    <div className="cd-sheet" data-testid="cd-email-sheet">
      <div className="cd-ask">{title}</div>
      <div ref={box} className="cd-field cd-typed" data-testid="cd-email-value">{value ? <span>{value}</span> : <span className="cd-hint">name@example.com</span>}<span className="cd-caret" aria-hidden="true" /></div>
      <div className="cd-keys">
        {MAIL_ROWS.map(r => <div key={r} className="cd-key-row">{[...r].map(k => <button key={k} type="button" className="cd-key" data-key={k} onClick={() => type(k)}>{k}</button>)}</div>)}
        <div className="cd-key-row">
          {['@', '.', '-', '_', '+'].map(k => <button key={k} type="button" className="cd-key" data-key={k} disabled={k === '@' && value.includes('@')} onClick={() => type(k)}>{k}</button>)}
          <button type="button" className="cd-key cd-key-wide" data-key="del" onClick={() => setValue(v => v.slice(0, -1))}>Delete</button>
        </div>
        <div className="cd-key-row">{mailEnds(value).map(k => <button key={k} type="button" className="cd-key cd-key-end" data-key={k} onClick={() => type(k)}>{k}</button>)}</div>
      </div>
      {(newsletter || news) && newsText && (
        <button type="button" role="checkbox" aria-checked={agreed} className="cd-agree" data-testid="cd-agree" onClick={() => setAgreed(a => !a)}>
          <span className={'cd-tick' + (agreed ? ' on' : '')} aria-hidden="true">{agreed ? '✓' : ''}</span><span>{newsText}</span>
        </button>
      )}
      {error && <div className="cd-wrong" role="alert" data-testid="cd-wrong">{error}</div>}
      <div className="cd-buttons">
        <No asked={asked} send={send} busy={busy} onClose={onClose} />
        <button type="button" className="cd-button cd-main" disabled={busy || !ok} onClick={go} data-testid="cd-send">{newsletter ? 'Sign up' : 'Send my receipt'}</button>
      </div>
    </div>
  )
}

export function SignatureSheet({ title, base, onClose, onSending, onFailed }) {
  const [strokes, setStrokes] = useState([])
  const { busy, error, said, send } = useSend({ base, onClose, onSending, onFailed })
  const paper = useRef(null)
  const drawing = useRef(null)   // the pointer drawing now: one hand at a time
  useIdle(() => setStrokes([]), !said)
  const at = e => {
    const r = paper.current.getBoundingClientRect()
    return [Math.round((e.clientX - r.left) / r.width * SIGNATURE.w), Math.round((e.clientY - r.top) / r.height * SIGNATURE.h)]
  }
  const down = e => {
    if (drawing.current != null || busy) return
    drawing.current = e.pointerId
    e.currentTarget.setPointerCapture?.(e.pointerId)
    const p = at(e)
    setStrokes(s => [...s, p])
  }
  const move = e => {
    if (drawing.current !== e.pointerId) return
    const points = (e.nativeEvent.getCoalescedEvents?.() || []).length ? e.nativeEvent.getCoalescedEvents() : [e]
    const more = points.map(at)
    setStrokes(s => {
      const last = [...s[s.length - 1]]
      // Points closer than 4 of the paper's 1000 add nothing to see.
      for (const [x, y] of more) if (Math.abs(x - last[last.length - 2]) + Math.abs(y - last[last.length - 1]) >= 4) last.push(x, y)
      return [...s.slice(0, -1), last]
    })
  }
  const up = e => { if (drawing.current === e.pointerId) drawing.current = null }
  const signed = cleanSignature({ strokes })
  if (said) return <Said>{said}</Said>
  return (
    <div className="cd-sheet" data-testid="cd-signature-sheet">
      <div className="cd-ask">{title}</div>
      <svg ref={paper} className="cd-paper" viewBox={`0 0 ${SIGNATURE.w} ${SIGNATURE.h}`} preserveAspectRatio="none" role="img" aria-label="Sign here with your finger" data-testid="cd-paper"
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <path d={`M60 ${SIGNATURE.h * 0.78}H${SIGNATURE.w - 60}`} stroke="#9ca3af" strokeWidth="2" strokeDasharray="8 8" />
        {strokes.map((s, i) => <polyline key={i} points={s.length === 2 ? [...s, s[0] + 0.1, s[1]].join(' ') : s.join(' ')} fill="none" stroke="#111827" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />)}
      </svg>
      {error && <div className="cd-wrong" role="alert" data-testid="cd-wrong">{error}</div>}
      <div className="cd-buttons">
        <No asked send={send} busy={busy} onClose={onClose} />
        <button type="button" className="cd-button" disabled={busy || !strokes.length} onClick={() => setStrokes([])} data-testid="cd-clear">Clear</button>
        <button type="button" className="cd-button cd-main" disabled={busy || !signed} onClick={() => send({ kind: 'signature', signature: signed }, () => 'Thank you')} data-testid="cd-send">Done</button>
      </div>
    </div>
  )
}

export function QuestionSheet({ question, answers, base, onClose, onSending, onFailed }) {
  const { busy, error, said, send } = useSend({ base, onClose, onSending, onFailed })
  if (said) return <Said>{said}</Said>
  return (
    <div className="cd-sheet" data-testid="cd-question-sheet">
      <div className="cd-ask cd-ask-big">{question}</div>
      <div className="cd-buttons cd-answers">
        {answers.map(a => <button key={a} type="button" className="cd-button" disabled={busy} onClick={() => send({ kind: 'answer', answer: a }, () => 'Thank you')}>{a}</button>)}
      </div>
      {error && <div className="cd-wrong" role="alert" data-testid="cd-wrong">{error}</div>}
      <div className="cd-buttons"><No asked send={send} busy={busy} onClose={onClose} words="Skip this" /></div>
    </div>
  )
}
