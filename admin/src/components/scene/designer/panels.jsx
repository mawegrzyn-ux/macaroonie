// The store designer's lists (pages/StoreDesigner.jsx): the things to add, what
// is picked with its settings, the floor itself with what is worth a look, and
// where a plan starts from. Sizes are typed in centimetres and kept in
// millimetres. The rules are shared/scene/edit.js and things.js.

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Plus, RotateCcw, RotateCw, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick, Section, Segmented, Tabs, inputCls } from '@/components/kit'
import { boxOf, change, degrees, emptyRoom, moveTo, sizeTo, sortTo, turnTo } from '@shared/scene/edit.js'
import { GROUPS, sortOf, sortsOf, standsOn, thingOf } from '@shared/scene/things.js'
import { READY_PLANS } from '@shared/scene/plans/index.js'
import { SAMPLE_PLAN } from '@shared/scene/plans/sample.js'
import { MAX_IN_A_ROW } from '@shared/scene/plan.js'

export function AddThings({ onAdd }) {
  const [group, setGroup] = useState(GROUPS[0].name)
  return (
    <div className="flex flex-col min-h-0 gap-3" data-testid="designer-things">
      <Pick label="What to add" value={group} onChange={setGroup} className="w-full shrink-0" options={GROUPS.map(g => ({ value: g.name, label: g.name }))} />
      <div className="flex flex-wrap gap-2 min-[960px]:flex-col min-[960px]:flex-nowrap overflow-y-auto min-h-0">
        {GROUPS.find(g => g.name === group).things.map(t => <Btn key={t.key} onClick={() => onAdd(t)} className="justify-start text-left"><Plus className="w-4 h-4" /> {t.name}</Btn>)}
      </div>
    </div>
  )
}

const Cm = ({ label, value, min = 1, max = 2000, onChange }) => <Field label={label}><NumberBox value={Math.round(value) / 10} decimals={1} min={min} max={max} className="w-full" onChange={v => v != null && onChange(Math.round(v * 10))} /></Field>

// What the sorts of a thing are counted in.
const SORTS = { gasHob: 'Burners', wokCooker: 'Woks' }

export function Picked({ plan, item, onPlan, onCopy, onRemove }) {
  const { id } = item
  const { mid, wide, deep } = boxOf(item)
  const [z1, z2] = item.z || [0, 900]
  const turn = degrees(item)
  const hangs = standsOn(item) === 'wall' || z1 > 0
  const nudge = (dx, dy) => onPlan(moveTo(plan, id, [mid[0] + dx, mid[1] + dy], 0).plan)
  const sorts = sortsOf(item.kind)
  const opt = options => onPlan(change(plan, id, { options }))
  return (
    <Section title={thingOf(item)?.called || thingOf(item)?.name || item.name || 'Thing'} testid="designer-picked-panel">
      <div className="flex flex-wrap gap-2"><Btn onClick={onCopy}><Copy className="w-4 h-4" /> Copy</Btn><Btn onClick={onRemove}><Trash2 className="w-4 h-4" /> Remove</Btn></div>
      <Field label="Name"><input value={item.name || ''} maxLength={120} onChange={e => onPlan(change(plan, id, { name: e.target.value }))} className={inputCls} /></Field>
      {item.kind === 'till' && <Field label="Its stand" group><Segmented label="Its stand" value={item.options?.stand || 'low'} onChange={v => opt({ stand: v === 'low' ? null : v })} options={[{ value: 'low', label: 'Low' }, { value: 'tall', label: 'Tall' }]} /></Field>}
      {item.kind === 'kiosk' && <Field label="Screens" group hint={item.options?.sides === 2 ? 'Two kiosks back to back: each side has a device of its own.' : null}>
        <Segmented label="Screens" value={item.options?.sides === 2 ? '2' : '1'} onChange={v => opt({ sides: v === '2' ? 2 : null })} options={[{ value: '1', label: 'One side' }, { value: '2', label: 'Two sides' }]} /></Field>}
      {item.kind === 'menuScreens' && <Field label="Screens in the row"><NumberBox value={item.options?.count || 3} min={1} max={MAX_IN_A_ROW} onChange={v => v && opt({ count: v })} /></Field>}
      {sorts.length > 0 && <Field label={SORTS[item.kind]} group hint={item.kind === 'wokCooker' ? '2+1 is two woks with one small burner behind them.' : null}>
        <Segmented label={SORTS[item.kind]} value={sortOf(item)?.sort} onChange={v => onPlan(sortTo(plan, id, sorts.find(s => s.sort === v)))} options={sorts.map(s => ({ value: s.sort, label: s.sort }))} /></Field>}
      <Field label="Which way it looks" group hint="The thick line on the plan is its front.">
        <div className="flex flex-wrap items-center gap-1">
          <IconBtn icon={RotateCcw} label="Turn it left" onClick={() => onPlan(turnTo(plan, id, turn + 15))} />
          <NumberBox value={turn} max={360} decimals={1} ariaLabel="Degrees" className="w-20" onChange={v => v != null && onPlan(turnTo(plan, id, v))} />
          <IconBtn icon={RotateCw} label="Turn it right" onClick={() => onPlan(turnTo(plan, id, turn - 15))} />
          <Btn onClick={() => onPlan(turnTo(plan, id, turn + 90))}>Quarter turn</Btn>
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Cm label="Width, cm" value={wide} onChange={v => onPlan(sizeTo(plan, id, { wide: v }))} />
        <Cm label="Depth, cm" value={deep} onChange={v => onPlan(sizeTo(plan, id, { deep: v }))} />
        <Cm label="Height, cm" value={z2 - z1} max={1000} onChange={v => onPlan(sizeTo(plan, id, { z: [z1, z1 + v] }))} />
        {hangs && <Cm label="Off the floor, cm" value={z1} min={0} max={1000} onChange={v => onPlan(sizeTo(plan, id, { z: [v, v + z2 - z1] }))} />}
      </div>
      <Field label="Move it 5 cm" group>
        <div className="flex">
          <IconBtn icon={ArrowLeft} label="Left" onClick={() => nudge(-50, 0)} /><IconBtn icon={ArrowUp} label="Up" onClick={() => nudge(0, -50)} />
          <IconBtn icon={ArrowDown} label="Down" onClick={() => nudge(0, 50)} /><IconBtn icon={ArrowRight} label="Right" onClick={() => nudge(50, 0)} />
        </div>
      </Field>
    </Section>
  )
}

const hex = n => '#' + (n ?? 0x9a3222).toString(16).padStart(6, '0')

export function Floor({ plan, problems, onPlan, onPick, locked }) {
  return (
    <>
      <Section title="Worth a look" testid="designer-problems" hint={problems.length ? 'You can save with these.' : null}>
        {!problems.length && <p className="text-sm">Nothing is in the way.</p>}
        {problems.length > 0 && <ul className="space-y-2">{problems.map(p => <li key={p.id + p.text} className="space-y-1"><p className="text-sm">{p.text}</p><Btn onClick={() => onPick(p.id)}>Show it</Btn></li>)}</ul>}
      </Section>
      {!locked && (
        <Section title="The floor">
          <Field label="Name"><input value={plan.name || ''} maxLength={120} onChange={e => onPlan({ ...plan, name: e.target.value })} className={inputCls} /></Field>
          <Field label="Colour" hint="The counter, the panels and the uniforms."><input type="color" value={hex(plan.accent)} onChange={e => onPlan({ ...plan, accent: parseInt(e.target.value.slice(1), 16) })} className="block h-12 w-20 rounded-lg border bg-background touch-manipulation" /></Field>
          <Field label="Where people stand" group hint={plan.spots?.auto ? 'Worked out from the tills, the doors and the kitchen each time something moves.' : 'As this plan came: guests keep to it when you move the counter.'}>
            {plan.spots?.auto ? <p className="text-sm">By itself.</p> : <Btn onClick={() => onPlan({ ...plan, spots: { auto: true } })}>Work it out again</Btn>}
          </Field>
        </Section>
      )}
    </>
  )
}

/** Where a plan starts: a ready made one, an empty room, or one saved here before. `onClose` null: there is nothing to go back to. */
export function StartFrom({ venueId, first, onStart, onClose }) {
  const api = useApi()
  const [tab, setTab] = useState('new')
  const [wide, setWide] = useState(8)
  const [deep, setDeep] = useState(6)
  const kept = useQuery({ queryKey: ['scene-plan-versions', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/plan/versions`), staleTime: 0 })
  const versions = kept.data?.versions || []
  const open = useMutation({ mutationFn: id => api.get(`/scene/venues/${venueId}/plan/versions/${id}`), onSuccess: r => onStart(r.plan) })
  return (
    <Modal title={first ? 'Where do you want to start?' : 'Start from another plan'} onClose={onClose} dirty={false} testid="designer-start">
      {!first && <p className="text-sm">It takes the place of what is on the page. Nothing is saved until you save, and Undo brings this one back.</p>}
      {versions.length > 0 && <Tabs label="Where from" value={tab} onChange={setTab} tabs={[{ key: 'new', label: 'A new plan' }, { key: 'before', label: 'Saved before' }]} />}
      {tab === 'new' && <>
        <Section title="An empty room">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Width, metres"><NumberBox value={wide} decimals={2} min={2} max={38} onChange={setWide} /></Field>
            <Field label="Depth, metres"><NumberBox value={deep} decimals={2} min={2} max={38} onChange={setDeep} /></Field>
            <Btn kind={first ? 'main' : 'plain'} disabled={!wide || !deep} onClick={() => onStart(emptyRoom({ wide: wide * 1000, deep: deep * 1000 }))}>Start with this room</Btn>
          </div>
        </Section>
        <Section title="A ready made plan">
          <div className="flex flex-wrap gap-2">{[...READY_PLANS, SAMPLE_PLAN].map(p => <Btn key={p.name} onClick={() => onStart(p)}>{p.name}</Btn>)}</div>
        </Section>
      </>}
      {tab === 'before' && versions.map(v => (
        <div key={v.id} className="flex flex-wrap items-center gap-3 border-b pb-3">
          <p className="text-sm flex-1 min-w-[12rem]"><strong>{v.name || 'Floor plan'}</strong>, {v.things === 1 ? '1 thing' : v.things + ' things'}. Saved {format(new Date(v.saved_at), 'd MMM yyyy, HH:mm')}{v.saved_by ? ' by ' + v.saved_by : ''}.</p>
          <Btn busy={open.isPending && open.variables === v.id} onClick={() => open.mutate(v.id)}>Open it</Btn>
        </div>
      ))}
      <ErrorNote error={kept.error || open.error} />
    </Modal>
  )
}
