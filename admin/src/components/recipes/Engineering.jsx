// src/components/recipes/Engineering.jsx
//
// Menu margins' Engineering tab (inventory phase 7a, docs/INVENTORY.md 8.2):
// each menu section's dishes as Kasavana and Smith classify them from what
// really sold over some days (usage from sales, dish_cost_days): a star sells
// well and earns at least the section's average gross profit per unit; a
// plough-horse sells well and earns less; a puzzle earns more but sells
// little; a dog does neither. Popular means at least 70% of an equal share of
// the section's units. Pounds of margin lead (GP per unit, total GP), cost %
// beside. Worked out by engineer() in shared/engineering.js on the server
// (GET /api/menu-margins/engineering); the page shows it.
//
// At the top the four kinds, how many of each and what to do with them. Then a
// section at a time: each dish with what to do with it, in a sentence, and
// beside them the four boxes, an SVG: share of units across, GP per unit up,
// the lines at the popularity share and the average GP per unit. Tapping a
// dish (in the picture or the list) opens all its figures. GP, net, cost % and
// the classes are the till's figures: without till reports view the server
// leaves them out (sees_sales false) and the tab shows units, shares and
// popularity only. The sentences are marginWords.js. The days start as the
// server's own (the last 28 up to yesterday).
//
//   Engineering({ venues, menus, venueId, onVenue, tell })   the venue is the
//   page's; tell(words) puts the tab's sentence in the page's header.

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ChevronRight, Star, Tractor, Puzzle, Dog, CircleDashed, Receipt } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Drawer, EmptyPage, ErrorNote, Field, Pick, Section, btnCls } from '@/components/kit'
import { Fold, Waiting, penceText, pctText, rowCls } from '@/components/recipes/shared'
import { CLASSES, CLASS_KEYS, NOT_COSTED, UNSOLD, averageText } from '@shared/engineering.js'
import { DayRange, useTell } from './marginParts'
import { KINDS_OF_DISH, dishDoes, engineeringSays, qtyWords, sectionLines } from './marginWords'

const ICONS = { star: Star, plough_horse: Tractor, puzzle: Puzzle, dog: Dog }
const LOOK = {
  star: 'bg-emerald-100 text-emerald-800',
  plough_horse: 'bg-amber-100 text-amber-900',
  puzzle: 'bg-sky-100 text-sky-900',
  dog: 'bg-stone-200 text-stone-800',
}

/** A class as a badge with its icon and its name (never colour alone). */
export function ClassBadge({ cls, className }) {
  const Icon = ICONS[cls] || CircleDashed
  // inventory.engineering-more: a dish on the menu that sold nothing in the days looked at.
  const words = CLASSES[cls]?.label || (cls === 'unsold' ? UNSOLD.label : 'Not costed')
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap', LOOK[cls] || 'bg-muted text-muted-foreground', className)}
      data-testid="eng-class" data-class={cls || 'none'}>
      <Icon className="w-3.5 h-3.5" aria-hidden="true" />{words}
    </span>
  )
}

export default function Engineering({ venues = [], menus = [], venueId = '', onVenue, tell }) {
  const api = useApi()
  const [menuId, setMenuId] = useState('')
  const [range, setRange] = useState(null)   // the days picked; none: the last 28, the server's
  const [quick, setQuick] = useState('last-28')
  const [sectionId, setSectionId] = useState('')
  const [open, setOpen] = useState(null)
  const [today] = useState(() => format(new Date(), 'yyyy-MM-dd'))
  const q = new URLSearchParams({ ...(venueId ? { venue_id: venueId } : {}), ...(menuId ? { menu_id: menuId } : {}), ...(range || {}) }).toString()
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['menu-margins', 'engineering', q], queryFn: () => api.get('/menu-margins/engineering' + (q ? '?' + q : '')), placeholderData: prev => prev,
  })
  useTell(tell, data && !isPlaceholderData ? engineeringSays(data, venues.find(v => v.id === venueId)?.name) : ' ')
  const days = range || (data ? { from: data.from, to: data.to } : null)
  const sections = data?.sections || []
  const section = sections.find(s => s.section_id === sectionId) || sections[0] || null
  const sales = !!data?.sees_sales
  const t = data?.total
  return (
    <div className="space-y-4" data-testid="margins-engineering">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Venue"><Pick value={venueId} label="Venue" className="max-w-[14rem]" onChange={onVenue} data-testid="eng-venue"
          options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
        <Field label="Menu"><Pick value={menuId} label="Menu" className="max-w-[14rem]" onChange={v => { setMenuId(v); setSectionId('') }} data-testid="eng-menu"
          options={[{ value: '', label: 'Every menu' }, ...menus.map(m => ({ value: m.id, label: m.name }))]} /></Field>
        <Field label="Days" group>
          <DayRange days={days} picked={quick} testid="eng-days" onChange={(d, k) => { setRange(d); setQuick(k) }}
            quick={[{ key: 'last-28', label: 'Last 28 days', days: null }, { key: 'month', label: 'This month', days: { from: today.slice(0, 8) + '01', to: today } }]} />
        </Field>
      </div>
      <ErrorNote error={error} />
      {isLoading && <Waiting />}
      {data && !sections.length && (
        <EmptyPage icon={Receipt} title="Nothing sold on these days" text={'No sales were worked out for them' + (venueId ? ' at this venue' : '') + (menuId ? ' on this menu' : '') + ' yet. Try other days.'} />
      )}
      {data && sections.length > 0 && (
        <div className={cn('space-y-4', isPlaceholderData && 'opacity-60')} data-testid="eng-total">
          {sales ? (
            <ul className="grid gap-3 grid-cols-2 min-[900px]:grid-cols-4" data-testid="eng-suggestions">
              {CLASS_KEYS.map(k => {
                const Icon = ICONS[k]
                return (
                  <li key={k} className="rounded-xl bg-muted px-4 py-3">
                    <p className="flex items-center gap-2 text-base font-extrabold"><Icon className="w-5 h-5" aria-hidden="true" /><span className="tabular-nums">{t.classes?.[k] ?? 0}</span> {t.classes?.[k] === 1 ? CLASSES[k].label : KINDS_OF_DISH[k].many}</p>
                    <p className="text-sm text-muted-foreground">{KINDS_OF_DISH[k].is}</p>
                    <p className="text-sm font-semibold">{KINDS_OF_DISH[k].todo}</p>
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-sm">What each dish earns comes from what the till took. It needs the till reports in your role as well, so only what sold and how popular each dish is show here.</p>
          )}
          <Section title={sectionName(section)} hint={sectionLines(section, sales)}
            actions={sections.length > 1 && <Pick value={section.section_id || ''} label="Section" className="max-w-[16rem]" onChange={setSectionId} data-testid="eng-section" options={sections.map(s => ({ value: s.section_id, label: sectionName(s) }))} />}>
            <div className={cn('grid gap-4 items-start', sales && 'min-[900px]:grid-cols-2')}>
              <ul className="rounded-xl bg-background divide-y overflow-hidden" data-testid="eng-table">
                {section.dishes.map(d => <DishRow key={d.dish_id} d={d} sales={sales} onOpen={() => setOpen({ dish: d, section })} />)}
              </ul>
              {sales && <FourBoxes section={section} onOpen={setOpen} />}
            </div>
          </Section>
        </div>
      )}
      {data && (
        <Fold id="engineering-how" title="How this is worked out" says={data.worked_out_at ? 'From what the till sold, worked out ' + new Date(data.worked_out_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'From what the till sold.'}>
          <p className="text-sm">
            Dishes are compared inside their own section. A dish is popular when its share of what the section sells is at least 70% of an equal
            share. It earns well when its gross profit each is at least the section&apos;s average for one sold.
          </p>
          <p className="text-sm">
            A meal deal rung up as a deal is one dish of its own section, counted by deals sold: the dishes picked in it add nothing to their sections.
            What sold but couldn&apos;t be costed counts as popular but is left out of gross profit.
          </p>
          {data.auto_deals?.length > 0 && (
            <p className="text-sm" data-testid="eng-auto-deals">
              Automatic meal deals ({data.auto_deals.map(d => d.name + (menuId ? '' : ' on ' + d.menu)).join(', ')}): when the till, a kiosk or online
              ordering finds one among dishes rung up one by one, it is a discount over those dishes. They count in their own sections, each at what it
              took after the deal&apos;s saving, and the deal itself has none sold for them. Only a deal rung up from its own button counts as a deal.
            </p>
          )}
          {data.left_out?.units > 0 && (
            <p className="text-sm" data-testid="eng-left-out">
              Not in any of this: {qtyWords(data.left_out.units)} sold of {data.left_out.dishes} {data.left_out.dishes === 1 ? 'thing' : 'things'} that {data.left_out.dishes === 1 ? 'is' : 'are'} no dish of a section
              (open items typed in on the till, services, and dishes no longer on a menu).
            </p>
          )}
        </Fold>
      )}
      {open && <DishDrawer dish={open.dish} section={open.section} sales={sales} venueId={venueId} onClose={() => setOpen(null)} />}
    </div>
  )
}

const sectionName = s => (s.section || 'A section') + (s.menu ? ' (' + s.menu + ')' : '')

/** A dish: what it is, what to do with it, how many sold and what each makes. The rest is a tap away. */
function DishRow({ d, sales, onOpen }) {
  const left = [d.uncosted_units > 0 ? qtyWords(d.uncosted_units) + ' of them not costed' : null, d.typical_units > 0 ? qtyWords(d.typical_units) + ' at the usual meal deal picks' : null].filter(Boolean).join(', ')
  return (
    <li>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" className={cn(rowCls, 'items-start py-3')} onClick={onOpen} data-testid="eng-row" data-name={d.name} data-class={d.class || 'none'}>
        <span className="flex-1 min-w-0">
          <span className="flex flex-wrap items-center gap-2"><span className="font-semibold">{d.name}</span>{sales && <ClassBadge cls={d.class} />}</span>
          <span className="block text-sm">{dishDoes(d, sales)}</span>
          {d.units > 0 && (
            <span className="block text-sm text-muted-foreground tabular-nums">
              {qtyWords(d.units)} sold{sales && d.gp_per_unit_pence != null ? ', ' + penceText(Math.round(d.gp_per_unit_pence)) + ' gross profit each' : ', ' + pctText(d.share_pct) + ' of the section'}{left ? ', ' + left : ''}
            </span>
          )}
        </span>
        <ChevronRight className="w-4 h-4 mt-1 text-muted-foreground shrink-0" />
      </button>
    </li>
  )
}

// ── The four boxes ───────────────────────────────────────────

// The chart's own colours, light and dark (the admin has no dark theme yet; the OS setting picks).
const CHART_STYLE = `
.eng-chart { --eng-surface: #ffffff; --eng-ink: #191919; --eng-ink-2: #5c5c5c; --eng-grid: #e3e3e3; --eng-rule: #8a8a8a; --eng-point: #257de0; --eng-tint: rgba(37,125,224,0.06); }
@media (prefers-color-scheme: dark) {
  :root:where(:not([data-theme="light"])) .eng-chart { --eng-surface: #191919; --eng-ink: #efefef; --eng-ink-2: #9c9c9c; --eng-grid: #333333; --eng-rule: #7a7a7a; --eng-point: #338ced; --eng-tint: rgba(51,140,237,0.10); }
}
:root[data-theme="dark"] .eng-chart { --eng-surface: #191919; --eng-ink: #efefef; --eng-ink-2: #9c9c9c; --eng-grid: #333333; --eng-rule: #7a7a7a; --eng-point: #338ced; --eng-tint: rgba(51,140,237,0.10); }
`

// Drawn at about the size it is shown (half the page), so that its words stay 13 px.
const W = 430, H = 400
const PAD = { l: 62, r: 14, t: 14, b: 58 }

/** Round a top value up to a tidy step for the axis. */
function niceMax(v) {
  if (!(v > 0)) return 1
  const p = Math.pow(10, Math.floor(Math.log10(v)))
  const f = v / p
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p
}

const short = name => (name.length > 22 ? name.slice(0, 20) + '...' : name)

/** Which dots have their name beside them: each where it covers no dot and no name already there. Map id -> { x, anchor }. */
function placeNames(dots) {
  const taken = []
  const out = new Map()
  const free = (l, r, y, own) => !taken.some(t => l < t.r && r > t.l && Math.abs(y - t.y) < 15) && !dots.some(d => d.id !== own && d.x + 8 > l && d.x - 8 < r && Math.abs(d.y - y) < 14)
  for (const d of dots) {
    const w = d.name.length * 7
    const right = { x: d.x + 11, anchor: 'start', l: d.x + 11, r: d.x + 11 + w }, left = { x: d.x - 11, anchor: 'end', l: d.x - 11 - w, r: d.x - 11 }
    const at = [right, left].find(o => o.l > PAD.l && o.r < W && free(o.l, o.r, d.y, d.id))
    if (!at) continue
    taken.push({ l: at.l, r: at.r, y: d.y })
    out.set(d.id, at)
  }
  return out
}

export function FourBoxes({ section, onOpen }) {
  const pts = useMemo(() => (section?.dishes || []).filter(d => d.gp_per_unit_pence != null), [section])
  if (!section) return null
  const notPlotted = section.dishes.filter(d => d.gp_per_unit_pence == null)
  // A share is never over 100%.
  const xMax = Math.min(100, niceMax(Math.max(section.popular_pct * 2, ...pts.map(d => d.share_pct)) * 1.05))
  const gps = pts.map(d => d.gp_per_unit_pence)
  const yLo = Math.min(0, ...gps)
  const yHi = niceMax(Math.max(section.avg_gp_per_unit_pence ?? 0, ...gps, 1) * 1.1)
  const yMin = yLo < 0 ? -niceMax(-yLo * 1.1) : 0
  const iw = W - PAD.l - PAD.r, ih = H - PAD.t - PAD.b
  const X = v => PAD.l + (v / xMax) * iw
  const Y = v => PAD.t + ih - ((v - yMin) / (yHi - yMin)) * ih
  const lineX = X(section.popular_pct)
  // No costed unit in the section: no average to draw (never a line at £0.00).
  const avgKnown = section.avg_gp_per_unit_pence != null
  const lineY = avgKnown ? Y(section.avg_gp_per_unit_pence) : null
  const ticksX = [0, xMax / 4, xMax / 2, (3 * xMax) / 4, xMax]
  const ticksY = [yMin, yMin + (yHi - yMin) / 4, yMin + (yHi - yMin) / 2, yMin + (3 * (yHi - yMin)) / 4, yHi]
  const corner = (x, yy, anchor, text) => <text x={x} y={yy} textAnchor={anchor} fontSize="13" fontWeight="700" fill="var(--eng-ink-2)">{text}</text>
  const named = placeNames(pts.map(d => ({ id: d.dish_id, name: short(d.name), x: X(d.share_pct), y: Y(d.gp_per_unit_pence) })))
  return (
    <div className="eng-chart rounded-xl bg-background p-2" data-testid="eng-chart">
      <style>{CHART_STYLE}</style>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto select-none" role="img"
        aria-label={'Four boxes for ' + sectionName(section) + ': share of what sold across, gross profit each up'}>
        <rect x="0" y="0" width={W} height={H} fill="var(--eng-surface)" />
        {/* The stars' box, faintly tinted: popular and profitable. */}
        {avgKnown && <rect x={lineX} y={PAD.t} width={Math.max(0, W - PAD.r - lineX)} height={Math.max(0, lineY - PAD.t)} fill="var(--eng-tint)" />}
        {ticksY.map((v, i) => (
          <g key={'y' + i}>
            <line x1={PAD.l} x2={W - PAD.r} y1={Y(v)} y2={Y(v)} stroke="var(--eng-grid)" strokeWidth="1" />
            <text x={PAD.l - 8} y={Y(v) + 4} textAnchor="end" fontSize="13" fill="var(--eng-ink-2)">{penceText(Math.round(v))}</text>
          </g>
        ))}
        {ticksX.map((v, i) => (
          <text key={'x' + i} x={X(v)} y={H - PAD.b + 18} textAnchor={i === ticksX.length - 1 ? 'end' : 'middle'} fontSize="13" fill="var(--eng-ink-2)">{Math.round(v * 10) / 10}%</text>
        ))}
        <line x1={PAD.l} x2={W - PAD.r} y1={PAD.t + ih} y2={PAD.t + ih} stroke="var(--eng-rule)" strokeWidth="1" />
        <line x1={lineX} x2={lineX} y1={PAD.t} y2={PAD.t + ih} stroke="var(--eng-rule)" strokeWidth="1.5" strokeDasharray="5 4" />
        {avgKnown && <line x1={PAD.l} x2={W - PAD.r} y1={lineY} y2={lineY} stroke="var(--eng-rule)" strokeWidth="1.5" strokeDasharray="5 4" />}
        {corner(W - PAD.r - 6, PAD.t + 16, 'end', 'Stars')}
        {corner(PAD.l + 6, PAD.t + 16, 'start', 'Puzzles')}
        {corner(W - PAD.r - 6, PAD.t + ih - 8, 'end', 'Plough-horses')}
        {corner(PAD.l + 6, PAD.t + ih - 8, 'start', 'Dogs')}
        <text x={PAD.l + iw / 2} y={H - 12} textAnchor="middle" fontSize="13" fill="var(--eng-ink-2)">Share of what sold (popular from {pctText(section.popular_pct)})</text>
        <text transform={`translate(14 ${PAD.t + ih / 2}) rotate(-90)`} textAnchor="middle" fontSize="13" fill="var(--eng-ink-2)">Gross profit each (average {averageText(section, penceText)})</text>
        {pts.map(d => {
          const cx = X(d.share_pct), cy = Y(d.gp_per_unit_pence)
          const words = named.get(d.dish_id)
          const open = () => onOpen({ dish: d, section })
          return (
            <g key={d.dish_id} role="button" tabIndex={0} aria-label={d.name + ': ' + (CLASSES[d.class]?.label || 'not costed')}
              onClick={open} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open() } }}
              className="cursor-pointer" data-testid="eng-point" data-name={d.name} data-class={d.class || 'none'}>
              <title>{d.name}: {pctText(d.share_pct)} of what sold, {penceText(Math.round(d.gp_per_unit_pence))} gross profit each</title>
              {/* A tap target bigger than the mark (48 px on a tablet). */}
              <circle cx={cx} cy={cy} r="22" fill="transparent" />
              <circle cx={cx} cy={cy} r="7" fill="var(--eng-point)" stroke="var(--eng-surface)" strokeWidth="2" />
              {words && <text x={words.x} y={cy + 4} textAnchor={words.anchor} fontSize="13" fill="var(--eng-ink)" stroke="var(--eng-surface)" strokeWidth="4" paintOrder="stroke">{short(d.name)}</text>}
            </g>
          )
        })}
      </svg>
      {notPlotted.length > 0 && (
        <p className="text-sm text-muted-foreground px-2 pb-1">Not in the picture: {notPlotted.map(d => d.name).join(', ')}. {notPlotted.length === 1 ? 'It has' : 'They have'} no gross profit to show.</p>
      )}
    </div>
  )
}

function DishDrawer({ dish, section, sales, venueId, onClose }) {
  const words = dish.class === 'unsold' ? UNSOLD : CLASSES[dish.class]
  const fact = (name, value) => <div className="flex items-baseline gap-3 px-4 py-2"><dt className="flex-1">{name}</dt><dd className="font-semibold tabular-nums text-right">{value}</dd></div>
  const money = p => (p == null ? 'Not known' : penceText(p))
  return (
    <Drawer title={dish.name} subtitle={sectionName(section)} onClose={onClose} dirty={false}
      footer={(
        <>
          <Link to={'/menu-margins?venue=' + (venueId || 'all') + (section.menu_id ? '&menu=' + section.menu_id : '') + '&dish=' + dish.dish_id} className={btnCls('plain')} data-testid="eng-open-margin">Its margin now</Link>
          <Link to={'/recipes?tab=dishes&dish=' + dish.dish_id} className={btnCls('plain')}>Its recipe</Link>
        </>
      )}>
      <div className="space-y-4" data-testid="eng-drawer">
        <Section title="What to do with it" actions={sales && <ClassBadge cls={dish.class} />}>
          {sales ? (
            <>
              <p className="text-sm">{words ? words.hint : NOT_COSTED}</p>
              {words && <p className="text-sm font-semibold">{words.suggestion}</p>}
            </>
          ) : <p className="text-sm">{dish.popular ? 'Popular' : 'Not popular'} in its section. What it earns comes from what the till took, which needs the till reports in your role.</p>}
        </Section>
        <Section title="Its figures">
          <dl className="rounded-xl bg-background divide-y text-sm">
            {fact('Sold', qtyWords(dish.units))}
            {fact('Share of its section (popular from ' + pctText(section.popular_pct) + ')', pctText(dish.share_pct))}
            {sales && fact('Gross profit each (the average is ' + averageText(section, penceText) + ')', dish.gp_per_unit_pence == null ? 'Not known' : penceText(Math.round(dish.gp_per_unit_pence)))}
            {sales && fact('Gross profit in all', money(dish.gp_pence))}
            {sales && fact('Taken before VAT', money(dish.net_pence))}
            {fact('Ingredients, by its recipe', money(dish.cost_pence))}
            {sales && fact('Cost %', dish.cost_pct == null ? 'Not known' : pctText(dish.cost_pct))}
            {dish.uncosted_units > 0 && fact('Sold but not costed, so left out of gross profit', qtyWords(dish.uncosted_units))}
          </dl>
        </Section>
      </div>
    </Drawer>
  )
}
