// src/components/purchasing/items/Sellers.jsx
//
// An open item's Prices: who sells it, the one you order first on top and the
// cheapest marked (sellers() in itemWords.js), each with New price and, behind
// More, its pack and details, what each venue pays, its history, its allergens
// and whether it is out of stock. Which one is ordered: the group's choice (Order
// this one, PUT /inventory/items/:id/preferred with no venue), else the cheapest;
// a venue can have a choice of its own (VenueChoices).

import { lazy, Suspense, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronDown, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Pick, SaveRow, Section } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { CodeTag, money } from '@/components/purchasing/shared'
import { StockControl } from '@/components/purchasing/stock'
import { HistoryModal, NewPriceModal, PriceModal, VenuePricesModal } from '@/components/purchasing/items/PriceWindows'
import { useEdits } from '@/components/purchasing/items/parts'
import { chooseQuote, formatBase, nowAt, outOfStock } from '@shared/procurement.js'
import { productWords, quoteAllergens } from '@shared/allergenCheck.js'
import { orderedWords, packWords, perWords, quoteRules, sellers } from '@/components/purchasing/itemWords'

const QuoteAllergensModal = lazy(() => import('@/components/purchasing/allergens').then(m => ({ default: m.QuoteAllergensModal })))

/** A supplier price's allergens in a line, in the allergen check's own words (productWords()): unknown until checked. */
function QuoteAllergenLine({ q }) {
  const a = quoteAllergens(q)
  if (!a.known) return <p className="text-[13px] text-amber-800" data-testid="quote-allergens-unknown">Allergens not known yet</p>
  return <p className="text-[13px]" data-testid="quote-allergens-line">{productWords(a)}</p>
}

export function Sellers({ item, venues, canEdit, canMark, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const [win, setWin] = useState(null)      // { what: 'new' | 'price' | 'edit' | 'venues' | 'history' | 'allergens', q }
  const [saved, setSaved] = useState(null)  // the price just changed: says Saved until the next change
  const pickedAt = useRef(0)
  const today = nowAt().date
  const s = sellers(item)
  const done = (row, quoteId) => { setSaved(quoteId || null); onSaved(row) }
  const choose = useMutation({
    mutationFn: quote_id => api.put(`/inventory/items/${item.id}/preferred`, { venue_id: null, quote_id }),
    onSuccess: row => done(row),
  })
  const del = useMutation({ mutationFn: id => api.delete(`/inventory/quotes/${id}`), onSuccess: row => done(row) })
  // The one picked goes to the top and the others move: a second tap on what slid under the finger does nothing.
  const pickOne = id => {
    if (choose.isPending || !answersNow(pickedAt.current, Date.now())) return
    pickedAt.current = Date.now()
    choose.mutate(id)
  }
  const close = () => setWin(null)
  return (
    <>
      {!item.quotes.length ? (
        <EmptyPage title="Nobody sells it yet" text="Add who you buy it from, the pack it comes in and what a pack costs. Then it can be ordered.">
          {canEdit && <Btn kind="main" onClick={() => setWin({ what: 'new' })} data-testid="price-add"><Plus className="w-4 h-4" />Add a price</Btn>}
        </EmptyPage>
      ) : (
        <Section title="Who sells it" bodyClass="p-0 space-y-0"
          actions={canEdit && <Btn onClick={() => setWin({ what: 'new' })} data-testid="price-add"><Plus className="w-4 h-4" />Add a price</Btn>}>
          <div className="divide-y">
            {s.rows.map(q => (
              <SellerRow key={q.id} q={q} item={item} s={s} canEdit={canEdit} canMark={canMark} today={today} justSaved={saved === q.id}
                choosing={choose.isPending} onPick={() => pickOne(q.id)} onOpen={what => { setSaved(null); setWin({ what, q }) }}
                deleting={del.isPending && del.variables === q.id} deleteError={del.variables === q.id ? del.error : null} onDelete={() => del.mutate(q.id)}
                onStock={() => { qc.invalidateQueries({ queryKey: ['inv-item', item.id] }); onSaved(null) }} />
            ))}
          </div>
          {(s.live.length > 1 || s.how === 'default' || choose.error) && (
            <div className="border-t px-4 py-3 flex flex-wrap items-center gap-3">
              <p className="text-sm flex-1 min-w-[14rem]" data-testid="ordered-words">{orderedWords(s, item.base_unit, canEdit)}</p>
              {canEdit && s.how === 'default' && <Btn onClick={() => pickOne(null)} disabled={choose.isPending} data-testid="order-cheapest">Go back to the cheapest</Btn>}
              {choose.error && <div className="basis-full"><ErrorNote error={choose.error} /></div>}
            </div>
          )}
        </Section>
      )}
      <VenueChoices item={item} live={s.live} venues={venues} canEdit={canEdit} onSaved={onSaved} />

      {win?.what === 'price' && <NewPriceModal item={item} quote={win.q} onClose={close} onSaved={done} />}
      {(win?.what === 'new' || win?.what === 'edit') && <PriceModal item={item} quote={win.q || null} onClose={close} onSaved={done} />}
      {win?.what === 'venues' && <VenuePricesModal item={item} quote={win.q} venues={venues} canEdit={canEdit} onClose={close} onSaved={done} />}
      {win?.what === 'history' && <HistoryModal item={item} quote={win.q} onClose={close} />}
      {win?.what === 'allergens' && (
        <Suspense fallback={null}>
          <QuoteAllergensModal item={item} quote={win.q} canEdit={canEdit} onClose={close} onSaved={row => done(row, win.q.id)} />
        </Suspense>
      )}
    </>
  )
}

function SellerRow({ q, item, s, canEdit, canMark, today, justSaved, choosing, onPick, onOpen, deleting, deleteError, onDelete, onStock }) {
  const [more, setMore] = useState(false)
  const mine = q === s.pick, live = s.live.includes(q)
  const own = Object.keys(q.venue_prices || {}).length
  return (
    <div className="px-4 py-3 space-y-2" data-testid="seller" data-supplier={q.supplier_name}>
      <div className="flex items-start gap-3">
        <div className="flex-1 min-w-0 space-y-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-base font-semibold">{q.supplier_name}</span>
            {mine && <Chip tone="done">You order this one</Chip>}
            {q === s.cheapest && <Chip tone={mine ? 'done' : 'due'}>Cheapest</Chip>}
            {!q.is_active && <Chip>Switched off</Chip>}
            {q.supplier_active === false && <Chip>Supplier switched off</Chip>}
          </p>
          {q.product_name && <p className="text-sm font-medium">{q.product_name}</p>}
          <p className="text-sm">{packWords(q)}{q.pack_count > 1 && <span className="text-muted-foreground">, {formatBase(q.pack_base_qty, item.base_unit)} in all</span>} <CodeTag code={q.supplier_code} className="ml-1" /></p>
          <p className="text-[13px] text-muted-foreground">{quoteRules(q)}</p>
          <QuoteAllergenLine q={q} />
        </div>
        <div className="text-right shrink-0 tabular-nums">
          <p className="text-lg font-extrabold">{money(q.price)}</p>
          <p className="text-[13px] text-muted-foreground">{perWords(q.price, q.pack_base_qty, item.base_unit)}</p>
          {justSaved && <p className="text-sm font-medium text-emerald-700" role="status">Saved</p>}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {canEdit && <Btn onClick={() => onOpen('price')} data-testid="price-new">New price</Btn>}
        {canEdit && live && item.preferred?.default !== q.id && <Btn onClick={onPick} disabled={choosing} data-testid="price-pick">Always order this one</Btn>}
        <Btn kind="quiet" aria-expanded={more} onClick={() => setMore(!more)} data-testid="price-more">
          More<ChevronDown className={cn('w-4 h-4 transition-transform', more && 'rotate-180')} />
        </Btn>
      </div>
      {more && (
        <div className="flex flex-wrap items-center gap-2">
          {canEdit && <Btn onClick={() => onOpen('edit')} data-testid="price-edit">Pack and details</Btn>}
          <Btn onClick={() => onOpen('venues')} data-testid="price-venues">Venue prices{own ? ' (' + own + ')' : ''}</Btn>
          <Btn onClick={() => onOpen('history')} data-testid="price-history">Price history</Btn>
          <Btn onClick={() => onOpen('allergens')} data-testid="quote-allergens-open">Allergens</Btn>
          {canEdit && <span className="ml-auto"><ConfirmDelete label={'Delete the price from ' + q.supplier_name} confirmLabel="Yes, delete it" message="Its history goes with it." onConfirm={onDelete} disabled={deleting} /></span>}
        </div>
      )}
      {live && (more || outOfStock(q, today)) && <StockControl quote={q} today={today} canMark={canMark} onChanged={onStock} />}
      <ErrorNote error={deleteError} />
    </div>
  )
}

/** A venue that orders from somebody else than the rest. Shown when there is a choice to make, or one was made. */
function VenueChoices({ item, live, venues, canEdit, onSaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const stored = Object.fromEntries(venues.map(v => [v.id, item.preferred.venues?.[v.id] || '']))
  const { f, changed, dirty, set, settle } = useEdits(stored)
  const save = useMutation({
    mutationFn: async sent => {
      let last
      for (const [venue_id, quote_id] of Object.entries(sent)) {
        last = await api.put(`/inventory/items/${item.id}/preferred`, { venue_id, quote_id: quote_id || null })
      }
      return last
    },
    onSuccess: (row, sent) => { if (row) onSaved(row); settle(sent) },
    // The venues before the one that failed are saved: show them so.
    onError: () => qc.invalidateQueries({ queryKey: ['inv-item', item.id] }),
  })
  if (!(venues.length > 1 && live.length > 1) && !venues.some(v => stored[v.id])) return null
  const words = (q, venueId) => q.supplier_name + ', ' + packWords(q) + ', ' + money(q.venue_prices?.[venueId] ?? q.price)
  return (
    <Section title="Which one each venue orders" hint="Only for a venue that buys it somewhere else than the rest.">
      <div className="space-y-2">
        {venues.map(v => {
          const usual = chooseQuote(live, v.id, { default: item.preferred.default, venues: {} })
          return (
            <div key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="w-40 shrink-0 text-sm font-medium break-words">{v.name}</span>
              <Pick value={f[v.id]} disabled={!canEdit} onChange={x => set(v.id, x)} label={'What ' + v.name + ' orders'} className="flex-1 min-w-[16rem]" data-testid="venue-choice"
                options={[
                  { value: '', label: usual ? (usual.how === 'default' ? 'As the rest: ' : 'The cheapest: ') + words(usual.quote, v.id) : 'As the rest' },
                  ...live.map(q => ({ value: q.id, label: words(q, v.id) })),
                ]} />
            </div>
          )
        })}
      </div>
      {canEdit && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(Object.fromEntries(changed.map(k => [k, f[k]])))} testid="venue-choices-save" />}
    </Section>
  )
}
