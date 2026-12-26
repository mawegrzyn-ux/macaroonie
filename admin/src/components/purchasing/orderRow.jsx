// src/components/purchasing/orderRow.jsx
//
// One item of an order being filled in: its name and what is on hand on the left, the
// pack and the quantity on the right, the usual amount one tap away. The pack opens the
// item's window (ItemModal): who sells it, a switch to another supplier's price, out of
// stock, and the working of what was suggested. And Add an item.

import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { AlertTriangle, Check, ChevronDown, Loader2, ScanBarcode, Search, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { canScan, scanBarcode } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { Btn, Chip, ErrorNote, IconBtn, Modal, Note, inputCls } from '@/components/kit'
import { QtyStepper, StorageBadge, money, fmtDate, IS_TOUCH, CodeTag } from '@/components/purchasing/shared'
import { fitQty, qtyProblem, packsToPar, fmtNum, convertQty, deadlineText, formatBase, outOfStock, parStock } from '@shared/procurement.js'
import { StockBadge, StockControl } from '@/components/purchasing/stock'
import { PepperMark, FILLED_CLASS } from '@/components/forms/fill'
import { SuggestMark, SuggestWorking, SUGGEST_CLASS } from '@/components/purchasing/suggest'
import { suggestionPacks } from '@shared/forecast.js'
import { NearNote, useNearCodes } from './nearCodes'
import { packWords } from './deliveryWords'
import { itemFacts, usualLabel } from './orderWords'

// The supplier's next delivery and when to order for it (its cut-off for
// that day, not just today's).
export function deliveryHint(s, now) {
  return `Next delivery ${fmtDate(s.next_delivery)}, ${deadlineText(s, s.next_delivery, now)}`
}

/** Why a line can't be ordered as it is, from loadOrder()'s `gone`. */
function goneWords(gone) {
  if (gone.why === 'item_off') return 'Switched off on Items and prices: take it off the order.'
  const q = gone.quote
  return gone.why === 'supplier_off'
    ? `${q.supplier_name} has been switched off. Pick another price, or take it off.`
    : `${q.supplier_name}'s price for ${packWords(q.pack_label)} has been switched off. Pick another price, or take it off.`
}

/** canOpen: the item's window has something for this person (another price, out of stock, a suggestion). */
export function OrderRow({ it, quote, gone, qty, view, counted, showCode, hasPars, hasExtras, readOnly, asked, stockDay, canMark, parMode = 'order', saving, onRetry, onQty, onOpen, onRemove, removing, pepper = false, onPepperOk, suggest = false, suggestion = null, onSuggestOk, onSwap = null, swapping = false }) {
  const [why, setWhy] = useState(false)
  const problem = quote && !gone ? qtyProblem(qty, quote) : null
  // A switched-off price still shows its pack (struck through) as the
  // button that picks another.
  const shownQuote = quote || gone?.quote || null
  const canSwitch = !readOnly && gone?.why !== 'item_off' && (gone ? it.quotes.length > 0 : it.quotes.length > 1)
  // The pack also opens the prices to say one is out of stock, and what was suggested.
  const canOpen = canSwitch || (canMark && !!quote && !gone) || !!suggestion?.summary
  // Out of stock at the supplier for its next delivery (migration 234).
  const stock = quote && !gone ? outOfStock(quote, stockDay) : null
  // Up to par (inventory phase 5): what is on hand and already on order comes off the par.
  const par = quote && it.par_base != null ? packsToPar(it.par_base, quote, parStock(parMode, it.stock)) : null
  // Kept from an earlier Suggest and not what is on the line: said among the facts, its working is in the window.
  const kept = suggestion && !suggest ? suggestionPacks(suggestion, quote, it.quotes) : null
  const facts = itemFacts(it, { quote, view, counted, suggested: kept != null && kept !== qty ? kept : null, said: par > 0 && !readOnly && parMode !== 'up_to' })
  // What was set to stand in for it (inventory.substitutes), offered once it can't come as it is.
  const stand = !readOnly && qty > 0 && onSwap && (stock || (gone && gone.why !== 'item_off') || !quote) ? it.substitutes?.[0] : null
  const swap = stand && <Btn className="h-12 text-foreground" busy={swapping} onClick={() => onSwap(stand)} data-testid="order-line-swap">Order {stand.name} instead</Btn>
  const usual = par > 0 && !readOnly && (
    <Btn onClick={() => onQty(par)} aria-pressed={qty === par} title="Put the usual amount on the order" data-testid="order-line-usual"
      className={cn('h-12 px-3', qty === par && 'border-transparent bg-transparent text-emerald-700')}>{qty === par && <Check className="w-4 h-4" />}{usualLabel(par, parMode)}</Btn>
  )
  const remove = onRemove && <IconBtn icon={X} label={`Take ${it.name} off`} onClick={onRemove} disabled={removing} />
  // On a phone the name takes a line of its own with the usual amount beside it, then the pack and the quantity.
  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2 px-3 sm:px-4 py-3', qty > 0 && 'bg-primary/[0.04]', pepper && FILLED_CLASS, suggest && SUGGEST_CLASS)}
      data-testid="order-line" data-item={it.name} data-pepper={pepper ? 'yes' : undefined} data-suggested={suggest ? 'yes' : undefined}>
      <div className="flex-1 min-w-[190px] flex items-start gap-2">
        <div className="flex-1 min-w-0">
          <p className="text-base font-semibold leading-snug">{it.name}</p>
          {facts && <p className="text-[13px] text-muted-foreground" data-testid="order-line-stock-figures">{facts}</p>}
          {showCode && (quote?.supplier_code || quote?.product_name) && (
            <p className="text-[13px] flex flex-wrap items-center gap-x-1.5 gap-y-0.5"><CodeTag code={quote.supplier_code} />{quote.product_name}</p>
          )}
          {!quote && !gone && <p className="text-[13px] text-amber-800">No supplier sells this here. Ask a manager to add a price.</p>}
          {!quote && !gone && swap}
          {it.instead_of && qty > 0 && <p className="text-[13px] font-medium text-sky-900" data-testid="order-line-instead">Instead of {it.instead_of.name}</p>}
          {gone && (
            <div className="text-sm text-red-800 space-y-1" data-testid="order-line-gone">
              <p>{goneWords(gone)}</p>
              {!readOnly && (
                <div className="flex flex-wrap gap-2">
                  {canSwitch && <Btn className="h-12 text-foreground" onClick={onOpen}>Pick another price</Btn>}
                  {swap}
                  <Btn className="h-12 text-foreground" onClick={() => onQty(0)}>Take it off</Btn>
                </div>
              )}
            </div>
          )}
          {stock && (
            <div className="space-y-1 mt-1" data-testid="order-line-stock">
              <StockBadge quote={quote} date={stockDay} supplierName={quote.supplier_name} />
              {(canSwitch || swap) && (
                <div className="flex flex-wrap gap-2">
                  {swap}
                  {canSwitch && <Btn className="h-12" onClick={onOpen} data-testid="order-line-stock-switch">Pick another price</Btn>}
                </div>
              )}
            </div>
          )}
          {problem && <p className="text-[13px] text-amber-800">{problem}, so {fmtNum(fitQty(qty, quote))} will be ordered.</p>}
          {asked != null && asked !== qty && <p className="text-[13px] font-medium text-sky-900" data-testid="order-line-asked">Asked for {fmtNum(asked)}</p>}
          {saving?.error && (
            <div className="flex flex-wrap items-center gap-x-2 text-sm text-red-700" data-testid="order-line-unsaved">
              <span role="alert">Not saved. {saving.error}</span>
              <Btn kind="quiet" className="h-12 font-semibold" onClick={onRetry}>Try again</Btn>
            </div>
          )}
          {pepper && <PepperMark k={'items:' + it.item_id} onAccept={onPepperOk} />}
          {suggest && <SuggestMark basis={suggestion?.basis} onAccept={onSuggestOk} open={why} onWhy={suggestion?.summary ? () => setWhy(o => !o) : null} />}
          {suggest && why && <SuggestWorking s={suggestion} qty={qty} quote={quote} quotes={it.quotes} readOnly />}
        </div>
        {(usual || remove) && <div className="sm:hidden flex items-center gap-1 shrink-0">{usual}{remove}</div>}
      </div>
      <div className="flex items-center gap-2 w-full sm:w-auto sm:ml-auto">
        {hasPars && <div className="hidden sm:flex min-w-[7.75rem] justify-end">{usual}</div>}
        <PackLabel quote={shownQuote} price={view.price} gone={!!gone && gone.why !== 'item_off'} canOpen={canOpen} onOpen={onOpen}
          label={canSwitch ? 'order from another supplier' : 'the supplier\'s price and stock'} />
        <QtyStepper value={qty} onChange={onQty} step={quote?.order_multiple || 1} min={quote?.min_qty || 0}
          disabled={!quote || readOnly || !!gone} label={it.name} className="shrink-0" />
        {view.lastQty && <LastQty last={it.last} otherPack={it.last && quote && it.last.pack_label !== quote.pack_label} />}
        {hasExtras && <div className="hidden sm:block w-12 shrink-0">{remove}</div>}
      </div>
    </div>
  )
}

// The pack being ordered, its size and price, next to the quantity. It is the
// button that opens the item's window: another supplier's price, out of stock.
function PackLabel({ quote, price, gone, canOpen, onOpen, label }) {
  const width = 'flex-1 min-w-0 text-left sm:flex-none sm:w-36 sm:text-right'
  if (!quote) return <span className={width} aria-hidden="true" />
  const name = quote.pack_name || packWords(quote.pack_label)
  const under = [quote.pack_size !== '1 each' && quote.pack_size, price && quote.price != null && money(quote.price)].filter(Boolean).join(', ')
  const inner = (
    <>
      <span className={cn('flex items-center gap-1 sm:justify-end text-base font-semibold leading-tight break-words', gone && 'line-through text-muted-foreground')}>
        {name}{canOpen && <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" />}
      </span>
      {under && <span className="block text-[13px] text-muted-foreground leading-tight tabular-nums">{under}</span>}
    </>
  )
  if (!canOpen) return <div className={cn(width, 'px-2')}>{inner}</div>
  return (
    // kit-ok: the pack, its size and its price are one tap target that opens the item
    <button type="button" onClick={onOpen} aria-label={[name, under].filter(Boolean).join(', ') + ': ' + label} data-testid="order-line-pack"
      className={cn(width, 'min-h-[48px] rounded-lg px-2 hover:bg-muted touch-manipulation')}>
      {inner}
    </button>
  )
}

function LastQty({ last, otherPack }) {
  return (
    <div className="w-14 shrink-0 text-center leading-tight"
      title={last ? `Last ordered ${fmtNum(last.qty)} × ${packWords(last.pack_label)} for ${fmtDate(last.delivery_date)}` : 'Not ordered before'}>
      <span className="block text-base font-semibold tabular-nums">{last ? fmtNum(last.qty) : 'None'}</span>
      <span className="block text-[13px] text-muted-foreground truncate">
        {otherPack ? last.pack_label.split(' · ')[0].toLowerCase() : 'last time'}
      </span>
    </div>
  )
}

/**
 * An item's window: the price a line is ordered on. With a quantity, each choice
 * says what it comes to in its packs (the amount is kept: convertQty()).
 * Each price also says whether the supplier said it's out of stock, and
 * people who may record that can (StockControl), even when they can't
 * change the order (canPick off). What was last suggested for the line, with
 * its working, is on top.
 */
export function ItemModal({ it, current, gone, qty, prices, order, now, canPick, canMark, canUse, suggestion, onUse, onStockChanged, onPick, onClose }) {
  // Out of stock is saved by its own button: the window holds work only while that isn't pressed.
  const [marking, setMarking] = useState({})
  const from = current || gone?.quote || null
  const amount = (n, q) => formatBase(n * Number(q.pack_base_qty || 0), it.base_unit)
  return (
    <Modal title={it.name} onClose={onClose} dirty={Object.values(marking).some(Boolean)} testid="order-item">
      {it.storage && it.storage !== 'ambient' && <StorageBadge storage={it.storage} />}
      {suggestion?.summary && <SuggestWorking s={suggestion} kept qty={qty} quote={current} quotes={it.quotes} readOnly={!canUse || !!gone} onUse={onUse} />}
      {gone?.quote && <Note tone="late">It was {gone.quote.supplier_name}, {packWords(gone.quote.pack_label)}: no longer sold.</Note>}
      <div className="space-y-2">
        {it.quotes.length > 0 && <p className="text-sm font-semibold">{canPick ? 'Order it from' : 'Who sells it'}</p>}
        {it.quotes.map(q => {
          const s = order.suppliers[q.supplier_id]
          const to = from && qty > 0 ? convertQty(qty, from, q) : null
          const otherPack = from && Math.abs(Number(from.pack_base_qty) - Number(q.pack_base_qty)) > 1e-9
          const on = q.id === current?.id
          const body = (
            <>
              <span className="flex items-center gap-2">
                <span className="flex-1 font-semibold">{q.supplier_name}</span>
                {q.id === it.default_quote_id && <Chip tone="done">You order this one</Chip>}
                {on && <span className="inline-flex items-center gap-1 text-sm font-medium"><Check className="w-4 h-4" />{canPick ? 'Picked' : 'On the order'}</span>}
              </span>
              <span className="block text-sm">{packWords(q.pack_label)}{prices && q.price != null ? `, ${money(q.price)}` : ''}</span>
              {(q.supplier_code || q.product_name) && <span className="block text-[13px] text-muted-foreground"><CodeTag code={q.supplier_code} className="mr-1.5" />{q.product_name}</span>}
              {to != null && !on && (
                <span className="block text-[13px] text-sky-900" data-testid="switch-qty">
                  {!otherPack && Math.abs(to - qty) < 1e-9
                    ? `Keeps ${fmtNum(qty)} × ${packWords(q.pack_label)}`
                    : <>
                        {fmtNum(qty)} × {packWords(from.pack_label)} {otherPack ? `(${amount(qty, from)}) ` : ''}becomes {fmtNum(to)} × {packWords(q.pack_label)}
                        {otherPack ? ` (${amount(to, q)})` : ''}
                      </>}
                </span>
              )}
              {s && <span className="block text-[13px] text-muted-foreground">{deliveryHint(s, now)}</span>}
            </>
          )
          return (
            <div key={q.id} data-testid="switch-price"
              className={cn('rounded-xl border overflow-hidden', on && 'border-foreground')}>
              {canPick ? (
                // kit-ok: a supplier's whole price is one tap target that picks it
                <button type="button" onClick={() => onPick(q.id)} data-testid="switch-quote" aria-pressed={on}
                  className={cn('w-full text-left p-3 touch-manipulation min-h-[56px]', !on && 'hover:bg-muted')}>
                  {body}
                </button>
              ) : <div className="p-3">{body}</div>}
              {(canMark || q.out_of_stock_until > order.today) && (
                <StockControl quote={q} today={order.today} canMark={canMark} onChanged={onStockChanged} onDirty={on => setMarking(m => ({ ...m, [q.id]: on }))} className="px-3 pb-3" />
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

/** busy: the id of the item being added; error: why the last one wasn't. */
export function AddItemModal({ order, prices, busy, error, onClose, onAdd }) {
  const api = useApi()
  const [search, setSearch] = useState('')
  const [debounced, setDebounced] = useState('')
  const [scanError, setScanError] = useState(null)
  useEffect(() => { const t = setTimeout(() => setDebounced(search.trim()), 250); return () => clearTimeout(t) }, [search])
  const found = useQuery({
    queryKey: ['purchasing-catalog', order.venue_id, debounced],
    queryFn: () => api.get(`/purchasing/venues/${order.venue_id}/catalog?search=${encodeURIComponent(debounced)}`),
  })
  const near = useNearCodes(order.venue_id, null, debounced, found)
  const all = near.length ? near : found.data || []
  const have = new Set(order.items.map(i => i.item_id))
  const list = all.filter(i => !have.has(i.id))
  const already = debounced ? all.filter(i => have.has(i.id)) : []
  return (
    <Modal title="Add an item" onClose={onClose} dirty={false} testid="add-item">
      <div className="flex gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9')} value={search} onChange={e => setSearch(e.target.value)} placeholder="Find by name or code"
            aria-label="Find an item by name or code" autoFocus={!IS_TOUCH} />
        </div>
        {canScan() && (
          // In the Macaroonie Office app: the camera reads a barcode into the search (a supplier's code).
          <Btn data-testid="add-item-scan" className="h-12"
            onClick={async () => {
              setScanError(null)
              try { const code = await scanBarcode(); if (code) setSearch(code) } catch { setScanError(new Error("The camera didn't open. Type the code instead.")) }
            }}><ScanBarcode className="w-5 h-5" />Scan</Btn>
        )}
      </div>
      <ErrorNote error={error || scanError || found.error} />
      {found.isFetching && !found.data && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-label="Loading" />}
      {near.length > 0 && <NearNote typed={debounced} />}
      {list.length > 0 && (
        <div className="rounded-xl border divide-y overflow-hidden">
          {list.map(i => {
            // A supplier's code typed in exactly: that supplier's product.
            const q = i.quotes.find(x => x.id === (i.matched_quote_id || i.near_quote_id)) || i.quote
            return (
              // kit-ok: a whole row that adds the item
              <button key={i.id} type="button" onClick={() => onAdd(i, q)} disabled={!!busy} data-testid="add-item-result"
                className="w-full text-left px-3 py-2 min-h-[56px] hover:bg-muted touch-manipulation disabled:opacity-60 flex items-center gap-2">
                <span className="flex-1 min-w-0">
                  <span className="text-base font-semibold inline-flex flex-wrap items-center gap-2">{i.name} <StorageBadge storage={i.storage} /></span>
                  {q && (
                    <span className="block text-[13px] text-muted-foreground">
                      <CodeTag code={q.supplier_code} className="mr-1.5" />
                      {`${q.supplier_name}, ${packWords(q.pack_label)}${prices && q.price != null ? `, ${money(q.price)}` : ''}`}
                    </span>
                  )}
                  {q && <StockBadge quote={q} date={order.suppliers[q.supplier_id]?.next_delivery || order.today} className="mt-1" />}
                </span>
                {busy === i.id && <Loader2 className="w-4 h-4 animate-spin" />}
              </button>
            )
          })}
        </div>
      )}
      {already.length > 0 && <p className="text-sm text-muted-foreground flex items-start gap-1.5"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />Already on this order: {already.map(i => i.name).join(', ')}.</p>}
      {!found.isFetching && !found.error && !list.length && !already.length && <p className="text-sm text-muted-foreground">Nothing found. Try part of the name.</p>}
    </Modal>
  )
}
