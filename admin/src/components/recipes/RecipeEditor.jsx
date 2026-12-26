// src/components/recipes/RecipeEditor.jsx
//
// One recipe on the Recipes page (inventory phase 1), read from the top as a
// recipe: what goes into it (inventory items and prep recipes, each a quantity
// in a unit the thing knows, and folded a note and a yield of its own; dragged
// into order), what it makes, its method and photo; and beside them what a
// portion or a unit costs at the venue picked, what is missing with how to
// fix each, and folded the step by step explanation and the other ways of
// pricing (Costing view). The cost follows the ingredients while they are
// changed (POST /recipes/preview), before anything is saved.
//
// Each part has its own Save; a save sends the whole recipe (PUT, rule 13):
// that part as changed, the rest as stored, so another part's changes not
// yet saved stay where they are, and so does what is typed while one saves.
// A new recipe starts with its settings only.
// Phase 8a: the recipe's suggested allergens at each venue (RecipeSuggestion,
// Allergens.jsx, lazy), from its saved lines. Recipe history (migration 379):
// its kept versions (RecipeHistory, History.jsx, lazy). The words are
// recipeWords.js.

import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChefHat, ChevronDown, ChevronLeft, ChevronRight, Copy, Layers, Loader2, Package, Plus, Search, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useShellLeave, useUnsavedWork } from '@/components/layout/leaveGuard'
import {
  Ask, Btn, Check, Chip, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, Note, Pick, SaveRow, Section, Segmented, SortableRows, ViewOnly, inputCls,
} from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { NumInput } from '@/components/purchasing/shared'
import { PicturePick } from '@/components/media/PicturePick'
import { KINDS, YIELD_UNITS, SOURCES } from '@shared/costing.js'
import {
  BASES, BasisPick, Fold, Frame, VenuePick, Waiting, detailsOf, lineKey, linesOf, madeText, methodOf, perLabel, pounds, rowCls, sameLines, sameObj, saveBody, unitLabel, usePickers,
} from './shared'
import { deleteSays, detailsProblem, detailsSays, lineSays, linesProblem, pricesWords, problemWords, recipeSentence, waitsForCheck } from './recipeWords'
import { StateBadge } from './OptionRules'

const RecipeSuggestion = lazy(() => import('./Allergens').then(m => ({ default: m.RecipeSuggestion })))
const RecipeHistory = lazy(() => import('./History').then(m => ({ default: m.RecipeHistory })))

const NEW_DETAILS = {
  name: '', kind: 'dish', category: '', code: '', status: 'draft', yield_qty: null, yield_unit: '', portions: 1, loss_pct: 0,
  shelf_life_hours: null, variant_of: '', notes: '', is_active: true,
}

export function RecipeEditor({ id, onClose, onOpen, onOpenDish, onOpenOption, forDish = null, perm, back, ...rest }) {
  const leave = useLeaveQuestion()
  const asked = fn => x => leave(() => fn(x))
  if (id) return <OneRecipe id={id} onClose={onClose} onOpen={onOpen} onOpenDish={onOpenDish} perm={perm} back={back} {...rest} />
  if (forDish) return <NewForDish dishId={forDish} onClose={asked(onClose)} onCreated={onOpen} onOpenDish={asked(onOpenDish)} onOpenOption={asked(onOpenOption)} back={back} />
  return <NewRecipe onClose={asked(onClose)} onCreated={onOpen} back={back} />
}

const Back = ({ onClose, back }) => <Btn onClick={onClose} data-testid="recipe-back"><ChevronLeft className="w-4 h-4" /> {back || 'All recipes'}</Btn>

function OneRecipe({ id, venueId, basis, onVenue, onBasis, onOpen, onClose, onOpenDish, perm, back, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const leave = useLeaveQuestion()
  const asked = fn => x => leave(() => fn(x))
  const query = new URLSearchParams({ ...(venueId ? { venue_id: venueId } : {}), ...(basis !== 'standard' ? { basis } : {}) }).toString()
  const key = ['recipe', id, venueId, basis]
  const { data: server, isLoading, error } = useQuery({
    queryKey: key, queryFn: () => api.get('/recipes/' + id + (query ? '?' + query : '')), placeholderData: prev => prev,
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
    setLines(l => (!l || !stored || (sameLines(l, linesOf(stored)) && !sameLines(l, linesOf(server))) ? linesOf(server) : l))
    setMethod(m => (!m || !stored || sameObj(m, methodOf(stored)) ? methodOf(server) : m))
    setStored(server)
  }, [server]) // eslint-disable-line react-hooks/exhaustive-deps

  const detailsDirty = !!(server && details && !sameObj(details, detailsOf(server)))
  const linesDirty = !!(server && lines && !sameLines(lines, linesOf(server)))
  const methodDirty = !!(server && method && !sameObj(method, methodOf(server)))
  // Also while the settings are folded away.
  useUnsavedWork(detailsDirty || linesDirty || methodDirty)

  /** The recipe as a save gave it back: here, and at every other venue and price it was looked at with (a save from there would send its old lines). */
  const took = async saved => {
    // An answer asked for before this save (another venue picked while it was on its way) would put the old lines back.
    await qc.cancelQueries({ queryKey: ['recipe', id] })
    setStored(saved)
    qc.setQueryData(key, saved)
    qc.removeQueries({ queryKey: ['recipe', id], predicate: q => q.queryKey[2] !== venueId || q.queryKey[3] !== basis })
    // Its costs are those of the venue and the prices it was saved at: the ones picked meanwhile are asked for.
    if ((saved.venue?.id || '') !== venueId || (saved.basis || 'standard') !== basis) qc.invalidateQueries({ queryKey: key })
    for (const k of ['recipes', 'recipe-pickers', 'recipe-coverage', 'recipes-missing-sizes', 'recipe-dishes', 'recipe-dish']) qc.invalidateQueries({ queryKey: [k] })
  }
  const save = useMutation({
    // An answer still on its way would put the recipe back as it was before the save.
    onMutate: () => qc.cancelQueries({ queryKey: ['recipe', id] }),
    mutationFn: ({ parts }) => api.put('/recipes/' + id + (query ? '?' + query : ''), saveBody(server, parts)),
    onSuccess: (saved, { parts }) => {
      // The saved part starts again from what is stored, unless something was typed meanwhile; the others keep their drafts.
      if (parts.details) setDetails(d => (d === parts.details ? detailsOf(saved) : d))
      if (parts.lines) setLines(l => (l === parts.lines && !sameLines(l, linesOf(saved)) ? linesOf(saved) : l))
      if (parts.method) setMethod(m => (m === parts.method ? methodOf(saved) : m))
      return took(saved)
    },
    onError: () => qc.invalidateQueries({ queryKey: ['recipe', id] }),
  })
  const mine = part => save.variables?.part === part
  // A line added from the notes: it is on the sheet, and out of the notes, also beside something typed meanwhile.
  const added = saved => {
    const was = server
    setLines(l => (sameLines(l, linesOf(was)) ? linesOf(saved) : [...l, ...linesOf(saved).slice(was.lines.length)]))
    setDetails(d => (d.notes === detailsOf(was).notes ? { ...d, notes: detailsOf(saved).notes } : d))
    return took(saved)
  }

  const items = useMemo(() => new Map((pickers?.items || []).map(i => [i.id, i])), [pickers])
  const preps = useMemo(() => new Map((pickers?.recipes || []).map(r => [r.id, r])), [pickers])
  const nameOf = l => (l.item_id ? items.get(l.item_id) : preps.get(l.sub_recipe_id))?.name || 'An ingredient'

  // The live cost of the lines and details as changed (nothing saved). One that can't be saved isn't asked about.
  const changed = linesDirty || detailsDirty
  const wrongLines = lines ? linesProblem(lines, nameOf) : null
  const wrongDetails = details ? detailsProblem(details) : null
  const draftBody = server && changed && !wrongLines && !wrongDetails ? { id, ...saveBody(server, { details, lines }) } : null
  const draftKey = draftBody ? JSON.stringify(draftBody) : ''
  const [debounced, setDebounced] = useState('')
  useEffect(() => { const t = setTimeout(() => setDebounced(draftKey), 350); return () => clearTimeout(t) }, [draftKey])
  const preview = useQuery({
    queryKey: ['recipe-preview', venueId, basis, debounced], enabled: !!debounced,
    queryFn: () => api.post('/recipes/preview' + (query ? '?' + query : ''), JSON.parse(debounced)),
    placeholderData: prev => prev,
  })
  const previewed = !!(draftBody && preview.data)
  const live = previewed ? preview.data : server
  const working = !!draftBody && !preview.error && (debounced !== draftKey || preview.isPlaceholderData || preview.isPending)

  if (isLoading || !server || !details || !lines || !method) {
    return <Frame title="Recipe" tools={<Back onClose={onClose} back={back} />}>{error ? <ErrorNote error={error} /> : <Waiting />}</Frame>
  }
  const costs = !!server.can?.costs
  const edit = canManage && !!server.can?.manage
  return (
    <Frame wide testid="recipe-editor" title={<span data-testid="recipe-title">{server.name}</span>}
      says={recipeSentence({ recipe: server, live, costs, changed: previewed })} tools={(
        <>
          <ViewOnly perm={perm} />
          {waitsForCheck(server) ? <Chip tone="due">Not checked yet</Chip> : server.status === 'draft' && <Chip>Draft</Chip>}
          <Back onClose={asked(onClose)} back={back} />
        </>
      )}>
      <ErrorNote error={error} />
      {waitsForCheck(server) && (
        <Note testid="recipe-needs-check">
          {SOURCES[server.source]}. Check each ingredient, the method and what it makes{server.source === 'pack' ? '' : ' against the recipe card'}, then set it to Live under What it makes and save.{server.source === 'pack' && ' The pack says nothing about allergens: they come from your own suppliers\' products.'}
          Until then it, and every dish linked to it, shows as partly costed.
        </Note>
      )}
      <div className="grid gap-4 min-[1200px]:grid-cols-[minmax(0,1fr)_360px] items-start">
        <div className="space-y-4 min-w-0">
          <Section title="What it makes" testid="recipe-makes">
            <Details value={details} onChange={setDetails} recipe={server} edit={edit} pickers={pickers} dirty={detailsDirty} />
            {edit && <SaveRow dirty={detailsDirty} mutation={save} mine={mine('details')} disabled={!!wrongDetails} refused={refusal(wrongDetails)}
              onSave={() => save.mutate({ part: 'details', parts: { details } })} testid="recipe-details-save" />}
          </Section>
          <Ingredients value={lines} onChange={setLines} recipe={server} live={live} costs={costs} edit={edit} dirty={linesDirty} working={working}
            pickers={pickers} items={items} preps={preps} save={save} mine={mine('lines')} wrong={wrongLines}
            onSave={() => save.mutate({ part: 'lines', parts: { lines } })} />
          {/* inventory.recipe-notes-lines: lines a draft's notes hold as read but not matched, added in one tap each. */}
          {edit && String(server.notes || '').includes('Read but not matched') && (
            <LeftOut recipe={server} query={query} blocked={linesDirty || detailsDirty || save.isPending} onSaved={added} />
          )}
          <Method value={method} onChange={setMethod} edit={edit} dirty={methodDirty} save={save} mine={mine('method')}
            onSave={() => save.mutate({ part: 'method', parts: { method } })} />
        </div>
        <div className="space-y-4 min-w-0">
          <Costs recipe={server} live={live} costs={costs} changed={changed} previewed={previewed} working={working} error={draftBody ? preview.error : null}
            venueId={venueId} basis={basis} onVenue={onVenue} onBasis={onBasis} onOpen={asked(onOpen)} />
          <Used recipe={server} edit={edit} onOpen={asked(onOpen)} onOpenDish={asked(onOpenDish)} />
          {/* Phase 8a: the recipe's own suggested allergens, as saved, at each venue's supplier products (lazy). */}
          <Suspense fallback={null}><RecipeSuggestion recipeId={server.id} stamp={server.updated_at} /></Suspense>
          {server.pack && <FromPack pack={server.pack} />}
          {/* Recipe history (migration 379): its kept versions, loaded on a tap (lazy). */}
          <Suspense fallback={null}><RecipeHistory recipeId={server.id} venueId={venueId} stamp={server.updated_at} /></Suspense>
          {edit && <More recipe={server} onOpen={onOpen} onClose={onClose} />}
        </div>
      </div>
    </Frame>
  )
}

/** Taken from another group's pack (docs/INVENTORY.md 5.7): whose, and what the last take wrote over, to look at. */
function FromPack({ pack }) {
  const was = pack.replaced
  const day = t => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
  return (
    <Fold id="recipe-pack" title="From a recipe pack" says={pack.pack_name + ' from ' + pack.from_name + ', version ' + pack.version} testid="recipe-pack">
      <p className="text-sm">Taken from {pack.pack_name} by {pack.from_name}, version {pack.version}, on {day(pack.taken_at)}. It is yours: a new version changes it only if you take it on the Packs tab.</p>
      {was && (
        <div className="space-y-2 text-sm" data-testid="recipe-pack-before">
          <p className="font-semibold">What yours said before</p>
          <p>{[was.kind === 'prep' ? 'Made ' + madeText(was.yield_qty, was.yield_unit) : 'Made ' + madeText(was.portions || 1, 'portion'), was.loss_pct ? 'lost ' + was.loss_pct + '% in cooking' : null, was.shelf_life_hours ? 'kept for ' + was.shelf_life_hours + ' hours' : null].filter(Boolean).join(', ')}.</p>
          <ul className="list-disc pl-5">{was.lines.map((l, i) => <li key={i} className="break-words">{l}</li>)}</ul>
          {was.method && <p className="whitespace-pre-wrap break-words">{was.method}</p>}
        </div>
      )}
    </Fold>
  )
}

/** Why Save sends nothing, or null: then the row says Not saved yet (an element that draws nothing would hide it). */
const refusal = words => (words ? <span className="text-amber-800">{words}</span> : null)

// ── A new recipe: what it is and makes, then the editor ────────

function NewRecipe({ onClose, onCreated, back }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers } = usePickers()
  const [d, setD] = useState(NEW_DETAILS)
  const create = useMutation({
    mutationFn: () => {
      const b = saveBody({ ...NEW_DETAILS, lines: [], method: null, photo_url: null }, { details: d })
      return api.post('/recipes', b)
    },
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['recipes'] }); qc.invalidateQueries({ queryKey: ['recipe-pickers'] }); onCreated(r.id) },
  })
  const changed = !sameObj(d, NEW_DETAILS)
  const wrong = detailsProblem(d)
  useUnsavedWork(changed && !create.isSuccess)
  return (
    <Frame title="New recipe" says="Name it and say what it makes. Its ingredients, method and photo come next." tools={<Back onClose={onClose} back={back} />}>
      <Section>
        <NameField value={d.name} onChange={name => setD({ ...d, name })} edit autoFocus />
        <Details value={d} onChange={setD} recipe={null} edit pickers={pickers} dirty={changed} />
        <CreateRow create={create} wrong={wrong} said={changed} />
      </Section>
    </Frame>
  )
}

const CreateRow = ({ create, wrong, said }) => (
  <div className="flex flex-wrap items-center gap-3">
    <Btn kind="main" busy={create.isPending || create.isSuccess} disabled={!!wrong} onClick={() => create.mutate()} data-testid="recipe-details-save">Make the recipe</Btn>
    {wrong && said && <span className="text-sm text-amber-800">{wrong}</span>}
    <ErrorNote error={create.error} />
  </div>
)

// ── A recipe made for a menu dish (phase 3) ───────────────────
//
// "Make a recipe for this dish" (the Dishes tab and the dish's page): the
// name, code and category start from the dish (its name, its product code, its
// section), and Make the recipe makes a draft dish recipe linked to the dish
// for every venue (when the dish has no recipe there yet). The dish's options
// are listed with what each does, each a tap from its rule on the Options tab.

function NewForDish({ dishId, onClose, onCreated, onOpenDish, onOpenOption, back }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers } = usePickers()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-dish', dishId], queryFn: () => api.get('/recipe-links/dishes/' + dishId) })
  const [start, setStart] = useState(null)
  const [d, setD] = useState(null)
  useEffect(() => {
    if (!data || d) return
    const from = { ...NEW_DETAILS, name: data.dish.name, code: data.dish.sku || '', category: data.dish.section || '' }
    setStart(from)
    setD(from)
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
  const changed = !!d && !sameObj(d, start)
  useUnsavedWork(changed && !create.isSuccess)
  const tools = <Back onClose={onClose} back={back || 'Back'} />
  if (error) return <Frame title="New recipe" tools={tools}><ErrorNote error={error} /></Frame>
  if (isLoading || !d) return <Frame title="New recipe" tools={tools}><Waiting /></Frame>
  const dish = data.dish
  const def = data.cells?.['all|any']?.set ? data.cells['all|any'].recipe : null
  const needRule = data.options.filter(o => o.state === 'gap').length
  const set = (k, v) => setD(x => ({ ...x, [k]: v }))
  return (
    <Frame testid="recipe-for-dish" title={'A recipe for ' + dish.name} tools={tools}
      says={def ? 'It keeps ' + def.name + ' for every venue: link the new one from the dish where it is used.'
        : 'It is linked to ' + dish.name + (dish.menu ? ' on ' + dish.menu : '') + ' for every venue. Its ingredients, method and photo come next.'}>
      <Section>
        <NameField value={d.name} onChange={v => set('name', v)} edit />
        <div className="flex flex-wrap gap-4">
          <Portions value={d.portions} onChange={v => set('portions', v)} edit />
          <CategoryField value={d.category} onChange={v => set('category', v)} categories={pickers?.categories} />
          <CodeField value={d.code} onChange={v => set('code', v)} />
        </div>
        <CreateRow create={create} wrong={detailsProblem(d)} said={changed} />
      </Section>
      {data.options.length > 0 && (
        <Section title="Its options" bodyClass="p-0 space-y-0"
          hint={'What each one does to the recipe. One that adds something has to say what before a sale with it can be costed.' + (needRule ? ' ' + needRule + (needRule === 1 ? ' doesn\'t yet.' : ' don\'t yet.') : '')}>
          <ul className="divide-y rounded-xl border overflow-hidden" data-testid="recipe-for-dish-options">
            {data.options.map(o => (
              <li key={(o.option_id || 'own') + ':' + o.label} className="px-4 py-2 min-h-[56px] flex flex-wrap items-center gap-2 bg-background">
                <span className="flex-1 min-w-[10rem]">
                  <span className="font-medium">{o.label}</span> <span className="text-sm text-muted-foreground">{o.group}</span>
                  <span className="block text-sm text-muted-foreground">{o.rule ? o.rule.text : o.default_text}</span>
                </span>
                <StateBadge state={o.state} />
                <Btn data-testid="recipe-for-dish-rule" onClick={() => (o.own || !o.option_id ? onOpenDish(dishId) : onOpenOption(o.option_id))}>
                  {o.own || !o.option_id ? 'Open the dish' : 'What it does'}
                </Btn>
              </li>
            ))}
          </ul>
        </Section>
      )}
    </Frame>
  )
}

// ── What it makes, and the rest of its settings ───────────────

function NameField({ value, onChange, edit, autoFocus }) {
  return (
    <Field label="Name">
      <input className={inputCls} value={value} maxLength={200} disabled={!edit} autoFocus={autoFocus} onChange={e => onChange(e.target.value)} data-testid="recipe-name" />
    </Field>
  )
}

const Portions = ({ value, onChange, edit }) => (
  <Field label="Portions it makes">
    <NumInput value={value} onChange={onChange} disabled={!edit} className="w-28" data-testid="recipe-portions" />
  </Field>
)

function CategoryField({ value, onChange, categories = [] }) {
  return (
    <Field label="Category" className="flex-1 min-w-[10rem]">
      <input className={inputCls} value={value} maxLength={100} list="recipe-categories" onChange={e => onChange(e.target.value)} />
      <datalist id="recipe-categories">{categories.map(c => <option key={c} value={c} />)}</datalist>
    </Field>
  )
}

const CodeField = ({ value, onChange }) => (
  <Field label="Your own code, if it has one" className="flex-1 min-w-[10rem]">
    <input className={inputCls} value={value} maxLength={60} onChange={e => onChange(e.target.value)} />
  </Field>
)

function KindField({ value, onChange }) {
  return (
    <Field label="Dish or prep" group hint={KINDS.find(k => k.key === value)?.hint}>
      <Segmented value={value} onChange={onChange} label="Dish or prep" options={KINDS.map(k => ({ value: k.key, label: k.label }))} testid="recipe-kind-pick" />
    </Field>
  )
}

function StatusField({ value, onChange, disabled }) {
  return (
    <Field label="Status" group hint="A draft is still being worked on. Live is the one the kitchen follows.">
      <Segmented value={value} onChange={onChange} disabled={disabled} label="Status" options={[{ value: 'draft', label: 'Draft' }, { value: 'live', label: 'Live' }]} testid="recipe-status" />
    </Field>
  )
}

/** recipe: null while it is being made; then its name is with the rest, and its kind too. */
function Details({ value: d, onChange, recipe, edit, pickers, dirty }) {
  const set = (k, v) => onChange({ ...d, [k]: v })
  const heads = (pickers?.heads || []).filter(r => r.id !== recipe?.id)
  return (
    <>
      <fieldset disabled={!edit} className="space-y-4 min-w-0">
        {!recipe && <KindField value={d.kind} onChange={v => set('kind', v)} />}
        <div className="flex flex-wrap gap-x-6 gap-y-4">
          {d.kind === 'dish' ? <Portions value={d.portions} onChange={v => set('portions', v)} edit={edit} /> : (
            <div className="flex flex-wrap gap-3">
              <Field label="One batch makes">
                <NumInput value={d.yield_qty} onChange={v => set('yield_qty', v)} className="w-28" data-testid="recipe-yield-qty" />
              </Field>
              <Field label="Made in">
                <Pick value={d.yield_unit} onChange={v => set('yield_unit', v)} label="Made in" data-testid="recipe-yield-unit"
                  options={[{ value: '', label: 'Pick one' }, ...YIELD_UNITS.map(u => ({ value: u, label: u === 'l' ? 'litres' : unitLabel(u) }))]} />
              </Field>
            </div>
          )}
          {recipe && <StatusField value={d.status} onChange={v => set('status', v)} disabled={!edit} />}
        </div>
      </fieldset>
      <Fold id={recipe ? 'recipe-rest' : 'recipe-rest-new'} className="border bg-background" title={recipe ? 'Name and other settings' : 'Other settings'} testid="recipe-rest"
        says={recipe || dirty ? detailsSays(d, heads.find(h => h.id === d.variant_of)?.name || recipe?.variant_of_name) : 'Category, code, how long it keeps, notes'}>
        <fieldset disabled={!edit} className="space-y-4 min-w-0">
          {recipe && <NameField value={d.name} onChange={v => set('name', v)} edit={edit} />}
          {recipe ? <KindField value={d.kind} onChange={v => set('kind', v)} /> : <StatusField value={d.status} onChange={v => set('status', v)} />}
          <div className="flex flex-wrap gap-4">
            <CategoryField value={d.category} onChange={v => set('category', v)} categories={pickers?.categories} />
            <CodeField value={d.code} onChange={v => set('code', v)} />
          </div>
          <div className="flex flex-wrap gap-4">
            <Field label="Keeps for, in hours" hint="Once it is made. Empty if you don't track it." className="max-w-[16rem]">
              <NumInput value={d.shelf_life_hours} onChange={v => set('shelf_life_hours', v == null ? null : Math.round(v))} className="w-28" />
            </Field>
            {d.kind === 'prep' && (
              <Field label="Lost in cooking, in %" hint="A stock that reduces by a quarter: 25." className="max-w-[16rem]">
                <NumInput value={d.loss_pct} onChange={v => set('loss_pct', v)} className="w-28" data-testid="recipe-loss" />
              </Field>
            )}
          </div>
          {recipe && (
            <Field label="A variation of" hint="A version for another way of selling it or another venue. It is listed under the recipe it varies.">
              <Pick value={d.variant_of} onChange={v => set('variant_of', v)} label="A variation of" className="w-full" data-testid="recipe-variant-of"
                options={[{ value: '', label: 'None, it is its own recipe' }, ...heads.map(r => ({ value: r.id, label: r.name }))]} />
            </Field>
          )}
          <Field label="Notes">
            <textarea rows={3} className={cn(inputCls, 'h-auto py-2')} value={d.notes} maxLength={2000} onChange={e => set('notes', e.target.value)} />
          </Field>
          {recipe && <Check checked={d.is_active} disabled={!edit} onChange={v => set('is_active', v)} label="In use" hint="Off keeps the recipe but takes it out of the list." />}
        </fieldset>
      </Fold>
    </>
  )
}

// ── Ingredients ───────────────────────────────────────────────

function Ingredients({ value, onChange, recipe, live, costs, edit, dirty, working, pickers, items, preps, save, mine, wrong, onSave }) {
  const [fresh, setFresh] = useState(null)
  // An ingredient picked takes the list away, and Save slides up under the finger: a double tap mustn't press it.
  const pickedAt = useRef(0)
  const nesting = live?.nesting
  const update = (key, changes) => onChange(value.map(l => (l.key === key ? { ...l, ...changes } : l)))
  const add = line => {
    const key = lineKey()
    pickedAt.current = Date.now()
    setFresh(key)
    onChange([...value, { key, qty: 1, yield_pct: null, note: '', ...line }])
  }
  // SortableRows keeps its own order from these: the same list until the lines change.
  const rows = useMemo(() => value.map(l => ({ ...l, id: l.key })), [value])
  // The cost that came back is by place: a line just moved, added or taken out waits for its own.
  const liveOf = (l, i) => {
    const x = live?.lines?.[i]
    return x && (x.item_id || null) === (l.item_id || null) && (x.sub_recipe_id || null) === (l.sub_recipe_id || null) ? x : null
  }
  return (
    <Section title="Ingredients" testid="recipe-ingredients">
      {!value.length && <p className="text-sm text-muted-foreground">Nothing in it yet. {edit ? 'Add the first ingredient below.' : ''}</p>}
      {value.length > 0 && (
        <div data-testid="recipe-lines">
          <SortableRows items={rows} locked={!edit}
            onReorder={keys => onChange(keys.map(k => value.find(l => l.key === k)))}
            renderItem={l => (
              <Line line={l} live={liveOf(l, value.findIndex(x => x.key === l.key))} item={items.get(l.item_id)} prep={preps.get(l.sub_recipe_id)} costs={costs} edit={edit}
                working={working} fresh={l.key === fresh} onChange={c => update(l.key, c)} onRemove={() => onChange(value.filter(x => x.key !== l.key))} />
            )} />
        </div>
      )}
      {nesting && <Note tone="late" testid="recipe-nesting">{nesting.message}</Note>}
      {edit && <AddLine pickers={pickers} recipeId={recipe.id} onAdd={add} />}
      {edit && (
        <SaveRow dirty={dirty} mutation={save} mine={mine} disabled={!!wrong || !!nesting} testid="recipe-lines-save"
          refused={refusal(nesting ? 'A recipe can\'t be inside itself.' : wrong)}
          onSave={() => { if (answersNow(pickedAt.current, Date.now())) onSave() }} />
      )}
    </Section>
  )
}

function Line({ line, live, item, prep, costs, edit, working, fresh, onChange, onRemove }) {
  const [more, setMore] = useState(false)
  const thing = item || prep
  const choices = item ? item.unit_choices : prep ? prep.unit_choices : []
  const units = choices.includes(line.unit) ? choices : [line.unit, ...choices]
  const known = choices.some(u => u.toLowerCase() === String(line.unit).toLowerCase())
  const name = thing?.name || live?.name || (line.item_id ? 'An item' : 'A recipe')
  const says = lineSays(line)
  const problem = live?.problem || (live?.partial ? 'sub_partial' : null)
  return (
    <div className="min-w-0 py-1" data-testid="recipe-line" data-name={name}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="flex-1 min-w-[9rem]">
          <span className="flex items-center gap-2 font-semibold">
            {line.sub_recipe_id ? <ChefHat className="w-4 h-4 text-muted-foreground shrink-0" aria-label="A prep recipe" /> : <Package className="w-4 h-4 text-muted-foreground shrink-0" aria-label="An item" />}
            <span className="break-words min-w-0">{name}{thing?.is_active === false && <span className="font-normal text-muted-foreground"> (switched off)</span>}</span>
          </span>
          {says && !more && <span className="block text-sm text-muted-foreground break-words">{says}</span>}
          {problem && <Chip tone="due" className="mt-1" testid="recipe-line-problem">{problemWords(problem)}</Chip>}
        </span>
        {edit ? (
          <>
            <NumInput value={line.qty} onChange={v => onChange({ qty: v })} autoFocus={fresh} onFocus={e => e.target.select()} className={cn('w-20', !(Number(line.qty) > 0) && 'border-amber-500')}
              aria-label={'How much ' + name} data-testid="recipe-line-qty" />
            <Pick value={line.unit} onChange={v => onChange({ unit: v })} label={'Unit for ' + name} className={cn('w-28', !known && 'border-amber-500')} data-testid="recipe-line-unit"
              options={units.map(u => ({ value: u, label: unitLabel(u) + (choices.includes(u) ? '' : ' (no size)') }))} />
          </>
        ) : <span className="text-sm tabular-nums">{line.qty} {unitLabel(line.unit)}</span>}
        {costs && (
          <span className={cn('w-16 text-right text-sm tabular-nums', working && 'opacity-50')} data-testid="recipe-line-cost">
            {live?.cost != null ? pounds(live.cost) : live ? <span className="text-muted-foreground">No cost</span> : ''}
          </span>
        )}
        {edit && (
          <>
            <IconBtn icon={more ? ChevronDown : ChevronRight} label={'Note and usable part of ' + name} aria-expanded={more} onClick={() => setMore(m => !m)} data-testid="recipe-line-more" />
            <ConfirmDelete label={'Take ' + name + ' out'} confirmLabel="Take out" onConfirm={onRemove} />
          </>
        )}
      </div>
      {more && (
        <div className="flex flex-wrap items-start gap-3 pt-2 pb-1">
          <Field label="Note" className="flex-1 min-w-[12rem]">
            <input className={inputCls} value={line.note} maxLength={500} placeholder="Diced, to garnish" onChange={e => onChange({ note: e.target.value })} aria-label={'Note for ' + name} />
          </Field>
          {line.item_id && (
            <Field label="Usable, in %" hint="Only when this recipe trims it harder than usual." className="w-52">
              <NumInput value={line.yield_pct} onChange={v => onChange({ yield_pct: v })} className="w-24" placeholder={String(item?.yield_pct ?? 100)}
                aria-label={'Yield for ' + name + ', usable %'} data-testid="recipe-line-yield" />
            </Field>
          )}
        </div>
      )}
    </div>
  )
}

// A link to another page from here: with something not saved, the office asks first.
const linkCls = 'inline-flex items-center min-h-[48px] font-medium underline touch-manipulation'

function AddLine({ pickers, recipeId, onAdd }) {
  const away = useShellLeave()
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
    <div className="space-y-2">
      <div className="relative">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input className={cn(inputCls, 'pl-9 pr-12')} value={q} onChange={e => setQ(e.target.value)} placeholder="Add an ingredient or a prep recipe"
          aria-label="Search for an ingredient or a prep recipe to add" data-testid="recipe-add-search" />
        {q && <IconBtn icon={X} label="Clear" className="absolute right-0 top-0" onClick={() => setQ('')} />}
      </div>
      {words.length > 0 && (
        <div className="rounded-lg border divide-y overflow-hidden bg-background" data-testid="recipe-add-results">
          {!hits.length && (
            <div className="px-3 pt-3 text-sm">
              <p className="text-muted-foreground">Nothing is called that. Items are added on the Items and prices page.</p>
              <Link to="/inventory" onClick={away.link('/inventory')} className={linkCls}>Open the Items and prices page</Link>
            </div>
          )}
          {hits.map(x => (
            // kit-ok: the whole row is one tap target
            <button key={x.kind + x.id} type="button" onClick={() => pick(x)} data-testid="recipe-add-hit" className={rowCls}>
              {x.kind === 'recipe' ? <ChefHat className="w-4 h-4 text-muted-foreground shrink-0" /> : <Package className="w-4 h-4 text-muted-foreground shrink-0" />}
              <span className="flex-1 min-w-0">
                <span className="block text-sm font-medium break-words">{x.name}</span>
                <span className="block text-sm text-muted-foreground">{x.kind === 'recipe' ? 'Prep recipe, made in ' + unitLabel(x.yield_unit) : 'In ' + x.unit_choices.map(unitLabel).join(', ')}</span>
              </span>
              <Plus className="w-4 h-4 shrink-0" />
            </button>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * The lines a draft's notes hold as read but not matched (inventory.recipe-notes-lines;
 * GET /api/recipes/:id/left-out): each with what it was matched to, or a few
 * suggestions, and Add, which saves it as a line and takes it out of the
 * notes (POST /api/recipes/:id/left-out). A line nothing matches is added
 * under Ingredients by hand, then taken out of the notes there.
 */
function LeftOut({ recipe, query, blocked, onSaved }) {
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
    onSuccess: async saved => { await onSaved(saved); refetch() },
  })
  const lines = data?.lines || []
  if (!isLoading && !lines.length && !error) return null
  const picks = l => {
    const m = l.match
    if (m?.state === 'matched' && (m.kind === 'item' || m.kind === 'recipe')) return [m]
    return (l.candidates || []).filter(c => c.kind === 'item' || c.kind === 'recipe').slice(0, 3)
  }
  return (
    <Section title="Read but not matched" hint="These lines are in the notes. Add each as the item it is." testid="recipe-left-out">
      {/* Add saves the lines and the notes: with changes not saved above, it would be lost by their Save (rule 13). */}
      {blocked && <Note testid="recipe-left-out-blocked">Save or undo your changes to the ingredients and settings first.</Note>}
      {isLoading && <Waiting />}
      <ErrorNote error={error || add.error} />
      {lines.length > 0 && (
        <ul className="divide-y rounded-xl border overflow-hidden">
          {lines.map(l => (
            <li key={l.words} className="px-4 py-3 space-y-2 bg-background" data-testid="recipe-left-out-line">
              <p className="font-semibold break-words">{l.words}</p>
              {!(Number(l.qty) > 0) && <p className="text-sm text-amber-800">It doesn&apos;t say how much. Add it under Ingredients instead.</p>}
              {l.unit_problem && <p className="text-sm text-amber-800">{l.unit_problem}</p>}
              <div className="flex flex-wrap gap-2 empty:hidden">
                {Number(l.qty) > 0 && picks(l).map(p => (
                  <Btn key={p.item_id || p.sub_recipe_id} busy={add.isPending && add.variables?.line.words === l.words && add.variables?.pick === p} disabled={add.isPending || blocked}
                    onClick={() => add.mutate({ line: l, pick: p })} data-testid="recipe-left-out-add">
                    <Plus className="w-4 h-4" /> Add {l.qty} {unitLabel(l.unit)} {p.name}{p.state === 'matched' ? '' : '?'}
                  </Btn>
                ))}
                {Number(l.qty) > 0 && !picks(l).length && <span className="text-sm text-muted-foreground">Nothing on Items and prices is like it. Add it there, then add it under Ingredients.</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

// ── Method and photo ──────────────────────────────────────────

function Method({ value: m, onChange, edit, dirty, save, mine, onSave }) {
  return (
    <Section title="Method and photo" testid="recipe-method-part">
      <div className="flex flex-wrap gap-4 items-start">
        <Field label="Method" className="flex-1 min-w-[16rem]">
          <textarea rows={8} className={cn(inputCls, 'h-auto py-2')} value={m.method} disabled={!edit} maxLength={20000}
            onChange={e => onChange({ ...m, method: e.target.value })} placeholder={edit ? '1. Melt the butter...' : ''} data-testid="recipe-method" />
        </Field>
        <PicturePick url={m.photo_url} onChange={v => onChange({ ...m, photo_url: v || null })} scope="recipes" size="md" label="photo"
          disabled={!edit} testId="recipe-photo" />
      </div>
      {edit && <SaveRow dirty={dirty} mutation={save} mine={mine} onSave={onSave} testid="recipe-method-save" />}
    </Section>
  )
}

// ── What it costs ─────────────────────────────────────────────

const FIX_ITEM = { no_price: true, no_unit: true }
const FIX_RECIPE = { sub_partial: true, empty: true, no_yield: true }

function Costs({ recipe, live, costs, changed, previewed, working, error, venueId, basis, onVenue, onBasis, onOpen }) {
  const lineOf = g => (g.line == null ? null : live.lines?.[g.line])
  const how = costs && live.explanation?.rows?.length > 0
  const away = useShellLeave()
  return (
    <Section title={previewed ? 'What it costs with your changes' : 'What it costs'} testid="recipe-cost"
      actions={working && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" aria-label="Working out the cost" />}>
      {costs ? (
        <>
          <div className={cn(working && 'opacity-50')}>
            <p className="text-3xl font-extrabold tabular-nums" data-testid="recipe-per-unit">
              {live.per_unit != null ? pounds(live.per_unit) : 'No cost yet'}
              {live.per_unit != null && <span className="text-base font-normal text-muted-foreground"> {perLabel(live.unit)}</span>}
            </p>
            {/* What the cost is divided by, from the same answer as the cost (the draft's while it is changed). */}
            <p className="text-sm text-muted-foreground" data-testid="recipe-cost-makes">
              {live.cost != null ? pounds(live.cost) + ' for all of it' : 'Nothing in it has a cost'}{live.makes != null ? ', making ' + madeText(live.makes, live.unit) : ''}, {pricesWords(venueId ? recipe.venue?.name || 'the venue' : null, basis)}.
            </p>
            {changed && !previewed && !working && <p className="text-sm text-amber-800">As it was last saved: your changes aren&apos;t in it.</p>}
          </div>
          {error && <ErrorNote error={error} />}
          <div data-testid="recipe-editor-cost-at"><Field label="Costs at"><VenuePick venueId={venueId} onVenue={onVenue} className="w-full" /></Field></div>
        </>
      ) : (
        <p className="text-sm text-muted-foreground">Costs show for people whose role has Costing.</p>
      )}
      {live.gaps?.length > 0 && (
        <ul className="divide-y rounded-xl border overflow-hidden" data-testid="recipe-gaps">
          {live.gaps.map((g, i) => {
            const l = lineOf(g)
            return (
              <li key={i} className="px-3 py-2 text-sm bg-background space-y-1">
                <p className="font-semibold">{g.text}</p>
                <p className="text-muted-foreground">{g.fix}</p>
                {FIX_ITEM[g.reason] && l?.item_id && <Link to={'/inventory?item=' + l.item_id} onClick={away.link('/inventory?item=' + l.item_id)} className={linkCls}>Open it on the Items and prices page</Link>}
                {FIX_RECIPE[g.reason] && l?.sub_recipe_id && <Btn onClick={() => onOpen(l.sub_recipe_id)}>Open {l.name}</Btn>}
              </li>
            )
          })}
        </ul>
      )}
      {costs && (
        <Fold id="recipe-explain" className="border bg-background" title="How this is worked out" says="Every step, and other ways of pricing" testid="recipe-explain">
          <Field label="Priced by" hint={BASES.find(b => b.key === basis)?.hint}><BasisPick basis={basis} onBasis={onBasis} className="w-full" /></Field>
          {!changed && recipe.bases && (
            <dl className="text-sm space-y-1" data-testid="recipe-bases">
              {BASES.map(b => (
                <div key={b.key} className={cn('flex justify-between gap-3', b.key === basis && 'font-semibold')}>
                  <dt>{b.label}</dt><dd className="tabular-nums">{recipe.bases[b.key]?.per_unit != null ? pounds(recipe.bases[b.key].per_unit) : 'No cost'}</dd>
                </div>
              ))}
            </dl>
          )}
          {how && (
            <ol className="text-sm divide-y border-t">
              {live.explanation.rows.map((r, i) => (
                <li key={i} className="py-2">
                  <div className="flex items-baseline gap-2 font-semibold">
                    <span className="flex-1">{r.label}</span>
                    {r.amount != null && <span className="tabular-nums">{pounds(r.amount)}</span>}
                  </div>
                  {r.steps.map((s, j) => <p key={j} className="text-muted-foreground">{s}</p>)}
                </li>
              ))}
            </ol>
          )}
        </Fold>
      )}
    </Section>
  )
}

// ── Where it is used ──────────────────────────────────────────

const useLinks = id => {
  const api = useApi()
  return useQuery({ queryKey: ['recipe-dish-links', id], queryFn: () => api.get('/recipe-links/recipes/' + id) })
}

/** The recipes it is inside and its variations; for a dish, the menu dishes linked to it, and where (phase 2). */
function Used({ recipe, edit, onOpen, onOpenDish }) {
  const dish = recipe.kind === 'dish'
  const { data, error } = useLinks(recipe.id)
  const [linking, setLinking] = useState(false)
  const links = data?.links || []
  const others = [
    ...(recipe.used_in || []).map(r => ({ ...r, says: 'Uses it as an ingredient' })),
    ...(recipe.variations || []).map(r => ({ ...r, says: recipe.variant_of ? (r.is_head ? 'The recipe it varies' : 'Another variation') : 'A variation of it' })),
  ]
  const nothing = !others.length && (dish ? data && !links.length : true)
  return (
    <Section title="Where it is used" testid="recipe-used" actions={edit && dish && (
      <Btn onClick={() => setLinking(true)} data-testid="recipe-link-dish"><Plus className="w-4 h-4" /> Link a dish</Btn>
    )}>
      <ErrorNote error={error} />
      {nothing && <p className="text-sm text-muted-foreground">{dish ? 'No menu dish uses it yet. Link a dish, or open one on the Dishes tab to use it at some venues or order types only.' : 'No recipe uses it yet.'}</p>}
      {dish && links.length > 0 && (
        <ul className="divide-y rounded-xl border overflow-hidden" data-testid="recipe-menu-dishes">
          {links.map(l => (
            <li key={l.link_id}>
              {/* kit-ok: the whole row is one tap target */}
              <button type="button" onClick={() => onOpenDish(l.dish_id)} disabled={!l.on_menu} className={rowCls}>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold break-words">{l.dish_name || 'A dish no longer on a menu'}</span>
                  <span className="block text-sm text-muted-foreground">{[l.menu, l.default ? 'every venue' : l.where, Number(l.portions) !== 1 ? l.portions + ' portions' : null].filter(Boolean).join(', ')}</span>
                </span>
                {l.on_menu && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />}
              </button>
            </li>
          ))}
        </ul>
      )}
      {others.length > 0 && (
        <ul className="divide-y rounded-xl border overflow-hidden">
          {others.map(r => (
            <li key={r.says + r.id}>
              {/* kit-ok: the whole row is one tap target */}
              <button type="button" onClick={() => onOpen(r.id)} className={rowCls}>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-semibold break-words">{r.name}</span>
                  <span className="block text-sm text-muted-foreground">{r.says}</span>
                </span>
                <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
      {linking && <LinkDish recipe={recipe} onClose={() => setLinking(false)} onOpenDish={onOpenDish} />}
    </Section>
  )
}

function LinkDish({ recipe, onClose, onOpenDish }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-dishes'], queryFn: () => api.get('/recipe-links/dishes') })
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
      for (const k of [['recipe-dish-links', recipe.id], ['recipe-dishes'], ['recipe-dish', dish.id], ['recipe-coverage']]) qc.invalidateQueries({ queryKey: k })
      onClose()
    },
  })
  return (
    <Modal title={'Link a dish to ' + recipe.name} onClose={onClose} dirty={false}
      footer={dish && (
        <>
          <Btn kind="main" busy={link.isPending} onClick={() => link.mutate()} data-testid="link-dish-save">{venueId ? 'Link for ' + venueName : 'Link for every venue'}</Btn>
          <Btn onClick={() => { setDish(null); link.reset() }}>Pick another dish</Btn>
        </>
      )}>
      {!dish ? (
        <>
          <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder="Search dishes on your menus" aria-label="Search dishes" data-testid="link-dish-search" />
          <ErrorNote error={error} />
          {isLoading && <Waiting />}
          {hits.length > 0 && (
            <div className="rounded-lg border divide-y overflow-hidden">
              {hits.map(d => (
                // kit-ok: the whole row is one tap target
                <button key={d.id} type="button" onClick={() => setDish(d)} data-testid="link-dish-row" className={rowCls}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-semibold break-words">{d.name}</span>
                    <span className="block text-sm text-muted-foreground">{[d.menu, d.section, d.default ? 'uses ' + d.default.recipe_name : 'no recipe yet'].filter(Boolean).join(', ')}</span>
                  </span>
                </button>
              ))}
            </div>
          )}
          {data && !hits.length && <p className="text-sm text-muted-foreground">{words.length ? 'No dish matches.' : 'There are no dishes on your menus yet.'}</p>}
        </>
      ) : (
        <>
          <p><strong>{dish.name}</strong> on {dish.menu}.</p>
          {venues.length > 1 && (
            <Field label="Where">
              <Pick value={venueId} onChange={setVenueId} label="Where" className="w-full" data-testid="link-dish-venue"
                options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name + ' only' }))]} />
            </Field>
          )}
          {venueId ? <p className="text-sm">{recipe.name} becomes its recipe at {venueName}, for any order type. The other venues keep what they use.</p>
            : dish.default && dish.default.recipe_id !== recipe.id
            ? <Note>It uses {dish.default.recipe_name} for every venue now, and this replaces it. To use {recipe.name} at some venues or order types only, open the dish instead.</Note>
            : <p className="text-sm">{recipe.name} becomes its recipe for every venue and order type, but where the dish has a recipe of its own set.</p>}
          <Btn onClick={() => { onClose(); onOpenDish(dish.id) }}>Open the dish instead</Btn>
          <ErrorNote error={link.error} />
        </>
      )}
    </Modal>
  )
}

// ── Copy, vary, delete ────────────────────────────────────────

function More({ recipe, onOpen, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  // A copy is of the recipe as saved: with changes not saved here, the office's question comes first.
  const leave = useLeaveQuestion()
  const [asking, setAsking] = useState(false)
  const copy = useMutation({
    mutationFn: variant => api.post('/recipes/' + recipe.id + '/copy', { variant }),
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['recipes'] }); onOpen(r.id) },
  })
  // The same query as Where it is used: deleting a recipe takes its dish links and option rules with it.
  const { data: used } = useLinks(recipe.id)
  const del = useMutation({
    mutationFn: () => api.delete('/recipes/' + recipe.id),
    onSuccess: () => {
      for (const k of ['recipes', 'recipe-pickers', 'recipe-dishes', 'recipe-options', 'recipe-coverage']) qc.invalidateQueries({ queryKey: [k] })
      onClose()
    },
  })
  const inside = recipe.used_in?.length > 0
  return (
    <Fold id="recipe-more" title="Copy or delete it" says="A copy, a variation, or gone for good" testid="recipe-more">
      <div className="flex flex-wrap gap-2">
        <Btn busy={copy.isPending && copy.variables === false} disabled={copy.isPending} onClick={() => leave(() => copy.mutate(false))} data-testid="recipe-copy"><Copy className="w-4 h-4" /> Copy</Btn>
        <Btn busy={copy.isPending && copy.variables === true} disabled={copy.isPending} onClick={() => leave(() => copy.mutate(true))} data-testid="recipe-variation"><Layers className="w-4 h-4" /> Make a variation</Btn>
      </div>
      <p className="text-sm text-muted-foreground">A variation is a version of this recipe for another way of selling it or another venue: a takeaway, a smaller kitchen.</p>
      <ErrorNote error={copy.error} />
      {inside ? <p className="text-sm" data-testid="recipe-delete-note">Other recipes use it, so it can&apos;t be deleted. Switch it off instead, under Name and other settings.</p>
        : asking ? (
          <Ask title={'Delete ' + recipe.name + '?'} text={<span data-testid="recipe-delete-note">{deleteSays(used)}</span>} yes="Yes, delete it" busy={del.isPending || del.isSuccess} error={del.error}
            onYes={() => del.mutate()} onNo={() => { setAsking(false); del.reset() }} testid="recipe-delete" />
        ) : <Btn onClick={() => setAsking(true)} data-testid="recipe-delete-ask">Delete this recipe</Btn>}
    </Fold>
  )
}
