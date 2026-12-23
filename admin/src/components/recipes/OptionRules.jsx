// src/components/recipes/OptionRules.jsx
//
// What options do to a dish's recipe (inventory phase 2, decision D3): the
// Recipes page's Options tab, one option's page, and the rule form the dish's
// page also uses for a dish's own answer or its own one-off options. A rule
// adds (an item or a prep recipe, how much), takes an item out, swaps one for
// another, scales the recipe, is a recipe of its own (a side) or changes
// nothing; an option with no rule follows its group's variation type, and an
// addition or a side with none is a gap. The till's No, Light, Extra and On
// the side act on the option's own lines. Each rule saves with its own button
// and is sent whole (rule 13); why it can't be saved is ruleProblem()'s
// (shared/costing.js). The page's header is said with usePageHead(); the
// sentences are marginWords.js. API: routes/recipeOptions.js.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ChevronRight, ListChecks, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, Pick, SaveRow, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { ALSO_MAX, RULE_ACTIONS, ruleProblem } from '@shared/costing.js'
import { usePickers, SearchPick, Waiting, penceText, rowCls, unitLabel, usePageHead } from './shared'
import { TYPE_WORDS, optionPageSays, optionSays, optionsSays } from './marginWords'

const STATE_LOOK = {
  rule: { label: 'Says what it does', tone: 'done' },
  default: { label: 'Changes nothing', tone: 'plain' },
  gap: { label: 'Not said yet', tone: 'due' },
}

export function StateBadge({ state }) {
  const look = STATE_LOOK[state] || STATE_LOOK.default
  return <span className="inline-flex" data-state={state}><Chip tone={look.tone}>{look.label}</Chip></span>
}

// ── The Options tab ───────────────────────────────────────────

export function OptionList({ onOpen }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-options'], queryFn: () => api.get('/recipe-options') })
  usePageHead({ says: data ? optionsSays(data) : null })
  const [show, setShow] = useState('')
  if (isLoading) return <Waiting />
  if (error) return <ErrorNote error={error} />
  const c = data.counts
  if (!data.groups.length) {
    return (
      <EmptyPage icon={ListChecks} title="No options yet" text="Sizes, toppings and sides are made under Menus, Dish options. Each one then says here what it does to a recipe.">
        <Link to="/menus/variant-groups" className={btnCls('main')}>Go to Dish options</Link>
      </EmptyPage>
    )
  }
  const groups = data.groups.map(g => ({ ...g, options: g.options.filter(o => !show || o.state === show) })).filter(g => g.options.length)
  return (
    <div className="space-y-4" data-testid="option-list">
      <Pick value={show} onChange={setShow} label="Which options" data-testid="option-states" options={[
        { value: '', label: 'Every option (' + c.options + ')' }, { value: 'gap', label: 'Not said yet (' + c.gap + ')' },
        { value: 'rule', label: 'Says what it does (' + c.rule + ')' }, { value: 'default', label: 'Changes nothing (' + c.default + ')' },
      ]} />
      {!groups.length && <p className="text-sm text-muted-foreground py-4">No option is like that.</p>}
      {groups.map(g => (
        <Section key={g.id} title={g.name} hint={(TYPE_WORDS[g.variation_type] ? TYPE_WORDS[g.variation_type] + '. ' : '') + (g.dishes ? 'On ' + g.dishes + (g.dishes === 1 ? ' dish.' : ' dishes.') : 'On no dish yet.')}>
          <ul className="rounded-xl bg-background divide-y overflow-hidden">
            {g.options.map(o => (
              <li key={o.id}>
                {/* kit-ok: the whole row is one tap target */}
                <button type="button" onClick={() => onOpen(o.id)} data-testid="option-row" data-name={o.label} className={rowCls}>
                  <span className="flex-1 min-w-0">
                    <span className="font-semibold">{o.label}</span>
                    {o.price_pence > 0 && <span className="text-sm text-muted-foreground"> {penceText(o.price_pence)}</span>}
                    <span className="block text-sm">
                      {optionSays(o, g.variation_type)}
                      {o.exceptions > 0 && <span className="text-muted-foreground">{' ' + o.exceptions + (o.exceptions === 1 ? ' dish does it its own way.' : ' dishes do it their own way.')}</span>}
                    </span>
                  </span>
                  {o.state === 'gap' && <StateBadge state={o.state} />}
                  <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                </button>
              </li>
            ))}
          </ul>
        </Section>
      ))}
    </div>
  )
}

// ── One option ────────────────────────────────────────────────

const FROM_WORDS = { dish: 'Does it its own way.', option: 'As said above.', default: 'As its group.' }

export function OptionEditor({ optionId, onClose, onOpenDish, canManage, back = 'All options' }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-option', optionId], queryFn: () => api.get('/recipe-options/options/' + optionId) })
  usePageHead({ title: data?.option.label ?? null, says: data ? optionPageSays(data) : null })
  const [editing, setEditing] = useState(null)
  const goBack = <div><Btn onClick={onClose} data-testid="option-back"><ArrowLeft className="w-4 h-4" />{back}</Btn></div>
  if (isLoading) return <>{goBack}<Waiting /></>
  if (error) return <>{goBack}<ErrorNote error={error} /></>
  const o = data.option
  return (
    <div className="space-y-4 max-w-4xl" data-testid="option-editor">
      {goBack}
      <Section title="What it does to every dish" hint={'It is in ' + o.group + (o.price_pence > 0 ? ' and costs the guest ' + penceText(o.price_pence) : '') + '.'}>
        <RuleForm target={{ option_id: o.id, dish_id: null, option_label: null }} rule={data.rule} canManage={canManage}
          invalidate={[['recipe-option', optionId], ['recipe-options']]} testid="option-rule" />
      </Section>
      <Section title={'Dishes with ' + o.group} hint="A dish can do it its own way: a large pizza takes more cheese than a large garlic bread.">
        {!data.dishes.length ? <p className="text-sm text-muted-foreground">No dish has this option group yet.</p> : (
          <ul className="rounded-xl bg-background divide-y" data-testid="option-dishes">
            {data.dishes.map(d => (
              <li key={d.id} className="px-4 py-2 min-h-[56px] flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-[12rem]">
                  <span className="font-semibold">{d.name}</span>
                  <span className="block text-sm text-muted-foreground">{[d.menu, d.section].filter(Boolean).join(', ')}. {FROM_WORDS[d.rule_from] || FROM_WORDS.default}</span>
                </span>
                {canManage && <Btn onClick={() => setEditing(d)} data-testid="option-dish-rule">{d.rule_from === 'dish' ? 'Change it' : 'Set its own'}</Btn>}
                <Btn kind="quiet" onClick={() => onOpenDish(d.id)}>Open the dish</Btn>
              </li>
            ))}
          </ul>
        )}
      </Section>
      {editing && (
        <RuleModal title={o.label + ' on ' + editing.name} target={{ option_id: o.id, dish_id: editing.id, option_label: null }}
          rule={data.exceptions.find(x => x.dish_id === editing.id) || null} canManage={canManage}
          invalidate={[['recipe-option', optionId], ['recipe-options'], ['recipe-dish', editing.id]]} onClose={() => setEditing(null)} />
      )}
    </div>
  )
}

// ── A rule, edited ────────────────────────────────────────────

const blankRule = { action: 'nothing', item_id: null, sub_recipe_id: null, swap_item_id: null, qty: null, unit: null, factor: null, recipe_id: null, note: '', also: [] }
const ruleOf = r => (r ? {
  action: r.action, item_id: r.item_id, sub_recipe_id: r.sub_recipe_id, swap_item_id: r.swap_item_id, qty: r.qty == null ? null : Number(r.qty),
  unit: r.unit, factor: r.factor == null ? null : Number(r.factor), recipe_id: r.recipe_id, note: r.note || '',
  also: (Array.isArray(r.also) ? r.also : []).map(l => ({ item_id: l.item_id ?? null, sub_recipe_id: l.sub_recipe_id ?? null, qty: l.qty == null ? null : Number(l.qty), unit: l.unit ?? null })),
} : { ...blankRule, action: '' })   // nothing said yet, so that "Changes nothing" is an answer that can be saved
const bodyOf = (target, d) => ({
  ...target, action: d.action, item_id: d.item_id || null, sub_recipe_id: d.sub_recipe_id || null, swap_item_id: d.swap_item_id || null,
  qty: d.qty ?? null, unit: d.unit || null, factor: d.factor ?? null, recipe_id: d.recipe_id || null, note: (d.note || '').trim() || null,
  also: d.action === 'add' ? d.also.map(l => ({ item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null, qty: l.qty, unit: l.unit })) : [],
})
// The kinds of rule, as the end of "It ...".
const ACTION_WORDS = { add: 'Adds something', remove: 'Takes something out', swap: 'Swaps something', scale: 'Changes the size', recipe: 'Is a recipe of its own', nothing: 'Changes nothing' }
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** The rule for one option (target: { option_id, dish_id, option_label }), saved whole with its own button. onDirty(yes) tells a window it holds work. */
export function RuleForm({ target, rule, canManage, invalidate = [], onSaved, onDirty, testid = 'rule-form' }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers, error: pickersError } = usePickers()
  const [d, setD] = useState(() => ruleOf(rule))
  // What the form started from, or was last saved as: a fresh copy takes its place unless something was changed since.
  const base = useRef(ruleOf(rule))
  useEffect(() => {
    const next = ruleOf(rule), was = base.current
    base.current = next
    setD(now => (same(now, was) ? next : now))
  }, [rule?.id, rule?.updated_at])
  const dirty = !same(d, ruleOf(rule))
  useEffect(() => { onDirty?.(dirty) }, [dirty])
  const set = patch => setD(x => ({ ...x, ...patch }))
  const items = useMemo(() => (pickers?.items || []).map(i => ({ id: i.id, name: i.name, hint: 'in ' + i.unit_choices.map(unitLabel).join(', '), units: i.unit_choices })), [pickers])
  const preps = useMemo(() => (pickers?.recipes || []).map(r => ({ id: r.id, name: r.name, hint: 'prep, made in ' + unitLabel(r.yield_unit), units: r.unit_choices })), [pickers])
  const dishes = useMemo(() => (pickers?.dishes || []).filter(r => r.is_active).map(r => ({ id: r.id, name: r.name, hint: 'dish recipe' })), [pickers])
  const after = () => { for (const k of invalidate) qc.invalidateQueries({ queryKey: k }); qc.invalidateQueries({ queryKey: ['menu-margins'] }) }
  const save = useMutation({
    mutationFn: sent => api.put('/recipe-options/rules', bodyOf(target, sent)),
    onSuccess: (r, sent) => { base.current = sent; after(); onSaved?.(r) },
  })
  const del = useMutation({
    mutationFn: () => api.delete('/recipe-options/rules/' + rule.id),
    // What was saved before is gone: Saved beside the button would no longer be true.
    onSuccess: () => { base.current = d; save.reset(); after(); onSaved?.(null) },
  })
  const lineUnits = d.action === 'swap' ? items.find(i => i.id === d.swap_item_id)?.units
    : d.sub_recipe_id ? preps.find(p => p.id === d.sub_recipe_id)?.units : items.find(i => i.id === d.item_id)?.units
  const edit = canManage
  const problem = ruleProblem(bodyOf(target, d))
  // A dish with no answer of its own follows the option's: that is in its cost.
  const unsaid = target.dish_id && target.option_id ? 'It does what the option does on every dish, until you say something else here.' : 'Nothing is said yet, so it is in no cost and no stock figure.'
  return (
    <div className="space-y-4" data-testid={testid}>
      <Field label="What it does" group hint={RULE_ACTIONS.find(a => a.key === d.action)?.hint || unsaid}>
        <Segmented value={d.action} disabled={!edit} label="What it does" testid="rule-action"
          onChange={k => set({ ...blankRule, note: d.note, action: k, item_id: ['add', 'remove', 'swap'].includes(k) ? d.item_id : null })}
          options={RULE_ACTIONS.map(a => ({ value: a.key, label: ACTION_WORDS[a.key] || a.label }))} />
      </Field>
      {d.action === 'add' && (
        <>
          <Field label="What it adds" group>
            <Segmented value={d.sub_recipe_id ? 'prep' : 'item'} disabled={!edit} onChange={v => set({ item_id: null, sub_recipe_id: null, unit: null, ...(v === 'prep' ? { sub_recipe_id: '' } : {}) })}
              options={[{ value: 'item', label: 'An item' }, { value: 'prep', label: 'A prep recipe' }]} />
          </Field>
          {d.sub_recipe_id != null
            ? <SearchPick options={preps} value={d.sub_recipe_id || null} onChange={v => set({ sub_recipe_id: v ?? '', unit: null })} placeholder="Search prep recipes" disabled={!edit} testid="rule-prep" />
            : <SearchPick options={items} value={d.item_id} onChange={v => set({ item_id: v, unit: null })} placeholder="Search items" disabled={!edit} testid="rule-item" />}
          <QtyUnit d={d} set={set} units={lineUnits} edit={edit} />
          <AlsoLines lines={d.also} setLines={also => set({ also })} items={items} preps={preps} edit={edit} />
        </>
      )}
      {(d.action === 'remove' || d.action === 'swap') && (
        <Field label={d.action === 'remove' ? 'What it takes out' : 'What comes out'} group>
          <SearchPick options={items} value={d.item_id} onChange={v => set({ item_id: v })} placeholder="Search items" disabled={!edit} testid="rule-item" />
        </Field>
      )}
      {d.action === 'swap' && (
        <>
          <Field label="What goes in" group>
            <SearchPick options={items} value={d.swap_item_id} onChange={v => set({ swap_item_id: v, unit: null })} placeholder="Search items" disabled={!edit} testid="rule-swap" />
          </Field>
          <QtyUnit d={d} set={set} units={lineUnits} edit={edit} optional />
        </>
      )}
      {d.action === 'scale' && (
        <Field label="How many times the size" hint="Large: 1.5. Small: 0.75.">
          <NumInput value={d.factor} onChange={v => set({ factor: v })} disabled={!edit} className="w-32" aria-label="Scale" data-testid="rule-factor" />
        </Field>
      )}
      {d.action === 'recipe' && (
        <>
          <Field label="Its recipe" group>
            <SearchPick options={dishes} value={d.recipe_id} onChange={v => set({ recipe_id: v })} placeholder="Search dish recipes" disabled={!edit} testid="rule-recipe" />
          </Field>
          <Field label="Portions" hint="Empty is one portion.">
            <NumInput value={d.qty} onChange={v => set({ qty: v })} disabled={!edit} className="w-32" aria-label="Portions" />
          </Field>
        </>
      )}
      <Field label="Note, for your team">
        <input className={inputCls} value={d.note} maxLength={500} disabled={!edit} onChange={e => set({ note: e.target.value })} />
      </Field>
      <ErrorNote error={pickersError || del.error} />
      {edit && (
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(d)} disabled={!!problem} testid="rule-save"
          refused={problem ? <span className="text-amber-800">{problem}.</span> : null} />
      )}
      {edit && rule && (
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <span className="text-muted-foreground">{target.dish_id && target.option_id ? 'Take this off, and the dish does as every dish does.' : 'Take this off, and nothing is said about it again.'}</span>
          <ConfirmDelete text="Take it off" label="Take the rule off" confirmLabel="Yes, take it off" onConfirm={() => del.mutate()} disabled={del.isPending} />
        </div>
      )}
    </div>
  )
}

/** What else a rule that adds puts in (a loaded topping: bacon and cheese), each a line of its own. */
function AlsoLines({ lines, setLines, items, preps, edit }) {
  const setLine = (i, patch) => setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)))
  return (
    <div className="space-y-2" data-testid="rule-also">
      {lines.map((l, i) => {
        const units = l.sub_recipe_id != null ? preps.find(p => p.id === l.sub_recipe_id)?.units : items.find(x => x.id === l.item_id)?.units
        return (
          <div key={i} className="rounded-xl bg-background p-3 space-y-2" data-testid="rule-also-line">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium flex-1">And</span>
              <Segmented value={l.sub_recipe_id != null ? 'prep' : 'item'} disabled={!edit} onChange={v => setLine(i, { item_id: null, sub_recipe_id: v === 'prep' ? '' : null, unit: null })}
                options={[{ value: 'item', label: 'An item' }, { value: 'prep', label: 'A prep recipe' }]} />
              {edit && <ConfirmDelete label="Take this off" confirmLabel="Yes, take it off" onConfirm={() => setLines(lines.filter((_, j) => j !== i))} />}
            </div>
            {l.sub_recipe_id != null
              ? <SearchPick options={preps} value={l.sub_recipe_id || null} onChange={v => setLine(i, { sub_recipe_id: v ?? '', unit: null })} placeholder="Search prep recipes" disabled={!edit} testid="rule-also-prep" />
              : <SearchPick options={items} value={l.item_id} onChange={v => setLine(i, { item_id: v, unit: null })} placeholder="Search items" disabled={!edit} testid="rule-also-item" />}
            <QtyUnit d={l} set={patch => setLine(i, patch)} units={units} edit={edit} />
          </div>
        )
      })}
      {edit && lines.length < ALSO_MAX && (
        <Btn onClick={() => setLines([...lines, { item_id: null, sub_recipe_id: null, qty: null, unit: null }])} data-testid="rule-also-add">
          <Plus className="w-4 h-4" />It adds something else too
        </Btn>
      )}
    </div>
  )
}

function QtyUnit({ d, set, units = [], edit, optional = false }) {
  const list = units && units.length ? units : []
  return (
    <div className="flex flex-wrap gap-3">
      <Field label={optional ? 'How much, if not the same amount' : 'How much'}>
        <span className="flex gap-2">
          <NumInput value={d.qty} onChange={v => set({ qty: v })} disabled={!edit} className="w-28" aria-label="Quantity" data-testid="rule-qty" />
          <Pick value={d.unit || ''} label="Unit" disabled={!edit || (!list.length && !d.unit)} onChange={v => set({ unit: v || null })} data-testid="rule-unit">
            <option value="">{list.length ? 'Pick a unit' : 'Pick what first'}</option>
            {list.map(u => <option key={u} value={u}>{unitLabel(u)}</option>)}
            {d.unit && !list.includes(d.unit) && <option value={d.unit}>{d.unit}</option>}
          </Pick>
        </span>
      </Field>
    </div>
  )
}

/** The rule form in a window (a dish's own rule, from the option's page or the dish's). */
export function RuleModal({ title, target, rule, canManage, invalidate, onClose }) {
  const [dirty, setDirty] = useState(false)
  return (
    <Modal title={title} onClose={onClose} dirty={dirty}>
      <RuleForm target={target} rule={rule} canManage={canManage} invalidate={invalidate} onSaved={onClose} onDirty={setDirty} testid="rule-modal" />
    </Modal>
  )
}
