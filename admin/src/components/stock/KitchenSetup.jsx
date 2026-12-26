// src/components/stock/KitchenSetup.jsx
//
// Stock, Settings, Central kitchen (inventory.central-kitchen,
// docs/INVENTORY.md 6.5): whether this venue makes food for the others, what
// it supplies (kept prep batches and items, each with what it keeps back for
// itself), which venues, its days and the time to ask by. Saved whole, with
// one button; nothing is a kitchen to begin with.
//   API GET / PUT /api/stock/venues/:id/kitchen/setup

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ErrorNote, Field, IconBtn, Note, SaveRow, Section, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { ItemFinder, QtyUnit, Spinner, useEdits, useStockList } from '@/components/stock/shared'
import { names } from '@/components/stock/stockWords'
import { typedFrom } from '@/components/stock/kitchenWords'
import { WEEKDAYS } from '@shared/stock.js'

const KEYS = ['is_active', 'delivery_days', 'lead_days', 'cutoff_time', 'items', 'venue_ids']
const formOf = d => ({
  ...Object.fromEntries(KEYS.map(k => [k, d[k]])),
  items: d.items.map(i => ({ item_id: i.item_id, name: i.name, off: !i.is_active, units: i.units, default_unit: i.default_unit, base_unit: i.base_unit, keep: i.keep_base ? typedFrom(i.keep_base, i) : null })),
})

export function KitchenSetup({ venueId, venue, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['stock', venueId, 'kitchen-setup']
  const { data, error } = useQuery({ queryKey: key, queryFn: () => api.get(`/stock/venues/${venueId}/kitchen/setup`), retry: false })
  const { data: stock } = useStockList(venueId)
  const [saved, setSaved] = useState({ from: null, form: null })
  if (data && saved.from !== data) setSaved({ from: data, form: formOf(data) })
  const { value, dirty, set, sending } = useEdits(saved.form)
  const save = useMutation({
    mutationFn: v => api.put(`/stock/venues/${venueId}/kitchen/setup`, {
      is_active: v.is_active, delivery_days: v.delivery_days, lead_days: Number(v.lead_days), cutoff_time: v.cutoff_time || null, venue_ids: v.venue_ids,
      items: v.items.map(i => ({ item_id: i.item_id, keep_base: i.keep?.qty > 0 ? i.keep.qty * (i.units.find(u => u.key === i.keep.unit)?.base_qty || 1) : null })),
    }),
    onSuccess: kept => { qc.setQueryData(key, kept); qc.invalidateQueries({ queryKey: ['stock'] }) },
  })
  if (!value) return <Section title="Central kitchen">{error ? <ErrorNote error={error} /> : <Spinner />}</Section>
  const item = (n, patch) => set({ items: value.items.map((x, i) => (i === n ? { ...x, ...patch } : x)) })
  const toggle = (k, v) => set({ [k]: value[k].includes(v) ? value[k].filter(x => x !== v) : [...value[k], v] })
  const missing = !Number.isInteger(Number(value.lead_days ?? NaN)) || value.lead_days === '' || value.lead_days > 14 ? 'Days\' notice is a whole number, 0 to 14' : value.is_active && !value.items.length ? 'Add what it supplies' : value.is_active && !value.venue_ids.length ? 'Tick a venue it supplies' : null
  const name = venue || 'This venue'
  // As the ticks are now, before they are saved too.
  const ticked = new Set(data.venues.filter(v => value.is_active && value.venue_ids.includes(v.id)).map(v => v.name))
  const without = data.not_supplied.filter(v => !ticked.has(v))
  return (
    <Section title="Central kitchen" hint={'A venue that makes food for the others. They ask it on Supplier orders, and it sends what they asked for.'} testid="kitchen-setup">
      <ReadOnlyFieldset disabled={!canManage || save.isPending} className="space-y-5">
        <Check checked={value.is_active} onChange={v => set({ is_active: v })} label={name + ' supplies other venues'} hint="It can still sell to guests too." testid="kitchen-on" />
        {(value.is_active || value.items.length > 0) && (
          <>
            <Field label="What it supplies" group>
              {value.items.length > 0 && (
                <div className="rounded-xl border divide-y mb-3" data-testid="kitchen-items">
                  {value.items.map((i, n) => (
                    <div key={i.item_id} className="px-3 py-2 flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="kitchen-item" data-name={i.name}>
                      <span className="flex-1 min-w-[10rem] text-sm font-semibold">{i.name}{i.off && <span className="block text-[13px] font-normal text-amber-800">Switched off, so nobody can ask for it</span>}</span>
                      <span className="flex items-center gap-2 text-sm"><span className="text-muted-foreground">Keep back</span>
                        <QtyUnit qty={i.keep?.qty ?? null} unit={i.keep?.unit || i.default_unit} units={i.units} label={i.name + ' kept back'} qtyTestid="kitchen-keep"
                          onQty={v => item(n, { keep: { qty: v, unit: i.keep?.unit || i.default_unit } })} onUnit={u => item(n, { keep: { qty: i.keep?.qty ?? null, unit: u } })} />
                      </span>
                      {canManage && <IconBtn icon={X} label={'Take ' + i.name + ' off'} onClick={() => set({ items: value.items.filter((_, x) => x !== n) })} />}
                    </div>
                  ))}
                </div>
              )}
              {canManage && (
                <ItemFinder items={(stock?.items || []).filter(i => !value.items.some(x => x.item_id === i.item_id))} testid="kitchen-item-search" pickTestid="kitchen-item-add" placeholder="Add an item or a prep batch"
                  onPick={i => set({ items: [...value.items, { item_id: i.item_id, name: i.name, off: false, units: i.units, default_unit: i.default_unit, base_unit: i.base_unit, keep: null }] })} />
              )}
              <p className="text-[13px] text-muted-foreground mt-2">A sauce or base is on this list once it is kept as stock, on Prep. Keep back is what {name} needs for itself.</p>
            </Field>
            <Field label="Which venues" group>
              <div className="flex flex-wrap gap-2 mb-1">
                <Btn onClick={() => set({ venue_ids: value.venue_ids.length === data.venues.length ? [] : data.venues.map(v => v.id) })} data-testid="kitchen-venues-all">{value.venue_ids.length === data.venues.length ? 'None' : 'All of them'}</Btn>
              </div>
              <div className="grid sm:grid-cols-2 gap-x-6">
                {data.venues.map(v => <Check key={v.id} checked={value.venue_ids.includes(v.id)} onChange={() => toggle('venue_ids', v.id)} label={v.name} testid="kitchen-venue" />)}
              </div>
              {!data.venues.length && <p className="text-sm">Your group has one venue, so there is nobody to supply.</p>}
            </Field>
            <Field label="Days it sends out" hint="None ticked means any day." group>
              <div className="flex flex-wrap gap-2">
                {WEEKDAYS.map((w, d) => ({ w, d })).sort((a, b) => (a.d || 7) - (b.d || 7)).map(({ w, d }) => (
                  <Btn key={d} aria-pressed={value.delivery_days.includes(d)} onClick={() => toggle('delivery_days', d)} data-testid="kitchen-day"
                    className={cn(value.delivery_days.includes(d) && 'border-foreground ring-1 ring-foreground font-semibold')}>{w.slice(0, 3)}</Btn>
                ))}
              </div>
            </Field>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              <Field label="Days' notice"><NumInput value={value.lead_days} onChange={v => set({ lead_days: v })} className="w-24 text-center" aria-label="Days' notice" data-testid="kitchen-lead" /></Field>
              <Field label="Ask by (optional)" hint={'On ' + name + '\'s clock.'}>
                <input type="time" value={value.cutoff_time || ''} onChange={e => set({ cutoff_time: e.target.value || null })} className={cn(inputCls, 'w-auto')} data-testid="kitchen-cutoff" />
              </Field>
            </div>
          </>
        )}
      </ReadOnlyFieldset>
      {without.length > 0 && value.items.length > 0 && (
        <Note tone="due" testid="kitchen-not-supplied">
          {names(without, 6)} {without.length === 1 ? 'isn\'t' : 'aren\'t'} supplied by a kitchen, and logged no prep batch in the last 28 days. A sauce kept as stock comes off at every venue that sells it, so theirs goes below zero until they are supplied or log what they make.
        </Note>
      )}
      {canManage && <SaveRow dirty={dirty} mutation={save} disabled={!!missing} refused={missing && dirty ? <span className="text-amber-800">{missing}.</span> : null} onSave={() => save.mutate(value, sending(value))} label={<span data-testid="kitchen-save">Save the kitchen</span>} />}
    </Section>
  )
}
