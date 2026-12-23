// src/components/pos/OrderFlowsSection.jsx
//
// Store tech → Order flows (migration 235; shared/pos/orderFlows.js): rules
// that act on an order by themselves, for the whole group. A prompt that
// offers a dish or a choice of dishes (when a dish is added, or at checkout),
// or dishes and charges put on by themselves while the order matches (a
// revenue stream, an order type, its dishes). Each runs at every venue or the
// ones it names, on every till there or the ones it names. The list reads each
// as a sentence (orderFlowWords.js); its order is the order flows act in
// (drag); each is switched on or off here, asked first, since staff and guests
// notice at once; a flow is changed in the designer
// (pages/OrderFlowDesigner.jsx, /pos/flows/:id).

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Copy, Loader2, MessageSquarePlus, Plus, Workflow, Zap } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { FLOWS_MAX, FLOW_NAME_MAX } from '@shared/pos/orderFlows.js'
import { Ask, Btn, ConfirmDelete, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, SortableRows, Switch, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { usePermission } from '@/hooks/usePermission'
import { TechPage } from './TechPage'
import { Cards } from './flowParts'
import { flowSentence, flowsSentence, namesOf, whereWords } from './orderFlowWords'

export const FLOW_KIND_OPTIONS = [
  { value: 'ask', label: 'Ask something', hint: 'A question with a dish or a few dishes to pick from, like "Add a drink?". No thanks is always there.' },
  { value: 'add', label: 'Add something', hint: 'Dishes or charges go on by themselves while an order matches, like a bag charge on delivery orders.' },
]

export function useOrderFlows() {
  const api = useApi()
  return useQuery({ queryKey: ['order-flows'], queryFn: () => api.get('/pos/order-flows') })
}

/** Everything a flow can name (menus, order types, tills ...), for its words and the designer's pickers. */
export function useOrderFlowsCatalog() {
  const api = useApi()
  return useQuery({ queryKey: ['order-flows-catalog'], queryFn: () => api.get('/pos/order-flows/catalog') })
}

export const KindIcon = ({ kind, className }) => (kind === 'add' ? <Zap className={className} /> : <MessageSquarePlus className={className} />)

function FlowRow({ f, names, canManage, full, onCopy, copying, onChanged }) {
  const api = useApi()
  const [asking, setAsking] = useState(false)
  const switchOn = useMutation({
    mutationFn: on => api.patch('/pos/order-flows/' + f.id, { on }),
    onSuccess: () => { setAsking(false); onChanged() },
  })
  const remove = useMutation({ mutationFn: () => api.delete('/pos/order-flows/' + f.id), onSuccess: onChanged })
  const stuck = !f.on && f.problems.length > 0
  return (
    <div className="py-1.5 space-y-2" data-testid="flow-row" data-id={f.id}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center shrink-0"><KindIcon kind={f.kind} className="w-5 h-5 text-muted-foreground" /></span>
        <div className="flex-1 min-w-[16rem]">
          <p className={cn('text-base font-semibold break-words', !f.on && 'text-muted-foreground')}>{f.name}</p>
          {/* The server's own words until the names are in. */}
          <p className="text-sm" data-testid="flow-summary">{names ? flowSentence(f, names) : f.summary}</p>
          <p className="text-sm text-muted-foreground" data-testid="flow-where">{names ? whereWords(f, names) : f.where}</p>
        </div>
        <span className="inline-flex items-center shrink-0">
          <Switch words checked={f.on} disabled={!canManage || switchOn.isPending || stuck} testid="flow-on"
            label={(f.on ? 'Switch off ' : 'Switch on ') + f.name} onChange={() => { switchOn.reset(); setAsking(true) }} />
          {canManage && <IconBtn icon={Copy} label={'Copy ' + f.name} disabled={copying || full} onClick={onCopy} data-testid="flow-copy" />}
          {canManage && <ConfirmDelete label={'Delete ' + f.name} onConfirm={() => remove.mutate()} disabled={remove.isPending} />}
          <Link to={'/pos/flows/' + f.id} title={(canManage ? 'Change ' : 'Open ') + f.name} data-testid="flow-edit" className={btnCls('plain', 'ml-1')}>{canManage ? 'Change it' : 'Open'} <ArrowRight className="w-4 h-4" /></Link>
        </span>
      </div>
      {stuck && <Note testid="flow-needs">Finish it before you switch it on. {f.problems[0].message}.</Note>}
      {asking && (
        <Ask title={(f.on ? 'Switch off ' : 'Switch on ') + f.name + '?'} danger={f.on} busy={switchOn.isPending} error={switchOn.error} testid="flow-on-ask"
          text={f.on ? 'It stops acting on orders. You can switch it on again.' : 'It starts acting on orders straight away. ' + (names ? whereWords(f, names) : '')}
          yes={f.on ? 'Yes, switch it off' : 'Yes, switch it on'} onYes={() => switchOn.mutate(!f.on)} onNo={() => setAsking(false)} />
      )}
      <ErrorNote error={remove.error} />
    </div>
  )
}

/** The window a new flow starts in: what it does and its name; the designer does the rest. */
function NewFlow({ create, onClose }) {
  const [draft, setDraft] = useState({ name: '', kind: 'ask' })
  const go = () => { if (draft.name.trim() && !create.isPending) create.mutate({ name: draft.name.trim(), kind: draft.kind }) }
  return (
    <Modal title="New order flow" onClose={onClose} dirty={!!draft.name.trim()} testid="new-flow-window"
      footer={<>
        <Btn kind="main" busy={create.isPending} disabled={!draft.name.trim()} data-testid="new-flow-create" onClick={go}>Make it and set it up</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <Field group label="What should it do?">
        <Cards className="sm:grid-cols-1" value={draft.kind} options={FLOW_KIND_OPTIONS} onChange={v => setDraft(s => ({ ...s, kind: v }))} label="What should it do?" testid="new-flow-kind-hint" />
      </Field>
      <Field label="Name" hint="Staff see it beside a dish or charge the flow added.">
        <input className={inputCls} value={draft.name} maxLength={FLOW_NAME_MAX} autoFocus data-testid="new-flow-name" placeholder={draft.kind === 'ask' ? 'e.g. Add a drink' : 'e.g. Delivery bag charge'}
          onChange={e => setDraft(s => ({ ...s, name: e.target.value }))} onKeyDown={e => { if (e.key === 'Enter') go() }} />
      </Field>
      <p className="text-sm text-muted-foreground">It starts switched off.</p>
      <ErrorNote error={create.error} />
    </Modal>
  )
}

export default function OrderFlowsSection({ canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const perm = usePermission('pos_setup')
  const { data, error } = useOrderFlows()
  const catalog = useOrderFlowsCatalog()
  const names = useMemo(() => (catalog.data ? namesOf(catalog.data) : null), [catalog.data])
  const [starting, setStarting] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['order-flows'] })
  const create = useMutation({
    mutationFn: body => api.post('/pos/order-flows', body),
    onSuccess: f => { refresh(); navigate('/pos/flows/' + f.id) },
  })
  const copy = useMutation({
    mutationFn: f => api.post('/pos/order-flows', { name: (f.name + ' (copy)').slice(0, FLOW_NAME_MAX), copy_from: f.id }),
    onSuccess: f => { refresh(); navigate('/pos/flows/' + f.id) },
  })
  const reorder = useMutation({ mutationFn: ids => api.put('/pos/order-flows/order', { ids }), onSettled: refresh })
  const flows = data?.flows || []
  const max = data?.max || FLOWS_MAX
  const full = flows.length >= max
  const add = canManage && <Btn kind="main" onClick={() => { create.reset(); setStarting(true) }} disabled={full} data-testid="new-flow"><Plus className="w-4 h-4" /> New order flow</Btn>
  return (
    <TechPage readOnly says={data ? flowsSentence(flows) : ' '} tools={<><ViewOnly perm={perm} />{flows.length > 0 && add}</>}>
      <div className="space-y-4">
        <ErrorNote error={error} />
        {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        {data && !flows.length && (
          <EmptyPage icon={Workflow} title="No order flows yet" testid="flows-empty"
            text={'When a burger goes on an order, ask "Add a drink?". On every delivery order, add the bag charge. An order flow does it each time, on tills, kiosks and online orders.'}>{add}</EmptyPage>
        )}
        {flows.length > 0 && (
          <>
            <div data-testid="flows">
              <SortableRows items={flows} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
                renderItem={f => <FlowRow f={f} names={names} canManage={canManage} full={full} copying={copy.isPending} onCopy={() => copy.mutate(f)} onChanged={refresh} />} />
            </div>
            <ErrorNote error={reorder.error || copy.error} />
            <p className="text-sm text-muted-foreground">
              Flows act in this order{canManage ? ': drag to change it' : ''}. When two questions are due together, the first one is asked first. They are the same at every venue unless a flow names its venues. Deleting one leaves what it put on orders already.
            </p>
          </>
        )}
        {full && <p className="text-sm text-muted-foreground">That is {max} order flows, the most a group can have. Delete one to make another.</p>}
      </div>
      {starting && <NewFlow create={create} onClose={() => setStarting(false)} />}
    </TechPage>
  )
}
