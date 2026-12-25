// src/components/purchasing/units.jsx
//
// An item's units and yield (inventory phase 1, migration 298), its Units and
// yield on Items and prices:
//   - Yield: the usable share after trimming (an onion 88%). Recipes divide
//     what they use by it to say what has to be bought.
//   - Usual units: the unit recipes usually give it in and the unit it is
//     counted in (a standard unit of its kind, or one of its own).
//   - Its own units: "1 slice = 20 g", "1 each = 150 g" for an item kept in
//     grams. Recipes cost it through them (toBase() in shared/costing.js);
//     a unit a recipe uses can't be deleted (the API says which recipes).
//   - Energy (inventory phase 8b, migration 318): kcal per 100 g (per 100 ml,
//     or per one for an item kept in each) of the part that goes in, and where
//     it came from. The recipes area's calorie check reads it
//     (shared/calorieCheck.js); empty is unknown, a gap there.
//   - On food labels (inventory.labels, migration 415): what one weighs, for an
//     item kept in each, and whether it is food at all.
// Each part saves with its own button. A part not changed here follows the item
// as stored, a changed one keeps its changes until its own Save (and is asked
// about before another part or the way out drops it). API: routes/inventory.js.

import { useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Plus, Sparkles } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Check, ConfirmDelete, ErrorNote, Field, Note, Pick, SaveRow, Section, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { UNITS, fmtNum } from '@shared/procurement.js'
import { unitChoices, unitNameProblem, asBought } from '@shared/costing.js'
import { energyOf, energyProblem, KCAL_SOURCE_MAX } from '@shared/calorieCheck.js'
import { ASSISTANT_NAME } from '@shared/assistant.js'

const baseLabel = u => UNITS[u]?.label ?? u

export function UnitsCard({ item, canEdit, onSaved }) {
  return (
    <div className="space-y-4">
      <YieldForm item={item} canEdit={canEdit} onSaved={onSaved} />
      <OwnUnits item={item} canEdit={canEdit} onSaved={onSaved} />
      <EnergyForm item={item} canEdit={canEdit} onSaved={onSaved} />
      <LabelForm item={item} canEdit={canEdit} onSaved={onSaved} />
    </div>
  )
}

// The item's energy as the form holds it: the figure for its kind of unit, and where it came from.
const energyOfItem = i => ({ kcal: energyOf(i).figure ?? '', source: i.kcal_source || '' })
const energyDiffers = (a, b) => String(a.kcal ?? '') !== String(b.kcal ?? '') || a.source.trim() !== b.source.trim()

/** Energy (phase 8b): what the calorie check adds up. Empty is unknown, never nothing. */
function EnergyForm({ item, canEdit, onSaved }) {
  const api = useApi()
  const initial = energyOfItem(item)
  const [f, setF] = useState(initial)
  const [was, setWas] = useState(initial)
  if (energyDiffers(was, initial)) {
    setWas(initial)
    if (!energyDiffers(f, was)) setF(initial)
  }
  const each = item.base_unit === 'each'
  const per = energyOf(item).per
  const value = f.kcal === '' || f.kcal == null ? null : Number(f.kcal)
  const body = each ? { kcal_each: value } : { kcal_per_100g: value }
  const problem = value != null && (Number.isNaN(value) ? 'A number of kcal' : energyProblem(item, body))
  const dirty = energyDiffers(f, initial)
  const save = useMutation({
    mutationFn: () => api.patch('/inventory/items/' + item.id, { ...body, kcal_source: f.source.trim() || null }),
    onSuccess: saved => { setF(energyOfItem(saved)); setWas(energyOfItem(saved)); onSaved(saved) },
  })
  return (
    <Section title="Energy" hint="Recipes add it up to suggest a dish's calories." testid="inv-energy">
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label={'kcal ' + (each ? 'each' : 'per ' + per)} error={problem || null} hint={problem ? null : 'Of the part you use, after trimming. Empty: not known.'}>
          <NumInput value={f.kcal} disabled={!canEdit || save.isPending} onChange={v => setF(x => ({ ...x, kcal: v ?? '' }))}
            className={cn(problem && 'border-destructive')} data-testid="inv-energy-kcal" />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Where it came from" hint="The label, the spec sheet or a food table.">
            <input className={inputCls} value={f.source} maxLength={KCAL_SOURCE_MAX} disabled={!canEdit || save.isPending}
              onChange={e => setF(x => ({ ...x, source: e.target.value }))} placeholder={canEdit ? 'Brakes spec sheet, Nov 2026' : undefined} data-testid="inv-energy-source" />
          </Field>
        </div>
      </div>
      {canEdit && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} disabled={!!problem} testid="inv-energy-save" />}
    </Section>
  )
}

const labelOfItem = i => ({ each_weight_g: i.each_weight_g ?? null, not_food: !!i.not_food })
const labelDiffers = (a, b) => (a.each_weight_g ?? null) !== (b.each_weight_g ?? null) || a.not_food !== b.not_food

/** Food labels (inventory.labels): what one weighs puts a list of ingredients in order; a box is never on one. */
function LabelForm({ item, canEdit, onSaved }) {
  const api = useApi()
  const initial = labelOfItem(item)
  const [f, setF] = useState(initial)
  const [was, setWas] = useState(initial)
  if (labelDiffers(was, initial)) {
    setWas(initial)
    if (!labelDiffers(f, was)) setF(initial)
  }
  const each = item.base_unit === 'each'
  const wrong = f.each_weight_g != null && !(f.each_weight_g > 0)
  const save = useMutation({
    mutationFn: () => api.patch('/inventory/items/' + item.id, { not_food: f.not_food, ...(each ? { each_weight_g: f.each_weight_g } : {}) }),
    onSuccess: saved => { setF(labelOfItem(saved)); setWas(labelOfItem(saved)); onSaved(saved) },
  })
  return (
    <Section title="On food labels" hint="How each supplier's product is written on a label is with its allergens." testid="inv-label">
      {each && !f.not_food && (
        <Field label="What one weighs (g)" error={wrong ? 'More than nothing.' : null} hint={wrong ? null : 'A label lists ingredients heaviest first. Empty: not known.'} className="max-w-xs">
          <NumInput value={f.each_weight_g} disabled={!canEdit || save.isPending} onChange={v => setF(x => ({ ...x, each_weight_g: v ?? null }))} className={cn(wrong && 'border-destructive')} data-testid="inv-each-weight" />
        </Field>
      )}
      <Check checked={f.not_food} onChange={v => setF(x => ({ ...x, not_food: v }))} disabled={!canEdit || save.isPending} testid="inv-not-food" label="It isn't food" hint="A box or a napkin. It is never on a label." />
      {canEdit && <SaveRow dirty={labelDiffers(f, initial)} mutation={save} onSave={() => save.mutate()} disabled={wrong} testid="inv-label-save" />}
    </Section>
  )
}

// yield_source (inventory.yield-from-pepper-marked): 'pepper' while the yield is Pepper's suggestion as it was.
const yieldOfItem = i => ({ yield_pct: i.yield_pct ?? 100, yield_source: i.yield_source ?? null, recipe_unit: i.recipe_unit || '', count_unit: i.count_unit || '' })
const yieldDiffers = (a, b) => Number(a.yield_pct) !== Number(b.yield_pct) || a.yield_source !== b.yield_source || a.recipe_unit !== b.recipe_unit || a.count_unit !== b.count_unit

function YieldForm({ item, canEdit, onSaved }) {
  const api = useApi()
  const initial = yieldOfItem(item)
  const [f, setF] = useState(initial)
  // The item as stored changed (another card saved, a unit renamed): follow it unless changed here.
  const [was, setWas] = useState(initial)
  if (yieldDiffers(was, initial)) {
    setWas(initial)
    if (!yieldDiffers(f, was)) setF(initial)
  }
  const choices = unitChoices(item)
  const dirty = yieldDiffers(f, initial)
  const wrong = f.yield_pct == null || f.yield_pct < 1 || f.yield_pct > 100
  const save = useMutation({
    mutationFn: () => api.patch('/inventory/items/' + item.id, {
      yield_pct: Number(f.yield_pct), yield_source: f.yield_source, recipe_unit: f.recipe_unit || null, count_unit: f.count_unit || null,
    }),
    onSuccess: saved => { setF(yieldOfItem(saved)); setWas(yieldOfItem(saved)); onSaved(saved) },
  })
  const unitList = [{ value: '', label: 'Not set' }, ...choices.map(u => ({ value: u, label: baseLabel(u) }))]
  return (
    <Section title="Yield and usual units" testid="inv-yield">
      <div className="grid sm:grid-cols-3 gap-3">
        <Field label="Yield (%)" error={wrong ? 'Between 1 and 100.' : null} hint={wrong ? null : 'What is left to use after trimming. An onion: about 88.'}>
          <NumInput value={f.yield_pct} disabled={!canEdit || save.isPending} onChange={v => setF(x => ({ ...x, yield_pct: v, yield_source: null }))}
            className={cn(wrong && 'border-destructive')} data-testid="inv-yield-pct" />
        </Field>
        <Field label="In recipes, given in">
          <Pick className="w-full" value={f.recipe_unit} disabled={!canEdit || save.isPending} onChange={v => setF(x => ({ ...x, recipe_unit: v }))} options={unitList} data-testid="inv-recipe-unit" />
        </Field>
        <Field label="In a stock count, counted in">
          <Pick className="w-full" value={f.count_unit} disabled={!canEdit || save.isPending} onChange={v => setF(x => ({ ...x, count_unit: v }))} options={unitList} />
        </Field>
      </div>
      {f.yield_source === 'pepper' && (
        <p className="text-sm text-sky-900" data-testid="inv-yield-from-pepper">
          {ASSISTANT_NAME}&apos;s suggestion, not weighed here. Weigh one before and after trimming, and put in what you find.
        </p>
      )}
      {canEdit && <YieldSuggestion item={item} onUse={pct => setF(x => ({ ...x, yield_pct: pct, yield_source: 'pepper' }))} />}
      {Number(f.yield_pct) < 100 && !wrong && (
        <p className="text-sm text-muted-foreground">
          For {fmtNum(100)} {baseLabel(item.base_unit)} in a recipe you buy {fmtNum(asBought(100, Number(f.yield_pct)), item.base_unit === 'each' ? 2 : 0)} {baseLabel(item.base_unit)}.
        </p>
      )}
      {canEdit && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} disabled={wrong} testid="inv-yield-save" />}
    </Section>
  )
}

/**
 * A typical yield for the item, asked of Pepper (inventory phase 3; POST
 * /api/ai/recipes/yield): shown as a suggestion with its words, put in the
 * box only when the person taps Use, and saved only with its own Save.
 */
function YieldSuggestion({ item, onUse }) {
  const api = useApi()
  const { data: ai } = useQuery({ queryKey: ['ai-status'], queryFn: () => api.get('/ai/status'), staleTime: 60_000 })
  const ask = useMutation({ mutationFn: () => api.post('/ai/recipes/yield', { item_id: item.id }) })
  if (!ai?.can_chat) return null
  const s = ask.data
  return (
    <div className="space-y-2" data-testid="inv-yield-suggest">
      {!s && (
        <Btn busy={ask.isPending} onClick={() => ask.mutate()} data-testid="inv-yield-ask"><Sparkles className="w-4 h-4" />Suggest a usual yield</Btn>
      )}
      {s && (
        <Note tone="info" className="flex flex-wrap items-center gap-2" testid="inv-yield-suggestion">
          <span className="flex-1 min-w-[12rem]">
            <span className="font-medium">{ASSISTANT_NAME} suggests {fmtNum(s.yield_pct)}%</span>
            {s.low != null && s.high != null && s.low !== s.high && <span> (usually {fmtNum(s.low)} to {fmtNum(s.high)}%)</span>}
            {s.words && <span className="block">{s.words}</span>}
            {!s.sure && <span className="block">Only a guess: the name doesn&apos;t say enough.</span>}
            <span className="block">Weigh one before and after trimming to know yours. Use puts it in the box above; it is saved when you tap Save.</span>
          </span>
          <Btn className="text-foreground" onClick={() => onUse(s.yield_pct)} data-testid="inv-yield-use">{'Use ' + fmtNum(s.yield_pct) + '%'}</Btn>
          <Btn kind="quiet" onClick={() => ask.reset()}>No thanks</Btn>
        </Note>
      )}
      <ErrorNote error={ask.error} />
    </div>
  )
}

function OwnUnits({ item, canEdit, onSaved }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [qty, setQty] = useState(null)
  const problem = name.trim() ? unitNameProblem(name, item) : null
  const add = useMutation({
    mutationFn: () => api.post('/inventory/items/' + item.id + '/units', { name: name.trim(), base_qty: qty }),
    onSuccess: saved => { setName(''); setQty(null); onSaved(saved) },
  })
  const units = item.units || []
  useUnsavedWork(!!name.trim() || qty != null)
  return (
    <Section title="Units of its own" testid="inv-units"
      hint={'A slice, a portion, a tub: besides ' + unitChoices({ base_unit: item.base_unit }).map(baseLabel).join(', ') + '.'}>
      {!units.length && !canEdit && <p className="text-sm text-muted-foreground">None.</p>}
      {units.length > 0 && (
        <div className="rounded-xl border divide-y bg-background">
          {units.map(u => <UnitRow key={u.id + u.name + u.base_qty} unit={u} item={item} canEdit={canEdit} onSaved={onSaved} />)}
        </div>
      )}
      {canEdit && (
        <div className="flex flex-wrap items-end gap-2">
          <Field label="A new unit">
            <input className={cn(inputCls, 'w-36', problem && 'border-destructive')} value={name} placeholder="portion" maxLength={30}
              onChange={e => setName(e.target.value)} data-testid="inv-unit-name" />
          </Field>
          <Field label={'One is how many ' + baseLabel(item.base_unit) + '?'}>
            <NumInput value={qty} onChange={setQty} className="w-28" data-testid="inv-unit-qty" />
          </Field>
          <Btn disabled={!name.trim() || !!problem || !(qty > 0)} busy={add.isPending} onClick={() => add.mutate()} data-testid="inv-unit-add"><Plus className="w-4 h-4" />Add the unit</Btn>
        </div>
      )}
      {problem && <p className="text-sm text-red-700" role="alert">{problem}</p>}
      <ErrorNote error={add.error} />
    </Section>
  )
}

function UnitRow({ unit, item, canEdit, onSaved }) {
  const api = useApi()
  const [name, setName] = useState(unit.name)
  const [qty, setQty] = useState(unit.base_qty)
  const dirty = name.trim() !== unit.name || Number(qty) !== Number(unit.base_qty)
  const problem = name.trim().toLowerCase() !== unit.name.toLowerCase() ? unitNameProblem(name, item, { except: unit.id }) : (!name.trim() ? 'Give the unit a name' : null)
  const save = useMutation({
    mutationFn: () => api.patch('/inventory/units/' + unit.id, { name: name.trim(), base_qty: qty }),
    onSuccess: onSaved,
  })
  const del = useMutation({ mutationFn: () => api.delete('/inventory/units/' + unit.id), onSuccess: onSaved })
  useUnsavedWork(dirty)
  return (
    <div className="px-3 py-2 space-y-1" data-testid="inv-unit-row">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm text-muted-foreground">1</span>
        <input className={cn(inputCls, 'w-32', problem && 'border-destructive')} value={name} disabled={!canEdit || save.isPending} maxLength={30}
          onChange={e => setName(e.target.value)} aria-label="Unit name" />
        <span className="text-sm text-muted-foreground">=</span>
        <NumInput value={qty} onChange={setQty} disabled={!canEdit || save.isPending} className="w-24" aria-label={'How many ' + baseLabel(item.base_unit)} />
        <span className="text-sm text-muted-foreground">{baseLabel(item.base_unit)}</span>
        <span className="flex-1" />
        {canEdit && dirty && (
          <Btn disabled={!!problem || !(qty > 0)} busy={save.isPending} onClick={() => save.mutate()}>Save</Btn>
        )}
        {canEdit && <ConfirmDelete label={'Delete ' + unit.name} onConfirm={() => del.mutate()} disabled={del.isPending} />}
      </div>
      {problem && <p className="text-sm text-red-700" role="alert">{problem}</p>}
      <ErrorNote error={save.error || del.error} />
    </div>
  )
}
