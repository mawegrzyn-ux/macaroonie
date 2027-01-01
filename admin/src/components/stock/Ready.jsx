// src/components/stock/Ready.jsx
//
// What is ready in the kitchen and until when (docs/PROCESS_FLOWS.md step 7,
// migration 450), on the Stock page's Prep tab: the trays, tubs and boxes that
// were thawed, opened, cut, portioned, put out or made, soonest use-by first,
// each used or thrown away with a tap and put back when it was the wrong one;
// and the window that logs some and prints their labels. The dates are
// shared/foodKeeps.js's. Nothing here moves stock.
//
//   useReady(venueId)
//   ReadyList({ venueId, data, onGo })
//   ReadyWindow({ venueId, start, onClose })   start: a line of today's list, to begin with
//   TubsWindow({ venueId, group, onClose })   the label of a batch's tubs, from the list (Prep.jsx)
//   API GET /api/stock/venues/:id/ready | .../ready/pickers, POST .../ready | .../ready/preview |
//       .../ready/end | .../ready/reopen | .../ready/sooner | .../ready/:readyId/label

import { useEffect, useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Check, Printer, Trash2, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, DateButton, ErrorNote, Field, Modal, Note, NumberBox, Pick, SaveError, Section, inputCls, pickedCls, useSaveKey } from '@/components/kit'
import { HowItWorks, ItemFinder, QtyUnit, Spinner, whenDay } from '@/components/stock/shared'
import { count, readyGroups, readyName, stillGood } from '@/components/stock/stockWords'
import { ENDED, STATES, STATE_KEYS, TOP_UPS, readyState } from '@shared/foodKeeps.js'
import { previewHtml, PREVIEW_CSS } from '@shared/pos/ticketHtml.js'

const moment = t => (t ? new Date(t).toISOString() : undefined)
const byName = (x, q) => x.name.toLowerCase().includes(q.trim().toLowerCase())

export function useReady(venueId) {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'ready'], queryFn: () => api.get(`/stock/venues/${venueId}/ready`), enabled: !!venueId, refetchInterval: 60_000 })
}
const usePickers = venueId => {
  const api = useApi()
  return useQuery({ queryKey: ['stock', venueId, 'ready-pickers'], queryFn: () => api.get(`/stock/venues/${venueId}/ready/pickers`), staleTime: 60_000 })
}

const holds = r => (r.holds_qty ? ' of ' + (r.holds_unit === 'g' && r.holds_qty >= 1000 ? r.holds_qty / 1000 + ' kg' : r.holds_unit === 'ml' && r.holds_qty >= 1000 ? r.holds_qty / 1000 + ' l' : r.holds_qty + ' ' + r.holds_unit) : '')

/** The label of containers already on the list, printed again. A sooner use-by typed here is the containers' own from then on. */
function PrintAgain({ venueId, group, labels = 1, onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: p, error } = usePickers(venueId)
  const [printerId, setPrinterId] = useState('')
  const [copies, setCopies] = useState(labels)
  const [sooner, setSooner] = useState('')
  const printer = p?.printers.find(x => x.id === printerId) || p?.printers.find(x => !x.problem) || p?.printers[0]
  const print = useMutation({
    mutationFn: async () => {
      if (sooner) await api.post(`/stock/venues/${venueId}/ready/sooner`, { ids: group.ids, use_by: moment(sooner) })
      return api.post(`/stock/venues/${venueId}/ready/${group.ids[0]}/label`, { printer_id: printer.id, copies })
    },
    onSuccess: () => setSooner(''),
    onSettled: () => sooner && qc.invalidateQueries({ queryKey: ['stock', venueId, 'ready'] }),
  })
  return (
    <div className="rounded-xl bg-muted px-4 py-3 space-y-3 text-sm" data-testid="ready-print-again">
      <ErrorNote error={error} />
      {!p ? !error && <Spinner /> : !p.printers.length ? <p>No printer is set up at this venue. Add one in Store tech, Printers.</p> : (
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Printer" className="min-w-[10rem]"><Pick value={printer.id} onChange={setPrinterId} label="Printer" className="w-full" options={p.printers.map(x => ({ value: x.id, label: x.name }))} /></Field>
          <Field label="How many"><NumberBox value={copies} min={1} max={p.containers_max} onChange={v => setCopies(v || 1)} ariaLabel="How many labels" /></Field>
          <Field label="Use it sooner (optional)"><input type="datetime-local" value={sooner} onChange={e => { print.reset(); setSooner(e.target.value) }} className={cn(inputCls, 'w-auto')} data-testid="ready-sooner" /></Field>
          <Btn busy={print.isPending} disabled={!!printer.problem} onClick={() => print.mutate()} data-testid="ready-print-go"><Printer className="w-4 h-4" />Print</Btn>
        </div>
      )}
      {printer?.problem && <p>{printer.problem}.</p>}
      <p className="text-[13px] text-muted-foreground">{group.row.use_by ? 'Use by ' + whenDay(group.row.use_by) + '. ' : ''}It keeps its first dates, also when the food moves to a clean container. Sooner changes {group.ids.length > 1 ? 'all ' + group.ids.length : 'it'} on the list too. It never gets later.</p>
      {print.data && <p className="text-emerald-700" role="status">Sent to {print.data.printer.name}.</p>}
      <ErrorNote error={print.error} />
      {onDone && <Btn kind="quiet" className="-ml-3" onClick={onDone}>Done</Btn>}
    </div>
  )
}

/** A batch's label: of the tubs it went into that are still on the list, one each to begin with. */
export function TubsWindow({ venueId, group, onClose }) {
  return (
    <Modal title={'Label for ' + group.row.name} onClose={onClose} testid="tubs-window" footer={<Btn onClick={onClose}>Close</Btn>}>
      <p className="text-sm">{count(group.ids.length, 'container')}{holds(group.row)}, made {whenDay(group.row.started_at)}.</p>
      <PrintAgain venueId={venueId} group={group} labels={group.ids.length} />
    </Modal>
  )
}

function ReadyRow({ venueId, g, clock, now, can, act, onThrown }) {
  const [open, setOpen] = useState(null)   // 'throw' | 'label'
  const [n, setN] = useState(1)
  const r = g.row
  const s = readyState(r, { ...clock, now })
  const end = (how, ids) => act.mutate({ to: 'end', ids, how }, { onSuccess: () => { setOpen(null); if (how === 'thrown') onThrown({ name: r.name, n: ids.length }) } })
  return (
    <div className="px-4 py-3 text-sm space-y-1.5" data-testid="ready-row" data-name={r.name} data-state={s.key}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="flex-1 min-w-[10rem]"><span className="font-semibold">{readyName(r)}</span>, {count(g.ids.length, 'container')}{holds(r)}</span>
        <Chip tone={s.tone} testid="ready-state">{s.word}</Chip>
      </div>
      <p className={cn(s.key === 'past' ? 'text-red-700 font-semibold' : 'font-medium')}>{r.use_by ? 'Use by ' + whenDay(r.use_by) : 'No use-by: write it on by hand' + (r.not_after ? ', never after ' + whenDay(r.not_after) : '')}.{s.key === 'past' ? ' Throw it away.' : ''}</p>
      <p className="text-[13px] text-muted-foreground">
        {STATES[r.state].did} {whenDay(r.started_at)}{r.made_by ? ' by ' + r.made_by : ''}{r.from_name ? ', from ' + r.from_name : ''}.{s.key === 'waiting' ? ' Ready ' + whenDay(r.ready_at) + '.' : ''}{r.top_up ? ' ' + TOP_UPS[r.top_up] + '.' : ''}
      </p>
      {can && open === null && (
        <div className="flex flex-wrap items-center gap-1 -ml-3">
          {s.key !== 'past' && <Btn kind="quiet" disabled={act.isPending} onClick={() => end('used', g.ids.slice(0, 1))} data-testid="ready-used"><Check className="w-4 h-4" />{g.ids.length > 1 ? 'Used one' : 'Used'}</Btn>}
          {s.key !== 'past' && g.ids.length > 1 && <Btn kind="quiet" disabled={act.isPending} onClick={() => end('used', g.ids)} data-testid="ready-used-all">Used all {g.ids.length}</Btn>}
          <Btn kind="quiet" disabled={act.isPending} onClick={() => { act.reset(); setN(s.key === 'past' ? g.ids.length : 1); setOpen('throw') }} data-testid="ready-throw"><Trash2 className="w-4 h-4" />Throw away</Btn>
          {s.key !== 'past' && <Btn kind="quiet" onClick={() => setOpen('label')} data-testid="ready-label"><Printer className="w-4 h-4" />Label</Btn>}
        </div>
      )}
      {open === 'label' && <PrintAgain venueId={venueId} group={g} onDone={() => setOpen(null)} />}
      {open === 'throw' && (
        <div className="space-y-2">
          {g.ids.length > 1 && <Field label="How many?"><NumberBox value={n} min={1} max={g.ids.length} onChange={v => setN(v || 1)} ariaLabel="How many to throw away" /></Field>}
          <Ask title={'Throw away ' + (g.ids.length > 1 ? count(n, 'container') + ' of ' : 'the ') + r.name + '?'} text="It comes off this list. Your stock doesn't change: log it as waste for that." yes="Yes, thrown away" no="Keep it" testid="ready-throw-ask"
            busy={act.isPending} error={act.error} onNo={() => setOpen(null)} onYes={() => end('thrown', g.ids.slice(0, n))} />
        </div>
      )}
      {open === null && act.error && act.variables?.ids.some(id => g.ids.includes(id)) && <ErrorNote error={act.error} />}
    </div>
  )
}

export function ReadyList({ venueId, data, onGo }) {
  const api = useApi()
  const qc = useQueryClient()
  const [thrown, setThrown] = useState(null)
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])
  const act = useMutation({
    mutationFn: ({ to, ...body }) => api.post(`/stock/venues/${venueId}/ready/${to}`, body),
    onSettled: () => qc.invalidateQueries({ queryKey: ['stock', venueId, 'ready'] }),
  })
  const groups = readyGroups(data.ready)
  const ended = readyGroups(data.ended)
  return (
    <Section title="Ready in the kitchen" hint="What the labels say is there, soonest use-by first." bodyClass="p-0 space-y-0" testid="ready-list">
      {thrown && (
        <div className="p-4 pb-0"><Note tone="done" testid="ready-thrown">
          <p>{thrown.n > 1 ? count(thrown.n, 'container') + ' of ' : ''}{thrown.name} thrown away. Its stock is still counted until you log the waste.</p>
          <span className="flex flex-wrap gap-2 pt-2"><Btn onClick={() => onGo({ tab: 'waste' })} data-testid="ready-to-waste">Log it as waste</Btn><Btn kind="quiet" onClick={() => setThrown(null)}>Not now</Btn></span>
        </Note></div>
      )}
      <div className="divide-y">
        {groups.map(g => <ReadyRow key={g.ids[0]} venueId={venueId} g={g} clock={{ zone: data.zone, day_starts_at: data.day_starts_at }} now={now} can={data.can_log} act={act} onThrown={setThrown} />)}
        {!groups.length && <p className="p-4 text-sm text-muted-foreground" data-testid="ready-none">Nothing is on the list. Label what you thaw, open or cut and it shows here until it is used.</p>}
        {ended.length > 0 && (
          <div className="px-4 py-2">
            <HowItWorks label={'Gone in the last day (' + data.ended.length + ')'} testid="ready-ended">
              {ended.map(g => (
                <div key={g.key + g.row.ended_how} className="flex flex-wrap items-center gap-x-3" data-testid="ready-ended-row">
                  <span className="flex-1 min-w-[10rem]">{readyName(g.row)}, {count(g.ids.length, 'container')}. {ENDED[g.row.ended_how]} {whenDay(g.row.ended_at)}{g.row.ended_by ? ' by ' + g.row.ended_by : ''}.</span>
                  {data.can_log && g.row.ended_how !== 'undone' && <Btn kind="quiet" disabled={act.isPending} onClick={() => act.mutate({ to: 'reopen', ids: g.ids.slice(0, 1) })} data-testid="ready-back"><Undo2 className="w-4 h-4" />Put {g.ids.length > 1 ? 'one ' : ''}back</Btn>}
                </div>
              ))}
            </HowItWorks>
          </div>
        )}
      </div>
    </Section>
  )
}

/** What a tray is weighed in: kilos or litres where the thing is kept in grams or millilitres. */
const firstUnit = t => t.units.find(u => u === 'kg' || u === 'l') || t.units[0] || ''
/** What a thing is usually labelled as: a batch made, something frozen taken out, else a pack opened. */
const firstState = t => (t.kind === 'recipe' ? 'made' : t.storage === 'frozen' ? 'thawed' : 'opened')

export function ReadyWindow({ venueId, start = null, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: p, error } = usePickers(venueId)
  const { data: there } = useReady(venueId)
  const blank = { state: '', at: '', n: 1, qty: null, unit: '', pack: '', from: '', useBy: '' }
  const [thing, setThing] = useState(null)
  const [f, setF] = useState(blank)
  const [printerId, setPrinterId] = useState('')
  const [again, setAgain] = useState(null)   // the containers on the list whose label is printed again instead
  const saveKey = useSaveKey(venueId)
  const [typed, setTyped] = useState(false)   // what a line of today's list filled in is nobody's typing
  const set = changes => { save.reset(); setTyped(true); setF(x => ({ ...x, ...changes })) }
  const pick = t => { save.reset(); setAgain(null); setThing(t); setF({ ...blank, state: firstState(t), unit: firstUnit(t) }) }
  // Opened from a line of today's list: what it is, what is done to it and how many are filled in.
  const begin = start && p?.things.find(t => t.id === (start.item_id || start.recipe_id))
  const [begun, setBegun] = useState(false)
  if (begin && !begun) {
    setBegun(true)
    setThing(begin)
    setF({ ...blank, state: start.state, n: Math.min(start.make, p.containers_max), qty: start.each_qty, unit: start.each_unit || firstUnit(begin) })
  }
  const printers = p?.printers || []
  const printer = printerId === 'none' ? null : printers.find(x => x.id === printerId) || printers.find(x => !x.problem) || null
  const body = thing ? {
    [thing.kind === 'item' ? 'item_id' : 'recipe_id']: thing.id, state: f.state,
    ...(f.at ? { started_at: moment(f.at) } : {}), ...(f.useBy ? { use_by: moment(f.useBy) } : {}), ...(f.pack ? { pack_day: f.pack } : {}), ...(f.from ? { from_id: f.from } : {}),
    ...(f.qty > 0 && f.unit ? { holds_qty: Number(f.qty), holds_unit: f.unit } : {}),
  } : null
  const preview = useQuery({ queryKey: ['stock', venueId, 'ready-preview', body], queryFn: () => api.post(`/stock/venues/${venueId}/ready/preview`, body), enabled: !!body, retry: false, gcTime: 0 })
  const save = useMutation({
    mutationFn: () => api.post(`/stock/venues/${venueId}/ready`, { ...body, containers: f.n, ...(printer ? { printer_id: printer.id } : {}), save_key: saveKey.now() }),
    onSuccess: () => { saveKey.next(); setThing(null); setF(blank); qc.invalidateQueries({ queryKey: ['stock', venueId, 'ready'] }) },
  })
  const label = preview.data?.label
  const html = useMemo(() => (preview.data?.ops ? previewHtml(preview.data.ops, printer?.columns || 42) : null), [preview.data, printer?.columns])
  const states = thing ? STATE_KEYS.filter(k => (thing.kind === 'recipe' ? k !== 'delivered' : k !== 'made')) : []
  // What it can have been made from: still good, its own kind first.
  const good = (there?.ready || []).filter(r => stillGood(r))
  // A batch's tubs are on the list since it was logged: logging them here would list them twice.
  const made = thing?.kind === 'recipe' && f.state === 'made' ? readyGroups(good.filter(r => r.state === 'made' && r.recipe_id === thing.id)) : []
  const sources = readyGroups(good)
    .sort((a, b) => (b.row.name === thing?.name) - (a.row.name === thing?.name))
  const done = save.data
  return (
    <Modal title={thing ? thing.name : 'Label food for the kitchen'} onClose={onClose} wide dirty={!!thing && typed && (f.n > 1 || !!f.at || !!f.useBy || !!f.pack || f.qty > 0)} testid="ready-window"
      footer={(
        <>
          {thing && <Btn kind="main" disabled={!label?.can_print || preview.isFetching || !p?.can_log} busy={save.isPending} onClick={() => save.mutate()} data-testid="ready-save">
            {printer ? <><Printer className="w-4 h-4" />Print {count(f.n, 'label')}</> : 'Put on the list, no label'}</Btn>}
          <Btn onClick={onClose}>{done && !thing ? 'Done' : 'Close'}</Btn>
          {save.error && <div className="basis-full"><SaveError error={save.error} also="Log this as well" busy={save.isPending} onAlso={() => { saveKey.next(); save.mutate() }} /></div>}
        </>
      )}>
      <ErrorNote error={error} />
      {!p ? !error && <Spinner /> : !thing ? (
        <div className="space-y-4">
          {done && (
            <Note tone={done.print_problem ? 'due' : 'done'} testid="ready-saved">
              <p className="font-semibold inline-flex items-center gap-1"><Check className="w-4 h-4" />{readyName(done.rows[0])}, {count(done.rows.length, 'container')}: on the list{done.rows[0].use_by ? ', use by ' + whenDay(done.rows[0].use_by) : ''}.</p>
              <p>{done.again ? 'Your last try did get there, so it is logged once.' : done.printed ? 'Sent to ' + done.printed.printer.name + ': ' + count(done.printed.copies, 'label') + '.' : done.print_problem ? 'No label came out: ' + done.print_problem + '. Write one by hand.' : 'No label printed. Write one by hand.'}</p>
            </Note>
          )}
          <p className="text-sm text-muted-foreground">For a tray, tub or box of something you thawed, opened, cut, portioned or made. The label says when to use it by, and it goes on the list until it is used.</p>
          <Field label="What is it?" group>
            <ItemFinder items={p.things} idOf={t => t.kind + t.id} match={byName} scan={false} placeholder="Name" more={t => (t.kind === 'recipe' ? 'Prep recipe' : 'Item')} onPick={pick} testid="ready-search" pickTestid="ready-pick" />
          </Field>
          {!p.can_log && <p className="text-sm text-muted-foreground">{p.venue_problem || 'Logging needs Use on Stock.'}</p>}
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-4">
            <Btn kind="quiet" className="-ml-3" onClick={() => setThing(null)}>Pick something else</Btn>
            <Field label="What did you do?" group>
              <div className="flex flex-wrap gap-2" data-testid="ready-states">
                {states.map(k => <Btn key={k} aria-pressed={f.state === k} className={cn(f.state === k && pickedCls)} onClick={() => set({ state: k })} data-state={k}>{STATES[k].label}</Btn>)}
              </div>
            </Field>
            {made.length > 0 && (
              <Note tone="due" testid="ready-there" className="space-y-2">
                <p><span className="font-semibold">Some is on the list already.</span> Print its label again for one of those. Log it here only if this is another batch.</p>
                {made.map(g => (
                  <div key={g.ids[0]} className="space-y-2">
                    <span className="flex flex-wrap items-center gap-x-3"><span className="flex-1 min-w-[9rem]">{count(g.ids.length, 'container')}{holds(g.row)}, made {whenDay(g.row.started_at)}</span>
                      {again !== g.ids[0] && <Btn onClick={() => setAgain(g.ids[0])} data-testid="ready-there-label"><Printer className="w-4 h-4" />Print its label</Btn>}</span>
                    {again === g.ids[0] && <PrintAgain venueId={venueId} group={g} onDone={() => setAgain(null)} />}
                  </div>
                ))}
              </Note>
            )}
            <Field label="When" hint="Empty means now."><input type="datetime-local" value={f.at} onChange={e => set({ at: e.target.value })} className={inputCls} data-testid="ready-at" /></Field>
            <div className="flex flex-wrap gap-3">
              <Field label="Containers"><NumberBox value={f.n} min={1} max={p.containers_max} onChange={v => set({ n: v || 1 })} ariaLabel="How many trays, tubs or boxes" /></Field>
              {thing.units.length > 0 && (
                <Field label="Each holds (optional)" group className="flex-1 min-w-[12rem]">
                  <QtyUnit qty={f.qty} unit={f.unit} units={thing.units.map(u => ({ key: u, label: u }))} onQty={v => set({ qty: v })} onUnit={u => set({ unit: u })} label={thing.name} qtyTestid="ready-holds" />
                </Field>
              )}
            </div>
            {thing.kind === 'item' && (
              <Field label="Use-by on the pack (optional)" group>
                <span className="flex flex-wrap items-center gap-2"><DateButton value={f.pack} onChange={v => set({ pack: v })} label="Use-by on the pack" testid="ready-pack" />{f.pack && <Btn kind="quiet" onClick={() => set({ pack: '' })}>Clear</Btn>}</span>
              </Field>
            )}
            {sources.length > 0 && (
              <Field label="Made from (optional)" hint="It is never good for longer than what it was made from.">
                <Pick value={f.from} onChange={v => set({ from: v })} label="Made from" className="w-full" data-testid="ready-from"
                  options={[{ value: '', label: 'Nothing on the list' }, ...sources.map(g => ({ value: g.ids[0], label: readyName(g.row) + (g.row.use_by ? ', use by ' + whenDay(g.row.use_by) : g.row.not_after ? ', never after ' + whenDay(g.row.not_after) : ', no use-by') }))]} />
              </Field>
            )}
            <Field label="Use by (optional)" hint="Worked out for you. You can make it sooner, never later."><input type="datetime-local" value={f.useBy} onChange={e => set({ useBy: e.target.value })} className={inputCls} data-testid="ready-use-by" /></Field>
            {printers.length > 0 ? (
              <Field label="Printer"><Pick value={printer?.id || 'none'} onChange={setPrinterId} label="Printer" className="w-full" data-testid="ready-printer"
                options={[...printers.filter(x => !x.problem).map(x => ({ value: x.id, label: x.name })), { value: 'none', label: 'No label' }]} /></Field>
            ) : <Note testid="ready-no-printer">No printer is set up at this venue, so you write the label by hand. Add one in Store tech, Printers.</Note>}
          </div>
          <div className="space-y-3 min-w-0">
            <ErrorNote error={preview.error} />
            {preview.isLoading && <Spinner />}
            {label?.missing.length > 0 && (
              <Note tone={label.can_print ? 'due' : 'late'} testid="ready-missing" className="space-y-2">
                <p className="font-semibold">{label.can_print ? 'The label says it isn\'t complete' : 'It can\'t be labelled like this'}</p>
                <ul className="space-y-2">{label.missing.map(m => <li key={m.text}>{m.text}.{m.fix && <span className="block text-[13px]">{m.fix}</span>}</li>)}</ul>
              </Note>
            )}
            {preview.data?.use_by_from === 'pack' && label.can_print && <p className="text-[13px] text-muted-foreground">The date on the pack comes first, so that is its use-by.</p>}
            {preview.data?.use_by_from === 'source' && label.can_print && <p className="text-[13px] text-muted-foreground">What it was made from goes first, so that is its use-by.</p>}
            {html && (
              <>
                <style>{PREVIEW_CSS}</style>
                <div className="own-look rounded-xl border bg-white overflow-x-auto" data-testid="ready-preview"><div className="tk w-max" dangerouslySetInnerHTML={{ __html: html }} /></div>
              </>
            )}
          </div>
        </div>
      )}
    </Modal>
  )
}
