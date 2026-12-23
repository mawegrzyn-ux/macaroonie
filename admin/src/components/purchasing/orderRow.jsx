// src/components/purchasing/orderRow.jsx
//
// One item of an order being filled in, with its supplier switch, and Add an item.

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Loader2, Search, Check, ChevronDown, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { canScan, scanBarcode } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { Modal, inputCls } from '@/components/staff/shared'
import { QtyStepper, StorageBadge, btn, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { fitQty, qtyProblem, packsToPar, fmtNum, convertQty, deadlineText, formatBase, outOfStock, parStock } from '@shared/procurement.js'
import { StockBadge, StockControl } from '@/components/purchasing/stock'
import { PepperMark, FILLED_CLASS } from '@/components/forms/fill'
import { SuggestMark, SuggestWorking, SUGGEST_CLASS } from '@/components/purchasing/suggest'

// The supplier's next delivery and when to order for it (its cutoff for
// that day, not just today's).
export function deliveryHint(s, now) {
  return `Next delivery ${fmtDate(s.next_delivery)} · ${deadlineText(s, s.next_delivery, now)}`
}

/** Why a line can't be ordered as it is, from loadOrder()'s `gone`. */
function goneWords(gone) {
  if (gone.why === 'item_off') return 'Switched off in the inventory: take it off the order.'
  const q = gone.quote
  return gone.why === 'supplier_off'
    ? `${q.supplier_name} has been switched off. Pick another price, or take it off.`
    : `${q.supplier_name}'s price for ${q.pack_label} has been switched off. Pick another price, or take it off.`
}

// On hand, what is on its way in time (orders and transfers in), what comes later, and what sales used last
// week beside a line (inventory phase 5), in the item's units.
function StockLine({ stock, unit }) {
  const parts = [
    stock.on_hand == null ? 'Never counted here' : 'On hand ' + formatBase(stock.on_hand, unit),
    stock.on_order > 0 && 'on its way ' + formatBase(stock.on_order, unit),
    stock.on_order_later > 0 && formatBase(stock.on_order_later, unit) + ' more on order for later',
    stock.used_7d > 0 && 'sales used ' + formatBase(stock.used_7d, unit) + ' in 7 days',
  ].filter(Boolean)
  return <p className="text-[13px] text-muted-foreground" data-testid="order-line-stock-figures">{parts.join(' · ')}</p>
}

export function OrderRow({ it, quote, gone, qty, view, hasPars, hasExtras, readOnly, asked, stockDay, canMark, parMode = 'order', onQty, onSwitch, onRemove, pepper = false, onPepperOk, suggest = false, suggestion = null, onSuggestOk }) {
  const problem = quote && !gone ? qtyProblem(qty, quote) : null
  // A switched-off price still shows its pack (struck through) as the
  // button that picks another.
  const shownQuote = quote || gone?.quote || null
  const canSwitch = !readOnly && gone?.why !== 'item_off' && (gone ? it.quotes.length > 0 : it.quotes.length > 1)
  // The pack also opens the prices to say one is out of stock.
  const canOpen = canSwitch || (canMark && !!quote && !gone)
  // Out of stock at the supplier for its next delivery (migration 234).
  const stock = quote && !gone ? outOfStock(quote, stockDay) : null
  // Up to par (inventory phase 5): what is on hand and already on order comes off the par.
  const par = quote && it.par_base != null ? packsToPar(it.par_base, quote, parStock(parMode, it.stock)) : null
  const details = quote ? [
    view.supplier && quote.supplier_name,
    view.price && quote.price != null && `${money(quote.price)} per ${(quote.pack_name || 'pack').toLowerCase()}`,
  ].filter(Boolean).join(' · ') : ''
  const last = it.last
  const lastOtherPack = last && quote && last.pack_label !== quote.pack_label
  const parBtn = par > 0 && (
    <button type="button" onClick={() => onQty(par)} title="Set to par" disabled={readOnly}
      className={cn('h-12 px-2 rounded-lg border text-xs touch-manipulation disabled:opacity-60', qty === par ? 'bg-primary/10 border-primary' : 'hover:bg-muted')}>
      Par {fmtNum(par)}
    </button>
  )
  const removeBtn = onRemove && (
    <button type="button" onClick={onRemove} aria-label={`Remove ${it.name}`}
      className="w-12 h-12 flex items-center justify-center rounded-lg text-muted-foreground hover:bg-muted touch-manipulation"><X className="w-4 h-4" /></button>
  )
  // Below sm the item text gets a line of its own, so Par and remove sit
  // beside the name and the pack, quantity and last figure fit one line.
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-3 sm:px-4 py-3', qty > 0 && 'bg-primary/[0.03]', pepper && FILLED_CLASS, suggest && SUGGEST_CLASS)}
      data-pepper={pepper ? 'yes' : undefined} data-suggested={suggest ? 'yes' : undefined}>
      <div className="flex-1 min-w-[180px] flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="font-medium text-sm">{it.name} <StorageBadge storage={it.storage} /></p>
          {!quote && !gone && <p className="text-xs text-amber-700">No supplier sells this: ask a manager</p>}
          {gone && (
            <div className="text-xs text-red-800 space-y-1" data-testid="order-line-gone">
              <p>{goneWords(gone)}</p>
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  {canSwitch && <button type="button" className={btn.outline} onClick={onSwitch}>Pick another price</button>}
                  <button type="button" className={btn.outline} onClick={() => onQty(0)}>Take it off</button>
                </div>
              )}
            </div>
          )}
          {(quote?.supplier_code || quote?.product_name) && (
            <p className="text-xs flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><CodeTag code={quote.supplier_code} />{quote.product_name}</p>
          )}
          {stock && (
            <div className="space-y-1" data-testid="order-line-stock">
              <StockBadge quote={quote} date={stockDay} supplierName={quote.supplier_name} />
              {canSwitch && (
                <div><button type="button" className={btn.outline} onClick={onSwitch} data-testid="order-line-stock-switch">Pick another price</button></div>
              )}
            </div>
          )}
          {details && <p className="text-xs text-muted-foreground">{details}</p>}
          {it.stock && <StockLine stock={it.stock} unit={it.base_unit} />}
          {view.last && last && (
            <p className="text-xs text-muted-foreground">
              Last {fmtNum(last.qty)}{lastOtherPack ? ` (${last.pack_label})` : ''} on {fmtDate(last.delivery_date)}
            </p>
          )}
          {problem && <p className="text-xs text-amber-700">{problem}: will order {fmtNum(fitQty(qty, quote))}</p>}
          {asked != null && asked !== qty && <p className="text-xs text-blue-800">Asked for {fmtNum(asked)}</p>}
          {pepper && <PepperMark k={'items:' + it.item_id} onAccept={onPepperOk} />}
          {suggest && <SuggestMark basis={suggestion?.basis} onAccept={onSuggestOk} />}
          {suggestion && <SuggestWorking s={suggestion} kept={!suggest} qty={qty} quote={quote} quotes={it.quotes} readOnly={readOnly || !!gone} onUse={onQty} />}
        </div>
        {(parBtn || removeBtn) && <div className="sm:hidden flex items-center gap-1 shrink-0">{parBtn}{removeBtn}</div>}
      </div>
      <div className="flex flex-wrap items-center justify-end gap-2 ml-auto">
        {hasPars && <div className="hidden sm:flex w-16 justify-end">{parBtn}</div>}
        <PackLabel quote={shownQuote} gone={!!gone && gone.why !== 'item_off'} canSwitch={canOpen} onSwitch={onSwitch}
          label={canSwitch ? 'order from another supplier' : 'the supplier\'s price and stock'} />
        <QtyStepper value={qty} onChange={onQty} step={quote?.order_multiple || 1} min={quote?.min_qty || 0}
          disabled={!quote || readOnly || !!gone} label={it.name} />
        {view.lastQty && <LastQty last={last} otherPack={lastOtherPack} />}
        {hasExtras && <div className="hidden sm:block w-12 shrink-0">{removeBtn}</div>}
      </div>
    </div>
  )
}

// The pack being ordered, big, next to the quantity. With more than one
// supplier it is the button that switches supplier (and it opens the
// prices to mark one out of stock).
function PackLabel({ quote, gone, canSwitch, onSwitch, label = 'order from another supplier' }) {
  const width = 'w-[84px] sm:w-28 shrink-0'
  if (!quote) return <span className={width} aria-hidden="true" />
  const name = quote.pack_name || quote.pack_label
  const inner = (
    <>
      <span className={cn('flex items-center justify-end gap-1 text-base font-semibold leading-tight break-words', gone && 'line-through text-muted-foreground')}>
        {name}{canSwitch && <ChevronDown className="w-4 h-4 text-primary shrink-0" />}
      </span>
      {quote.pack_size && <span className="block text-xs text-muted-foreground leading-tight">{quote.pack_size}</span>}
    </>
  )
  if (!canSwitch) return <div className={cn(width, 'text-right px-1 sm:px-2')}>{inner}</div>
  return (
    <button type="button" onClick={onSwitch} aria-label={`${name} ${quote.pack_size || ''}: ${label}`}
      className={cn(width, 'min-h-[48px] text-right rounded-lg px-1 sm:px-2 hover:bg-muted touch-manipulation')}>
      {inner}
    </button>
  )
}

function LastQty({ last, otherPack }) {
  return (
    <div className="w-12 sm:w-14 shrink-0 text-center leading-tight"
      title={last ? `Last ordered ${fmtNum(last.qty)} × ${last.pack_label} on ${fmtDate(last.delivery_date)}` : 'Not ordered before'}>
      <span className="block text-base font-semibold tabular-nums">{last ? fmtNum(last.qty) : '-'}</span>
      <span className="block text-[11px] text-muted-foreground truncate">
        {otherPack ? last.pack_label.split(' · ')[0].toLowerCase() : 'last'}
      </span>
    </div>
  )
}

/**
 * Picking the price a line is ordered on. With a quantity, each choice
 * says what it comes to in its packs (the amount is kept: convertQty()).
 * Each price also says whether the supplier said it's out of stock, and
 * people who may record that can (StockControl), even when they can't
 * change the order (canPick off).
 */
export function SwitchSupplierModal({ it, current, gone, qty, prices, order, now, canPick, canMark, onStockChanged, onPick, onClose }) {
  const from = current || gone?.quote || null
  const amount = (n, q) => formatBase(n * Number(q.pack_base_qty || 0), it.base_unit)
  return (
    <Modal title={canPick ? `Order ${it.name} from` : `${it.name}: supplier prices`} onClose={onClose}>
      {gone?.quote && (
        <p className="text-sm rounded-lg bg-red-50 border border-red-200 px-3 py-2">
          Was {gone.quote.supplier_name}, {gone.quote.pack_label}: no longer offered.
        </p>
      )}
      <div className="space-y-2">
        {it.quotes.map(q => {
          const s = order.suppliers[q.supplier_id]
          const to = from && qty > 0 ? convertQty(qty, from, q) : null
          const otherPack = from && Math.abs(Number(from.pack_base_qty) - Number(q.pack_base_qty)) > 1e-9
          const body = (
            <>
              <span className="flex items-center gap-2">
                <span className="flex-1 font-medium text-sm">{q.supplier_name}</span>
                {q.id === it.default_quote_id && <span className="text-[11px] px-1.5 py-0.5 rounded bg-muted">Usual</span>}
                {q.id === current?.id && <Check className="w-4 h-4 text-primary" />}
              </span>
              {q.product_name && <span className="block text-sm font-medium">{q.product_name}</span>}
              <span className="block text-sm"><CodeTag code={q.supplier_code} className="mr-1.5" />{q.pack_label}{prices && q.price != null ? ` · ${money(q.price)}` : ''}</span>
              {to != null && q.id !== current?.id && (
                <span className="block text-xs text-blue-900" data-testid="switch-qty">
                  {!otherPack && Math.abs(to - qty) < 1e-9
                    ? `Keeps ${fmtNum(qty)} × ${q.pack_label}`
                    : <>
                        {fmtNum(qty)} × {from.pack_label} {otherPack ? `(${amount(qty, from)}) ` : ''}becomes {fmtNum(to)} × {q.pack_label}
                        {otherPack ? ` (${amount(to, q)})` : ''}
                      </>}
                </span>
              )}
              {s && <span className="block text-xs text-muted-foreground">{deliveryHint(s, now)}</span>}
            </>
          )
          return (
            <div key={q.id} data-testid="switch-price"
              className={cn('rounded-xl border overflow-hidden', q.id === current?.id && 'border-primary bg-primary/5')}>
              {canPick ? (
                <button type="button" onClick={() => onPick(q.id)} data-testid="switch-quote"
                  className={cn('w-full text-left p-3 touch-manipulation min-h-[56px]', q.id !== current?.id && 'hover:bg-muted/40')}>
                  {body}
                </button>
              ) : <div className="p-3">{body}</div>}
              {(canMark || q.out_of_stock_until > order.today) && (
                <StockControl quote={q} today={order.today} canMark={canMark} onChanged={onStockChanged} className="px-3 pb-3" />
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

export function AddItemModal({ order, prices, onClose, onAdd }) {
  const api = useApi()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t) }, [search])
  const { data = [], isFetching } = useQuery({
    queryKey: ['purchasing-catalog', order.venue_id, debounced],
    queryFn: () => api.get(`/purchasing/venues/${order.venue_id}/catalog?search=${encodeURIComponent(debounced)}`),
  })
  const have = new Set(order.items.map(i => i.item_id))
  return (
    <Modal title="Add an item" onClose={onClose}>
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9')} value={search} onChange={e => setSearch(e.target.value)} placeholder="Search by name or code"
            aria-label="Search the inventory by name or code" autoFocus={!IS_TOUCH} />
        </div>
        {canScan() && (
          // In the Macaroonie Office app: the camera reads a barcode into the search (a supplier's code).
          <button type="button" data-testid="add-item-scan" aria-label="Scan a barcode"
            onClick={async () => { const code = await scanBarcode().catch(() => null); if (code) setSearch(code) }}
            className="shrink-0 min-h-[48px] min-w-[48px] px-3 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted">
            Scan
          </button>
        )}
      </div>
      {isFetching && <Loader2 className="w-4 h-4 animate-spin" />}
      <div className="rounded-xl border divide-y">
        {data.filter(i => !have.has(i.id)).map(i => {
          // A supplier's code typed in exactly: that supplier's product.
          const q = (i.matched_quote_id && i.quotes.find(x => x.id === i.matched_quote_id)) || i.quote
          return (
            <button key={i.id} type="button" onClick={() => onAdd(i, q)} data-testid="add-item-result"
              className="w-full text-left px-3 py-2 min-h-[52px] hover:bg-muted/40 touch-manipulation">
              <span className="block text-sm font-medium">{i.name} <StorageBadge storage={i.storage} /></span>
              {q && (
                <span className="block text-xs text-muted-foreground">
                  <CodeTag code={q.supplier_code} className="mr-1.5" />
                  {`${q.supplier_name} · ${q.pack_label}${prices && q.price != null ? ` · ${money(q.price)}` : ''}`}
                </span>
              )}
              {q && <StockBadge quote={q} date={order.suppliers[q.supplier_id]?.next_delivery || order.today} className="mt-1" />}
            </button>
          )
        })}
        {!isFetching && !data.filter(i => !have.has(i.id)).length && <p className="p-3 text-sm text-muted-foreground">Nothing found.</p>}
      </div>
    </Modal>
  )
}
