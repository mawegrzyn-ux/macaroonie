// src/components/purchasing/kitchenAsk.jsx
//
// Asking the central kitchen, on the Order tab of Supplier orders
// (inventory.central-kitchen, docs/INVENTORY.md 6.5): each kitchen that
// supplies the venue with its next day, what was asked for and where it is,
// and the form (AskWindow): the day, each item's amount in its own units,
// Suggest, a note, one button. Not a supplier order: no price and no
// approval. Loaded on demand from orderHome.jsx.
//
//   KitchenAsks({ venueId })
//   API GET /api/purchasing/venues/:id/kitchens and what is under it; PUT /kitchen-asks/:id, POST .../cancel

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChefHat, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { noAnswer } from '@/components/kit/rules'
import { Ask, Btn, Chip, ErrorNote, Field, Modal, Note, Pick, SaveError, Section, inputCls, useSaveKey } from '@/components/kit'
import { QtyUnit, Spinner, qty } from '@/components/stock/shared'
import { count, dayName } from '@/components/stock/stockWords'
import { STATE_TONE, itemsWords, lineWords, shortWords, typedFrom } from '@/components/stock/kitchenWords'
import { ASK_STATES } from '@shared/centralKitchen.js'
import { OpenRow, Sub } from './orderHome'

const useKitchens = venueId => {
  const api = useApi()
  return useQuery({ queryKey: ['kitchen-asks', venueId], queryFn: () => api.get(`/purchasing/venues/${venueId}/kitchens`), enabled: !!venueId })
}

export function KitchenAsks({ venueId }) {
  const { data, error } = useKitchens(venueId)
  const [open, setOpen] = useState(null) // { kitchen_id, ask_id }
  if (error) return <ErrorNote error={error} />
  if (!data || (!data.kitchens.length && !data.asks.length)) return null
  return (
    <Section title="From the central kitchen" bodyClass="p-0 space-y-0" testid="kitchen-asks">
      <div className="divide-y bg-background">
        {data.kitchens.map(k => (
          <OpenRow key={k.id} icon={ChefHat} title={'Ask ' + k.name} testid="kitchen-ask-new" id={k.id} disabled={!data.can_ask} action={data.can_ask ? 'Ask' : ''} onOpen={() => setOpen({ kitchen_id: k.id })}>
            <Sub>{count(k.item_count, 'item')}{k.next ? '. Next ' + dayName(k.next.day) + ', ' + k.next.by : ''}</Sub>
          </OpenRow>
        ))}
        {data.asks.map(a => {
          const short = shortWords(a)
          return (
            <OpenRow key={a.id} title={a.from_name + ', ' + dayName(a.day)} testid="kitchen-asked" id={a.id} onOpen={() => setOpen({ kitchen_id: a.kitchen_id, ask_id: a.id })} action={a.can_change && data.can_ask ? 'Change' : 'Look'}
              chip={<Chip tone={STATE_TONE[a.state]}>{ASK_STATES[a.state]}</Chip>}>
              <Sub>{itemsWords(a.lines)}</Sub>
              {short && <Sub className="text-amber-800" data-testid="kitchen-asked-short">{short}{a.closed_note ? '. ' + a.closed_note : ''}</Sub>}
            </OpenRow>
          )
        })}
      </div>
      {open && <AskWindow key={open.kitchen_id + (open.ask_id || '')} venueId={venueId} open={open} onOpen={setOpen} onClose={() => setOpen(null)} />}
    </Section>
  )
}

function AskWindow({ venueId, open, onOpen, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [picked, setPicked] = useState(null)
  const [typed, setTyped] = useState(open.typed || {})
  const [note, setNote] = useState(open.note ?? null)
  const [why, setWhy] = useState({})
  const [filled, setFilled] = useState(null)
  const [cancelling, setCancelling] = useState(false)
  const saveKey = useSaveKey(venueId)
  const query = d => '?' + new URLSearchParams({ ...(d ? { day: d } : {}), ...(open.ask_id ? { ask_id: open.ask_id } : {}) })
  const base = `/purchasing/venues/${venueId}/kitchens/${open.kitchen_id}`
  const { data, error, isFetchedAfterMount } = useQuery({
    queryKey: ['kitchen-asks', venueId, open.kitchen_id, open.ask_id || 'new', picked], queryFn: () => api.get(base + query(picked)), placeholderData: x => x, refetchOnMount: 'always', refetchOnWindowFocus: false,
  })
  const [first, setFirst] = useState(null)
  // As it was when it opened: a copy read again under it never takes what is typed, and its version is what is sent.
  if (data && isFetchedAfterMount && !first) setFirst(data)
  const ask = first?.ask || null
  const locked = !!first && (!first.can_ask || (!!ask && !ask.can_change))
  const had = new Map((ask?.lines || []).map(l => [l.item_id, l]))
  const rows = data?.items || []
  const of = i => typed[i.item_id] ?? (had.has(i.item_id) ? typedFrom(had.get(i.item_id).qty_base, i) : { qty: null, unit: i.default_unit })
  const day = picked || data?.day
  const words = note ?? ask?.note ?? ''
  const lines = rows.map(i => ({ i, t: of(i) })).filter(x => Number(x.t.qty) > 0)
  const set = (i, patch) => { setTyped(x => ({ ...x, [i.item_id]: { ...of(i), ...patch } })); setWhy(w => { const { [i.item_id]: _, ...rest } = w; return rest }) }
  const done = () => { qc.invalidateQueries({ queryKey: ['kitchen-asks', venueId] }); qc.invalidateQueries({ queryKey: ['stock'] }); onClose() }
  const save = useMutation({
    mutationFn: () => {
      const body = { day, note: words.trim() || null, lines: lines.map(({ i, t }) => ({ item_id: i.item_id, qty: Number(t.qty), unit: t.unit })) }
      return ask ? api.put('/purchasing/kitchen-asks/' + ask.id, { ...body, version: ask.version }) : api.post(base + '/asks', { ...body, save_key: saveKey.now() })
    },
    onSuccess: done,
    onError: err => { if (!noAnswer(err)) qc.invalidateQueries({ queryKey: ['kitchen-asks', venueId], exact: true }) },
  })
  const cancel = useMutation({ mutationFn: () => api.post(`/purchasing/kitchen-asks/${ask.id}/cancel`, { version: ask.version }), onSuccess: done })
  const suggest = useMutation({
    mutationFn: () => api.get(base + '/suggest' + query(day)),
    onSuccess: s => {
      // Only where nothing is typed: a person's own figure stands.
      const fill = s.lines.filter(l => Number(l.qty) > 0 && !(Number(of(rows.find(i => i.item_id === l.item_id) || l).qty) > 0))
      setTyped(x => ({ ...x, ...Object.fromEntries(fill.map(l => [l.item_id, { qty: l.qty, unit: l.unit }])) }))
      setWhy(Object.fromEntries(fill.map(l => [l.item_id, l.summary])))
      setFilled(fill.length)
    },
  })
  const code = save.error?.body?.code || save.error?.code
  const already = save.error?.body?.ask_id || save.error?.ask_id
  const dirty = Object.keys(typed).length > 0 || note != null || (!!picked && picked !== first?.day)
  const name = first?.kitchen.name
  return (
    <Modal title={ask ? name + ', ' + dayName(ask.day) : 'Ask ' + (name || 'the kitchen')} onClose={onClose} dirty={dirty && !locked} saving={save.isPending || cancel.isPending} testid="kitchen-ask-window"
      footer={!first || locked ? <Btn onClick={onClose}>Close</Btn> : <>
        <Btn kind="main" busy={save.isPending} disabled={!lines.length || !day || (!!ask && !dirty)} onClick={() => save.mutate()} data-testid="kitchen-ask-save">
          {ask ? 'Save changes' : lines.length ? 'Ask for ' + count(lines.length, 'item') : 'Ask'}
        </Btn>
        <Btn disabled={save.isPending} onClick={onClose}>{ask ? 'Keep it as it was' : 'Cancel'}</Btn>
      </>}>
      {!first ? (error ? <ErrorNote error={error} /> : <Spinner />) : (
        <>
          {ask && <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={STATE_TONE[ask.state]}>{ASK_STATES[ask.state]}</Chip>Asked by {ask.asked_by || 'someone'}</p>}
          {ask?.why_not && ask.state !== 'cancelled' && <Note testid="kitchen-ask-why">{ask.why_not}</Note>}
          {locked ? (
            <ul className="divide-y rounded-xl border">
              {(ask?.lines || []).map(l => <li key={l.item_id} className="px-3 py-2 text-sm"><span className="font-semibold">{l.name}</span><span className="block text-[13px] text-muted-foreground">{lineWords(l)}</span></li>)}
            </ul>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3">
                <Field label="For" className="min-w-[14rem] flex-1">
                  <Pick value={day || ''} onChange={setPicked} label="For" className="w-full" data-testid="kitchen-ask-day"
                    options={[...(day && !data.days.some(d => d.day === day) ? [{ value: day, label: dayName(day) }] : []), ...data.days.map(d => ({ value: d.day, label: dayName(d.day) + ', ' + d.by }))]} />
                </Field>
                {data.sees_stock && <Btn className="h-12" busy={suggest.isPending} onClick={() => suggest.mutate()} data-testid="kitchen-ask-suggest"><Sparkles className="w-4 h-4" />Suggest</Btn>}
              </div>
              <ErrorNote error={suggest.error} />
              {filled === 0 && !suggest.isPending && <p className="text-sm text-muted-foreground" role="status">Nothing more to suggest: there is enough, it has an amount already, or nothing says how much you use.</p>}
              <div className="rounded-xl border divide-y">
                {rows.map(i => {
                  const t = of(i)
                  const facts = [
                    data.sees_stock && (i.on_hand == null ? 'not counted yet' : qty(i.on_hand, i.base_unit) + ' on hand'), i.on_order > 0 && qty(i.on_order, i.base_unit) + ' on its way',
                    i.par_base != null && 'usual ' + qty(i.par_base, i.base_unit), i.last && 'last time ' + i.last.qty + ' ' + i.last.unit,
                  ].filter(Boolean).join(', ')
                  return (
                    <div key={i.item_id} className="px-3 py-2.5 flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="kitchen-ask-line" data-name={i.name}>
                      <span className="flex-1 min-w-[10rem] text-sm font-semibold">{i.name}
                        {facts && <span className="block text-[13px] font-normal text-muted-foreground">{facts}</span>}
                        {i.gone && <span className="block text-[13px] font-normal text-amber-800">No longer supplied. What you asked for still stands.</span>}
                        {why[i.item_id] && <span className="block text-[13px] font-normal text-sky-900" data-testid="kitchen-ask-suggested">Suggested. {why[i.item_id]}</span>}
                      </span>
                      <QtyUnit className="w-full sm:w-auto" qty={t.qty} unit={t.unit} units={i.units} label={i.name} onQty={v => set(i, { qty: v })} onUnit={u => set(i, { unit: u })} qtyTestid="kitchen-ask-qty" />
                    </div>
                  )
                })}
                {!rows.length && <p className="p-4 text-sm text-muted-foreground">This kitchen supplies nothing at the moment.</p>}
              </div>
              <Field label="Note (optional)">
                <input value={words} onChange={e => setNote(e.target.value)} maxLength={500} className={inputCls} placeholder="e.g. Party of 40 on Saturday" />
              </Field>
              <SaveError error={save.error} also="Ask for this as well" busy={save.isPending} onAlso={() => { saveKey.next(); save.mutate() }} />
              {code === 'already_asked' && already && <Btn onClick={() => onOpen({ kitchen_id: open.kitchen_id, ask_id: already, typed, note })} data-testid="kitchen-ask-open-other">Open that request, with your amounts</Btn>}
              {['changed_meanwhile', 'too_late'].includes(code) && <Btn onClick={done}>Close and look again</Btn>}
            </>
          )}
          {ask?.can_cancel && first.can_ask && (cancelling
            ? <Ask title="Cancel this request?" text={name + ' won\'t send any of it.'} yes="Yes, cancel it" no="Keep it" testid="kitchen-ask-cancel-ask" busy={cancel.isPending} error={cancel.error} onNo={() => setCancelling(false)} onYes={() => cancel.mutate()} />
            : <Btn kind="quiet" className="-ml-3 h-12" onClick={() => setCancelling(true)} data-testid="kitchen-ask-cancel">Cancel this request</Btn>)}
        </>
      )}
    </Modal>
  )
}
