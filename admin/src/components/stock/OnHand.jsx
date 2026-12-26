// src/components/stock/OnHand.jsx
//
// The Stock page's On hand tab, where it opens: what needs doing first (what
// is below zero, stock on its way here, a count half done or waiting for
// approval, what is below par: stockToDo() in stockWords.js), then each active item at the venue with
// what is on hand (the last approved count plus the deliveries, adjustments,
// waste, transfers and sales since: stockOnHand() in shared/stock.js, worked
// out by the API) and, with Costing view, its value. Tapping an item opens its
// history (ItemHistory), with the rest about it: its last count, what moved it
// since, its par and where it is kept. Sales are taken off by usage from sales
// up to its last run: How this is worked out says up to when.
//
//   OnHand({ venueId, openItem, onOpenItem, onGo })   onGo({ tab, count, transfer }): another tab
//   API GET /api/stock/venues/:id, /counts, /transfers

import { lazy, Suspense, useState } from 'react'
import { ArrowRight, Boxes, ChevronRight, ClipboardList } from 'lucide-react'
import { Btn, Chip, EmptyPage, ErrorNote, Note, Section, Segmented, errorText } from '@/components/kit'
import { FindBox, HowItWorks, Spinner, StockHead, matchItem, pounds, qty, useCounts, useStockList, useStockMeta, useTransfers } from '@/components/stock/shared'
import { onHandSays, stockToDo } from '@/components/stock/stockWords'

const ItemHistory = lazy(() => import('@/components/stock/ItemHistory'))

/** One item: its name, where it is kept, what is on hand. The whole row opens its history. */
function ItemRow({ i, values, onOpen }) {
  return (
    // kit-ok: a whole row that opens an item's history
    <button type="button" onClick={onOpen} data-testid="stock-row" data-item={i.name}
      className="w-full flex items-center gap-3 px-4 py-2 min-h-[60px] text-left hover:bg-muted touch-manipulation">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold">{i.name}</span>
        <span className="block text-[13px] text-muted-foreground truncate">{[i.areas?.join(', '), i.code].filter(Boolean).join(', ')}</span>
      </span>
      {i.on_hand < 0 && <Chip tone="late" testid="stock-below-zero">Below zero</Chip>}
      {i.low && <Chip tone="due" testid="stock-low">Below the usual {qty(i.par_base, i.base_unit)}</Chip>}
      <span className="w-24 text-right tabular-nums text-base font-semibold" data-testid="stock-on-hand-qty">
        {i.on_hand == null ? <span className="text-sm font-normal text-muted-foreground">Not counted</span> : qty(i.on_hand, i.base_unit)}
      </span>
      {values && <span className="w-20 text-right tabular-nums text-sm text-muted-foreground hidden sm:block">{i.value == null ? '' : pounds(i.value)}</span>}
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

/** What needs doing first, each with the button that does it. */
function ToDo({ rows, onGo, onShow }) {
  if (!rows.length) return null
  return (
    <Section title="To do first" bodyClass="p-0" testid="stock-to-do">
      <div className="divide-y">
        {rows.map(r => (
          <div key={r.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-[64px]" data-testid="stock-to-do-row" data-key={r.key.split(':')[0]}>
            <span className="flex-1 min-w-[12rem]">
              <span className="block text-sm font-semibold">{r.text}</span>
              {r.more && <span className="block text-[13px] text-muted-foreground">{r.more}</span>}
            </span>
            {r.late && <Chip tone="late">Late</Chip>}
            <Btn onClick={() => (r.show ? onShow(r.show) : onGo(r.go))}>{r.button}<ArrowRight className="w-4 h-4" /></Btn>
          </div>
        ))}
      </div>
    </Section>
  )
}

const FILTERS = { zero: i => i.on_hand < 0, low: i => i.low, never: i => i.on_hand == null }

export default function OnHand({ venueId, openItem, onOpenItem, onGo }) {
  const { data, isLoading, error } = useStockList(venueId)
  const { data: meta, error: noMeta } = useStockMeta(venueId)
  const { data: counts, error: noCounts } = useCounts(venueId)
  const { data: transfers, error: noTransfers } = useTransfers(venueId)
  const [search, setSearch] = useState('')
  const [only, setOnly] = useState('all')
  const unread = !meta && noMeta ? { what: 'The counts', why: noMeta } : !counts && noCounts ? { what: 'The counts', why: noCounts }
    : !transfers && noTransfers ? { what: 'The transfers', why: noTransfers } : null
  const items = data?.items || []
  const n = { zero: items.filter(FILTERS.zero).length, low: items.filter(FILTERS.low).length, never: items.filter(FILTERS.never).length }
  // The last one below zero or par was put right while only those were shown: everything again, never an empty list.
  const showing = n[only] ? only : 'all'
  const rows = items.filter(i => matchItem(i, search)).filter(i => showing === 'all' || FILTERS[showing](i))
  const values = !!data?.sees_values
  const opened = openItem ? items.find(i => i.item_id === openItem) : null
  const can = !!meta?.can_count
  const draft = counts?.find(c => c.status === 'draft')
  // The list comes by category: a heading where one starts, as long as there is more than one.
  const named = new Set(rows.map(i => i.category_name)).size > 1
  return (
    <div className="space-y-4" data-testid="stock-on-hand">
      <StockHead says={onHandSays(data)}>
        {can && counts && items.length > 0 && (
          <Btn kind="main" onClick={() => onGo({ tab: 'counts', count: draft?.id })} data-testid="stock-count-stock">
            <ClipboardList className="w-4 h-4" />{draft ? 'Carry on counting' : 'Count stock'}
          </Btn>
        )}
      </StockHead>
      <ErrorNote error={error} />
      {/* Without these, Count stock and part of what needs doing would just not be there. */}
      {!error && data && unread && <Note tone="late" testid="stock-part-missing">{unread.what} couldn&apos;t be read, so what needs doing may be missing here. {errorText(unread.why)}</Note>}
      {isLoading ? <Spinner /> : data && !items.length ? (
        <EmptyPage icon={Boxes} title="No items yet" text="Stock is kept for the items on the Items and prices page. Add what you buy there, then count it here." />
      ) : data && (
        <>
          <ToDo rows={stockToDo({ counts, transfers, items, can })} onGo={onGo} onShow={which => { setSearch(''); setOnly(which) }} />
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex-1 min-w-[16rem]"><FindBox value={search} onChange={setSearch} placeholder="Find an item by name, code or barcode" testid="stock-search" scanTestid="stock-scan" /></div>
            {(n.zero > 0 || n.low > 0 || n.never > 0) && (
              <Segmented value={showing} onChange={setOnly} label="Which items" testid="stock-which" options={[
                { value: 'all', label: 'All items' },
                ...(n.zero ? [{ value: 'zero', label: 'Below zero ' + n.zero }] : []),
                ...(n.low ? [{ value: 'low', label: 'Below the usual amount ' + n.low }] : []),
                ...(n.never ? [{ value: 'never', label: 'Not counted ' + n.never }] : []),
              ]} />
            )}
          </div>
          <div className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="stock-rows">
            {rows.map((i, at) => [
              named && i.category_name !== rows[at - 1]?.category_name && <h2 key={'h' + i.item_id} className="px-4 pt-3 pb-2 text-[13px] font-semibold text-muted-foreground bg-muted">{i.category_name || 'No category'}</h2>,
              <ItemRow key={i.item_id} i={i} values={values} onOpen={() => onOpenItem(i.item_id)} />,
            ])}
            {!rows.length && <p className="p-4 text-sm text-muted-foreground">No item matches. Try fewer letters.</p>}
          </div>
          {values && data.total_value != null && n.never < items.length && (
            <p className="text-sm text-right" data-testid="stock-total-value">Everything on hand is worth <strong className="tabular-nums">{pounds(data.total_value)}</strong></p>
          )}
          <HowItWorks testid="stock-note">
            <p>On hand is the last approved count, with every delivery, sale, waste entry, transfer, return and adjustment since. Tap an item to see each one.</p>
            {data.note && <p>{data.note}</p>}
            <p>The usual amount is the highest one an order list has for the item here.</p>
            {values && <p>The value is what is on hand at the average this venue paid for what it holds. An item with no price paid here yet has none, and is left out of the total.</p>}
          </HowItWorks>
        </>
      )}
      {opened && (
        <Suspense fallback={null}>
          <ItemHistory venueId={venueId} item={opened} onClose={() => onOpenItem(null)} />
        </Suspense>
      )}
    </div>
  )
}
