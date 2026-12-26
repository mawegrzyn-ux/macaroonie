// src/components/cashRecon/ReceiptItems.jsx
//
// The lines of a receipt under an expense's one-line description: what, how
// many when printed, the amount (cash_expenses.items). Pepper reads them off
// a receipt, a person can type or change them, and none is needed.
//
//   <ItemList items amount limit />     the lines, and what they come to when
//                                       that isn't what was paid
//   <ItemsField items onChange amount /> the same, to change; `parts` and
//                                       `onMove(i, id)` where a line can go to
//                                       another part of a split receipt
//
// What the lines come to is itemsState()'s to say (shared/cashExpenses.js). It
// is only said: it never holds a save.

import { useContext, useState } from 'react'
import { Pencil, Plus, X } from 'lucide-react'
import { cleanItems, itemsState } from '@shared/cashExpenses.js'
import { isAmount } from '@shared/amounts.js'
import { cn } from '@/lib/utils'
import { Btn, IconBtn, NumberBox, Pick } from '@/components/kit'
import { AmountInput, CashReadOnly, TextInput, fmt, parseNum } from './parts'

const count = n => n + (n === 1 ? ' item' : ' items')

/** What to say about the lines beside what was paid, or null when they agree. */
export function itemsWords({ amount, items }) {
  const s = itemsState({ amount, items })
  if (s.adds_up) return null
  const unread = s.unread ? (s.unread === 1 ? '1 item has' : s.unread + ' items have') + ' no amount. ' : ''
  if (s.unread === s.count) return unread.trim()
  if (!amount) return unread + 'The items come to ' + fmt(s.total) + '.'
  if (!s.off) return unread.trim()
  return unread + 'The items come to ' + fmt(s.total) + ', ' + fmt(Math.abs(s.off)) + (s.off > 0
    ? ' less than the ' + fmt(amount) + ' paid. VAT, service or an item that isn\'t listed can be the difference.'
    : ' more than the ' + fmt(amount) + ' paid. A discount can be the difference.')
}

export function ItemList({ items, amount, limit = 6, className }) {
  const [all, setAll] = useState(false)
  if (!items?.length) return null
  const cut = !all && items.length > limit + 1
  const words = itemsWords({ amount: parseNum(amount), items })
  return (
    <div className={cn('min-w-0', className)} data-testid="receipt-items">
      <ul className="text-sm divide-y divide-border/60">
        {(cut ? items.slice(0, limit) : items).map((i, n) => (
          <li key={n} className="flex items-baseline gap-3 py-1">
            <span className="flex-1 min-w-0 break-words">{i.qty != null && i.qty !== 1 && <span className="tabular-nums text-muted-foreground">{i.qty} × </span>}{i.what}</span>
            <span className={cn('shrink-0 tabular-nums', i.amount == null && 'text-muted-foreground')}>{i.amount == null ? 'no amount' : fmt(i.amount)}</span>
          </li>
        ))}
      </ul>
      {(cut || all) && <Btn kind="quiet" className="h-12 -ml-3" onClick={() => setAll(!all)}>{all ? 'Show fewer' : 'Show all ' + count(items.length)}</Btn>}
      {words && <p className="text-[13px] text-muted-foreground pt-1" data-testid="items-words">{words}</p>}
    </div>
  )
}

let made = 0
const rowOf = i => ({ key: ++made, what: i.what ?? '', qty: i.qty ?? null, amount: i.amount == null ? '' : Number(i.amount).toFixed(2) })
const itemOf = r => ({ what: r.what, qty: r.qty, amount: isAmount(r.amount) ? parseNum(r.amount) : null })
/** An expense's items, for a save: only when they were changed here, as the viewer may have changed them meanwhile. */
export const changedItems = (now, was) => (JSON.stringify(cleanItems(now)) === JSON.stringify(cleanItems(was)) ? {} : { items: cleanItems(now) })

const same = (a, b) => JSON.stringify(a.map(itemOf)) === JSON.stringify(b.map(rowOf).map(itemOf))

export function ItemsField({ items = [], onChange, amount, parts, onMove, open = false }) {
  const readOnly = useContext(CashReadOnly)
  const [editing, setEditing] = useState(open)
  const [rows, setRows] = useState(() => items.map(rowOf))
  // Filled from outside: another receipt was read, or a line came from another part.
  if (!same(rows, items)) setRows(items.map(rowOf))
  const put = next => { setRows(next); onChange(next.map(itemOf)) }
  const set = (key, patch) => put(rows.map(r => (r.key === key ? { ...r, ...patch } : r)))
  const add = () => { put([...rows, rowOf({})]); setEditing(true) }

  if (readOnly) return <ItemList items={items} amount={amount} />
  if (!editing) {
    return (
      <div role="group" aria-label="Items" className="space-y-1" data-testid="items-field">
        {rows.length > 0 && <p className="text-sm font-medium">{count(rows.length)}</p>}
        <ItemList items={cleanItems(items)} amount={amount} />
        <Btn className="h-12" onClick={rows.length ? () => setEditing(true) : add} data-testid="items-edit">
          {rows.length ? <><Pencil className="w-4 h-4" /> Change the items</> : <><Plus className="w-4 h-4" /> List the items</>}
        </Btn>
      </div>
    )
  }
  const words = itemsWords({ amount: parseNum(amount), items: cleanItems(rows.map(itemOf)) })
  return (
    <div role="group" aria-label="Items" className="space-y-2" data-testid="items-field">
      <p className="text-sm font-medium">Items <span className="font-normal text-muted-foreground">(money off goes in with a minus)</span></p>
      {rows.map((r, n) => (
        <div key={r.key} className="rounded-lg border p-2 space-y-2" data-testid="item-row">
          <div className="flex items-center gap-1">
            <TextInput value={r.what} onChange={v => set(r.key, { what: v })} label={'Item ' + (n + 1)} placeholder="What it was" className="flex-1 min-w-0" />
            <IconBtn icon={X} label={'Take item ' + (n + 1) + ' off'} onClick={() => put(rows.filter(x => x.key !== r.key))} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <NumberBox value={r.qty} onChange={v => set(r.key, { qty: v ?? null })} decimals={3} max={100000} ariaLabel={'How many of item ' + (n + 1)} placeholder="How many" className="h-12 w-28 text-base" />
            <AmountInput value={r.amount} onChange={v => set(r.key, { amount: v })} label={'What item ' + (n + 1) + ' cost'} className="w-32" />
            {parts?.length > 1 && (
              <Pick value={parts.find(p => p.here)?.id} onChange={id => onMove(n, id)} label={'The part item ' + (n + 1) + ' belongs to'} className="h-12"
                options={parts.map(p => ({ value: p.id, label: p.label }))} />
            )}
          </div>
        </div>
      ))}
      <div className="flex flex-wrap gap-2">
        <Btn className="h-12" onClick={add} data-testid="item-add"><Plus className="w-4 h-4" /> Add an item</Btn>
        {!open && <Btn kind="quiet" className="h-12" onClick={() => { put(cleanItems(rows.map(itemOf)).map(rowOf)); setEditing(false) }}>Done</Btn>}
      </div>
      {words && <p className="text-[13px] text-muted-foreground" role="status" data-testid="items-words">{words}</p>}
    </div>
  )
}
