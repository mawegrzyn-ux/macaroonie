// src/components/recipes/DishList.jsx
//
// The Recipes page's Dishes tab (inventory phase 2): every dish on the
// group's menus (as they are being edited) with the recipe it uses by
// default, how many venues, streams or order types use another, and whether
// that recipe can be costed. Filter by menu or show only dishes with no
// recipe; those can have one picked here (the dish's link for every venue) or
// made. A dish with no recipe is matched to recipes by product code, then
// name (matchThing() in shared/itemMatch.js, on the server), and goods whose
// barcode is a stock item's are offered a one-line recipe of it: both come
// as a list to review (untick what is wrong) and then link. Links whose dish
// is on no menu any more are listed at the end; the nightly sweep deletes
// them after 30 days. Tapping a dish opens where it uses which recipe
// (DishMatrix.jsx). The words are marginWords.js. API: routes/recipeLinks.js.

import { useMemo, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { ChevronRight, Link2, Package, Plus, Search, UtensilsCrossed } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, Modal, Pick, btnCls, inputCls } from '@/components/kit'
import { CoverageBadge, Fold, SearchPick, Waiting, penceText, rowCls, usePageHead, usePickers } from './shared'
import { dayText, dishesSays } from './marginWords'

const KIND_WORDS = { deal: 'Meal deal', goods: 'Goods', service: 'Service' }
const canHaveRecipe = d => d.kind === 'dish' || d.kind === 'goods'

function DishCoverage({ d }) {
  if (['full', 'partial', 'none'].includes(d.coverage)) return <CoverageBadge coverage={d.coverage} />
  const words = { unlinked: 'No recipe yet', deal: 'Meal deal', not_needed: 'Needs no recipe', some: 'Only in some places' }
  return (
    <span className="inline-flex" data-coverage={d.coverage}>
      <Chip tone={d.coverage === 'unlinked' || d.coverage === 'some' ? 'due' : 'plain'}>{words[d.coverage] || d.coverage}</Chip>
    </span>
  )
}

/** What a dish's row says of its recipe. */
function recipeWords(d) {
  if (d.kind === 'deal') return 'Costs what the dishes in it cost'
  if (d.default) return d.default.recipe_name + (d.overrides > 0 ? ', and another in ' + d.overrides + (d.overrides === 1 ? ' place' : ' places') : '')
  if (d.coverage === 'some') return 'A recipe in ' + d.overrides + (d.overrides === 1 ? ' place' : ' places') + ' only'
  if (d.suggestion) return 'Looks like ' + d.suggestion.recipe_name
  if (d.goods_item) return 'Looks like the stock item ' + d.goods_item.name
  return null
}

export function DishList({ onOpen, onMake, canManage, startQ = '' }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useQuery({ queryKey: ['recipe-dishes'], queryFn: () => api.get('/recipe-links/dishes') })
  usePageHead({ says: data ? dishesSays(data) : null })
  const [menuId, setMenuId] = useState('')
  const [only, setOnly] = useState('all')
  // ?q= starts the search (Pepper's link to a dish, by its name).
  const [q, setQ] = useState(startQ)
  const [review, setReview] = useState(null)
  const [picking, setPicking] = useState(null)
  const rows = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
    return (data?.dishes || [])
      .filter(d => !menuId || d.menu_id === menuId)
      .filter(d => only === 'all' || d.coverage === 'unlinked')
      .filter(d => words.every(w => [d.name, d.section, d.menu, d.sku, d.default?.recipe_name].some(x => (x || '').toLowerCase().includes(w))))
  }, [data, menuId, only, q])
  const forget = useMutation({
    mutationFn: id => api.delete('/recipe-links/links/' + id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['recipe-dishes'] }),
  })
  if (isLoading) return <Waiting />
  if (error) return <ErrorNote error={error} />
  const suggested = data.dishes.filter(d => d.suggestion)
  const goods = data.dishes.filter(d => d.goods_item)
  const edit = canManage && data.can.manage
  if (!data.dishes.length && !data.missing.length) {
    return (
      <EmptyPage icon={UtensilsCrossed} title="No dishes yet" text="Dishes are made on the Menus page. Each one then gets its recipe here.">
        <Link to="/menus" className={btnCls('main')}>Go to Menus</Link>
      </EmptyPage>
    )
  }
  return (
    <div className="space-y-4" data-testid="dish-list">
      {edit && (suggested.length > 0 || goods.length > 0) && (
        <div className="rounded-xl bg-muted px-4 py-3 flex flex-wrap items-center gap-3">
          <p className="flex-1 min-w-[14rem] text-sm">
            {suggested.length > 0 && <span className="font-semibold">{suggested.length} {suggested.length === 1 ? 'dish looks' : 'dishes look'} like a recipe you have. </span>}
            {goods.length > 0 && <span className="font-semibold">{goods.length} {goods.length === 1 ? 'is a stock item' : 'are stock items'} sold as bought. </span>}
            You check the list before anything is linked.
          </p>
          {suggested.length > 0 && (
            <Btn kind="main" onClick={() => setReview('recipes')} data-testid="dish-bulk-open">
              <Link2 className="w-4 h-4" />Link {suggested.length} {suggested.length === 1 ? 'dish to its recipe' : 'dishes to their recipes'}
            </Btn>
          )}
          {goods.length > 0 && (
            <Btn onClick={() => setReview('goods')} data-testid="dish-goods-open">
              <Package className="w-4 h-4" />Link {goods.length} to {goods.length === 1 ? 'its stock item' : 'their stock items'}
            </Btn>
          )}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative flex-1 min-w-[14rem]">
          <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input className={cn(inputCls, 'pl-9')} value={q} onChange={e => setQ(e.target.value)} placeholder="Search dishes, sections, recipes"
            aria-label="Search dishes" data-testid="dish-search" />
        </label>
        <Pick value={menuId} onChange={setMenuId} label="Menu" className="max-w-[16rem]" data-testid="dish-menu"
          options={[{ value: '', label: 'Every menu' }, ...data.menus.map(m => ({ value: m.id, label: m.name }))]} />
        <Pick value={only} onChange={setOnly} label="With a recipe or without" data-testid="dish-only"
          options={[{ value: 'all', label: 'Every dish (' + data.counts.dishes + ')' }, { value: 'unlinked', label: 'No recipe yet (' + data.counts.unlinked + ')' }]} />
      </div>
      {!rows.length ? (
        <p className="text-sm text-muted-foreground py-4">{only === 'unlinked' && !q.trim() ? 'Every dish here has its recipe.' : 'No dish matches.'}</p>
      ) : (
        <ul className="rounded-xl border divide-y overflow-hidden" data-testid="dish-rows">
          {rows.map(d => {
            const bare = d.coverage === 'unlinked' && canHaveRecipe(d)
            const says = recipeWords(d)
            return (
              <li key={d.id} className="flex flex-wrap items-center bg-background">
                {/* kit-ok: the whole row is one tap target */}
                <button type="button" onClick={() => onOpen(d.id)} data-testid="dish-row" data-name={d.name} className={cn(rowCls, 'flex-1 min-w-[18rem] flex-wrap gap-y-1')}>
                  <span className="flex-1 min-w-[12rem]">
                    <span className="block font-semibold">{d.name}</span>
                    <span className="block text-sm text-muted-foreground">
                      {[d.menu, d.section, KIND_WORDS[d.kind], d.price_pence != null ? penceText(d.price_pence) : null].filter(Boolean).join(', ')}
                    </span>
                  </span>
                  {says && <span className="w-64 max-w-full text-sm">{says}</span>}
                  <DishCoverage d={d} />
                  {!(edit && bare) && <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
                </button>
                {edit && bare && (
                  <span className="flex gap-2 px-4 py-2">
                    <Btn onClick={() => setPicking(d)} data-testid="dish-pick-recipe">Pick a recipe</Btn>
                    {onMake && !d.suggestion && !d.goods_item && (
                      <Btn onClick={() => onMake(d.id)} data-testid="dish-make-recipe"><Plus className="w-4 h-4" />Make one</Btn>
                    )}
                  </span>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {data.missing.length > 0 && (
        <Fold id="dishes-missing" title={data.missing.length + (data.missing.length === 1 ? ' recipe was linked to a dish' : ' recipes were linked to dishes') + ' no longer on a menu'}
          says="They unlink by themselves after 30 days.">
          <p className="text-sm">A dish that comes back within 30 days of going keeps its recipe.</p>
          <ul className="rounded-xl border divide-y overflow-hidden bg-background" data-testid="dish-missing">
            {data.missing.map(m => (
              <li key={m.link_id} className="px-4 py-1 min-h-[56px] flex items-center gap-2">
                <span className="flex-1 text-sm">
                  <span className="font-semibold">{m.recipe_name || 'A recipe'}</span>
                  <span className="block text-muted-foreground">{m.missing_since ? 'Its dish went on ' + dayText(m.missing_since) : 'Its dish has just gone'}</span>
                </span>
                {edit && <ConfirmDelete label="Unlink it now" confirmLabel="Yes, unlink it" onConfirm={() => forget.mutate(m.link_id)} disabled={forget.isPending} />}
              </li>
            ))}
          </ul>
          <ErrorNote error={forget.error} />
        </Fold>
      )}
      {review && <ReviewLinks kind={review} dishes={review === 'recipes' ? suggested : goods} onClose={() => setReview(null)} />}
      {picking && <PickRecipe dish={picking} onClose={() => setPicking(null)} />}
    </div>
  )
}

/** The recipe of a dish that has none, for every venue (the matrix's first cell). */
function PickRecipe({ dish, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data: pickers, isLoading, error } = usePickers()
  const [recipeId, setRecipeId] = useState(dish.suggestion?.recipe_id || null)
  const options = useMemo(() => (pickers?.dishes || []).filter(r => r.is_active)
    .map(r => ({ id: r.id, name: r.name, hint: [r.category, r.code, r.status === 'draft' ? 'Draft' : null].filter(Boolean).join(', ') })), [pickers])
  const save = useMutation({
    mutationFn: () => api.put('/recipe-links/dishes/' + dish.id + '/cell', { venue_id: null, revenue_stream_id: null, order_type_id: null, recipe_id: recipeId, portions: 1 }),
    onSuccess: () => {
      for (const k of ['recipe-dishes', 'recipe-dish', 'recipe-dish-links', 'recipes', 'menu-margins']) qc.invalidateQueries({ queryKey: [k] })
      onClose()
    },
  })
  return (
    <Modal title={'The recipe for ' + dish.name} onClose={onClose} dirty={!!recipeId && recipeId !== (dish.suggestion?.recipe_id || null)} testid="dish-pick"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!recipeId} onClick={() => save.mutate()} data-testid="dish-pick-save">Use this recipe</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm">It is used at every venue and for every order type. Open the dish afterwards to use another in some places.</p>
      {isLoading ? <Waiting /> : (
        <SearchPick options={options} value={recipeId} onChange={setRecipeId} placeholder="Search dish recipes" testid="dish-pick-search" max={12} />
      )}
      {!isLoading && !options.length && <p className="text-sm text-muted-foreground">There are no dish recipes yet. Make one for this dish instead.</p>}
      <ErrorNote error={error || save.error} />
    </Modal>
  )
}

/** The matches to review: each ticked when sure, untick what is wrong, then link. */
function ReviewLinks({ kind, dishes, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState(() => new Set(dishes.filter(d => kind === 'goods' || d.suggestion?.sure).map(d => d.id)))
  const [ticked, setTicked] = useState(start)
  const toggle = id => setTicked(t => { const n = new Set(t); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const save = useMutation({
    mutationFn: () => (kind === 'goods'
      ? api.post('/recipe-links/goods', { dishes: dishes.filter(d => ticked.has(d.id)).map(d => ({ dish_id: d.id, item_id: d.goods_item.id })) })
      : api.post('/recipe-links/bulk', { links: dishes.filter(d => ticked.has(d.id)).map(d => ({ dish_id: d.id, recipe_id: d.suggestion.recipe_id })) })),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['recipe-dishes'] })
      qc.invalidateQueries({ queryKey: ['recipes'] })
      qc.invalidateQueries({ queryKey: ['recipe-pickers'] })
      onClose()
    },
  })
  const dirty = ticked.size !== start.size || [...ticked].some(id => !start.has(id))
  return (
    <Modal title={kind === 'goods' ? 'Link goods to their stock items' : 'Link dishes to their recipes'} onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!ticked.size} onClick={() => save.mutate()} data-testid="dish-bulk-save">Link {ticked.size} {ticked.size === 1 ? 'dish' : 'dishes'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <p className="text-sm">
        {kind === 'goods'
          ? 'Each gets a recipe of one of its stock item (they have the same barcode), used at every venue.'
          : 'Matched by product code, then by name. The sure ones are ticked: untick any that are wrong. Each recipe is used at every venue.'}
      </p>
      <ErrorNote error={save.error} />
      <ul className="rounded-xl border divide-y px-3" data-testid="dish-bulk-list">
        {dishes.map(d => (
          <li key={d.id}>
            <Check checked={ticked.has(d.id)} onChange={() => toggle(d.id)} testid="dish-bulk-row" label={d.name + ' (' + d.menu + ')'}
              hint={kind === 'goods' ? 'Stock item: ' + d.goods_item.name : d.suggestion.recipe_name + ', ' + d.suggestion.reason} />
          </li>
        ))}
      </ul>
    </Modal>
  )
}
