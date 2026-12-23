// src/components/recipes/DishMatrix.jsx
//
// One menu dish's recipes, the variation matrix (inventory phase 2, the
// owner's ask: a recipe per revenue stream and order type, and per venue).
// First as a list anyone can read: the recipe it uses at every venue, then
// each place that uses another (matrixPlaces() in marginWords.js), with Use
// another recipe somewhere to add one. Under it the grid of every place.
// Rows: every venue, then each venue with its revenue streams under it;
// columns: any order type, then each of the group's. Each cell shows the
// recipe in effect there and what a portion costs at that venue (Costing
// view): set for that place (bold), or the same as the place it names. The
// closest link wins, as taxFor() picks a tax rule: a stream, then an order
// type, then a venue (recipeFor() in shared/costing.js; the API decides, the
// page shows). Tapping a cell opens its picker: the recipe's own variations
// first, then any recipe, and portions; each cell has its own save (design
// rule 5). On a phone the grid is a list per venue. Below it, the dish's
// options and the rule each follows, with the dish's own rule a tap away.
// The page's header says the dish's name (usePageHead()). API: routes/recipeLinks.js.

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Chip, ConfirmDelete, ErrorNote, Field, Modal, Pick, Section, inputCls } from '@/components/kit'
import { NumInput } from '@/components/purchasing/shared'
import { pounds, penceText, pctText, cellWords, usePickers, usePageHead, BASES, Waiting, rowCls } from './shared'
import { cellWhy, dishSays, matrixPlaces, optionSays, placeWords, sameAs } from './marginWords'
import { RuleModal, StateBadge } from './OptionRules'
import { fmtNum } from '@shared/procurement.js'

const BAND = { over: ['over limit', 'text-red-700'], watch: ['over target', 'text-amber-800'], good: ['on target', 'text-emerald-700'] }

export function DishMatrix({ dishId, onClose, onOpenRecipe, onMake, canManage, back = 'All dishes' }) {
  const api = useApi()
  // inventory.margins-basis-more: the matrix's costs on standard, last paid or average paid (a view, not saved).
  const [basis, setBasis] = useState('standard')
  const { data, isLoading, error } = useQuery({
    queryKey: ['recipe-dish', dishId, basis], queryFn: () => api.get('/recipe-links/dishes/' + dishId + (basis !== 'standard' ? '?basis=' + basis : '')),
    placeholderData: prev => prev,
  })
  usePageHead({ title: data?.dish.name ?? null, says: data ? dishSays(data) : null })
  const [picking, setPicking] = useState(null)   // a cell's key, or 'new' to say where first
  const [ruleFor, setRuleFor] = useState(null)
  const goBack = <Btn onClick={onClose} data-testid="dish-back"><ArrowLeft className="w-4 h-4" />{back}</Btn>
  if (isLoading) return <><div>{goBack}</div><Waiting /></>
  if (error) return <><div>{goBack}</div><ErrorNote error={error} /></>
  const d = data.dish
  const edit = canManage && data.can.manage
  const costs = data.can.costs
  const has = d.kind === 'dish' || d.kind === 'goods'
  const only = d.menu_venue_id ? data.rows.find(r => r.venue_id === d.menu_venue_id)?.name || 'one venue' : null
  return (
    <div className="space-y-4" data-testid="dish-matrix">
      <div className="flex flex-wrap items-center gap-3">
        {goBack}
        <p className="flex-1 min-w-[12rem] text-sm text-muted-foreground" data-testid="dish-title">
          {d.name + ' is on ' + d.menu + ', in ' + d.section + (d.price_pence != null ? ', at ' + penceText(d.price_pence) : '') + (d.kind === 'goods' ? '. Sold as bought' : '') + '.'}
        </p>
        {edit && onMake && has && (
          <Btn onClick={() => onMake(d.id)} data-testid="dish-make-recipe"><Plus className="w-4 h-4" />Make a recipe for this dish</Btn>
        )}
      </div>
      {d.kind === 'deal' && (
        <Section title="A meal deal">
          <p className="text-sm">It has no recipe of its own: it costs the dishes picked in it, each with its own recipe and options.
            {costs && data.deal?.min != null && <> At the group&apos;s prices that is <strong>{pounds(data.deal.min)}</strong> to <strong>{pounds(data.deal.max)}</strong>, by what is picked.</>}
          </p>
          {data.deal?.gaps > 0 && <p className="text-sm text-amber-900">{data.deal.gaps} of its choices can&apos;t be costed yet: link them to recipes.</p>}
        </Section>
      )}
      {d.kind === 'service' && <Section title="A service"><p className="text-sm">A service has no recipe and uses no stock: nothing to link.</p></Section>}
      {has && (
        <>
          <Places data={data} costs={costs} edit={edit} onPick={setPicking} />
          <Section title="Every place it is sold" bodyClass="p-0 pb-3"
            hint={<>
              <span data-testid="matrix-legend">Bold is set for that place. The rest use the same as the place they name.</span>
              {only && <span data-testid="matrix-own-venue"> {d.menu} is sold at {only} only, so only that venue is shown.</span>}
            </>}
            actions={costs && <Pick value={basis} onChange={setBasis} label="Costs at" data-testid="matrix-basis" options={BASES.map(b => ({ value: b.key, label: 'Costs at: ' + b.label.toLowerCase() }))} />}>
            <MatrixGrid data={data} costs={costs} onPick={setPicking} />
            <MatrixList data={data} costs={costs} onPick={setPicking} />
          </Section>
          <OptionsCard data={data} edit={edit} onRule={setRuleFor} />
        </>
      )}
      {picking && <CellPicker dish={d} at={picking} data={data} edit={edit} onClose={() => setPicking(null)} onOpenRecipe={onOpenRecipe} />}
      {ruleFor && (
        <RuleModal title={ruleFor.label + ' on ' + d.name} canManage={edit}
          target={ruleFor.own ? { option_id: null, dish_id: d.id, option_label: ruleFor.label } : { option_id: ruleFor.option_id, dish_id: d.id, option_label: null }}
          rule={ruleFor.rule_from === 'dish' ? ruleFor.rule : null}
          invalidate={[['recipe-dish', dishId], ['recipe-options']]} onClose={() => setRuleFor(null)} />
      )}
    </div>
  )
}

const recipeWords = c => c.recipe.name + (c.portions && Number(c.portions) !== 1 ? ' x ' + fmtNum(c.portions) : '')

/** What a place costs: a portion, its cost % and what that is against the target, in words. */
function CellCost({ c }) {
  const band = c.margin && BAND[c.margin.band]
  return (
    <span className="block text-xs tabular-nums">
      {c.cost != null ? pounds(c.cost) + (c.margin?.cost_pct != null ? ', ' : '') : 'No cost yet'}
      {c.margin?.cost_pct != null && <span className={cn('font-semibold', band?.[1])}>{pctText(c.margin.cost_pct) + (band ? ' ' + band[0] : '')}</span>}
      {c.coverage === 'partial' && <span className="block text-amber-800">partly costed</span>}
    </span>
  )
}

/** The recipe it uses, and where it uses another: the matrix as a list. */
function Places({ data, costs, edit, onPick }) {
  const { base, own } = matrixPlaces(data)
  const row = (p, words) => (
    <li key={p.cell.key} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2 min-h-[56px]" data-testid="matrix-place" data-cell={p.cell.key}>
      <span className="w-56 max-w-full text-sm">{words}</span>
      <span className="flex-1 min-w-[12rem]">
        {p.cell.recipe ? <span className="block font-semibold">{recipeWords(p.cell)}</span> : <Chip tone="due">No recipe yet</Chip>}
        {costs && p.cell.recipe && <CellCost c={p.cell} />}
      </span>
      {(edit || p.cell.recipe) && <Btn onClick={() => onPick(p.cell.key)}>{!edit ? 'Look' : p.cell.recipe ? 'Change' : 'Pick a recipe'}</Btn>}
    </li>
  )
  return (
    <Section title="Which recipe it uses" testid="matrix-places"
      hint={own.length ? 'Where two could apply, the closest wins: a revenue stream, then an order type, then a venue.' : 'The same one everywhere, unless you say so.'}>
      <ul className="rounded-xl bg-background divide-y">
        {base && row(base, own.length ? 'Everywhere, except:' : 'Everywhere')}
        {own.map(p => row(p, p.words))}
      </ul>
      {edit && <Btn onClick={() => onPick('new')} data-testid="matrix-add"><Plus className="w-4 h-4" />Use another recipe somewhere</Btn>}
    </Section>
  )
}

/** One cell's face: the recipe set there, or whose it shares, and what it costs. */
function CellFace({ c, data, costs }) {
  if (!c.recipe) return <span className="text-sm font-semibold text-amber-900">No recipe yet</span>
  return (
    <span className="block text-left">
      <span className={cn('block text-sm break-words', c.set ? 'font-bold' : 'text-muted-foreground')}>{c.set ? recipeWords(c) : 'Same as ' + sameAs(c, data)}</span>
      {costs && <CellCost c={c} />}
      {!c.sold && <span className="block text-xs text-muted-foreground">Not sold here</span>}
    </span>
  )
}

const stateOf = c => (!c.recipe ? 'none' : c.set ? 'set' : 'inherited')
const cellCls = c => cn('w-full h-full min-h-[64px] p-2 flex items-start rounded-lg text-left touch-manipulation bg-background hover:bg-accent',
  c.set ? 'border-2 border-foreground' : !c.recipe ? 'border border-amber-300' : 'border border-transparent')
const cellLabel = (r, col, c) => cellWords(r, col) + ': ' + (c.recipe ? c.recipe.name : 'no recipe')

function MatrixGrid({ data, costs, onPick }) {
  return (
    <div className="hidden sm:block overflow-x-auto px-2" data-testid="matrix-grid">
      <table className="border-separate border-spacing-1 min-w-full">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 bg-background text-left text-sm font-semibold px-2 py-2 min-w-[7.5rem]">Where</th>
            {data.cols.map(c => <th key={c.key} className="text-left text-sm font-semibold px-2 py-2 min-w-[7rem]">{c.name}</th>)}
          </tr>
        </thead>
        <tbody>
          {data.rows.map(r => (
            <tr key={r.key}>
              <th scope="row" className={cn('sticky left-0 z-10 bg-background text-left text-sm px-2 py-2 align-top', r.kind === 'stream' ? 'pl-5 font-normal' : 'font-semibold')}>{r.name}</th>
              {data.cols.map(col => {
                const c = data.cells[r.key + '|' + col.key]
                return (
                  <td key={col.key} className="align-top h-px">
                    {/* kit-ok: a cell of the grid is one tap target */}
                    <button type="button" className={cellCls(c)} onClick={() => onPick(c.key)} data-testid="matrix-cell" data-cell={c.key} data-state={stateOf(c)} aria-label={cellLabel(r, col, c)}>
                      <CellFace c={c} data={data} costs={costs} />
                    </button>
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** On a phone: each venue (and stream) as a list of its order types. */
function MatrixList({ data, costs, onPick }) {
  return (
    <div className="sm:hidden" data-testid="matrix-list">
      {data.rows.map(r => (
        <div key={r.key} className={cn('p-3 space-y-2', r.kind === 'stream' && 'pl-6')}>
          <p className="text-sm font-semibold">{placeWords(r, null)}</p>
          {data.cols.map(col => {
            const c = data.cells[r.key + '|' + col.key]
            return (
              // kit-ok: a cell of the grid is one tap target
              <button key={col.key} type="button" className={cn(cellCls(c), 'gap-3')} onClick={() => onPick(c.key)} data-testid="matrix-row-cell" data-cell={c.key}>
                <span className="w-24 shrink-0 text-sm">{col.name}</span>
                <span className="flex-1 min-w-0"><CellFace c={c} data={data} costs={costs} /></span>
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** A place's picker: where (when it isn't said yet), the recipe's variations first, then any recipe, and portions; its own save. */
function CellPicker({ dish, at, data, edit, onClose, onOpenRecipe }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers, error: pickersError } = usePickers()
  const adding = at === 'new'
  const [key, setKey] = useState(adding ? 'all|any' : at)
  const cell = data.cells[key]
  const row = data.rows.find(r => r.key === key.split('|')[0])
  const col = data.cols.find(c => c.key === key.split('|')[1])
  const startOf = c => ({ recipeId: c.set?.recipe_id || c.recipe?.id || null, portions: c.set?.portions ?? c.portions ?? 1 })
  const [{ recipeId, portions }, setD] = useState(() => startOf(cell))
  const start = startOf(cell)
  const go = k => { setKey(k); setD(startOf(data.cells[k])) }
  const [q, setQ] = useState('')
  const dishes = useMemo(() => (pickers?.dishes || []).filter(r => r.is_active || r.id === recipeId), [pickers, recipeId])
  // The family of the recipe in effect (or the dish's default): its head and its variations.
  const base = cell.recipe || data.cells['all|any']?.recipe
  const head = base ? (base.variant_of || base.id) : null
  const family = head ? dishes.filter(r => r.id === head || r.variant_of === head) : []
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const others = dishes.filter(r => !family.includes(r)).filter(r => words.every(w => (r.name + ' ' + (r.category || '') + ' ' + (r.code || '')).toLowerCase().includes(w)))
  const after = () => {
    for (const k of [['recipe-dish', dish.id], ['recipe-dishes'], ['recipe-dish-links'], ['menu-margins']]) qc.invalidateQueries({ queryKey: k })
  }
  const save = useMutation({
    mutationFn: () => api.put('/recipe-links/dishes/' + dish.id + '/cell', { ...cell.scope, recipe_id: recipeId, portions: Number(portions) || 1 }),
    onSuccess: () => { after(); onClose() },
  })
  const clear = useMutation({ mutationFn: () => api.delete('/recipe-links/links/' + cell.set.link_id), onSuccess: () => { after(); onClose() } })
  const changed = recipeId && (recipeId !== cell.set?.recipe_id || Number(portions) !== Number(cell.set?.portions ?? NaN))
  const nowhere = adding && key === 'all|any'
  const place = placeWords(row, col)
  const option = r => (
    // kit-ok: the whole row is one tap target
    <button key={r.id} type="button" disabled={!edit} onClick={() => setD(d => ({ ...d, recipeId: r.id }))} aria-pressed={recipeId === r.id} data-testid="cell-recipe" data-name={r.name}
      className={cn(rowCls, recipeId === r.id && 'bg-foreground text-background hover:bg-foreground')}>
      <span className="flex-1 text-sm font-medium">{r.name}</span>
      {r.status === 'draft' && <Chip>Draft</Chip>}
    </button>
  )
  return (
    <Modal title={adding ? 'Use another recipe somewhere' : dish.name + ': ' + (place === 'Every venue' ? 'every venue' : place)} onClose={onClose}
      dirty={edit && (recipeId !== start.recipeId || Number(portions) !== Number(start.portions))}
      footer={edit ? (
        <>
          <Btn kind="main" busy={save.isPending} disabled={nowhere || !changed} onClick={() => save.mutate()} data-testid="cell-save">Use this recipe here</Btn>
          <Btn onClick={onClose}>Cancel</Btn>
          {nowhere && <span className="self-center text-sm text-amber-800">Say where first.</span>}
        </>
      ) : null}>
      {adding && (
        <div className="flex flex-wrap gap-3">
          <Field label="Where"><Pick value={row.key} label="Where" onChange={k => go(k + '|' + col.key)} data-testid="cell-where"
            options={data.rows.map(r => ({ value: r.key, label: placeWords(r, null) }))} /></Field>
          <Field label="Order type"><Pick value={col.key} label="Order type" onChange={k => go(row.key + '|' + k)} data-testid="cell-type"
            options={data.cols.map(c => ({ value: c.key, label: c.name }))} /></Field>
        </div>
      )}
      {!nowhere && (
        <div className="flex flex-wrap items-center gap-x-3" data-testid="cell-now">
          <p className="text-sm flex-1 min-w-[12rem]">{cellWhy(cell, data)}</p>
          {cell.recipe && onOpenRecipe && <Btn kind="quiet" onClick={() => onOpenRecipe(cell.recipe.id)}>Open the recipe</Btn>}
        </div>
      )}
      {edit && (
        <>
          {family.length > 0 && (
            <Field label={family.length > 1 ? 'The recipe and its variations' : 'The recipe'} group>
              <div className="rounded-xl border divide-y overflow-hidden" data-testid="cell-family">{family.map(option)}</div>
            </Field>
          )}
          <Field label={family.length ? 'Or any other recipe' : 'A recipe'} group>
            <input className={cn(inputCls, 'mb-2')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search recipes" aria-label="Search recipes" data-testid="cell-search" />
            {others.length > 0 && <div className="rounded-xl border divide-y overflow-hidden max-h-64 overflow-y-auto">{others.slice(0, 30).map(option)}</div>}
            {pickers && !others.length && <p className="text-sm text-muted-foreground">{words.length ? 'No recipe matches.' : 'There is no other dish recipe.'}</p>}
            {others.length > 30 && <p className="text-sm text-muted-foreground mt-1">{others.length - 30} more: search for them.</p>}
          </Field>
          <Field label="How many portions of it" hint="A dish that is two portions of the recipe (a double): 2.">
            <NumInput value={portions} onChange={v => setD(d => ({ ...d, portions: v }))} className="w-32" aria-label="Portions" data-testid="cell-portions" />
          </Field>
          {cell.set && (
            <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted px-4 py-2" data-testid="cell-clear">
              <p className="flex-1 min-w-[12rem] text-sm">{key === 'all|any' ? 'Take the recipe off, and every place with none of its own has no recipe.' : 'Take it off, and this place uses what the next closest place does.'}</p>
              <ConfirmDelete text="Take it off" label={'Take the recipe off ' + place} confirmLabel="Yes, take it off" onConfirm={() => clear.mutate()} disabled={clear.isPending} />
            </div>
          )}
        </>
      )}
      <ErrorNote error={pickersError || save.error || clear.error} />
    </Modal>
  )
}

function OptionsCard({ data, edit, onRule }) {
  if (!data.options.length) return null
  return (
    <Section title="Its options" hint="What each does to the recipe, wherever the dish is sold.">
      <ul className="rounded-xl bg-background divide-y" data-testid="dish-options">
        {data.options.map(o => (
          <li key={(o.option_id || 'own') + ':' + o.label} className="px-4 py-2 min-h-[56px] flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[12rem]">
              <span className="font-semibold">{o.label}</span> <span className="text-sm text-muted-foreground">{o.group}</span>
              <span className="block text-sm">
                {optionSays(o, o.own ? null : o.variation_type)}
                {o.rule && <span className="text-muted-foreground">{o.rule_from === 'dish' ? ' Only on this dish.' : ' The same on every dish.'}</span>}
              </span>
            </span>
            {/* The API's state (optionDefault() in shared/costing.js), as dishCost() costs the option. */}
            {o.state === 'gap' && <StateBadge state={o.state} />}
            {edit && <Btn onClick={() => onRule(o)} data-testid="dish-option-rule">{o.rule_from === 'dish' ? 'Change' : 'Set for this dish'}</Btn>}
          </li>
        ))}
      </ul>
    </Section>
  )
}
