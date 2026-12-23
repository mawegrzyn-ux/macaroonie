// src/components/purchasing/items/PriceWindows.jsx
//
// The windows an item's supplier price opens, from Sellers.jsx:
//   NewPriceModal     only a new price for the same pack: the job done most
//   PriceModal        a supplier's price whole: who, the pack, their code, VAT,
//                     minimum and steps (POST /inventory/items/:id/quotes, PATCH
//                     /inventory/quotes/:id)
//   VenuePricesModal  what one venue pays when it differs (PUT .../venue-prices)
//   HistoryModal      every change of the price
// A pack is so many base units (packBaseQty()), so an item's prices compare per
// kg, litre or each. Prices are before VAT. A window closes itself from mutate()'s
// own onSuccess: an answer that comes after it was closed closes nothing else.

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ErrorNote, Field, Modal, NumberBox, Pick, Segmented, inputCls } from '@/components/kit'
import { money, useSuppliers } from '@/components/purchasing/shared'
import { Spinner } from '@/components/purchasing/items/parts'
import { UNITS, formatBase, fmtNum, packBaseQty, packParts, unitsForBase } from '@shared/procurement.js'
import { barcodeProblem } from '@shared/catalogue.js'
import { historyWho, packWords, perWords, priceMove } from '@/components/purchasing/itemWords'

const PACK_NAMES = ['Case', 'Box', 'Bag', 'Tray', 'Tub', 'Bottle', 'Tin', 'Jar', 'Pack', 'Crate', 'Sack', 'Each']
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function NewPriceModal({ item, quote, onClose, onSaved }) {
  const api = useApi()
  const [price, setPrice] = useState(null)
  const save = useMutation({
    mutationFn: () => api.patch(`/inventory/quotes/${quote.id}`, { price }),
    onSuccess: saved => onSaved(saved, quote.id),
  })
  const own = Object.keys(quote.venue_prices || {}).length
  const pack = packParts(quote).name.toLowerCase()
  const ready = price != null && price !== Number(quote.price)
  const go = () => { if (ready && !save.isPending) save.mutate(undefined, { onSuccess: onClose }) }
  return (
    <Modal title={'New price for ' + item.name} onClose={onClose} dirty={price != null} testid="new-price"
      footer={<>
        <Btn kind="main" disabled={!ready} busy={save.isPending} onClick={go} data-testid="new-price-save">Save the price</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm">
        {quote.supplier_name}, {packWords(quote)}. Now <strong className="tabular-nums">{money(quote.price)}</strong>, {perWords(quote.price, quote.pack_base_qty, item.base_unit)}.
      </p>
      <div onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go() } }}>
        <Field label={'What one ' + pack + ' costs now, before VAT (£)'}
          hint={price != null ? perWords(price, quote.pack_base_qty, item.base_unit) + '. ' + priceMove(quote.price, price) : 'For the same pack. A new pack size goes under More, Pack and details.'}>
          <NumberBox value={price} onChange={setPrice} decimals={4} placeholder={Number(quote.price).toFixed(2)} className="w-36 text-lg font-semibold" />
        </Field>
      </div>
      {own > 0 && <p className="text-sm text-muted-foreground">{own === 1 ? 'One venue has its own price and keeps it.' : own + ' venues have their own price and keep it.'}</p>}
      <ErrorNote error={save.error} />
    </Modal>
  )
}

export function PriceModal({ item, quote, onClose, onSaved }) {
  const api = useApi()
  const { data: suppliers, error: suppliersError } = useSuppliers()
  const units = unitsForBase(item.base_unit)
  const [first] = useState(() => quote ? {
    supplier_id: quote.supplier_id, supplier_code: quote.supplier_code || '', barcode: quote.barcode || '', product_name: quote.product_name || '', pack_name: quote.pack_name || 'pack',
    pack_count: quote.pack_count, pack_qty: quote.pack_qty, pack_unit: quote.pack_unit, price: quote.price,
    vat_rate: quote.vat_rate, min_qty: quote.min_qty, order_multiple: quote.order_multiple, notes: quote.notes || '',
    is_active: quote.is_active,
  } : {
    supplier_id: '', supplier_code: '', barcode: '', product_name: '', pack_name: 'Case', pack_count: 1,
    pack_qty: null, pack_unit: units.includes('kg') ? 'kg' : units.includes('l') ? 'l' : units[0], price: null,
    vat_rate: 0, min_qty: null, order_multiple: null, notes: '', is_active: true,
  })
  const [f, setF] = useState(first)
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  // With one supplier there is nothing to pick.
  const inUse = (suppliers || []).filter(s => s.is_active)
  const supplierId = f.supplier_id || (!quote && inUse.length === 1 ? inUse[0].id : '')
  const supplier = suppliers?.find(s => s.id === supplierId)
  const pbq = packBaseQty({ pack_count: f.pack_count || 1, pack_qty: f.pack_qty, pack_unit: f.pack_unit }, item.base_unit)
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, supplier_id: supplierId, pack_count: f.pack_count || 1, vat_rate: f.vat_rate ?? 0 }
      return quote ? api.patch(`/inventory/quotes/${quote.id}`, body) : api.post(`/inventory/items/${item.id}/quotes`, body)
    },
    onSuccess: saved => onSaved(saved, quote?.id),
  })
  const barcodeWrong = f.barcode?.trim() ? barcodeProblem(f.barcode) : null
  const pack = (f.pack_name || 'pack').trim().toLowerCase()
  const missing = !supplierId ? 'Pick the supplier.' : !pbq ? 'Say how big the pack is.' : f.price == null ? 'Put in the price.' : barcodeWrong ? 'The barcode isn\'t right.' : null
  const dirty = !same(f, first)
  const vats = [...new Set([0, 5, 20, Number(f.vat_rate ?? 0)])].sort((a, b) => a - b)
  const none = suppliers && !suppliers.length
  return (
    <Modal title={quote ? quote.supplier_name + ', ' + item.name : 'Who sells ' + item.name + '?'} onClose={onClose} dirty={dirty} testid="price-window"
      footer={none ? null : <>
        <Btn kind="main" disabled={!!missing || (quote && !dirty)} busy={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })} data-testid="price-save">{quote ? 'Save changes' : 'Add the price'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {dirty && missing && <span className="self-center text-sm text-amber-800">{missing}</span>}
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <ErrorNote error={suppliersError} />
      {none ? (
        <p className="text-sm">No suppliers yet. <Link className="font-medium underline" to="/suppliers?supplier=new">Add a supplier</Link> first.</p>
      ) : !suppliers ? !suppliersError && <Spinner /> : (
        <>
          <Field label="Supplier">
            <Pick value={supplierId} onChange={v => set('supplier_id', v)} className="w-full" data-testid="price-supplier"
              options={[{ value: '', label: 'Pick one' }, ...suppliers.map(s => ({ value: s.id, label: s.name + (s.is_active ? '' : ' (switched off)') }))]} />
          </Field>
          <Field label="The pack they sell" group hint="What you order one of, how many are in it, and how big each one is.">
            <div className="flex flex-wrap gap-2 items-center">
              <input className={cn(inputCls, 'w-32')} list="pack-names" value={f.pack_name} onChange={e => set('pack_name', e.target.value)} aria-label="Pack name" />
              <span className="text-sm text-muted-foreground">of</span>
              <NumberBox value={f.pack_count} onChange={v => set('pack_count', v)} decimals={3} ariaLabel="How many in the pack" className="w-16" />
              <span className="text-sm text-muted-foreground">×</span>
              <NumberBox value={f.pack_qty} onChange={v => set('pack_qty', v)} decimals={3} ariaLabel="Size of each" placeholder="Size" className="w-24" />
              <Pick value={f.pack_unit} onChange={v => set('pack_unit', v)} label="Unit" options={units.map(u => ({ value: u, label: UNITS[u].label }))} />
            </div>
            <datalist id="pack-names">{PACK_NAMES.map(n => <option key={n} value={n} />)}</datalist>
          </Field>
          <Field label={'What one ' + pack + ' costs, before VAT (£)'}>
            <NumberBox value={f.price} onChange={v => set('price', v)} decimals={4} className="w-36" />
          </Field>
          {pbq && (
            <p className="text-sm" data-testid="price-comes-to">
              One {pack} is <strong>{formatBase(pbq, item.base_unit)}</strong>{f.price != null && <>, so <strong>{perWords(f.price, pbq, item.base_unit)}</strong></>}.
            </p>
          )}
          <Field label="VAT" group>
            <Segmented value={String(Number(f.vat_rate ?? 0))} onChange={v => set('vat_rate', Number(v))} label="VAT" options={vats.map(v => ({ value: String(v), label: v ? fmtNum(v) + '%' : 'None' }))} />
          </Field>
          <p className="pt-2 text-sm font-semibold">Good to have</p>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Their product code" hint="Finds it by code, and updates its price from a file.">
              <input className={inputCls} value={f.supplier_code} onChange={e => set('supplier_code', e.target.value)} />
            </Field>
            <Field label="Barcode" error={barcodeWrong} hint={barcodeWrong ? null : 'The number under the bars.'}>
              <input className={inputCls} inputMode="numeric" value={f.barcode} onChange={e => set('barcode', e.target.value)} />
            </Field>
          </div>
          <Field label="What they call it" hint={'If it isn\'t just "' + item.name + '": a brand, for example. It goes on ' + (supplier ? supplier.name + '\'s' : 'their') + ' copy of the order.'}>
            <input className={inputCls} value={f.product_name} onChange={e => set('product_name', e.target.value)} placeholder={item.name} maxLength={200} />
          </Field>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Minimum order (packs)"><NumberBox value={f.min_qty} onChange={v => set('min_qty', v || null)} decimals={3} /></Field>
            <Field label="Ordered in steps of (packs)" hint="0.5 for half cases."><NumberBox value={f.order_multiple} onChange={v => set('order_multiple', v || null)} decimals={3} /></Field>
          </div>
          <Field label="Notes"><input className={inputCls} value={f.notes} onChange={e => set('notes', e.target.value)} /></Field>
          {quote && <Check checked={f.is_active} onChange={v => set('is_active', v)} label="Can be ordered" hint="Off: nobody orders at this price. It keeps its history." />}
        </>
      )}
    </Modal>
  )
}

export function VenuePricesModal({ item, quote, venues, canEdit, onClose, onSaved }) {
  const api = useApi()
  const [first] = useState(() => Object.fromEntries(venues.map(v => [v.id, quote.venue_prices?.[v.id] ?? null])))
  const [prices, setPrices] = useState(first)
  const save = useMutation({
    mutationFn: () => api.put(`/inventory/quotes/${quote.id}/venue-prices`, {
      prices: venues.map(v => ({ venue_id: v.id, price: prices[v.id] })),
    }),
    onSuccess: saved => onSaved(saved, quote.id),
  })
  const dirty = !same(first, prices)
  return (
    <Modal title={'What each venue pays ' + quote.supplier_name} onClose={onClose} dirty={canEdit && dirty}
      footer={canEdit && <>
        <Btn kind="main" disabled={!dirty} busy={save.isPending} onClick={() => save.mutate(undefined, { onSuccess: onClose })}>Save changes</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}
      </>}>
      <p className="text-sm">
        {item.name}, {packWords(quote)}. Everyone pays <strong className="tabular-nums">{money(quote.price)}</strong> unless a venue has its own price here.
      </p>
      <div className="divide-y rounded-xl border">
        {venues.map(v => (
          <div key={v.id} className="flex items-center gap-3 px-4 py-2 min-h-[56px]">
            <span className="flex-1 min-w-0 text-sm font-medium break-words">{v.name}</span>
            <span className="text-[13px] text-muted-foreground text-right tabular-nums">
              {prices[v.id] != null ? perWords(prices[v.id], quote.pack_base_qty, item.base_unit) : !canEdit && 'The same'}
            </span>
            {canEdit ? (
              <NumberBox value={prices[v.id]} onChange={n => setPrices(p => ({ ...p, [v.id]: n }))} decimals={4} placeholder={Number(quote.price).toFixed(2)}
                className="w-28" ariaLabel={'Price at ' + v.name + ' (£)'} />
            ) : prices[v.id] != null && <span className="text-sm font-semibold tabular-nums">{money(prices[v.id])}</span>}
          </div>
        ))}
      </div>
      {canEdit && <p className="text-[13px] text-muted-foreground">An empty box pays what everyone pays.</p>}
    </Modal>
  )
}

export function HistoryModal({ item, quote, onClose }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['quote-history', quote.id], queryFn: () => api.get(`/inventory/quotes/${quote.id}/history`) })
  return (
    <Modal title={'Prices from ' + quote.supplier_name} onClose={onClose} dirty={false}>
      <p className="text-sm">{item.name}, {packWords(quote)}. The newest first.</p>
      <ErrorNote error={error} />
      {isLoading && <Spinner />}
      {data && !data.length && <p className="text-sm">No changes yet.</p>}
      {data?.length > 0 && (
        <div className="divide-y rounded-xl border">
          {data.map(h => (
            <div key={h.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
              <span className="w-28 shrink-0 text-muted-foreground tabular-nums">{new Date(h.changed_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}</span>
              <span className="flex-1 min-w-0">{historyWho(h)}</span>
              {/* The pack the price was for (kept since 27 Nov 2026, migration 315; a pack change is a row of its own). */}
              {h.pack_base_qty != null && <span className="text-[13px] text-muted-foreground tabular-nums">for {formatBase(h.pack_base_qty, item.base_unit)}</span>}
              <span className="w-20 text-right font-semibold tabular-nums">{h.price == null ? 'Taken off' : money(h.price)}</span>
            </div>
          ))}
        </div>
      )}
    </Modal>
  )
}
