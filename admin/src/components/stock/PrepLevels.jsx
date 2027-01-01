// src/components/stock/PrepLevels.jsx
//
// How much to have ready (docs/PROCESS_FLOWS.md step 8, migration 451), a part
// of the Stock page's Settings: for an item or a prep recipe in one state, how
// many containers each day and by when. The group's, set with Manage; a venue
// can have its own amounts in place of them. The Prep tab's "To do today" and
// Today work out from it what is left to do (shared/prepList.js).
//
//   PrepLevelsSettings({ venueId, venue, many, canManage })   many: the group has more than one venue
//   API GET .../venues/:id/prep-levels; POST | PUT | DELETE /api/stock/prep-levels; PUT | DELETE .../venues/:id/prep-levels/:levelId

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick, Section, Segmented, inputCls, pickedCls } from '@/components/kit'
import { ItemFinder, QtyUnit, Spinner } from '@/components/stock/shared'
import { useSuggested } from '@/components/stock/PrepList'
import { levelSuggest, suggestionFor } from '@/components/stock/stockWords'
import { STATES, spanWords } from '@shared/foodKeeps.js'
import { AMOUNT_MAX, LEVEL_STATES, levelProblem, startWords, weekText } from '@shared/prepList.js'
import { WEEKDAYS } from '@shared/stock.js'

const WEEK = [1, 2, 3, 4, 5, 6, 0]
const WHEN = [{ value: '0', label: 'On the day' }, { value: '1', label: 'The day before' }, { value: '2', label: '2 days before' }, { value: '3', label: '3 days before' }]
const byName = (x, q) => x.name.toLowerCase().includes(q.trim().toLowerCase())
const nameOf = l => l.name + ', ' + STATES[l.state].past
const same = a => a.every(n => n === a[0])
const levelsKey = venueId => ['stock', venueId, 'prep-levels']
/** What a tub is measured in to begin with: kilos or litres where there are any. */
const bigUnit = units => units.find(u => u === 'kg' || u === 'l') || units[0] || ''
const waitOf = (data, id, state) => data.waits.find(w => w.id === id && w.state === state)?.mins || 0
const noWait = 'How long it takes to thaw isn\'t known yet, so the list can\'t say when to take it out. Say it in How long food keeps, under Ready after.'
const first = t => (t.kind === 'recipe' ? 'made' : t.storage === 'frozen' ? 'thawed' : 'opened')

/** How many for each day: one number, or seven. A box left empty is null. */
function Week({ value, onChange }) {
  const [byDay, setByDay] = useState(!same(value))
  return (
    <div className="space-y-3">
      <Segmented value={byDay ? 'day' : 'all'} label="How many" testid="level-by" options={[{ value: 'all', label: 'The same every day' }, { value: 'day', label: 'By day' }]}
        onChange={v => { setByDay(v === 'day'); if (v === 'all') onChange(Array(7).fill(value[1])) }} />
      {byDay ? (
        <div className="flex flex-wrap gap-2" data-testid="level-week">
          {WEEK.map(d => <Field key={d} label={WEEKDAYS[d].slice(0, 3)}><NumberBox value={value[d]} max={AMOUNT_MAX} onChange={n => onChange(value.map((x, i) => (i === d ? n : x)))} ariaLabel={'How many on ' + WEEKDAYS[d]} className="w-14 px-2 text-center" /></Field>)}
        </div>
      ) : <div><NumberBox value={value[1]} max={AMOUNT_MAX} onChange={n => onChange(Array(7).fill(n))} ariaLabel="How many every day" /></div>}
      <p className="text-[13px] text-muted-foreground">Tubs, trays or boxes. 0 is none that day. A day you are closed needs nothing, whatever it says here.</p>
    </div>
  )
}

/** The week, with what sales suggest under it and a button that fills it in: nothing is saved by it. */
function WeekFromSales({ value, onChange, suggest, here }) {
  const [filled, setFilled] = useState(0)   // the boxes start again from what was filled in
  const week = suggest?.week?.map((n, d) => (n == null ? value[d] : Math.min(n, AMOUNT_MAX)))   // a weekday nothing is known of stays as typed
  const fill = () => { onChange(week); setFilled(x => x + 1) }
  const differs = week?.some((n, d) => n !== value[d])
  return (
    <div className="space-y-3">
      <Week key={filled} value={value} onChange={onChange} />
      {suggest && !suggest.why && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="level-suggest-box">
          <p className="flex-1 min-w-[14rem] text-sm">{levelSuggest(suggest, value, here)}</p>
          {differs && <Btn onClick={fill} data-testid="level-suggest-use">Fill these in</Btn>}
        </div>
      )}
    </div>
  )
}

const Time = ({ value, onChange }) => <input type="time" value={value} onChange={e => onChange(e.target.value)} className={cn(inputCls, 'w-32')} data-testid="level-time" />

function LevelWindow({ data, level, suggest, here, onSaved, onClose }) {
  const api = useApi()
  const [thing, setThing] = useState(level ? { kind: level.kind, id: level.item_id || level.recipe_id, name: level.name, units: data.things.find(t => t.id === (level.item_id || level.recipe_id))?.units || (level.each_unit ? [level.each_unit] : []) } : null)
  const [f, setF] = useState(() => level ? { state: level.state, station_id: level.station_id || '', amounts: level.amounts, need_at: level.need_at, days_before: String(level.days_before), each_qty: level.each_qty, each_unit: level.each_unit || bigUnit(thing.units) }
    : { state: '', station_id: '', amounts: Array(7).fill(null), need_at: '11:00', days_before: '0', each_qty: null, each_unit: '' })
  const set = changes => { save.reset(); setF(x => ({ ...x, ...changes })) }
  const body = thing && f.state ? {
    [thing.kind === 'item' ? 'item_id' : 'recipe_id']: thing.id, state: f.state, station_id: f.station_id || null, amounts: f.amounts, need_at: f.need_at, days_before: Number(f.days_before),
    each_qty: f.each_qty > 0 ? Number(f.each_qty) : null, each_unit: f.each_qty > 0 ? f.each_unit || null : null,
  } : null
  const problem = body && (f.amounts.every(n => n == null) ? 'Say how many to have ready' : f.amounts.some(n => n == null) ? 'Say how many for every day: 0 is none' : levelProblem(body))
  const save = useMutation({ mutationFn: () => (level ? api.put('/stock/prep-levels/' + level.id, body) : api.post('/stock/prep-levels', body)), onSuccess: () => { onSaved(); onClose() } })
  const wait = thing ? waitOf(data, thing.id, f.state) : 0
  // Worked out for what each holds as it is saved.
  const sameSize = !!level && f.each_qty === level.each_qty && f.each_unit === (level.each_unit || f.each_unit)
  const states = LEVEL_STATES.filter(k => thing?.kind !== 'item' || k !== 'made')
  return (
    <Modal title={thing ? 'How much ' + thing.name + ' to have ready' : 'What do you want ready each day?'} onClose={onClose} testid="level-window" dirty={!!thing && !level && f.amounts.some(n => n != null)}
      footer={<><Btn kind="main" disabled={!body || !!problem} busy={save.isPending} onClick={() => save.mutate()} data-testid="level-save">Save</Btn><Btn onClick={onClose}>Cancel</Btn>{save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}</>}>
      {!thing ? (
        <Field label="What is it?" group>
          <ItemFinder items={data.things} idOf={t => t.kind + t.id} match={byName} scan={false} placeholder="Name" more={t => (t.kind === 'recipe' ? 'Prep recipe' : 'Item')} testid="level-search" pickTestid="level-pick"
            onPick={t => { setThing(t); setF(x => ({ ...x, state: first(t), each_unit: bigUnit(t.units) })) }} />
        </Field>
      ) : (
        <>
          {!level && <Btn kind="quiet" className="-ml-3" onClick={() => setThing(null)}>Pick something else</Btn>}
          <Field label="Ready means" group>
            <div className="flex flex-wrap gap-2" data-testid="level-states">
              {(level ? [level.state] : states).map(k => <Btn key={k} aria-pressed={f.state === k} className={cn(f.state === k && pickedCls)} onClick={() => set({ state: k })} data-state={k}>{STATES[k].label}</Btn>)}
            </div>
          </Field>
          <Field label="How many" group><WeekFromSales value={f.amounts} onChange={amounts => set({ amounts })} suggest={sameSize ? suggest : null} here={here} /></Field>
          <div className="flex flex-wrap gap-4">
            <Field label="Ready by"><Time value={f.need_at} onChange={need_at => set({ need_at })} /></Field>
            <Field label="When it is done"><Pick value={f.days_before} onChange={days_before => set({ days_before })} options={WHEN} label="When it is done" data-testid="level-before" /></Field>
            {data.stations.length > 0 && <Field label="Station"><Pick value={f.station_id} onChange={station_id => set({ station_id })} label="Station" data-testid="level-station" options={[{ value: '', label: 'None' }, ...data.stations.map(s => ({ value: s.id, label: s.name }))]} /></Field>}
          </div>
          {wait > 0 ? <p className="text-sm" data-testid="level-wait">It takes {spanWords(wait)} to be ready, so it has to be started {startWords(f.need_at, wait, Number(f.days_before))}.</p>
            : f.state === 'thawed' && <p className="text-sm text-amber-800" data-testid="level-wait">{noWait}</p>}
          {thing.units.length > 0 && (
            <Field label="Each holds (optional)" hint={f.state === 'made' ? 'With it, the list says how many batches to make.' : 'With it, a half-size tray counts as half.'} group>
              <QtyUnit qty={f.each_qty} unit={f.each_unit} units={thing.units.map(u => ({ key: u, label: u }))} onQty={each_qty => set({ each_qty })} onUnit={each_unit => set({ each_unit })} label={thing.name} qtyTestid="level-each" />
            </Field>
          )}
          {problem && f.amounts.some(n => n != null) && <p className="text-sm text-amber-800" data-testid="level-problem">{problem}.</p>}
        </>
      )}
    </Modal>
  )
}

/** One venue's own amounts, in place of the group's. */
function OwnWindow({ venueId, venue, level, suggest, onSaved, onClose }) {
  const api = useApi()
  const [amounts, setAmounts] = useState(level.own_amounts || level.amounts)
  const [need_at, setNeedAt] = useState(level.own_need_at || level.need_at)
  const url = `/stock/venues/${venueId}/prep-levels/${level.id}`
  const save = useMutation({ mutationFn: own => (own ? api.put(url, { amounts, need_at }) : api.delete(url)), onSuccess: () => { onSaved(); onClose() } })
  const ready = amounts.every(n => n != null) && !!need_at
  return (
    <Modal title={nameOf(level) + ', at ' + venue} onClose={onClose} testid="level-own-window"
      footer={<><Btn kind="main" disabled={!ready} busy={save.isPending} onClick={() => save.mutate(true)} data-testid="level-own-save">Save for {venue}</Btn>
        {level.own_amounts && <Btn disabled={save.isPending} onClick={() => save.mutate(false)} data-testid="level-own-clear">Same as every venue</Btn>}
        <Btn kind="quiet" onClick={onClose}>Cancel</Btn>{save.error && <div className="basis-full"><ErrorNote error={save.error} /></div>}</>}>
      <p className="text-sm">Every venue has {weekText(level.amounts)}, by {level.need_at}. What you say here is for {venue} only.</p>
      <Field label="How many" group><WeekFromSales value={amounts} onChange={setAmounts} suggest={suggest} here={venue} /></Field>
      <Field label="Ready by"><Time value={need_at} onChange={setNeedAt} /></Field>
    </Modal>
  )
}

export function PrepLevelsSettings({ venueId, venue, many, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, error } = useQuery({ queryKey: levelsKey(venueId), queryFn: () => api.get(`/stock/venues/${venueId}/prep-levels`) })
  const [open, setOpen] = useState(null)   // {} a new one, or a level
  const [own, setOwn] = useState(null)
  const again = () => qc.invalidateQueries({ queryKey: ['stock'] })
  const gone = useMutation({ mutationFn: id => api.delete('/stock/prep-levels/' + id), onSuccess: again })
  const here = venue || 'this venue'
  const suggested = useSuggested(venueId, !!data?.levels.length)
  const suggestFor = l => suggestionFor(suggested, l)
  return (
    <>
      <Section title="How much to have ready" hint={(many ? 'For every venue, unless one has its own. ' : '') + 'The Prep tab works out from it what to do today.'} bodyClass="p-0 space-y-0" testid="stock-levels"
        actions={canManage && data && <Btn onClick={() => setOpen({})} data-testid="level-add"><Plus className="w-4 h-4" />Add</Btn>}>
        {error && <div className="p-4"><ErrorNote error={error} /></div>}
        {!data ? !error && <div className="px-4"><Spinner /></div> : (
          <div className="divide-y">
            {data.levels.map(l => (
              <div key={l.id} className="px-4 py-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="level-row" data-name={l.name} data-state={l.state}>
                <span className="flex-1 min-w-[12rem]"><span className="font-semibold">{nameOf(l)}</span>{l.station ? ' (' + l.station + ')' : ''}{l.is_active ? '' : ', switched off'}
                  <span className="block">{weekText(l.amounts)}, by {l.need_at}{l.days_before ? ', done ' + WHEN[l.days_before].label.toLowerCase() : ''}.{l.each_qty ? ' Each holds ' + l.each_qty + ' ' + l.each_unit + '.' : ''}</span>
                  {l.state === 'thawed' && !waitOf(data, l.item_id || l.recipe_id, l.state) && <span className="block text-amber-800" data-testid="level-no-wait">{noWait}</span>}
                  {l.own_amounts && <span className="block font-medium" data-testid="level-own">At {here}: {weekText(l.own_amounts)}, by {l.own_need_at}.</span>}
                  {l.is_active && <span className="block text-[13px] text-muted-foreground" data-testid="level-suggest">{levelSuggest(suggestFor(l), l.own_amounts || l.amounts, here, canManage)}</span>}</span>
                {canManage && (
                  <>
                    {many && !data.venue_problem && <Btn kind="quiet" onClick={() => setOwn(l)} data-testid="level-own-edit">Only {here}</Btn>}
                    <IconBtn icon={Pencil} label={'Change ' + nameOf(l)} onClick={() => setOpen(l)} data-testid="level-edit" />
                    <ConfirmDelete onConfirm={() => gone.mutate(l.id)} disabled={gone.isPending} label={'Take ' + nameOf(l) + ' off the list'} confirmLabel="Yes, take it off" message={'Take it off' + (many ? ' every venue\'s list' : ' the list') + '?'} />
                  </>
                )}
              </div>
            ))}
            {!data.levels.length && <p className="p-4 text-sm text-muted-foreground" data-testid="level-none">Nothing yet.{canManage ? ' Start with what you make or thaw every day.' : ' Someone with Manage on Stock can say what is wanted each day.'}</p>}
            {gone.error && <div className="p-4"><ErrorNote error={gone.error} /></div>}
          </div>
        )}
      </Section>
      {open && <LevelWindow data={data} level={open.id ? open : null} suggest={open.id && !many ? suggestFor(open) : null} here={here} onSaved={again} onClose={() => setOpen(null)} />}
      {own && <OwnWindow venueId={venueId} venue={here} level={own} suggest={suggestFor(own)} onSaved={again} onClose={() => setOwn(null)} />}
    </>
  )
}
