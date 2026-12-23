// src/components/orders/shared.jsx
//
// Web ordering (migration 122): the orders board and its pieces, shared
// by the Online orders page (pages/Orders.jsx) and the mobile module
// (pages/mobile/MobileOrders.jsx). One implementation of each: the board,
// the order detail with its actions, the sold-out panel, ticket printing.
//
// Every action goes through /api/orders (routes/orders.js); the board
// refreshes on the venue WebSocket (order.created / order.updated) and
// every 30 seconds as a fallback.
//
// GloriaFood orders (migration 159) come in the same list when the venue's
// GloriaFood link shows them on the board (source 'gloriafood'): marked
// with a GloriaFood label, already accepted, moved through our own board
// statuses only (GloriaFoodOrderModal), never paid or refunded here. On days
// before today the list also has orders imported from GloriaFood's export
// (imported: true, migration 162): Done column, Imported label, view only,
// no dishes or guest details.

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useAuth0 } from '@auth0/auth0-react'
import {
  X, Clock, Phone, Mail, AlertTriangle, Printer, CheckCircle2, ChefHat, PackageCheck,
  Ban, RotateCcw, Loader2, Volume2, VolumeX, ChevronDown, ChevronUp, Banknote, CreditCard, MapPin,
  Pause, Play, Clock3,
} from 'lucide-react'
import { useApi, onSignedInAgain } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { cn } from '@/lib/utils'
import { useFormFill, PepperMark, FILLED_CLASS } from '@/components/forms/fill'
import { formatPence } from '@shared/orderPricing.js'
import { countParts } from '@shared/combos.js'
import { needsSignIn } from '@shared/signIn.js'

export const STATUS = {
  pending_payment: { label: 'Awaiting payment', cls: 'bg-gray-100 text-gray-700' },
  placed:          { label: 'New',              cls: 'bg-amber-100 text-amber-800' },
  accepted:        { label: 'Accepted',         cls: 'bg-sky-100 text-sky-800' },
  preparing:       { label: 'Preparing',        cls: 'bg-indigo-100 text-indigo-800' },
  ready:           { label: 'Ready',            cls: 'bg-emerald-100 text-emerald-800' },
  completed:       { label: 'Collected',        cls: 'bg-gray-100 text-gray-600' },
  rejected:        { label: 'Rejected',         cls: 'bg-red-100 text-red-700' },
  cancelled:       { label: 'Cancelled',        cls: 'bg-red-100 text-red-700' },
  expired:         { label: 'Expired',          cls: 'bg-gray-100 text-gray-500' },
}

const PAYMENT = {
  unpaid: 'Not paid', pending: 'Payment pending', paid: 'Paid', failed: 'Payment failed',
  partially_refunded: 'Partly refunded', refunded: 'Refunded',
}
// An unpaid order with a gift voucher part paid (O1, migration 358) is Part paid.
const paymentWords = o => (o.payment_status === 'unpaid' && Number(o.paid_pence) > 0 ? 'Part paid' : PAYMENT[o.payment_status] || '')

export const COLUMNS = [
  { key: 'new',      label: 'New',         statuses: ['placed'] },
  { key: 'progress', label: 'In progress', statuses: ['accepted', 'preparing'] },
  { key: 'ready',    label: 'Ready',       statuses: ['ready'] },
  { key: 'done',     label: 'Done',        statuses: ['completed', 'rejected', 'cancelled', 'expired', 'pending_payment'] },
]

export const money = (p, cur = 'GBP') => formatPence(p, cur)

export const isGloriaFood = o => o?.source === 'gloriafood'

export function GloriaFoodBadge({ className }) {
  return (
    <span className={cn('text-[11px] px-2 py-0.5 rounded-full font-semibold bg-orange-100 text-orange-800 border border-orange-200', className)}>
      GloriaFood
    </span>
  )
}

/** An order that came from GloriaFood's order export, not from GloriaFood directly. */
export function ImportedBadge({ className }) {
  return (
    <span className={cn('text-[11px] px-2 py-0.5 rounded-full font-medium bg-gray-100 text-gray-700 border border-gray-200', className)}
      title="Imported from GloriaFood's order export">
      Imported
    </span>
  )
}

export function timeOf(iso, tz) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
}

export function todayIn(tz) {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
  return p
}

// ── Realtime ─────────────────────────────────────────────────

export function useRealtimeOrders(venueId) {
  const qc = useQueryClient()
  const { getAccessTokenSilently } = useAuth0()
  useEffect(() => {
    if (!venueId) return
    let ws
    let timer
    let closed = false
    let waiting = () => {}
    // The venue's orders room (topic=orders: Online orders at View). Not
    // retried after 4003 (no Online orders for this person): it would only be
    // refused again; nor when the sign-in needs renewing (shared/signIn.js):
    // the page's own calls take the person to sign in, and it connects again
    // once the Office app has signed them in without leaving the page
    // (lib/api.js onSignedInAgain; a browser comes back by loading the page).
    async function connect() {
      try {
        const token = await getAccessTokenSilently()
        if (closed) return
        const proto = window.location.protocol === 'https:' ? 'wss' : 'ws'
        ws = new WebSocket(`${proto}://${window.location.host}/ws?venue=${venueId}&topic=orders&token=${token}`)
        ws.onmessage = e => {
          try {
            const msg = JSON.parse(e.data)
            if (msg.type?.startsWith('order.')) {
              qc.invalidateQueries({ queryKey: ['orders', venueId] })
              qc.invalidateQueries({ queryKey: ['order'] })
            } else if (msg.type?.startsWith('ordering.')) {
              qc.invalidateQueries({ queryKey: ['orders', venueId] })
              qc.invalidateQueries({ queryKey: ['order-availability', venueId] })
            }
          } catch {}
        }
        ws.onclose = e => { if (!closed && e.code !== 4003) timer = setTimeout(connect, 3000) }
        ws.onerror = () => ws.close()
      } catch (err) {
        if (closed) return
        if (!needsSignIn(err)) { timer = setTimeout(connect, 5000); return }
        waiting()
        waiting = onSignedInAgain(() => { waiting(); waiting = () => {}; if (!closed) connect() })
      }
    }
    connect()
    return () => { closed = true; clearTimeout(timer); waiting(); ws?.close() }
  }, [venueId, getAccessTokenSilently, qc])
}

export function useOrders(venueId, date, { includeUnpaid = false } = {}) {
  const api = useApi()
  return useQuery({
    queryKey: ['orders', venueId, date, includeUnpaid],
    queryFn: () => api.get(`/orders?venue_id=${venueId}${date ? `&date=${date}` : ''}${includeUnpaid ? '&include_unpaid=1' : ''}`),
    enabled: !!venueId,
    refetchInterval: 30_000,
  })
}

// A short two-tone chime for new orders. Browsers only allow sound after
// a tap on the page, so the board has a "Sound on" button that unlocks it.
function useChime() {
  const ctxRef = useRef(null)
  const [on, setOn] = useState(false)
  const enable = () => {
    try {
      ctxRef.current = ctxRef.current || new (window.AudioContext || window.webkitAudioContext)()
      ctxRef.current.resume()
      setOn(true)
    } catch { setOn(false) }
  }
  const play = () => {
    const ctx = ctxRef.current
    if (!on || !ctx) return
    ;[0, 0.25].forEach((t, i) => {
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.frequency.value = i ? 1046 : 784
      g.gain.setValueAtTime(0.0001, ctx.currentTime + t)
      g.gain.exponentialRampToValueAtTime(0.3, ctx.currentTime + t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + t + 0.35)
      o.connect(g).connect(ctx.destination)
      o.start(ctx.currentTime + t)
      o.stop(ctx.currentTime + t + 0.4)
    })
  }
  return { on, enable, disable: () => setOn(false), play }
}

// ── Mutations ────────────────────────────────────────────────

export function useOrderActions(venueId) {
  const api = useApi()
  const qc = useQueryClient()
  const done = data => {
    qc.invalidateQueries({ queryKey: ['orders', venueId] })
    const id = data?.order?.id ?? data?.id
    if (id) qc.setQueryData(['order', id], data.order ?? data)
  }
  return {
    status: useMutation({ mutationFn: ({ id, ...body }) => api.post(`/orders/${id}/status`, body), onSuccess: done }),
    promised: useMutation({ mutationFn: ({ id, promised_at }) => api.post(`/orders/${id}/promised`, { promised_at }), onSuccess: done }),
    markPaid: useMutation({ mutationFn: ({ id, method }) => api.post(`/orders/${id}/mark-paid`, { method }), onSuccess: done }),
    refund: useMutation({ mutationFn: ({ id, ...body }) => api.post(`/orders/${id}/refund`, body), onSuccess: done }),
    gfStatus: useMutation({ mutationFn: ({ id, to }) => api.post(`/orders/gloriafood/${id}/status`, { to }), onSuccess: () => qc.invalidateQueries({ queryKey: ['orders', venueId] }) }),
  }
}

// ── Ticket printing ──────────────────────────────────────────
// An 80mm-wide kitchen/counter ticket through the browser print dialog
// (hidden iframe, same approach as the rota print). Direct Epson printing
// comes with the POS printer layer.

export function printTicket(order, venue) {
  const tz = venue?.timezone || 'Europe/London'
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const lines = (order.items || []).map(i => `
    <div class="l"><div><b>${i.qty} x ${esc(i.name)}</b>${(i.options || []).length ? `<div class="o">${esc(i.options.map(o => o.label).join(', '))}</div>` : ''}${countParts(i.parts).map(({ part: p, count }) => `<div class="o">&rsaquo; ${count > 1 ? count + ' x ' : ''}${esc(p.name)}${(p.options || []).length ? ' (' + esc(p.options.map(o => o.label).join(', ')) + ')' : ''}</div>`).join('')}${i.note ? `<div class="o">Note: ${esc(i.note)}</div>` : ''}</div><div>${money(i.line_total_pence, order.currency)}</div></div>`).join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Order ${order.order_number}</title><style>
    @page { size: 80mm auto; margin: 4mm; }
    body { font-family: -apple-system, Segoe UI, Helvetica, Arial, sans-serif; font-size: 13px; width: 72mm; margin: 0; }
    h1 { font-size: 26px; margin: 0; } .big { font-size: 18px; font-weight: 700; margin: 4px 0; }
    .l { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-bottom: 1px dashed #999; }
    .o { font-size: 12px; } .al { border: 2px solid #000; padding: 4px; margin: 6px 0; font-weight: 700; }
    .t { display: flex; justify-content: space-between; font-weight: 700; margin-top: 6px; }
  </style></head><body>
    <div>${esc(venue?.name || '')}</div>
    <h1>#${order.order_number}</h1>
    ${isGloriaFood(order) ? `<div><b>GloriaFood</b> · ${esc(order.type_label)}${order.table_number ? ' · Table ' + esc(order.table_number) : ''}</div>` : ''}
    <div class="big">${order.is_asap ? 'ASAP' : isGloriaFood(order) && order.order_type === 'delivery' ? 'Deliver' : 'Collect'} ${timeOf(order.promised_at, tz)}</div>
    <div>${esc(order.guest_name)} · ${esc(order.guest_phone || '')}</div>
    ${isGloriaFood(order) && order.address ? `<div>${esc(order.address)}</div>` : ''}
    ${order.allergy_note ? `<div class="al">ALLERGY: ${esc(order.allergy_note)}</div>` : ''}
    ${order.notes ? `<div>Note: ${esc(order.notes)}</div>` : ''}
    <div style="margin-top:6px;">${lines}</div>
    ${(order.promotions || []).map(p => `<div class="l"><div>${esc(p.name)}${p.code ? ' (' + esc(p.code) + ')' : ''}</div><div>-${money(p.discount_pence, order.currency)}</div></div>`).join('')}
    ${(order.charges || []).map(x => `<div class="l"><div>${esc(x.label || x.name)}</div><div>${money(x.amount_pence, order.currency)}</div></div>`).join('')}
    ${order.tip_pence > 0 ? `<div class="l"><div>Tip</div><div>${money(order.tip_pence, order.currency)}</div></div>` : ''}
    <div class="t"><span>Total</span><span>${money(order.total_pence, order.currency)}</span></div>
    <div>${isGloriaFood(order) ? esc(order.payment_label) : paymentWords(order)}</div>
  </body></html>`
  const frame = document.createElement('iframe')
  frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;'
  document.body.appendChild(frame)
  frame.contentDocument.open()
  frame.contentDocument.write(html)
  frame.contentDocument.close()
  setTimeout(() => {
    frame.contentWindow.focus()
    frame.contentWindow.print()
    setTimeout(() => frame.remove(), 1000)
  }, 250)
}

// ── Board ────────────────────────────────────────────────────

// compact (the phone): `tools` (sold out, pause, hours) share one row with
// the sound button, icons only; `banner` (paused, longer hours) goes under it.
export function OrderBoard({ venueId, date, compact = false, showUnpaid = false, tools = null, banner = null }) {
  const q = useOrders(venueId, date, { includeUnpaid: showUnpaid })
  // Online orders = View: the board and each order can be looked at; status
  // buttons, pay, refund and timing changes are hidden.
  const { canManage } = usePermission('web_orders')
  const actions = useOrderActions(venueId)
  const chime = useChime()
  const [openId, setOpenId] = useState(null)
  const [tab, setTab] = useState('new')
  const [showDone, setShowDone] = useState(false)
  const seen = useRef(null)
  useRealtimeOrders(venueId)

  const orders = q.data?.orders || []
  const venue = q.data?.venue
  const tz = venue?.timezone || 'Europe/London'
  // A past day is a record: open Done (where its orders are) straight away.
  const past = !!date && !!venue && date < todayIn(tz)
  useEffect(() => { setShowDone(past) }, [date, past])

  // Chime when a new order arrives (not on first load).
  useEffect(() => {
    // GloriaFood orders arrive already accepted: new ones still chime.
    const ids = new Set(orders.filter(o => o.status === 'placed' || (isGloriaFood(o) && o.status === 'accepted')).map(o => o.id))
    if (seen.current) {
      for (const id of ids) if (!seen.current.has(id)) { chime.play(); break }
    }
    seen.current = ids
  }, [orders]) // eslint-disable-line react-hooks/exhaustive-deps

  const byCol = useMemo(() => Object.fromEntries(COLUMNS.map(c => [c.key, orders.filter(o => c.statuses.includes(o.status))])), [orders])
  const open = orders.find(o => o.id === openId)

  if (q.isLoading) return <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>
  if (q.isError) return <p className="text-sm text-destructive py-8 text-center">{q.error.message}</p>

  const quick = o => {
    const next = { placed: 'accepted', accepted: 'ready', preparing: 'ready', ready: 'completed' }[o.status]
    if (!next || !canManage || o.imported) return null
    const label = { accepted: 'Accept', ready: 'Ready', completed: isGloriaFood(o) && o.order_type === 'delivery' ? 'Sent' : 'Collected' }[next]
    const m = isGloriaFood(o) ? actions.gfStatus : actions.status
    return (
      <button
        onClick={e => { e.stopPropagation(); m.mutate({ id: o.id, to: next }) }}
        disabled={m.isPending}
        className="min-h-[44px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold touch-manipulation disabled:opacity-50">
        {label}
      </button>
    )
  }

  const card = o => (
    <div key={o.id} role="button" tabIndex={0} onClick={() => setOpenId(o.id)}
      onKeyDown={e => { if (e.key === 'Enter') setOpenId(o.id) }}
      className={cn('rounded-lg border bg-background p-3 text-left cursor-pointer touch-manipulation hover:border-primary/50',
        o.status === 'placed' && 'border-amber-400 ring-1 ring-amber-300')}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-lg font-bold">#{o.order_number}</span>
            <span className={cn('text-[11px] px-2 py-0.5 rounded-full font-medium', STATUS[o.status]?.cls)}>{STATUS[o.status]?.label}</span>
            {isGloriaFood(o) && <GloriaFoodBadge />}
            {o.imported && <ImportedBadge />}
          </div>
          {!o.imported && <div className="text-sm font-medium truncate">{o.guest_name}</div>}
        </div>
        <div className="text-right shrink-0">
          <div className="flex items-center gap-1 justify-end text-sm font-semibold"><Clock className="w-3.5 h-3.5" />{o.is_asap ? 'ASAP ' : ''}{timeOf(o.promised_at, tz)}</div>
          <div className={cn('text-sm', isGloriaFood(o) && o.status === 'cancelled' && 'line-through text-muted-foreground')}>{money(o.total_pence, o.currency)}</div>
        </div>
      </div>
      <div className="mt-2 text-xs text-muted-foreground line-clamp-2">
        {o.imported ? 'From GloriaFood\'s order export: no dishes' : o.items.map(i => `${i.qty}x ${i.name}`).join(', ')}
      </div>
      <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
        <div className="flex gap-1.5 flex-wrap">
          {isGloriaFood(o) ? (
            <>
              <span className="text-[11px] px-2 py-0.5 rounded bg-gray-100 text-gray-700">{o.type_label}</span>
              <span className={cn('text-[11px] px-2 py-0.5 rounded', o.paid_online ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700')}>{o.payment_label}</span>
              {o.is_test && <span className="text-[11px] px-2 py-0.5 rounded bg-gray-100 text-gray-700">Test order</span>}
            </>
          ) : (
            <span className={cn('text-[11px] px-2 py-0.5 rounded', o.payment_status === 'paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-700')}>{paymentWords(o)}</span>
          )}
          {o.allergy_note && <span className="text-[11px] px-2 py-0.5 rounded bg-red-100 text-red-700 font-semibold inline-flex items-center gap-1"><AlertTriangle className="w-3 h-3" />Allergy</span>}
        </div>
        {quick(o)}
      </div>
    </div>
  )

  const soundBtn = compact ? (
    <button onClick={chime.on ? chime.disable : chime.enable} data-testid="orders-sound"
      aria-label={chime.on ? 'Sound on: tap to turn off' : 'Sound off: tap to turn on'} aria-pressed={chime.on}
      className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center border rounded-md touch-manipulation', chime.on ? 'bg-primary/10 border-primary/40 text-primary' : 'bg-background text-muted-foreground')}>
      {chime.on ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
    </button>
  ) : (
    <button onClick={chime.on ? chime.disable : chime.enable}
      className={cn('inline-flex items-center gap-1.5 text-sm border rounded-md px-3 min-h-[44px] touch-manipulation', chime.on && 'bg-primary/10 border-primary/40')}>
      {chime.on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />} {chime.on ? 'Sound on' : 'Sound off'}
    </button>
  )

  const actionError = actions.status.error?.message || actions.gfStatus.error?.message
  // The day's sales: GloriaFood's own test orders aren't sales.
  const sales = orders.filter(o => !['rejected', 'cancelled', 'expired', 'pending_payment'].includes(o.status) && !o.is_test)

  return (
    <div>
      {compact ? (
        <>
          <div className="flex items-center gap-2 mb-2" data-testid="orders-tools">
            {tools || <p className="flex-1 text-sm text-muted-foreground">{sales.length} orders · {money(sales.reduce((s, o) => s + o.total_pence, 0))}</p>}
            {soundBtn}
          </div>
          {banner}
          {tools && (
            <p className="text-sm text-muted-foreground mb-2" data-testid="orders-summary">
              {sales.length} orders · {money(sales.reduce((s, o) => s + o.total_pence, 0))}
            </p>
          )}
        </>
      ) : (
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <p className="text-sm text-muted-foreground">
            {sales.length} orders · {money(sales.reduce((s, o) => s + o.total_pence, 0))}
          </p>
          {soundBtn}
        </div>
      )}
      {actionError && <p className="text-sm text-destructive mb-2">{actionError}</p>}

      {compact ? (
        <>
          <div className="grid grid-cols-4 gap-1 mb-3">
            {COLUMNS.map(c => (
              <button key={c.key} onClick={() => setTab(c.key)}
                className={cn('min-h-[44px] rounded-md text-xs font-medium border touch-manipulation', tab === c.key ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>
                {c.label} {byCol[c.key].length ? `(${byCol[c.key].length})` : ''}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {byCol[tab].length ? byCol[tab].map(card) : <p className="text-sm text-muted-foreground text-center py-10">Nothing here.</p>}
          </div>
        </>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {COLUMNS.slice(0, 3).map(c => (
            <div key={c.key} className="rounded-lg bg-muted/40 p-3 min-h-[200px]">
              <h3 className="text-sm font-semibold mb-2">{c.label} <span className="text-muted-foreground font-normal">{byCol[c.key].length || ''}</span></h3>
              <div className="space-y-2">
                {byCol[c.key].length ? byCol[c.key].map(card) : <p className="text-xs text-muted-foreground py-6 text-center">None</p>}
              </div>
            </div>
          ))}
          <div className="md:col-span-3">
            <button onClick={() => setShowDone(s => !s)} className="inline-flex items-center gap-1 text-sm font-medium min-h-[44px] touch-manipulation">
              {showDone ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Done ({byCol.done.length})
            </button>
            {showDone && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">{byCol.done.map(card)}</div>}
          </div>
        </div>
      )}

      {open && (isGloriaFood(open)
        ? <GloriaFoodOrderModal order={open} venue={venue} venueId={venueId} onClose={() => setOpenId(null)} />
        : <OrderDetailModal order={open} venue={venue} venueId={venueId} onClose={() => setOpenId(null)} />)}
    </div>
  )
}

// ── Detail ───────────────────────────────────────────────────

const PREP = [0, 10, 15, 20, 30, 45]

export function OrderDetailModal({ order: summary, venue, venueId, onClose }) {
  const api = useApi()
  const detail = useQuery({ queryKey: ['order', summary.id], queryFn: () => api.get(`/orders/${summary.id}`) })
  const o = detail.data || summary
  const actions = useOrderActions(venueId)
  const { canManage } = usePermission('web_orders')
  const tz = venue?.timezone || 'Europe/London'
  const [confirm, setConfirm] = useState(null)   // 'reject' | 'cancel' | 'refund'
  const [reason, setReason] = useState('')
  const [refundAmount, setRefundAmount] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const busy = actions.status.isPending || actions.markPaid.isPending || actions.refund.isPending || actions.promised.isPending
  const err = actions.status.error || actions.markPaid.error || actions.refund.error || actions.promised.error

  const setStatus = (to, extra = {}) => actions.status.mutate({ id: o.id, to, ...extra }, { onSuccess: () => { setConfirm(null); setReason('') } })
  const refundable = o.paid_pence - o.refunded_pence
  const open = ['placed', 'accepted', 'preparing', 'ready'].includes(o.status)
  const vatByRate = {}
  // Dishes, and the charges an order flow put on (migration 236).
  for (const i of [...(o.items || []), ...(o.charges || [])]) if (Number(i.vat_rate) > 0) vatByRate[i.vat_rate] = (vatByRate[i.vat_rate] || 0) + i.vat_pence

  const pushTime = mins => {
    const base = Math.max(Date.now(), new Date(o.promised_at).getTime())
    actions.promised.mutate({ id: o.id, promised_at: new Date(base + mins * 60000).toISOString() })
  }

  const Btn = ({ onClick, children, tone = 'default', disabled }) => !canManage ? null : (
    <button onClick={onClick} disabled={busy || disabled}
      className={cn('inline-flex items-center justify-center gap-1.5 min-h-[48px] px-4 rounded-md text-sm font-semibold touch-manipulation disabled:opacity-50',
        tone === 'primary' && 'bg-primary text-primary-foreground',
        tone === 'danger' && 'bg-destructive/10 text-destructive',
        tone === 'default' && 'border bg-background')}>
      {children}
    </button>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between sticky top-0 bg-background z-10">
          <div className="flex items-center gap-2">
            <h2 className="font-bold text-lg" data-testid="order-detail-number">#{o.order_number}</h2>
            <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', STATUS[o.status]?.cls)}>{STATUS[o.status]?.label}</span>
          </div>
          <div className="flex items-center gap-1">
            <button onClick={() => printTicket(o, venue)} className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent touch-manipulation" title="Print ticket"><Printer className="w-5 h-5" /></button>
            <button onClick={onClose} aria-label="Close" data-testid="order-detail-close" className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent touch-manipulation"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {err && <p className="text-sm text-destructive">{err.message}</p>}

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-muted-foreground">{o.is_asap ? 'ASAP, ready by' : 'Collect at'}</div>
              <div className="text-2xl font-bold">{timeOf(o.promised_at, tz)}</div>
            </div>
            {open && (
              <div className="flex gap-1">
                {[10, 15, 30].map(m => <Btn key={m} onClick={() => pushTime(m)}>+{m}m</Btn>)}
              </div>
            )}
          </div>

          <div className="space-y-1 text-sm">
            <div className="font-semibold text-base">{o.guest_name}</div>
            {o.guest_phone && <a href={`tel:${o.guest_phone}`} className="flex items-center gap-2 text-primary min-h-[32px]"><Phone className="w-4 h-4" />{o.guest_phone}</a>}
            {o.guest_email && <a href={`mailto:${o.guest_email}`} className="flex items-center gap-2 text-muted-foreground min-h-[32px] break-all"><Mail className="w-4 h-4 shrink-0" />{o.guest_email}</a>}
            {o.data_consent_at && (
              <div className="text-xs text-muted-foreground">
                Agreed to order-only use of their details{o.marketing_opt_in ? ' · Subscribed to the newsletter' : ' · No newsletter'}
              </div>
            )}
          </div>

          {o.allergy_note && (
            <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-3 text-sm flex gap-2">
              <AlertTriangle className="w-5 h-5 shrink-0" /><div><strong>Allergy:</strong> {o.allergy_note}</div>
            </div>
          )}
          {o.notes && <div className="rounded-md bg-muted p-3 text-sm"><strong>Note:</strong> {o.notes}</div>}

          <div>
            {(o.items || []).map(i => (
              <div key={i.id} className="flex justify-between gap-3 py-2 border-b last:border-0 text-sm">
                <div className="min-w-0">
                  <div><strong>{i.qty} x</strong> {i.name}</div>
                  {i.flow && <div className="text-xs text-muted-foreground" data-testid="order-line-flow">Added by an order flow</div>}
                  {i.options?.length > 0 && <div className="text-xs text-muted-foreground">{i.options.map(x => x.label).join(', ')}</div>}
                  {countParts(i.parts).map(({ part: p, count }, pi) => (
                    <div key={pi} className="text-xs text-muted-foreground pl-3">› {count > 1 ? count + ' x ' : ''}{p.name}{p.options?.length ? ' (' + p.options.map(x => x.label).join(', ') + ')' : ''}</div>
                  ))}
                  {i.note && <div className="text-xs text-muted-foreground">Note: {i.note}</div>}
                </div>
                <div className="shrink-0">{money(i.line_total_pence, o.currency)}</div>
              </div>
            ))}
            <div className="flex justify-between text-sm pt-2"><span>Subtotal</span><span>{money(o.subtotal_pence, o.currency)}</span></div>
            {(o.promotions || []).map((p, n) => (
              <div key={n}className="flex justify-between text-sm text-emerald-700">
                <span>{p.name}{p.code ? ` (${p.code})` : ''}</span><span>-{money(p.discount_pence, o.currency)}</span>
              </div>
            ))}
            {(o.charges || []).map((x, n) => (
              <div key={'c' + n} className="flex justify-between text-sm" data-testid="order-charge"><span>{x.label || x.name}</span><span>{money(x.amount_pence, o.currency)}</span></div>
            ))}
            {o.tip_pence > 0 && <div className="flex justify-between text-sm"><span>Tip</span><span>{money(o.tip_pence, o.currency)}</span></div>}
            <div className="flex justify-between font-bold"><span>Total</span><span>{money(o.total_pence, o.currency)}</span></div>
            {/* A gift voucher pays only once the order is placed: before that it is held, and an order never paid lets it go. */}
            {o.voucher_pence > 0 && (o.status === 'pending_payment' || o.status === 'expired' ? (
              <div className="flex justify-between text-sm text-muted-foreground" data-testid="order-gift-voucher">
                <span>{o.status === 'expired' ? 'Gift voucher held, then let go' : 'Gift voucher held until the order is paid'}</span><span>{money(o.voucher_pence, o.currency)}</span>
              </div>
            ) : (
              <div className="flex justify-between text-sm text-emerald-700" data-testid="order-gift-voucher"><span>Paid by gift voucher</span><span>-{money(o.voucher_pence, o.currency)}</span></div>
            ))}
            {Object.entries(vatByRate).map(([r, v]) => (
              <div key={r} className="flex justify-between text-xs text-muted-foreground"><span>Includes VAT at {Number(r)}%</span><span>{money(v, o.currency)}</span></div>
            ))}
          </div>

          <div className="rounded-md border p-3 space-y-2">
            <div className="flex justify-between text-sm">
              <span className="font-semibold">{paymentWords(o)}</span>
              <span className="text-muted-foreground">{o.payment_method === 'pay_at_venue' ? 'Pay at the counter' : o.payment_method === 'gift_voucher' ? 'Gift voucher' : o.payment_method}</span>
            </div>
            {o.paid_pence > 0 && <div className="text-xs text-muted-foreground">Paid {money(o.paid_pence, o.currency)}{o.voucher_pence > 0 ? ` (${money(o.voucher_pence, o.currency)} by gift voucher)` : ''}{o.refunded_pence ? ` · refunded ${money(o.refunded_pence, o.currency)}` : ''}</div>}
            {/* Still due on an open order, whatever the method: all of it at the counter, or what the card and gift vouchers didn't pay. */}
            {open && o.paid_pence < o.total_pence && (
              <div className="text-sm font-medium" data-testid="order-still-due">Take {money(o.total_pence - o.paid_pence, o.currency)} when the guest collects</div>
            )}
            {open && o.paid_pence < o.total_pence && o.status !== 'pending_payment' && (
              <div className="grid grid-cols-2 gap-2">
                <Btn onClick={() => actions.markPaid.mutate({ id: o.id, method: 'cash' })}><Banknote className="w-4 h-4" />Paid cash</Btn>
                <Btn onClick={() => actions.markPaid.mutate({ id: o.id, method: 'card_terminal' })}><CreditCard className="w-4 h-4" />Paid card</Btn>
              </div>
            )}
            {refundable > 0 && confirm !== 'refund' && <Btn onClick={() => { setConfirm('refund'); setRefundAmount((refundable / 100).toFixed(2)) }}><RotateCcw className="w-4 h-4" />Refund</Btn>}
            {confirm === 'refund' && (
              <div className="space-y-2 bg-muted/50 rounded p-2">
                <label className="block text-xs font-medium">Amount (£, up to {money(refundable, o.currency)})
                  <input value={refundAmount} onChange={e => setRefundAmount(e.target.value)} inputMode="decimal"
                    className="mt-1 w-full border rounded px-3 min-h-[44px] bg-background" />
                </label>
                <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (optional)"
                  className="w-full border rounded px-3 min-h-[44px] bg-background text-sm" />
                <p className="text-xs text-muted-foreground">Online payments go back to the card. Cash or card-terminal payments are only recorded: give the money back at the counter.</p>
                <div className="flex gap-2">
                  <Btn tone="danger" onClick={() => actions.refund.mutate({ id: o.id, amount_pence: Math.round(Number(refundAmount) * 100), reason: reason || null }, { onSuccess: () => { setConfirm(null); setReason('') } })}
                    disabled={!(Number(refundAmount) > 0)}>Yes, refund {money(Math.round(Number(refundAmount) * 100) || 0, o.currency)}</Btn>
                  <Btn onClick={() => setConfirm(null)}>Cancel</Btn>
                </div>
              </div>
            )}
          </div>

          {o.status === 'placed' && confirm !== 'reject' && (
            <div className="space-y-2">
              <div className="text-xs font-medium text-muted-foreground">Accept and set the ready time</div>
              <div className="grid grid-cols-3 gap-2">
                {PREP.map(m => (
                  <Btn key={m} tone={m === 0 ? 'primary' : 'default'} onClick={() => setStatus('accepted', m ? { prep_minutes: m } : {})}>
                    <CheckCircle2 className="w-4 h-4" />{m ? `${m} min` : 'Accept'}
                  </Btn>
                ))}
              </div>
              <Btn tone="danger" onClick={() => setConfirm('reject')}><Ban className="w-4 h-4" />Reject</Btn>
            </div>
          )}
          {['accepted'].includes(o.status) && <Btn onClick={() => setStatus('preparing')}><ChefHat className="w-4 h-4" />Preparing</Btn>}
          {['accepted', 'preparing'].includes(o.status) && <Btn tone="primary" onClick={() => setStatus('ready')}><PackageCheck className="w-4 h-4" />Ready to collect</Btn>}
          {o.status === 'ready' && <Btn tone="primary" onClick={() => setStatus('completed')}><CheckCircle2 className="w-4 h-4" />Collected</Btn>}
          {['accepted', 'preparing', 'ready'].includes(o.status) && confirm !== 'cancel' && (
            <Btn tone="danger" onClick={() => setConfirm('cancel')}><Ban className="w-4 h-4" />Cancel order</Btn>
          )}
          {(confirm === 'reject' || confirm === 'cancel') && (
            <div className="rounded-md border border-destructive/40 p-3 space-y-2">
              <p className="text-sm font-semibold">{confirm === 'reject' ? 'Reject this order?' : 'Cancel this order?'}</p>
              <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason for the guest (optional)"
                className="w-full border rounded px-3 min-h-[44px] bg-background text-sm" />
              {refundable > 0 && <p className="text-xs text-muted-foreground">{money(refundable, o.currency)} paid will be refunded.</p>}
              <div className="flex gap-2">
                <Btn tone="danger" onClick={() => setStatus(confirm === 'reject' ? 'rejected' : 'cancelled', { reason: reason || null })}>Yes, {confirm}</Btn>
                <Btn onClick={() => setConfirm(null)}>Keep it</Btn>
              </div>
            </div>
          )}

          {detail.data?.events && (
            <div>
              <button onClick={() => setShowHistory(s => !s)} className="text-sm font-medium inline-flex items-center gap-1 min-h-[44px] touch-manipulation">
                {showHistory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} History
              </button>
              {showHistory && (
                <ul className="text-xs space-y-1">
                  {detail.data.events.map(e => (
                    <li key={e.id} className="flex gap-2">
                      <span className="text-muted-foreground shrink-0">{timeOf(e.created_at, tz)}</span>
                      <span>{eventLabel(e, o.currency)}{e.actor && e.actor !== 'system' ? ` · ${e.actor}` : ''}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── GloriaFood order ─────────────────────────────────────────
// Read-only apart from our own board status: GloriaFood took the order and
// any payment, and isn't told when it moves here.

export function GloriaFoodOrderModal({ order: o, venue, venueId, onClose }) {
  const actions = useOrderActions(venueId)
  const { canManage } = usePermission('web_orders')
  const tz = venue?.timezone || 'Europe/London'
  const busy = actions.gfStatus.isPending
  const err = actions.gfStatus.error
  const delivery = o.order_type === 'delivery'
  const setStatus = to => actions.gfStatus.mutate({ id: o.id, to })
  const cancelled = o.status === 'cancelled'
  const imported = !!o.imported
  const Line = ({ label, pence, minus }) => pence ? (
    <div className={cn('flex justify-between text-sm', minus && 'text-emerald-700')}>
      <span>{label}</span><span>{minus ? '-' : ''}{money(pence, o.currency)}</span>
    </div>
  ) : null

  const Btn = ({ onClick, children, primary, disabled }) => !canManage ? null : (
    <button onClick={onClick} disabled={busy || disabled}
      className={cn('inline-flex items-center justify-center gap-1.5 min-h-[48px] px-4 rounded-md text-sm font-semibold touch-manipulation disabled:opacity-50',
        primary ? 'bg-primary text-primary-foreground' : 'border bg-background')}>
      {children}
    </button>
  )

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="px-5 min-h-14 py-1.5 border-b flex items-center justify-between gap-2 sticky top-0 bg-background z-10">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 min-w-0">
            <h2 className="font-bold text-lg">#{o.order_number}</h2>
            <span className={cn('text-xs px-2 py-0.5 rounded-full font-medium', STATUS[o.status]?.cls)}>{STATUS[o.status]?.label}</span>
            <GloriaFoodBadge />
            {imported && <ImportedBadge />}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {!imported && <button onClick={() => printTicket(o, venue)} className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent touch-manipulation" title="Print ticket"><Printer className="w-5 h-5" /></button>}
            <button onClick={onClose} className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent touch-manipulation"><X className="w-5 h-5" /></button>
          </div>
        </div>

        <div className="p-5 space-y-5">
          {err && <p className="text-sm text-destructive">{err.message}</p>}
          {cancelled && (
            <div className="rounded-md bg-red-50 border border-red-200 text-red-800 p-3 text-sm">This order was cancelled in GloriaFood.</div>
          )}
          {o.is_test && (
            <div className="rounded-md bg-muted p-3 text-sm">A GloriaFood test order (placed from GloriaFood&apos;s menu preview). It isn&apos;t counted in Cash-up.</div>
          )}
          {imported && (
            <div className="rounded-md bg-muted p-3 text-sm">
              Imported from GloriaFood&apos;s order export{o.import_file ? <> ({o.import_file}{o.import_line ? `, line ${o.import_line}` : ''})</> : ''}.
              The export has no dishes or customer details, so only the amounts are here. It can be looked at, not moved.
            </div>
          )}

          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs text-muted-foreground">{o.type_label}{imported ? (delivery ? ', delivered at' : ', collected at') : o.is_asap ? ', as soon as possible by' : delivery ? ', deliver at' : ', ready at'}</div>
              <div className="text-2xl font-bold">{timeOf(o.promised_at, tz)}</div>
            </div>
            {o.table_number && <div className="text-right"><div className="text-xs text-muted-foreground">Table</div><div className="text-xl font-bold">{o.table_number}</div></div>}
          </div>

          {!imported && (
            <div className="space-y-1 text-sm">
              <div className="font-semibold text-base">{o.guest_name}</div>
              {o.guest_phone && <a href={`tel:${o.guest_phone}`} className="flex items-center gap-2 text-primary min-h-[32px]"><Phone className="w-4 h-4" />{o.guest_phone}</a>}
              {o.address && <div className="flex items-start gap-2 text-muted-foreground"><MapPin className="w-4 h-4 shrink-0 mt-0.5" />{o.address}</div>}
            </div>
          )}

          {o.notes && <div className="rounded-md bg-muted p-3 text-sm"><strong>Note:</strong> {o.notes}</div>}

          <div>
            {(o.items || []).map(i => (
              <div key={i.id} className="flex justify-between gap-3 py-2 border-b last:border-0 text-sm">
                <div className="min-w-0">
                  <div><strong>{i.qty} x</strong> {i.name}</div>
                  {i.options?.length > 0 && <div className="text-xs text-muted-foreground">{i.options.map(x => x.label).join(', ')}</div>}
                  {countParts(i.parts).map(({ part: p, count }, pi) => (
                    <div key={pi} className="text-xs text-muted-foreground pl-3">› {count > 1 ? count + ' x ' : ''}{p.name}{p.options?.length ? ' (' + p.options.map(x => x.label).join(', ') + ')' : ''}</div>
                  ))}
                  {i.note && <div className="text-xs text-muted-foreground">Note: {i.note}</div>}
                </div>
                <div className="shrink-0">{money(i.line_total_pence, o.currency)}</div>
              </div>
            ))}
            <div className="pt-2 space-y-0.5">
              {!(o.items || []).length && <Line label="Food subtotal" pence={o.subtotal_pence} />}
              <Line label="Discounts" pence={o.discount_pence} minus />
              <Line label="Delivery" pence={o.delivery_fee_pence} />
              <Line label="Service fees" pence={o.service_fee_pence} />
              <Line label="Tip" pence={o.tip_pence} />
              <div className="flex justify-between font-bold"><span>Total</span><span>{money(o.total_pence, o.currency)}</span></div>
              {o.tax_pence > 0 && <div className="flex justify-between text-xs text-muted-foreground"><span>Tax</span><span>{money(o.tax_pence, o.currency)}</span></div>}
            </div>
          </div>

          <div className="rounded-md border p-3 text-sm flex justify-between gap-3">
            <span className="font-semibold">{o.payment_label}</span>
            {o.used_payment_methods?.length > 1 && <span className="text-muted-foreground">Paid two ways</span>}
          </div>

          {!cancelled && !imported && (
            <div className="space-y-2">
              <div className="grid grid-cols-3 gap-2">
                <Btn onClick={() => setStatus('preparing')} disabled={o.status === 'preparing'}><ChefHat className="w-4 h-4" />Preparing</Btn>
                <Btn onClick={() => setStatus('ready')} primary={o.status !== 'ready' && o.status !== 'completed'} disabled={o.status === 'ready'}><PackageCheck className="w-4 h-4" />Ready</Btn>
                <Btn onClick={() => setStatus('completed')} primary={o.status === 'ready'} disabled={o.status === 'completed'}><CheckCircle2 className="w-4 h-4" />{delivery ? 'Sent' : 'Collected'}</Btn>
              </div>
              {o.status !== 'accepted' && <Btn onClick={() => setStatus('accepted')}><RotateCcw className="w-4 h-4" />Back to In progress</Btn>}
              <p className="text-xs text-muted-foreground">These only move the order on this board. GloriaFood isn&apos;t told.</p>
              {o.board_status_by && <p className="text-xs text-muted-foreground">Last moved by {o.board_status_by}{o.board_status_at ? ' at ' + timeOf(o.board_status_at, tz) : ''}.</p>}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

function eventLabel(e, cur) {
  if (e.type === 'status') return STATUS[e.to_status]?.label + (e.detail?.reason ? ` (${e.detail.reason})` : '') + (e.detail?.auto ? ' automatically' : '')
  if (e.type === 'payment') return e.detail?.method ? `Paid ${e.detail.method === 'cash' ? 'cash' : 'by card'} ${money(e.detail.amount_pence, cur)}` : `Payment ${e.detail?.status}`
  if (e.type === 'refund') return `Refunded ${money(e.detail?.amount_pence || 0, cur)}${e.detail?.reason ? ` (${e.detail.reason})` : ''}${e.detail?.error ? ` · failed: ${e.detail.error}` : ''}`
  if (e.type === 'time') return 'Ready time changed'
  return e.detail?.message || e.type
}

// ── Sold out ─────────────────────────────────────────────────

export function AvailabilityModal({ venueId, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // In a form sheet Pepper filled (open_form's sold_out values,
  // components/forms/fill.jsx): its dishes are marked with the button it
  // chose until the person presses OK (which marks them) or another button.
  // Each change is a line of what was saved, for the chat's card.
  const fill = useFormFill()
  const q = useQuery({ queryKey: ['order-availability', venueId], queryFn: () => api.get(`/orders/availability/${venueId}`) })
  const set = useMutation({
    mutationFn: ({ itemId, sold_out }) => api.put(`/orders/availability/${venueId}/${itemId}`, { sold_out }),
    onSuccess: (_, { itemId, sold_out, name }) => {
      qc.invalidateQueries({ queryKey: ['order-availability', venueId] })
      if (fill?.filled('dishes:' + itemId)) fill.clear('dishes:' + itemId)
      fill?.saved((name || 'A dish') + (sold_out === 'today' ? ' sold out today' : sold_out ? ' sold out until back on' : ' back on'), 'dish:' + itemId)
    },
  })
  const pepperOf = i => {
    const d = (fill?.values?.dishes ?? []).find(x => x.id === i.id)
    return d && !i.sold_out && fill.filled('dishes:' + i.id) ? d : null
  }
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-lg max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="px-5 h-14 border-b flex items-center justify-between sticky top-0 bg-background">
          <h2 className="font-semibold">Sold out</h2>
          <button onClick={onClose} className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5">
          <p className="text-xs text-muted-foreground mb-3">Sold out dishes stay on the online menu but can't be ordered. "Today" turns back on at midnight.</p>
          {set.error && <p className="text-sm text-destructive mb-2">{set.error.message}</p>}
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin" />}
          {(q.data?.menus || []).map(m => (
            <div key={m.id} className="mb-4">
              {q.data.menus.length > 1 && <h3 className="text-sm font-semibold mb-1">{m.name}</h3>}
              {m.sections.map(s => (
                <div key={s.id} className="mb-3">
                  <div className="text-xs uppercase tracking-wide text-muted-foreground mb-1">{s.title}</div>
                  {s.items.map(i => {
                    const p = pepperOf(i)
                    return (
                    <div key={i.id} className={cn('flex flex-wrap items-center justify-between gap-2 py-1.5 border-b last:border-0', p && FILLED_CLASS + ' rounded-md px-2')}
                      data-testid="sold-out-row" data-pepper={p ? p.until : undefined}>
                      <span className={cn('text-sm', i.sold_out && 'line-through text-muted-foreground')}>{i.name}</span>
                      <div className="flex gap-1 shrink-0">
                        {i.sold_out ? (
                          <button onClick={() => set.mutate({ itemId: i.id, sold_out: false, name: i.name })}
                            className="min-h-[48px] px-3 rounded-md border text-sm font-medium touch-manipulation">Back on</button>
                        ) : (
                          <>
                            <button onClick={() => set.mutate({ itemId: i.id, sold_out: 'today', name: i.name })} aria-pressed={p?.until === 'today' || undefined}
                              className={cn('min-h-[48px] px-3 rounded-md bg-destructive/10 text-destructive text-sm font-medium touch-manipulation', p?.until === 'today' && 'ring-2 ring-violet-500')}>Today</button>
                            <button onClick={() => set.mutate({ itemId: i.id, sold_out: 'indefinite', name: i.name })} aria-pressed={p?.until === 'indefinite' || undefined}
                              className={cn('min-h-[48px] px-3 rounded-md border text-sm touch-manipulation', p?.until === 'indefinite' && 'ring-2 ring-violet-500')}>Until back on</button>
                          </>
                        )}
                      </div>
                      {p && (
                        <PepperMark k={'dishes:' + i.id} className="w-full justify-end"
                          onAccept={() => set.mutate({ itemId: i.id, sold_out: p.until, name: i.name })} />
                      )}
                    </div>
                    )
                  })}
                </div>
              ))}
            </div>
          ))}
          {q.data && !q.data.menus.length && <p className="text-sm text-muted-foreground">No menus are set up for online ordering yet (Online ordering setup).</p>}
        </div>
      </div>
    </div>
  )
}

// ── Pause ────────────────────────────────────────────────────

export function PauseButton({ venueId, ordering, iconOnly = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [msg, setMsg] = useState('')
  const { canManage } = usePermission('web_orders')
  const m = useMutation({
    mutationFn: body => api.post(`/orders/pause/${venueId}`, body),
    onSuccess: () => { setAsking(false); qc.invalidateQueries({ queryKey: ['orders', venueId] }) },
  })
  if (!ordering || !canManage) return null
  if (iconOnly) {
    return (
      <>
        {ordering.is_paused ? (
          <button onClick={() => m.mutate({ paused: false })} disabled={m.isPending} data-testid="orders-pause"
            aria-label="Orders are paused: tap to resume" aria-pressed="true"
            className="w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md bg-amber-500 text-white touch-manipulation disabled:opacity-50">
            {m.isPending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Play className="w-5 h-5" />}
          </button>
        ) : (
          <button onClick={() => setAsking(true)} data-testid="orders-pause" aria-label="Pause orders"
            className="w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md border bg-background touch-manipulation">
            <Pause className="w-5 h-5" />
          </button>
        )}
        {asking && (
          <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => setAsking(false)}>
            <div className="bg-background rounded-xl shadow-2xl w-full max-w-sm max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-testid="pause-modal">
              <div className="px-5 h-14 border-b flex items-center justify-between">
                <h2 className="font-semibold">Pause online orders</h2>
                <button onClick={() => setAsking(false)} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent"><X className="w-5 h-5" /></button>
              </div>
              <div className="p-5 space-y-3">
                <p className="text-sm text-muted-foreground">Guests can still see the menu but can&apos;t order until you resume. Orders already placed carry on.</p>
                <input value={msg} onChange={e => setMsg(e.target.value)} placeholder="Message for guests (optional)"
                  className="w-full border rounded-md px-3 min-h-[48px] text-sm bg-background" />
                {m.error && <p className="text-sm text-destructive">{m.error.message}</p>}
                <div className="flex gap-2">
                  <button onClick={() => m.mutate({ paused: true, message: msg || null })} disabled={m.isPending}
                    className="flex-1 min-h-[48px] rounded-md bg-amber-500 text-white text-sm font-semibold touch-manipulation disabled:opacity-50">Pause orders</button>
                  <button onClick={() => setAsking(false)} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Cancel</button>
                </div>
              </div>
            </div>
          </div>
        )}
      </>
    )
  }
  if (ordering.is_paused) {
    return (
      <button onClick={() => m.mutate({ paused: false })} disabled={m.isPending}
        className="min-h-[44px] px-4 rounded-md bg-amber-500 text-white text-sm font-semibold touch-manipulation">
        Paused: resume orders
      </button>
    )
  }
  if (asking) {
    return (
      <div className="flex gap-2 items-center flex-wrap">
        <input value={msg} onChange={e => setMsg(e.target.value)} placeholder="Message for guests (optional)"
          className="border rounded px-3 min-h-[44px] text-sm bg-background" />
        <button onClick={() => m.mutate({ paused: true, message: msg || null })}
          className="min-h-[44px] px-4 rounded-md bg-amber-500 text-white text-sm font-semibold touch-manipulation">Pause</button>
        <button onClick={() => setAsking(false)} className="min-h-[44px] px-3 rounded-md border text-sm touch-manipulation">Cancel</button>
      </div>
    )
  }
  return (
    <button onClick={() => setAsking(true)} className="min-h-[44px] px-4 rounded-md border text-sm font-medium touch-manipulation">
      Pause orders
    </button>
  )
}

// ── Ordering hours today (migration 223) ─────────────────────

const toMinutes = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m }
const asTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')
const windowsText = ws => ws.map(w => `${w.open}–${w.close}`).join(', ')

// Taking orders later than usual today: shown under the board's buttons.
export function HoursNotice({ ordering }) {
  const h = ordering?.hours_today
  if (!ordering?.is_enabled || !h?.extended) return null
  const usual = h.usual.length ? h.usual[h.usual.length - 1].close : null
  return (
    <div className="rounded-md bg-emerald-50 text-emerald-900 border border-emerald-200 p-3 text-sm mb-2" data-testid="hours-notice">
      Taking online orders until <strong>{h.extended.until}</strong> today{usual ? ` (usually ${usual})` : ''}.
    </div>
  )
}

// The clock button: take orders later today, or back to the usual hours.
export function HoursButton({ venueId, ordering, iconOnly = false }) {
  const [open, setOpen] = useState(false)
  const { canManage } = usePermission('web_orders')
  const h = ordering?.hours_today
  if (!ordering?.is_enabled || !canManage || !h) return null
  const label = h.extended ? `Ordering hours: open until ${h.extended.until} today` : 'Ordering hours today'
  return (
    <>
      {iconOnly ? (
        <button onClick={() => setOpen(true)} aria-label={label} data-testid="orders-hours"
          className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded-md border touch-manipulation',
            h.extended ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-background')}>
          <Clock3 className="w-5 h-5" />
        </button>
      ) : (
        <button onClick={() => setOpen(true)} data-testid="orders-hours"
          className={cn('inline-flex items-center gap-1.5 min-h-[44px] px-4 rounded-md border text-sm font-medium touch-manipulation',
            h.extended && 'bg-emerald-600 border-emerald-600 text-white')}>
          <Clock3 className="w-4 h-4" /> {h.extended ? `Open until ${h.extended.until}` : 'Hours today'}
        </button>
      )}
      {open && <HoursModal venueId={venueId} hours={h} onClose={() => setOpen(false)} />}
    </>
  )
}

function HoursModal({ venueId, hours: h, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const now = toMinutes(h.now)
  const last = h.windows.length ? toMinutes(h.windows[h.windows.length - 1].close) : null
  const usualClose = h.usual.length ? toMinutes(h.usual[h.usual.length - 1].close) : null
  // Choices every half hour after the later of today's close and now.
  const base = Math.max(last ?? now, Math.ceil(now / 15) * 15)
  const choices = [30, 60, 90, 120].map(d => base + d).filter(m => m <= 23 * 60 + 59).map(asTime)
  const [until, setUntil] = useState(choices[0] || '')
  const m = useMutation({
    mutationFn: body => api.post(`/orders/hours/${venueId}`, body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['orders', venueId] }); onClose() },
  })
  const u = /^\d{2}:\d{2}$/.test(until) ? toMinutes(until) : null
  const problem = u == null ? 'Pick a time'
    : u <= now ? `Pick a time later than now (${h.now})`
    : usualClose != null && u <= usualClose ? `Online ordering already runs until ${asTime(usualClose)} today`
    : null
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-background rounded-xl shadow-2xl w-full max-w-sm max-h-[85vh] overflow-y-auto" onClick={e => e.stopPropagation()} data-testid="hours-modal">
        <div className="px-5 h-14 border-b flex items-center justify-between sticky top-0 bg-background">
          <h2 className="font-semibold">Online ordering hours today</h2>
          <button onClick={onClose} aria-label="Close" className="w-11 h-11 flex items-center justify-center rounded hover:bg-accent"><X className="w-5 h-5" /></button>
        </div>
        <div className="p-5 space-y-4">
          <p className="text-sm" data-testid="hours-usual">
            <span className="text-muted-foreground">Usual hours today: </span>
            <strong>{h.usual.length ? windowsText(h.usual) : 'closed'}</strong>
          </p>
          {h.extended && (
            <div className="rounded-md bg-emerald-50 border border-emerald-200 p-3 text-sm space-y-2">
              <p>Taking orders until <strong>{h.extended.until}</strong> today{h.extended.by ? ` (set by ${h.extended.by})` : ''}.</p>
              <button onClick={() => m.mutate({ until: null })} disabled={m.isPending} data-testid="hours-reset"
                className="min-h-[48px] px-4 rounded-md border bg-background text-sm font-medium touch-manipulation disabled:opacity-50">
                Back to the usual hours
              </button>
            </div>
          )}
          <div>
            <p className="text-sm font-medium mb-2">Take orders until</p>
            {choices.length > 0 && (
              <div className="grid grid-cols-4 gap-2 mb-2">
                {choices.map(c => (
                  <button key={c} onClick={() => setUntil(c)} aria-pressed={until === c}
                    className={cn('min-h-[48px] rounded-md border text-sm font-semibold touch-manipulation',
                      until === c ? 'bg-primary text-primary-foreground border-primary' : 'bg-background')}>
                    {c}
                  </button>
                ))}
              </div>
            )}
            <label className="flex items-center gap-2 text-sm">
              <span className="text-muted-foreground">Another time</span>
              <input type="time" value={until} onChange={e => setUntil(e.target.value)} step={300} max="23:59" data-testid="hours-time"
                className="border rounded-md px-3 min-h-[48px] text-sm bg-background" />
            </label>
          </div>
          <p className="text-xs text-muted-foreground">
            Guests can pick collection times up to then, today only: tomorrow goes back to the usual hours. Menus with set times still follow them.
          </p>
          {(m.error || (until && problem)) && <p className="text-sm text-destructive">{m.error?.message || problem}</p>}
          <div className="flex gap-2">
            <button onClick={() => m.mutate({ until })} disabled={!!problem || m.isPending} data-testid="hours-save"
              className="flex-1 min-h-[48px] rounded-md bg-primary text-primary-foreground text-sm font-semibold touch-manipulation disabled:opacity-50">
              {m.isPending ? <Loader2 className="w-4 h-4 animate-spin mx-auto" /> : `Take orders until ${problem ? '…' : until}`}
            </button>
            <button onClick={onClose} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Cancel</button>
          </div>
        </div>
      </div>
    </div>
  )
}
