// src/components/pos/OrderTypesSection.jsx
//
// Store tech > Order types (company-wide, migration 170): Eat in, Take out,
// Delivery, Collection and any you add (Drive thru, Staff meal...). A
// revenue stream offers some of them and says what each asks for (customer
// name, tent number); a tax setting can charge another rate for some of them
// (Menus, Tax rates); the kitchen flow can send them different ways; tickets
// and receipts print the type. Removing one takes it off every list but keeps
// it on old checks and orders.
//
// Charges aren't set here any more (migration 231): the company's list and
// each location's matrix of revenue streams by order types are on Store tech
// > Charges (ChargesSection.jsx).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListOrdered, Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, EmptyPage, ErrorNote, Field, IconBtn, Section, SortableRows, inputCls } from '@/components/kit'
import { ColourPick, EditWindow, GoTo } from './shared'
import { TechPage } from './TechPage'
import { typesSentence } from './tillWords'

function TypeModal({ type, onClose, onSaved }) {
  const api = useApi()
  const [form, setForm] = useState({ name: type?.name || '', colour: type?.colour || null })
  const body = () => ({ name: form.name.trim(), colour: form.colour })
  const save = useMutation({
    mutationFn: () => type ? api.patch(`/order-types/${type.id}`, body()) : api.post('/order-types', body()),
    onSuccess: () => { onSaved(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/order-types/${type.id}`), onSuccess: () => { onSaved(); onClose() } })
  return (
    <EditWindow title={type ? type.name : 'New order type'} isNew={!type} saveLabel={type ? 'Save changes' : 'Add the order type'} onClose={onClose}
      dirty={form.name !== (type?.name || '') || form.colour !== (type?.colour || null)} problem={form.name.trim() ? null : 'Give it a name.'}
      save={save} onSave={() => save.mutate()}
      remove={type && {
        label: 'Take it off', title: 'Take ' + type.name + ' off?', yes: 'Yes, take it off', mutation: remove,
        text: 'Tills, revenue streams and filters stop offering it. Orders already taken keep it, and you can put it back.',
      }}>
      <Field label="Name" hint="As staff see it on the till, and as tickets and receipts print it.">
        <input className={inputCls} value={form.name} maxLength={40} autoFocus={!type} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Drive thru" />
      </Field>
      <Field group label="Colour" hint="On its button on the till and on kitchen screen tickets.">
        <ColourPick value={form.colour} onChange={v => setForm(f => ({ ...f, colour: v }))} />
      </Field>
    </EditWindow>
  )
}

export default function OrderTypesSection({ canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: types = [], isLoading, error } = useQuery({ queryKey: ['order-types'], queryFn: () => api.get('/order-types') })
  const [editing, setEditing] = useState(null)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['order-types'] })
    qc.invalidateQueries({ queryKey: ['pos-setup'] })
    qc.invalidateQueries({ queryKey: ['tax-rates'] })
  }
  const reorder = useMutation({ mutationFn: ids => api.put('/order-types/order', { ids }), onSettled: refresh })
  const restore = useMutation({ mutationFn: id => api.patch(`/order-types/${id}`, { is_active: true }), onSettled: refresh })
  const active = types.filter(t => t.is_active)
  const removed = types.filter(t => !t.is_active)
  const coloured = active.some(t => t.colour)
  return (
    <TechPage says={isLoading || error ? ' ' : typesSentence(types)}
      tools={canManage && !isLoading && !error && <Btn kind="main" onClick={() => setEditing('new')}><Plus className="w-4 h-4" /> New order type</Btn>}>
      <ErrorNote error={error || reorder.error || restore.error} />
      {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {!isLoading && !error && !active.length && (
        <EmptyPage icon={ListOrdered} title="No order types yet" text="Add the ways an order is served, like Eat in and Take out." />
      )}
      {active.length > 0 && (
        <SortableRows items={active} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
          renderItem={t => (
            <div className="flex items-center gap-3 min-h-[52px]" data-testid="order-type-row" data-name={t.name}>
              {coloured && <span className={cn('w-3 h-8 rounded-full shrink-0', t.colour && 'border')} style={{ background: t.colour || 'transparent' }} />}
              <p className="flex-1 min-w-0 text-base font-semibold break-words">{t.name}</p>
              {canManage && <IconBtn icon={Pencil} label={'Change ' + t.name} onClick={() => setEditing(t)} />}
            </div>
          )} />
      )}
      <p className="text-sm text-muted-foreground">
        The till offers them in this order. Which ones a till offers, and what each asks for, is set
        on <GoTo to="/pos/streams">Revenue streams</GoTo>, and what is added to the bill
        on <GoTo to="/pos/charges">Charges</GoTo>. An order type can have its own tax in Menus, Tax rates.
      </p>
      {removed.length > 0 && (
        <Section title="Taken off" hint="Nothing offers these now. Old orders keep them.">
          <div className="space-y-2">
            {removed.map(t => (
              <div key={t.id} className="flex items-center gap-3">
                <span className="flex-1 min-w-0 text-sm break-words">{t.name}</span>
                {canManage && <Btn onClick={() => restore.mutate(t.id)} busy={restore.isPending && restore.variables === t.id}>Put it back</Btn>}
              </div>
            ))}
          </div>
        </Section>
      )}
      {editing && <TypeModal type={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={refresh} />}
    </TechPage>
  )
}
