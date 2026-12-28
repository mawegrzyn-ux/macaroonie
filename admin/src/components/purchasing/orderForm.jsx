// src/components/purchasing/orderForm.jsx
//
// Filling in an order list: an item a row (orderRow.jsx), its quantity saved as it is
// typed (orderSaver.js), the usual amounts in one tap, Suggest (suggest.jsx), items not on
// the list. The bar at the foot stays: suppliers, totals, what is under a minimum, whether
// everything is saved, and Review and order. Rarely used things are behind More: how the
// items are put together and what each shows, a supplier's basket (basket.jsx), their
// codes, clearing it. Ordering makes one order for each supplier (orderReview.jsx). What
// may be done comes from the order itself (can_edit, can_place, can_request ...).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CalendarDays, Check as Tick, ChevronDown, ChevronLeft, ChevronRight, ClipboardList, Copy, ListChecks, Loader2, Plus, Scissors, Search, ShoppingBasket, Undo2, Wand2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useSharedDevice } from '@/lib/sharedDevice'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { answersNow } from '@/components/kit/rules'
import { Ask, Btn, Check, ConfirmDelete, EmptyPage, ErrorNote, Field, Note, Section, Segmented, inputCls } from '@/components/kit'
import { fmtDate } from '@/components/purchasing/shared'
import { useVenues } from '@/components/staff/shared'
import { fitQty, fmtNum, packsToPar, orderTotals, convertQty, nowAt, parStock, nearCodes } from '@shared/procurement.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { waitSuggestions, unwaitSuggestion, putBackQuantities } from '@shared/forecast.js'
import { BasketModal } from '@/components/purchasing/basket'
import { useFormFill } from '@/components/forms/fill'
import { SuggestModal, orderSuppliers } from '@/components/purchasing/suggest'
import { when, PoCard } from './deliveries'
import { OrdersHead } from './head'
import { useOrderSaver } from './orderSaver'
import { deliveryHint, OrderRow, ItemModal, AddItemModal } from './orderRow'
import { ReviewModal, SplitRequestModal, SendBackModal, PlacedView } from './orderReview'
import { OrderDetailsModal, RequestDetails } from './orderDetails'
import { QuickOrderModal } from './sendPo'
import { packWords } from './deliveryWords'
import { barWaits, barWords, count, filledWords, formSays, names, orderName, savesSay, suggestWords, usualWords } from './orderWords'

// ── Order form ──────────────────────────────────────────────────

// What each item shows beyond its name, pack and quantity, and what is on hand.
// Only the price to start with; remembered on this device.
const SHOW_KEY = 'maca_purchasing_show'

const SHOW_OPTIONS = [
  { key: 'price', label: 'Price', hint: 'The price of a pack, beside its size.', prices: true, on: true },
  { key: 'supplier', label: 'Supplier', hint: 'Who it is ordered from.' },
  { key: 'code', label: 'Their code', hint: "The supplier's code and name for it." },
  { key: 'last', label: 'Last order', hint: 'How many were ordered last time, and for which day.' },
  { key: 'last_qty', label: 'Last quantity in a column', hint: 'How many were ordered last time, at the end of each row.' },
]

function useShowPrefs() {
  const [show, setShow] = useState(() => {
    try { return JSON.parse(localStorage.getItem(SHOW_KEY)) || {} } catch { return {} }
  })
  const set = useCallback((key, on) => setShow(prev => {
    const next = { ...prev, [key]: on }
    try { localStorage.setItem(SHOW_KEY, JSON.stringify(next)) } catch { /* private */ }
    return next
  }), [])
  return [Object.fromEntries(SHOW_OPTIONS.map(o => [o.key, !!(show[o.key] ?? o.on)])), set]
}

/** Pepper's items ({ name, qty }) matched to an order's lines by name:
 *  exact, then starts with, then contains (one match only). */
export function matchOrderItems(items, wanted) {
  const found = {}
  const missing = []
  for (const w of wanted || []) {
    const t = String(w.name || '').trim().toLowerCase()
    const tests = [n => n === t, n => n.startsWith(t), n => n.includes(t)]
    let hit = null
    for (const test of tests) {
      const hits = items.filter(it => test(String(it.name).toLowerCase()))
      if (hits.length === 1) { hit = hits[0]; break }
      if (hits.length > 1) break
    }
    if (hit && hit.quote !== undefined) found[hit.item_id] = Number(w.qty)
    else missing.push(w.name)
  }
  return { found, missing }
}

// embedded: inside a form sheet (components/forms/FormSheet.jsx). In a sheet
// Pepper filled, the quantities Pepper was told (fill.values.items) are put
// on their lines marked, and saved only when the person presses OK (or OK
// all) or changes them; it can't be ordered while any is waiting.
// onVenue(id): the order's venue, for a page opened from a link at another one.
export function OrderForm({ orderId, meta, phone, onBack, onPlaced, onOpenPo, onOpenOrder, onVenue, embedded = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: venues = [] } = useVenues()
  const { data: order, error } = useQuery({ queryKey: ['supply-order', orderId], queryFn: () => api.get(`/purchasing/orders/${orderId}`) })
  // What was changed here and isn't saved, over the order as it was read: item id -> { qty, quote_id }
  // (lineOf()). A line nobody touched, and one that is saved, is the order's own: also when somebody
  // else changes it and it is read again.
  const [lines, setLines] = useState({})
  const [search, setSearch] = useState('')
  // Only what is picked: the items picked as it was switched on, so a row taken down to nothing stays under the finger.
  const [picked, setPicked] = useState(null)
  const [groupBy, setGroupBy] = useState(() => { try { return localStorage.getItem('maca_purchasing_group') || 'category' } catch { return 'category' } })
  const [item, setItem] = useState(null)
  const [adding, setAdding] = useState(false)
  const [added, setAdded] = useState(null)
  const [reviewing, setReviewing] = useState(null)
  const [answers, setAnswers] = useState({})       // the review's days and notes, kept while the order is open
  const [opening, setOpening] = useState(false)
  const [stopped, setStopped] = useState(null)     // 'review' | 'leave': waiting for lines that didn't save
  const [splitting, setSplitting] = useState(false)
  const [detailing, setDetailing] = useState(false)   // a request's days and notes being changed
  const [sendingBack, setSendingBack] = useState(false)
  const [splitDone, setSplitDone] = useState(null)
  const [result, setResult] = useState(null)
  const [more, setMore] = useState(false)
  const [clearing, setClearing] = useState(false)
  const [filled, setFilled] = useState(null)       // what Fill in the usual amounts did
  const [quick, setQuick] = useState(false)
  const [basket, setBasket] = useState(false)
  const [show, setShow] = useShowPrefs()
  const save = useOrderSaver(orderId)
  const fill = useFormFill()
  const leave = useLeaveQuestion()
  const [pepper, setPepper] = useState(null)   // { item_id: qty } still waiting for the person
  const [pepperMissing, setPepperMissing] = useState([])
  // Suggest (inventory phase 9a): the quantities waiting for OK, each with what its line had before
  // (Put back: { item_id: { qty, before } }, gone with the mark), the latest suggestion's working per
  // line, and what the last Suggest did.
  const [suggested, setSuggested] = useState({})
  const [suggestInfo, setSuggestInfo] = useState({})
  const [suggestNote, setSuggestNote] = useState(null)
  const [suggesting, setSuggesting] = useState(false)
  const [suggestBusy, setSuggestBusy] = useState(null)
  const [suggestError, setSuggestError] = useState(null)
  const prices = !!order?.show_prices
  const editable = !!order?.can_edit
  // Recording what a supplier said (out of stock until a date): anyone who
  // orders, approves or keeps the prices, even on an order they can't change.
  const canMark = !!meta?.can_mark_stock
  const view = {
    supplier: show.supplier && groupBy !== 'supplier',
    price: prices && show.price,
    last: show.last,
    lastQty: show.last_qty,
  }
  const showOptions = SHOW_OPTIONS.filter(o => !o.prices || prices)
  // A line that never got to the server, or a note typed in the review, is only here: leaving asks first.
  useUnsavedWork(save.failed > 0 || !!answers.typed)

  useEffect(() => { if (order?.venue_id) onVenue?.(order.venue_id) }, [order?.venue_id]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!save.failed) setStopped(null) }, [save.failed])
  // Ordered, asked for or sent back meanwhile (also by a try of our own whose answer never came): its review is over.
  const status = useRef(null)
  useEffect(() => {
    if (status.current && order && order.status !== status.current) { setReviewing(null); setAnswers({}) }
    status.current = order?.status ?? null
  }, [order?.status]) // eslint-disable-line react-hooks/exhaustive-deps

  // An item just added is somewhere down its own group: bring it into sight once it is there.
  const list = useRef(null)
  const tookOff = useRef(0)
  useEffect(() => {
    if (!added || !order?.items.some(it => it.item_id === added)) return
    list.current?.querySelector(`[data-line="${added}"]`)?.scrollIntoView({ block: 'center' })
    setAdded(null)
  }, [added, order])

  // Pepper's quantities, once, when the order is first here: on the lines,
  // not saved (the draft on the server keeps its own until OK or a change).
  useEffect(() => {
    if (!order || pepper !== null) return
    const wanted = fill?.values?.items
    if (!wanted?.length || !order.can_edit) { setPepper({}); return }
    const { found, missing } = matchOrderItems(order.items, wanted)
    setPepper(found)
    setPepperMissing(missing)
    setLines(prev => {
      const next = { ...prev }
      for (const [id, qty] of Object.entries(found)) next[id] = { ...next[id], qty }
      return next
    })
  }, [order]) // eslint-disable-line react-hooks/exhaustive-deps

  // After the server changed the quantities (a split): its lines win.
  const reload = fresh => {
    // The order a change answered with wins over a read that went out before it: on a shared
    // device the PIN that let the change through reads every query again as it is sent, and
    // that read (of the order as it was) can come back last.
    qc.cancelQueries({ queryKey: ['supply-order', orderId] })
    qc.setQueryData(['supply-order', orderId], fresh)
    setLines({})
    // Their quantities are gone from the lines, so nothing is waiting for OK or to be put back.
    setSuggested({})
    setPepper({})
    qc.invalidateQueries({ queryKey: ['supply-orders'] })
  }
  const withdraw = useMutation({ mutationFn: () => api.post(`/purchasing/orders/${orderId}/withdraw`), onSuccess: reload })
  const decline = useMutation({
    mutationFn: () => api.delete(`/purchasing/orders/${orderId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['supply-orders'] }); onBack() },
  })

  const held = id => !!save.state[id] || (!!pepper && id in pepper) || id in suggested
  const lineOf = it => ({ qty: it.qty, quote_id: it.quote?.id ?? null, ...(held(it.item_id) ? lines[it.item_id] : null) })
  const qtyOf = it => Number(lineOf(it).qty) || 0
  const pickedLive = it => it.quotes.find(q => q.id === lineOf(it).quote_id) || null
  // A line with a quantity whose price, supplier or item has been switched
  // off since it was filled in (it.gone): it waits for another price or to
  // be taken off, and is never ordered on some other price by itself.
  const goneOf = it => {
    if (!it.gone || qtyOf(it) <= 0) return null
    if (it.gone.why === 'item_off') return it.gone
    return pickedLive(it) ? null : it.gone
  }
  const quoteOf = it => pickedLive(it) || it.quote ||
    (goneOf(it) ? null : it.quotes.find(q => q.id === it.default_quote_id) || null)

  // What the lines say now, for an answer that comes back later (Suggest).
  const qtyNow = useRef(null)
  qtyNow.current = id => { const it = order?.items.find(x => x.item_id === id); return it ? qtyOf(it) : 0 }

  // Each quantity is saved with the price it is shown on (the line keeps it).
  // A change to a line Pepper filled, or Suggest filled, takes its mark off.
  const setQty = (it, qty) => {
    setFilled(null)
    setSwapped(null)
    if (pepper && it.item_id in pepper) setPepper(p => { const n = { ...p }; delete n[it.item_id]; return n })
    if (it.item_id in suggested) setSuggested(p => unwaitSuggestion(p, it.item_id))
    const q = quoteOf(it)
    setLines(l => ({ ...l, [it.item_id]: { ...l[it.item_id], qty, ...(q ? { quote_id: q.id } : {}) } }))
    save.queue({ item_id: it.item_id, qty, ...(q ? { quote_id: q.id } : {}) })
  }
  // Another supplier or pack keeps the amount: 3 x 5 kg becomes 2 x 10 kg. It is saved, so a
  // waiting mark comes off as for a typed change: OK would put the count in packs of the old price
  // on the new one.
  const setQuote = (it, quoteId) => {
    const from = quoteOf(it) || it.gone?.quote || null
    const to = it.quotes.find(q => q.id === quoteId)
    const qty = from && to ? convertQty(qtyOf(it), from, to) : qtyOf(it)
    if (pepper && it.item_id in pepper) setPepper(p => { const n = { ...p }; delete n[it.item_id]; return n })
    if (it.item_id in suggested) setSuggested(p => unwaitSuggestion(p, it.item_id))
    setLines(l => ({ ...l, [it.item_id]: { ...l[it.item_id], qty, quote_id: quoteId } }))
    save.queue({ item_id: it.item_id, qty, quote_id: quoteId })
  }

  const fillUsual = () => {
    let n = 0
    for (const it of order.items) {
      const q = quoteOf(it)
      if (!q || it.par_base == null || qtyOf(it) > 0) continue
      const p = packsToPar(it.par_base, q, parStock(order.par_mode, it.stock))
      if (p > 0) { setQty(it, p); n += 1 }
    }
    setFilled({ n })
  }
  const clearAll = () => { for (const it of order.items) if (qtyOf(it) > 0) setQty(it, 0) }

  // Suggest for one supplier: the lines' quantities saved first (the server works from them), then
  // each suggestion that differs from its line goes on it marked, unsaved, until OK or a change. A line
  // changed while it was being worked out keeps what the person typed.
  const suggestFor = async (supplier, day = supplier.arrives) => {
    setSuggestBusy(supplier.id)
    setSuggestError(null)
    try {
      if (!(await save.flush())) throw new Error("Some items didn't save, so nothing was suggested. Check the connection and try again.")
      const before = new Map(order.items.map(it => [it.item_id, qtyNow.current(it.item_id)]))
      const r = await api.post(`/purchasing/orders/${orderId}/suggest`, { supplier_id: supplier.id, ...(day ? { delivery_date: day } : {}) })
      const made = {}, info = {}
      let same = 0, enough = 0
      for (const l of r.lines) {
        if (!l.kept) continue
        info[l.item_id] = {
          qty: l.qty, base: l.suggested_base, quote_id: l.quote_id, pack_label: l.pack_label,
          basis: l.basis, summary: l.summary, words: l.words,
        }
        const it = order.items.find(x => x.item_id === l.item_id)
        const qty = it && qtyNow.current(it.item_id)
        if (it && Number(l.qty) === qty) { if (qty > 0) same += 1; else enough += 1 }
        if (!it || Number(l.qty) === qty || qty !== before.get(l.item_id)) continue
        made[l.item_id] = { qty: l.qty, current: qty }
      }
      // A line still waiting from an earlier Suggest keeps what it had before that one (waitSuggestions()).
      setSuggested(p => waitSuggestions(p, made))
      setSuggestInfo(p => ({ ...p, ...info }))
      setLines(prev => {
        const next = { ...prev }
        for (const [id, m] of Object.entries(made)) next[id] = { ...next[id], qty: m.qty }
        return next
      })
      setSuggestNote({
        supplier: r.supplier_name, arrives: r.next_delivery, after: r.after,
        same, enough, none: r.lines.filter(l => !l.kept).map(l => l.name),
      })
      setSuggesting(false)
      qc.invalidateQueries({ queryKey: ['supply-order', orderId] })
    } catch (e) {
      setSuggestError(e)
    } finally {
      setSuggestBusy(null)
    }
  }
  const removeExtra = useMutation({
    // A change to the line still on its way would put it back on.
    mutationFn: async itemId => {
      const line = save.drop(itemId)
      try {
        await save.flush()
        await api.delete(`/purchasing/orders/${orderId}/lines/${itemId}`)
      } catch (e) {
        // It stays on, so what was typed for it is still to save.
        if (line) save.queue(line)
        throw e
      }
    },
    onSuccess: async (_, itemId) => {
      await qc.cancelQueries({ queryKey: ['supply-order', orderId] })
      qc.setQueryData(['supply-order', orderId], o => o && { ...o, items: o.items.filter(i => i.item_id !== itemId) })
      setLines(l => { const n = { ...l }; delete n[itemId]; return n })
      qc.invalidateQueries({ queryKey: ['supply-order', orderId] })
    },
  })
  // One tap: what stands in for an item that can't come takes its place (inventory.substitutes). What is
  // typed is saved first, and the quantity sent is the one shown, so nothing is swapped twice.
  const [swapped, setSwapped] = useState(null)
  // The order as a swap left it: its two lines are the server's now, every other amount still waiting for OK stays.
  const settle = (fresh, ids) => {
    qc.cancelQueries({ queryKey: ['supply-order', orderId] })
    qc.setQueryData(['supply-order', orderId], fresh)
    const without = m => (m ? Object.fromEntries(Object.entries(m).filter(([id]) => !ids.includes(id))) : m)
    setLines(without); setSuggested(without); setPepper(without)
    qc.invalidateQueries({ queryKey: ['supply-orders'] })
  }
  const swapLine = useMutation({
    mutationFn: async ({ it, to, qty }) => {
      if (!(await save.flush())) throw new Error("Some items didn't save, so nothing was swapped. Check the connection and try again.")
      return api.post(`/purchasing/orders/${orderId}/swap`, { item_id: it.item_id, to_item_id: to.item_id, qty })
    },
    // The new line is somewhere down its own group: it comes into sight, with Put it back under it.
    onSuccess: r => { settle(r.order, r.shown.map(l => l.item_id)); setSwapped(r); setSearch(''); setPicked(null); setAdded(r.to_item_id) },
    onError: () => qc.invalidateQueries({ queryKey: ['supply-order', orderId] }),
  })
  // A line still waiting for OK is swapped with the amount it shows, so that amount is saved first.
  const swapNow = (it, to) => {
    const qty = qtyOf(it)
    if (it.item_id in suggested || (pepper && it.item_id in pepper)) setQty(it, qty)
    swapLine.mutate({ it, to, qty })
  }
  const swapBack = useMutation({
    mutationFn: async () => {
      if (!(await save.flush())) throw new Error("Some items didn't save, so nothing was put back. Check the connection and try again.")
      await api.put(`/purchasing/orders/${orderId}/lines`, { lines: swapped.was, shown: swapped.shown })
      return api.get(`/purchasing/orders/${orderId}`)
    },
    onSuccess: fresh => { settle(fresh, swapped.shown.map(l => l.item_id)); setAdded(swapped.was[0].item_id); setSwapped(null) },
    onError: () => { setSwapped(null); qc.invalidateQueries({ queryKey: ['supply-order', orderId] }) },
  })
  const addItem = useMutation({
    mutationFn: ({ item: i, quote }) => api.put(`/purchasing/orders/${orderId}/lines`, { lines: [{ item_id: i.id, qty: fitQty(1, quote), quote_id: quote?.id ?? null }] }),
    onSuccess: async (_, { item: i }) => {
      setLines(l => { const n = { ...l }; delete n[i.id]; return n })
      await qc.invalidateQueries({ queryKey: ['supply-order', orderId] })
      setSearch(''); setPicked(null); setAdding(false); setAdded(i.id)
    },
  })

  // Per supplier: lines with a quantity, totals, the supplier's settings.
  const bySupplier = useMemo(() => {
    const m = new Map()
    for (const it of order?.items || []) {
      const q = quoteOf(it)
      const qty = qtyOf(it)
      if (!q || qty <= 0 || goneOf(it)) continue
      if (!m.has(q.supplier_id)) m.set(q.supplier_id, { supplier: order.suppliers[q.supplier_id] || { id: q.supplier_id, name: q.supplier_name }, lines: [] })
      m.get(q.supplier_id).lines.push({ it, q, raw: qty, qty: fitQty(qty, q), price: q.price, vat_rate: q.vat_rate })
    }
    for (const g of m.values()) g.totals = prices ? orderTotals(g.lines, g.supplier.delivery_charge) : null
    return [...m.values()]
  }, [order, lines, save.state, pepper, suggested]) // eslint-disable-line react-hooks/exhaustive-deps

  // Back: what still waits is saved first. When it doesn't save, the page asks.
  const back = async () => {
    if (!(await save.flush())) setStopped('leave')
    else if (answers.typed) leave(onBack)
    else onBack()
  }
  const wrap = cn('space-y-4', phone && 'p-3')
  const backBtn = <Btn onClick={back} data-testid="order-back"><ChevronLeft className="w-4 h-4" />All orders</Btn>
  if (!order) {
    return (
      <div className={wrap}>
        <OrdersHead title="Order" says={error ? 'This order can\'t be opened.' : ''}><Btn onClick={onBack} data-testid="order-back"><ChevronLeft className="w-4 h-4" />All orders</Btn></OrdersHead>
        {error ? <ErrorNote error={error} /> : <Loader2 className="w-5 h-5 animate-spin my-6 text-muted-foreground" aria-label="Loading" />}
      </div>
    )
  }
  // The office's bar says which venue; the phone and Pepper's window have none.
  const where = (phone || embedded) && venues.length > 1 ? order?.venue_name || '' : ''
  if (result) return <PlacedView result={result} prices={prices} phone={phone} embedded={embedded} where={where} onDone={onPlaced} onOpenPo={onOpenPo} />
  if (order.status === 'submitted') {
    return (
      <div className={cn(wrap, 'max-w-3xl')}>
        <OrdersHead title={orderName(order)}
          says={`${where ? `For ${where}. ` : ''}Ordered${order.submitted_at ? ` on ${when(order.submitted_at)}` : ''}${order.submitted_by ? ` by ${order.submitted_by}` : ''}.${order.requested_by ? ` Asked for by ${order.requested_by}${order.requested_at ? ` on ${when(order.requested_at)}` : ''}.` : ''}`}>
          <Btn onClick={onBack} data-testid="order-back"><ChevronLeft className="w-4 h-4" />All orders</Btn>
        </OrdersHead>
        <div className="space-y-2">{(order.purchase_orders || []).map(p => <PoCard key={p.id} po={p} prices={prices} onOpen={() => onOpenPo(p.id)} />)}</div>
      </div>
    )
  }

  const q = search.trim().toLowerCase()
  const now = nowAt(order.timezone)
  // A price out of stock is judged against the supplier's next delivery.
  const stockDayOf = quote => (quote ? order.suppliers[quote.supplier_id]?.next_delivery || order.today : null)
  const readAgain = () => { qc.invalidateQueries({ queryKey: ['supply-order', orderId] }) }
  const visible = order.items.filter(it => (!picked || picked.has(it.item_id) || qtyOf(it) > 0) && (!q || matchesSearch(it, q)))
  const groups = groupRows(visible, groupBy, order, quoteOf, now)
  // A code typed with a slip in it: likely ones among this order's, for the person to pick.
  const nearHere = q && !groups.length ? nearCodes(q, order.items.flatMap(it => (it.quotes || []).map(x => ({ ...x, item_name: it.name, live: true })))) : []
  const lineCount = bySupplier.reduce((n, g) => n + g.lines.length, 0)
  const waiting = Object.keys(pepper || {})
  const okPepper = it => setQty(it, pepper[it.item_id])
  const okAllPepper = () => { for (const it of order.items) if (waiting.includes(it.item_id)) setQty(it, pepper[it.item_id]) }
  const suggestWaiting = Object.keys(suggested)
  const okSuggest = it => setQty(it, suggested[it.item_id].qty)
  const okAllSuggest = () => { for (const it of order.items) if (it.item_id in suggested) setQty(it, suggested[it.item_id].qty) }
  // Put back: the lines as they were before Suggest. A waiting quantity is never saved (OK, a typed
  // change, another price and the server's lines all take the mark off), so the server has these already.
  const putBack = () => {
    const back = putBackQuantities(suggested)
    setLines(prev => {
      const next = { ...prev }
      for (const [id, qty] of Object.entries(back)) next[id] = { ...next[id], qty }
      return next
    })
    setSuggested({})
    setSuggestNote(null)
  }
  const canSuggest = editable && !!order.sees_stock
  const suggestionOf = it => (order.sees_stock ? suggestInfo[it.item_id] || it.suggestion || null : null)
  const suggestSuppliers = canSuggest ? orderSuppliers(order, quoteOf) : []
  const goneLines = order.items.filter(goneOf)
  const bar = barWords(bySupplier)
  const hasPars = order.items.some(it => it.par_base != null)
  const hasExtras = editable && order.items.some(it => !it.on_list)
  const requested = order.status === 'requested'
  const mainAction = order.can_place ? 'place' : order.can_request ? 'request' : null
  // Someone who may order up to the group's value: which it is depends on the quantities.
  const byValue = order.place_up_to != null
  const mainLabel = mainAction === 'place' && !byValue ? 'Review and order' : 'Review the order'
  const waits = barWaits({ gone: goneLines.map(it => it.name), waiting: waiting.length + suggestWaiting.length })
  const saves = savesSay(save)
  const openReview = async () => {
    setOpening(true)
    try {
      // What is ordered is what the server has: a line that didn't save stops here.
      if (!(await save.flush())) { setStopped('review'); return }
      // Read again: somebody else may have changed it, and the review shows what goes out.
      await qc.refetchQueries({ queryKey: ['supply-order', orderId] })
      setReviewing(mainAction)
    } finally { setOpening(false) }
  }
  // The same before anything else that works on the order as the server has it.
  const once = open => async () => { if (await save.flush()) open(true); else setStopped('review') }
  const codes = bySupplier.map(g => ({
    key: g.supplier.id, name: g.supplier.name, layout: order.suppliers[g.supplier.id]?.quick_order,
    lines: g.lines.map(l => ({ code: l.q.supplier_code, name: l.q.product_name || l.it.name, pack: l.q.pack_label, qty: l.qty })),
  }))
  const errors = [withdraw, decline, removeExtra, swapLine, swapBack].map(m => m.error).filter(Boolean)
  // The next item's X comes up under the finger: the second tap of a double tap takes nothing else off.
  const takeOff = it => { if (answersNow(tookOff.current, Date.now())) { tookOff.current = Date.now(); removeExtra.mutate(it.item_id) } }
  const showBar = order.items.length > 0 && (editable || !!mainAction || lineCount > 0)

  return (
    <div className={wrap} data-testid="order-form">
      <OrdersHead title={orderName(order)} says={<>{where && <span className="block font-semibold text-foreground" data-testid="order-venue">For {where}</span>}{formSays(order, when)}</>}>{backBtn}</OrdersHead>
      {embedded && <div><h3 className="text-lg font-bold">{orderName(order)}</h3>{where && <p className="text-sm font-semibold" data-testid="order-venue">For {where}</p>}</div>}

      <RequestPanel order={order} groups={bySupplier} onDetails={once(setDetailing)} busy={withdraw.isPending || decline.isPending} held={waiting.length + suggestWaiting.length > 0}
        onSplit={once(setSplitting)} onSendBack={once(setSendingBack)}
        onWithdraw={() => withdraw.mutate()} onDecline={() => decline.mutate()} />
      {!showBar && errors.map((e, i) => <ErrorNote key={i} error={e} />)}
      {splitDone && (
        <Note tone="done" className="flex flex-wrap items-center gap-2" testid="order-split-done">
          <span className="flex-1 min-w-[200px]">Split into two. The second order, for {splitDone.days.map(fmtDate).join(' and ')}, waits for approval too.</span>
          <Btn className="h-12 text-foreground" onClick={() => onOpenOrder(splitDone.id)}>Open it</Btn>
        </Note>
      )}
      {order.notes && <Note tone="info" testid="order-note"><span className="font-medium">Note for the manager:</span> {order.notes}</Note>}

      {editable && <div className="flex flex-wrap items-center gap-2">
        {hasPars && <Btn onClick={fillUsual} data-testid="order-fill-usual"><ListChecks className="w-4 h-4" />Fill in the usual amounts</Btn>}
        {suggestSuppliers.length > 0 && <Btn onClick={() => { setSuggestError(null); setSuggesting(true) }} data-testid="order-suggest"><Wand2 className="w-4 h-4" />Suggest</Btn>}
        <Btn onClick={() => { addItem.reset(); setAdding(true) }} data-testid="order-add"><Plus className="w-4 h-4" />Add an item</Btn>
        {!order.items.length && <Btn onClick={once(setBasket)} data-testid="order-basket"><ShoppingBasket className="w-4 h-4" />Bring in a supplier&apos;s basket</Btn>}
      </div>}
      {filled && <Note tone={filled.n ? 'done' : 'info'} testid="order-filled">{filledWords(filled.n, order.par_mode)}</Note>}
      {(waiting.length > 0 || pepperMissing.length > 0) && (
        <div className="text-sm rounded-lg bg-violet-50 border border-violet-200 text-violet-950 px-3 py-2 flex flex-wrap items-center gap-2" data-testid="order-pepper-note">
          <span className="flex-1 min-w-[200px]">
            {waiting.length > 0 && <>{ASSISTANT_NAME} filled in {count(waiting.length, 'amount')}. Check each one, then OK it or change it. Nothing is saved until you do. </>}
            {pepperMissing.length > 0 && <>Not on this list: {names(pepperMissing, 6)}.</>}
          </span>
          {waiting.length > 1 && <Btn className="h-12" onClick={okAllPepper} data-testid="order-pepper-ok-all">OK all {waiting.length}</Btn>}
        </div>
      )}
      {suggestNote && (
        <Note tone="info" className="flex flex-wrap items-center gap-2" testid="order-suggest-note">
          <span className="flex-1 min-w-[240px]">{suggestWords(suggestNote, suggestWaiting.length)}</span>
          {suggestWaiting.length > 1 && <Btn className="h-12 text-foreground" onClick={okAllSuggest} data-testid="order-suggest-ok-all">OK all {suggestWaiting.length}</Btn>}
          {suggestWaiting.length > 0 ? <Btn kind="quiet" className="h-12" onClick={putBack} data-testid="order-suggest-put-back"><Undo2 className="w-4 h-4" />Put back</Btn>
            : <Btn kind="quiet" className="h-12" onClick={() => setSuggestNote(null)}>Close</Btn>}
        </Note>
      )}
      {!suggesting && <ErrorNote error={suggestError} />}
      {goneLines.length > 0 && (
        <Note tone="late" testid="order-gone-note">
          {names(goneLines.map(it => it.name))} {goneLines.length === 1 ? 'is' : 'are'} on a price or item that has been switched off. Pick another price or take {goneLines.length === 1 ? 'it' : 'them'} off before you {mainAction === 'request' ? 'send it' : 'order'}.
        </Note>
      )}

      {order.items.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input type="search" value={search} onChange={e => setSearch(e.target.value)} placeholder="Find an item, or a supplier's code"
              aria-label="Find an item by name or code" className={cn(inputCls, 'pl-9')} data-testid="order-search" />
          </div>
          <Segmented value={picked ? 'picked' : 'all'} onChange={v => setPicked(v === 'picked' ? new Set(order.items.filter(it => qtyOf(it) > 0).map(it => it.item_id)) : null)} label="Which items" testid="order-which"
            options={[{ value: 'all', label: 'All items' }, { value: 'picked', label: lineCount ? `Picked, ${lineCount}` : 'Picked' }]} />
          <Btn kind="quiet" onClick={() => setMore(o => !o)} aria-expanded={more} data-testid="order-more">More{more ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}</Btn>
        </div>
      )}

      {more && order.items.length > 0 && (
        <Section testid="order-more-panel">
          <Field label="Put the items together by" group>
            <Segmented value={groupBy} onChange={v => { setGroupBy(v); try { localStorage.setItem('maca_purchasing_group', v) } catch { /* private */ } }} label="Put the items together by"
              options={[{ value: 'category', label: 'Category' }, { value: 'supplier', label: 'Supplier' }]} />
          </Field>
          <Field label="Show with each item, on this device" group>
            <div className="grid sm:grid-cols-2 gap-x-6">
              {showOptions.map(o => <Check key={o.key} checked={show[o.key]} onChange={v => setShow(o.key, v)} label={o.label} hint={o.hint} />)}
            </div>
          </Field>
          {hasPars && order.par_mode && <p className="text-sm text-muted-foreground" data-testid="order-par-mode">{usualWords(order)}</p>}
          <div className="flex flex-wrap items-center gap-2">
            {editable && <Btn onClick={once(setBasket)} data-testid="order-basket"><ShoppingBasket className="w-4 h-4" />Bring in a supplier&apos;s basket</Btn>}
            {lineCount > 0 && <Btn onClick={() => setQuick(true)} data-testid="order-quick-order"><Copy className="w-4 h-4" />Codes for their website</Btn>}
            {lineCount > 0 && editable && !clearing && <Btn kind="quiet" onClick={() => setClearing(true)} data-testid="order-clear">Clear every quantity</Btn>}
          </div>
          {clearing && editable && (
            <Ask testid="order-clear-ask" title="Clear every quantity?" text={`${count(lineCount, 'item')} ${lineCount === 1 ? 'goes' : 'go'} back to nothing, for everyone filling in this order.`}
              yes="Yes, clear them" no="Keep them" onYes={() => { clearAll(); setClearing(false) }} onNo={() => setClearing(false)} />
          )}
        </Section>
      )}

      <div className="space-y-4" ref={list}>
        {!order.items.length && (
          <EmptyPage icon={ClipboardList} title="Nothing on this order yet" text="Find what you need by its name, or by the supplier's code.">
            {editable && <Btn kind="main" onClick={() => { addItem.reset(); setAdding(true) }}><Plus className="w-4 h-4" />Add an item</Btn>}
          </EmptyPage>
        )}
        {order.items.length > 0 && !groups.length && (
          <p className="text-sm text-muted-foreground">{q ? 'No item here matches. Add an item finds everything you buy.' : 'Nothing picked yet.'}</p>
        )}
        {nearHere.length > 0 && (
          <Note testid="order-near-codes" className="flex flex-wrap items-center gap-2">
            <span className="basis-full">Nothing here has the code {search.trim()}. Did you mean:</span>
            {nearHere.map(x => <Btn key={x.id} onClick={() => setSearch(x.supplier_code)}>{x.supplier_code}, {x.item_name}</Btn>)}
          </Note>
        )}
        {groups.map(g => (
          <Section key={g.key} title={g.name} hint={g.sub} bodyClass="p-0"
            actions={groupBy === 'supplier' && suggestSuppliers.some(x => x.id === g.key) && (
              <Btn busy={suggestBusy === g.key} disabled={!!suggestBusy} onClick={() => suggestFor(suggestSuppliers.find(x => x.id === g.key))} data-testid="order-group-suggest"><Wand2 className="w-4 h-4" />Suggest</Btn>
            )}>
            <div className="divide-y bg-background">
              {g.items.map(it => (
                <div key={it.item_id} data-line={it.item_id}>
                  <OrderRow it={it} quote={quoteOf(it)} gone={goneOf(it)} qty={qtyOf(it)} view={view} counted={!!order.stock_counted} showCode={show.code || !!q}
                    hasPars={hasPars} hasExtras={hasExtras} readOnly={!editable} asked={requested ? it.requested_qty : undefined}
                    stockDay={stockDayOf(quoteOf(it))} canMark={canMark} parMode={order.par_mode}
                    saving={save.state[it.item_id]} onRetry={() => save.flush()}
                    onQty={v => setQty(it, v)} onOpen={() => setItem(it)}
                    onRemove={editable && !it.on_list ? () => takeOff(it) : null} removing={removeExtra.isPending}
                    pepper={waiting.includes(it.item_id)} onPepperOk={() => okPepper(it)}
                    suggest={it.item_id in suggested} suggestion={suggestionOf(it)} onSuggestOk={() => okSuggest(it)}
                    onSwap={to => swapNow(it, to)} swapping={swapLine.isPending && swapLine.variables?.it.item_id === it.item_id} />
                  {swapped?.to_item_id === it.item_id && editable && (
                    <Note tone="done" className="mx-4 mb-3 flex flex-wrap items-center gap-2" testid="order-swapped">
                      <span className="flex-1 min-w-[200px]">{swapped.to} instead of {swapped.from}: {fmtNum(swapped.qty)} × {packWords(swapped.pack_label)}.</span>
                      <Btn kind="quiet" className="h-12" busy={swapBack.isPending} onClick={() => swapBack.mutate()} data-testid="order-swap-back"><Undo2 className="w-4 h-4" />Put it back</Btn>
                      <Btn kind="quiet" className="h-12" onClick={() => setSwapped(null)}>Close</Btn>
                    </Note>
                  )}
                </div>
              ))}
            </div>
          </Section>
        ))}
      </div>

      {showBar && (
        <div data-bottom-bar={embedded ? undefined : ''} data-testid="order-bar"
          className={cn('sticky z-20 border-t bg-background py-3 flex flex-wrap items-center gap-x-4 gap-y-2',
            embedded ? '-bottom-4 -mx-4 px-4' : phone ? 'bottom-0 -mx-3 px-3' : '-bottom-10 -mx-4 sm:-mx-6 px-4 sm:px-6')}>
          {stopped === 'leave' ? (
            <Ask className="w-full" testid="order-leave" title={`${count(save.failed, 'item')} didn't save. Leave anyway?`} text="What you typed for them is lost."
              yes="Leave without them" no="Stay here" onYes={onBack} onNo={() => setStopped(null)} />
          ) : stopped === 'review' && save.failed > 0 ? (
            <p className="w-full text-sm text-red-700" role="alert" data-testid="order-stopped">{count(save.failed, 'item')} didn&apos;t save, so the order isn&apos;t ready. Check the connection and try again.</p>
          ) : null}
          {errors.map((e, i) => <div key={i} className="w-full"><ErrorNote error={e} /></div>)}
          {waits && mainAction && <p className="w-full text-sm text-amber-800" data-testid="order-bar-waits">{waits}</p>}
          <div className="flex-1 min-w-[14rem]">
            <p className="text-base font-semibold tabular-nums">{bar.main}</p>
            {bar.parts.length > 0 && (
              <p className="text-[13px] text-muted-foreground tabular-nums line-clamp-3">
                {bar.parts.map((p, i) => <span key={p.id} className={cn(p.short && 'text-amber-800 font-medium')} data-testid={p.short ? 'order-bar-short' : undefined}>{p.text}{i < bar.parts.length - 1 ? '. ' : ''}</span>)}
              </p>
            )}
          </div>
          {/* Amounts still to OK aren't saved: nothing says Saved over them. */}
          {editable && !(saves.tone === 'done' && waiting.length + suggestWaiting.length > 0) && (
            <span role="status" data-testid="order-saves" data-tone={saves.tone}
              className={cn('text-sm inline-flex items-center gap-1', { late: 'text-red-700 font-semibold', done: 'text-emerald-700', busy: 'text-muted-foreground' }[saves.tone])}>
              {saves.tone === 'done' && <Tick className="w-4 h-4" />}{saves.text}
            </span>
          )}
          {save.failed > 0 && <Btn onClick={() => save.flush()} data-testid="order-retry">Try again</Btn>}
          {mainAction && (
            <Btn kind={embedded ? 'next' : 'main'} className={cn(phone && 'flex-1')} busy={opening} disabled={!lineCount || !!waits} onClick={openReview} data-testid="order-review">{mainLabel}</Btn>
          )}
        </div>
      )}

      {/* Each window shows only while whoever is on the device now may do what it does: on a shared tablet a
          switch, Lock or the idle lock reads the order again, and the last person's window goes with them. */}
      {quick && <QuickOrderModal onClose={() => setQuick(false)} groups={codes} />}
      {editable && basket && <BasketModal order={order} meta={meta} onClose={() => setBasket(false)} onApplied={reload} />}
      {canSuggest && suggesting && (
        <SuggestModal suppliers={suggestSuppliers} now={now} busy={suggestBusy} error={suggestError}
          onSuggest={suggestFor} onClose={() => setSuggesting(false)} />
      )}
      {item && (() => {
        // The item as the order has it now (a stock change reloads the order).
        const it = order.items.find(x => x.item_id === item.item_id) || item
        const gone = goneOf(it)
        return (
          <ItemModal it={it} current={quoteOf(it)} gone={gone} qty={qtyOf(it)}
            prices={prices} order={order} now={now} canMark={canMark} onStockChanged={readAgain}
            suggestion={suggestionOf(it)} canUse={editable} onUse={v => { setQty(it, v); setItem(null) }}
            canPick={editable && gone?.why !== 'item_off' && (gone ? it.quotes.length > 0 : it.quotes.length > 1)}
            onPick={qid => { if (qid !== quoteOf(it)?.id || gone) setQuote(it, qid); setItem(null) }} onClose={() => setItem(null)} />
        )
      })()}
      {editable && adding && (
        <AddItemModal order={order} prices={prices} busy={addItem.isPending ? addItem.variables.item.id : null} error={addItem.error}
          onClose={() => setAdding(false)} onAdd={(i, quote) => addItem.mutate({ item: i, quote })} />
      )}
      {reviewing && mainAction && (
        <ReviewModal order={order} where={where} groups={bySupplier} prices={prices} mode={reviewing} answers={answers} onAnswers={setAnswers} onClose={() => setReviewing(null)}
          onPlaced={r => { setAnswers({}); setReviewing(null); setResult(r); readAgain(); qc.invalidateQueries({ queryKey: ['supply-orders'] }); qc.invalidateQueries({ queryKey: ['purchase-orders'] }) }}
          onRequested={fresh => { setAnswers({}); setReviewing(null); reload(fresh) }} />
      )}
      {order.can_details && detailing && (
        <OrderDetailsModal order={order} groups={bySupplier} onChanged={readAgain} onClose={() => setDetailing(false)}
          onSaved={(fresh, ids) => {
            // What is saved is where the review starts now, whatever was picked there before.
            setAnswers(a => {
              const suppliers = Object.fromEntries(Object.entries(a.suppliers || {}).filter(([id]) => !ids.includes(id)))
              return { ...a, suppliers, typed: a.typed && (a.note !== undefined || Object.keys(suppliers).length > 0) }
            })
            settle(fresh, [])
            setDetailing(false)
          }} />
      )}
      {order.can_split && splitting && (
        <SplitRequestModal order={order} groups={bySupplier} onChanged={readAgain} onClose={() => { setSplitting(false); readAgain() }}
          onSplit={(res, days) => { setSplitting(false); reload(res.order); setSplitDone({ id: res.new_order_id, days }) }} />
      )}
      {order.can_return && sendingBack && (
        <SendBackModal order={order} onClose={() => setSendingBack(false)}
          onDone={() => { setSendingBack(false); readAgain(); qc.invalidateQueries({ queryKey: ['supply-orders'] }); onBack() }} />
      )}
    </div>
  )
}

/**
 * Over the items: a request waiting for approval (each supplier's delivery day and
 * note, and what the approver or the person who asked can do beside ordering it), or
 * a draft that was sent back (why).
 */
function RequestPanel({ order, groups, busy, held, onDetails, onSplit, onSendBack, onWithdraw, onDecline }) {
  // On a shared device with nobody switched in, the next person may be the one who asked:
  // Take it back shows beside an approver account's Send back (the PIN and the server decide).
  const { device, person } = useSharedDevice()
  const pinNext = !!device && !person
  if (order.status === 'draft' && order.return_note) {
    return (
      <Note tone="late" testid="order-sent-back">
        <p className="font-medium">&ldquo;{order.return_note}&rdquo;</p>
        <p>{order.returned_by || 'A manager'}{order.returned_at ? `, ${when(order.returned_at)}` : ''}</p>
      </Note>
    )
  }
  if (order.status !== 'requested') return null
  const acts = order.can_split || order.can_return || order.can_withdraw || order.can_delete
  if (!groups.length && !order.can_edit && !acts) return null
  return (
    <Note tone="due" className="space-y-2" testid="order-request-panel">
      {groups.length > 0 && <RequestDetails order={order} groups={groups} />}
      {order.can_edit && <p>If you change an amount, the one asked for stays beside it.</p>}
      {acts && (
        <div className="flex flex-wrap items-center gap-2 text-foreground">
          {order.can_details && groups.length > 0 && <Btn className="h-12" onClick={onDetails} data-testid="order-change-details"><CalendarDays className="w-4 h-4" />Change the day or note</Btn>}
          {order.can_return && <Btn className="h-12" onClick={onSendBack} data-testid="order-send-back"><Undo2 className="w-4 h-4" />Send it back</Btn>}
          {/* As ordering it: amounts still waiting for OK aren't the order's yet. */}
          {order.can_split && <Btn className="h-12" disabled={held} onClick={onSplit} data-testid="order-split"><Scissors className="w-4 h-4" />Split for another day</Btn>}
          {order.can_withdraw && (!order.can_return || pinNext) && (
            <Btn className="h-12" busy={busy} onClick={onWithdraw} data-testid="order-withdraw"><Undo2 className="w-4 h-4" />Take it back to change</Btn>
          )}
          {order.can_withdraw && pinNext && <span className="text-sm text-muted-foreground" data-testid="order-withdraw-who">For {order.requested_by || 'whoever asked'} or a manager, with their PIN</span>}
          {order.can_delete && <ConfirmDelete text="Delete it" confirmLabel="Yes, delete it" message="The whole order goes. Send it back to have it changed." disabled={busy} onConfirm={onDecline} />}
        </div>
      )}
    </Note>
  )
}

/** An order line found by its name, our code, or any supplier's product code or name for it. */
function matchesSearch(it, q) {
  if (it.name.toLowerCase().includes(q) || (it.code || '').toLowerCase().includes(q)) return true
  return (it.quotes || []).some(x => (x.supplier_code || '').toLowerCase().includes(q) || (x.product_name || '').toLowerCase().includes(q))
}

function groupRows(items, groupBy, order, quoteOf, now) {
  const m = new Map()
  for (const it of items) {
    let key, name, sort, sub
    if (groupBy === 'supplier') {
      const q = quoteOf(it)
      const s = q ? order.suppliers[q.supplier_id] : null
      key = q?.supplier_id || 'none'
      name = q ? q.supplier_name : 'No supplier'
      sort = name.toLowerCase()
      sub = s ? deliveryHint(s, now) : null
    } else {
      key = it.category_name || 'none'
      name = it.category_name || 'No category'
      sort = String(it.category_sort ?? 9999).padStart(6, '0')
    }
    if (!m.has(key)) m.set(key, { key, name, sort, sub, items: [] })
    m.get(key).items.push(it)
  }
  for (const g of m.values()) g.items.sort((a, b) => (a.list_sort - b.list_sort) || a.name.localeCompare(b.name))
  return [...m.values()].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
}
