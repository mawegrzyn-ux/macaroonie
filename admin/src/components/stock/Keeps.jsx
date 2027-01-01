// src/components/stock/Keeps.jsx
//
// How long food keeps (docs/PROCESS_FLOWS.md 4.7, migration 450), a part of the
// Stock page's Settings: for an item or a prep recipe, once it is delivered,
// thawed, opened, cut, portioned or put out. The group's, set with Manage. A
// made batch keeps for what its recipe says, so it isn't here. What is changed
// counts for the next label: one printed already keeps its dates.
//
//   KeepsSettings({ venueId, canManage })
//   API GET | PUT /api/stock/keeps, DELETE /api/stock/keeps/:id; what there is to pick: GET .../venues/:id/ready/pickers

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick, Section, Segmented, pickedCls } from '@/components/kit'
import { ItemFinder, Spinner, whenDay } from '@/components/stock/shared'
import { KEEP_STATES, STATES, TOP_UPS, datesOf, keepProblem, keepWords, spanMins, spanParts } from '@shared/foodKeeps.js'

const UNITS = [{ value: 'minute', label: 'minutes' }, { value: 'hour', label: 'hours' }, { value: 'day', label: 'days' }]
const byName = (x, q) => x.name.toLowerCase().includes(q.trim().toLowerCase())
const capital = t => t[0].toUpperCase() + t.slice(1)

/** A length of time as a number and its unit; nothing typed is null. */
function Span({ value, onChange, units = UNITS, label, testid }) {
  return (
    <span className="flex items-center gap-2">
      <NumberBox value={value.n} decimals={1} onChange={n => onChange({ ...value, n })} ariaLabel={label} />
      <Pick value={value.unit} onChange={unit => onChange({ ...value, unit })} label={label + ', unit'} options={units} data-testid={testid} />
    </span>
  )
}

function KeepWindow({ venueId, keep, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: p, error } = useQuery({ queryKey: ['stock', venueId, 'ready-pickers'], queryFn: () => api.get(`/stock/venues/${venueId}/ready/pickers`), staleTime: 60_000 })
  const [thing, setThing] = useState(keep ? { kind: keep.kind, id: keep.item_id || keep.recipe_id, name: keep.name } : null)
  const [state, setState] = useState(keep?.state || '')
  const [wait, setWait] = useState(keep?.ready_after_mins ? spanParts(keep.ready_after_mins) : { n: null, unit: 'hour' })
  const [until, setUntil] = useState(keep?.end_of_day ? 'day' : 'time')
  const [keeps, setKeeps] = useState(keep ? (keep.end_of_day ? { n: keep.keeps_mins / 1440, unit: 'day' } : spanParts(keep.keeps_mins)) : { n: null, unit: 'day' })
  const [from, setFrom] = useState(keep?.ready_after_mins ? keep.counted_from : 'ready')
  const [topUp, setTopUp] = useState(keep?.top_up || '')
  const body = thing && state && keeps.n != null ? {
    [thing.kind === 'item' ? 'item_id' : 'recipe_id']: thing.id, state, ready_after_mins: wait.n > 0 ? spanMins(wait.n, wait.unit) : 0,
    keeps_mins: spanMins(keeps.n, until === 'day' ? 'day' : keeps.unit), end_of_day: until === 'day', counted_from: wait.n > 0 ? from : 'start', top_up: topUp || null,
  } : null
  const problem = body && keepProblem(body)
  const save = useMutation({ mutationFn: () => api.put('/stock/keeps', body), onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock'] }); onClose() } })
  const now = new Date()
  const d = body && !problem ? datesOf({ keep: body, started_at: now, now, state, zone: Intl.DateTimeFormat().resolvedOptions().timeZone }) : null
  const states = KEEP_STATES.filter(k => thing?.kind !== 'recipe' || k !== 'delivered')
  return (
    <Modal title={thing ? 'How long ' + thing.name + ' keeps' : 'How long does something keep?'} onClose={onClose} testid="keep-window"
      footer={<><Btn kind="main" disabled={!body || !!problem} busy={save.isPending} onClick={() => save.mutate()} data-testid="keep-save">Save</Btn><Btn onClick={onClose}>Cancel</Btn>{save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}</>}>
      <ErrorNote error={error} />
      {!thing ? (!p ? !error && <Spinner /> : (
        <Field label="What is it?" group>
          <ItemFinder items={p.things} idOf={t => t.kind + t.id} match={byName} scan={false} placeholder="Name" more={t => (t.kind === 'recipe' ? 'Prep recipe' : 'Item')} testid="keep-search" pickTestid="keep-pick"
            onPick={t => { setThing(t); setState(t.storage === 'frozen' ? 'thawed' : 'opened') }} />
        </Field>
      )) : (
        <>
          {!keep && <Btn kind="quiet" className="-ml-3" onClick={() => setThing(null)}>Pick something else</Btn>}
          <Field label="Once it is" group>
            <div className="flex flex-wrap gap-2" data-testid="keep-states">
              {(keep ? [keep.state] : states).map(k => <Btn key={k} aria-pressed={state === k} className={cn(state === k && pickedCls)} onClick={() => setState(k)} data-state={k}>{STATES[k].label}</Btn>)}
            </div>
          </Field>
          {state !== 'delivered' && <Field label="Ready after (optional)" hint="For food that has to wait first, as in a fridge to thaw." group><Span value={wait} onChange={setWait} label="Ready after" testid="keep-wait-unit" /></Field>}
          <Field label="Keeps for" group>
            <span className="flex flex-wrap items-center gap-3">
              <Span value={until === 'day' ? { ...keeps, unit: 'day' } : keeps} onChange={setKeeps} units={until === 'day' ? UNITS.slice(2) : UNITS} label="Keeps for" testid="keep-unit" />
              <Segmented value={until} onChange={v => { setUntil(v); if (v === 'day') setKeeps(k => ({ n: Number.isInteger(k.n) && k.unit === 'day' ? k.n : null, unit: 'day' })) }} label="Until" testid="keep-until"
                options={[{ value: 'time', label: 'To the minute' }, { value: 'day', label: 'To the end of the day' }]} />
            </span>
          </Field>
          {until === 'day' && <p className="text-[13px] text-muted-foreground">0 days is the end of the same day.</p>}
          {wait.n > 0 && (
            <Field label="Count it from" group>
              <Segmented value={from} onChange={setFrom} label="Count it from" testid="keep-from" options={[{ value: 'ready', label: 'When it is ready' }, { value: 'start', label: 'When it starts' }]} />
            </Field>
          )}
          <Field label="Topping up a container of it">
            <Pick value={topUp} onChange={setTopUp} label="Topping up" className="w-full" data-testid="keep-top-up" options={[{ value: '', label: 'Say nothing on the label' }, ...Object.entries(TOP_UPS).map(([value, label]) => ({ value, label }))]} />
          </Field>
          {problem ? <p className="text-sm text-amber-800" data-testid="keep-problem">{problem}.</p> : d && (
            <div className="rounded-xl bg-muted px-4 py-3 text-sm space-y-1" data-testid="keep-example">
              <p className="font-semibold">{capital(keepWords(body))}.</p>
              <p>{STATES[state].did} now: {d.ready_at ? 'ready ' + whenDay(d.ready_at) + ', ' : ''}use by {whenDay(d.use_by)}.</p>
            </div>
          )}
        </>
      )}
    </Modal>
  )
}

export function KeepsSettings({ venueId, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, error } = useQuery({ queryKey: ['stock', 'keeps'], queryFn: () => api.get('/stock/keeps') })
  const [open, setOpen] = useState(null)   // {} a new one, or a keep
  const gone = useMutation({ mutationFn: id => api.delete('/stock/keeps/' + id), onSuccess: () => qc.invalidateQueries({ queryKey: ['stock'] }) })
  return (
    <>
      <Section title="How long food keeps" hint="For every venue. It works out the dates on kitchen labels." bodyClass="p-0 space-y-0" testid="stock-keeps"
        actions={canManage && <Btn onClick={() => setOpen({})} data-testid="keep-add"><Plus className="w-4 h-4" />Add</Btn>}>
        {error && <div className="p-4"><ErrorNote error={error} /></div>}
        {!data ? !error && <div className="px-4"><Spinner /></div> : (
          <div className="divide-y">
            {data.keeps.map(k => (
              <div key={k.id} className="px-4 py-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="keep-row" data-name={k.name} data-state={k.state}>
                <span className="flex-1 min-w-[12rem]"><span className="font-semibold">{k.name}, {STATES[k.state].past}</span>
                  <span className="block">{capital(keepWords(k))}.{k.top_up ? ' ' + TOP_UPS[k.top_up] + '.' : ''}</span></span>
                {canManage && <><IconBtn icon={Pencil} label={'Change ' + k.name + ', ' + STATES[k.state].past} onClick={() => setOpen(k)} data-testid="keep-edit" /><ConfirmDelete onConfirm={() => gone.mutate(k.id)} disabled={gone.isPending} message="The next label has no use-by until you say again." /></>}
              </div>
            ))}
            {!data.keeps.length && <p className="p-4 text-sm text-muted-foreground" data-testid="keep-none">Nobody has said yet, so a label for thawed, opened or cut food leaves its use-by empty.{canManage ? ' Start with what you thaw every day.' : ''}</p>}
            {gone.error && <div className="p-4"><ErrorNote error={gone.error} /></div>}
          </div>
        )}
      </Section>
      <p className="text-[13px] text-muted-foreground">Macaroonie doesn&apos;t know what is safe: use your food safety plan, and what the pack says once it is opened. How long a batch you made keeps is in its recipe. A change counts for the next label, not for one already printed.</p>
      {open && <KeepWindow venueId={venueId} keep={open.id ? open : null} onClose={() => setOpen(null)} />}
    </>
  )
}
