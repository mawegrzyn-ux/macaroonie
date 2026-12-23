// src/components/bookings/DepositBands.jsx
//
// The deposit's bands by party size and by sitting (Booking rules, Deposit;
// bookings.deposit-bands, migration 390). Checked from the top: the first
// band that fits the party (and the booking's time, when it names times)
// sets what is asked; a party no band fits is asked the rule's own amount.
// Drag the grip to reorder (design rule 3). The page's Save sends the whole
// list with the rule (rule 13); nothing here saves.
//
// "Try it" works the amount out with shared/deposits.js depositPlan(), the
// same rule the API books with (rule 12).

import { useState } from 'react'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { restrictToVerticalAxis, restrictToParentElement } from '@dnd-kit/modifiers'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Plus, Trash2 } from 'lucide-react'
import { depositPlan, bandProblems, bandText, money, MAX_BANDS } from '@shared/deposits.js'

let seq = 0
/** A band as the form holds it: text in the boxes, a key for the list. */
export function bandForm(b = {}) {
  return {
    key: 'band' + (++seq),
    min_covers: b.min_covers != null ? String(b.min_covers) : '1',
    max_covers: b.max_covers != null ? String(b.max_covers) : '',
    from_time: b.from_time ? String(b.from_time).slice(0, 5) : '',
    until_time: b.until_time ? String(b.until_time).slice(0, 5) : '',
    type: b.type || 'per_cover',
    amount: b.amount != null ? String(b.amount) : '',
  }
}

/** The form's bands as the API takes them (numbers, null for empty). */
export function bandsToSend(bands) {
  return bands.map(b => ({
    min_covers: Number(b.min_covers),
    max_covers: b.max_covers === '' ? null : Number(b.max_covers),
    from_time: b.from_time || null,
    until_time: b.until_time || null,
    type: b.type,
    amount: b.type === 'none' || b.amount === '' ? null : Number(String(b.amount).replace(',', '.')),
  }))
}

const box = 'w-full border rounded-md px-2 py-2 text-sm min-h-[48px] touch-manipulation bg-background'

function Band({ band, index, problems, onChange, onRemove, currency }) {
  const s = useSortable({ id: band.key })
  const [sure, setSure] = useState(false)
  const set = field => e => onChange({ ...band, [field]: e.target.value })
  const err = field => problems.find(p => p.field === field)?.message
  return (
    <div
      ref={s.setNodeRef}
      style={{ transform: CSS.Transform.toString(s.transform), transition: s.transition }}
      className={'border rounded-lg bg-background p-2 ' + (s.isDragging ? 'relative z-10 shadow-lg opacity-90' : '')}
      data-testid="deposit-band"
    >
      <div className="flex items-start gap-1">
        <button
          type="button"
          ref={s.setActivatorNodeRef}
          {...s.attributes}
          {...s.listeners}
          aria-label={'Move band ' + (index + 1)}
          className="w-10 min-h-[48px] flex items-center justify-center shrink-0 cursor-grab active:cursor-grabbing touch-none text-muted-foreground"
        >
          <GripVertical className="w-4 h-4" />
        </button>
        <div className="flex-1 grid grid-cols-2 sm:grid-cols-6 gap-2">
          <label className="text-xs text-muted-foreground">Guests from
            <input type="number" inputMode="numeric" min="1" value={band.min_covers} onChange={set('min_covers')} className={box} data-testid="band-min" />
          </label>
          <label className="text-xs text-muted-foreground">to (empty: any)
            <input type="number" inputMode="numeric" min="1" value={band.max_covers} onChange={set('max_covers')} className={box} data-testid="band-max" />
          </label>
          <label className="text-xs text-muted-foreground">Times from
            <input type="time" value={band.from_time} onChange={set('from_time')} className={box} data-testid="band-from" />
          </label>
          <label className="text-xs text-muted-foreground">until
            <input type="time" value={band.until_time} onChange={set('until_time')} className={box} data-testid="band-until" />
          </label>
          <label className="text-xs text-muted-foreground">Asks
            <select value={band.type} onChange={set('type')} className={box} data-testid="band-type">
              <option value="none">Nothing</option>
              <option value="fixed">An amount a booking</option>
              <option value="per_cover">An amount a guest</option>
            </select>
          </label>
          <label className="text-xs text-muted-foreground">Amount
            <input type="number" step="0.01" inputMode="decimal" value={band.type === 'none' ? '' : band.amount}
              disabled={band.type === 'none'} onChange={set('amount')} className={box + ' disabled:opacity-50'} data-testid="band-amount" />
          </label>
        </div>
        {sure ? (
          <div className="flex flex-col gap-1 shrink-0">
            <button type="button" onClick={onRemove} className="min-h-[48px] px-3 rounded-md bg-destructive text-destructive-foreground text-xs touch-manipulation" data-testid="band-remove-yes">Remove</button>
            <button type="button" onClick={() => setSure(false)} className="min-h-[48px] px-3 rounded-md border text-xs touch-manipulation">Keep</button>
          </div>
        ) : (
          <button type="button" onClick={() => setSure(true)} aria-label={'Remove band ' + (index + 1)}
            className="w-12 min-h-[48px] flex items-center justify-center shrink-0 text-muted-foreground touch-manipulation" data-testid="band-remove">
            <Trash2 className="w-4 h-4" />
          </button>
        )}
      </div>
      {problems.length > 0 && (
        <p className="text-xs text-destructive mt-1 pl-11" data-testid="band-problem">{problems.map(p => p.message).join('. ')}</p>
      )}
      {!problems.length && (
        <p className="text-xs text-muted-foreground mt-1 pl-11">{bandText(bandsToSend([band])[0], currency)}</p>
      )}
    </div>
  )
}

/**
 * bands: the form's list (bandForm()); onChange(list). rule: the rest of the
 * rule as the form holds it (requires_deposit, deposit_type, deposit_amount,
 * currency, collect), for Try it.
 */
export default function DepositBands({ bands, onChange, rule }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const [tryCovers, setTryCovers] = useState('6')
  const [tryTime, setTryTime] = useState('19:00')
  const problems = bandProblems(bandsToSend(bands))
  const currency = rule.currency || 'GBP'

  const onDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return
    onChange(arrayMove(bands, bands.findIndex(b => b.key === active.id), bands.findIndex(b => b.key === over.id)))
  }

  const plan = problems.length ? null : depositPlan({
    requires_deposit: true,
    deposit_type: rule.deposit_type,
    deposit_amount: rule.deposit_amount === '' ? null : rule.deposit_amount,
    currency,
    collect: rule.collect,
    bands: bandsToSend(bands),
  }, Number(tryCovers) || 1, tryTime || null)

  return (
    <div className="space-y-2" data-testid="deposit-bands">
      <p className="text-sm font-medium">Bands by party size and sitting</p>
      <p className="text-xs text-muted-foreground">
        Checked from the top: the first band that fits the party (and the booking&apos;s time, when it has times) sets the
        amount. A party no band fits is asked the amount above. Give a band times to make it one sitting, for example
        dinner from 17:00 until 23:00. Drag the grip to change the order.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd} modifiers={[restrictToVerticalAxis, restrictToParentElement]}>
        <SortableContext items={bands.map(b => b.key)} strategy={verticalListSortingStrategy}>
          <div className="space-y-2">
            {bands.map((band, i) => (
              <Band
                key={band.key}
                band={band}
                index={i}
                currency={currency}
                problems={problems.filter(p => p.index === i)}
                onChange={next => onChange(bands.map(b => (b.key === band.key ? next : b)))}
                onRemove={() => onChange(bands.filter(b => b.key !== band.key))}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
      {bands.length < MAX_BANDS && (
        <button
          type="button"
          onClick={() => onChange([...bands, bandForm({ min_covers: nextMin(bands) })])}
          className="flex items-center gap-2 px-3 min-h-[48px] border rounded-md text-sm touch-manipulation"
          data-testid="band-add"
        >
          <Plus className="w-4 h-4" /> Add a band
        </button>
      )}

      <div className="flex flex-wrap items-end gap-2 pt-2" data-testid="deposit-try">
        <label className="text-xs text-muted-foreground">Try it: guests
          <input type="number" inputMode="numeric" min="1" value={tryCovers} onChange={e => setTryCovers(e.target.value)} className={box + ' w-24'} data-testid="try-covers" />
        </label>
        <label className="text-xs text-muted-foreground">at
          <input type="time" value={tryTime} onChange={e => setTryTime(e.target.value)} className={box + ' w-32'} data-testid="try-time" />
        </label>
        <p className="text-sm min-h-[48px] flex items-center" data-testid="try-answer">
          {!plan ? 'Fix the bands first'
            : plan.pence ? money(plan.pence, currency) + (plan.band == null ? ' (the amount above)' : ' (band ' + (plan.band + 1) + ')')
            : 'Nothing' + (plan.band == null ? '' : ' (band ' + (plan.band + 1) + ')')}
        </p>
      </div>
    </div>
  )
}

function nextMin(bands) {
  const tops = bands.map(b => Number(b.max_covers)).filter(n => n > 0)
  return tops.length ? Math.max(...tops) + 1 : 1
}
