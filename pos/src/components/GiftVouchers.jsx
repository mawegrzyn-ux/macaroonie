// Gift vouchers on the till (gift vouchers step T2, docs/VOUCHERS.md 6.1 to
// 6.3): selling one on the check (SellVoucherModal), paying with one or
// taking an item voucher off dishes (GiftVoucherPay, inside Pay), and the
// code box both use (a scanner types into it, the camera reads a QR, or
// staff type the code).
//
// Every step needs the cloud (D3): the check's waiting events are sent first
// (voucherReady()), the server reserves the sale or the spend, then the event
// naming the reservation is dispatched and the till waits for the cloud's
// answer (cloudAnswer(), D28). Refused: the reservation is put back and the
// sheet says why. No answer in 12 s: the sheet closes and the check shows
// Waiting until the answer comes; the check can't close meanwhile. A venue
// hub busy sending the order (code hub_busy) keeps the reservation: Try
// again sends the event again.
//
// A code is only ever sent to the voucher routes, never put in an event:
// events carry the reservation's id and the code's last 4.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Camera, Check, Loader2, AlertTriangle, Mail, CreditCard, Search, Ticket, CalendarDays, RotateCcw } from 'lucide-react'
import { ulid } from '@shared/pos/ids.js'
import { checkTotals, isActiveLine } from '@shared/pos/pricing.js'
import { nonMoneyLeft, soldVoucherText } from '@shared/pos/checks.js'
import {
  parseVoucherCode, saleAmountProblem, sendDateProblem, localDay, itemCoverValue, itemCovers, voucherLineProblem, moneyShort, MESSAGE_MAX, NAME_MAX, CODE_PREFIX,
} from '@shared/vouchers.js'
import { Modal, cx, money, poundsToPence, useApproval } from './ui.jsx'
import QrScan, { CAN_SCAN } from './QrScan.jsx'
import {
  dispatch, toast, useTill, voucherLookup, voucherReady, voucherHold, voucherHoldRelease, voucherIssue, voucherIssueRelease, cloudAnswer,
  voucherWaiting,
} from '../lib/store.js'

const p2s = p => (p / 100).toFixed(2)
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
/** "19 Dec 2027" from a YYYY-MM-DD day. */
const longDay = d => /^\d{4}-\d{2}-\d{2}$/.test(String(d))
  ? new Date(d + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
  : String(d)
const WAITING = 'Waiting for Macaroonie to confirm the gift voucher: it shows Waiting on the check until it does'
// The sell sheet's words for something not filled in yet: muted help, not a red refusal.
const TODO = new Set([
  'Pick a design', 'Add their email, or the buyer\'s if it is for the buyer', 'Scan the printed card or type its code',
  'Pick an amount',
])

/** Whether a scan or typed text is a gift voucher's QR (MV1.), for the order screen's scanner. */
export const isVoucherScan = raw => String(raw || '').trim().toUpperCase().startsWith(CODE_PREFIX)

/** This check's gift voucher events still waiting for the cloud's answer (D28). */
export function useVoucherWaiting(checkId) {
  const s = useTill()
  return useMemo(() => voucherWaiting(checkId, s), [checkId, s])
}

/**
 * Dispatch the event naming a reservation and wait for the answer.
 * Returns { ok } (accepted), { waiting } (no answer in 12 s) or
 * { ok: false, error, code } (refused here or by the cloud).
 */
async function sendAndWait(type, payload, opts) {
  const r = dispatch(type, payload, opts)
  if (!r.ok) return { ok: false, error: r.error, code: r.code || null, local: true }
  const answer = await cloudAnswer(r.events[0].id)
  if (answer.waiting) return { ok: false, waiting: true }
  return answer
}

/**
 * The box a code goes in: a scanner types into it and presses Enter, the
 * camera reads a QR (where the device can), or staff type it. onCode(raw)
 * gets the text; nothing is sent until it reads as a code.
 */
export function CodeBox({ onCode, busy = false, autoFocus = true, placeholder = 'Scan the gift voucher or type its code' }) {
  const [text, setText] = useState('')
  const [camera, setCamera] = useState(false)
  const [bad, setBad] = useState(null)
  const ref = useRef(null)
  useEffect(() => { if (autoFocus) ref.current?.focus() }, [autoFocus])
  const submit = raw => {
    const code = parseVoucherCode(raw)
    if (!code) { setBad('That isn\'t a gift voucher code: check it and try again'); return false }
    setBad(null)
    setText('')
    setCamera(false)
    onCode(raw.trim())
    return true
  }
  return (
    <div className="space-y-2" data-testid="gv-code-box">
      <div className="flex gap-2">
        <input ref={ref} className="input flex-1 font-mono uppercase" autoComplete="off" autoCapitalize="characters" spellCheck={false}
          placeholder={placeholder} value={text} onChange={e => { setText(e.target.value); setBad(null) }}
          onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { e.preventDefault(); submit(text) } }} data-testid="gv-code" />
        <button className="btn btn-primary px-4 shrink-0" disabled={!text.trim() || busy} onClick={() => submit(text)} data-testid="gv-code-look">
          {busy ? <Loader2 size={18} className="animate-spin" /> : <Search size={18} />} Look up
        </button>
      </div>
      {CAN_SCAN && !camera && <button className="btn w-full" onClick={() => setCamera(true)}><Camera size={18} /> Use the camera</button>}
      {camera && <QrScan className="h-56" onText={submit} hint="Hold the voucher's QR code in the frame" />}
      {bad && <div className="text-sm text-bad" data-testid="gv-code-bad">{bad}</div>}
    </div>
  )
}

/** Why it can't go on, in a red box. */
function Problem({ text, testid = 'gv-problem' }) {
  if (!text) return null
  return <div className="rounded-xl bg-bad-soft text-bad p-3 font-semibold flex gap-2 items-start" data-testid={testid}><AlertTriangle size={18} className="shrink-0 mt-0.5" /><span>{text}</span></div>
}

/** The facts a look-up gives a till, in staff words. */
function VoucherFacts({ v }) {
  const left = v.kind === 'item'
    ? (v.uses_left > 0 ? (v.item?.label || 'An item voucher') + (v.item?.qty > 1 ? ', ' + v.item.qty + ' dishes' : '') : 'Used')
    : money(v.balance_pence) + ' left' + (v.held_pence ? ' (' + money(v.held_pence) + ' being used on a check now)' : '')
  return (
    <div className="card p-4 space-y-1" data-testid="gv-facts">
      <div className="flex items-center gap-2 font-bold text-lg"><Ticket size={20} className="text-brand" />Gift voucher ...{v.code_hint}{v.recipient_first_name ? ' for ' + v.recipient_first_name : ''}</div>
      <div className="text-xl font-bold tabular-nums" data-testid="gv-left">{left}</div>
      <div className="text-sm text-muted">
        {[v.design_name, v.voucher_no, v.expires_on ? 'Use by ' + longDay(v.expires_on) : null].filter(Boolean).join(' · ')}
      </div>
      <div className="text-sm text-muted">{v.valid_at ? 'Valid at ' + v.valid_at.join(', ') : 'Valid at every venue'}</div>
    </div>
  )
}

// ── Paying with a gift voucher (Pay > Gift voucher) ─────────────────────────

/**
 * Pay's panel for the gift voucher tender. A money voucher pays an amount
 * (at most what it has and what a gift voucher may pay here, nonMoneyLeft():
 * vouchers sold are paid in money, D6; at first the amount Pay shows, `want`
 * in pence, as a split share); an item voucher takes the dishes it covers
 * off ("Use on this check"). onDone(r) after the cloud accepts or while it is
 * still waiting (r.waiting). initial: { code, voucher? } from the order
 * screen's scanner (its look-up's answer, so it isn't asked again).
 *
 * A reservation is never left behind: a money payment keeps one payment id
 * per voucher and amount, so pressing Pay again after a lost reply finds the
 * same hold (voucherSvc reserveHold()); leaving the panel (Another way to
 * pay, closing Pay) puts back a hold kept for Try again, and a hold that
 * comes back after the panel has gone; a refusal after the 12 s wait is put
 * back by the store (flush()).
 */
export function GiftVoucherPay({ check, initial = null, want = null, onDone }) {
  const t = checkTotals(check)
  const may = nonMoneyLeft(check)
  // What it pays at first: what it has, what a gift voucher may pay, and the amount Pay shows.
  const startAt = voucher => p2s(Math.min(voucher.available_pence || 0, may, want > 0 ? want : may))
  const [code, setCode] = useState(initial?.voucher ? initial.code : null)
  const [v, setV] = useState(initial?.voucher || null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [amount, setAmount] = useState(() => (initial?.voucher && initial.voucher.kind !== 'item' ? startAt(initial.voucher) : ''))
  const [picked, setPicked] = useState([])
  // A refused event the hub couldn't send yet: the same reservation, again.
  const [again, setAgainState] = useState(null)
  const againRef = useRef(null)
  const setAgain = x => { againRef.current = x; setAgainState(x) }
  // The payment a money hold is for, kept while the voucher and amount stay the same.
  const payRef = useRef(null)
  // The panel has gone: a reservation that comes back now is put back.
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      const a = againRef.current
      if (a) a.release(a.hold.id)
    }
  }, [])

  const look = async raw => {
    setBusy(true); setError(null); setV(null); setPicked([]); setAgain(null)
    payRef.current = null
    const r = await voucherLookup(raw, check)
    setBusy(false)
    if (!r.ok) return setError(r.error)
    setCode(raw)
    setV(r.data.voucher)
    if (r.data.voucher.kind !== 'item') setAmount(startAt(r.data.voucher))
  }
  useEffect(() => { if (initial?.code && !initial.voucher) look(initial.code) }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const amountP = poundsToPence(amount)
  const problem = !v ? null
    : !v.can_spend ? v.problem
    : v.kind !== 'item' && may <= 0 ? 'The gift vouchers sold on this check are paid in cash or by card'
    : v.kind !== 'item' && amountP > Math.min(v.available_pence || 0, may) ? 'At most ' + money(Math.min(v.available_pence || 0, may)) + ' can be paid with it here'
    : null

  // Item voucher: the dishes it covers that may take it (shared/vouchers.js
  // voucherLineProblem(): not voided, comped, under another discount or typed
  // in at another price), the rule the hold and the check rule use too.
  const rules = v?.item ? { item: v.item } : null
  const covered = useMemo(() => (rules
    ? check.lines.filter(l => isActiveLine(l) && itemCovers(rules, l) && !voucherLineProblem(check, l))
    : []), [v, check]) // eslint-disable-line react-hooks/exhaustive-deps
  const cover = rules ? itemCoverValue(rules, check, picked) : 0

  const finish = async (send, hold, release) => {
    const out = await send()
    if (out.ok) { setBusy(false); payRef.current = null; return onDone({ ok: true }) }
    if (out.waiting) { setBusy(false); payRef.current = null; toast(WAITING, 'info', 7000); return onDone({ waiting: true }) }
    // The hub couldn't send it yet: kept for Try again, unless the panel has gone.
    if (out.code === 'hub_busy' && !gone.current) { setBusy(false); setAgain({ send, hold, release }); return setError(out.error) }
    await release(hold.id)
    setBusy(false)
    setError(out.error)
  }
  /** A hold that came back after the panel went: put it back. */
  const keptAfterGone = (h, release) => {
    if (!gone.current || !h.ok) return false
    release(h.data.hold.id)
    return true
  }

  const payMoney = async () => {
    setBusy(true); setError(null)
    const ready = await voucherReady(check.id)
    if (!ready.ok) { setBusy(false); return setError(ready.error) }
    // One payment id for this voucher and amount: pressed again after a lost
    // reply, the server finds the hold it made (reserveHold()).
    if (!payRef.current || payRef.current.code !== code || payRef.current.amount !== amountP) payRef.current = { id: ulid(), code, amount: amountP }
    const paymentId = payRef.current.id
    const h = await voucherHold({ code, check_id: check.id, payment_id: paymentId, amount: amountP })
    if (keptAfterGone(h, voucherHoldRelease)) return
    if (!h.ok) { setBusy(false); return setError(h.error) }
    const hold = h.data.hold
    const send = () => sendAndWait('payment.added', {
      payment: { id: paymentId, tender: 'gift_voucher', amount: hold.amount, tip: 0, voucher_hold_id: hold.id, label: (hold.label || 'Gift voucher').slice(0, 80) },
    }, { check_id: check.id })
    await finish(send, hold, voucherHoldRelease)
  }

  const useItem = async () => {
    setBusy(true); setError(null)
    const ready = await voucherReady(check.id)
    if (!ready.ok) { setBusy(false); return setError(ready.error) }
    const lines = check.lines.map(l => ({
      id: l.id, item_id: l.item_id || null, section_id: l.section_id || null, qty: l.qty, unit_price: l.unit_price,
      status: l.status || null, ...(l.price_override ? { price_override: l.price_override } : {}),
    }))
    const discounts = (check.discounts || []).map(d => ({ scope: d.scope, line_ids: d.line_ids || [], comp: !!d.comp }))
    const h = await voucherHold({ code, check_id: check.id, line_ids: picked, amount: cover, check: { order_type_id: check.order_type_id || null, lines, discounts } })
    if (keptAfterGone(h, voucherHoldRelease)) return
    if (!h.ok) { setBusy(false); return setError(h.error) }
    const hold = h.data.hold
    const send = () => sendAndWait('discount.applied', {
      discount: { id: ulid(), scope: 'line', line_ids: picked, type: 'amount', value: hold.amount, name: (hold.label || 'Gift voucher').slice(0, 80), voucher_hold_id: hold.id },
    }, { check_id: check.id })
    await finish(send, hold, voucherHoldRelease)
  }

  const retry = async () => {
    setBusy(true); setError(null)
    const { send, hold, release } = again
    setAgain(null)
    await finish(send, hold, release)
  }
  const giveBack = async () => {
    const { hold, release } = again
    setAgain(null); setError(null)
    await release(hold.id)
  }

  return (
    <div className="space-y-4" data-testid="gv-pay">
      {!v && <CodeBox onCode={look} busy={busy} />}
      {!v && may <= 0 && t.vouchers.total > 0 && <div className="rounded-xl bg-warn-soft p-3 text-sm">The gift vouchers sold on this check are paid in cash or by card.</div>}
      {v && <VoucherFacts v={v} />}
      {v && v.kind !== 'item' && v.can_spend && may > 0 && (
        <div className="space-y-2">
          <div className="label">Pay with it</div>
          <div className="flex items-center gap-3">
            <div className="text-4xl font-bold tabular-nums flex-1" data-testid="gv-amount">£{amount || '0'}</div>
            <div className="text-sm text-muted text-right">{money(Math.max(0, (v.available_pence || 0) - amountP))} left on it after</div>
          </div>
          <input className="input max-w-[220px]" inputMode="decimal" value={amount} onChange={e => setAmount(e.target.value.replace(/[^0-9.]/g, ''))} aria-label="Amount to pay with the gift voucher" />
        </div>
      )}
      {v && v.kind === 'item' && v.can_spend && (
        <div className="space-y-2">
          <div className="label">Use on this check: pick {v.item?.qty > 1 ? 'up to ' + v.item.qty + ' dishes' : 'the dish'}</div>
          {!covered.length && <div className="rounded-xl bg-warn-soft p-3 text-sm" data-testid="gv-none-covered">No dish on this check is one it covers, or each has a discount, a comp or a typed price on it.</div>}
          <div className="card divide-y divide-line">
            {covered.map(l => {
              const on = picked.includes(l.id)
              const full = !on && picked.length >= (v.item?.qty || 1)
              return (
                <button key={l.id} className={cx('w-full min-h-[52px] flex items-center gap-3 p-3 text-left touch-manipulation', on && 'bg-brand-soft')} disabled={full}
                  onClick={() => setPicked(on ? picked.filter(x => x !== l.id) : [...picked, l.id])} data-testid="gv-line">
                  <span className={cx('w-6 h-6 rounded-md border-2 flex items-center justify-center', on ? 'bg-brand border-brand text-white' : 'border-line')}>{on && <Check size={14} />}</span>
                  <span className="flex-1">{l.qty} x {l.name}</span>
                  <span className="tabular-nums">{money((Number(l.unit_price) || 0) * l.qty)}</span>
                </button>
              )
            })}
          </div>
          {picked.length > 0 && <div className="text-sm text-muted">Takes off {money(cover)}: the dishes' own price. Options and upgrades are paid as usual.</div>}
        </div>
      )}
      <Problem text={error || problem} />
      {again && (
        <div className="flex gap-2">
          <button className="btn btn-primary h-14 flex-1" disabled={busy} onClick={retry} data-testid="gv-retry"><RotateCcw size={18} /> Try again</button>
          <button className="btn h-14" disabled={busy} onClick={giveBack}>Put the voucher back</button>
        </div>
      )}
      {v && !again && (
        <div className="flex gap-2">
          <button className="btn h-14" disabled={busy} onClick={() => { setV(null); setCode(null); setError(null); payRef.current = null }}>Another voucher</button>
          {v.kind === 'item'
            ? <button className="btn btn-ok h-14 flex-1 text-lg" disabled={busy || !v.can_spend || !picked.length || cover <= 0} onClick={useItem} data-testid="gv-use">
                {busy ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />} Use on this check{cover ? ': ' + money(cover) + ' off' : ''}
              </button>
            : <button className="btn btn-ok h-14 flex-1 text-lg" disabled={busy || !!problem || amountP <= 0} onClick={payMoney} data-testid="gv-take">
                {busy ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />} Pay {money(amountP)} with it
              </button>}
        </div>
      )}
      {busy && <div className="text-sm text-muted flex items-center gap-2" data-testid="gv-busy"><Loader2 size={16} className="animate-spin" />Checking with Macaroonie…</div>}
    </div>
  )
}

// ── Selling a gift voucher ──────────────────────────────────────────────────

/**
 * Sell a gift voucher on the check: one sent by email (a design on sale at
 * the till here, config.vouchers.designs, voucherSvc.tillVoucherConfig()) or a
 * printed card scanned or typed in. start: { card: { code, voucher } } when
 * the order screen's scanner read a card not sold yet.
 */
export function SellVoucherModal({ check, config, onClose, start = null }) {
  const approve = useApproval()
  const cfg = config.vouchers || null
  const designs = cfg?.designs || []
  const tz = config.venue?.timezone || 'Europe/London'
  const [form, setForm] = useState(start?.card ? 'card' : 'digital')
  const [designId, setDesignId] = useState(designs[0]?.id || null)
  const [amount, setAmount] = useState(null)        // pence
  const [typed, setTyped] = useState('')            // another amount, pounds
  const [f, setF] = useState({ to: '', to_email: '', from: '', message: '', buyer: '', buyer_email: '', copy: false, send_on: '' })
  const set = patch => setF(x => ({ ...x, ...patch }))
  const [card, setCard] = useState(start?.card || null)   // { code, voucher }
  const [cardEmail, setCardEmail] = useState('')
  const [busy, setBusy] = useState(null)            // words while working
  const [error, setError] = useState(null)
  // A refused sale the hub couldn't send yet: the same issue, again.
  const [again, setAgainState] = useState(null)
  const againRef = useRef(null)
  const setAgain = x => { againRef.current = x; setAgainState(x) }
  // The sheet has gone: an issue reserved now is put back, as is one kept for Try again.
  const gone = useRef(false)
  useEffect(() => {
    gone.current = false
    return () => {
      gone.current = true
      if (againRef.current) voucherIssueRelease(againRef.current.issue.issue_id)
    }
  }, [])

  const design = designs.find(d => d.id === designId) || null
  const sale = card?.voucher?.sale || null
  // The amounts on offer: the design's, or the printed card's own.
  const offer = form === 'card'
    ? (sale ? (sale.value_pence ? { amounts: [sale.value_pence], open: null } : { amounts: sale.amounts || [], open: sale.open }) : null)
    : design?.product || null
  const kind = form === 'card' ? sale?.kind : design?.kind
  const fixed = offer && (kind === 'item' || (form === 'card' && sale?.value_pence)) ? offer.amounts[0] : null
  // What an item voucher buys: the printed card's own design, else the design picked.
  const buys = form === 'card' ? sale?.item || null : design?.product.item || null
  const price = fixed ?? (typed ? poundsToPence(typed) : amount)
  useEffect(() => { setAmount(null); setTyped('') }, [designId, form, card])

  const today = localDay(new Date(), tz)
  const amountProblem = !offer ? null : saleAmountProblem({ amounts: offer.amounts, open: offer.open }, kind, price)
  const digitalProblem = form !== 'digital' ? null
    : !design ? 'Pick a design'
    : f.to_email && !EMAIL.test(f.to_email.trim()) ? 'Enter a valid email for them'
    : f.buyer_email && !EMAIL.test(f.buyer_email.trim()) ? 'Enter a valid email for the buyer'
    : !f.to_email.trim() && !f.buyer_email.trim() ? 'Add their email, or the buyer\'s if it is for the buyer'
    : f.send_on && f.send_on !== today && !f.to_email.trim() ? 'A send date is for a voucher emailed to someone: add their email'
    : f.send_on && f.send_on !== today ? sendDateProblem(f.send_on, { at: new Date(), tz })
    : f.copy && !f.buyer_email.trim() ? 'Add the buyer\'s email to send them a copy'
    : null
  const cardProblem = form !== 'card' ? null
    : !card ? 'Scan the printed card or type its code'
    : card.voucher.status !== 'inactive' || card.voucher.form !== 'card' ? 'This card has been sold already: to spend it, take it as a payment'
    : !sale ? 'This card\'s design can\'t be sold here: ask the office'
    : sale.problem || (cardEmail.trim() && !EMAIL.test(cardEmail.trim()) ? 'Enter a valid email' : null)
  const problem = digitalProblem || cardProblem || amountProblem
  // Something still to fill in (muted help), not a refusal (the red box).
  const todo = problem && TODO.has(problem)

  const lookCard = async raw => {
    setBusy('Looking the card up…'); setError(null)
    const r = await voucherLookup(raw, check, { sale: true })
    setBusy(null)
    if (!r.ok) return setError(r.error)
    setCard({ code: raw, voucher: r.data.voucher })
  }

  const send = async (issue, approvedBy) => {
    const out = await sendAndWait('voucher.added', {
      voucher: {
        id: issue.issue_id, voucher_id: issue.voucher_id, design_id: issue.design_id, kind: issue.kind, form: issue.form, amount: issue.amount,
        vat_rate: issue.vat_rate, name: issue.name || null, for: issue.for || null, hint: issue.hint || null, voucher_no: issue.voucher_no || null,
        ...(form === 'digital' && f.send_on && f.send_on !== today ? { send_on: f.send_on } : {}),
      },
    }, { check_id: check.id, approved_by: approvedBy })
    if (out.ok) { toast('Gift voucher on the check: ' + money(issue.amount), 'ok'); return onClose() }
    if (out.waiting) { toast(WAITING, 'info', 7000); return onClose() }
    // The hub couldn't send it yet: kept for Try again, unless the sheet has gone.
    if (out.code === 'hub_busy' && !gone.current) { setBusy(null); setAgain({ issue, approvedBy }); return setError(out.error) }
    await voucherIssueRelease(issue.issue_id)
    setBusy(null)
    setError(out.error)
  }

  const add = async () => {
    if (problem) return
    const approvedBy = await approve(null, null, 'Selling a gift voucher needs a manager.', ['sell_voucher'])
    if (approvedBy === false) return
    setError(null); setBusy('Sending the check…')
    const ready = await voucherReady(check.id, { sale: true })
    if (!ready.ok) { setBusy(null); return setError(ready.error) }
    setBusy('Taking out the voucher…')
    const body = form === 'card'
      ? { form: 'card', code: card.code, amount: price, check_id: check.id, email: cardEmail.trim() || null }
      : {
          form: 'digital', design_id: design.id, amount: price, check_id: check.id,
          recipient: f.to.trim() || f.to_email.trim() ? { name: f.to.trim() || null, email: f.to_email.trim() || null } : null,
          buyer: f.buyer.trim() || f.buyer_email.trim() ? { name: f.buyer.trim() || null, email: f.buyer_email.trim() || null } : null,
          from_name: f.from.trim() || null, message: f.message.trim() || null,
          deliver_on: f.send_on && f.send_on !== today ? f.send_on : null, copy_to_buyer: !!f.copy,
        }
    const r = await voucherIssue(body)
    if (r.ok && gone.current) return voucherIssueRelease(r.data.issue_id)
    if (!r.ok) { setBusy(null); return setError(r.error) }
    setBusy('Waiting for Macaroonie…')
    await send(r.data, approvedBy)
  }
  const retry = async () => {
    const { issue, approvedBy } = again
    setAgain(null); setError(null); setBusy('Waiting for Macaroonie…')
    await send(issue, approvedBy)
  }
  const giveBack = async () => {
    const { issue } = again
    setAgain(null); setError(null)
    await voucherIssueRelease(issue.issue_id)
  }

  if (!cfg?.on) {
    return (
      <Modal title="Sell a gift voucher" onClose={onClose}>
        <div className="text-muted" data-testid="gv-sell-off">Gift vouchers are switched off. The office switches them on in Gift vouchers, Settings.</div>
      </Modal>
    )
  }
  const footer = again ? (
    <>
      <button className="btn h-14" onClick={giveBack}>Take the voucher back off</button>
      <button className="btn btn-primary h-14" onClick={retry} data-testid="gv-sell-retry"><RotateCcw size={18} /> Try again</button>
    </>
  ) : (
    <>
      <button className="btn h-14" onClick={onClose} disabled={!!busy}>Cancel</button>
      <button className="btn btn-ok h-14 text-lg" disabled={!!problem || !!busy || !price} onClick={add} data-testid="gv-sell-add">
        {busy ? <Loader2 size={20} className="animate-spin" /> : <Check size={20} />} Add to the check{price ? ': ' + money(price) : ''}
      </button>
    </>
  )
  return (
    <Modal title="Sell a gift voucher" onClose={busy ? null : onClose} wide footer={footer}>
      <div className="space-y-4" data-testid="gv-sell">
        <div className="grid grid-cols-2 gap-2">
          <button className={cx('btn h-14', form === 'digital' && 'btn-primary')} aria-pressed={form === 'digital'} onClick={() => { setForm('digital'); setError(null) }} data-testid="gv-sell-digital"><Mail size={20} /> Sent by email</button>
          <button className={cx('btn h-14', form === 'card' && 'btn-primary')} aria-pressed={form === 'card'} onClick={() => { setForm('card'); setError(null) }} data-testid="gv-sell-card"><CreditCard size={20} /> Printed card</button>
        </div>

        {form === 'digital' && (
          <>
            {!designs.length && <div className="rounded-xl bg-warn-soft p-3" data-testid="gv-no-designs">No gift voucher is on sale at the till here. The office puts designs on sale in Gift vouchers, Designs.</div>}
            {designs.length > 0 && (
              <div className="space-y-2">
                <div className="label">Design</div>
                <div className="flex flex-wrap gap-2">
                  {designs.map(d => (
                    <button key={d.id} className={cx('chip min-h-[48px] text-base', designId === d.id && 'chip-on')} onClick={() => setDesignId(d.id)} data-testid="gv-design">
                      {d.name}{d.kind === 'item' && d.product.item?.label && d.product.item.label !== d.name ? ' (' + d.product.item.label + ')' : ''}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        )}

        {form === 'card' && (
          card ? (
            <div className="card p-4 space-y-1" data-testid="gv-card">
              <div className="font-bold text-lg flex items-center gap-2"><CreditCard size={20} className="text-brand" />Printed card ...{card.voucher.code_hint}</div>
              <div className="text-muted">{sale ? sale.design_name + (sale.value_pence ? ', ' + money(sale.value_pence) + ' printed on it' : '') : card.voucher.design_name || ''}</div>
              <button className="btn mt-2" onClick={() => { setCard(null); setError(null) }}>Another card</button>
            </div>
          ) : <CodeBox onCode={lookCard} busy={!!busy} placeholder="Scan the printed card or type its code" />
        )}

        {offer && kind !== 'item' && !fixed && (
          <div className="space-y-2">
            <div className="label">Amount</div>
            <div className="flex flex-wrap gap-2 items-center">
              {offer.amounts.map(a => (
                <button key={a} className={cx('chip min-h-[48px] text-base', !typed && amount === a && 'chip-on')} onClick={() => { setAmount(a); setTyped('') }} data-testid="gv-amount-chip">{moneyShort(a)}</button>
              ))}
              {offer.open && (
                <input className="input w-[200px]" inputMode="decimal" placeholder={'Other: ' + moneyShort(offer.open.min) + ' to ' + moneyShort(offer.open.max)}
                  value={typed} onChange={e => setTyped(e.target.value.replace(/[^0-9.]/g, ''))} data-testid="gv-amount-typed" />
              )}
            </div>
          </div>
        )}
        {offer && fixed != null && (
          <div className="text-lg"><span className="label mr-2">Price</span><b className="tabular-nums">{money(fixed)}</b>{kind === 'item' && buys ? <span className="text-muted" data-testid="gv-sell-buys"> · {buys.label}{buys.qty > 1 ? ', ' + buys.qty + ' dishes' : ''}</span> : null}</div>
        )}

        {form === 'digital' && design && (
          <div className="grid md:grid-cols-2 gap-3">
            <label className="block"><span className="label">For (their name)</span><input className="input" value={f.to} maxLength={NAME_MAX} onChange={e => set({ to: e.target.value })} data-testid="gv-to" /></label>
            <label className="block"><span className="label">Their email</span><input className="input" type="email" inputMode="email" value={f.to_email} onChange={e => set({ to_email: e.target.value })} data-testid="gv-to-email" /></label>
            <label className="block"><span className="label">From</span><input className="input" value={f.from} maxLength={NAME_MAX} onChange={e => set({ from: e.target.value })} /></label>
            <div className="block">
              <span className="label">Send on</span>
              <div className="relative">
                <button type="button" className="btn w-full justify-start"><CalendarDays size={18} />{f.send_on && f.send_on !== today ? longDay(f.send_on) : 'When the check is paid'}</button>
                <input type="date" className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" min={today} value={f.send_on || today}
                  onChange={e => set({ send_on: e.target.value })} aria-label="Send on" data-testid="gv-send-on" />
              </div>
            </div>
            <label className="block md:col-span-2"><span className="label">Message (optional)</span>
              <textarea className="input min-h-[72px]" maxLength={MESSAGE_MAX} value={f.message} onChange={e => set({ message: e.target.value })} />
            </label>
            <label className="block"><span className="label">Buyer's name (optional)</span><input className="input" value={f.buyer} maxLength={NAME_MAX} onChange={e => set({ buyer: e.target.value })} /></label>
            <label className="block"><span className="label">Buyer's email</span><input className="input" type="email" inputMode="email" value={f.buyer_email} onChange={e => set({ buyer_email: e.target.value })} data-testid="gv-buyer-email" /></label>
            <label className="flex items-center gap-3 min-h-[48px] md:col-span-2 touch-manipulation">
              <input type="checkbox" className="w-6 h-6" checked={f.copy} onChange={e => set({ copy: e.target.checked })} />
              <span>Send the buyer a copy</span>
            </label>
            <div className="text-sm text-muted md:col-span-2">Leave their email empty to send the voucher to the buyer. It is emailed once the check is paid, or on the send date.</div>
          </div>
        )}
        {form === 'card' && card && (
          <label className="block"><span className="label">Email for balance checks (optional)</span><input className="input" type="email" inputMode="email" value={cardEmail} onChange={e => setCardEmail(e.target.value)} /></label>
        )}

        <Problem text={error || (busy || todo ? null : problem)} />
        {!error && !busy && todo && <div className="text-muted" data-testid="gv-sell-todo">{problem}</div>}
        {busy && <div className="text-muted flex items-center gap-2" data-testid="gv-sell-busy"><Loader2 size={18} className="animate-spin" />{busy}</div>}
      </div>
    </Modal>
  )
}

/**
 * The gift vouchers sold on a check, in its totals: each in words with its
 * amount, Waiting until the cloud answers (D28). Tap one not yet locked (the
 * check not closed) to take it off: Take it off asks again first.
 */
export function SoldVoucherRows({ check, clear = false }) {
  const tz = useTill().config?.venue?.timezone || 'Europe/London'
  const waiting = useVoucherWaiting(check.id)
  const ids = useMemo(() => waitingIds(waiting), [waiting])
  const [asking, setAsking] = useState(null)
  const list = check.vouchers || []
  if (!list.length) return null
  const takeOff = v => {
    const r = dispatch('voucher.removed', { id: v.id }, { check_id: check.id })
    setAsking(null)
    if (!r.ok) return toast(r.error, 'bad')
    toast('Gift voucher taken off', 'ok')
  }
  return list.map(v => (
    <div key={v.id} data-testid="check-voucher">
      <button className="w-full flex justify-between gap-3 tabular-nums text-left touch-manipulation min-h-[48px]" disabled={v.locked} onClick={() => setAsking(asking === v.id ? null : v.id)}>
        <span className="flex items-center gap-1 min-w-0"><Ticket size={14} className="shrink-0" /><span className="truncate">{soldVoucherText(v, tz)}</span>
          {ids.has(v.id) && <span className="ml-1 inline-flex items-center rounded-full bg-warn-soft text-warn px-2 text-xs font-semibold" data-testid="voucher-waiting">Waiting</span>}
        </span>
        <span>{money(v.amount)}</span>
      </button>
      {asking === v.id && (
        <div className={cx('rounded-xl border-2 border-bad p-2 my-1 flex items-center gap-2 flex-wrap', !clear && 'bg-white')}>
          <span className="flex-1 text-sm font-semibold min-w-[140px]">Take this gift voucher off the check?</span>
          <button className="btn btn-bad min-h-[48px]" onClick={() => takeOff(v)} data-testid="check-voucher-off">Take it off</button>
          <button className="btn min-h-[48px]" onClick={() => setAsking(null)}>Keep it</button>
        </div>
      )}
    </div>
  ))
}

/** A check's gift voucher payments and sales waiting for the cloud, by what they are. */
export function waitingIds(events) {
  const ids = new Set()
  for (const e of events) {
    const p = e.payload || {}
    if (p.voucher?.id) ids.add(p.voucher.id)
    if (p.payment?.id) ids.add(p.payment.id)
    if (p.discount?.id) ids.add(p.discount.id)
    // A voucher sale refunded: its refund (the sold voucher's v.refunded names it).
    if (p.refund?.id) ids.add(p.refund.id)
  }
  return ids
}

