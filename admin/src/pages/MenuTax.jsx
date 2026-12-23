// src/pages/MenuTax.jsx
//
// Menus > Tax rates (/menus/tax, migration 170): the tenant's tax rates
// (Standard 20%, Zero 0%, ...), each with its own % at a venue if it
// differs, one of them the default; and what every dish is charged per
// order type at a venue and revenue stream (shared/tax.js, the same rule
// the till, online ordering and the Deliveroo file use).
// Rates change with Menus manage; reading is open.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { rateKeys } from '@shared/amounts.js'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useOfficeVenue } from '@/components/layout/venue'
import { taxSentence } from '@/components/menus/menuWords'
import {
  Ask, Btn, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, PageHeader, Pick, Section, SortableRows, ViewOnly, inputCls,
} from '@/components/kit'

// A % box that keeps what is typed while focused.
function PctInput({ value, onChange, className, ...rest }) {
  return (
    <span className="flex items-center gap-2">
      <input inputMode="decimal" value={value ?? ''} className={cn(inputCls, 'w-24 tabular-nums', className)}
        onChange={e => onChange(rateKeys(e.target.value).slice(0, 6))} {...rest} />
      <span className="text-sm">%</span>
    </span>
  )
}
const pctOk = v => v !== '' && v != null && !Number.isNaN(Number(v)) && Number(v) >= 0 && Number(v) <= 100

function RateModal({ rate, venues, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const at = v => (rate?.values?.[v.id] != null ? String(Number(rate.values[v.id])) : '')
  const [name, setName] = useState(rate?.name || '')
  const [pct, setPct] = useState(rate ? String(Number(rate.rate)) : '')
  const [values, setValues] = useState(() => Object.fromEntries(venues.map(v => [v.id, at(v)])))
  const [made, setMade] = useState(null)   // the new rate, when its venues' % were refused
  const save = useMutation({
    mutationFn: async () => {
      const id = rate?.id ?? made ?? (await api.post('/tax-rates', { name: name.trim(), rate: Number(pct) })).id
      if (rate || made) await api.patch('/tax-rates/' + id, { name: name.trim(), rate: Number(pct) })
      else setMade(id)
      const changed = Object.fromEntries(venues.filter(v => (values[v.id] || '') !== at(v))
        .map(v => [v.id, values[v.id] === '' ? null : Number(values[v.id])]))
      if (Object.keys(changed).length) await api.put('/tax-rates/' + id + '/values', { values: changed })
    },
    onSuccess: () => onClose(),
    onSettled: () => qc.invalidateQueries({ queryKey: ['tax-rates'] }),
  })
  const bad = !name.trim() || !pctOk(pct) || venues.some(v => values[v.id] !== '' && !pctOk(values[v.id]))
  const dirty = name !== (rate?.name || '') || pct !== (rate ? String(Number(rate.rate)) : '') || venues.some(v => values[v.id] !== at(v))
  return (
    <Modal title={rate ? rate.name : 'New tax rate'} onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={bad || !dirty} onClick={() => save.mutate()} data-testid="rate-save">{rate ? 'Save' : 'Add the rate'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <div className="flex flex-wrap gap-4">
        <Field label="Name" className="flex-1 min-w-[12rem]"><input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Reduced" autoFocus={!rate} className={inputCls} /></Field>
        <Field label="How much"><PctInput value={pct} onChange={setPct} placeholder="5" aria-label="Rate %" /></Field>
      </div>
      {venues.length > 0 && (
        <Field group label="Different at a venue?" hint={'Leave one empty to use ' + (pctOk(pct) ? Number(pct) + '%' : 'the rate above') + ' there.'}>
          <div className="space-y-2">
            {venues.map(v => (
              <div key={v.id} className="flex items-center gap-3">
                <span className="flex-1 text-sm min-w-0 break-words">{v.name}</span>
                <PctInput value={values[v.id]} onChange={x => setValues(s => ({ ...s, [v.id]: x }))} placeholder={pctOk(pct) ? String(Number(pct)) : ''} aria-label={'% at ' + v.name} />
              </div>
            ))}
          </div>
        </Field>
      )}
      <ErrorNote error={save.error} />
    </Modal>
  )
}

function Rates({ data, canManage, onEdit }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)   // the rate to use where nothing is set
  const refresh = () => qc.invalidateQueries({ queryKey: ['tax-rates'] })
  const act = useMutation({ mutationFn: fn => fn(), onSuccess: () => setAsking(null), onSettled: refresh })
  return (
    <div className="space-y-3">
      {asking && (
        <Ask title={'Charge ' + asking.name + ', ' + Number(asking.rate) + '%, where nothing else is set?'} text="Every dish with no rate of its own, and none on its section or menu, changes to it."
          yes={'Yes, use ' + asking.name} busy={act.isPending} onYes={() => act.mutate(() => api.patch('/tax-rates/' + asking.id, { is_default: true }))} onNo={() => setAsking(null)} danger={false} testid="rate-default" />
      )}
      <ErrorNote error={act.error} />
      <SortableRows items={data.rates.filter(r => r.is_active)} locked={!canManage}
        onReorder={ids => act.mutate(() => api.put('/tax-rates/order', { ids }))}
        renderItem={r => {
          const local = data.venues.filter(v => r.values?.[v.id] != null)
          return (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-h-[52px]" data-testid="rate-row">
              <span className="text-xl font-extrabold tabular-nums w-16">{Number(r.rate)}%</span>
              <span className="flex-1 basis-40 min-w-0">
                <span className="text-base font-semibold flex flex-wrap items-center gap-2">{r.name}{r.is_default && <Chip>Used where nothing is set</Chip>}</span>
                {local.length > 0 && <span className="block text-sm text-muted-foreground">{local.map(v => v.name + ' ' + Number(r.values[v.id]) + '%').join(', ')}</span>}
              </span>
              {canManage && !r.is_default && <Btn kind="quiet" onClick={() => { act.reset(); setAsking(r) }}>Use where nothing is set</Btn>}
              {canManage && <IconBtn icon={Pencil} label={'Change ' + r.name} onClick={() => onEdit(r)} />}
              {canManage && !r.is_default && <ConfirmDelete label={'Remove ' + r.name} confirmLabel="Yes, remove it" onConfirm={() => act.mutate(() => api.delete('/tax-rates/' + r.id))} />}
            </div>
          )
        }} />
      <p className="text-sm text-muted-foreground">
        A dish uses its own rate, or its section&apos;s, or its menu&apos;s. Each of them can have a different one for an order type, a venue or a
        revenue stream: Take out at 0%, say. Set it in the menu, under Tax.
      </p>
    </div>
  )
}

const FROM = { dish: 'its own', section: 'from the section', menu: 'from the menu', default: '' }

function Charged({ data }) {
  const api = useApi()
  const office = useOfficeVenue()
  const [picked, setPicked] = useState('')
  const [streamId, setStreamId] = useState('')
  const [menuId, setMenuId] = useState('')
  const venueId = picked || (data.venues.some(v => v.id === office?.venueId) ? office.venueId : data.venues[0]?.id) || ''
  const streams = data.streams.filter(s => s.venue_id === venueId && s.is_active)
  const { data: menus = [] } = useQuery({ queryKey: ['menus'], queryFn: () => api.get('/menus') })
  const q = useQuery({
    queryKey: ['tax-check', venueId, streamId, menuId],
    queryFn: () => api.get('/tax-rates/check?venue_id=' + venueId + (streamId ? '&stream_id=' + streamId : '') + (menuId ? '&menu_id=' + menuId : '')),
    enabled: !!venueId,
  })
  const rateName = id => data.rates.find(r => r.id === id)?.name || ''
  const types = q.data?.order_types || []
  return (
    <Section title="What each dish is charged" hint="As the till, online ordering and the Deliveroo file work it out, from the menus as they are now, published or not.">
      <div className="flex flex-wrap gap-4">
        <Field label="At"><Pick value={venueId} label="Check venue" onChange={v => { setPicked(v); setStreamId(''); setMenuId('') }} options={data.venues.map(v => ({ value: v.id, label: v.name }))} /></Field>
        <Field label="On"><Pick value={menuId} label="Check menu" onChange={setMenuId}
          options={[{ value: '', label: 'Every menu here' }, ...menus.filter(m => !m.venue_id || m.venue_id === venueId).map(m => ({ value: m.id, label: m.name }))]} /></Field>
        {streams.length > 0 && <Field label="Sold through"><Pick value={streamId} label="Check revenue stream" onChange={setStreamId}
          options={[{ value: '', label: 'Online ordering or Deliveroo' }, ...streams.map(s => ({ value: s.id, label: s.name }))]} /></Field>}
      </div>
      <ErrorNote error={q.error} />
      {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {q.data && !q.data.menus.length && <p className="text-sm text-muted-foreground">No menus at this venue.</p>}
      {q.data?.menus.length > 0 && (
        <div className="overflow-auto rounded-xl max-h-[60vh] bg-background" data-testid="tax-check">
          <table className="w-full text-sm">
            <thead className="sticky top-0 bg-background z-10">
              <tr className="border-b">
                <th className="text-left px-4 py-3 font-semibold">Dish</th>
                {types.map(t => <th key={t.id} className="text-left px-3 py-3 font-semibold whitespace-nowrap">{t.name}</th>)}
              </tr>
            </thead>
            {q.data.menus.flatMap(m => m.sections.map(s => (
              <tbody key={m.id + s.id}>
                <tr><th scope="rowgroup" colSpan={types.length + 1} className="text-left px-4 pt-5 pb-1 text-sm font-extrabold">{s.title}<span className="font-normal text-muted-foreground"> in {m.name}</span></th></tr>
                {s.items.map(i => (
                  <tr key={i.id} className="border-t" data-testid="tax-check-row">
                    <td className="px-4 py-2.5">{i.name}</td>
                    {types.map(t => {
                      const r = i.rates[t.id]
                      return (
                        <td key={t.id} className="px-3 py-2.5 align-top">
                          <span className="block font-semibold tabular-nums">{Number(r.vat_rate)}%</span>
                          <span className="block text-xs text-muted-foreground">{[rateName(r.rate_id), FROM[r.from]].filter(Boolean).join(', ')}</span>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            )))}
          </table>
        </div>
      )}
    </Section>
  )
}

function MenuTax() {
  const api = useApi()
  const perm = usePermission('menus')
  const { canManage } = perm
  const [editing, setEditing] = useState(null)   // rate | 'new'
  const { data, isLoading, error } = useQuery({ queryKey: ['tax-rates'], queryFn: () => api.get('/tax-rates') })
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Tax rates" says={data ? taxSentence(data.rates) : ' '}>
        <ViewOnly perm={perm} />
        {canManage && data && <Btn kind="main" onClick={() => setEditing('new')} data-testid="rate-add"><Plus className="w-4 h-4" /> New rate</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-8">
          <ErrorNote error={error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {data && <>
            <Rates data={data} canManage={canManage} onEdit={setEditing} />
            {data.venues.length > 0 && <Charged data={data} />}
          </>}
        </div>
      </div>
      {editing && <RateModal rate={editing === 'new' ? null : editing} venues={data.venues} onClose={() => setEditing(null)} />}
    </div>
  )
}

export default inRole('menus', 'Tax rates', MenuTax)
