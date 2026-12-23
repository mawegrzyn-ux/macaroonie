// src/components/pos/DiscountsSection.jsx
//
// Store tech > Discounts (company-wide, migration 225, shared/pos/discounts.js):
// the discounts the till offers by name (Staff meal 50%, NHS 10%, £5 off),
// in the order set here. Each is a percent or an amount, on the whole check,
// on items or either, and says whether it needs a manager every time. One
// without that flag can be used by anyone signed in on a till; discounts
// typed in on the till need the till role's Type a discount, up to its limit
// (Store tech > Till roles, migration 246); else a manager's PIN.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { BadgePercent, Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { DISCOUNTS_MAX, DISCOUNT_AMOUNT_MAX, discountValueText } from '@shared/pos/discounts.js'
import { Btn, Check, Chip, EmptyPage, ErrorNote, Field, IconBtn, NumberBox, Segmented, SortableRows, inputCls } from '@/components/kit'
import { EditWindow, GoTo } from './shared'
import { TechPage } from './TechPage'
import { discountProblem, discountSays, discountsSentence } from './tillWords'

const KINDS = [{ value: 'percent', label: 'A percent' }, { value: 'amount', label: 'An amount' }]
const SCOPES = [
  { value: 'any', label: 'The check or items' },
  { value: 'check', label: 'The whole check' },
  { value: 'line', label: 'Items only' },
]

function DiscountModal({ discount, onClose, onSaved }) {
  const api = useApi()
  const [start] = useState({
    name: discount?.name || '',
    kind: discount?.kind || 'percent',
    value: discount ? Number(discount.value) : null,
    scope: discount?.scope || 'any',
    needs_manager: !!discount?.needs_manager,
  })
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const problem = discountProblem(form, DISCOUNT_AMOUNT_MAX)
  const body = () => ({
    name: form.name.trim(), kind: form.kind, value: form.kind === 'amount' ? Math.round(form.value) : form.value,
    scope: form.scope, needs_manager: form.needs_manager,
  })
  const save = useMutation({
    mutationFn: () => discount ? api.patch(`/pos/discounts/${discount.id}`, body()) : api.post('/pos/discounts', body()),
    onSuccess: () => { onSaved(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/discounts/${discount.id}`), onSuccess: () => { onSaved(); onClose() } })
  return (
    <EditWindow title={discount ? discount.name : 'New discount'} isNew={!discount} saveLabel={discount ? 'Save changes' : 'Add the discount'} onClose={onClose}
      dirty={JSON.stringify(form) !== JSON.stringify(start)} problem={problem} save={save} onSave={() => save.mutate()} saveTestid="discount-save"
      remove={discount && {
        label: 'Delete it', title: 'Delete ' + discount.name + '?', yes: 'Yes, delete it', mutation: remove,
        text: 'Tills stop offering it straight away. Checks that already have it keep it.',
      }}>
      <Field label="Name" hint="As the till shows it and the bill prints it.">
        <input className={inputCls} value={form.name} maxLength={60} autoFocus={!discount} onChange={e => set({ name: e.target.value })} placeholder="e.g. Staff meal, NHS" data-testid="discount-name" />
      </Field>
      <Field group label="What it takes off">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Segmented value={form.kind} options={KINDS} label="A percent or an amount" onChange={v => v !== form.kind && set({ kind: v, value: null })} />
          {form.kind === 'percent'
            ? <span className="inline-flex items-center gap-2"><NumberBox value={form.value} decimals={2} max={999} onChange={v => set({ value: v })} ariaLabel="Percent off" placeholder="10" /> % off</span>
            : <span className="inline-flex items-center gap-2">£ <NumberBox value={form.value == null ? null : (form.value / 100).toFixed(2)} decimals={2} max={99999}
                onChange={v => set({ value: v == null ? null : Math.round(v * 100) })} ariaLabel="Amount off in pounds" placeholder="5.00" /> off</span>}
        </div>
      </Field>
      <Field group label="Off what" hint="Items only: staff pick the items on the till. An amount never takes off more than they come to.">
        <Segmented value={form.scope} options={SCOPES} label="Off what" onChange={v => set({ scope: v })} />
      </Field>
      <Check label="A manager allows it each time" checked={form.needs_manager} onChange={v => set({ needs_manager: v })}
        hint="Someone whose till role can approve for others types their PIN. Off: anyone signed in on a till can use it." />
      <p className="text-sm text-muted-foreground">Tills change straight away. Checks that already have it keep it as it was.</p>
    </EditWindow>
  )
}

export default function DiscountsSection({ canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: list = [], isLoading, error } = useQuery({ queryKey: ['pos-discounts'], queryFn: () => api.get('/pos/discounts') })
  const [editing, setEditing] = useState(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-discounts'] })
  const reorder = useMutation({ mutationFn: ids => api.put('/pos/discounts/order', { ids }), onSettled: refresh })
  const ready = !isLoading && !error
  const add = <Btn kind="main" onClick={() => setEditing('new')} data-testid="discount-add"><Plus className="w-4 h-4" /> New discount</Btn>
  return (
    <TechPage says={ready ? discountsSentence(list) : ' '} tools={canManage && ready && list.length > 0 && list.length < DISCOUNTS_MAX && add}>
      <ErrorNote error={error || reorder.error} />
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {ready && !list.length && (
        <EmptyPage icon={BadgePercent} title="No discounts yet" text="Add the ones staff give often, like Staff meal 50% or NHS 10%.">{canManage && add}</EmptyPage>
      )}
      {list.length > 0 && (
        <SortableRows items={list} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={d => (
            <div className="flex items-center gap-3 min-h-[56px] py-1" data-testid="discount-row" data-name={d.name}>
              <span className="w-20 shrink-0 text-lg font-extrabold tabular-nums">{discountValueText(d)}</span>
              <div className="flex-1 min-w-0">
                <p className="text-base font-semibold flex flex-wrap items-center gap-x-2 break-words">{d.name}{d.needs_manager && <Chip testid="discount-manager">Needs a manager</Chip>}</p>
                <p className="text-sm text-muted-foreground">{discountSays(d)}</p>
              </div>
              {canManage && <IconBtn icon={Pencil} label={'Change ' + d.name} onClick={() => setEditing(d)} />}
            </div>
          )} />
      )}
      {list.length >= DISCOUNTS_MAX && <p className="text-sm text-muted-foreground">That is all the list can take: {DISCOUNTS_MAX}. Delete one to add another.</p>}
      <p className="text-sm text-muted-foreground">
        A discount that isn&apos;t on the list can be typed in on the till by someone whose
        role allows it, up to the role&apos;s limit (<GoTo to="/pos/roles">Till roles</GoTo>).
        Anyone else needs a manager&apos;s PIN.
      </p>
      {editing && <DiscountModal discount={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </TechPage>
  )
}
