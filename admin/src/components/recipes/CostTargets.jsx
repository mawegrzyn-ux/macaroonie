// src/components/recipes/CostTargets.jsx
//
// Menu margins' cost targets (?targets=1 on /menu-margins, behind the page's
// Cost targets button): the cost % every dish should stay at and the most it
// may reach, with sections' and dishes' own, and which prices the price alerts
// follow. One Save, sent whole (rule 13): what is there now is what is kept.
// Under it, which menu sections are drinks (DrinksCard.jsx, its own Save).
//
//   CostTargets({ settings, sections, dishes, canManage, onBack })
//   API PUT /api/menu-margins/settings

import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useSavedDraft } from '@/hooks/useSavedDraft'
import { Btn, ConfirmDelete, Pick, SaveRow, Section } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { ALERT_BASES, ALERT_BASIS_KEYS } from '@shared/priceCreep.js'
import DrinksCard from './DrinksCard'
import { targetsProblem } from './marginWords'

const ALERT_BASIS_LABELS = { standard: 'The list prices each venue orders at', last: 'The last price paid', average: 'The average price paid' }

// The whole settings go back on Save: the group's, each section's own, each dish's own, the alerts' basis.
const from = s => ({
  target_pct: s.target_pct, limit_pct: s.limit_pct,
  sections: (s.sections || []).map(x => ({ section_id: x.section_id, target_pct: x.target_pct, limit_pct: x.limit_pct })),
  dishes: (s.dishes || []).map(x => ({ dish_id: x.dish_id, target_pct: x.target_pct, limit_pct: x.limit_pct })),
  alerts_basis: s.alerts_basis || 'standard',
})

/** "Aim for [28] %, never more than [33] %." */
function Limits({ value, onChange, disabled, of, testid }) {
  const box = (key, label) => (
    <span className="inline-flex items-center gap-1.5">
      <NumInput value={value[key]} onChange={v => onChange({ [key]: v })} disabled={disabled} className="w-20" aria-label={label + ' for ' + of} data-testid={testid && testid + (key === 'target_pct' ? '-target' : '-limit')} />%
    </span>
  )
  return <span className="flex flex-wrap items-center gap-x-2 gap-y-2 text-sm">Aim for {box('target_pct', 'Target %')} and never more than {box('limit_pct', 'Limit %')}</span>
}

export default function CostTargets({ settings, sections = [], dishes = [], canManage, onBack }) {
  const api = useApi()
  const qc = useQueryClient()
  const [d, setD, savedAs] = useSavedDraft(settings, from)
  const save = useMutation({
    mutationFn: sent => api.put('/menu-margins/settings', sent),
    onSuccess: (_, sent) => { savedAs(sent); qc.invalidateQueries({ queryKey: ['menu-margins'] }) },
  })
  if (!d) return null
  const dirty = JSON.stringify(d) !== JSON.stringify(from(settings))
  const problem = targetsProblem(d)
  const savedNames = Object.fromEntries((settings.dishes || []).filter(x => x.name).map(x => [x.dish_id, x.name + (x.menu ? ' (' + x.menu + ')' : '')]))
  const dishName = id => dishes.find(x => x.dish_id === id)?.name || savedNames[id] || 'A dish of another menu'
  const titleOf = id => sections.find(s => s.id === id)?.title || 'A section of another menu'
  const freeSections = sections.filter(s => !d.sections.some(x => x.section_id === s.id))
  const freeDishes = dishes.filter(x => x.dish_id && !d.dishes.some(y => y.dish_id === x.dish_id))
  const change = (list, i, patch) => setD(x => ({ ...x, [list]: x[list].map((s, j) => (j === i ? { ...s, ...patch } : s)) }))
  const take = (list, i) => setD(x => ({ ...x, [list]: x[list].filter((_, j) => j !== i) }))
  const add = (list, own) => setD(x => ({ ...x, [list]: [...x[list], { ...own, target_pct: x.target_pct, limit_pct: x.limit_pct }] }))
  const row = (list, x, i, name) => (
    <li key={x.section_id || x.dish_id} className="px-4 py-2 flex flex-wrap items-center gap-x-4 gap-y-1">
      <span className="flex-1 min-w-[10rem] text-sm font-semibold">{name}</span>
      <Limits value={x} onChange={patch => change(list, i, patch)} disabled={!canManage} of={name} />
      {canManage && <ConfirmDelete label={'Take ' + name + '\'s own off'} confirmLabel="Yes, take it off" onConfirm={() => take(list, i)} />}
    </li>
  )
  return (
    <div className="space-y-4 max-w-4xl">
      <div><Btn onClick={onBack} data-testid="targets-back"><ArrowLeft className="w-4 h-4" />Margins</Btn></div>
      <div className="space-y-4" data-testid="targets">
        <Section title="Every dish" hint="How much of a dish's price, before VAT, its ingredients should cost.">
          <Limits value={d} onChange={patch => setD(x => ({ ...x, ...patch }))} disabled={!canManage} of="every dish" testid="targets" />
          <p className="text-sm text-muted-foreground">A dish at the first or under is on target. Between the two it is over target. Above the second it is over the limit.</p>
        </Section>
        <Section title="Sections and dishes with their own" hint="A dish's own beats its section's, and a section's beats the one for every dish.">
          {d.sections.length > 0 && <ul className="rounded-xl bg-background divide-y">{d.sections.map((s, i) => row('sections', s, i, titleOf(s.section_id)))}</ul>}
          {d.dishes.length > 0 && <ul className="rounded-xl bg-background divide-y" data-testid="targets-dishes">{d.dishes.map((x, i) => row('dishes', x, i, dishName(x.dish_id)))}</ul>}
          {!d.sections.length && !d.dishes.length && <p className="text-sm text-muted-foreground">None: every dish has the same.</p>}
          {canManage && (freeSections.length > 0 || freeDishes.length > 0) && (
            <div className="flex flex-wrap gap-2">
              {freeSections.length > 0 && <Pick value="" label="Give a section its own" onChange={id => id && add('sections', { section_id: id })} data-testid="targets-section"
                options={[{ value: '', label: 'Give a section its own' }, ...freeSections.map(s => ({ value: s.id, label: s.title }))]} />}
              {freeDishes.length > 0 && <Pick value="" label="Give a dish its own" onChange={id => id && add('dishes', { dish_id: id })} data-testid="targets-dish"
                options={[{ value: '', label: 'Give a dish its own' }, ...freeDishes.map(x => ({ value: x.dish_id, label: x.name }))]} />}
            </div>
          )}
        </Section>
        <Section title="Price alerts" hint="You are told when a price change takes a dish over its target. Home and your rules go by the same prices.">
          <Pick value={d.alerts_basis} disabled={!canManage} label="Price alerts follow" onChange={v => setD(x => ({ ...x, alerts_basis: v }))} className="max-w-full" data-testid="targets-alerts-basis"
            options={ALERT_BASIS_KEYS.map(k => ({ value: k, label: ALERT_BASIS_LABELS[k] }))} />
          <p className="text-sm text-muted-foreground">{ALERT_BASES[d.alerts_basis]}.</p>
        </Section>
        {canManage && (
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(d)} disabled={!!problem} label="Save the targets" testid="targets-save"
            refused={problem ? <span className="text-amber-800">{problem}.</span> : null} />
        )}
      </div>
      <DrinksCard canManage={canManage} />
    </div>
  )
}
