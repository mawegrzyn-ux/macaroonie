// Paying with a gift voucher on the kiosk (gift vouchers K1, docs/VOUCHERS.md
// 6.6). The guest scans the voucher's QR code (the kiosk's scanner types it,
// or the camera reads it) or types its code on the keys here. The kiosk
// shows what it takes off this order and what will be left on it, never a
// name, then the voucher pays alone or with a card for the rest. A printed
// card is taken at the counter. The code is never kept with the visit: it
// stays in this screen until it is sent (data-jprivate keeps the keys' taps
// out of the record). The store (store.js voucherScan / voucherRemove /
// voucherPay) talks to the server; the order carries the hold (kioskOrder()).

import { useEffect, useRef, useState } from 'react'
import { Gift, Camera, CreditCard, Store, X, Check } from 'lucide-react'
import { useKiosk, textsFor, go, methods, placeOrder, voucherScan, voucherRemove, voucherPay, leftToPay } from './store.js'
import { cx, CodeKeyboard, BackButton } from './parts.jsx'
import { useBasketTotals, RestartButton } from './Menu.jsx'
import QrScan, { CAN_SCAN } from '../components/QrScan.jsx'

// 'K7QD2M9XHV4T8RWC' shown as K7QD-2M9X-HV4T-8RWC while it is typed.
const grouped = code => (code.match(/.{1,4}/g) || []).join('-')

export function Voucher() {
  const s = useKiosk()
  const texts = textsFor(s)
  const { ui } = texts
  const { totals } = useBasketTotals(s)
  const total = totals?.total || 0
  const v = s.voucher
  const m = methods(s.config)
  // The order changed under a held voucher (Back puts it back first, so this
  // shouldn't happen): take it off, and the guest scans it again.
  useEffect(() => {
    if (v && totals && v.total !== total) voucherRemove()
  }, [v, totals, total])
  const back = () => {
    if (v) voucherRemove()
    go(m.length > 1 ? 'pay' : 'basket')
  }
  return (
    <div className="absolute inset-0 flex flex-col" data-testid="k-voucher" data-state={v ? 'held' : 'scan'}>
      <div className="flex-1 min-h-0 k-scroll p-[var(--k-pad)] flex flex-col items-center gap-[var(--k-pad)]">
        <Gift size={64} strokeWidth={1.4} className="text-[var(--k-primary)] shrink-0" />
        <h2 className="k-head text-[2.2em] m-0 text-center">{ui('voucher_title')}</h2>
        {v ? <Held v={v} total={total} methods={m} texts={texts} /> : <Scan total={total} texts={texts} preview={s.preview} />}
      </div>
      <div className="k-bar shrink-0">
        <BackButton onClick={back} label={ui('back')} />
        <RestartButton s={s} texts={texts} />
      </div>
    </div>
  )
}

const WORDS = {
  not_found: 'voucher_not_found', tries: 'voucher_tries', error: 'voucher_error', preview: 'voucher_preview', released: 'voucher_released',
}

function Scan({ total, texts, preview }) {
  const { ui, money } = texts
  const [code, setCode] = useState('')     // what the guest typed: never recorded
  const [camera, setCamera] = useState(false)
  const [status, setStatus] = useState(null) // null | 'busy' | a word key
  const buffer = useRef('')
  const busy = useRef(false)

  const send = async raw => {
    if (busy.current || !String(raw || '').trim()) return
    busy.current = true
    setStatus('busy')
    const r = await voucherScan(raw, total)
    busy.current = false
    if (r.ok) return
    setStatus(WORDS[r.why] || r.why || 'voucher_error')
    setCamera(false)
  }
  // The kiosk's scanner types the code and presses Enter, wherever the focus is.
  useEffect(() => {
    const onKey = e => {
      if (e.key === 'Enter') { const x = buffer.current; buffer.current = ''; if (x) send(x); return }
      if (e.key.length === 1) buffer.current = (buffer.current + e.key).slice(-300)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [total]) // eslint-disable-line react-hooks/exhaustive-deps

  const compact = code.replace(/-/g, '')
  return (
    <div className="w-full max-w-[1000px] flex flex-col items-center gap-[var(--k-gap)]" data-testid="k-voucher-scan">
      <div className="k-head text-[2em]" data-testid="k-voucher-total">{money(total)}</div>
      <div className="k-card p-[var(--k-pad)] text-[1.15em] text-center max-w-[860px]" data-testid="k-voucher-hint">{ui('voucher_scan_hint')}</div>
      {camera ? (
        <QrScan facing="user" className="h-[30cqh] min-h-[200px] w-full max-w-[600px]" onText={raw => { send(raw); return false }} />
      ) : CAN_SCAN && !preview && (
        <button className="k-btn k-btn-ghost" onClick={() => setCamera(true)} data-testid="k-voucher-camera"><Camera /> {ui('loyalty_camera')}</button>
      )}
      <div data-jprivate="" className="w-full flex flex-col gap-[var(--k-gap)] items-center">
        <div className="k-card w-full max-w-[860px] min-h-[2.2em] px-[.6em] flex items-center justify-center font-bold text-[1.6em] tracking-[.08em] break-all" data-testid="k-voucher-code">
          <span>{grouped(compact)}</span><span className="k-caret" aria-hidden="true" />
        </div>
        <div className="w-full max-w-[1000px]">
          <CodeKeyboard value={compact} onChange={x => { setCode(x); if (status && status !== 'busy') setStatus(null) }} labels={{ clear: ui('clear'), delete: ui('remove') }} />
        </div>
      </div>
      {status && status !== 'busy' && (
        <div className="k-card p-[.8em] font-semibold text-center max-w-[860px] text-[var(--k-danger,#b91c1c)]" data-testid="k-voucher-problem" data-why={status}>{ui(status)}</div>
      )}
      {preview && <div className="k-muted" data-testid="k-voucher-preview">{ui('voucher_preview')}</div>}
      <button className="k-btn k-btn-primary k-btn-big" disabled={compact.length < 8 || status === 'busy'} onClick={() => send(compact)} data-testid="k-voucher-use">
        {status === 'busy' ? <span className="k-spinner" style={{ width: '1em', height: '1em', borderWidth: '.18em' }} /> : <Check />} {ui('voucher_use')}
      </button>
    </div>
  )
}

function Row({ label, value, big = false, testid }) {
  return (
    <div className={cx('flex items-baseline justify-between gap-[1em]', big ? 'k-head text-[1.7em]' : 'text-[1.2em]')} data-testid={testid}>
      <span className={big ? '' : 'k-muted font-semibold'}>{label}</span>
      <span className="font-bold whitespace-nowrap">{value}</span>
    </div>
  )
}

function Held({ v, total, methods: m, texts }) {
  const { ui, money } = texts
  const [status, setStatus] = useState(null) // null | 'busy' | a word key
  const rest = leftToPay(total)
  const card = m.includes('card')
  const counter = m.includes('counter')
  const payAll = async () => {
    setStatus('busy')
    const r = await voucherPay()
    if (!r.ok) setStatus(WORDS[r.why] || 'voucher_error')
  }
  return (
    <div className="w-full max-w-[760px] flex flex-col gap-[var(--k-pad)]" data-testid="k-voucher-held">
      <div className="k-card p-[var(--k-pad)] flex flex-col gap-[.7em]">
        <div className="k-head text-[1.3em] flex items-center gap-[.5em]" data-testid="k-voucher-name"><Gift className="text-[var(--k-primary)]" /> {ui('voucher_name', { hint: v.hint || '' })}</div>
        <Row label={ui('voucher_order')} value={money(total)} />
        <Row label={ui('voucher_takes')} value={'\u2212' + money(v.amount)} testid="k-voucher-takes" />
        {v.left_after != null && <Row label={ui('voucher_left')} value={money(v.left_after)} testid="k-voucher-left" />}
        <div className="border-t-2 border-[var(--k-line)] pt-[.6em]"><Row big label={ui('voucher_to_pay')} value={money(rest)} testid="k-voucher-rest" /></div>
      </div>
      {status && status !== 'busy' && <div className="k-card p-[.8em] font-semibold text-center text-[var(--k-danger,#b91c1c)]" data-testid="k-voucher-problem" data-why={status}>{ui(status)}</div>}
      <div className="flex flex-col gap-[var(--k-gap)] items-stretch">
        {rest === 0 && (
          <button className="k-btn k-btn-accent k-btn-big" disabled={status === 'busy'} onClick={payAll} data-testid="k-voucher-pay">
            <Gift /> {ui('voucher_pay_all')}
          </button>
        )}
        {rest > 0 && card && (
          <button className="k-btn k-btn-accent k-btn-big" onClick={() => go('card')} data-testid="k-voucher-card">
            <CreditCard /> {ui('voucher_pay_card', { amount: money(rest) })}
          </button>
        )}
        {rest > 0 && counter && (
          <button className="k-btn k-btn-big flex-col !gap-[.2em]" onClick={() => placeOrder('counter')} data-testid="k-voucher-counter">
            <span className="flex items-center gap-[.5em]"><Store /> {ui('pay_counter')}</span>
            <span className="k-muted text-[.8em] font-semibold">{ui('voucher_show')}</span>
          </button>
        )}
        <button className="k-btn k-btn-ghost" disabled={status === 'busy'} onClick={() => voucherRemove()} data-testid="k-voucher-remove"><X /> {ui('voucher_remove')}</button>
      </div>
    </div>
  )
}
