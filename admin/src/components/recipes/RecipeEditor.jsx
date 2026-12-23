// src/components/recipes/RecipeEditor.jsx
//
// One recipe on the Recipes page (inventory phase 1): what it is and makes,
// its lines (inventory items and prep recipes, each a quantity in a unit the
// thing knows, an optional yield of its own, a note; dragged into order),
// its method and photo, and beside them what it costs at the venue picked:
// per portion or per unit, each line, the gaps with how to fix each, and the
// step by step explanation (Costing view). The cost follows the lines while
// they are changed (POST /recipes/preview), before anything is saved.
//
// Each part has its own Save; a save sends the whole recipe (PUT, rule 13):
// that part as changed, the rest as stored, so another part's changes not
// yet saved stay where they are. A new recipe starts with its details only.
// Phase 8a: the recipe's suggested allergens at each venue (RecipeSuggestion,
// Allergens.jsx, lazy), from its saved lines. Recipe history (migration 379):
// its kept versions (RecipeHistory, History.jsx, lazy).

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Loader2, Plus, Copy, Layers, AlertTriangle, Search, X, Package, ChefHat } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Field, inputCls, ErrorNote, ConfirmDelete, Segmented, SortableRows, Modal } from '@/components/staff/shared'
import { Card, NumInput, Toggle, btn } from '@/components/purchasing/shared'
import { PicturePick } from '@/components/media/PicturePick'
import { KINDS, YIELD_UNITS, AVERAGE_DAYS, SOURCES, needsCheck } from '@shared/costing.js'
import {
  CoverageBadge, KindBadge, CostAt, pounds, perLabel, unitLabel, madeText, usePickers, detailsOf, linesOf, methodOf, lineKey,
  saveBody, sameLines, sameObj, BASES,
} from './shared'
import { StateBadge } from './OptionRules'

const RecipeSuggestion = lazy(() => import('./Allergens').then(m => ({ default: m.RecipeSuggestion })))
const RecipeHistory = lazy(() => import('./History').then(m => ({ default: m.RecipeHistory })))

const NEW_DETAILS = {
  name: '', kind: 'dish', category: '', code: '', status: 'draft', yield_qty: null, yield_unit: '', portions: 1, loss_pct: 0,
  shelf_life_hours: null, variant_of: '', notes: '', is_active: true,
}

export function RecipeEditor({ id, venueId, basis, onVenue, onBasis, onOpen, onClose, onOpenDish, onOpenOption, forDish = null, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const query = new URLSearchParams({ ...(venueId ? { venue_id: venueId } : {}), ...(basis !== 'standard' ? { basis } : {}) }).toString()
  const key = ['recipe', id, venueId, basis]
  const { data: server, isLoading, error } = useQuery({
    queryKey: key, queryFn: () => api.get('/recipes/' + id + (query ? '?' + query : '')), enabled: !!id, placeholderData: prev => prev,
  })
  const { data: pickers } = usePickers()

  // The three parts' drafts, each from the stored recipe until changed.
  const [details, setDetails] = useState(null)
  const [lines, setLines] = useState(null)
  const [method, setMethod] = useState(null)
  const [stored, setStored] = useState(null)
  useEffect(() => {
    if (!server) return
    // A part not changed follows what is stored; a changed one keeps its changes.
    setDetails(d => (!d || !stored || sameObj(d, detailsOf(stored)) ? detailsOf(server) : d))
    setLines(l => (!l || !stored || sameLines(l, linesOf(stored)) ? linesOf(server) : l))
    setMethod(m => (!m || !stored || sameObj(m, methodOf(stored)) ? methodOf(server) : m))
    setStored(server)
  }, [server])

  const detailsDirty = !!(server && details && !sameObj(details, detailsOf(server)))
  const linesDirty = !!(server && lines && !sameLines(lines, linesOf(server)))
  const methodDirty = !!(server && method && !sameObj(method, methodOf(server)))

  /**
   * The recipe as a save gave it back is the one copy left: the ones kept for other venues and ways of
   * pricing (30 seconds, main.jsx) hold its old lines, and a save sends the whole recipe from the copy
   * on screen, so it would have put them back. An answer still on its way is dropped for the same reason.
   */
  const took = async (saved, savedAt) => {
    await qc.cancelQueries({ queryKey: ['recipe', id] })
    qc.removeQueries({ queryKey: ['recipe', id], type: 'inactive' })
    qc.setQueryData(key, saved)
    // The venue was changed while the save was on its way: these costs are the other one's.
    if (savedAt !== query) qc.invalidateQueries({ queryKey: key })
    qc.invalidateQueries({ queryKey: ['recipes'] })
  }
  const save = useMutation({
    mutationFn: ({ parts }) => api.put('/recipes/' + id + (query ? '?' + query : ''), saveBody(server, parts)),
    onMutate: () => ({ savedAt: query }),
    onSuccess: async (saved, { part }, { savedAt }) => {
      // The saved part starts again from what is stored; the others keep their drafts.
      if (part === 'details') setDetails(detailsOf(saved))
      if (part === 'lines') setLines(linesOf(saved))
      if (part === 'method') setMethod(methodOf(saved))
      await took(saved, savedAt)
      qc.invalidateQueries({ queryKey: ['recipe-pickers'] })
    },
  })
  const saving = part => save.isPending && save.variables?.part === part

  // The live cost of the lines and details as changed (nothing saved).
  const draftBody = server && (linesDirty || detailsDirty) ? { id, ...saveBody(server, { details, lines }) } : null
  const draftKey = draftBody ? JSON.stringify(draftBody) : ''
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(draftKey), 350); return () => clearTimeout(t) }, [draftKey])
  const preview = useQuery({
    queryKey: ['recipe-preview', venueId, basis, debounced], enabled: !!debounced,
    queryFn: () => api.post('/recipes/preview' + (query ? '?' + query : ''), JSON.parse(debounced)),
    placeholderData: prev => prev,
  })
  const live = draftBody && preview.data ? preview.data : server

  if (!id) return forDish
    ? <NewForDish dishId={forDish} onClose={onClose} onCreated={onOpen} onOpenDish={onOpenDish} onOpenOption={onOpenOption} />
    : <NewRecipe onClose={onClose} onCreated={onOpen} />
  if (isLoading || !server || !details || !lines || !method) {
    return error ? <ErrorNote error={error} /> : <div className="py-16 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
  }
  const costs = !!server.can?.costs
  const edit = canManage && !!server.can?.manage

  return (
    <div className="space-y-4" data-testid="recipe-editor">
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className={cn(btn.outline, 'h-12')} onClick={onClose} data-testid="recipe-back">
          <ArrowLeft className="w-4 h-4" />Recipes
        </button>
        <h2 className="text-lg font-semibold flex-1 min-w-[10rem] break-words" data-testid="recipe-title">{server.name}</h2>
        <KindBadge kind={server.kind} />
        <CoverageBadge coverage={live.coverage} />
        {edit && <CopyButtons recipe={server} onOpen={onOpen} />}
      </div>
      {needsCheck(server) && (
        <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid="recipe-needs-check">
          {SOURCES[server.source]}: check each line, the method and what it makes against the recipe card, then set it to Live under Recipe and save.
          Until then it, and every dish linked to it, shows as partly costed.
        </p>
      )}
      {costs && (
        <div className="rounded-xl border bg-background p-3">
          <CostAt venueId={venueId} basis={basis} onVenue={onVenue} onBasis={onBasis} testid="recipe-editor-cost-at" />
        </div>
      )}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="space-y-4 min-w-0">
          <LinesCard value={lines} onChange={setLines} recipe={server} live={live} costs={costs} edit={edit} dirty={linesDirty}
            pickers={pickers} saving={saving('lines')} previewing={preview.isFetching}
            onSave={() => save.mutate({ part: 'lines', parts: { lines } })}
            error={save.variables?.part === 'lines' ? save.error : null} />
          <DetailsCard value={details} onChange={setDetails} recipe={server} edit={edit} dirty={detailsDirty} pickers={pickers}
            saving={saving('details')} onSave={() => save.mutate({ part: 'details', parts: { details } })}
            error={save.variables?.part === 'details' ? save.error : null} />
          {/* inventory.recipe-notes-lines: lines a draft's notes hold as read but not matched, added in one tap each. */}
          {edit && String(server.notes || '').includes('Read but not matched') && (
            <LeftOutCard recipe={server} query={query} blocked={linesDirty || detailsDirty}
              onSaved={saved => took(saved, query)} />
          )}
          <MethodCard value={method} onChange={setMethod} edit={edit} dirty={methodDirty} saving={saving('method')}
            onSave={() => save.mutate({ part: 'method', parts: { method } })}
            error={save.variables?.part === 'method' ? save.error : null} />
        </div>
        <div className="space-y-4 lg:sticky lg:top-4">
          <CostCard recipe={server} live={live} costs={costs} changed={!!draftBody} venueId={venueId} basis={basis} />
          <UsedCard recipe={server} onOpen={onOpen} />
          {/* Phase 8a: the recipe's own suggested allergens, as saved, at each venue's supplier products (lazy). */}
          <Suspense fallback={null}><RecipeSuggestion recipeId={server.id} stamp={server.updated_at} /></Suspense>
          {server.kind === 'dish' && <MenusCard recipe={server} edit={edit} onOpenDish={onOpenDish} />}
          {/* Recipe history (migration 379): its kept versions, loaded on a tap (lazy). */}
          <Suspense fallback={null}><RecipeHistory recipeId={server.id} venueId={venueId} stamp={server.updated_at} /></Suspense>
          {edit && <EndCard recipe={server} onClose={onClose} />}
        </div>
      </div>
    </div>
  )
}

// ── A new recipe: its details, then the editor ─────────────────

function NewRecipe({ onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [d, setD] = useState(NEW_DETAILS)
  const create = useMutation({
    mutationFn: () => {
      const b = saveBody({ ...NEW_DETAILS, lines: [], method: null, photo_url: null }, { details: d })
      return api.post('/recipes', b)
    },
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['recipes'] }); qc.invalidateQueries({ queryKey: ['recipe-pickers'] }); onCreated(r.id) },
  })
  return (
    <div className="space-y-4 max-w-3xl">
      <button type="button" className={cn(btn.outline, 'h-12')} onClick={onClose}><ArrowLeft className="w-4 h-4" />Recipes</button>
      <DetailsCard value={d} onChange={setD} recipe={null} edit dirty saving={create.isPending} onSave={() => create.mutate()}
        saveLabel="Create" error={create.error} />
      <p className="text-sm text-muted-foreground">Once it is made, add what goes into it, the method and a photo.</p>
    </div>
  )
}

// ── A recipe made for a menu dish (phase 3) ───────────────────
//
// "Make a recipe for this dish" (the Dishes tab and the dish's matrix): the
// details start from the dish (its name, its product code as the recipe's
// code), Create makes a draft dish recipe linked to the dish for every venue
// (when the dish has no recipe there yet), and the dish's options are listed
// with what each does, each a tap from its rule on the Options tab.

function NewForDish({ dishId, onClose, onCreated, onOpenDish, onOpenOption }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-dish', dishId], queryFn: () => api.get('/recipe-links/dishes/' + dishId) })
  const [d, setD] = useState(null)
  useEffect(() => {
    if (data && !d) setD({ ...NEW_DETAILS, name: data.dish.name, code: data.dish.sku || '', category: data.dish.section || '' })
  }, [data]) // eslint-disable-line react-hooks/exhaustive-deps
  const create = useMutation({
    mutationFn: () => api.post('/recipe-links/dishes/' + dishId + '/recipe', {
      name: d.name.trim(), code: d.code.trim() || null, category: d.category.trim() || null, portions: Number(d.portions) > 0 ? Number(d.portions) : 1,
    }),
    onSuccess: r => {
      for (const k of [['recipes'], ['recipe-pickers'], ['recipe-dishes'], ['recipe-dish', dishId], ['recipe-coverage']]) qc.invalidateQueries({ queryKey: k })
      onCreated(r.recipe_id)
    },
  })
  if (isLoading || (data && !d)) return error ? <ErrorNote error={error} /> : <div className="py-16 flex justify-center"><Loader2 className="w-5 h-5 animate-spin" /></div>
  if (error) return <ErrorNote error={error} />
  const dish = data.dish
  const def = data.cells?.['all|any']?.set ? data.cells['all|any'].recipe : null
  const needRule = data.options.filter(o => o.state === 'gap').length
  return (
    <div className="space-y-4 max-w-3xl" data-testid="recipe-for-dish">
      <button type="button" className={cn(btn.outline, 'h-12')} onClick={onClose}><ArrowLeft className="w-4 h-4" />Back</button>
      <Card title={'A recipe for ' + dish.name}>
        <p className="text-sm">
          {[dish.menu, dish.section].filter(Boolean).join(' · ')}.{' '}
          {def ? <>It keeps its recipe for every venue ({def.name}); link the new one where it is used from the dish&apos;s matrix.</>
            : <>The new recipe is linked to it for every venue; a venue, revenue stream or order type can use another later.</>}
        </p>
      </Card>
      <DetailsCard value={d} onChange={v => setD({ ...v, kind: 'dish' })} recipe={null} edit dirty saving={create.isPending} onSave={() => create.mutate()}
        saveLabel="Create" error={create.error} />
      {data.options.length > 0 && (
        <Card title={'Its options' + (needRule ? ': ' + needRule + ' need a rule' : '')} bodyClass="p-0">
          <p className="px-4 pt-3 text-xs text-muted-foreground">What each option does to the recipe. An option that adds something needs a rule before a sale with it can be costed.</p>
          <ul className="divide-y" data-testid="recipe-for-dish-options">
            {data.options.map(o => (
              <li key={(o.option_id || 'own') + ':' + o.label} className="px-4 py-2 min-h-[56px] flex flex-wrap items-center gap-2">
                <span className="flex-1 min-w-[10rem]">
                  <span className="font-medium">{o.label}</span> <span className="text-xs text-muted-foreground">{o.group}</span>
                  <span className="block text-xs text-muted-foreground">{o.rule ? o.rule.text : o.default_text}</span>
                </span>
                <StateBadge state={o.state} />
                <button type="button" className={cn(btn.outline, 'h-12')} data-testid="recipe-for-dish-rule"
                  onClick={() => (o.own || !o.option_id ? onOpenDish(dishId) : onOpenOption(o.option_id))}>
                  {o.own || !o.option_id ? 'On the dish' : 'Its rule'}
                </button>
              </li>
            ))}
          </ul>
        </Card>
      )}
      <p className="text-sm text-muted-foreground">Once it is made, add what goes into it, the method and a photo.</p>
    </div>
  )
}

function CopyButtons({ recipe, onOpen }) {
  const api = useApi()
  const qc = useQueryClient()
  const copy = useMutation({
    mutationFn: variant => api.post('/recipes/' + recipe.id + '/copy', { variant }),
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['recipes'] }); onOpen(r.id) },
  })
  return (
    <span className="inline-flex flex-wrap gap-2">
      <button type="button" className={cn(btn.outline, 'h-12')} disabled={copy.isPending} onClick={() => copy.mutate(false)} data-testid="recipe-copy">
        <Copy className="w-4 h-4" />Copy
      </button>
      <button type="button" className={cn(btn.outline, 'h-12')} disabled={copy.isPending} onClick={() => copy.mutate(true)}
        title="A version of this recipe for another way of selling it or another venue (a takeaway, a smaller kitchen)" data-testid="recipe-variation">
        <Layers className="w-4 h-4" />Make a variation
      </button>
      {copy.error && <ErrorNote error={copy.error} />}
    </span>
  )
}

// ── Details ───────────────────────────────────────────────────

function SaveButton({ dirty, saving, onSave, disabled, label = 'Save', testid }) {
  return (
    <button type="button" className={cn(btn.primary, 'h-12')} disabled={!dirty || saving || disabled} onClick={onSave} data-testid={testid}>
      {saving && <Loader2 className="w-4 h-4 animate-spin" />}{label}
    </button>
  )
}

function DetailsCard({ value: d, onChange, recipe, edit, dirty, saving, onSave, error, pickers, saveLabel = 'Save' }) {
  const set = (k, v) => onChange({ ...d, [k]: v })
  const heads = (pickers?.heads || []).filter(r => r.id !== recipe?.id)
  const problem = !d.name.trim() ? 'Give it a name'
    : d.kind === 'prep' && d.yield_qty != null && !(d.yield_qty > 0) ? 'What it makes is more than nothing'
    : d.kind === 'prep' && d.yield_qty > 0 && !d.yield_unit ? 'Say what it is made in'
    : d.loss_pct != null && (d.loss_pct < 0 || d.loss_pct >= 100) ? 'Lost in cooking is under 100%'
    : null
  return (
    <Card title="Recipe" actions={edit && <SaveButton dirty={dirty} saving={saving} onSave={onSave} disabled={!!problem} label={saveLabel} testid="recipe-details-save" />}>
      <fieldset disabled={!edit} className="space-y-3 min-w-0">
        <Field label="Name">
          <input className={cn(inputCls, 'h-12')} value={d.name} maxLength={200} onChange={e => set('name', e.target.value)} data-testid="recipe-name" />
        </Field>
        <Field label="Kind" group hint={KINDS.find(k => k.key === d.kind)?.hint}>
          <Segmented value={d.kind} onChange={v => set('kind', v)} options={KINDS.map(k => ({ value: k.key, label: k.label }))}
            className="[&>button]:h-12" testid="recipe-kind-pick" />
        </Field>
        {d.kind === 'dish' ? (
          <Field label="Portions it makes" hint="Its cost is per portion">
            <NumInput value={d.portions} onChange={v => set('portions', v)} className="h-12 w-32" data-testid="recipe-portions" />
          </Field>
        ) : (
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="It makes">
              <NumInput value={d.yield_qty} onChange={v => set('yield_qty', v)} className="h-12" data-testid="recipe-yield-qty" />
            </Field>
            <Field label="Made in">
              <select className={cn(inputCls, 'h-12')} value={d.yield_unit} onChange={e => set('yield_unit', e.target.value)} data-testid="recipe-yield-unit">
                <option value="">Pick one</option>
                {YIELD_UNITS.map(u => <option key={u} value={u}>{unitLabel(u)}</option>)}
              </select>
            </Field>
            <Field label="Lost in cooking (%)" hint="A stock that reduces by a quarter: 25">
              <NumInput value={d.loss_pct} onChange={v => set('loss_pct', v)} className="h-12" data-testid="recipe-loss" />
            </Field>
          </div>
        )}
        <div className="grid sm:grid-cols-3 gap-3">
          <Field label="Category">
            <input className={cn(inputCls, 'h-12')} value={d.category} maxLength={100} list="recipe-categories" onChange={e => set('category', e.target.value)} />
            <datalist id="recipe-categories">{(pickers?.categories || []).map(c => <option key={c} value={c} />)}</datalist>
          </Field>
          <Field label="Code" hint="Your own, optional">
            <input className={cn(inputCls, 'h-12')} value={d.code} maxLength={60} onChange={e => set('code', e.target.value)} />
          </Field>
          <Field label="Keeps for (hours)" hint="Once made, optional">
            <NumInput value={d.shelf_life_hours} onChange={v => set('shelf_life_hours', v == null ? null : Math.round(v))} className="h-12" />
          </Field>
        </div>
        <Field label="Status" group hint="A draft is still being worked on; live is the one the kitchen follows">
          <Segmented value={d.status} onChange={v => set('status', v)} options={[{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }]}
            className="[&>button]:h-12" testid="recipe-status" />
        </Field>
        {recipe && (
          <Field label="A variation of" hint="A version for another way of selling it or another venue; listed under the recipe it varies">
            <select className={cn(inputCls, 'h-12')} value={d.variant_of} onChange={e => set('variant_of', e.target.value)} data-testid="recipe-variant-of">
              <option value="">None: its own recipe</option>
              {heads.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Notes">
          <textarea rows={2} className={cn(inputCls, 'h-auto py-2')} value={d.notes} maxLength={2000} onChange={e => set('notes', e.target.value)} />
        </Field>
        {recipe && <Toggle checked={d.is_active} onChange={v => set('is_active', v)} label="In use (off = kept, but out of the list)" />}
        {problem && dirty && <p className="text-xs text-destructive">{problem}</p>}
        <ErrorNote error={error} />
      </fieldset>
    </Card>
  )
}

// ── Lines ─────────────────────────────────────────────────────

function LinesCard({ value, onChange, recipe, live, costs, edit, dirty, pickers, saving, previewing, onSave, error }) {
  const items = useMemo(() => new Map((pickers?.items || []).map(i => [i.id, i])), [pickers])
  const preps = useMemo(() => new Map((pickers?.recipes || []).map(r => [r.id, r])), [pickers])
  const liveLines = live?.lines || []
  const nesting = live?.nesting
  const update = (key, changes) => onChange(value.map(l => (l.key === key ? { ...l, ...changes } : l)))
  const add = line => onChange([...value, { key: lineKey(), qty: 1, yield_pct: null, note: '', ...line }])
  const bad = value.some(l => !(Number(l.qty) > 0) || !l.unit)
  // SortableRows keeps its own order from these: the same list until the lines change.
  const rows = useMemo(() => value.map(l => ({ ...l, id: l.key })), [value])
  return (
    <Card title={'What goes into it' + (value.length ? ' (' + value.length + ')' : '')}
      actions={<span className="inline-flex items-center gap-2">
        {previewing && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-label="Working out the cost" />}
        {edit && <SaveButton dirty={dirty} saving={saving} onSave={onSave} disabled={bad || !!nesting} testid="recipe-lines-save" />}
      </span>}
      bodyClass="p-0">
      {!value.length && <p className="p-4 text-sm text-muted-foreground">Nothing yet. Add the inventory items and prep recipes it uses.</p>}
      {value.length > 0 && (
        <div className="p-2" data-testid="recipe-lines">
          <SortableRows items={rows} locked={!edit}
            onReorder={keys => onChange(keys.map(k => value.find(l => l.key === k)))}
            renderItem={l => {
              const i = value.findIndex(x => x.key === l.key)
              return <LineRow line={l} live={liveLines[i]} item={items.get(l.item_id)} prep={preps.get(l.sub_recipe_id)} costs={costs} edit={edit}
                onChange={c => update(l.key, c)} onRemove={() => onChange(value.filter(x => x.key !== l.key))} />
            }} />
        </div>
      )}
      {nesting && <p className="mx-4 mb-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm px-3 py-2" data-testid="recipe-nesting">{nesting.message}</p>}
      {edit && value.some(l => l.item_id) && (
        <p className="px-4 pb-2 text-xs text-muted-foreground">
          % usable: a line&apos;s own yield, for when this recipe trims harder than usual. Leave it empty to use the item&apos;s own (shown greyed).
        </p>
      )}
      {edit && <AddLine pickers={pickers} recipeId={recipe.id} onAdd={add} />}
      {dirty && <p className="px-4 pb-3 text-xs text-muted-foreground">Not saved yet: the cost beside shows the lines as changed.</p>}
      <div className="px-4 pb-3"><ErrorNote error={error} /></div>
    </Card>
  )
}

function LineRow({ line, live, item, prep, costs, edit, onChange, onRemove }) {
  const thing = item || prep
  const choices = item ? item.unit_choices : prep ? prep.unit_choices : []
  const units = choices.includes(line.unit) ? choices : [line.unit, ...choices]
  const known = choices.some(u => u.toLowerCase() === String(line.unit).toLowerCase())
  const name = thing?.name || live?.name || (line.item_id ? 'An item' : 'A recipe')
  return (
    <div className="flex-1 min-w-0 py-1 space-y-1" data-testid="recipe-line" data-name={name}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 min-w-[9rem] flex items-center gap-1.5 text-sm font-medium">
          {line.sub_recipe_id ? <ChefHat className="w-4 h-4 text-sky-700 shrink-0" aria-label="A prep recipe" /> : <Package className="w-4 h-4 text-muted-foreground shrink-0" aria-label="An inventory item" />}
          <span className="break-words">{name}</span>
          {thing?.is_active === false && <span className="text-xs text-muted-foreground">(switched off)</span>}
        </span>
        <NumInput value={line.qty} onChange={v => onChange({ qty: v })} disabled={!edit} className="h-12 w-20" aria-label={'How much ' + name} data-testid="recipe-line-qty" />
        <select className={cn(inputCls, 'h-12 w-24', !known && 'border-amber-400')} value={line.unit} disabled={!edit} onChange={e => onChange({ unit: e.target.value })}
          aria-label={'Unit for ' + name} data-testid="recipe-line-unit">
          {units.map(u => <option key={u} value={u}>{unitLabel(u)}{choices.includes(u) ? '' : ' (no size)'}</option>)}
        </select>
        {line.item_id && (
          <label className="inline-flex items-center gap-1 text-xs text-muted-foreground">
            <NumInput value={line.yield_pct} onChange={v => onChange({ yield_pct: v })} disabled={!edit} className="h-12 w-16"
              placeholder={String(item?.yield_pct ?? 100)} aria-label={'Yield for ' + name + ', usable %'} data-testid="recipe-line-yield" />
            <span>% usable</span>
          </label>
        )}
        {costs && (
          <span className="w-20 text-right text-sm tabular-nums" data-testid="recipe-line-cost">
            {live?.cost != null ? pounds(live.cost) : <AlertTriangle className="w-4 h-4 text-amber-600 inline" aria-label="Not costed" />}
          </span>
        )}
        {edit && <ConfirmDelete label={'Take ' + name + ' out'} confirmLabel="Take out" onConfirm={onRemove} />}
      </div>
      {(edit || line.note) && (
        <input className={cn(inputCls, 'h-12 text-xs')} value={line.note} disabled={!edit} maxLength={500} placeholder="Note (optional): diced, to garnish"
          onChange={e => onChange({ note: e.target.value })} aria-label={'Note for ' + name} />
      )}
      {live?.problem && !costs && <p className="text-xs text-amber-800">Not costed: {problemWords(live.problem)}</p>}
    </div>
  )
}

const problemWords = p => ({
  no_price: 'no supplier price', no_receipts: 'nothing booked in here yet', no_recent: 'nothing booked in here in the last ' + AVERAGE_DAYS + ' days', old_unit: 'booked in only in its old unit',
  no_unit: 'no size for that unit',
  missing: 'it is gone', empty: 'it has nothing in it', no_yield: 'it doesn\'t say what it makes', sub_partial: 'only partly costed',
  cycle: 'it is inside itself', too_deep: 'nested too deep',
}[p] || p)

function AddLine({ pickers, recipeId, onAdd }) {
  const [q, setQ] = useState('')
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = !words.length ? [] : [
    ...(pickers?.items || []).filter(i => i.is_active !== false).map(i => ({ kind: 'item', ...i })),
    ...(pickers?.recipes || []).filter(r => r.id !== recipeId && r.is_active !== false).map(r => ({ kind: 'recipe', ...r })),
  ].filter(x => words.every(w => x.name.toLowerCase().includes(w))).slice(0, 8)
  const pick = x => {
    if (x.kind === 'item') onAdd({ item_id: x.id, sub_recipe_id: null, unit: x.recipe_unit || x.base_unit })
    else onAdd({ item_id: null, sub_recipe_id: x.id, unit: x.yield_unit || x.unit_choices?.[0] || 'portion' })
    setQ('')
  }
  return (
    <div className="px-4 pb-3 space-y-2">
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input className={cn(inputCls, 'h-12 pl-9 pr-10')} value={q} onChange={e => setQ(e.target.value)} placeholder="Add an inventory item or a prep recipe"
          aria-label="Add an inventory item or a prep recipe" data-testid="recipe-add-search" />
        {q && <button type="button" onClick={() => setQ('')} aria-label="Clear" className="absolute right-0 top-0 h-12 w-12 flex items-center justify-center"><X className="w-4 h-4" /></button>}
      </label>
      {words.length > 0 && (
        <div className="rounded-lg border divide-y" data-testid="recipe-add-results">
          {!hits.length && <p className="p-3 text-sm text-muted-foreground">Nothing called that. Items are added on the Inventory page.</p>}
          {hits.map(x => (
            <button key={x.kind + x.id} type="button" onClick={() => pick(x)} data-testid="recipe-add-hit"
              className="w-full text-left px-3 min-h-[48px] flex items-center gap-2 hover:bg-muted touch-manipulation">
              {x.kind === 'recipe' ? <ChefHat className="w-4 h-4 text-sky-700" /> : <Package className="w-4 h-4 text-muted-foreground" />}
              <span className="flex-1 text-sm">{x.name}</span>
              <span className="text-xs text-muted-foreground">{x.kind === 'recipe' ? 'prep, made in ' + unitLabel(x.yield_unit) : 'item, in ' + x.unit_choices.map(unitLabel).join(', ')}</span>
              <Plus className="w-4 h-4" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Method and photo ──────────────────────────────────────────

/**
 * The lines a draft's notes hold as read but not matched (inventory.recipe-notes-lines;
 * GET /api/recipes/:id/left-out): each with what it was matched to, or a few
 * suggestions, and Add, which saves it as a line and takes it out of the
 * notes (POST /api/recipes/:id/left-out). A line nothing matches is added on
 * the lines card by hand, then taken out of the notes there.
 */
function LeftOutCard({ recipe, query, blocked, onSaved }) {
  const api = useApi()
  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['recipe-left-out', recipe.id, recipe.updated_at],
    queryFn: () => api.get('/recipes/' + recipe.id + '/left-out'),
  })
  const add = useMutation({
    mutationFn: ({ line, pick }) => api.post('/recipes/' + recipe.id + '/left-out' + (query ? '?' + query : ''), {
      words: line.words, qty: Number(line.qty), unit: line.unit,
      ...(pick.kind === 'item' ? { item_id: pick.item_id } : { sub_recipe_id: pick.sub_recipe_id }),
    }),
    onSuccess: saved => { onSaved(saved); refetch() },
  })
  const lines = data?.lines || []
  if (!isLoading && !lines.length && !error) return null
  const picks = l => {
    const m = l.match
    if (m?.state === 'matched' && (m.kind === 'item' || m.kind === 'recipe')) return [m]
    return (l.candidates || []).filter(c => c.kind === 'item' || c.kind === 'recipe').slice(0, 3)
  }
  return (
    <Card title="Read but not matched" bodyClass="p-4 space-y-3">
      <div data-testid="recipe-left-out" className="space-y-3">
        <p className="text-xs text-muted-foreground">These lines were read but not matched, so they are in the notes. Add each as the item it is, in one tap.</p>
        {/* Add saves the lines and the notes: with changes not saved above, it would be lost by their Save (rule 13). */}
        {blocked && <p className="text-xs text-amber-800" data-testid="recipe-left-out-blocked">Save or undo your changes to the lines and details first.</p>}
        {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
        <ErrorNote error={error || add.error} />
        {lines.map(l => (
          <div key={l.words} className="rounded-lg border p-3 space-y-2" data-testid="recipe-left-out-line">
            <p className="text-sm font-medium break-words">{l.words}</p>
            {!(Number(l.qty) > 0) && <p className="text-xs text-amber-800">No quantity in the words: add it on the lines card instead.</p>}
            {l.unit_problem && <p className="text-xs text-amber-800">{l.unit_problem}</p>}
            <div className="flex flex-wrap gap-2">
              {Number(l.qty) > 0 && picks(l).map(p => (
                <button key={(p.item_id || p.sub_recipe_id)} type="button" className={cn(btn.outline, 'h-12')} disabled={add.isPending || blocked}
                  onClick={() => add.mutate({ line: l, pick: p })} data-testid="recipe-left-out-add">
                  {add.isPending && add.variables?.line.words === l.words ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  Add {l.qty} {unitLabel(l.unit)} {p.name}{p.state === 'matched' ? '' : '?'}
                </button>
              ))}
              {Number(l.qty) > 0 && !picks(l).length && <span className="text-xs text-muted-foreground">Nothing in the inventory matches: add the item, then the line on the lines card.</span>}
            </div>
          </div>
        ))}
      </div>
    </Card>
  )
}

function MethodCard({ value: m, onChange, edit, dirty, saving, onSave, error }) {
  return (
    <Card title="Method and photo" actions={edit && <SaveButton dirty={dirty} saving={saving} onSave={onSave} testid="recipe-method-save" />}>
      <div className="flex flex-wrap gap-4 items-start">
        <PicturePick url={m.photo_url} onChange={v => onChange({ ...m, photo_url: v || null })} scope="recipes" size="md" label="photo"
          disabled={!edit} testId="recipe-photo" />
        <Field label="Method">
          <textarea rows={8} className={cn(inputCls, 'h-auto py-2 w-full min-w-[16rem]')} value={m.method} disabled={!edit} maxLength={20000}
            onChange={e => onChange({ ...m, method: e.target.value })} placeholder="1. Melt the butter..." data-testid="recipe-method" />
        </Field>
      </div>
      <ErrorNote error={error} />
    </Card>
  )
}

// ── What it costs ─────────────────────────────────────────────

const FIX_LINK = { no_price: true, no_unit: true }

function CostCard({ recipe, live, costs, changed, venueId, basis }) {
  const where = venueId ? (recipe.venue?.name || 'the venue') : 'the group\'s prices'
  const itemOf = g => live.lines?.[g.line]?.item_id
  return (
    <Card title={changed ? 'What it costs (as changed)' : 'What it costs'}>
      <div className="space-y-3" data-testid="recipe-cost">
        {costs ? (
          <>
            <div>
              <p className="text-3xl font-semibold tabular-nums" data-testid="recipe-per-unit">
                {live.per_unit != null ? pounds(live.per_unit) : 'No cost yet'}
                {live.per_unit != null && <span className="text-sm font-normal text-muted-foreground"> {perLabel(live.unit)}</span>}
              </p>
              {/* What the cost is divided by, from the same answer as the cost (the draft's while it is changed). */}
              <p className="text-xs text-muted-foreground" data-testid="recipe-cost-makes">
                {live.cost != null ? pounds(live.cost) + ' for all of it' : 'No cost'}{live.makes != null ? ', making ' + madeText(live.makes, live.unit) : ''}, at {where}
                {', ' + (BASES.find(b => b.key === basis)?.label || 'Standard').toLowerCase()}
              </p>
            </div>
            {!changed && recipe.bases && (
              <div className="grid grid-cols-3 gap-2 text-center" data-testid="recipe-bases">
                {BASES.map(b => (
                  <div key={b.key} className={cn('rounded-lg border p-2', b.key === basis && 'border-primary')}>
                    <p className="text-[11px] text-muted-foreground">{b.label}</p>
                    <p className="text-sm font-medium tabular-nums">{recipe.bases[b.key]?.per_unit != null ? pounds(recipe.bases[b.key].per_unit) : '-'}</p>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Costs are shown to people with Costing view.</p>
        )}
        <CoverageBadge coverage={live.coverage} />
        {live.gaps?.length > 0 && (
          <ul className="space-y-2" data-testid="recipe-gaps">
            {live.gaps.map((g, i) => (
              <li key={i} className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-sm">
                <p className="font-medium text-amber-900">{g.text}</p>
                <p className="text-amber-900/80 text-xs mt-0.5">{g.fix}</p>
                {FIX_LINK[g.reason] && itemOf(g) && (
                  <Link to={'/inventory?item=' + itemOf(g)} className="inline-flex items-center min-h-[48px] text-xs font-medium underline touch-manipulation">Open it on the Inventory page</Link>
                )}
              </li>
            ))}
          </ul>
        )}
        {costs && live.explanation?.rows?.length > 0 && (
          <details className="group" open data-testid="recipe-explain">
            <summary className="cursor-pointer text-sm font-medium min-h-[48px] flex items-center touch-manipulation">How it is worked out</summary>
            <ol className="space-y-2 text-sm">
              {live.explanation.rows.map((r, i) => (
                <li key={i} className={cn('rounded-lg border px-3 py-2', r.kind === 'gap' && 'border-amber-200 bg-amber-50', (r.kind === 'total' || r.kind === 'per_unit') && 'bg-muted/40')}>
                  <div className="flex items-baseline gap-2">
                    <span className="font-medium flex-1">{r.label}</span>
                    {r.amount != null && <span className="tabular-nums font-medium">{pounds(r.amount)}</span>}
                  </div>
                  {r.steps.map((s, j) => <p key={j} className="text-xs text-muted-foreground">{s}</p>)}
                </li>
              ))}
            </ol>
          </details>
        )}
      </div>
    </Card>
  )
}

function UsedCard({ recipe, onOpen }) {
  if (!recipe.used_in?.length && !recipe.variations?.length && !recipe.variant_of_name) return null
  const link = r => (
    <button key={r.id} type="button" onClick={() => onOpen(r.id)} className="text-sm px-3 h-12 rounded-full border hover:bg-muted touch-manipulation">{r.name}</button>
  )
  return (
    <Card title="Where it is used">
      <div className="space-y-3 text-sm">
        {recipe.used_in?.length > 0 && <div><p className="text-xs text-muted-foreground mb-1">Inside</p><div className="flex flex-wrap gap-2">{recipe.used_in.map(link)}</div></div>}
        {recipe.variations?.length > 0 && <div><p className="text-xs text-muted-foreground mb-1">{recipe.variant_of ? 'Its group' : 'Its variations'}</p><div className="flex flex-wrap gap-2">{recipe.variations.map(link)}</div></div>}
      </div>
    </Card>
  )
}

// ── Used on menus (phase 2) ───────────────────────────────────

/** The menu dishes linked to this recipe, and where; Link a dish links one for every venue. */
function MenusCard({ recipe, edit, onOpenDish }) {
  const api = useApi()
  const { data } = useQuery({ queryKey: ['recipe-dish-links', recipe.id], queryFn: () => api.get('/recipe-links/recipes/' + recipe.id) })
  const [linking, setLinking] = useState(false)
  const links = data?.links || []
  return (
    <Card title="Used on menus" actions={edit && (
      <button type="button" className={cn(btn.outline, 'h-12')} onClick={() => setLinking(true)} data-testid="recipe-link-dish"><Plus className="w-4 h-4" />Link a dish</button>
    )}>
      {!links.length ? (
        <p className="text-sm text-muted-foreground">No menu dish uses this recipe yet. Link a dish, or open one from the Dishes tab to use this recipe at some venues or order types only.</p>
      ) : (
        <ul className="space-y-1" data-testid="recipe-menu-dishes">
          {links.map(l => (
            <li key={l.link_id}>
              <button type="button" onClick={() => onOpenDish?.(l.dish_id)} disabled={!l.on_menu}
                className="w-full text-left rounded-lg border px-3 py-2 min-h-[48px] hover:bg-muted touch-manipulation disabled:opacity-70">
                <span className="text-sm font-medium">{l.dish_name || 'A dish no longer on a menu'}</span>
                <span className="block text-xs text-muted-foreground">{[l.menu, l.default ? 'every venue' : l.where, Number(l.portions) !== 1 ? 'x ' + l.portions : null].filter(Boolean).join(' · ')}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {linking && <LinkDish recipe={recipe} onClose={() => setLinking(false)} onOpenDish={onOpenDish} />}
    </Card>
  )
}

function LinkDish({ recipe, onClose, onOpenDish }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['recipe-dishes'], queryFn: () => api.get('/recipe-links/dishes') })
  const [q, setQ] = useState('')
  const [dish, setDish] = useState(null)
  // inventory.recipe-from-menu-editor: for every venue, or one venue (its cell of the matrix).
  const [venueId, setVenueId] = useState('')
  const { data: pickers } = usePickers()
  const venues = pickers?.venues || []
  const venueName = venues.find(v => v.id === venueId)?.name
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = (data?.dishes || []).filter(d => d.kind === 'dish' || d.kind === 'goods')
    .filter(d => words.every(w => (d.name + ' ' + d.menu + ' ' + (d.section || '')).toLowerCase().includes(w))).slice(0, 12)
  const link = useMutation({
    // A dish that already uses this recipe keeps its portions (a double stays 2); a cell save without them is 1.
    mutationFn: () => api.put('/recipe-links/dishes/' + dish.id + '/cell', {
      ...(venueId ? { venue_id: venueId } : {}),
      recipe_id: recipe.id, portions: !venueId && dish.default?.recipe_id === recipe.id ? Number(dish.default.portions) || 1 : 1,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recipe-dish-links', recipe.id] })
      qc.invalidateQueries({ queryKey: ['recipe-dishes'] })
      qc.invalidateQueries({ queryKey: ['recipe-dish', dish.id] })
      onClose()
    },
  })
  return (
    <Modal title={'Link a dish to ' + recipe.name} onClose={onClose}
      footer={dish && (
        <>
          <button type="button" className={cn(btn.primary, 'h-12')} disabled={link.isPending} onClick={() => link.mutate()} data-testid="link-dish-save">
            {link.isPending && <Loader2 className="w-4 h-4 animate-spin" />}{venueId ? 'Link for ' + venueName : 'Link for every venue'}
          </button>
          <button type="button" className={cn(btn.outline, 'h-12')} onClick={() => { onClose(); onOpenDish?.(dish.id) }}>Open its matrix instead</button>
        </>
      )}>
      {!dish ? (
        <>
          <input className={cn(inputCls, 'h-12')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search dishes on your menus" aria-label="Search dishes" data-testid="link-dish-search" />
          <div className="rounded-lg border divide-y overflow-hidden">
            {hits.map(d => (
              <button key={d.id} type="button" onClick={() => setDish(d)} data-testid="link-dish-row"
                className="w-full text-left px-3 min-h-[48px] py-1 hover:bg-muted touch-manipulation">
                <span className="text-sm">{d.name}</span>
                <span className="block text-xs text-muted-foreground">{[d.menu, d.section, d.default ? 'uses ' + d.default.recipe_name : 'no recipe yet'].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
            {!hits.length && <p className="p-3 text-sm text-muted-foreground">{words.length ? 'No dish matches.' : 'Type a dish\'s name.'}</p>}
          </div>
        </>
      ) : (
        <div className="space-y-2 text-sm">
          <p><strong>{dish.name}</strong> on {dish.menu}.</p>
          {venues.length > 1 && (
            <Field label="Where">
              <select className={cn(inputCls, 'h-12 w-full')} value={venueId} onChange={e => setVenueId(e.target.value)} data-testid="link-dish-venue">
                <option value="">Every venue</option>
                {venues.map(v => <option key={v.id} value={v.id}>{v.name} only</option>)}
              </select>
            </Field>
          )}
          {venueId ? <p className="text-muted-foreground">{recipe.name} becomes its recipe at {venueName}, any order type; the other venues keep what they use.</p>
            : dish.default && dish.default.recipe_id !== recipe.id
            ? <p className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-amber-900">It uses {dish.default.recipe_name} for every venue now: this replaces it. To use {recipe.name} at some venues or order types only, open its matrix.</p>
            : <p className="text-muted-foreground">{recipe.name} becomes its recipe for every venue and order type, unless a cell of its matrix says otherwise.</p>}
          <button type="button" className={cn(btn.ghost, 'h-12')} onClick={() => setDish(null)}>Pick another dish</button>
          <ErrorNote error={link.error} />
        </div>
      )}
    </Modal>
  )
}

function EndCard({ recipe, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // The same query as Used on menus: deleting a recipe takes its dish links and option rules with it.
  const { data: used } = useQuery({ queryKey: ['recipe-dish-links', recipe.id], queryFn: () => api.get('/recipe-links/recipes/' + recipe.id) })
  const del = useMutation({
    mutationFn: () => api.delete('/recipes/' + recipe.id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recipes'] }); qc.invalidateQueries({ queryKey: ['recipe-pickers'] })
      qc.invalidateQueries({ queryKey: ['recipe-dishes'] }); qc.invalidateQueries({ queryKey: ['recipe-options'] })
      onClose()
    },
  })
  const dishes = new Set((used?.links || []).map(l => l.dish_id)).size
  const rules = used?.rules || 0
  const sold = [dishes ? dishes + (dishes === 1 ? ' menu dish' : ' menu dishes') : null, rules ? rules + (rules === 1 ? ' option rule' : ' option rules') : null].filter(Boolean)
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 px-1">
      <span className="text-xs text-muted-foreground" data-testid="recipe-delete-note">
        {recipe.used_in?.length ? 'Used inside other recipes: switch it off instead.'
          : sold.length ? 'Deleting it also unlinks ' + sold.join(' and ') + ' (they then have no recipe there): switch it off to keep them.'
            : 'Delete the recipe and its lines.'}
      </span>
      <ConfirmDelete label="Delete recipe" onConfirm={() => del.mutate()} disabled={del.isPending} big />
      <ErrorNote error={del.error} />
    </div>
  )
}

