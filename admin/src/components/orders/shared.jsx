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
  Phone, Mail, AlertTriangle, Printer, CheckCircle2, ChefHat, PackageCheck,
  RotateCcw, Loader2, Volume2, VolumeX, ChevronDown, ChevronUp, Banknote, CreditCard, MapPin,
  Pause, Play, Clock3, ShoppingBag, Bike,
} from 'lucide-react'
import { useApi, onSignedInAgain } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useNow } from '@/hooks/useNow'
import { useStepGuard } from '@/hooks/useStepGuard'
import { cn } from '@/lib/utils'
import { useFormFill, PepperMark, FILLED_CLASS } from '@/components/forms/fill'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, Segmented, errorText, inputCls } from '@/components/kit'
import { APPS } from '@shared/deliveryApps.js'
import { formatPence } from '@shared/orderPricing.js'
import { countParts } from '@shared/combos.js'
import { addressLine } from '@shared/delivery.js'
import { needsSignIn } from '@shared/signIn.js'
import {
  STATUS, dueWords, eventWords, isOpen, methodWords, paymentWords, refundAmount, salesWords, shortDay, stillDue, windowsWords, delivers, statusOf, laterWords,
} from '@shared/orderWords.js'

export { STATUS }

export const COLUMNS = [
  { key: 'new',      label: 'New',        statuses: ['placed'],                empty: 'No new orders.' },
  { key: 'progress', label: 'Being made', statuses: ['accepted', 'preparing'], empty: 'Nothing being made.' },
  { key: 'ready',    label: 'Ready',      statuses: ['ready'],                 empty: 'Nothing waiting to go.' },
  { key: 'done',     label: 'Done',       statuses: ['completed', 'rejected', 'cancelled', 'expired', 'pending_payment'], empty: 'Nothing finished yet.' },
]

// 48 px on the phone too, where the kit's buttons are 44.
const TALL = 'min-h-[48px]'

export const money = (p, cur = 'GBP') => formatPence(p, cur)
/** An amount an app may not have sent: not known, never nought. */
export const amount = (p, cur) => (p == null ? 'Not shown' : money(p, cur))

export const isGloriaFood = o => o?.source === 'gloriafood'
// Deliveroo and Just Eat (migration 448): on past days, to look at only.
export const isApp = o => Object.hasOwn(APPS, o?.source ?? '')

export function GloriaFoodBadge({ className }) {
  return <Chip className={cn('font-semibold bg-orange-100 text-orange-800', className)}>GloriaFood</Chip>
}

/** An order that came from GloriaFood's order export, not from GloriaFood directly. */
export function ImportedBadge({ className }) {
  return <Chip className={className}>Imported</Chip>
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
    const order = data?.order ?? data
    if (order?.id) {
      qc.setQueryData(['order', order.id], order)
      // The card moves with the answer, not with the refetch: until then its button would do the same step again.
      qc.setQueriesData({ queryKey: ['orders', venueId] }, d => d && { ...d, orders: d.orders.map(o => (o.id === order.id ? { ...o, ...order } : o)) })
    }
    qc.invalidateQueries({ queryKey: ['orders', venueId] })
  }
  return {
    // take: what was still due is paid at the counter first ('cash' or 'card_terminal').
    status: useMutation({
      mutationFn: async ({ id, take, ...body }) => {
        if (take) done(await api.post(`/orders/${id}/mark-paid`, { method: take }))
        return api.post(`/orders/${id}/status`, body)
      },
      onSuccess: done,
    }),
    promised: useMutation({ mutationFn: ({ id, promised_at }) => api.post(`/orders/${id}/promised`, { promised_at }), onSuccess: done }),
    markPaid: useMutation({ mutationFn: ({ id, method }) => api.post(`/orders/${id}/mark-paid`, { method }), onSuccess: done }),
    refund: useMutation({ mutationFn: ({ id, ...body }) => api.post(`/orders/${id}/refund`, body), onSuccess: done }),
    gfStatus: useMutation({ mutationFn: ({ id, to }) => api.post(`/orders/gloriafood/${id}/status`, { to }), onSuccess: done }),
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
    <div class="big">${delivers(order) && !isGloriaFood(order) ? 'DELIVERY ' : ''}${order.is_asap ? 'ASAP' : delivers(order) ? (isGloriaFood(order) ? 'Deliver' : 'by') : 'Collect'} ${timeOf(order.promised_at, tz)}</div>
    ${order.service_date && order.service_date !== todayIn(tz) ? `<div class="big">${esc(shortDay(order.service_date))}</div>` : ''}
    <div>${esc(order.guest_name)} · ${esc(order.guest_phone || '')}</div>
    ${isGloriaFood(order) && order.address ? `<div>${esc(order.address)}</div>` : ''}
    ${order.delivery ? `<div class="big">${esc(addressLine(order.delivery))}</div>${order.delivery.instructions ? `<div>For the driver: ${esc(order.delivery.instructions)}</div>` : ''}` : ''}
    ${order.allergy_note ? `<div class="al">ALLERGY: ${esc(order.allergy_note)}</div>` : ''}
    ${order.notes ? `<div>Note: ${esc(order.notes)}</div>` : ''}
    <div style="margin-top:6px;">${lines}</div>
    ${(order.promotions || []).map(p => `<div class="l"><div>${esc(p.name)}${p.code ? ' (' + esc(p.code) + ')' : ''}</div><div>-${money(p.discount_pence, order.currency)}</div></div>`).join('')}
    ${(order.charges || []).map(x => `<div class="l"><div>${esc(x.label || x.name)}</div><div>${money(x.amount_pence, order.currency)}</div></div>`).join('')}
    ${order.tip_pence > 0 ? `<div class="l"><div>Tip</div><div>${money(order.tip_pence, order.currency)}</div></div>` : ''}
    <div class="t"><span>Total</span><span>${money(order.total_pence, order.currency)}</span></div>
    <div>${isGloriaFood(order) ? esc(order.payment_label) : paymentWords(order) + (stillDue(order) ? ': take ' + money(stillDue(order), order.currency) : '')}</div>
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

const dishes = items => items.map(i => i.qty + ' x ' + i.name).join(', ')

/** One order on the board. The card opens it; `step` is the button for what happens next. */
function OrderCard({ o, tz, nowMs, today, onOpen, step, error }) {
  const fresh = o.status === 'placed'
  const due = today ? dueWords(o, nowMs) : null
  const take = isGloriaFood(o) || isApp(o) ? 0 : stillDue(o)
  const here = o.fulfilment === 'delivery'   // our own delivery (GloriaFood's says its type itself)
  // New and Ready are their column's name: a card says its status where its column holds several.
  const several = !['placed', 'ready'].includes(o.status)
  return (
    <div data-testid="order-card" data-status={o.status}
      className={cn('rounded-xl border bg-background overflow-hidden', due?.late && 'border-red-300', fresh && 'border-2 border-amber-500 bg-amber-50')}>
      {/* kit-ok: the whole order opens it */}
      <button type="button" onClick={onOpen} className="w-full text-left px-4 pt-3 pb-3 space-y-2 touch-manipulation">
        <span className="flex items-start justify-between gap-3">
          <span className="min-w-0">
            <span className="block text-xl font-extrabold tabular-nums">#{o.order_number}</span>
            {!o.imported && <span className="block text-sm font-semibold truncate">{o.guest_name}</span>}
          </span>
          <span className="text-right shrink-0">
            <span className="block text-xl font-extrabold tabular-nums">{o.is_asap ? 'ASAP ' : ''}{timeOf(o.promised_at, tz)}</span>
            {due && <span className={cn('block text-sm font-medium', due.late ? 'text-red-700' : 'text-muted-foreground')} data-testid="order-due">{due.text}</span>}
          </span>
        </span>
        <span className="text-sm line-clamp-3">
          {o.imported && !isApp(o) ? 'From GloriaFood\'s order export: no dishes' : dishes(o.items)}
        </span>
        {o.allergy_note && (
          <span className="flex items-start gap-2 rounded-lg bg-red-100 text-red-800 px-3 py-2 text-sm font-semibold">
            <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" /><span className="line-clamp-3">Allergy: {o.allergy_note}</span>
          </span>
        )}
        <span className="flex flex-wrap items-center gap-1.5">
          <span className={cn('text-sm font-semibold tabular-nums mr-1', o.status === 'cancelled' && 'line-through text-muted-foreground')}>{amount(o.total_pence, o.currency)}</span>
          {several && !isApp(o) && <Chip tone={statusOf(o)?.tone}>{statusOf(o)?.label}</Chip>}
          {isApp(o) && <><Chip tone="info">{o.source_label}</Chip><AppStatus o={o} /></>}
          {o.channel === 'phone' && <Chip tone="info" testid="order-phone">{o.guest_change ? 'By phone, changed by the guest' : 'By phone'}</Chip>}
          {here && <Chip tone="info" testid="order-delivery" className="gap-1"><Bike className="w-3.5 h-3.5" /> Delivery{o.delivery?.postcode ? ', ' + o.delivery.postcode : ''}</Chip>}
          {isGloriaFood(o) && <GloriaFoodBadge />}
          {o.imported && !isApp(o) && <ImportedBadge />}
          {isApp(o) ? <Chip>{o.type_label}</Chip> : isGloriaFood(o) ? (
            <>
              <Chip>{o.type_label}</Chip>
              <Chip tone={o.paid_online ? 'done' : 'plain'}>{o.payment_label}</Chip>
              {o.is_test && <Chip>Test order</Chip>}
            </>
          ) : take
            ? <Chip tone="due">{paymentWords(o)}{take < o.total_pence ? ', take ' + money(take, o.currency) : ''}</Chip>
            : <Chip tone={o.payment_status === 'paid' ? 'done' : 'plain'}>{paymentWords(o)}</Chip>}
        </span>
      </button>
      {(step || error) && <div className="px-4 pb-4 space-y-2">{error && <ErrorNote error={error} />}{step}</div>}
    </div>
  )
}

/**
 * Collected, with money still due: take it now, or say it wasn't paid. In place
 * of the Collected button. Never asked for a delivery: the driver is paid at
 * the door, and it is marked paid once they are back. m: actions.status; onCollect: what the order is moved with.
 */
function TakeFirst({ due, m: { isPending, variables }, guard, onCollect, onCancel }) {
  const collect = take => guard(() => onCollect({ take }))
  const busy = take => isPending && variables.take === take
  return (
    <div role="group" aria-label={'Take ' + due + ' first?'} data-testid="order-take-first" className="rounded-lg border border-amber-300 bg-amber-50 text-amber-900 p-3 space-y-2">
      <p className="text-sm font-semibold">Take {due} first?</p>
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" className={cn(TALL, 'flex-1 whitespace-nowrap')} disabled={isPending} busy={busy('cash')} onClick={collect('cash')}><Banknote className="w-4 h-4" /> Paid cash</Btn>
        <Btn kind="main" className={cn(TALL, 'flex-1 whitespace-nowrap')} disabled={isPending} busy={busy('card_terminal')} onClick={collect('card_terminal')}><CreditCard className="w-4 h-4" /> Paid card</Btn>
      </div>
      <div className="flex flex-wrap gap-2 text-foreground">
        <Btn className={cn(TALL, 'px-3')} disabled={isPending} onClick={guard(onCancel)}>Cancel</Btn>
        <Btn className={cn(TALL, 'px-3')} disabled={isPending} busy={busy(null)} onClick={collect(null)}>Collected without paying</Btn>
      </div>
    </div>
  )
}

// After the board moves, its cards answer nothing for this long (OrderBoard).
const BOARD_MOVED_MS = 600

// compact (the phone): `tools` (sold out, pause, hours) share one row with
// the sound button, icons only; `banner` (paused, longer hours) goes under it.
// onDay(date): shows another day, offered beside the orders that are in for days to come.
export function OrderBoard({ venueId, date, compact = false, showUnpaid = false, tools = null, banner = null, onDay = null }) {
  const q = useOrders(venueId, date, { includeUnpaid: showUnpaid })
  // Online orders = View: the board and each order can be looked at; status
  // buttons, pay, refund and timing changes are hidden.
  const { canManage } = usePermission('web_orders')
  const actions = useOrderActions(venueId)
  const chime = useChime()
  const nowMs = useNow()
  const [openId, setOpenId] = useState(null)
  const [taking, setTaking] = useState(null)   // the order Collected was tapped on with money still due
  const [tab, setTab] = useState('new')
  const [showDone, setShowDone] = useState(false)
  const seen = useRef(null)
  useRealtimeOrders(venueId)

  const orders = q.data?.orders || []
  const venue = q.data?.venue
  const tz = venue?.timezone || 'Europe/London'
  const today = todayIn(tz)
  // A past day is a record: open Done (where its orders are) straight away.
  const past = !!date && !!venue && date < today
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
  // One for a later day isn't on this board: it chimes too, and is said above the columns.
  const later = (q.data?.later || []).filter(d => d.date !== date)
  const newest = (q.data?.later || []).reduce((n, d) => (d.newest && d.newest > n ? d.newest : n), '')
  const heard = useRef(null)
  const loaded = !!q.data
  useEffect(() => {
    if (!loaded) return
    if (heard.current != null && newest > heard.current) chime.play()
    if (heard.current == null || newest > heard.current) heard.current = newest
  }, [newest, loaded]) // eslint-disable-line react-hooks/exhaustive-deps

  const byCol = useMemo(() => Object.fromEntries(COLUMNS.map(c => [c.key, orders.filter(o => c.statuses.includes(o.status))])), [orders])
  const open = orders.find(o => o.id === openId)
  // A step takes its card off the column and the next one slides up under the finger: the second
  // tap of a double tap would move or open that order too, and Ready emails its guest. One guard for them all.
  const guard = useStepGuard(COLUMNS.map(c => byCol[c.key].map(o => o.id).join()).join('|') + '|' + taking, BOARD_MOVED_MS)

  if (q.isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
  if (q.isError && !q.data) return <ErrorNote error={q.error} />

  const quick = o => {
    const next = { placed: 'accepted', accepted: 'ready', preparing: 'ready', ready: 'completed' }[o.status]
    if (!next || !canManage || o.imported) return null
    const label = { accepted: 'Accept', ready: 'Ready', completed: delivers(o) ? 'Sent out' : 'Collected' }[next]
    const m = isGloriaFood(o) ? actions.gfStatus : actions.status
    const due = next === 'completed' && !isGloriaFood(o) && !delivers(o) ? stillDue(o) : 0
    if (due && taking === o.id) return <TakeFirst due={money(due, o.currency)} m={m} guard={guard} onCollect={paid => m.mutate({ id: o.id, to: next, ...paid })} onCancel={() => setTaking(null)} />
    return (
      <Btn kind="main" className={cn(TALL, 'w-full', o.status === 'placed' && 'h-14 text-base')} disabled={m.isPending}
        busy={m.isPending && m.variables?.id === o.id} onClick={guard(() => (due ? setTaking(o.id) : m.mutate({ id: o.id, to: next })))}>
        {label}
      </Btn>
    )
  }
  const failed = o => { const m = isGloriaFood(o) ? actions.gfStatus : actions.status; return m.variables?.id === o.id ? m.error : null }

  const card = o => (
    <OrderCard key={o.id} o={o} tz={tz} nowMs={nowMs} today={!date || date === today} onOpen={guard(() => setOpenId(o.id))} step={quick(o)} error={failed(o)} />
  )

  const soundBtn = compact ? (
    <IconBtn icon={chime.on ? Volume2 : VolumeX} label={chime.on ? 'Sound on: tap to turn off' : 'Sound off: tap to turn on'}
      onClick={chime.on ? chime.disable : chime.enable} data-testid="orders-sound" aria-pressed={chime.on}
      className={cn('border', chime.on && 'bg-primary/10 border-primary/40 text-primary')} />
  ) : (
    <Btn onClick={chime.on ? chime.disable : chime.enable} data-testid="orders-sound" aria-pressed={chime.on}>
      {chime.on ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />} {chime.on ? 'Sound is on' : 'Turn the sound on'}
    </Btn>
  )

  // The last answer stays on screen while the server can't be reached: old orders beat none.
  const stale = q.isError && (
    <Note tone="late" className="mb-3" testid="orders-stale">
      New orders may be missing: the board couldn&apos;t be brought up to date ({errorText(q.error)}). It tries again by itself every 30 seconds.
    </Note>
  )
  const ahead = later.length > 0 && !past && (
    <Note tone={later.some(d => d.fresh) ? 'due' : 'info'} className="mb-3" testid="orders-later">
      <span className="flex flex-col gap-2">
        {later.map(d => (
          <span key={d.date} className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className={cn('flex-1 min-w-[12rem]', d.fresh && 'font-semibold')}>{laterWords(d)}</span>
            {onDay && <Btn className={cn(TALL, 'text-foreground')} onClick={() => onDay(d.date)}>Show {shortDay(d.date)}</Btn>}
          </span>
        ))}
      </span>
    </Note>
  )
  const waiting = COLUMNS.slice(0, 3).some(c => byCol[c.key].length)
  // Nothing can come in: its own ordering is off and GloriaFood's orders don't show here.
  const off = !!q.data?.ordering && !q.data.ordering.is_enabled && !q.data.gloriafood?.show_on_board

  return (
    <div>
      {compact ? (
        <>
          <div className="flex items-center gap-2 mb-2" data-testid="orders-tools">
            {tools || <p className="flex-1 text-sm text-muted-foreground">{salesWords(orders)}</p>}
            {soundBtn}
          </div>
          {banner}
          {tools && <p className="text-sm text-muted-foreground mb-2" data-testid="orders-summary">{salesWords(orders)}</p>}
          {stale}
          {ahead}
          <div className="grid grid-cols-4 gap-1 mb-3">
            {COLUMNS.map(c => (
              // kit-ok: the phone's four columns share its width
              <button key={c.key} type="button" onClick={() => setTab(c.key)} aria-pressed={tab === c.key}
                className={cn('min-h-[48px] rounded-md text-xs font-medium border touch-manipulation', tab === c.key ? 'bg-primary text-primary-foreground border-primary'
                  : c.key === 'new' && byCol.new.length ? 'bg-amber-50 border-amber-500 text-amber-900' : 'bg-background')}>
                {c.label} {byCol[c.key].length ? `(${byCol[c.key].length})` : ''}
              </button>
            ))}
          </div>
          <div className="space-y-2">
            {byCol[tab].length ? byCol[tab].map(card) : <p className="text-sm text-muted-foreground py-8">{COLUMNS.find(c => c.key === tab).empty}</p>}
          </div>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <p className="text-sm text-muted-foreground" data-testid="orders-summary">{!orders.length ? '' : date === today ? salesWords(orders, ' today') : salesWords(orders)}</p>
            {!past && !(off && !waiting) && soundBtn}
          </div>
          {stale}
          {ahead}
          {waiting ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              {COLUMNS.slice(0, 3).map(c => (
                <section key={c.key} aria-label={c.label} className="rounded-xl bg-muted p-3 min-h-[200px]">
                  <h2 className="text-base font-extrabold mb-3 px-1 flex items-center gap-2">{c.label}
                    {byCol[c.key].length > 0 && <Chip tone={c.key === 'new' ? 'due' : 'plain'} className="text-sm tabular-nums bg-background">{byCol[c.key].length}</Chip>}
                  </h2>
                  <div className="space-y-3">
                    {byCol[c.key].length ? byCol[c.key].map(card) : <p className="text-sm text-muted-foreground px-1">{c.empty}</p>}
                  </div>
                </section>
              ))}
            </div>
          ) : (!past || !byCol.done.length) && (
            <EmptyPage icon={ShoppingBag} title={past ? 'No online orders on this day' : date && date > today ? 'No orders for this day yet' : 'No orders waiting'}
              text={past ? undefined : off ? 'Online ordering is switched off here, so none will come in.' : 'A new order shows here by itself, the moment it is placed.' + (chime.on ? '' : ' Turn the sound on to hear it too.')} />
          )}
          {byCol.done.length > 0 && (
            <div className="mt-4 space-y-3">
              <Btn kind="quiet" onClick={() => setShowDone(s => !s)} aria-expanded={showDone} data-testid="orders-done">
                {showDone ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} Done ({byCol.done.length})
              </Btn>
              {showDone && <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 items-start">{byCol.done.map(card)}</div>}
            </div>
          )}
        </>
      )}

      {open && (isGloriaFood(open)
        ? <GloriaFoodOrderModal order={open} venue={venue} venueId={venueId} onClose={() => setOpenId(null)} />
        : isApp(open) ? <AppOrderModal order={open} venue={venue} onClose={() => setOpenId(null)} />
        : <OrderDetailModal order={open} venue={venue} venueId={venueId} onClose={() => setOpenId(null)} />)}
    </div>
  )
}

// ── Detail ───────────────────────────────────────────────────

const PREP = [10, 15, 20, 30, 45]

/** What was ordered: each dish with its options, a meal deal's parts and its note. */
function OrderLines({ o }) {
  return (o.items || []).map(i => (
    <div key={i.id} className="flex justify-between gap-3 py-2 border-b last:border-0 text-sm">
      <div className="min-w-0">
        <div><strong>{i.qty} x</strong> {i.name}</div>
        {i.flow && <div className="text-muted-foreground" data-testid="order-line-flow">Added by an order flow</div>}
        {i.options?.length > 0 && <div className="text-muted-foreground">{i.options.map(x => x.label).join(', ')}</div>}
        {countParts(i.parts).map(({ part: p, count }, pi) => (
          <div key={pi} className="text-muted-foreground pl-3">{count > 1 ? count + ' x ' : ''}{p.name}{p.options?.length ? ' (' + p.options.map(x => x.label).join(', ') + ')' : ''}</div>
        ))}
        {i.note && <div className="text-muted-foreground">Note: {i.note}</div>}
      </div>
      <div className="shrink-0 tabular-nums">{i.line_total_pence == null ? '' : money(i.line_total_pence, o.currency)}</div>
    </div>
  ))
}

/** When it is for: the time, large, and how far off it is. */
function OrderTime({ o, tz, label, children }) {
  const nowMs = useNow()
  const due = dueWords(o, nowMs)
  const day = o.service_date && o.service_date !== todayIn(tz) ? shortDay(o.service_date) : null
  return (
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <div className="text-sm text-muted-foreground">{label}</div>
        <div className="text-2xl font-extrabold tabular-nums">{day ? day + ', ' : ''}{timeOf(o.promised_at, tz)}</div>
        {due && !day && <div className={cn('text-sm font-medium', due.late ? 'text-red-700' : 'text-muted-foreground')}>{due.text}</div>}
      </div>
      {children}
    </div>
  )
}

const phoneLink = 'inline-flex items-center gap-2 min-h-[48px] text-sm touch-manipulation'

export function OrderDetailModal({ order: summary, venue, venueId, onClose }) {
  const api = useApi()
  const detail = useQuery({ queryKey: ['order', summary.id], queryFn: () => api.get(`/orders/${summary.id}`) })
  const o = detail.data || summary
  const actions = useOrderActions(venueId)
  const { canManage } = usePermission('web_orders')
  const tz = venue?.timezone || 'Europe/London'
  const [confirm, setConfirm] = useState(null)   // 'collect' | 'reject' | 'cancel' | 'refund'
  const [reason, setReason] = useState('')
  const [refundText, setRefundText] = useState('')
  const [notRefunded, setNotRefunded] = useState(null)   // why the money didn't go back with a rejected or cancelled order
  const [showHistory, setShowHistory] = useState(false)
  const busy = actions.status.isPending || actions.markPaid.isPending || actions.refund.isPending || actions.promised.isPending

  const setStatus = (to, extra = {}) => actions.status.mutate({ id: o.id, to, ...extra }, {
    onSuccess: res => { setConfirm(null); setReason(''); setNotRefunded(res?.refund?.error ?? null) },
  })
  const ask = what => { setReason(''); setConfirm(what); for (const m of [actions.status, actions.refund]) m.reset() }
  const refundable = o.paid_pence - o.refunded_pence
  const open = isOpen(o)
  const take = stillDue(o)
  const delivery = delivers(o)
  const refund = refundAmount(refundText, refundable, o.currency)
  const vatByRate = {}
  // Dishes, and the charges an order flow put on (migration 236).
  for (const i of [...(o.items || []), ...(o.charges || [])]) if (Number(i.vat_rate) > 0) vatByRate[i.vat_rate] = (vatByRate[i.vat_rate] || 0) + i.vat_pence

  const pushTime = mins => {
    const base = Math.max(Date.now(), new Date(o.promised_at).getTime())
    actions.promised.mutate({ id: o.id, promised_at: new Date(base + mins * 60000).toISOString() })
  }

  const stopping = confirm === 'reject' || confirm === 'cancel'
  const next = !canManage || stopping ? null
    : o.status === 'placed' ? { to: 'accepted', words: 'Accept', icon: CheckCircle2 }
    : o.status === 'accepted' || o.status === 'preparing' ? { to: 'ready', words: delivery ? 'Ready to go' : 'Ready to collect', icon: PackageCheck }
    : o.status === 'ready' ? { to: 'completed', words: delivery ? 'Sent out' : 'Collected', icon: delivery ? Bike : CheckCircle2 }
    : null
  const NextIcon = next?.icon
  // Accept, Ready and Collected stand in the same place: a double tap on one doesn't do the next.
  // Collected with money still due asks for it first, in the button's place.
  const taking = confirm === 'collect' && next?.to === 'completed' && take > 0 && !delivery
  const guard = useStepGuard(taking ? 'take' : next?.to)

  const row = 'flex justify-between gap-3 text-sm'
  return (
    <Modal onClose={onClose} dirty={!!confirm && !!reason.trim()} testid="order-detail"
      title={<span className="inline-flex flex-wrap items-center gap-2"><span data-testid="order-detail-number">#{o.order_number}</span> <Chip tone={statusOf(o)?.tone}>{statusOf(o)?.label}</Chip>{delivery && <Chip tone="info" className="gap-1"><Bike className="w-3.5 h-3.5" /> Delivery</Chip>}</span>}
      footer={<>
        {!stopping && actions.status.error && <div className="basis-full"><ErrorNote error={actions.status.error} /></div>}
        {taking && <div className="basis-full"><TakeFirst due={money(take, o.currency)} m={actions.status} guard={guard} onCollect={paid => setStatus('completed', paid)} onCancel={() => setConfirm(null)} /></div>}
        {next && !taking && (
          <Btn kind="main" className={TALL} disabled={busy} busy={actions.status.isPending} onClick={guard(() => (next.to === 'completed' && take > 0 && !delivery ? ask('collect') : setStatus(next.to)))}><NextIcon className="w-4 h-4" /> {next.words}</Btn>
        )}
        <Btn className={TALL} onClick={() => printTicket(o, venue)}><Printer className="w-4 h-4" /> Print ticket</Btn>
        <Btn className={TALL} onClick={onClose} data-testid="order-detail-close">Close</Btn>
      </>}>
      <ErrorNote error={detail.error} />
      {o.allergy_note && (
        <Note tone="late"><span className="flex gap-2"><AlertTriangle className="w-5 h-5 shrink-0" /><span><strong>Allergy:</strong> {o.allergy_note}</span></span></Note>
      )}

      <OrderTime o={o} tz={tz} label={delivery ? (o.is_asap ? 'As soon as possible, with the guest by' : 'Deliver at') : o.is_asap ? 'As soon as possible, ready by' : 'Collect at'}>
        {open && canManage && (
          <div className="flex gap-2" role="group" aria-label="Running behind: move the ready time">
            {[10, 15, 30].map(m => <Btn key={m} className={cn(TALL, 'px-3')} disabled={busy} onClick={() => pushTime(m)}>+{m} min</Btn>)}
          </div>
        )}
      </OrderTime>
      <ErrorNote error={actions.promised.error} />

      {delivery && o.delivery && (
        <div className="rounded-xl bg-muted p-4 space-y-1" data-testid="order-address">
          <div className="flex items-start gap-2 text-base font-semibold"><MapPin className="w-5 h-5 shrink-0 mt-0.5" /><span className="break-words min-w-0">{addressLine(o.delivery) || 'The address was erased'}</span></div>
          {o.delivery.instructions && <p className="text-sm">For the driver: {o.delivery.instructions}</p>}
          <p className="text-sm text-muted-foreground">{[o.delivery.area_name, o.delivery.travel_mins ? 'leaves about ' + timeOf(new Date(o.promised_at).getTime() - o.delivery.travel_mins * 60000, tz) : null].filter(Boolean).join(', ')}</p>
        </div>
      )}

      {o.status === 'placed' && canManage && !stopping && (
        <div className="space-y-2">
          <p className="text-sm">Need longer? Accept it with more time. The guest sees the new time on their order page if it is later than theirs.</p>
          <div className="flex flex-wrap gap-2">
            {PREP.map(m => <Btn key={m} className={TALL} disabled={busy} onClick={() => setStatus('accepted', { prep_minutes: m })}>Accept, {m} min</Btn>)}
          </div>
        </div>
      )}

      <div>
        <div className="font-semibold">{o.guest_name}</div>
        <div className="flex flex-wrap gap-x-5">
          {o.guest_phone && <a href={`tel:${o.guest_phone}`} className={cn(phoneLink, 'text-primary')}><Phone className="w-4 h-4" />{o.guest_phone}</a>}
          {o.guest_email && <a href={`mailto:${o.guest_email}`} className={cn(phoneLink, 'text-muted-foreground break-all')}><Mail className="w-4 h-4 shrink-0" />{o.guest_email}</a>}
        </div>
        {o.data_consent_at && (
          <p className="text-sm text-muted-foreground">
            Agreed to order-only use of their details. {o.marketing_opt_in ? 'Subscribed to the newsletter.' : 'No newsletter.'}
          </p>
        )}
      </div>

      {o.notes && <Note tone="info"><strong>Note:</strong> {o.notes}</Note>}

      <div>
        <OrderLines o={o} />
        <div className={cn(row, 'pt-2')}><span>Subtotal</span><span>{money(o.subtotal_pence, o.currency)}</span></div>
        {(o.promotions || []).map((p, n) => (
          <div key={n} className={cn(row, 'text-emerald-700')}>
            <span>{p.name}{p.code ? ` (${p.code})` : ''}</span><span>-{money(p.discount_pence, o.currency)}</span>
          </div>
        ))}
        {(o.charges || []).map((x, n) => (
          <div key={'c' + n} className={row} data-testid="order-charge"><span>{x.label || x.name}</span><span>{money(x.amount_pence, o.currency)}</span></div>
        ))}
        {o.tip_pence > 0 && <div className={row}><span>Tip</span><span>{money(o.tip_pence, o.currency)}</span></div>}
        <div className="flex justify-between gap-3 font-bold"><span>Total</span><span>{money(o.total_pence, o.currency)}</span></div>
        {/* A gift voucher pays only once the order is placed: before that it is held, and an order never paid lets it go. */}
        {o.voucher_pence > 0 && (o.status === 'pending_payment' || o.status === 'expired' ? (
          <div className={cn(row, 'text-muted-foreground')} data-testid="order-gift-voucher">
            <span>{o.status === 'expired' ? 'Gift voucher held, then let go' : 'Gift voucher held until the order is paid'}</span><span>{money(o.voucher_pence, o.currency)}</span>
          </div>
        ) : (
          <div className={cn(row, 'text-emerald-700')} data-testid="order-gift-voucher"><span>Paid by gift voucher</span><span>-{money(o.voucher_pence, o.currency)}</span></div>
        ))}
        {Object.entries(vatByRate).map(([r, v]) => (
          <div key={r} className={cn(row, 'text-muted-foreground')}><span>Includes VAT at {Number(r)}%</span><span>{money(v, o.currency)}</span></div>
        ))}
      </div>

      <section className="rounded-xl bg-muted p-4 space-y-3" aria-label="Payment">
        <div className={row}><span className="font-semibold">{paymentWords(o)}</span><span className="text-muted-foreground">{methodWords(o.payment_method, delivery)}</span></div>
        {o.paid_pence > 0 && (
          <p className="text-sm">
            {money(o.paid_pence, o.currency)} paid{o.voucher_pence > 0 ? ', ' + money(o.voucher_pence, o.currency) + ' of it by gift voucher' : ''}{o.refunded_pence ? ', ' + money(o.refunded_pence, o.currency) + ' refunded' : ''}.
          </p>
        )}
        {/* Still due, whatever the method: all of it at the counter, or what the card and gift vouchers didn't pay. */}
        {take > 0 && <p className="text-sm font-semibold" data-testid="order-still-due">{delivery ? (open ? 'The driver takes ' + money(take, o.currency) + ' at the door' : 'Sent out with ' + money(take, o.currency) + ' to pay the driver: tap how it was paid when they are back') : open ? 'Take ' + money(take, o.currency) + ' when the guest collects' : 'Collected without paying ' + money(take, o.currency)}</p>}
        {take > 0 && canManage && !taking && (
          <div className="grid grid-cols-2 gap-2">
            <Btn className={TALL} disabled={busy} onClick={() => actions.markPaid.mutate({ id: o.id, method: 'cash' })}><Banknote className="w-4 h-4" /> Paid cash</Btn>
            <Btn className={TALL} disabled={busy} onClick={() => actions.markPaid.mutate({ id: o.id, method: 'card_terminal' })}><CreditCard className="w-4 h-4" /> Paid card</Btn>
          </div>
        )}
        <ErrorNote error={actions.markPaid.error} />
        {/* Rejected or cancelled, but its money didn't go back: said where Refund is. */}
        {notRefunded && (
          <Note tone="late" testid="order-not-refunded">
            The order is {STATUS[o.status]?.label.toLowerCase()}, but {money(refundable, o.currency)} wasn&apos;t given back: {notRefunded}. Tap Refund to try again.
          </Note>
        )}
        {refundable > 0 && canManage && confirm !== 'refund' && (
          <Btn className={TALL} disabled={busy} onClick={() => { ask('refund'); setRefundText((refundable / 100).toFixed(2)) }}><RotateCcw className="w-4 h-4" /> Refund</Btn>
        )}
        {confirm === 'refund' && canManage && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="How much to give back" error={refund.problem} hint={refund.problem ? undefined : 'Up to ' + money(refundable, o.currency) + '.'}>
                <input value={refundText} onChange={e => setRefundText(e.target.value)} inputMode="decimal" className={cn(inputCls, TALL)} />
              </Field>
              <Field label="Why (optional)">
                <input value={reason} onChange={e => setReason(e.target.value)} className={cn(inputCls, TALL)} />
              </Field>
            </div>
            <Ask title={'Refund ' + (refund.pence ? money(refund.pence, o.currency) : 'the guest') + '?'} testid="order-refund-ask"
              text="Online payments go back to the card. Cash or card-terminal payments are only recorded: give the money back at the counter."
              yes={'Yes, refund' + (refund.pence ? ' ' + money(refund.pence, o.currency) : '')} busy={actions.refund.isPending} error={actions.refund.error}
              onYes={() => { if (refund.pence) actions.refund.mutate({ id: o.id, amount_pence: refund.pence, reason: reason || null }, { onSuccess: () => { setConfirm(null); setReason(''); setNotRefunded(null) } }) }}
              onNo={() => setConfirm(null)} />
          </div>
        )}
      </section>

      {canManage && !stopping && open && (
        <div className="flex flex-wrap gap-2">
          {o.status === 'accepted' && <Btn className={TALL} disabled={busy} onClick={() => setStatus('preparing')}><ChefHat className="w-4 h-4" /> Preparing</Btn>}
          <Btn className={cn(TALL, 'text-red-700')} disabled={busy} onClick={() => ask(o.status === 'placed' ? 'reject' : 'cancel')}>
            {o.status === 'placed' ? 'Reject this order' : 'Cancel this order'}
          </Btn>
        </div>
      )}
      {stopping && canManage && (
        <div className="space-y-3">
          <Field label="Why (optional)" hint={o.channel === 'phone' ? 'Ring the guest too: a phone order sends no message. Their link shows this.' : 'The guest is told this.'}>
            <input value={reason} onChange={e => setReason(e.target.value)} className={cn(inputCls, TALL)} />
          </Field>
          <Ask title={confirm === 'reject' ? 'Reject this order?' : 'Cancel this order?'} testid="order-stop-ask"
            text={refundable > 0 ? money(refundable, o.currency) + ' paid will be refunded.' : undefined}
            yes={confirm === 'reject' ? 'Yes, reject it' : 'Yes, cancel it'} no="Keep it" busy={actions.status.isPending} error={actions.status.error}
            onYes={() => setStatus(confirm === 'reject' ? 'rejected' : 'cancelled', { reason: reason || null })} onNo={() => setConfirm(null)} />
        </div>
      )}

      {detail.data?.events && (
        <div>
          <Btn kind="quiet" className={cn(TALL, '-ml-3')} onClick={() => setShowHistory(s => !s)} aria-expanded={showHistory}>
            {showHistory ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />} History
          </Btn>
          {showHistory && (
            <ul className="text-sm space-y-1">
              {detail.data.events.map(e => (
                <li key={e.id} className="flex gap-3">
                  <span className="text-muted-foreground shrink-0 tabular-nums">{timeOf(e.created_at, tz)}</span>
                  <span>{eventWords(e, o.currency, o)}{e.actor && e.actor !== 'system' ? ', by ' + e.actor : ''}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Modal>
  )
}

// ── A Deliveroo or Just Eat order ────────────────────────────
// A record of a past day: another tool sent it the morning after. Nothing here
// changes it.

const AppStatus = ({ o }) => (o.needs_look
  ? <Chip tone="due">{o.app_status || 'No status'}: needs a look</Chip>
  : <Chip tone={o.counted ? 'plain' : 'late'}>{o.app_status}</Chip>)

function AppOrderModal({ order: o, venue, onClose }) {
  const Line = ({ label, pence, minus }) => (pence ? <div className="flex justify-between text-sm"><span>{label}</span><span>{minus ? '-' : ''}{money(pence, o.currency)}</span></div> : null)
  return (
    <Modal onClose={onClose} dirty={false} testid="app-order"
      title={<span className="inline-flex flex-wrap items-center gap-2">#{o.order_number} <Chip tone="info">{o.source_label}</Chip> <AppStatus o={o} /></span>}
      footer={<Btn className={TALL} onClick={onClose}>Close</Btn>}>
      <Note tone="info">Sent here after the day, to look at only. Anything to change is done on {o.source_label}.</Note>
      {!o.counted && <Note>Not counted as a sale.</Note>}
      <OrderTime o={o} tz={venue?.timezone || 'Europe/London'} label={o.type_label + ', placed at'} />
      <div>
        <OrderLines o={o} />
        <div className="pt-2 space-y-0.5">
          {o.source !== 'deliveroo' && <Line label="Food subtotal" pence={o.subtotal_pence} />}
          <Line label="Discounts" pence={o.discount_pence} minus />
          <Line label="Delivery" pence={o.delivery_fee_pence} />
          <Line label="Service fees" pence={o.service_fee_pence} />
          <div className="flex justify-between font-bold"><span>{o.source === 'deliveroo' ? 'Subtotal, the one amount Deliveroo shows' : 'Total'}</span><span>{amount(o.total_pence, o.currency)}</span></div>
          <Line label="Refunded" pence={o.refunded_pence} minus />
        </div>
      </div>
    </Modal>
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
  const delivery = o.order_type === 'delivery'
  const setStatus = to => actions.gfStatus.mutate({ id: o.id, to })
  const cancelled = o.status === 'cancelled'
  const imported = !!o.imported
  const moves = canManage && !cancelled && !imported
  const steps = [
    { to: 'accepted', words: 'Back to Being made', icon: RotateCcw },
    { to: 'preparing', words: 'Preparing', icon: ChefHat },
    { to: 'ready', words: 'Ready', icon: PackageCheck },
    { to: 'completed', words: delivery ? 'Sent out' : 'Collected', icon: CheckCircle2 },
  ]
  const nextTo = o.status === 'ready' ? 'completed' : o.status === 'completed' ? null : 'ready'
  // A step's button gives its place to the next one: a double tap doesn't do both.
  const guard = useStepGuard(o.status)
  const step = (s, kind) => { const Icon = s.icon; return <Btn key={s.to} kind={kind} className={TALL} disabled={busy} onClick={guard(() => setStatus(s.to))}><Icon className="w-4 h-4" /> {s.words}</Btn> }
  const Line = ({ label, pence, minus }) => pence ? (
    <div className={cn('flex justify-between text-sm', minus && 'text-emerald-700')}>
      <span>{label}</span><span>{minus ? '-' : ''}{money(pence, o.currency)}</span>
    </div>
  ) : null

  return (
    <Modal onClose={onClose} dirty={false} testid="gloriafood-order"
      title={<span className="inline-flex flex-wrap items-center gap-2">#{o.order_number} <Chip tone={statusOf(o)?.tone}>{statusOf(o)?.label}</Chip> <GloriaFoodBadge />{imported && <ImportedBadge />}</span>}
      footer={<>
        {actions.gfStatus.error && <div className="basis-full"><ErrorNote error={actions.gfStatus.error} /></div>}
        {moves && nextTo && step(steps.find(s => s.to === nextTo), 'main')}
        {!imported && <Btn className={TALL} onClick={() => printTicket(o, venue)}><Printer className="w-4 h-4" /> Print ticket</Btn>}
        <Btn className={TALL} onClick={onClose}>Close</Btn>
      </>}>
      {cancelled && <Note tone="late">This order was cancelled in GloriaFood.</Note>}
      {o.is_test && <Note tone="info">A GloriaFood test order (placed from GloriaFood&apos;s menu preview). It isn&apos;t counted in Cash-up.</Note>}
      {imported && (
        <Note tone="info">
          Imported from GloriaFood&apos;s order export{o.import_file ? <> ({o.import_file}{o.import_line ? `, line ${o.import_line}` : ''})</> : ''}.
          The export has no dishes or customer details, so only the amounts are here. It can be looked at, not moved.
        </Note>
      )}

      <OrderTime o={o} tz={tz} label={o.type_label + (imported ? (delivery ? ', delivered at' : ', collected at') : o.is_asap ? ', as soon as possible by' : delivery ? ', deliver at' : ', ready at')}>
        {o.table_number && <div className="text-right"><div className="text-sm text-muted-foreground">Table</div><div className="text-2xl font-extrabold">{o.table_number}</div></div>}
      </OrderTime>

      {!imported && (
        <div>
          <div className="font-semibold">{o.guest_name}</div>
          {o.guest_phone && <a href={`tel:${o.guest_phone}`} className={cn(phoneLink, 'text-primary')}><Phone className="w-4 h-4" />{o.guest_phone}</a>}
          {o.address && <div className="flex items-start gap-2 text-sm text-muted-foreground"><MapPin className="w-4 h-4 shrink-0 mt-0.5" />{o.address}</div>}
        </div>
      )}

      {o.notes && <Note tone="info"><strong>Note:</strong> {o.notes}</Note>}

      <div>
        <OrderLines o={o} />
        <div className="pt-2 space-y-0.5">
          {!(o.items || []).length && <Line label="Food subtotal" pence={o.subtotal_pence} />}
          <Line label="Discounts" pence={o.discount_pence} minus />
          <Line label="Delivery" pence={o.delivery_fee_pence} />
          <Line label="Service fees" pence={o.service_fee_pence} />
          <Line label="Tip" pence={o.tip_pence} />
          <div className="flex justify-between font-bold"><span>Total</span><span>{money(o.total_pence, o.currency)}</span></div>
          {o.tax_pence > 0 && <div className="flex justify-between text-sm text-muted-foreground"><span>Tax</span><span>{money(o.tax_pence, o.currency)}</span></div>}
        </div>
      </div>

      <div className="rounded-xl bg-muted p-4 text-sm flex justify-between gap-3">
        <span className="font-semibold">{o.payment_label}</span>
        {o.used_payment_methods?.length > 1 && <span className="text-muted-foreground">Paid two ways</span>}
      </div>

      {moves && (
        <div className="space-y-2">
          <p className="text-sm">Move it to another step. This only moves it on this board: GloriaFood isn&apos;t told.</p>
          <div className="flex flex-wrap gap-2">{steps.filter(s => s.to !== o.status && s.to !== nextTo).map(s => step(s, 'plain'))}</div>
        </div>
      )}
      {o.board_status_by && !cancelled && !imported && (
        <p className="text-sm text-muted-foreground">Last moved by {o.board_status_by}{o.board_status_at ? ' at ' + timeOf(o.board_status_at, tz) : ''}.</p>
      )}
    </Modal>
  )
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
  const menus = q.data?.menus || []
  const mark = (i, sold_out) => set.mutate({ itemId: i.id, sold_out, name: i.name })
  const saving = i => set.isPending && set.variables?.itemId === i.id
  return (
    <Modal title="Sold out" onClose={onClose} dirty={false} testid="sold-out"
      footer={<>
        {set.error && <div className="basis-full"><ErrorNote error={set.variables?.name ? set.variables.name + ' wasn\'t changed: ' + errorText(set.error) : set.error} /></div>}
        <Btn kind="main" className={TALL} onClick={onClose}>Done</Btn>
      </>}>
      <p className="text-sm text-muted-foreground">
        A sold out dish stays on the online menu but can&apos;t be ordered. Today puts it back on at midnight. Each tap is saved at once.
      </p>
      {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={q.error} />
      {menus.map(m => (
        <section key={m.id} className="space-y-3">
          {menus.length > 1 && <h3 className="text-base font-extrabold">{m.name}</h3>}
          {m.sections.map(s => (
            <div key={s.id}>
              <h4 className="text-sm font-semibold text-muted-foreground mb-1">{s.title}</h4>
              {s.items.map(i => {
                const p = pepperOf(i)
                return (
                  <div key={i.id} className={cn('flex flex-wrap items-center justify-between gap-2 py-1.5 border-b last:border-0', p && FILLED_CLASS + ' rounded-md px-2')}
                    data-testid="sold-out-row" data-pepper={p ? p.until : undefined}>
                    <span className="text-sm font-medium flex-1 min-w-[8rem]">{i.name}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      {i.sold_out ? (
                        <>
                          <Chip tone="late">{i.sold_out_until ? 'Sold out today' : 'Sold out'}</Chip>
                          <Btn className={TALL} busy={saving(i)} onClick={() => mark(i, false)}>Back on</Btn>
                        </>
                      ) : (
                        <>
                          <Btn className={cn(TALL, p?.until === 'today' && 'ring-2 ring-violet-500')} disabled={saving(i)} onClick={() => mark(i, 'today')} aria-pressed={p?.until === 'today' || undefined}>Today</Btn>
                          <Btn className={cn(TALL, p?.until === 'indefinite' && 'ring-2 ring-violet-500')} disabled={saving(i)} onClick={() => mark(i, 'indefinite')} aria-pressed={p?.until === 'indefinite' || undefined}>Until back on</Btn>
                        </>
                      )}
                    </span>
                    {p && <PepperMark k={'dishes:' + i.id} className="w-full justify-end" onAccept={() => mark(i, p.until)} />}
                  </div>
                )
              })}
            </div>
          ))}
        </section>
      ))}
      {q.data && !menus.length && <Note tone="info">No menus are set up for online ordering yet. Choose them on Menu times.</Note>}
    </Modal>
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
  // The words guests saw last time are what they see again unless they are changed here.
  const ask = () => { m.reset(); setMsg(ordering.pause_message || ''); setAsking(true) }
  const resume = () => m.mutate({ paused: false })
  return (
    <>
      {iconOnly ? (
        ordering.is_paused
          ? <IconBtn icon={Play} label="Orders are paused: tap to resume" onClick={resume} disabled={m.isPending} data-testid="orders-pause" aria-pressed="true"
              className="bg-amber-500 text-white hover:bg-amber-600" />
          : <IconBtn icon={Pause} label="Pause orders" onClick={ask} data-testid="orders-pause" className="border bg-background text-foreground" />
      ) : ordering.is_paused
        ? <Btn kind="main" onClick={resume} busy={m.isPending} data-testid="orders-pause"><Play className="w-4 h-4" /> Resume orders</Btn>
        : <Btn onClick={ask} data-testid="orders-pause"><Pause className="w-4 h-4" /> Pause orders</Btn>}
      {asking && (
        <Modal title="Pause online orders" onClose={() => setAsking(false)} testid="pause-modal"
          footer={<>
            <Btn kind="main" className={TALL} busy={m.isPending} onClick={() => m.mutate({ paused: true, message: msg.trim() })}>Pause orders</Btn>
            <Btn className={TALL} onClick={() => setAsking(false)}>Cancel</Btn>
          </>}>
          <p className="text-sm">Guests can still see the menu but can&apos;t order until you resume. Orders already placed carry on.</p>
          <Field label="Message for guests (optional)">
            <input value={msg} onChange={e => setMsg(e.target.value)} maxLength={300} placeholder="e.g. We are very busy, back at 19:30" className={cn(inputCls, TALL)} />
          </Field>
          <ErrorNote error={m.error} />
        </Modal>
      )}
      {!asking && m.error && ordering.is_paused && (
        <Modal title="Orders are still paused" onClose={() => m.reset()} dirty={false}
          footer={<><Btn kind="main" className={TALL} busy={m.isPending} onClick={resume}>Try again</Btn><Btn className={TALL} onClick={() => m.reset()}>Close</Btn></>}>
          <ErrorNote error={m.error} />
        </Modal>
      )}
    </>
  )
}

// ── Ordering hours today (migration 223) ─────────────────────

const toMinutes = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m }
const asTime = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0')

// Taking orders later than usual today: shown under the board's buttons.
export function HoursNotice({ ordering }) {
  const h = ordering?.hours_today
  if (!ordering?.is_enabled || !h?.extended) return null
  const usual = h.usual.length ? h.usual[h.usual.length - 1].close : null
  return (
    <Note tone="done" className="mb-2" testid="hours-notice">
      Taking online orders until <strong>{h.extended.until}</strong> today{usual ? ` (usually ${usual})` : ''}.
    </Note>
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
      {iconOnly
        ? <IconBtn icon={Clock3} label={label} onClick={() => setOpen(true)} data-testid="orders-hours"
            className={cn('border text-foreground', h.extended ? 'bg-emerald-600 border-emerald-600 text-white hover:bg-emerald-700' : 'bg-background')} />
        : <Btn onClick={() => setOpen(true)} data-testid="orders-hours"><Clock3 className="w-4 h-4" /> {h.extended ? `Open until ${h.extended.until}` : 'Hours today'}</Btn>}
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
    <Modal title="Online ordering hours today" onClose={onClose} testid="hours-modal"
      footer={<>
        <Btn kind="main" className={TALL} disabled={!!problem} busy={m.isPending && m.variables?.until !== null} onClick={() => m.mutate({ until })} data-testid="hours-save">
          {problem ? 'Take orders later' : 'Take orders until ' + until}
        </Btn>
        <Btn className={TALL} onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm" data-testid="hours-usual">
        <span className="text-muted-foreground">Usual hours today: </span>
        <strong>{windowsWords(h.usual)}</strong>
      </p>
      {h.extended && (
        <Note tone="done">
          <p className="mb-2">Taking orders until <strong>{h.extended.until}</strong> today{h.extended.by ? ` (set by ${h.extended.by})` : ''}.</p>
          <Btn className={cn(TALL, 'text-foreground')} busy={m.isPending && m.variables?.until === null} onClick={() => m.mutate({ until: null })} data-testid="hours-reset">Back to the usual hours</Btn>
        </Note>
      )}
      <div className="space-y-3">
        <p className="text-sm font-semibold">Take orders until</p>
        {choices.length > 0 && <Segmented label="Take orders until" value={until} onChange={setUntil} options={choices.map(c => ({ value: c, label: c }))} />}
        <Field label="Another time">
          <input type="time" value={until} onChange={e => setUntil(e.target.value)} step={300} max="23:59" data-testid="hours-time" className={cn(inputCls, TALL, 'w-36')} />
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        Guests can pick collection times up to then, today only: tomorrow goes back to the usual hours. Menus with set times still follow them.
      </p>
      <ErrorNote error={m.error || (until && problem)} />
    </Modal>
  )
}
