// src/pages/Recipes.jsx
//
// Recipes (/recipes, module recipes; inventory phase 1, docs/INVENTORY.md
// 5.3): every dish and prep recipe of the group, with what each costs at a
// venue's supplier prices (Costing view) and, when something is missing, what.
// Tapping one opens the editor (components/recipes/RecipeEditor.jsx).
// The venue, basis and open recipe are in the address (?venue= &basis=
// &recipe=), so a link opens the same view; ?q= starts the list's search
// (Pepper's link to a recipe, by name). API: routes/recipes.js.
//
// Phase 2 tabs (?tab=): Dishes (every menu dish with its recipe; ?dish=
// opens its variation matrix, components/recipes/DishMatrix.jsx) and
// Options (what each option does to a recipe; ?option= opens one).
// API: routes/recipeLinks.js, routes/recipeOptions.js.
//
// Phase 3: the page's sentence is the coverage by sales (the share of the last
// 30 days' sales that can be costed) and What to fix (?fix=1,
// components/recipes/Coverage.jsx) the dishes behind it, by sales value, with
// how to fix each; Read recipes (?read=1, Manage) opens Pepper's reader and
// its review (RecipeReader.jsx, lazy); ?recipe=new&for_dish= starts a recipe
// from a menu dish.
//
// Phase 8a: the Allergens tab (?tab=allergens; &check=<dish id> opens one
// dish's check), each dish's declared allergens against what its recipes
// suggest (components/recipes/Allergens.jsx, lazy). API: routes/allergenChecks.js.
//
// inventory.recipe-page-tidy (23 Dec 2026): ?name= opens the recipe of that
// name (Pepper's links, never an id: rule 19), or the list searched for it
// when no one recipe has exactly that name (OpenByName).
//
// Each view draws itself in a Frame (components/recipes/shared.jsx): the
// page's header, then what it holds. Dishes, Options and Allergens sit in
// PartFrame and say what its header says with usePageHead(). The words are
// components/recipes/recipeWords.js.

import { lazy, Suspense, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChefHat, ChevronRight, Plus, Search, Sparkles, Wrench } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, Chip, EmptyPage, ErrorNote, Pick, Segmented, Tabs, ViewOnly, inputCls } from '@/components/kit'
import { BasisPick, BASES, COVERAGE, Fold, Frame, HeadContext, VenuePick, Waiting, perLabel, pounds, rowCls } from '@/components/recipes/shared'
import { recipesSentence, rowMissing, rowSays } from '@/components/recipes/recipeWords'
import { RecipeEditor } from '@/components/recipes/RecipeEditor'
import { DishList } from '@/components/recipes/DishList'
import { DishMatrix } from '@/components/recipes/DishMatrix'
import { useMissingSizes } from '@/components/recipes/MissingSizes'
import { OptionList, OptionEditor } from '@/components/recipes/OptionRules'
import { WhatToFix, useCoverage } from '@/components/recipes/Coverage'

// The reader's review is big and opened now and then: its own chunk (the main bundle's precache limit).
const RecipeReader = lazy(() => import('@/components/recipes/RecipeReader'))
const AllergenChecks = lazy(() => import('@/components/recipes/Allergens'))

const TABS = [
  { key: 'recipes', label: 'Recipes' }, { key: 'dishes', label: 'Dishes' }, { key: 'options', label: 'Options' }, { key: 'allergens', label: 'Allergens' },
]
// What a tab is for, until it has something to report (usePageHead()).
const TAB_SAYS = {
  dishes: 'Which recipe each dish on your menus uses.',
  options: 'What each option does to a dish\'s recipe.',
  allergens: 'What each dish declares, against what its recipes suggest.',
}

function Recipes() {
  const perm = usePermission('recipes')
  const { canManage } = perm
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const openId = params.get('recipe')
  const dishId = params.get('dish')
  const optionId = params.get('option')
  const reading = params.get('read') === '1' && canManage
  const fixing = params.get('fix') === '1'
  const tab = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'recipes'
  const venueId = params.get('venue') || ''
  const basis = BASES.some(b => b.key === params.get('basis')) ? params.get('basis') : 'standard'
  const set = (changes) => setParams(p => {
    const next = new URLSearchParams(p)
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k) }
    return next
  // A name in the address is replaced by what it opened: Back would open it again.
  }, { replace: 'name' in changes || !['recipe', 'dish', 'option', 'fix', 'read'].some(k => k in changes) })
  // From What to fix, a recipe, a dish or an option comes back to it (fix stays in the address).
  const toRecipe = id => set({ tab: '', dish: '', option: '', read: '', recipe: id })
  const toDish = id => set({ tab: 'dishes', recipe: '', option: '', for_dish: '', dish: id })
  const toOption = id => set({ tab: 'options', recipe: '', dish: '', for_dish: '', option: id })
  const closed = fixing ? { tab: '' } : {}
  const back = fixing ? 'What to fix' : undefined
  // The parts that hold work say so (SaveRow's dirty, useUnsavedWork()); the page asks before any move out of them.
  const asked = fn => id => leave(() => fn(id))
  const onVenue = v => set({ venue: v })
  const onBasis = b => set({ basis: b === 'standard' ? '' : b })
  const byName = params.get('name')

  if (byName) return <OpenByName name={byName} onFound={id => set({ name: '', recipe: id })} onSearch={q => set({ name: '', q })} />
  if (reading) {
    return (
      <Suspense fallback={<Frame title="Read recipes"><Waiting /></Frame>}>
        <RecipeReader onClose={() => set({ read: '' })} onOpen={toRecipe} />
      </Suspense>
    )
  }
  if (openId) {
    return (
      <RecipeEditor key={openId} id={openId === 'new' ? null : openId} venueId={venueId} basis={basis} perm={perm} back={back}
        onVenue={onVenue} onBasis={onBasis} onOpen={id => set({ recipe: id, for_dish: '' })} onClose={() => set({ recipe: '', for_dish: '' })}
        onOpenDish={toDish} onOpenOption={toOption} forDish={openId === 'new' ? params.get('for_dish') : null} canManage={canManage} />
    )
  }
  if (dishId) {
    return (
      <PartFrame key={dishId} perm={perm} title="Dishes" says={TAB_SAYS.dishes}>
        <DishMatrix key={dishId} dishId={dishId} onClose={asked(() => set({ dish: '', ...closed }))} onOpenRecipe={asked(toRecipe)} canManage={canManage} back={back}
          onMake={asked(id => set({ dish: '', tab: '', recipe: 'new', for_dish: id }))} />
      </PartFrame>
    )
  }
  if (optionId) {
    return (
      <PartFrame key={optionId} perm={perm} title="Options" says={TAB_SAYS.options}>
        <OptionEditor key={optionId} optionId={optionId} onClose={asked(() => set({ option: '', ...closed }))} onOpenDish={asked(toDish)} canManage={canManage} back={back} />
      </PartFrame>
    )
  }
  if (fixing) {
    return <WhatToFix venueId={venueId} onVenue={onVenue} onClose={() => set({ fix: '' })} onOpenDish={toDish} onOpenRecipe={toRecipe} onOpenOption={toOption} perm={perm} />
  }

  const checkId = tab === 'allergens' ? params.get('check') : null
  const tabs = <Tabs value={tab} tabs={TABS} onChange={asked(k => set({ tab: k === 'recipes' ? '' : k }))} label="Recipes" testid="recipes-tabs" />
  if (tab === 'recipes') {
    return (
      <RecipeList tabs={tabs} perm={perm} venueId={venueId} basis={basis} startQ={params.get('q') || ''} onVenue={onVenue} onBasis={onBasis}
        onOpen={id => set({ recipe: id })} onRead={() => set({ read: '1' })} onFix={() => set({ fix: '1' })} />
    )
  }
  return (
    <PartFrame key={checkId || tab} perm={perm} title="Recipes" says={TAB_SAYS[tab]} tabs={!checkId && tabs}>
      {tab === 'dishes' && <DishList onOpen={asked(id => set({ dish: id }))} canManage={canManage} startQ={params.get('q') || ''} onMake={asked(id => set({ tab: '', recipe: 'new', for_dish: id }))} />}
      {tab === 'options' && <OptionList onOpen={asked(id => set({ option: id }))} />}
      {tab === 'allergens' && (
        <Suspense fallback={<Waiting />}>
          <AllergenChecks canManage={canManage} openId={checkId} startQ={params.get('q') || ''} startChanged={params.get('changed') === '1'}
            onOpen={asked(id => setParams(p => { const n = new URLSearchParams(p); n.set('check', id); return n }))}
            onClose={asked(() => set({ check: '' }))} />
        </Suspense>
      )}
    </PartFrame>
  )
}

export default inRole('recipes', 'Recipes', Recipes)

/** The page's header over a part that says what goes in it (usePageHead()). Give it a key by what is open: one that stays keeps the list's scroll. */
function PartFrame({ perm, title, says, tabs, children }) {
  const [head, setHead] = useState({})
  return (
    <HeadContext.Provider value={setHead}>
      <Frame title={head.title || title} says={head.says || says} tools={<ViewOnly perm={perm} />} wide>
        {tabs}
        {children}
      </Frame>
    </HeadContext.Provider>
  )
}

// ── The Recipes tab ───────────────────────────────────────────

function RecipeList({ tabs, perm, venueId, basis, startQ, onVenue, onBasis, onOpen, onRead, onFix }) {
  const api = useApi()
  const [q, setQ] = useState(startQ)
  const [kind, setKind] = useState('')
  const [coverage, setCoverage] = useState('')
  const [active, setActive] = useState('on')
  const query = new URLSearchParams({ active, ...(venueId ? { venue_id: venueId } : {}), ...(basis !== 'standard' ? { basis } : {}) })
  const { data, isLoading, error } = useQuery({
    queryKey: ['recipes', venueId, basis, active], queryFn: () => api.get('/recipes?' + query.toString()),
    placeholderData: prev => prev,
  })
  const { data: sold, error: soldError } = useCoverage(venueId)
  const { data: sizes } = useMissingSizes()
  const units = sizes?.units?.length || 0
  const costs = !!data?.can?.costs
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (data?.recipes || [])
      .filter(r => !kind || r.kind === kind)
      .filter(r => !coverage || r.coverage === coverage)
      .filter(r => words.every(w => [r.name, r.category, r.code].some(x => (x || '').toLowerCase().includes(w))))
  }, [data, kind, coverage, q])
  // A variation sits under the recipe it varies, when both are listed.
  const ordered = useMemo(() => {
    const ids = new Set(rows.map(r => r.id))
    const heads = rows.filter(r => !r.variant_of || !ids.has(r.variant_of))
    return heads.flatMap(h => [h, ...rows.filter(r => r.variant_of === h.id)])
  }, [rows])
  const counts = data?.counts || { full: 0, partial: 0, none: 0 }
  const all = counts.full + counts.partial + counts.none
  // Nothing yet: the first step is in the page, so the header's buttons wait.
  const nothing = !!data && active === 'on' && !data.recipes.length
  const add = perm.canManage && (
    <Btn kind="main" onClick={() => onOpen('new')} data-testid="recipe-new"><Plus className="w-4 h-4" /> New recipe</Btn>
  )
  const read = perm.canManage && <Btn onClick={onRead} data-testid="recipe-read"><Sparkles className="w-4 h-4" /> Read recipes</Btn>
  return (
    <Frame title="Recipes" says={sold ? recipesSentence({ coverage: sold, units }) : ' '} tools={(
      <>
        <ViewOnly perm={perm} />
        {(sold?.dishes?.length > 0 || units > 0) && <Btn onClick={onFix} data-testid="recipe-fix"><Wrench className="w-4 h-4" /> What to fix</Btn>}
        {!nothing && read}
        {!nothing && add}
      </>
    )}>
      {tabs}
      <ErrorNote error={error || soldError} />
      {isLoading && <Waiting />}
      {nothing && (
        <EmptyPage icon={ChefHat} title="No recipes yet" text="A recipe lists what goes into a dish or a batch you make. Its cost comes from your supplier prices.">
          {add}{read}
        </EmptyPage>
      )}
      {data && !nothing && (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative flex-1 min-w-[14rem]">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
              <input className={cn(inputCls, 'pl-9')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search recipes, categories, codes"
                aria-label="Search recipes" data-testid="recipe-search" />
            </label>
            <VenuePick venueId={venueId} onVenue={onVenue} className="max-w-[14rem]" />
            {costs && <BasisPick basis={basis} onBasis={onBasis} />}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Segmented value={kind} onChange={setKind} label="Dishes or prep" options={[{ value: '', label: 'All' }, { value: 'dish', label: 'Dishes' }, { value: 'prep', label: 'Prep' }]} testid="recipe-kind" />
            <Pick value={coverage} onChange={setCoverage} label="How much is costed" data-testid="recipe-coverage"
              options={[{ value: '', label: 'Costed or not (' + all + ')' }, ...['full', 'partial', 'none'].map(k => ({ value: k, label: COVERAGE[k] + ' (' + counts[k] + ')' }))]} />
            <Pick value={active} onChange={setActive} label="In use or switched off" data-testid="recipe-active"
              options={[{ value: 'on', label: 'In use' }, { value: 'off', label: 'Switched off' }]} />
          </div>
          {!ordered.length ? (
            <p className="text-sm text-muted-foreground py-4" data-testid="recipe-none">{data.recipes.length ? 'No recipe matches.' : 'No recipe is switched off.'}</p>
          ) : (
            <ul className="rounded-xl border divide-y overflow-hidden" data-testid="recipe-list">
              {ordered.map(r => <Row key={r.id} r={r} costs={costs} onOpen={onOpen} />)}
            </ul>
          )}
          {costs && (
            <Fold id="recipe-prices" title="How costs are worked out" says={BASES.find(b => b.key === basis)?.label + ' prices'}>
              <p className="text-sm">Each ingredient at what it costs you, for the venue picked. With Every venue it is the group&apos;s own prices.</p>
              <dl className="text-sm space-y-2">
                {BASES.map(b => <div key={b.key}><dt className="font-semibold">{b.label}</dt><dd className="text-muted-foreground">{b.hint}</dd></div>)}
              </dl>
            </Fold>
          )}
        </>
      )}
    </Frame>
  )
}

function Row({ r, costs, onOpen }) {
  const missing = rowMissing(r)
  return (
    <li>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={() => onOpen(r.id)} data-testid="recipe-row" data-name={r.name} data-coverage={r.coverage} className={cn(rowCls, 'min-h-[64px]', r.variant_of && 'pl-10')}>
        <span className="flex-1 min-w-0">
          <span className="block text-base font-semibold break-words">{r.name}</span>
          <span className="block text-sm text-muted-foreground">{rowSays(r)}</span>
        </span>
        {missing && <Chip tone="due" testid={r.needs_check ? 'recipe-row-check' : 'recipe-row-missing'} className="shrink-0">{missing}</Chip>}
        {costs && (
          <span className="w-32 shrink-0 text-right tabular-nums" data-testid="recipe-row-cost">
            {r.per_unit != null ? <><span className="font-semibold">{pounds(r.per_unit)}</span> <span className="text-sm text-muted-foreground">{perLabel(r.unit)}</span></> : <span className="text-sm text-muted-foreground">No cost yet</span>}
          </span>
        )}
        <ChevronRight className="w-5 h-5 text-muted-foreground shrink-0" aria-hidden="true" />
      </button>
    </li>
  )
}

/**
 * ?name=: the recipe whose name is exactly this (any case, spaces trimmed),
 * opened; when none or several are, the list searched for it instead.
 */
function OpenByName({ name, onFound, onSearch }) {
  const api = useApi()
  const want = name.trim().toLowerCase()
  const { data, error } = useQuery({
    queryKey: ['recipes-by-name', want],
    queryFn: () => api.get('/recipes?active=all&q=' + encodeURIComponent(name.trim().slice(0, 100))),
  })
  useEffect(() => {
    if (error) { onSearch(name.trim().slice(0, 100)); return }
    if (!data) return
    const hits = (data.recipes || data.rows || []).filter(r => String(r.name || '').trim().toLowerCase() === want)
    if (hits.length === 1) onFound(hits[0].id)
    else onSearch(name.trim().slice(0, 100))
  }, [data, error]) // eslint-disable-line react-hooks/exhaustive-deps
  return <Frame title="Recipes"><div data-testid="recipe-by-name"><Waiting /></div></Frame>
}
