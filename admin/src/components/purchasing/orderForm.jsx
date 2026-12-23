// src/components/purchasing/orderForm.jsx
//
// Filling in an order list: quantities (saved as they are typed), par fill, a
// supplier's basket brought in (basket.jsx), prices out of stock for the next
// delivery (stock.jsx), Suggest (suggest.jsx). Placing splits the order into one for
// each supplier (orderReview.jsx). What may be done comes from the order itself
// (can_edit, can_place, can_request ...).

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Plus, Search, AlertTriangle, Eye, Hourglass, Scissors, Undo2, Copy, ShoppingBasket, Wand2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useSharedDevice } from '@/lib/sharedDevice'
import { cn } from '@/lib/utils'
import { Modal, inputCls, ErrorNote, Segmented, ConfirmDelete } from '@/components/staff/shared'
import { Toggle, btn, money, fmtDate } from '@/components/purchasing/shared'
import { fitQty, packsToPar, orderTotals, convertQty, nowAt, parStock, PAR_MODES } from '@shared/procurement.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { waitSuggestions, unwaitSuggestion, putBackQuantities } from '@shared/forecast.js'
import { BasketModal } from '@/components/purchasing/basket'
import { useFormFill } from '@/components/forms/fill'
import { SuggestModal, orderSuppliers } from '@/components/purchasing/suggest'
import { when, PoCard } from './deliveries'
import { deliveryHint, OrderRow, SwitchSupplierModal, AddItemModal } from './orderRow'
import { ReviewModal, SplitRequestModal, SendBackModal, PlacedView } from './orderReview'
import { QuickOrderModal } from './sendPo'

// ── Order form ──────────────────────────────────────────────────

// What each order line shows beyond the item, pack and quantity. All off
// until switched on with Show; remembered on this device.
const SHOW_KEY = 'maca_purchasing_show'

const SHOW_OPTIONS = [
  { key: 'supplier', label: 'Supplier', hint: 'Under each item (the group heading says it when grouped by supplier).' },
  { key: 'price', label: 'Price', hint: 'Price per pack, under each item.', prices: true },
  { key: 'last', label: 'Last order', hint: 'How many were ordered last time and when, under each item.' },
  { key: 'last_qty', label: 'Last quantity column', hint: 'How many were ordered last time, in a column at the end of each line.' },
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
  return [show, set]
}

function useAutosave(orderId) {
  const api = useApi()
  const pending = useRef(new Map())
  const timer = useRef(null)
  const [state, setState] = useState('saved')
  const [error, setError] = useState(null)
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    if (!pending.current.size) return
    const lines = [...pending.current.values()]
    pending.current = new Map()
    setState('saving')
    try {
      await api.put(`/purchasing/orders/${orderId}/lines`, { lines })
      setState(pending.current.size ? 'pending' : 'saved'); setError(null)
    } catch (e) {
      for (const l of lines) if (!pending.current.has(l.item_id)) pending.current.set(l.item_id, l)
      setState('error'); setError(e)
    }
  }, [api, orderId]) // eslint-disable-line react-hooks/exhaustive-deps
  const queue = useCallback(line => {
    const prev = pending.current.get(line.item_id) || {}
    pending.current.set(line.item_id, { ...prev, ...line })
    setState('pending')
    clearTimeout(timer.current)
    timer.current = setTimeout(() => flush(), 700)
  }, [flush])
  useEffect(() => () => { clearTimeout(timer.current) }, [])
  return { queue, flush, state, error }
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

// embedded: inside a form sheet (components/forms/FormSheet.jsx), whose own
// header sticks at the top, so this form's bars don't stick. In a sheet
// Pepper filled, the quantities Pepper was told (fill.values.items) are put
// on their lines marked, and saved only when the person presses OK (or OK
// all) or changes them; the order can't be placed while any is waiting.
export function OrderForm({ orderId, meta, phone, onBack, onPlaced, onOpenPo, onOpenOrder, embedded = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: order, isLoading, error } = useQuery({ queryKey: ['supply-order', orderId], queryFn: () => api.get(`/purchasing/orders/${orderId}`) })
  const [lines, setLines] = useState({})
  const [search, setSearch] = useState('')
  const [onlyQty, setOnlyQty] = useState(false)
  const [groupBy, setGroupBy] = useState(() => { try { return localStorage.getItem('maca_purchasing_group') || 'category' } catch { return 'category' } })
  const [switching, setSwitching] = useState(null)
  const [adding, setAdding] = useState(false)
  const [reviewing, setReviewing] = useState(null)
  const [opening, setOpening] = useState(false)
  const [splitting, setSplitting] = useState(false)
  const [sendingBack, setSendingBack] = useState(false)
  const [splitDone, setSplitDone] = useState(null)
  const [result, setResult] = useState(null)
  const [showing, setShowing] = useState(false)
  const [quick, setQuick] = useState(false)
  const [basket, setBasket] = useState(false)
  const [show, setShow] = useShowPrefs()
  const save = useAutosave(orderId)
  const fill = useFormFill()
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
  // orders, approves or keeps the catalogue, even on an order they can't change.
  const canMark = !!meta?.can_mark_stock
  const view = {
    supplier: !!show.supplier && groupBy !== 'supplier',
    price: prices && !!show.price,
    last: !!show.last,
    lastQty: !!show.last_qty,
  }
  const showOptions = SHOW_OPTIONS.filter(o => !o.prices || prices)
  const showCount = showOptions.filter(o => show[o.key]).length

  useEffect(() => {
    if (!order) return
    setLines(prev => {
      const next = { ...prev }
      for (const it of order.items) if (!(it.item_id in next)) next[it.item_id] = { qty: it.qty, quote_id: it.quote?.id ?? null }
      return next
    })
  }, [order])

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
    setLines(Object.fromEntries(fresh.items.map(it => [it.item_id, { qty: it.qty, quote_id: it.quote?.id ?? null }])))
    // Their quantities are gone from the lines, so nothing is waiting for OK or to be put back.
    setSuggested({})
    qc.invalidateQueries({ queryKey: ['supply-orders'] })
  }
  const withdraw = useMutation({ mutationFn: () => api.post(`/purchasing/orders/${orderId}/withdraw`), onSuccess: reload })
  const decline = useMutation({
    mutationFn: () => api.delete(`/purchasing/orders/${orderId}`),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['supply-orders'] }); onBack() },
  })

  const qtyOf = it => Number(lines[it.item_id]?.qty) || 0
  const pickedLive = it => it.quotes.find(q => q.id === lines[it.item_id]?.quote_id) || null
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

  // Each quantity is saved with the price it is shown on (the line keeps it).
  // A change to a line Pepper filled, or Suggest filled, takes its mark off.
  const setQty = (it, qty) => {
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

  const fillPars = () => {
    for (const it of order.items) {
      const q = quoteOf(it)
      if (!q || it.par_base == null || qtyOf(it) > 0) continue
      const p = packsToPar(it.par_base, q, parStock(order.par_mode, it.stock))
      if (p > 0) setQty(it, p)
    }
  }
  const clearAll = () => { for (const it of order.items) if (qtyOf(it) > 0) setQty(it, 0) }

  // Suggest for one supplier: the lines' quantities saved first (the server works from them), then
  // each suggestion that differs from its line goes on it marked, unsaved, until OK or a change.
  const suggestFor = async (supplier, day = supplier.arrives) => {
    setSuggestBusy(supplier.id)
    setSuggestError(null)
    try {
      await save.flush()
      const r = await api.post(`/purchasing/orders/${orderId}/suggest`, { supplier_id: supplier.id, ...(day ? { delivery_date: day } : {}) })
      const made = {}, info = {}
      for (const l of r.lines) {
        if (!l.kept) continue
        info[l.item_id] = {
          qty: l.qty, base: l.suggested_base, quote_id: l.quote_id, pack_label: l.pack_label,
          basis: l.basis, summary: l.summary, words: l.words,
        }
        const it = order.items.find(x => x.item_id === l.item_id)
        if (!it || Number(l.qty) === qtyOf(it)) continue
        made[l.item_id] = { qty: l.qty, current: qtyOf(it) }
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
        supplier: r.supplier_name, arrives: r.next_delivery, after: r.after, changed: Object.keys(made).length,
        same: Object.keys(info).length - Object.keys(made).length, none: r.lines.filter(l => !l.kept).map(l => l.name),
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
    mutationFn: itemId => api.delete(`/purchasing/orders/${orderId}/lines/${itemId}`),
    onSuccess: (_, itemId) => { setLines(l => { const n = { ...l }; delete n[itemId]; return n }); qc.invalidateQueries({ queryKey: ['supply-order', orderId] }) },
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
  }, [order, lines]) // eslint-disable-line react-hooks/exhaustive-deps

  if (isLoading || !order) {
    return <div className="p-6"><ErrorNote error={error} />{!error && <Loader2 className="w-5 h-5 animate-spin mx-auto" />}</div>
  }
  if (result) return <PlacedView result={result} prices={prices} phone={phone} onDone={onPlaced} onOpenPo={onOpenPo} />
  if (order.status === 'submitted') {
    return (
      <div className="p-4 space-y-3">
        <button type="button" className={btn.ghost} onClick={onBack}><ArrowLeft className="w-4 h-4" />Back</button>
        <p className="text-sm">This order was placed {order.submitted_at ? `on ${fmtDate(order.submitted_at)}` : ''}{order.submitted_by ? ` by ${order.submitted_by}` : ''}.</p>
        {order.requested_by && <p className="text-sm text-muted-foreground">Asked for by {order.requested_by}{order.requested_at ? ` on ${when(order.requested_at)}` : ''}.</p>}
        <div className="space-y-2">{(order.purchase_orders || []).map(p => <PoCard key={p.id} po={p} prices={prices} onOpen={() => onOpenPo(p.id)} />)}</div>
      </div>
    )
  }

  const q = search.trim().toLowerCase()
  const now = nowAt(order.timezone)
  // A price out of stock is judged against the supplier's next delivery.
  const stockDayOf = quote => (quote ? order.suppliers[quote.supplier_id]?.next_delivery || order.today : null)
  const stockChanged = () => qc.invalidateQueries({ queryKey: ['supply-order', orderId] })
  const visible = order.items.filter(it => (!onlyQty || qtyOf(it) > 0) && (!q || matchesSearch(it, q)))
  const groups = groupRows(visible, groupBy, order, quoteOf, now)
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
  const suggestSuppliers = canSuggest ? orderSuppliers(order, quoteOf) : []
  const held = waiting.length > 0 || suggestWaiting.length > 0
  const goneLines = order.items.filter(goneOf)
  const grand = prices ? bySupplier.reduce((s, g) => s + g.totals.total, 0) : null
  const hasPars = order.items.some(it => it.par_base != null)
  const hasExtras = editable && order.items.some(it => !it.on_list)
  const requested = order.status === 'requested'
  const mainAction = order.can_place ? 'place' : order.can_request ? 'request' : null
  // Someone who may place up to the group's order value: which it is depends on the quantities, so the order is
  // read again before the review says Place or Send for approval.
  const byValue = order.place_up_to != null
  const mainLabel = byValue ? 'Review order' : mainAction === 'place' ? 'Place order' : 'Send for approval'
  const openReview = async () => {
    setOpening(true)
    try {
      await save.flush()
      if (byValue) await qc.refetchQueries({ queryKey: ['supply-order', orderId] })
      setReviewing(mainAction)
    } finally { setOpening(false) }
  }

  return (
    <div className="flex flex-col min-h-full">
      <div className={cn(!embedded && 'sticky top-0 z-10', 'bg-background border-b', phone ? 'px-3 py-2' : 'px-4 py-2')}>
        <div className="flex items-center gap-2">
          <button type="button" onClick={async () => { await save.flush(); qc.invalidateQueries({ queryKey: ['supply-orders'] }); onBack() }}
            className="w-12 h-12 -ml-2 flex items-center justify-center rounded-lg hover:bg-muted touch-manipulation" aria-label="Back">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{order.list_name || 'Other items'}</p>
            <p className="text-xs text-muted-foreground truncate">
              {order.venue_name} · {requested ? 'Waiting for approval' : <SaveState state={save.state} />}
              {requested && editable && save.state !== 'saved' && <> · <SaveState state={save.state} /></>}
            </p>
          </div>
          {mainAction && (
            <button type="button" className={btn.primary} disabled={!lineCount || goneLines.length > 0 || held || opening} onClick={openReview}>
              {mainLabel}{lineCount ? ` (${lineCount})` : ''}
            </button>
          )}
        </div>
        <div className="flex flex-wrap gap-2 mt-2">
          <div className="relative flex-1 min-w-[160px]">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Find an item or a supplier's code"
              aria-label="Find an item by name or code" className={cn(inputCls, 'pl-9')} data-testid="order-search" />
          </div>
          <Segmented value={groupBy} onChange={v => { setGroupBy(v); try { localStorage.setItem('maca_purchasing_group', v) } catch { /* private */ } }}
            options={[{ value: 'category', label: 'Category' }, { value: 'supplier', label: 'Supplier' }]} />
          <button type="button" onClick={() => setOnlyQty(v => !v)}
            className={cn(btn.outline, onlyQty && 'bg-primary/10 border-primary')}>{onlyQty ? 'Showing ordered' : 'Only ordered'}</button>
          {hasPars && editable && <button type="button" className={btn.outline} onClick={fillPars}>Fill to par</button>}
          {suggestSuppliers.length > 0 && (
            <button type="button" className={cn(btn.outline, 'min-h-[48px]')} onClick={() => { setSuggestError(null); setSuggesting(true) }} data-testid="order-suggest">
              <Wand2 className="w-4 h-4" />Suggest
            </button>
          )}
          <button type="button" className={cn(btn.outline, showCount > 0 && 'bg-primary/10 border-primary')} onClick={() => setShowing(true)}>
            <Eye className="w-4 h-4" />Show{showCount ? ` (${showCount})` : ''}
          </button>
          {editable && <button type="button" className={btn.outline} onClick={() => setAdding(true)}><Plus className="w-4 h-4" />Add item</button>}
          {lineCount > 0 && (
            <button type="button" className={btn.outline} onClick={() => setQuick(true)} data-testid="order-quick-order">
              <Copy className="w-4 h-4" />Codes
            </button>
          )}
          {editable && (
            <button type="button" className={btn.outline} onClick={async () => { await save.flush(); setBasket(true) }} data-testid="order-basket">
              <ShoppingBasket className="w-4 h-4" />Import basket
            </button>
          )}
        </div>
        {hasPars && order.par_mode && (
          <p className="text-xs text-muted-foreground mt-2" data-testid="order-par-mode">
            {PAR_MODES[order.par_mode]?.label}: {PAR_MODES[order.par_mode]?.hint}
            {order.par_mode === 'order' && order.par_mode_venue === 'up_to'
              ? ' This venue orders up to par, but what is on hand needs Stock view, so Fill to par and Par order the par as it is here.'
              : order.par_mode === 'order' && !order.stock_counted ? ' (this venue has no approved stock count yet)' : ''}
            {order.sees_stock ? ' Change it on the Stock page, Settings.' : ''}
          </p>
        )}
        <ErrorNote error={save.error} />
        {!suggesting && <ErrorNote error={suggestError} />}
      </div>

      <RequestPanel order={order} phone={phone} busy={withdraw.isPending || decline.isPending}
        onSplit={async () => { await save.flush(); setSplitting(true) }}
        onSendBack={async () => { await save.flush(); setSendingBack(true) }}
        onWithdraw={() => withdraw.mutate()} onDecline={() => decline.mutate()} />
      {splitDone && (
        <div className="mx-4 mt-3 text-sm rounded-lg bg-green-50 border border-green-200 px-3 py-2 flex flex-wrap items-center gap-2">
          <span className="flex-1 min-w-[200px]">Split. The second order ({splitDone.days.map(fmtDate).join(', ')}) is waiting for approval too.</span>
          <button type="button" className={btn.outline} onClick={() => onOpenOrder(splitDone.id)}>Open it</button>
        </div>
      )}
      <ErrorNote error={withdraw.error || decline.error} />
      {order.notes && <p className="mx-4 mt-3 text-sm rounded-lg bg-amber-50 border border-amber-200 px-3 py-2">{order.notes}</p>}
      {(waiting.length > 0 || pepperMissing.length > 0) && (
        <div className="mx-4 mt-3 text-sm rounded-lg bg-violet-50 border border-violet-200 px-3 py-2 flex flex-wrap items-center gap-2" data-testid="order-pepper-note">
          <span className="flex-1 min-w-[200px]">
            {waiting.length > 0 && <>{ASSISTANT_NAME} filled in {waiting.length} quantit{waiting.length === 1 ? 'y' : 'ies'}: check each, then OK it or change it. Nothing is saved until you do. </>}
            {pepperMissing.length > 0 && <>Not on this list: {pepperMissing.join(', ')}.</>}
          </span>
          {waiting.length > 1 && <button type="button" className={btn.outline} onClick={okAllPepper} data-testid="order-pepper-ok-all">OK all</button>}
        </div>
      )}
      {suggestNote && (
        <div className="mx-4 mt-3 text-sm rounded-lg bg-sky-50 border border-sky-200 px-3 py-2 flex flex-wrap items-center gap-2" data-testid="order-suggest-note">
          <span className="flex-1 min-w-[200px]">
            {suggestWaiting.length > 0
              ? <>Suggested {suggestWaiting.length} quantit{suggestWaiting.length === 1 ? 'y' : 'ies'} for {suggestNote.supplier}, arriving {fmtDate(suggestNote.arrives)} and to last until {fmtDate(suggestNote.after)}: check each, then OK it or change it. Nothing is saved until you do. </>
              : <>Suggested for {suggestNote.supplier}, arriving {fmtDate(suggestNote.arrives)} and to last until {fmtDate(suggestNote.after)}. </>}
            {suggestNote.same > 0 && <>{suggestNote.same} line{suggestNote.same === 1 ? ' was' : 's were'} already right. </>}
            {suggestNote.none.length > 0 && <>No sales use in four weeks and no par, so nothing suggested: {suggestNote.none.join(', ')}.</>}
          </span>
          {suggestWaiting.length > 1 && <button type="button" className={cn(btn.outline, 'min-h-[48px]')} onClick={okAllSuggest} data-testid="order-suggest-ok-all">OK all</button>}
          {suggestWaiting.length > 0 && <button type="button" className={cn(btn.ghost, 'min-h-[48px]')} onClick={putBack} data-testid="order-suggest-put-back"><Undo2 className="w-4 h-4" />Put back</button>}
          {!suggestWaiting.length && <button type="button" className={cn(btn.ghost, 'min-h-[48px]')} onClick={() => setSuggestNote(null)}>Close</button>}
        </div>
      )}
      {goneLines.length > 0 && (
        <p className="mx-4 mt-3 text-sm rounded-lg bg-red-50 border border-red-200 px-3 py-2 flex items-start gap-2" data-testid="order-gone-note">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
          <span>
            {goneLines.length === 1 ? 'A line has' : `${goneLines.length} lines have`} a price or item that has been switched off
            ({goneLines.map(it => it.name).join(', ')}). Pick another price or take {goneLines.length === 1 ? 'it' : 'them'} off before {mainAction === 'request' ? 'sending it' : 'placing it'}.
          </span>
        </p>
      )}

      <div className={cn('flex-1', phone ? 'px-3 py-3' : 'px-4 py-4 max-w-5xl w-full mx-auto', 'space-y-4')}>
        {!order.items.length && <p className="text-sm text-muted-foreground text-center py-8">Nothing here yet. Add items to order.</p>}
        {groups.map(g => (
          <section key={g.key} className="rounded-xl border bg-background overflow-hidden">
            <div className="section-head px-4 py-2 flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold flex-1">{g.name}</h3>
              {g.sub && <span className="text-xs text-muted-foreground">{g.sub}</span>}
              {groupBy === 'supplier' && suggestSuppliers.some(x => x.id === g.key) && (
                <button type="button" className={cn(btn.outline, 'min-h-[48px]')} disabled={!!suggestBusy}
                  onClick={() => suggestFor(suggestSuppliers.find(x => x.id === g.key))} data-testid="order-group-suggest">
                  {suggestBusy === g.key ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}Suggest
                </button>
              )}
            </div>
            <div className="divide-y">
              {g.items.map(it => (
                <OrderRow key={it.item_id} it={it} quote={quoteOf(it)} gone={goneOf(it)} qty={qtyOf(it)} view={view}
                  hasPars={hasPars} hasExtras={hasExtras} readOnly={!editable} asked={requested ? it.requested_qty : undefined}
                  stockDay={stockDayOf(quoteOf(it))} canMark={canMark} parMode={order.par_mode}
                  onQty={v => setQty(it, v)} onSwitch={() => setSwitching(it)}
                  onRemove={editable && !it.on_list ? () => removeExtra.mutate(it.item_id) : null}
                  pepper={waiting.includes(it.item_id)} onPepperOk={() => okPepper(it)}
                  suggest={it.item_id in suggested} suggestion={order.sees_stock ? suggestInfo[it.item_id] || it.suggestion || null : null}
                  onSuggestOk={() => okSuggest(it)} />
              ))}
            </div>
          </section>
        ))}
        {lineCount > 0 && editable && (
          <button type="button" className={cn(btn.ghost, 'text-muted-foreground')} onClick={clearAll}>Clear all quantities</button>
        )}
      </div>

      {lineCount > 0 && (
        <div data-bottom-bar={embedded ? undefined : ''} className={cn(!embedded && 'sticky bottom-0 z-20', 'mt-auto border-t bg-background px-4 py-2 flex items-center gap-3')}>
          <span className="flex-1 min-w-0 text-sm">
            <strong>{lineCount}</strong> line{lineCount === 1 ? '' : 's'} · {bySupplier.length} supplier{bySupplier.length === 1 ? '' : 's'}
            {prices && <> · <strong>{money(grand)}</strong> inc VAT</>}
          </span>
          {mainAction && (
            <button type="button" className={btn.primary} disabled={goneLines.length > 0 || held || opening} onClick={openReview}>
              {byValue ? 'Review order' : mainAction === 'place' ? 'Review & place' : 'Send for approval'}
            </button>
          )}
        </div>
      )}

      {showing && (
        <Modal title="Show on each line" onClose={() => setShowing(false)} dirty={false}>
          <div className="space-y-3">
            {showOptions.map(o => (
              <div key={o.key}>
                <Toggle checked={!!show[o.key]} onChange={v => setShow(o.key, v)} label={o.label} />
                <p className="text-xs text-muted-foreground pl-12">{o.hint}</p>
              </div>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">
            Remembered on this device. To order from another supplier, tap the pack next to the quantity.
          </p>
        </Modal>
      )}
      {quick && (
        <QuickOrderModal onClose={() => setQuick(false)}
          groups={bySupplier.map(g => ({
            key: g.supplier.id, name: g.supplier.name,
            lines: g.lines.map(l => ({ code: l.q.supplier_code, name: l.q.product_name || l.it.name, qty: l.qty })),
          }))} />
      )}
      {/* Each window shows only while whoever is on the device now may do what it does: on a shared tablet a
          switch, Lock or the idle lock reads the order again, and the last person's window goes with them. */}
      {editable && basket && <BasketModal order={order} meta={meta} onClose={() => setBasket(false)} onApplied={reload} />}
      {canSuggest && suggesting && (
        <SuggestModal suppliers={suggestSuppliers} now={now} busy={suggestBusy} error={suggestError}
          onSuggest={suggestFor} onClose={() => setSuggesting(false)} />
      )}
      {switching && (() => {
        // The item as the order has it now (a stock change reloads the order).
        const it = order.items.find(x => x.item_id === switching.item_id) || switching
        const gone = goneOf(it)
        return (
          <SwitchSupplierModal it={it} current={quoteOf(it)} gone={gone} qty={qtyOf(it)}
            prices={prices} order={order} now={now} canMark={canMark} onStockChanged={stockChanged}
            canPick={editable && gone?.why !== 'item_off' && (gone ? it.quotes.length > 0 : it.quotes.length > 1)}
            onPick={qid => { setQuote(it, qid); setSwitching(null) }} onClose={() => setSwitching(null)} />
        )
      })()}
      {editable && adding && (
        <AddItemModal order={order} prices={prices} onClose={() => setAdding(false)}
          onAdd={async (item, quote) => {
            setAdding(false)
            setLines(l => ({ ...l, [item.id]: { qty: 1, quote_id: quote?.id ?? null } }))
            await api.put(`/purchasing/orders/${orderId}/lines`, { lines: [{ item_id: item.id, qty: 1, quote_id: quote?.id ?? null }] })
            qc.invalidateQueries({ queryKey: ['supply-order', orderId] })
          }} />
      )}
      {reviewing && mainAction && (
        <ReviewModal order={order} groups={bySupplier} prices={prices} mode={reviewing} onClose={() => setReviewing(null)}
          onPlaced={r => { setReviewing(null); setResult(r); qc.invalidateQueries({ queryKey: ['supply-orders'] }); qc.invalidateQueries({ queryKey: ['purchase-orders'] }) }}
          onRequested={fresh => { setReviewing(null); reload(fresh) }} />
      )}
      {order.can_split && splitting && (
        <SplitRequestModal order={order} groups={bySupplier} onClose={() => setSplitting(false)}
          onSplit={(res, days) => { setSplitting(false); reload(res.order); setSplitDone({ id: res.new_order_id, days }) }} />
      )}
      {order.can_return && sendingBack && (
        <SendBackModal order={order} onClose={() => setSendingBack(false)}
          onDone={() => { setSendingBack(false); qc.invalidateQueries({ queryKey: ['supply-orders'] }); onBack() }} />
      )}
    </div>
  )
}

/**
 * Under the order's header: a request waiting for approval (who asked, the
 * days asked for, and what the approver or the person who asked can do), or
 * a draft that was sent back (why).
 */
function RequestPanel({ order, busy, onSplit, onSendBack, onWithdraw, onDecline }) {
  // On a shared device with nobody switched in, the next person may be the one who asked:
  // Take it back shows beside an approver account's Send back (the PIN and the server decide).
  const { device, person } = useSharedDevice()
  const pinNext = !!device && !person
  if (order.status === 'draft' && order.return_note) {
    return (
      <div className="mx-4 mt-3 text-sm rounded-lg bg-red-50 border border-red-200 px-3 py-2 space-y-0.5">
        <p className="font-medium flex items-center gap-1.5"><Undo2 className="w-4 h-4" />Sent back{order.returned_by ? ` by ${order.returned_by}` : ''}{order.returned_at ? ` on ${when(order.returned_at)}` : ''}</p>
        <p>{order.return_note}</p>
        {order.can_request && <p className="text-xs text-muted-foreground">Change it and send it for approval again.</p>}
      </div>
    )
  }
  if (order.status !== 'requested') return null
  const options = Object.entries(order.supplier_options || {}).filter(([, o]) => o?.delivery_date)
  return (
    <div className="mx-4 mt-3 text-sm rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 space-y-2">
      <div className="space-y-0.5">
        <p className="font-medium flex items-center gap-1.5"><Hourglass className="w-4 h-4" />Waiting for approval</p>
        <p className="text-muted-foreground">Asked for by {order.requested_by || 'someone'}{order.requested_at ? ` on ${when(order.requested_at)}` : ''}.</p>
        {options.length > 0 && (
          <p>Delivery wanted: {options.map(([sid, o]) => `${order.suppliers[sid]?.name || 'a supplier'} ${fmtDate(o.delivery_date)}`).join(' · ')}</p>
        )}
        {order.can_edit && <p className="text-xs text-muted-foreground">Change anything you need, then place it. Lines you change show what was asked for.</p>}
      </div>
      {(order.can_split || order.can_return || order.can_withdraw || order.can_delete) && (
        <div className="flex flex-wrap items-center gap-2">
          {order.can_split && <button type="button" className={btn.outline} onClick={onSplit}><Scissors className="w-4 h-4" />Split for another day</button>}
          {order.can_return && <button type="button" className={btn.outline} onClick={onSendBack}><Undo2 className="w-4 h-4" />Send back</button>}
          {order.can_withdraw && (!order.can_return || pinNext) && (
            <button type="button" className={btn.outline} disabled={busy} onClick={onWithdraw} data-testid="order-withdraw"><Undo2 className="w-4 h-4" />Take it back to change</button>
          )}
          {order.can_withdraw && pinNext && <span className="text-sm text-muted-foreground" data-testid="order-withdraw-who">For {order.requested_by || 'whoever asked'} or a manager, with their PIN</span>}
          {order.can_delete && <ConfirmDelete label="Decline" confirmLabel="Yes, delete it" disabled={busy} onConfirm={onDecline} />}
        </div>
      )}
    </div>
  )
}

function SaveState({ state }) {
  if (state === 'saving') return <span>Saving…</span>
  if (state === 'pending') return <span>Editing…</span>
  if (state === 'error') return <span className="text-red-700">Not saved</span>
  return <span>Saved</span>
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
      name = it.category_name || 'Other'
      sort = String(it.category_sort ?? 9999).padStart(6, '0')
    }
    if (!m.has(key)) m.set(key, { key, name, sort, sub, items: [] })
    m.get(key).items.push(it)
  }
  for (const g of m.values()) g.items.sort((a, b) => (a.list_sort - b.list_sort) || a.name.localeCompare(b.name))
  return [...m.values()].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0))
}
