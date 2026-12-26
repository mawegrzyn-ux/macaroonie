// src/components/purchasing/items/QuickLayout.jsx
//
// How a supplier's website wants its quick order (inventory.quick-order-layouts,
// 26 Dec 2026), a part of the supplier's Orders: the usual layout, or its own
// (copied text or a file, the columns and their order, what goes between them,
// headings), seen on a real order of theirs as it is changed
// (GET /suppliers/:id/quick-order-sample). The rule is supplierQuickOrder() in
// shared/procurement.js; it is saved with the rest of the Orders part.

import { useQuery } from '@tanstack/react-query'
import { Plus, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, ErrorNote, Field, IconBtn, Pick, Section, Segmented, SortableRows, inputCls } from '@/components/kit'
import { QUICK_COLUMNS, QUICK_LAYOUT_START, QUICK_SEPARATORS, orderNoIn, quickLayoutProblem, supplierQuickOrder } from '@shared/procurement.js'

const column = key => QUICK_COLUMNS.find(c => c.key === key)

export function QuickLayout({ s, value, onChange, disabled }) {
  const api = useApi()
  const sample = useQuery({ queryKey: ['quick-order-sample', s.id], queryFn: () => api.get(`/suppliers/${s.id}/quick-order-sample`) })
  const set = more => onChange({ ...value, ...more })
  const problem = quickLayoutProblem(value)
  const left = value ? QUICK_COLUMNS.filter(c => !value.columns.some(x => x.key === c.key)) : []
  const lines = sample.data?.lines || []
  const seen = problem ? null : supplierQuickOrder(lines.slice(0, 5), value, { sep: '\n' })
  const order = sample.data?.order
  return (
    <Section title="Codes for quick order" hint="For a website or app of theirs that takes product codes all at once." testid="supplier-quick-order">
      <Field label="Their website takes" group>
        <Segmented label="Their website takes" value={value ? 'own' : 'usual'} disabled={disabled} testid="quick-layout-which"
          onChange={v => onChange(v === 'own' ? (s.quick_order || QUICK_LAYOUT_START) : null)}
          options={[{ value: 'usual', label: 'The usual layout' }, { value: 'own', label: 'A layout of its own' }]} />
      </Field>
      {value && (
        <>
          <Field label="You give it" group>
            <Segmented label="You give it" value={value.as} disabled={disabled} onChange={as => set({ as })}
              options={[{ value: 'text', label: 'Text you paste' }, { value: 'file', label: 'A file you upload' }]} />
          </Field>
          <Field label="Columns, in their order" group error={problem}>
            <div className="space-y-2" data-testid="quick-layout-columns">
              <SortableRows locked={disabled} items={value.columns.map(c => ({ ...c, id: c.key }))}
                onReorder={ids => set({ columns: ids.map(k => value.columns.find(c => c.key === k)) })}
                renderItem={c => (
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="flex-1 min-w-[9rem] text-sm font-semibold">{column(c.key).label}</span>
                    {value.heading && (
                      <input className={cn(inputCls, 'w-44')} value={c.title ?? ''} maxLength={60} disabled={disabled} placeholder={column(c.key).title}
                        aria-label={'Heading over ' + column(c.key).label} data-testid={'quick-layout-title-' + c.key}
                        onChange={e => set({ columns: value.columns.map(x => (x.key === c.key ? { key: x.key, ...(e.target.value ? { title: e.target.value } : {}) } : x)) })} />
                    )}
                    {!disabled && !['code', 'qty'].includes(c.key) && (
                      <IconBtn icon={X} label={'Take out ' + column(c.key).label} onClick={() => set({ columns: value.columns.filter(x => x.key !== c.key) })} />
                    )}
                  </div>
                )} />
              {!disabled && left.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {left.map(c => (
                    <Btn key={c.key} onClick={() => set({ columns: [...value.columns, { key: c.key }] })} data-testid={'quick-layout-add-' + c.key}>
                      <Plus className="w-4 h-4" />{c.label}
                    </Btn>
                  ))}
                </div>
              )}
            </div>
          </Field>
          <Field label="Between the columns">
            <Pick value={value.separator} disabled={disabled} label="Between the columns" onChange={separator => set({ separator })} data-testid="quick-layout-separator"
              options={QUICK_SEPARATORS.map(x => ({ value: x.key, label: x.label }))} />
          </Field>
          <Check checked={value.heading} disabled={disabled} onChange={heading => set({ heading })} label="A first line with headings"
            hint={value.heading ? 'Type their own words for a heading where they ask for them.' : null} />
        </>
      )}
      <ErrorNote error={sample.error} />
      {seen && lines.length > 0 && (
        <Field label={order ? `How ${orderNoIn(order.number)} for ${order.venue_name} looks` : 'How some of their products look'} group>
          <pre className="rounded-xl border bg-muted/40 px-3 py-2 text-[13px] font-mono overflow-x-auto whitespace-pre" data-testid="quick-layout-preview">{seen.text || 'None of these items has their product code yet.'}</pre>
        </Field>
      )}
      {sample.data && !lines.length && <p className="text-sm">None of their products has a code yet. Add the codes to their prices on Items and prices.</p>}
    </Section>
  )
}
