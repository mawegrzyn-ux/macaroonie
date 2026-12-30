// Ask the customer (More, on a till with a customer display; docs/CUSTOMER_DISPLAY.md 3):
// the display asks the guest for their email address, a signature or an answer to one of
// the design's questions, and this window says how that stands. Closed, the question stays
// on the display and the till says when it is answered (useGuestDisplay()).

import { useEffect, useRef, useState } from 'react'
import { Mail, PenLine, MessageCircleQuestion, Loader2, Check } from 'lucide-react'
import { displayView } from '@shared/customerDisplay.js'
import { useTill, showGuest, askGuest, askedGuest, stopAsking, currentChecks, toast } from '../lib/store.js'
import { Modal } from './ui.jsx'

const SAID = {
  receipt: () => 'The customer asked for the receipt by email',
  signature: () => 'The customer signed',
  answer: e => 'The customer answered ' + e.answer + ': ' + e.question,
}

/** The order on the till's customer display while its screen is open; and a word when the guest enters something. */
export function useGuestDisplay(check, paying) {
  const { config } = useTill()
  const on = !!config?.displays
  const id = check?.id
  const stage = check?.status === 'closed' ? 'thanks' : paying ? 'pay' : 'order'
  useEffect(() => {
    if (on && check) showGuest(displayView(check, stage, { timezone: config.venue?.timezone }))
  }, [on, check, stage]) // eslint-disable-line react-hooks/exhaustive-deps
  // Off the order: a thank you once it is paid, else nobody is being served.
  useEffect(() => () => {
    const last = currentChecks()[id]
    if (on) showGuest(displayView(last?.status === 'closed' ? last : null, 'thanks', { timezone: config.venue?.timezone }))
  }, [on, id]) // eslint-disable-line react-hooks/exhaustive-deps
  const count = useRef(null)
  const entries = check?.guest_entries || []
  useEffect(() => {
    const was = count.current
    count.current = { id, n: entries.length }
    if (was?.id === id && entries.length > was.n) for (const e of entries.slice(was.n)) toast(SAID[e.kind]?.(e) || 'The customer used the display', 'ok', 6000)
  }, [id, entries.length]) // eslint-disable-line react-hooks/exhaustive-deps
}

export default function AskCustomer({ check, config, onClose }) {
  const [ask, setAsk] = useState(null)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const waiting = ask?.state === 'waiting'
  // One asked for already, before this window opened.
  useEffect(() => { askedGuest().then(r => { if (r.ok && r.ask?.check_id === check.id && r.ask.state === 'waiting') setAsk(r.ask) }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!waiting) return undefined
    const t = setInterval(async () => {
      const r = await askedGuest()
      if (r.ok) setAsk(a => (a?.state !== 'waiting' ? a : !r.ask || r.ask.id !== a.id ? { ...a, state: 'over' } : r.ask))
    }, 1500)
    return () => clearInterval(t)
  }, [waiting])
  const start = async body => {
    setBusy(true)
    setError(null)
    let r = await askGuest({ ...body, check_id: check.id })
    // The order may still be on its way to the display.
    if (r.code === 'not_shown') { await new Promise(res => setTimeout(res, 900)); r = await askGuest({ ...body, check_id: check.id }) }
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setAsk(r.ask)
  }
  const what = { receipt: 'their email address', signature: 'a signature', question: 'an answer: ' + (ask?.question || '') }[ask?.kind]
  const choices = [
    { key: 'receipt', icon: Mail, label: 'Email the receipt', hint: 'They type their email address', body: { kind: 'receipt' } },
    { key: 'signature', icon: PenLine, label: 'Signature', hint: 'They sign on the screen. It isn\'t a signature for a card payment', body: { kind: 'signature' } },
    ...(config.displays?.questions || []).map(q => ({ key: q.id, icon: MessageCircleQuestion, label: q.text, hint: 'They tap an answer', body: { kind: 'question', question_id: q.id } })),
  ]
  return (
    <Modal title="Ask the customer" onClose={onClose} footer={waiting
      ? <><button className="btn" onClick={async () => { await stopAsking(); setAsk(null) }} data-testid="ask-stop">Stop asking</button><button className="btn btn-primary" onClick={onClose}>Carry on with the order</button></>
      : ask ? <><button className="btn" onClick={() => setAsk(null)}>Ask something else</button><button className="btn btn-primary" onClick={onClose}>Done</button></> : null}>
      {error && <div className="mb-3 rounded-xl bg-bad-soft text-bad p-3 text-sm font-semibold" role="alert" data-testid="ask-error">{error}</div>}
      {!ask && (
        <div className="grid gap-2" data-testid="ask-choices">
          {choices.map(c => (
            <button key={c.key} className="btn h-auto min-h-[64px] py-2 justify-start text-left" disabled={busy} onClick={() => start(c.body)} data-testid={'ask-' + c.key}>
              <c.icon size={22} className="shrink-0 text-brand" />
              <span className="flex flex-col leading-tight min-w-0"><span>{c.label}</span><span className="text-xs text-muted font-normal">{c.hint}</span></span>
            </button>
          ))}
        </div>
      )}
      {ask && (
        <div className="flex items-start gap-3 text-[15px]" role="status" data-testid="ask-state" data-state={ask.state}>
          {waiting ? <Loader2 size={22} className="animate-spin shrink-0" /> : <Check size={22} className="shrink-0 text-ok" />}
          <div>
            {waiting && <><b>Waiting for the customer.</b><div>The display asks for {what}.</div></>}
            {ask.state === 'done' && <><b>Done.</b><div>{ask.kind === 'question' ? 'They answered: ' + ask.answer : ask.kind === 'signature' ? 'They signed. It is kept with the check for 90 days.' : 'The receipt goes to ' + ask.sent + (check.status === 'open' ? ' once the order is paid.' : '.')}</div></>}
            {ask.state === 'declined' && <><b>No thanks.</b><div>The customer didn&apos;t want to.</div></>}
            {ask.state === 'over' && <><b>Not asked any more.</b><div>The display went on to something else.</div></>}
          </div>
        </div>
      )}
    </Modal>
  )
}
