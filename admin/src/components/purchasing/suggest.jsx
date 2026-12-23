// src/components/purchasing/suggest.jsx
//
// The order form's Suggest (inventory phase 9a, docs/INVENTORY.md 9): for
// one supplier and the delivery day picked, the stock area's forecast of what
// each line will use until the delivery after it, plus the group's buffer,
// less what is on hand and on its way in time, in packs up to the price's minimum (POST
// /api/purchasing/orders/:id/suggest; the rule is shared/forecast.js). The
// suggested quantities go on their lines marked, as Pepper's do, and are
// saved only when the person presses OK (or OK all) or changes them; what
// was suggested is kept on the server either way, every time, so the report
// Suggested orders can judge it against what was placed and received.
//
//   SuggestModal     the order's suppliers, each with when the order would
//                    arrive and what it has to last until, and its Suggest
//   SuggestMark      a line's mark while its suggestion waits: OK, and Why
//   SuggestWorking   a line's suggestion in a sentence, the working behind a tap
//   SUGGEST_CLASS    the marked line's look
//
// What was filled in and why is said once, over the lines (suggestWords() in
// orderWords.js); a line says only that it is a suggestion.
//
// It reads what is on hand, so it shows only with Stock view (the order's
// sees_stock), and only to someone who can change the order.

import { useState } from 'react'
import { AlertTriangle, Wand2, Check, ChevronDown, ChevronRight } from 'lucide-react'
import { Btn, ErrorNote, Modal } from '@/components/kit'
import { fmtDate, DeliveryDayPicker } from '@/components/purchasing/shared'
import { fmtNum, deliveryDateChoices, deliveryDayProblem, bankHolidayNote, orderDay } from '@shared/procurement.js'
import { deliveryAfter, suggestionPacks, SUGGEST_BASES } from '@shared/forecast.js'
import { packWords } from './deliveryWords'

export const SUGGEST_CLASS = 'border-sky-400 bg-sky-50 ring-1 ring-sky-300'

// A moment's day where the page is open ('YYYY-MM-DD').
const localDay = at => {
  const d = new Date(at)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

/**
 * The suppliers whose prices the order's lines are on, each with the day a
 * Suggest works out for (`arrives`): the day it was last suggested for, else
 * the delivery day the order already asks of it, when that is today or later,
 * else its next delivery there.
 */
export function orderSuppliers(order, quoteOf) {
  const m = new Map()
  for (const it of order?.items || []) {
    const q = quoteOf(it)
    if (!q || m.has(q.supplier_id)) continue
    const s = order.suppliers?.[q.supplier_id]
    if (!s) continue
    m.set(q.supplier_id, { ...s, arrives: orderDay({ suggested: order.suggested_for?.[q.supplier_id], asked: order.supplier_options?.[q.supplier_id]?.delivery_date, next: s.next_delivery }, order.today) })
  }
  return [...m.values()].sort((a, b) => a.name.localeCompare(b.name))
}

/**
 * Pick a supplier to suggest for, and the delivery day it is for (its next
 * ones as chips, or any day). busy: the supplier id being suggested for;
 * onSuggest(supplier, day) does the asking (the order form keeps the result).
 */
export function SuggestModal({ suppliers, now, busy, error, onSuggest, onClose }) {
  const [days, setDays] = useState({})
  return (
    <Modal title="Suggest how much to order" onClose={onClose} dirty={false} wide>
      <p className="text-sm text-muted-foreground">
        Enough to last until the delivery after this one: what sales should use, plus waste, transfers out and the buffer, less what is on hand
        and on its way. Items sales never used go up to the usual amount. Nothing is saved until you OK it.
      </p>
      {!suppliers.length && <p className="text-sm text-muted-foreground">No item here has a supplier&apos;s price yet.</p>}
      <div className="divide-y rounded-xl border" data-testid="suggest-suppliers">
        {suppliers.map(s => {
          const arrives = days[s.id] || s.arrives || s.next_delivery
          const after = deliveryAfter(s, arrives)
          // Nothing is refused here: ordering asks for the supplier's agreement. Said now, before the lines are checked.
          const problem = deliveryDayProblem(s, arrives, now, s.name)
          const warn = problem ? `${problem.message}. Pick another day, or agree it with them before you order` : bankHolidayNote(s, arrives, s.name)
          return (
            <div key={s.id} className="px-4 py-3 space-y-2">
              <p className="text-base font-semibold">{s.name}</p>
              <DeliveryDayPicker value={arrives} min={now.date} choices={deliveryDateChoices(s)} label={`Delivery day to suggest for, ${s.name}`}
                onChange={d => setDays(x => ({ ...x, [s.id]: d }))} />
              {warn && <p className="flex items-start gap-1.5 text-sm text-amber-900" data-testid="suggest-day-warning"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />{warn}.</p>}
              <div className="flex flex-wrap items-center gap-3">
                <Btn kind={suppliers.length === 1 ? 'main' : 'plain'} busy={busy === s.id} disabled={!!busy} onClick={() => onSuggest(s, arrives)} data-testid="suggest-supplier"><Wand2 className="w-4 h-4" />Suggest</Btn>
                <p className="text-sm text-muted-foreground flex-1 min-w-[12rem]" data-testid="suggest-until">To arrive {fmtDate(arrives)} and last until {fmtDate(after)}</p>
              </div>
            </div>
          )
        })}
      </div>
      <ErrorNote error={error} />
    </Modal>
  )
}

/** A line's suggestion waiting for the person: OK keeps it, Why opens its working. */
export function SuggestMark({ basis, onAccept, open, onWhy }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 text-[13px] font-medium text-sky-800" data-testid="suggest-mark">
      <span className="inline-flex items-center gap-1"><Wand2 className="w-3.5 h-3.5" />{basis === 'par' ? 'Suggested up to the usual amount' : 'Suggested'}</span>
      <Btn onClick={onAccept} data-testid="suggest-ok" className="h-12 border-sky-300 text-sky-800"><Check className="w-4 h-4" />OK</Btn>
      {onWhy && <Btn kind="quiet" onClick={onWhy} aria-expanded={!!open} className="h-12 text-sky-800" data-testid="suggest-why">Why</Btn>}
    </span>
  )
}

/**
 * A line's suggestion in a sentence (the working's summary), the steps
 * behind How it was worked out. kept: the one kept on the line (not waiting): with when it was
 * made, and Use when the line's quantity is another. quote: the price the
 * line is on now (quotes: the line's prices), so Use orders the amount
 * suggested in the line's own packs, whatever price it was worked out on
 * (suggestionPacks()).
 */
export function SuggestWorking({ s, kept = false, qty, quote = null, quotes = [], readOnly, onUse }) {
  const [open, setOpen] = useState(false)
  if (!s?.summary) return null
  const packs = suggestionPacks(s, quote, quotes)
  const otherPack = !!quote && !!s.quote_id && s.quote_id !== quote.id
  const differs = kept && packs != null && Number(qty) !== packs
  const Fold = open ? ChevronDown : ChevronRight
  return (
    <div className="text-sm rounded-lg bg-sky-50 text-sky-900 px-3 py-2 space-y-1" data-testid="suggest-working">
      <p>{kept && <>Suggested {fmtNum(s.qty)}{otherPack && s.pack_label ? ` × ${packWords(s.pack_label)}` : ''}{s.at ? ` on ${fmtDate(localDay(s.at))}` : ''}: </>}{packWords(s.summary)}</p>
      <div className="flex flex-wrap items-center gap-2">
        {differs && !readOnly && onUse && <Btn className="h-12 text-foreground" onClick={() => onUse(packs)} data-testid="suggest-use">Use {fmtNum(packs)}</Btn>}
        {s.words?.length > 0 && <Btn kind="quiet" className="h-12" onClick={() => setOpen(o => !o)} aria-expanded={open} data-testid="suggest-how"><Fold className="w-4 h-4" />How it was worked out</Btn>}
      </div>
      {open && (
        <ul className="list-disc pl-5 space-y-0.5" data-testid="suggest-steps">
          {s.words.map((w, i) => <li key={i}>{packWords(w)}</li>)}
        </ul>
      )}
      {open && s.basis && <p className="text-[13px]">{SUGGEST_BASES[s.basis]?.hint}</p>}
    </div>
  )
}
