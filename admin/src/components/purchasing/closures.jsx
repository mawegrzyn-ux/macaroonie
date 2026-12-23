// src/components/purchasing/closures.jsx
//
// When a supplier doesn't deliver (/suppliers, migration 407): the days it is
// closed (a stocktake, Christmas week) and whether it stops for bank holidays.
// Its next delivery then skips those days, and an order for one is refused
// until someone says it was agreed with the supplier (supplierClosedOn() and
// deliveryDayProblem() in shared/procurement.js). The bank holiday switch is
// the supplier's own field; the closed days are saved whole (PUT
// /api/suppliers/:id/closures). One Save for both.

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, IconBtn, DateButton, Field, SaveRow, Section, Switch, inputCls } from '@/components/kit'
import { fmtDateLong } from '@/components/purchasing/shared'
import { addDays, nowAt } from '@shared/procurement.js'

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

export function ClosuresCard({ s, canEdit, onSaved }) {
  const api = useApi()
  const saved = { closures: s.closures || [], no_bank_holidays: !!s.no_bank_holidays }
  const [f, setF] = useState(saved)
  const [past, setPast] = useState(false)
  const today = nowAt('Europe/London').date
  const row = (i, patch) => setF(x => ({ ...x, closures: x.closures.map((c, j) => (j === i ? { ...c, ...patch } : c)) }))
  const save = useMutation({
    mutationFn: async () => {
      let out = null
      if (f.no_bank_holidays !== saved.no_bank_holidays) out = await api.patch(`/suppliers/${s.id}`, { no_bank_holidays: f.no_bank_holidays })
      if (!same(f.closures, saved.closures)) {
        out = await api.put(`/suppliers/${s.id}/closures`, { closures: f.closures.map(c => ({ ...c, note: c.note?.trim() || null })) })
      }
      return out
    },
    onSuccess: out => { if (out) { setF({ closures: out.closures, no_bank_holidays: out.no_bank_holidays }); onSaved(out) } },
  })
  const add = () => setF(x => {
    const last = x.closures.reduce((d, c) => (c.date_to > d ? c.date_to : d), today)
    const from = addDays(last, 1)
    return { ...x, closures: [...x.closures, { date_from: from, date_to: from, note: null }] }
  })
  const gone = f.closures.filter(c => c.date_to < today).length
  return (
    <Section title="Closed days">
      <div className="space-y-4">
        <div className="flex items-start gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium">Doesn&apos;t deliver on bank holidays</p>
            <p className="text-sm text-muted-foreground">Off: an order for a bank holiday only says so. On: the next delivery skips them. Bank holidays are those of England and Wales.</p>
          </div>
          <Switch checked={f.no_bank_holidays} disabled={!canEdit} label="Doesn't deliver on bank holidays" testid="supplier-bank-holidays"
            onChange={v => setF(x => ({ ...x, no_bank_holidays: v }))} />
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
                    <Field label="Why (optional)">
                      <input className={inputCls} value={c.note || ''} maxLength={200} placeholder="e.g. Christmas week" onChange={e => row(i, { note: e.target.value })} />
                    </Field>
                  </div>
                  <IconBtn icon={X} label={`Take off ${fmtDateLong(c.date_from)}`} onClick={() => setF(x => ({ ...x, closures: x.closures.filter((_, j) => j !== i) }))} />
                </>
              ) : (
                <p className="text-sm">{fmtDateLong(c.date_from)}{c.date_to !== c.date_from ? ` to ${fmtDateLong(c.date_to)}` : ''}{c.note ? `, ${c.note}` : ''}</p>
              )}
            </div>
          )))}
        </div>
        {canEdit && (
          <SaveRow dirty={!same(f, saved)} mutation={save} onSave={() => save.mutate()} testid="supplier-closures-save">
            <Btn onClick={add} data-testid="supplier-closure-add"><Plus className="w-4 h-4" />Add closed days</Btn>
          </SaveRow>
        )}
      </div>
    </Section>
  )
}
