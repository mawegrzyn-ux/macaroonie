// src/pages/MenuMargins.jsx
//
// Menu margins (/menu-margins, module costing View; inventory phase 2,
// docs/INVENTORY.md 8.2). It opens on the answer: how many dishes cost more
// than their limit, then every dish, the highest cost % first, with its price
// there, net of VAT, what it costs (the recipe the links pick there), gross
// profit in pounds and cost %, against the targets in words; priced options
// with their own margin when asked for, meal deals with the range their picks
// give. Dishes that can't be costed are the table's last part, each with what
// to do, never hidden. One row of picks says what it is worked out for: a
// menu, a venue, a revenue stream of it (optional) and an order type; which
// version of the menu (live, the default: what is sold now; or the draft) and
// which prices costs are at are folded. Tapping a dish opens its explanation:
// which recipe and why, the cost steps, the price and VAT steps, and a link to
// its matrix. Cost targets (?targets=1: components/recipes/CostTargets.jsx,
// lazy, Costing manage to change) is a button away. Export CSV. Everything is
// worked out on the server by menuMargins() in shared/costing.js; the page
// shows it. The sentences are components/recipes/marginWords.js.
//
// The choices are in the address (?menu= &venue= &stream= &type= &version=
// &basis=; venue=all is every venue, type=any any order type; ?dish= opens one
// dish's explanation). The venue is one for the page: Margins, Sold and
// Engineering share it. It starts at the venue the office is working at. The
// Sold tab (?tab=sold, inventory phase 5: components/recipes/SoldMargins.jsx,
// lazy) is what really sold at a venue over some days, from usage from sales
// (dish_cost_days). The Engineering tab (?tab=engineering, inventory phase 7a:
// components/recipes/Engineering.jsx, lazy) sorts each section's dishes into
// stars, plough-horses, puzzles and dogs from what sold; the Scenarios tab
// (?tab=scenarios, components/recipes/Scenarios.jsx, lazy) tries price and
// cost changes at the real mix, saves them and pushes prices into a menu's
// draft. Price creep (inventory phase 7b: components/recipes/CostAlerts.jsx,
// lazy) is a line across every tab when supplier price changes took dishes
// over their cost target and nobody has marked them seen; ?alerts=1 opens the
// list (Home's card links there).
// API: routes/menuMargins.js, routes/recipeLinks.js (a dish's steps), routes/costAlerts.js.

import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Download, Layers, Percent, Plus, UtensilsCrossed } from 'lucide-react'
import { useApi } from '@/lib/api'
import { saveFile } from '@/lib/officeApp'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'
import { Btn, Check, Drawer, EmptyPage, ErrorNote, Field, Note, PageHeader, Pick, Section, Segmented, Tabs, ViewOnly, btnCls } from '@/components/kit'
import { pounds, penceText, bandWord, CoverageBadge, BASES, Fold, Waiting } from '@/components/recipes/shared'
import { CostPct, FigureTable, GroupRow, cellCls } from '@/components/recipes/marginParts'
import { dishLine, explainSays, marginsSays, optionsLine, usesSays } from '@/components/recipes/marginWords'

// The Sold tab (inventory phase 5): what really sold, from usage from sales. Loaded on demand.
const SoldMargins = lazy(() => import('@/components/recipes/SoldMargins'))
// Engineering and scenarios (inventory phase 7a), each loaded on demand too.
const Engineering = lazy(() => import('@/components/recipes/Engineering'))
const Scenarios = lazy(() => import('@/components/recipes/Scenarios'))
// Price creep's line and list (inventory phase 7b).
const CostAlerts = lazy(() => import('@/components/recipes/CostAlerts'))
// The cost targets, and which menu sections are drinks (inventory.drink-cost).
const CostTargets = lazy(() => import('@/components/recipes/CostTargets'))
const TABS = [
  { key: 'margins', label: 'Margins' }, { key: 'sold', label: 'Sold' },
  { key: 'engineering', label: 'Engineering' }, { key: 'scenarios', label: 'Scenarios' },
]
const TAB_KEYS = TABS.map(t => t.key)

const SORTS = [
  { value: 'cost_pct', label: 'Highest cost % first' }, { value: 'gp', label: 'Most gross profit first' }, { value: 'name', label: 'By name' }, { value: 'section', label: 'As on the menu' },
]
const KIND_WORDS = { deal: 'Meal deal', goods: 'Goods', service: 'Service' }

/** On the page while it shows one venue's figures: the bar above then says which, and offers the choice. */
function AtOneVenue({ venueId, venues, onPick }) {
  const office = useOfficeVenue()
  usePageVenue(venues, { onPick })
  const known = !!office?.venues.some(v => v.id === venueId)
  useEffect(() => { if (known) office.setVenueId(venueId) }, [venueId, known]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}

function MenuMargins() {
  const perm = usePermission('costing')
  const { canManage } = perm
  const api = useApi()
  const leave = useLeaveQuestion()
  const office = useOfficeVenue()
  const [params, setParams] = useSearchParams()
  const set = useCallback(changes => setParams(p => {
    const next = new URLSearchParams(p)
    for (const [k, v] of Object.entries(changes)) { if (v) next.set(k, v); else next.delete(k) }
    return next
  }, { replace: true }), [setParams])
  const tab = TAB_KEYS.includes(params.get('tab')) ? params.get('tab') : 'margins'
  const targets = tab === 'margins' && params.get('targets') === '1'
  const [sort, setSort] = useState('cost_pct')
  const [withOptions, setWithOptions] = useState(false)
  const [open, setOpen] = useState(null)
  const [uses, setUses] = useState(false)   // which version of the menu and which prices: folded
  const [said, setSaid] = useState({})   // what each tab says it shows, for the header
  const tellSold = useCallback(t => setSaid(s => ({ ...s, sold: t })), [])
  const tellEngineering = useCallback(t => setSaid(s => ({ ...s, engineering: t })), [])
  const tellScenarios = useCallback(t => setSaid(s => ({ ...s, scenarios: t })), [])
  const choices = useQuery({ queryKey: ['menu-margins', 'choices'], queryFn: () => api.get('/menu-margins') })

  // What it is worked out for: the address's, else the first menu, the office's venue and the first order type.
  // A link to what sold, or to the price alerts, that names no venue is about every venue.
  const wide = tab === 'sold' || tab === 'engineering' || params.get('alerts') === '1'
  // The office's venue isn't known until its venues are in: guessed before that, the first venue became the office's.
  const waits = !wide && !params.get('venue') && !!office?.isLoading
  const c = waits ? undefined : choices.data?.choices
  const start = c && {
    menu: c.menus[0]?.id || '',
    venue: wide ? 'all' : (c.venues.find(v => v.id === office?.venueId) || c.venues[0])?.id || 'all',
    type: c.order_types[0]?.id || 'any',
  }
  const asked = k => params.get(k) || start?.[k] || ''
  const menuId = asked('menu')
  const venueId = asked('venue') === 'all' ? '' : asked('venue')
  const typeId = asked('type') === 'any' ? '' : asked('type')
  const streamId = params.get('stream') || ''
  const version = params.get('version') === 'draft' ? 'draft' : 'live'
  // inventory.margins-paid-basis: costs at standard (today's supplier prices), last paid or average paid.
  const basis = ['last', 'average'].includes(params.get('basis')) ? params.get('basis') : 'standard'
  // Into the address, so that a link to it opens the same view and another tab keeps the venue.
  const missing = start ? ['menu', 'venue', 'type'].filter(k => !params.get(k) && start[k]) : []
  useEffect(() => {
    if (missing.length) set(Object.fromEntries(missing.map(k => [k, start[k]])))
  }, [missing.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  const q = new URLSearchParams({
    ...(menuId ? { menu_id: menuId } : {}), ...(venueId ? { venue_id: venueId } : {}), ...(streamId ? { revenue_stream_id: streamId } : {}),
    ...(typeId ? { order_type_id: typeId } : {}), version, ...(basis !== 'standard' ? { basis } : {}),
  }).toString()
  const margins = useQuery({
    queryKey: ['menu-margins', q], queryFn: () => api.get('/menu-margins?' + q), enabled: !!c && !!menuId && tab === 'margins', placeholderData: prev => prev,
  })
  const data = margins.data
  const rows = useMemo(() => sortRows(data?.rows || [], sort), [data, sort])
  // ?dish= (a report's row) opens that dish's explanation once its menu's rows are in.
  const dishParam = params.get('dish')
  useEffect(() => {
    if (!dishParam || !data?.rows || margins.isPlaceholderData) return
    const r = data.rows.find(x => x.dish_id === dishParam)
    if (r) setOpen(r)
    set({ dish: '' })
  }, [dishParam, data, margins.isPlaceholderData, set])

  const venue = c?.venues.find(v => v.id === venueId)
  const onVenue = v => set({ venue: v || 'all', stream: '' })
  const onTab = t => leave(() => set({ tab: t === 'margins' ? '' : t, targets: '', scenario: '' }))
  const page = { venues: c?.venues || [], venueId, onVenue }
  const says = targets ? 'How much of a dish\'s price its ingredients should cost.' : tab === 'margins' ? (data ? marginsSays(data) : ' ') : said[tab] || ' '
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="margins-page">
      {/* Cost targets are every venue's, and a scenario picks its own. */}
      {c && venueId && !targets && !params.get('scenario') && <AtOneVenue venueId={venueId} venues={c.venues} onPick={onVenue} />}
      <PageHeader title={targets ? 'Cost targets' : 'Menu margins'} says={<span data-testid={tab === 'margins' && !targets ? 'margins-summary' : 'margins-says'}>{says}</span>}>
        <ViewOnly perm={perm} />
        {tab === 'margins' && !targets && c && <Btn onClick={() => set({ targets: '1' })} data-testid="margins-targets"><Percent className="w-4 h-4" />Cost targets</Btn>}
        {tab === 'margins' && !targets && data?.rows?.length > 0 && (
          <Btn onClick={() => downloadCsv(data, rows)} data-testid="margins-csv"><Download className="w-4 h-4" />Export CSV</Btn>
        )}
        {tab === 'scenarios' && canManage && !params.get('scenario') && (
          <Btn kind="main" onClick={() => set({ scenario: 'new' })} data-testid="scenario-new"><Plus className="w-4 h-4" />New scenario</Btn>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-6xl space-y-4">
          {!targets && <Tabs value={tab} tabs={TABS} onChange={onTab} label="Menu margins" testid="margins-tabs" />}
          {!targets && c && !params.get('scenario') && (
            <Suspense fallback={null}>
              <CostAlerts venueId={venueId} canManage={canManage} open={params.get('alerts') === '1'} alertId={params.get('alert') || ''}
                onOpen={() => set({ alerts: '1' })} onClose={() => set({ alerts: '', alert: '' })} />
            </Suspense>
          )}
          <ErrorNote error={choices.error} />
          {!c && !choices.error && <Waiting />}
          {c && (
            <Suspense fallback={<Waiting />}>
              {targets && <CostTargets settings={choices.data.settings} sections={data?.sections || []} dishes={data?.rows || []} canManage={canManage} onBack={() => leave(() => set({ targets: '' }))} />}
              {tab === 'sold' && <SoldMargins {...page} tell={tellSold} />}
              {tab === 'engineering' && <Engineering {...page} menus={c.menus} tell={tellEngineering} />}
              {tab === 'scenarios' && <Scenarios choices={c} start={{ menu_id: menuId, venue_id: venueId || null, revenue_stream_id: venue ? streamId || null : null, order_type_id: typeId || null }} canManage={canManage} tell={tellScenarios} />}
            </Suspense>
          )}
          {c && tab === 'margins' && !targets && (!c.menus.length ? (
            <EmptyPage icon={UtensilsCrossed} title="No menus yet" text="Make a menu first. Each dish on it then shows here with what it costs and what it makes.">
              <Link to="/menus" className={btnCls('main')}>Go to Menus</Link>
            </EmptyPage>
          ) : (
            <>
              <div className="flex flex-wrap items-end gap-3" data-testid="margins-choices">
                <Field label="Menu"><Pick value={menuId} label="Menu" className="max-w-[15rem]" onChange={v => set({ menu: v })} data-testid="margins-menu"
                  options={c.menus.map(m => ({ value: m.id, label: m.name + (m.live ? '' : ' (not live yet)') }))} /></Field>
                <Field label="Venue"><Pick value={venueId} label="Venue" className="max-w-[15rem]" onChange={onVenue} data-testid="margins-venue"
                  options={[{ value: '', label: 'Every venue, the group\'s prices' }, ...c.venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
                {venue?.streams?.length > 0 && (
                  <Field label="Revenue stream"><Pick value={streamId} label="Revenue stream" className="max-w-[12rem]" onChange={v => set({ stream: v })} data-testid="margins-stream"
                    options={[{ value: '', label: 'Any' }, ...venue.streams.map(s => ({ value: s.id, label: s.name }))]} /></Field>
                )}
                <Field label="Order type"><Pick value={typeId} label="Order type" className="max-w-[12rem]" onChange={v => set({ type: v || 'any' })} data-testid="margins-type"
                  options={[{ value: '', label: 'Any' }, ...c.order_types.map(t => ({ value: t.id, label: t.name }))]} /></Field>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                {data?.rows?.length > 0 && !data.message && <Pick value={sort} onChange={setSort} label="Sort by" options={SORTS} data-testid="margins-sort" />}
                {data?.rows?.some(r => r.options?.length > 0) && <Check checked={withOptions} onChange={setWithOptions} label="Show options with a price" testid="margins-options" />}
                <Btn kind="quiet" aria-expanded={uses} onClick={() => setUses(u => !u)} className="ml-auto font-normal text-muted-foreground" data-testid="margins-uses">
                  {usesSays({ version, basis })}{uses ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
                </Btn>
              </div>
              {uses && (
                <div className="rounded-xl bg-muted px-4 py-4 grid gap-4 sm:grid-cols-2">
                  <Field label="The menu" group hint="Live is what tills and online sell now. Draft is the menu as it is being edited.">
                    <Segmented value={version} label="Menu version" onChange={v => set({ version: v === 'live' ? '' : v })} options={[{ value: 'live', label: 'Live' }, { value: 'draft', label: 'Draft' }]} testid="margins-version" />
                  </Field>
                  <Field label="Costs at" group hint={BASES.find(b => b.key === basis)?.hint}>
                    <Segmented value={basis} label="Costs at" onChange={v => set({ basis: v === 'standard' ? '' : v })} options={BASES.map(b => ({ value: b.key, label: b.label }))} testid="margins-basis" />
                  </Field>
                </div>
              )}
              <ErrorNote error={margins.error} />
              {margins.isLoading && <Waiting />}
              {data?.rows?.length > 0 && !data.message && (
                <div className={cn(margins.isPlaceholderData && 'opacity-60')}>
                  <MarginTable rows={rows} uncosted={data.uncosted || []} withOptions={withOptions} onOpen={setOpen} />
                </div>
              )}
              {data && (
                <Fold id="margins-how" title="How this is worked out" says="From each dish's price, its VAT, its recipe and your supplier prices.">
                  <p className="text-sm">
                    A dish has one price on a menu. Its VAT changes with the venue, revenue stream and order type, and so can the recipe it uses (open the dish to see
                    which). The price less its VAT is what you keep; the ingredients come out of that, and what is left is gross profit. Cost % is the
                    ingredients as a share of the price before VAT.
                  </p>
                  <p className="text-sm">
                    A meal deal shows the least and the most its picks cost, and what the usual picks cost. It is judged on its most expensive ones.
                  </p>
                </Fold>
              )}
            </>
          ))}
        </div>
      </div>
      {open && <DishExplain row={open} q={{ venue_id: data?.scope?.venue_id, revenue_stream_id: data?.scope?.revenue_stream_id, order_type_id: data?.scope?.order_type_id, version }}
        where={data?.where} basis={basis} onClose={() => setOpen(null)} />}
    </div>
  )
}

export default inRole('costing', 'Menu margins', MenuMargins)

function sortRows(rows, sort) {
  const pct = r => (r.kind === 'deal' ? r.cost_pct_max : r.cost_pct)
  const gp = r => (r.kind === 'deal' ? r.gp_min_pence : r.gp_pence)
  const list = [...rows]
  const nulls = (a, b, f) => (f(a) == null) - (f(b) == null)
  if (sort === 'cost_pct') list.sort((a, b) => nulls(a, b, pct) || (pct(b) ?? 0) - (pct(a) ?? 0))
  else if (sort === 'gp') list.sort((a, b) => nulls(a, b, gp) || (gp(b) ?? 0) - (gp(a) ?? 0))
  else if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name))
  return list
}

const range = (a, b, f) => (a == null ? 'Not known' : a === b ? f(a) : f(a) + ' to ' + f(b))

const HEAD = [{ label: 'Dish' }, { label: 'Price', right: true }, { label: 'Before VAT', right: true }, { label: 'Cost', right: true }, { label: 'Gross profit', right: true }, { label: 'Cost %', right: true }]

/** Every dish, those that can be costed first; then the ones that can't, each with what to do. */
function MarginTable({ rows, uncosted, withOptions, onOpen }) {
  const fixes = new Map(uncosted.map(u => [u.dish_id, u]))
  const can = rows.filter(r => !fixes.has(r.dish_id)), cannot = rows.filter(r => fixes.has(r.dish_id))
  return (
    <FigureTable head={HEAD} testid="margins-table">
      <tbody>{can.map(r => <MarginRow key={r.dish_id} r={r} withOptions={withOptions} onOpen={onOpen} />)}</tbody>
      {cannot.length > 0 && (
        <tbody data-testid="margins-uncosted">
          <GroupRow cols={6} title={cannot.length + (cannot.length === 1 ? ' dish' : ' dishes')} says="can't be costed yet." />
          {cannot.map(r => <MarginRow key={r.dish_id} r={r} fix={fixes.get(r.dish_id)} withOptions={withOptions} onOpen={onOpen} />)}
        </tbody>
      )}
    </FigureTable>
  )
}

function MarginRow({ r, fix, withOptions, onOpen }) {
  const deal = r.kind === 'deal'
  const shown = withOptions ? r.options || [] : []
  const over = (r.options || []).some(o => o.band === 'over' || o.cost == null)
  return (
    <>
      <tr className="border-b hover:bg-muted/60 cursor-pointer" onClick={() => onOpen(r)} data-testid="margins-row" data-name={r.name} data-band={r.band || 'none'}>
        <td className="py-1 pr-2 align-top">
          {/* kit-ok: the whole row is one tap target; this is its way in for the keyboard */}
          <button type="button" className="text-left min-h-[48px] touch-manipulation" onClick={e => { e.stopPropagation(); onOpen(r) }}>
            <span className="block font-semibold">{r.name}{KIND_WORDS[r.kind] && <span className="font-normal text-muted-foreground">, {KIND_WORDS[r.kind].toLowerCase()}</span>}</span>
            <span className="block text-muted-foreground">{dishLine(r)}</span>
            {!withOptions && !fix && over && <span className="block text-amber-900">{optionsLine(r.options)}</span>}
          </button>
        </td>
        <td className={cellCls}>{r.price_pence != null ? (r.price_varies ? 'from ' : '') + penceText(r.price_pence) : 'No price'}</td>
        <td className={cellCls}>{penceText(r.net_pence)}<span className="block text-xs text-muted-foreground">{r.vat_rate}% VAT</span></td>
        {fix ? (
          <td colSpan={3} className="py-2 pl-4 align-top">
            <p>{fix.text ? fix.text + '. ' : ''}{fix.fix}</p>
            <Link to={'/recipes?tab=dishes&dish=' + r.dish_id} onClick={e => e.stopPropagation()} className="inline-flex items-center min-h-[48px] font-semibold underline touch-manipulation">{r.kind === 'deal' ? 'See its dishes' : 'Give it a recipe'}</Link>
          </td>
        ) : (
          <>
            <td className={cellCls}>
              {deal ? range(r.cost_min, r.cost_max, pounds) : r.cost != null ? pounds(r.cost) : r.coverage === 'not_needed' ? 'None' : 'Not known'}
              {deal && r.typical_cost != null && (
                <span className="block text-xs text-muted-foreground" data-testid="margins-deal-typical">usually {pounds(r.typical_cost)}</span>
              )}
              {r.coverage === 'partial' && <span className="block text-xs text-amber-800">partly costed</span>}
            </td>
            <td className={cellCls}>{deal ? range(r.gp_min_pence, r.gp_max_pence, penceText) : r.gp_pence != null ? penceText(r.gp_pence) : 'Not known'}</td>
            <td className={cn(cellCls, 'pr-0')}>
              {r.coverage === 'not_needed' ? 'None' : <CostPct pct={deal ? r.cost_pct_max : r.cost_pct} from={deal ? r.cost_pct_min : null} band={r.band} thresholds={r.thresholds} />}
            </td>
          </>
        )}
      </tr>
      {shown.map(o => (
        <tr key={o.key} className="border-b bg-muted/50" data-testid="margins-option">
          <td className="pl-6 pr-2 py-2 align-top"><span className="text-muted-foreground">{o.group}: </span>{o.label}{o.mode === 'base' ? '' : ' (extra)'}
            {o.gaps?.length > 0 && <span className="block text-amber-800">{o.gaps[0].text}</span>}</td>
          <td className={cellCls}>{(o.mode === 'extra' ? '+' : '') + penceText(o.price_pence)}</td>
          <td className={cellCls}>{penceText(o.net_pence)}</td>
          <td className={cellCls}>{o.cost != null ? pounds(o.cost) : 'Not known'}</td>
          <td className={cellCls}>{o.gp_pence != null ? penceText(o.gp_pence) : 'Not known'}</td>
          <td className={cn(cellCls, 'pr-0')}><CostPct pct={o.cost_pct} band={o.band} thresholds={r.thresholds} /></td>
        </tr>
      ))}
    </>
  )
}

/** One dish's explanation: what it costs and whether that is too much, which recipe and why, the cost steps, the price and VAT steps. */
function DishExplain({ row, q, where, basis, onClose }) {
  const api = useApi()
  const query = new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v))).toString()
  const { data, isLoading, error } = useQuery({ queryKey: ['menu-margins', 'dish', row.dish_id, query], queryFn: () => api.get('/recipe-links/dishes/' + row.dish_id + '/cost?' + query) })
  const m = data?.margin
  return (
    <Drawer title={row.name} subtitle={where} onClose={onClose} dirty={false}
      footer={<Link to={'/recipes?tab=dishes&dish=' + row.dish_id} className={btnCls('plain')} data-testid="explain-matrix"><Layers className="w-4 h-4" />Its recipes by venue and order type</Link>}>
      {isLoading ? <Waiting /> : error ? <ErrorNote error={error} /> : (
        <div className="space-y-4" data-testid="margins-explain">
          <p className="text-base font-semibold">{explainSays(row)}</p>
          {/* The steps are always at today's supplier prices: the API works them out at no other. */}
          {basis !== 'standard' && <Note testid="explain-basis">That is at the {basis === 'last' ? 'last' : 'average'} price paid. The steps below are at today&apos;s supplier prices, so they can come to something else.</Note>}
          {data.gaps?.length > 0 && (
            <Section title="What to put right">
              <ul className="space-y-2">
                {data.gaps.map((g, i) => <li key={i} className="text-sm"><p className="font-semibold">{g.text}</p><p>{g.fix}</p></li>)}
              </ul>
            </Section>
          )}
          <Section title="Which recipe" actions={data.coverage !== 'not_needed' && data.kind !== 'deal' && <CoverageBadge coverage={data.coverage} />}>
            {data.recipe ? (
              <p className="text-sm"><strong>{data.recipe.name}</strong>{Number(data.portions) !== 1 ? ' x ' + data.portions : ''}, because it is the one set for <strong>{data.why}</strong>, the closest to here.</p>
            ) : <p className="text-sm">{data.kind === 'deal' ? 'A meal deal: the dishes picked in it, each with its own recipe.' : data.kind === 'service' ? 'A service: no recipe.' : 'No recipe is linked.'}</p>}
          </Section>
          {data.steps?.length > 0 && <Steps title="What it costs" rows={data.steps.map(s => ({ label: s.label, text: s.text, amount: s.amount != null ? pounds(s.amount) : null }))} />}
          {data.recipe_explanation?.rows?.length > 0 && <Steps title={'Inside ' + data.recipe.name + ', one recipe'} rows={data.recipe_explanation.rows.map(r => ({ label: r.label, text: r.steps.join('; '), amount: r.amount != null ? pounds(r.amount) : null }))} />}
          {m?.steps && <Steps title="Price, VAT and margin" rows={m.steps.map(s => ({ label: s.label, text: s.text, amount: s.amount_pence != null ? penceText(s.amount_pence) : null }))} />}
        </div>
      )}
    </Drawer>
  )
}

function Steps({ title, rows }) {
  return (
    <Section title={title}>
      <ol className="rounded-xl bg-background divide-y text-sm">
        {rows.map((r, i) => (
          <li key={i} className="px-4 py-2">
            <div className="flex items-baseline gap-2"><span className="font-semibold flex-1">{r.label}</span>{r.amount && <span className="tabular-nums font-semibold">{r.amount}</span>}</div>
            {r.text && <p className="text-muted-foreground">{r.text}</p>}
          </li>
        ))}
      </ol>
    </Section>
  )
}

/** The rows as a CSV file, as the page shows them (the options under their dish). */
function downloadCsv(data, rows) {
  const cell = v => (v == null ? '' : /[",\n]/.test(String(v)) ? '"' + String(v).replace(/"/g, '""') + '"' : String(v))
  const money = p => (p == null ? '' : (p / 100).toFixed(2))
  const head = ['Dish', 'Option', 'Section', 'Kind', 'Recipe', 'Why', 'Price', 'VAT %', 'Net', 'Cost', 'Cost (lowest)', 'Cost (highest)', 'GP', 'Cost %', 'Cost % (highest)', 'Band', 'Costed']
  const out = [head]
  for (const r of rows) {
    out.push([r.name, '', r.section, KIND_WORDS[r.kind] || 'Dish', r.recipe?.name || '', r.why || '', money(r.price_pence), r.vat_rate, money(r.net_pence),
      r.cost != null ? Number(r.cost).toFixed(2) : '', r.cost_min != null ? Number(r.cost_min).toFixed(2) : '', r.cost_max != null ? Number(r.cost_max).toFixed(2) : '',
      money(r.gp_pence ?? r.gp_min_pence), r.cost_pct ?? r.cost_pct_min ?? '', r.cost_pct_max ?? '', bandWord(r.band), r.coverage])
    for (const o of r.options || []) {
      out.push([r.name, o.group + ': ' + o.label, r.section, 'Option', '', '', money(o.price_pence), r.vat_rate, money(o.net_pence),
        o.cost != null ? Number(o.cost).toFixed(2) : '', '', '', money(o.gp_pence), o.cost_pct ?? '', '', bandWord(o.band), o.gaps?.length ? 'partial' : 'full'])
    }
  }
  const blob = new Blob([out.map(r => r.map(cell).join(',')).join('\n') + '\n'], { type: 'text/csv;charset=utf-8' })
  // A browser's download, or the Office app's share sheet (lib/officeApp.jsx).
  saveFile(blob, 'menu-margins-' + String(data.menu?.name || 'menu').toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.csv').catch(() => {})
}
