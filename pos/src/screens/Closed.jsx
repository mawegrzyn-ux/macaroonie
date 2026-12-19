// Closed checks: look one up, print the receipt again, reopen it, or give a
// refund. Today's are on the till; older ones come from Macaroonie. On a
// phone-sized screen the list takes the screen, then the check picked (with a
// way back to the list).
// Gift vouchers (gift vouchers step T2, docs/VOUCHERS.md 6.3): a refund is
// money back (at most what money paid, less the vouchers sold that stay live,
// moneyRefundLeft()), back on a gift voucher that paid (giftRefundLeft()), or
// a voucher sale refunded for what the vouchers were sold for, in cash or by
// card recorded by hand, once Macaroonie confirms they haven't been spent
// (the till waits for its answer, D28).

import { useEffect, useMemo, useState } from 'react'
import { Printer, RotateCcw, Undo2, Search, RefreshCw, Loader2, ArrowLeft, Check } from 'lucide-react'
import { ulid } from '@shared/pos/ids.js'
import { checkTotals, modifierText, groupModifiers } from '@shared/pos/pricing.js'
import { checkLabel, TENDERS, GIFT_VOUCHER, giftRefundLeft, moneyRefundLeft, soldVoucherText } from '@shared/pos/checks.js'
import { numberText } from '@shared/pos/numbers.js'
import { tablesOf, tableTitle } from '@shared/pos/tables.js'
import { useTill, useChecks, dispatch, toast, printBill, server, loadCheck, cardRefund, serverName, cloudAnswer } from '../lib/store.js'
import { useVoucherWaiting, waitingIds } from '../components/GiftVouchers.jsx'
import { Modal, Keypad, ReasonPicker, cx, money, poundsToPence, useApproval } from '../components/ui.jsx'
import { useNarrow } from '../lib/tillLayout.js'

/**
 * A gift voucher payment in a refund's words: its code's last 4 without the
 * balance its label had when it paid ("Gift voucher ...8RWC (£5.00 left)"),
 * which is out of date by now.
 */
const giftName = p => (p.label || 'Gift voucher').replace(/\s*\([^()]*\)\s*$/, '').replace(/^Gift voucher/, 'gift voucher')

export default function Closed() {
  const { config, online } = useTill()
  const checks = useChecks()
  const [remote, setRemote] = useState([])
  const [selected, setSelected] = useState(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const load = async () => {
    setBusy(true)
    try { setRemote(await server.closedChecks()) } catch { /* offline: today's are local */ }
    setBusy(false)
  }
  useEffect(() => { load() }, [])

  const list = useMemo(() => {
    const local = Object.values(checks).filter(c => c.status === 'closed' || c.status === 'void')
    const ids = new Set(local.map(c => c.id))
    const rows = [
      ...local.map(c => ({ id: c.id, number: c.number, number_code: c.number_code, order_no: c.order_no, table_id: c.table_id, joined_table_ids: c.joined_table_ids || [], tab_name: c.tab_name, closed_at: c.closed_at, total: checkTotals(c).due, status: c.status, cancelled: !!c.cancelled, local: true })),
      // The server's rows as the local ones: what was due, vouchers sold included (checkTotals().due).
      ...remote.filter(r => !ids.has(r.id)).map(r => ({ ...r, total: (Number(r.total) || 0) + (Number(r.vouchers_pence) || 0) })),
    ].sort((a, b) => String(b.closed_at || '').localeCompare(String(a.closed_at || '')))
    const term = q.trim().toLowerCase()
    if (!term) return rows
    return rows.filter(r => checkLabel(r).toLowerCase().includes(term) || (numberText(r) || '').toLowerCase().includes(term) || (r.tab_name || '').toLowerCase().includes(term)
      || tablesOf(r).some(id => ((config.tables || []).find(t => t.id === id)?.label || '').toLowerCase() === term))
  }, [checks, remote, q, config])

  const open = async row => {
    if (!checks[row.id]) {
      try { await loadCheck(row.id) } catch { return toast(online ? 'Could not load that check' : 'Offline: only today\'s checks are on this till', 'bad') }
    }
    setSelected(row.id)
  }
  const check = selected ? checks[selected] : null
  // A phone: the list, or the check picked.
  const narrow = useNarrow()

  return (
    <div className="h-full flex" data-testid="closed" data-narrow={narrow ? '1' : '0'}>
      {(!narrow || !check) && (
      <div className={cx('shrink-0 bg-white flex flex-col', narrow ? 'w-full' : 'w-[380px] border-r border-line')} data-testid="closed-list">
        <div className="p-3 flex gap-2 border-b border-line">
          <div className="relative flex-1">
            <Search size={18} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input className="input pl-10" placeholder="Check no., table or name" value={q} onChange={e => setQ(e.target.value)} />
          </div>
          <button className="btn w-12 px-0" onClick={load} disabled={busy} aria-label="Refresh"><RefreshCw size={18} /></button>
        </div>
        <div className="flex-1 overflow-y-auto divide-y divide-line">
          {list.map(r => {
            const tables = tableTitle(r, config.tables)
            return (
              <button key={r.id} className={cx('w-full p-3 flex items-center gap-3 text-left', selected === r.id && 'bg-brand-soft')} onClick={() => open(r)}>
                <div className="w-16 font-bold">{checkLabel(r)}</div>
                <div className="flex-1 min-w-0">
                  <div className="font-semibold truncate">{tables || r.tab_name || 'Tab'}{r.status === 'void' ? (r.cancelled ? ' (cancelled)' : ' (empty)') : ''}</div>
                  <div className="text-xs text-muted">{r.closed_at ? new Date(r.closed_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''}</div>
                </div>
                <div className="font-bold tabular-nums">{money(r.total)}</div>
              </button>
            )
          })}
          {!list.length && <div className="p-6 text-muted text-center">No closed checks.</div>}
        </div>
      </div>
      )}
      {(!narrow || check) && (
      <div className={cx('flex-1 min-w-0 overflow-y-auto', narrow ? 'p-3' : 'p-5')} data-testid="closed-detail">
        {narrow && <button className="btn mb-3" onClick={() => setSelected(null)} data-testid="closed-back"><ArrowLeft size={18} /> Closed checks</button>}
        {check ? <ClosedDetail check={check} config={config} /> : <div className="text-muted">Pick a check.</div>}
      </div>
      )}
    </div>
  )
}

function ClosedDetail({ check, config }) {
  const { online } = useTill()
  const approve = useApproval()
  const [mode, setMode] = useState(null)
  const [reason, setReason] = useState('')
  const [amount, setAmount] = useState('')
  const [tenderPicked, setTender] = useState('cash')
  // What the refund is: money back, back on a gift voucher that paid, or a gift voucher sale.
  const [what, setWhat] = useState('money')
  const [giftPay, setGiftPay] = useState(null)
  const [sold, setSold] = useState([])
  const t = checkTotals(check)
  const giftPays = (check.payments || []).filter(p => !p.voided && p.tender === GIFT_VOUCHER)
  const soldLeft = (check.vouchers || []).filter(v => !v.refunded)
  const waiting = useVoucherWaiting(check.id)
  const waitIds = waitingIds(waiting)
  const tz = config.venue?.timezone || 'Europe/London'
  const pence = x => (Math.max(0, x) / 100).toFixed(2)
  const startRefund = () => {
    setMode('refund'); setReason(''); setSold([])
    const back = Math.min(moneyRefundLeft(check), t.paid - t.refunded)
    if (back <= 0 && giftPays.length) return pick('gift', giftPays[0].id)
    setWhat('money'); setTender('cash'); setAmount(pence(back))
  }
  // Pick what the refund is; its amount follows.
  const pick = (kind, payId = null) => {
    setWhat(kind); setSold([])
    if (kind === 'gift') { setGiftPay(payId); setAmount(pence(giftRefundLeft(check, payId))) }
    if (kind === 'money') { setTender('cash'); setAmount(pence(Math.min(moneyRefundLeft(check), t.paid - t.refunded))) }
    if (kind === 'sale') { setTender('cash'); setAmount('') }
  }
  const pickSold = id => {
    const next = sold.includes(id) ? sold.filter(x => x !== id) : [...sold, id]
    setSold(next)
    setAmount(pence(soldLeft.filter(v => next.includes(v.voucher_id)).reduce((n, v) => n + v.amount, 0)))
  }
  const tables = tableTitle(check, config.tables)
  const reopen = async () => {
    const approver = await approve('reopen', null, 'Reopening a closed check needs a manager.')
    if (approver === false) return
    const r = dispatch('check.reopened', { reason: reason.trim() }, { check_id: check.id, approved_by: approver })
    if (!r.ok) return toast(r.error, 'bad')
    toast('Reopened: find it on the floor or in Counter', 'ok')
    setMode(null)
  }
  // Card machine payments on this check: a refund to the card goes back through its provider.
  const cardSales = (check.payments || []).filter(p => !p.voided && p.tender === 'card_integrated' && p.card_payment_id)
  const [sale, setSale] = useState(null)
  const [busy, setBusy] = useState(false)
  const refund = async () => {
    if (what === 'sale' && online === false) return toast('Refunding a gift voucher sale needs a connection: Macaroonie checks the voucher hasn\'t been spent', 'bad', 7000)
    const approver = await approve('refund', null, 'Refunds need a manager.', ['refund'])
    if (approver === false) return
    const tender = what === 'gift' ? GIFT_VOUCHER : tenderPicked
    let cardRefundId = null
    if (tender === 'card_integrated') {
      const from = cardSales.find(p => p.id === sale) || cardSales[0]
      if (!from) return toast('There is no card machine payment on this check', 'bad')
      setBusy(true)
      const back = await cardRefund({ checkId: check.id, salePaymentId: from.card_payment_id, amount: poundsToPence(amount), approvedBy: approver })
      setBusy(false)
      if (!back.ok) return toast(back.error, 'bad', 7000)
      cardRefundId = back.refund.id
    }
    const r = dispatch('refund.added', {
      refund: {
        id: ulid(), tender, amount: poundsToPence(amount), reason: reason.trim(), ...(cardRefundId ? { card_refund_id: cardRefundId } : {}),
        ...(what === 'gift' ? { payment_id: giftPay } : {}), ...(what === 'sale' ? { voucher_ids: sold } : {}),
      },
    }, { check_id: check.id, approved_by: approver })
    if (!r.ok) return toast(r.error, 'bad', 7000)
    if (what === 'sale') {
      // Macaroonie checks the vouchers haven't been spent (D28): the money goes back once it says so.
      setBusy(true)
      const answer = await cloudAnswer(r.events[0].id)
      setBusy(false)
      if (answer.waiting) { setMode(null); return toast('Waiting for Macaroonie to confirm the voucher sale refund: don\'t give the money back until Waiting goes', 'info', 9000) }
      if (!answer.ok) return toast('Not refunded: ' + answer.error, 'bad', 9000)
      setMode(null)
      return toast('Confirmed: give back ' + money(poundsToPence(amount)) + (tender === 'cash' ? ' in cash' : ' on the card machine'), 'ok', 9000)
    }
    toast((cardRefundId ? 'Refunded to the card: ' : what === 'gift' ? 'Back on the gift voucher: ' : 'Refunded ') + money(poundsToPence(amount)), 'ok')
    setMode(null)
  }
  return (
    <div className="max-w-2xl space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="text-2xl font-bold w-full sm:w-auto sm:flex-1">Check {checkLabel(check)} · {tables || check.tab_name || 'Tab'}</div>
        <button className="btn" onClick={() => printBill(check)}><Printer size={18} /> Receipt</button>
        {check.status === 'closed' && <>
          <button className="btn" onClick={() => { setMode('reopen'); setReason('') }}><RotateCcw size={18} /> Reopen</button>
          <button className="btn" onClick={startRefund} data-testid="closed-refund"><Undo2 size={18} /> Refund</button>
        </>}
        {check.status === 'open' && <div className="chip chip-on">Open again</div>}
      </div>
      {check.status === 'void' && check.cancelled && (
        <div className="rounded-xl bg-bad-soft text-bad p-3 font-semibold" data-testid="closed-cancelled">
          Order cancelled: {check.cancelled.reason}{check.cancelled.approved_by ? ' · approved by ' + serverName(config, check.cancelled.approved_by) : ''}
        </div>
      )}
      {mode === 'reopen' && (
        <div className="card p-4 space-y-3 border-warn border-2">
          <div className="font-semibold">Reopen check {checkLabel(check)}?</div>
          <ReasonPicker options={['Missed an item', 'Wrong payment', 'Guest came back']} value={reason} onChange={setReason} />
          <div className="flex gap-2"><button className="btn btn-warn" disabled={!reason.trim()} onClick={reopen}>Reopen</button><button className="btn" onClick={() => setMode(null)}>Cancel</button></div>
        </div>
      )}
      {mode === 'refund' && (
        <div className="card p-4 space-y-3 border-bad border-2">
          <div className="font-semibold">Refund on check {checkLabel(check)} (paid {money(t.paid)}{t.refunded ? ', refunded ' + money(t.refunded) : ''})</div>
          {(giftPays.length > 0 || soldLeft.length > 0) && (
            <div className="flex gap-2 flex-wrap" data-testid="refund-what">
              <button className={cx('chip min-h-[48px]', what === 'money' && 'chip-on')} onClick={() => pick('money')}>Money back</button>
              {giftPays.map(p => (
                <button key={p.id} className={cx('chip min-h-[48px]', what === 'gift' && giftPay === p.id && 'chip-on')} onClick={() => pick('gift', p.id)} data-testid="refund-gift">
                  Back on {giftName(p)}
                </button>
              ))}
              {soldLeft.length > 0 && <button className={cx('chip min-h-[48px]', what === 'sale' && 'chip-on')} onClick={() => pick('sale')} data-testid="refund-sale">Gift voucher sold</button>}
            </div>
          )}
          {what === 'sale' && (
            <div className="space-y-2">
              <div className="text-sm">Pick the vouchers to refund. They are cancelled, for what they were sold for, once Macaroonie confirms they haven't been spent: give the money back then.</div>
              <div className="card divide-y divide-line">
                {soldLeft.map(v => {
                  const on = sold.includes(v.voucher_id)
                  return (
                    <button key={v.id} className={cx('w-full min-h-[52px] flex items-center gap-3 p-3 text-left touch-manipulation', on && 'bg-brand-soft')} onClick={() => pickSold(v.voucher_id)} data-testid="refund-sold">
                      <span className={cx('w-6 h-6 rounded-md border-2 flex items-center justify-center', on ? 'bg-brand border-brand text-white' : 'border-line')}>{on && <Check size={14} />}</span>
                      <span className="flex-1">{soldVoucherText(v, tz)}</span>
                      <span className="tabular-nums">{money(v.amount)}</span>
                    </button>
                  )
                })}
              </div>
            </div>
          )}
          {what !== 'gift' && (
          <div className="flex gap-2 flex-wrap">
            {TENDERS.filter(x => x.key !== GIFT_VOUCHER && (config.settings.tenders || []).find(y => y.key === x.key)?.enabled && (x.key !== 'card_integrated' || cardSales.length)
              && (what !== 'sale' || ['cash', 'card_external'].includes(x.key))).map(x => (
              <button key={x.key} className={cx('chip', tenderPicked === x.key && 'chip-on')} onClick={() => setTender(x.key)} data-testid={'refund-tender-' + x.key}>{(config.settings.tenders || []).find(y => y.key === x.key)?.label || x.label}</button>
            ))}
          </div>
          )}
          {what === 'sale' && cardSales.length > 0 && <div className="text-sm text-muted">A voucher sale goes back in cash, or as Card on the card machine's own app once Macaroonie confirms it.</div>}
          {tenderPicked === 'card_integrated' && what === 'money' && (
            <div className="space-y-2">
              <div className="text-sm">The money goes back to the card the guest paid with, through the card machine's provider.</div>
              {cardSales.length > 1 && (
                <div className="flex gap-2 flex-wrap">
                  {cardSales.map(p => (
                    <button key={p.id} className={cx('chip', (sale || cardSales[0].id) === p.id && 'chip-on')} onClick={() => setSale(p.id)}>{p.ref || 'Card'} · {money(p.amount + (p.tip || 0))}</button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="space-y-3">
              <div className="text-3xl font-bold tabular-nums">£{amount || '0'}</div>
              <ReasonPicker options={['Food quality', 'Overcharged', 'Item not served']} value={reason} onChange={setReason} />
            </div>
            {what === 'sale' ? <div className="text-sm text-muted">The refund is what the vouchers picked were sold for.</div> : <Keypad value={amount} onChange={setAmount} decimal max={7} />}
          </div>
          {busy && what === 'sale' && <div className="text-muted flex items-center gap-2" data-testid="refund-waiting"><Loader2 size={18} className="animate-spin" />Checking with Macaroonie…</div>}
          <div className="flex gap-2"><button className="btn btn-bad" disabled={!reason.trim() || !poundsToPence(amount) || busy || (what === 'sale' && !sold.length)} onClick={refund} data-testid="refund-confirm">{busy ? <Loader2 size={18} className="animate-spin" /> : <Undo2 size={18} />} Refund {money(poundsToPence(amount))}{what === 'gift' ? ' to the gift voucher' : tenderPicked === 'card_integrated' ? ' to the card' : ''}</button><button className="btn" onClick={() => setMode(null)}>Cancel</button></div>
        </div>
      )}
      <div className="card divide-y divide-line">
        {check.lines.map(l => (
          <div key={l.id} className={cx('p-3 flex gap-3', l.status === 'voided' && 'opacity-50 line-through')}>
            <div className="w-8 font-bold">{l.qty}</div>
            <div className="flex-1">{l.name}<div className="text-sm text-muted">{groupModifiers(l.modifiers).map(modifierText).join(', ')}</div></div>
          </div>
        ))}
      </div>
      <div className="card p-4 space-y-1">
        {(check.vouchers || []).map(v => (
          <div key={v.id} className="flex justify-between text-sm" data-testid="closed-voucher"><span>{soldVoucherText(v, tz)}{v.refunded ? (waitIds.has(v.refunded) ? ' (refund waiting)' : ' (refunded)') : ''}</span><span>{money(v.amount)}</span></div>
        ))}
        <div className="flex justify-between"><span>Total</span><b>{money(t.due)}</b></div>
        {(check.payments || []).filter(p => !p.voided).map(p => (
          <div key={p.id} className="flex justify-between text-sm"><span>{p.label || TENDERS.find(x => x.key === p.tender)?.label}{p.tender === 'card_integrated' && p.ref ? ' · ' + p.ref : ''}{p.tip ? ' (tip ' + money(p.tip) + ')' : ''}</span><span>{money(p.amount)}</span></div>
        ))}
        {(check.refunds || []).map(r => (
          <div key={r.id} className="flex justify-between text-sm text-bad"><span>Refund · {r.reason}{r.tender === GIFT_VOUCHER ? ' (to the gift voucher)' : r.voucher_ids ? ' (gift voucher sale)' : ''}{waitIds.has(r.id) ? ' · Waiting' : ''}</span><span>−{money(r.amount)}</span></div>
        ))}
      </div>
    </div>
  )
}
