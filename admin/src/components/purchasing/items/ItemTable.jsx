// src/components/purchasing/items/ItemTable.jsx
//
// The table of Items and prices: a row for each supplier an item can be bought
// from, the one ordered first on top, so prices are compared down a column
// (sellers() in itemWords.js). Tapping an item anywhere opens it, or ticks it
// while several are being chosen (`picked`, a Set).

import { CheckSquare, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Chip } from '@/components/kit'
import { CodeTag, money } from '@/components/purchasing/shared'
import { StockBadge } from '@/components/purchasing/stock'
import { nowAt } from '@shared/procurement.js'
import { itemLine, packWords, perWords, sellers } from '@/components/purchasing/itemWords'

const TH = 'px-3 py-2 font-semibold'

export function ItemTable({ rows, onOpen, picked = null }) {
  const today = nowAt().date
  return (
    <div className="rounded-xl border bg-background overflow-x-auto">
      <table className="w-full min-w-[720px] text-sm" data-testid="inv-table">
        <thead className="bg-muted text-[13px] text-muted-foreground text-left">
          <tr>
            <th className={cn(TH, 'pl-4 w-[30%]')}>Item</th>
            <th className={TH}>Supplier</th>
            <th className={TH}>Pack</th>
            <th className={cn(TH, 'text-right')}>Price</th>
            <th className={cn(TH, 'text-right pr-4')}>Per kg, litre or each</th>
          </tr>
        </thead>
        {rows.map(i => <ItemRows key={i.id} i={i} today={today} onOpen={onOpen} picked={picked} />)}
      </table>
    </div>
  )
}

function ItemRows({ i, today, onOpen, picked }) {
  const s = sellers(i)
  const prices = s.rows.slice(0, s.live.length)
  const on = !!picked?.has(i.id)
  const Box = on ? CheckSquare : Square
  return (
    <tbody onClick={() => onOpen(i.id)} data-testid="inv-row" data-id={i.id}
      className={cn('border-t cursor-pointer touch-manipulation', on ? 'bg-accent' : 'hover:bg-muted')}>
      {(prices.length ? prices : [null]).map((q, n) => (
        <tr key={q?.id || 'none'} className={cn('align-top', n > 0 && 'text-muted-foreground')}>
          {n === 0 && (
            <td rowSpan={prices.length || 1} className="pl-4 pr-3 py-1">
              {/* kit-ok: the whole item is one tap target; this is what the keyboard and a screen reader reach */}
              <button type="button" {...(picked ? { role: 'checkbox', 'aria-checked': on } : {})}
                className="w-full min-h-[48px] flex items-center gap-3 text-left touch-manipulation rounded-lg">
                {picked && <Box className={cn('w-5 h-5 shrink-0', !on && 'text-muted-foreground')} aria-hidden="true" />}
                <span className="min-w-0">
                  <span className="block font-semibold break-words">{i.name}</span>
                  <span className="block text-[13px] text-muted-foreground">{itemLine(i)}</span>
                </span>
                {!i.is_active && <Chip>Switched off</Chip>}
              </button>
            </td>
          )}
          {q ? (
            <>
              <td className="px-3 py-2.5">
                <span className={cn('block', n === 0 && 'font-medium')}>{q.supplier_name}</span>
                <CodeTag code={q.supplier_code} />
                <StockBadge quote={q} date={today} className="mt-1" />
              </td>
              <td className="px-3 py-2.5"><span className="whitespace-nowrap">{packWords(q)}</span>{q.product_name && <span className="block text-[13px] text-muted-foreground">{q.product_name}</span>}</td>
              <td className={cn('px-3 py-2.5 text-right tabular-nums whitespace-nowrap', n === 0 && 'font-semibold')}>{money(q.price)}</td>
              <td className="px-3 py-2.5 pr-4 text-right tabular-nums whitespace-nowrap">
                {q === s.cheapest && <Chip tone={s.cheaper ? 'due' : 'done'} className="mr-2">Cheapest</Chip>}
                {perWords(q.price, q.pack_base_qty, i.base_unit)}
              </td>
            </>
          ) : (
            <td colSpan={4} className="px-3 py-2.5"><Chip tone="due">No price yet</Chip></td>
          )}
        </tr>
      ))}
    </tbody>
  )
}
