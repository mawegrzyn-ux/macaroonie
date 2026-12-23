// src/components/purchasing/closures.jsx
//
// When a supplier doesn't deliver (/suppliers, migration 407): the days it is
// closed (a stocktake, Christmas week) and whether it stops for bank holidays.
// Its next delivery then skips those days, and an order for one is refused
// until someone says it was agreed with the supplier (supplierClosedOn() and
// deliveryDayProblem() in shared/procurement.js). The bank holiday switch is
// the supplier's own field; the closed days are saved whole (PUT
// /api/suppliers/:id/closures). One Save for both.

import { useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, IconBtn, DateButton, Field, SaveRow, Section, Switch, inputCls } from '@/components/kit'
import { fmtDateLong } from '@/components/purchasing/shared'
import { answersNow } from '@/components/kit/rules'
import { useEdits } from '@/components/purchasing/items/parts'
import { addDays, nowAt } from '@shared/procurement.js'

export function ClosuresCard({ s, canEdit, onSaved }) {
  const api = useApi()
  const { f, set, changed, dirty, settle } = useEdits({ closures: s.closures || [], no_bank_holidays: !!s.no_bank_holidays })
  const [past, setPast] = useState(false)
  // As it was when this opened: at midnight nothing being filled in moves to Past.
  const [today] = useState(() => nowAt('Europe/London').date)
  const row = (i, patch) => set('closures', f.closures.map((c, j) => (j === i ? { ...c, ...patch } : c)))
  // The next row slides up under the finger: the second tap of a double tap takes nothing more off.
  const offAt = useRef(0)
  const takeOff = i => {
    if (!answersNow(offAt.current, Date.now())) return
    offAt.current = Date.now()
    set('closures', f.closures.filter((_, j) => j !== i))
  }
  const save = useMutation({
    // sent: only what changed. Each answer is the whole supplier: the first is kept if the second fails.
    mutationFn: async sent => {
      if ('no_bank_holidays' in sent) onSaved(await api.patch(`/suppliers/${s.id}`, { no_bank_holidays: sent.no_bank_holidays }))
      if ('closures' in sent) onSaved(await api.put(`/suppliers/${s.id}/closures`, { closures: sent.closures.map(c => ({ ...c, note: c.note?.trim() || null })) }))
    },
    onSuccess: (_, sent) => settle(sent),
  })
  const tomorrow = addDays(today, 1)
  const add = () => set('closures', [...f.closures, { date_from: tomorrow, date_to: tomorrow, note: null }])
  const gone = f.closures.filter(c => c.date_to < today).length
  return (
    <Section title="When they don't deliver">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium">Doesn&apos;t deliver on bank holidays</p>
            <p className="text-sm text-muted-foreground">On: their next delivery skips them, and an order for one needs their agreement. Off: you are reminded to check. The bank holidays of England and Wales.</p>
          </div>
          <Switch checked={f.no_bank_holidays} disabled={!canEdit} label="Doesn't deliver on bank holidays" testid="supplier-bank-holidays"
            onChange={v => set('no_bank_holidays', v)} />
        </div>
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Days they are closed, for example a stocktake or Christmas week. Orders for them need the supplier&apos;s agreement.</p>
          {!f.closures.length && <p className="text-sm">No closed days.</p>}
          {gone > 0 && !past && <Btn kind="quiet" onClick={() => setPast(true)}>Show {gone} past</Btn>}
          {f.closures.map((c, i) => (c.date_to < today && !past ? null : (
            <div key={i} className="flex flex-wrap items-end gap-2 border-t pt-3" data-testid="supplier-closure">
              {canEdit ? (
                <>
                  <Field label="First closed day"><DateButton value={c.date_from} label="First closed day" dateFormat="EEE d MMM yyyy"
                    onChange={d => row(i, { date_from: d, date_to: c.date_to < d ? d : c.date_to })} /></Field>
                  <Field label="Last closed day"><DateButton value={c.date_to} min={c.date_from} label="Last closed day" dateFormat="EEE d MMM yyyy"
                    onChange={d => row(i, { date_to: d < c.date_from ? c.date_from : d })} /></Field>
                  <div className="flex-1 min-w-[160px]">
                    <Field label="Why">
                      <input className={inputCls} value={c.note || ''} maxLength={200} placeholder="Christmas week" onChange={e => row(i, { note: e.target.value })} />
                    </Field>
                  </div>
                  <IconBtn icon={X} label={`Take off ${fmtDateLong(c.date_from)}`} onClick={() => takeOff(i)} />
                </>
              ) : (
                <p className="text-sm">{fmtDateLong(c.date_from)}{c.date_to !== c.date_from ? ` to ${fmtDateLong(c.date_to)}` : ''}{c.note ? `, ${c.note}` : ''}</p>
              )}
            </div>
          )))}
        </div>
        {canEdit && (
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(Object.fromEntries(changed.map(k => [k, f[k]])))} label="Save changes" testid="supplier-closures-save">
            <Btn onClick={add} data-testid="supplier-closure-add"><Plus className="w-4 h-4" />Add closed days</Btn>
          </SaveRow>
        )}
      </div>
    </Section>
  )
}
