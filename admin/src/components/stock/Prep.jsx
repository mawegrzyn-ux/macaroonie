// src/components/stock/Prep.jsx
//
// The Stock page's Prep tab (inventory.production and inventory.labels,
// migrations 414 and 415): logging a batch of a prep recipe the group keeps as
// stock (Stock use), what is kept with how much there is, the batches of the
// last seven days (undone by whoever logged one that day, or Manage), which
// prep recipes are kept (Manage; off to begin with), and food labels (a
// guest's in LabelWindow; a batch's tubs and what was thawed, opened or cut,
// with the list of what is ready and until when, in Ready.jsx). What a batch
// takes off is said before it is saved.
//
// At the top, when the group said how much to have ready: today's list (PrepList.jsx).
//
//   Prep({ venueId, onGo })
//   API GET /api/stock/venues/:id/production, POST .../production/preview, POST .../production,
//       POST /api/stock/production/:id/undo, PUT /api/stock/production/recipes/:id

import { lazy, Suspense, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChefHat, Check, Printer, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Modal, Note, NumberBox, Pick, SaveError, Section, inputCls, useSaveKey } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { HowItWorks, QtyUnit, Spinner, StockHead, lookAgain, pounds, qty, when } from '@/components/stock/shared'
import { ReadyList, ReadyWindow, TubsWindow, useReady } from '@/components/stock/Ready'
import { PrepList } from '@/components/stock/PrepList'
import { batchAmount, batchTubs, count, names, prepSays, readySays } from '@/components/stock/stockWords'
import { CONTAINERS_MAX } from '@shared/foodKeeps.js'

const LabelWindow = lazy(() => import('@/components/stock/LabelWindow'))

function useProduction(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'production'], queryFn: () => api.get(`/stock/venues/${venueId}/production?days=15`), enabled: !!venueId })
}

/** How much of a batch there is to make (base units) as a person would type it: 2500 g as 2.5 kg. */
const startOf = ({ base, base_unit: b, batches, tubs = 1 }, k) => (batches || tubs > 1 ? { amount: batches || 1, unit: 'batch', tubs } : !(base > 0) ? null : b === 'g' || b === 'ml' ? (base >= 1000 ? { amount: base / 1000, unit: b === 'g' ? 'kg' : 'l' } : { amount: base, unit: b }) : { amount: base, unit: k?.unit || 'batch' })

/** Logging a batch in a window, filled in: { recipe_id, base, base_unit } from the central kitchen's list (Kitchen.jsx), { recipe_id, batches, tubs } from today's. */
export function LogBatchWindow({ venueId, start, onClose }) {
  const { data, error } = useProduction(venueId)
  const ready = useReady(venueId)
  const [label, setLabel] = useState(false)
  const [typed, setTyped] = useState(false)
  const [made, setMade] = useState(null)
  const tubs = made && batchTubs(ready.data, made.id)
  const k = data?.kept.find(x => x.recipe_id === start.recipe_id)
  return (
    <>
      <Modal title={k ? 'Log a batch of ' + k.name : 'Log a batch'} onClose={onClose} dirty={typed && !made} testid="prep-log-window" footer={<Btn kind={made ? 'main' : undefined} onClick={onClose} data-testid="prep-log-done">{made ? 'Done' : 'Close'}</Btn>}>
        {made ? (
          <Note tone="done" testid="prep-saved">
            <p className="font-semibold inline-flex items-center gap-1"><Check className="w-4 h-4" />Made: {batchAmount(made)} of {made.name}.</p>
            <p>{made.again ? 'Your last try did get there, so it is logged once. ' : ''}If it was a mistake, undo it on Stock, Prep.</p>
            {tubs && <span className="block pt-2"><Btn onClick={() => setLabel(true)} data-testid="prep-saved-label"><Printer className="w-4 h-4" />Print its label</Btn></span>}
          </Note>
        ) : !data ? (error ? <ErrorNote error={error} /> : <Spinner />) : k ? <div onChange={() => setTyped(true)}><LogBatch venueId={venueId} kept={[k]} start={startOf(start, k)} onMade={setMade} /></div>
          : <p className="text-sm">It isn&apos;t kept as stock any more.</p>}
      </Modal>
      {label && tubs && <TubsWindow venueId={venueId} group={tubs} onClose={() => setLabel(false)} />}
    </>
  )
}

/** Logging a batch: which, how much came out, and what it takes off stock. start: { amount, unit, tubs } to begin with; in a window, onMade(batch). */
function LogBatch({ venueId, kept, labelOf, start = null, onMade }) {
  const api = useApi()
  const qc = useQueryClient()
  const [id, setId] = useState('')
  const [amount, setAmount] = useState(start?.amount ?? 1)
  const [unit, setUnit] = useState(start?.unit ?? 'batch')
  const [batches, setBatches] = useState(null)
  const [at, setAt] = useState('')
  const [tubs, setTubs] = useState(Math.min(start?.tubs || 1, CONTAINERS_MAX))
  const [last, setLast] = useState(null)
  const saveKey = useSaveKey(venueId)
  const picked = kept.find(k => k.recipe_id === id) || (kept.length === 1 ? kept[0] : null)
  const body = picked && amount > 0 ? {
    recipe_id: picked.recipe_id, qty: Number(amount), unit, ...(unit !== 'batch' && batches > 0 ? { batches: Number(batches) } : {}), ...(at ? { made_at: new Date(at).toISOString() } : {}),
  } : null
  const preview = useQuery({
    queryKey: ['stock', venueId, 'production-preview', body], queryFn: () => api.post(`/stock/venues/${venueId}/production/preview`, body), enabled: !!body, retry: false, staleTime: 30_000,
  })
  const pv = preview.data
  useUnsavedWork(!!id && (amount !== 1 || unit !== 'batch' || !!at))
  const reset = () => { setAmount(1); setUnit('batch'); setBatches(null); setAt(''); setTubs(1) }
  const save = useMutation({
    mutationFn: () => api.post(`/stock/venues/${venueId}/production`, { ...body, containers: tubs, save_key: saveKey.now() }),
    onSuccess: row => { saveKey.next(); reset(); setId(''); setLast(row); onMade?.(row); qc.invalidateQueries({ queryKey: ['stock', venueId] }) },
    onError: err => lookAgain(qc, err, venueId, 'production'),
  })
  return (
    <Section title="Log a batch" testid="prep-log">
      {last && (
        <Note tone="done" testid="prep-saved">
          <span className="font-semibold inline-flex items-center gap-1"><Check className="w-4 h-4" />Made: {batchAmount(last)} of {last.name}.</span>{' '}
          {last.again ? 'Your last try did get there, so it is logged once. ' : ''}If it was a mistake, undo it in the list below.
          {labelOf?.(last) && <span className="block pt-2"><Btn onClick={labelOf(last)} data-testid="prep-saved-label"><Printer className="w-4 h-4" />Print its label</Btn></span>}
        </Note>
      )}
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <div className="flex flex-wrap gap-3">
          <Field label="What did you make?" className="min-w-[14rem]">
            <Pick value={picked?.recipe_id || ''} onChange={v => { save.reset(); setLast(null); setId(v); reset() }} label="What did you make?" className="w-full" data-testid="prep-recipe"
              options={[...(kept.length === 1 ? [] : [{ value: '', label: 'Pick a prep recipe' }]), ...kept.map(k => ({ value: k.recipe_id, label: k.name }))]} />
          </Field>
          {picked && (
            <Field label="How much came out?" group>
              <QtyUnit qty={amount} unit={unit} units={[{ key: 'batch', label: amount === 1 ? 'batch' : 'batches' }, ...picked.units.map(u => ({ key: u, label: u }))]}
                onQty={setAmount} onUnit={u => { setUnit(u); setBatches(null) }} label={picked.name} qtyTestid="prep-qty" unitTestid="prep-unit" />
            </Field>
          )}
        </div>
        {picked && (
          <>
            <p className="text-sm text-muted-foreground">A batch is {picked.makes} {picked.unit}, by its recipe.</p>
            <div className="flex flex-wrap gap-3">
              {unit !== 'batch' && (
                <Field label="Batches of ingredients used" hint={'Leave it empty when it came out as the recipe says.'}>
                  <input inputMode="decimal" className={cn(inputCls, 'w-28')} value={batches ?? ''} onChange={e => setBatches(e.target.value.replace(/[^\d.]/g, ''))} data-testid="prep-batches" />
                </Field>
              )}
              <Field label="Tubs or trays" hint="Each goes on the kitchen's list.">
                <NumberBox value={tubs} min={1} max={CONTAINERS_MAX} onChange={v => setTubs(v || 1)} ariaLabel="How many tubs or trays" />
              </Field>
              <Field label="Made" hint="Empty means now.">
                <input type="datetime-local" className={cn(inputCls, 'w-auto')} value={at} onChange={e => setAt(e.target.value)} data-testid="prep-at" />
              </Field>
            </div>
          </>
        )}
        {preview.error ? <ErrorNote error={preview.error} /> : body && (
          <div className="rounded-xl bg-muted px-4 py-3 text-sm space-y-1 min-h-[3.25rem]" data-testid="prep-preview">
            {!pv ? <p className="text-muted-foreground">Working out what it takes off stock</p> : (
              <>
                <p><span className="font-semibold">Puts on stock:</span> {qty(pv.qty_base, pv.base_unit)} of {pv.name}{pv.cost != null ? ', which cost ' + pounds(pv.cost) + ' to make' : ''}.</p>
                <p><span className="font-semibold">Takes off stock:</span> {names(pv.items.map(i => qty(i.qty_base, i.base_unit) + ' of ' + i.name), 20)}.</p>
                {pv.gaps.map(g => <p key={g} className="text-[13px] text-amber-800" data-testid="prep-gap">{g}</p>)}
                {pv.unpriced > 0 && <p className="text-[13px] text-amber-800">What it cost isn&apos;t known: {count(pv.unpriced, 'ingredient')} in it {pv.unpriced === 1 ? 'has' : 'have'} no price.</p>}
              </>
            )}
          </div>
        )}
        <Btn kind="main" busy={save.isPending} disabled={!body || !!preview.error} onClick={() => save.mutate()} data-testid="prep-save">Log the batch</Btn>
      </ReadOnlyFieldset>
      <SaveError error={save.error} also="Log this as well" busy={save.isPending} onAlso={() => { saveKey.next(); save.mutate() }} />
    </Section>
  )
}

function BatchRow({ b, act, onLabel = null }) {
  const [asking, setAsking] = useState(false)
  const off = !!b.undone_at
  return (
    <div className="px-4 py-3 text-sm space-y-1.5" data-testid="prep-row" data-name={b.name}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn('flex-1 min-w-[10rem]', off && 'text-muted-foreground line-through')}><span className="font-semibold">{b.name}</span>, {batchAmount(b)}</span>
        {off && <Chip testid="prep-undone">Undone</Chip>}
        {b.cost != null && !off && <span className="tabular-nums font-semibold">{pounds(b.cost)}</span>}
      </div>
      <p className="text-[13px] text-muted-foreground">
        {when(b.made_at)}{b.made_by ? ' by ' + b.made_by : ''}{off ? ', undone' + (b.undone_by ? ' by ' + b.undone_by : '') : b.use_by ? '. Use by ' + when(b.use_by) : ''}. Took {names(b.items.map(i => qty(i.qty_base, i.base_unit) + ' of ' + i.name), 6)}.
      </p>
      {b.gaps.map(g => <p key={g} className="text-[13px] text-amber-800">{g}</p>)}
      {!off && !asking && (
        <div className="flex flex-wrap items-center gap-1 -ml-3">
          {onLabel && <Btn kind="quiet" onClick={onLabel} data-testid="prep-label"><Printer className="w-4 h-4" />Label</Btn>}
          {b.can_undo && <Btn kind="quiet" onClick={() => { act.reset(); setAsking(true) }} data-testid="prep-undo"><Undo2 className="w-4 h-4" />Undo</Btn>}
        </div>
      )}
      {asking && (
        <Ask title="Undo this batch?" text="It comes off stock and what went into it goes back on, as if it was never made. It stays in the list as undone." yes="Yes, undo it" no="Keep it" testid="prep-undo-ask"
          busy={act.isPending} error={act.error} onNo={() => setAsking(false)} onYes={() => act.mutate(b.id, { onSuccess: () => setAsking(false) })} />
      )}
    </div>
  )
}

/** What is kept as stock, and for Manage what else could be. */
function Kept({ venueId, data }) {
  const api = useApi()
  const qc = useQueryClient()
  const [stopping, setStopping] = useState(null)
  const [adding, setAdding] = useState('')
  const set = useMutation({
    mutationFn: ({ id, keep }) => api.put('/stock/production/recipes/' + id, { keep }),
    onSuccess: () => { setStopping(null); setAdding(''); qc.invalidateQueries({ queryKey: ['stock'] }) },
  })
  const other = data.others.find(o => o.recipe_id === adding)
  return (
    <Section title="Kept as stock" hint={data.kept.length ? 'At every venue. A dish that uses one takes it from here, not its ingredients.' : null} bodyClass="p-0 space-y-0" testid="prep-kept">
      <div className="divide-y">
        {data.kept.map(k => (
          <div key={k.recipe_id} className="px-4 py-3 text-sm space-y-2" data-testid="prep-kept-row" data-name={k.name}>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="flex-1 min-w-[10rem] font-semibold">{k.name}</span>
              <span className="tabular-nums">{k.on_hand == null ? 'Not counted yet' : qty(k.on_hand, k.base_unit) + (k.on_hand < 0 ? ', below zero' : '')}{k.value != null && k.on_hand != null ? ', worth ' + pounds(k.value) : ''}</span>
              {data.can_manage && stopping !== k.recipe_id && <Btn kind="quiet" onClick={() => { set.reset(); setStopping(k.recipe_id) }} data-testid="prep-stop">Stop keeping it</Btn>}
            </div>
            <p className="text-[13px] text-muted-foreground">{k.last_made_at ? 'Last made ' + when(k.last_made_at) + '.' : 'None logged here yet.'}{k.shelf_life_hours ? ' Keeps for ' + count(k.shelf_life_hours, 'hour') + '.' : ''}</p>
            {stopping === k.recipe_id && (
              <Ask title={'Stop keeping ' + k.name + ' as stock?'} text="At every venue, dishes sold from now on take its ingredients off stock again. What is left stays on your stock list until a full count finds none, so use it up or log it as waste. What was logged stays as it is." yes="Yes, stop" no="Keep it"
                testid="prep-stop-ask" busy={set.isPending} error={set.error} onNo={() => setStopping(null)} onYes={() => set.mutate({ id: k.recipe_id, keep: false })} />
            )}
          </div>
        ))}
        {data.can_manage && data.others.length > 0 && (
          <div className="px-4 py-3 space-y-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Keep another prep recipe as stock" className="min-w-[14rem]">
                <Pick value={adding} onChange={v => { set.reset(); setAdding(v) }} label="Keep another prep recipe as stock" className="w-full" data-testid="prep-keep-pick" options={[{ value: '', label: 'Pick one' }, ...data.others.map(o => ({ value: o.recipe_id, label: o.name }))]} />
              </Field>
              <Btn disabled={!other || !!other.problem} busy={set.isPending && !stopping} onClick={() => set.mutate({ id: adding, keep: true })} data-testid="prep-keep">Keep it as stock</Btn>
            </div>
            {other && <p className={cn('text-sm', other.problem ? 'text-amber-800' : 'text-muted-foreground')}>{other.problem ? other.problem + '.' : 'From now on, at every venue, each batch of it has to be logged here. Dishes sold take the batch. Count what you have of it now, at each venue: until it is counted, how much there is isn\'t known.'}</p>}
            {!stopping && <ErrorNote error={set.error} />}
          </div>
        )}
      </div>
    </Section>
  )
}

export default function Prep({ venueId, onGo }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useProduction(venueId)
  const ready = useReady(venueId)
  const [guest, setGuest] = useState(false)
  const [batch, setBatch] = useState(null)   // the batch whose tubs' label is open
  const [labelling, setLabelling] = useState(null)   // {} any food, or a line of today's list
  const [making, setMaking] = useState(null)   // a line made as a batch
  const act = useMutation({ mutationFn: id => api.post(`/stock/production/${id}/undo`, {}), onSuccess: () => qc.invalidateQueries({ queryKey: ['stock', venueId] }) })
  // A batch's label is its tubs': there is one to print while any of them is on the list.
  const labelOf = b => (ready.data?.can_log && batchTubs(ready.data, b.id) ? () => setBatch(b.id) : null)
  const tubs = batch && batchTubs(ready.data, batch)
  return (
    <div className="space-y-4" data-testid="stock-prep">
      <StockHead says={prepSays(data) + readySays(ready.data)}>
        <Btn onClick={() => setLabelling({})} data-testid="prep-label-kitchen"><Printer className="w-4 h-4" />Label food for the kitchen</Btn>
        <Btn onClick={() => setGuest(true)} data-testid="prep-print-label">Label a dish for a guest</Btn>
      </StockHead>
      <ErrorNote error={error || ready.error} />
      <PrepList venueId={venueId} onLog={l => (l.state === 'made' && l.kept_as_stock ? setMaking(l) : setLabelling(l))} />
      {ready.data && <ReadyList venueId={venueId} data={ready.data} onGo={onGo} />}
      {isLoading ? <Spinner /> : data && (
        <>
          {!data.kept.length && (
            <EmptyPage icon={ChefHat} title="Do you make sauces or bases ahead?" testid="prep-empty"
              text={'Keep a prep recipe as stock and log each batch you make: its ingredients come off, the batch goes on, and you can count it. Until then, a dish sold takes the ingredients of what is in it.' + (data.can_manage ? '' : ' Someone with Manage on Stock picks which.')} />
          )}
          {data.kept.length > 0 && data.can_log && <LogBatch venueId={venueId} kept={data.kept} labelOf={labelOf} />}
          {data.venue_problem && <Note>{data.venue_problem}</Note>}
          {(data.kept.length > 0 || (data.can_manage && data.others.length > 0)) && <Kept venueId={venueId} data={data} />}
          {(data.kept.length > 0 || data.batches.length > 0) && (
            <Section title={'Made in the last ' + data.days + ' days'} bodyClass="p-0 space-y-0">
              <div className="divide-y">
                {data.batches.map(b => <BatchRow key={b.id} b={b} act={act} onLabel={labelOf(b)} />)}
                {!data.batches.length && <p className="p-4 text-sm text-muted-foreground">No batches logged here in these days.</p>}
              </div>
            </Section>
          )}
          {data.kept.length > 0 && (
            <HowItWorks label="How batches work">
              <p>A batch goes on stock at what its ingredients cost here when it was made. From then on it is counted, wasted, sent to another venue and valued like anything else.</p>
              <p>A dish sold while its sauce is kept as stock takes the sauce. One sold before that took the ingredients, and stays that way.</p>
              <p>If one batch goes into another, log them both. The second takes the first.</p>
            </HowItWorks>
          )}
        </>
      )}
      {guest && <Suspense fallback={null}><LabelWindow venueId={venueId} onClose={() => setGuest(false)} /></Suspense>}
      {tubs && <TubsWindow venueId={venueId} group={tubs} onClose={() => setBatch(null)} />}
      {labelling && <ReadyWindow venueId={venueId} start={labelling.level_id ? labelling : null} onClose={() => setLabelling(null)} />}
      {making && <LogBatchWindow venueId={venueId} start={{ recipe_id: making.recipe_id, batches: making.make_batches, tubs: making.make }} onClose={() => setMaking(null)} />}
    </div>
  )
}
