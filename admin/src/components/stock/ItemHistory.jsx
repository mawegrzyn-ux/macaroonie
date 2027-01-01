// src/components/stock/ItemHistory.jsx
//
// One item at a venue (inventory phase 4a): what is on hand and how it got
// there (its last count, what moved it since, its par, where it is kept),
// then its ledger from loadStockMoves(), newest first: each delivery, approved
// count, adjustment, waste, transfer and day of sales (phase 5: with each
// channel's part) with the change it made and what was left after it
// (runningBalance() in shared/stock.js, worked out by the API), and with
// Costing view each move's value (a delivery's, its supplier's price, with
// purchasing prices as well: the API leaves it out otherwise). A count's
// change is what it found over what was expected. From a day, picked with the
// date button.
//
//   ItemHistory({ venueId, item, onClose })
//   API GET /api/stock/venues/:venueId/items/:itemId/moves?from=

import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, DateButton, Drawer, ErrorNote } from '@/components/kit'
import { HowItWorks, Spinner, pounds, qty, signedBase, when } from '@/components/stock/shared'
import { movedWords } from '@/components/stock/stockWords'

const KIND_TONE = { delivery: 'done', count: 'info', adjustment: 'due' }
// A day's sales (phase 5): how much came from each channel.
const CHANNEL_WORDS = { till: 'till', kiosk: 'kiosk', online: 'online', imported: 'other tills', gloriafood: 'GloriaFood', delivery: 'Deliveroo and Just Eat', remake: 'made again' }
const splitText = (channels, unit) => Object.entries(channels || {}).filter(([, v]) => Number(v)).map(([k, v]) => (CHANNEL_WORDS[k] || k) + ' ' + qty(v, unit)).join(', ')

function Fact({ label, children }) {
  return <div className="flex gap-3 py-1.5 text-sm"><dt className="w-28 shrink-0 text-muted-foreground">{label}</dt><dd className="flex-1 min-w-0">{children}</dd></div>
}

export default function ItemHistory({ venueId, item, onClose }) {
  const api = useApi()
  const [from, setFrom] = useState('')
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', venueId, 'moves', item.item_id, from],
    queryFn: () => api.get(`/stock/venues/${venueId}/items/${item.item_id}/moves` + (from ? '?from=' + from : '')),
  })
  const unit = item.base_unit
  const now = data ? data.on_hand?.on_hand : item.on_hand
  const moved = movedWords(item)
  return (
    <Drawer title={item.name} subtitle="On hand, and how it got there" onClose={onClose} dirty={false} wide>
      <div className="space-y-4" data-testid="stock-history">
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-3xl font-extrabold tabular-nums" data-testid="stock-history-on-hand">{now == null ? 'Not counted' : qty(now, unit)}</p>
          {item.low && <Chip tone="due">Below the usual amount</Chip>}
        </div>
        <dl className="rounded-xl border bg-background px-4 py-2">
          <Fact label="Last count">{item.counted_at ? qty(item.counted, unit) + ', ' + when(item.counted_at) : 'Never. On hand starts from its first count.'}</Fact>
          {item.counted_at && <Fact label="Since then">{moved.length ? moved.join(', ') : 'Nothing has moved it'}</Fact>}
          {item.par_base != null && <Fact label="Par">{qty(item.par_base, unit)}</Fact>}
          {item.areas?.length > 0 && <Fact label="Kept in">{item.areas.join(', ')}</Fact>}
          {item.value != null && <Fact label="Worth">{pounds(item.value)}</Fact>}
        </dl>
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-base font-extrabold flex-1">History</h3>
          <DateButton value={from} onChange={setFrom} label="History from" text={from ? undefined : 'From the start'} />
          {from && <Btn onClick={() => setFrom('')}>Show all</Btn>}
        </div>
        <ErrorNote error={error} />
        {isLoading ? <Spinner /> : data && (
          <div className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="stock-history-rows">
            {data.moves.map((m, n) => (
              <div key={n} className="px-4 py-3 text-sm flex gap-3" data-testid="stock-history-row" data-kind={m.kind}>
                <span className="flex-1 min-w-0 space-y-0.5">
                  <span className="flex flex-wrap items-center gap-2"><Chip tone={KIND_TONE[m.kind]}>{m.kind_label}</Chip><span className="text-muted-foreground">{when(m.at)}</span></span>
                  {(m.source?.label || m.by) && <span className="block">{[m.source?.label, m.by && 'by ' + m.by].filter(Boolean).join(', ')}</span>}
                  {m.kind === 'usage' && <span className="block text-[13px] text-muted-foreground" data-testid="stock-history-channels">{splitText(m.channels, unit)}</span>}
                </span>
                <span className="text-right tabular-nums">
                  <span className="block font-semibold" data-testid="stock-history-change">{m.sets ? 'Counted ' + qty(m.qty_base, unit) : signedBase(m.change, unit)}</span>
                  {m.sets && m.change != null && <span className={cn('block text-[13px]', m.change < 0 ? 'text-red-700' : 'text-muted-foreground')}>{m.change ? signedBase(m.change, unit) + ' on what was expected' : 'as expected'}</span>}
                  <span className="block text-[13px] text-muted-foreground">{m.balance == null ? 'before the first count' : qty(m.balance, unit) + ' left'}</span>
                  {m.value != null && <span className="block text-[13px]">{pounds(m.value)}</span>}
                </span>
              </div>
            ))}
            {!data.moves.length && <p className="p-4 text-sm text-muted-foreground">Nothing has moved {item.name} here{from ? ' since then' : ' yet'}.</p>}
          </div>
        )}
        {data?.showing && <p className="text-[13px] text-muted-foreground">The latest {data.showing} of {data.of} moves.</p>}
        {data?.note && <HowItWorks><p>{data.note}</p></HowItWorks>}
      </div>
    </Drawer>
  )
}
