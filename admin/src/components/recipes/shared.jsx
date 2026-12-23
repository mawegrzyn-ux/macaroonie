// src/components/recipes/shared.jsx
//
// What the Recipes page's parts share (inventory phase 1): money and units in
// words, the coverage badge, the editor's pickers and the save body, and how
// a view of the page is drawn (Frame, Fold). The costs themselves come from
// the API (shared/costing.js on the server); the page never works a cost out
// (rule 12). The page's sentences are recipeWords.js.

import { createContext, useContext, useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useVenues } from '@/components/staff/shared'
import { Btn, Chip, PageHeader, Pick, inputCls } from '@/components/kit'
import { COVERAGE, BASES, perWord, pounds } from '@shared/costing.js'
import { madeText, makesText, unitLabel } from './recipeWords'

// pounds(): £0.26, £12.50; below a penny to four places (shared/costing.js, rule 12).
export { COVERAGE, BASES, pounds }

export { madeText, makesText, unitLabel }

/** "a portion", "a litre", "each" (perWord() in shared/costing.js). */
export const perLabel = unit => (unit ? perWord(unit) : '')

const COVERAGE_TONE = { full: 'done', partial: 'due', none: 'plain' }

export function CoverageBadge({ coverage, className }) {
  return (
    <span className={cn('inline-flex', className)} data-coverage={coverage}>
      <Chip tone={COVERAGE_TONE[coverage] || 'plain'}>{COVERAGE[coverage] || COVERAGE.none}</Chip>
    </span>
  )
}

export function KindBadge({ kind }) {
  return <Chip tone={kind === 'prep' ? 'info' : 'plain'}>{kind === 'prep' ? 'Prep' : 'Dish'}</Chip>
}

// ── How a view of the Recipes page is drawn ───────────────────

/**
 * One view of the page: its name, its sentence, its tools, then what it holds.
 * `foot` stays on screen under it (the reader's Add).
 */
export function Frame({ title, says, tools, foot, wide = false, testid, children }) {
  return (
    <div className="h-full flex flex-col overflow-hidden" data-testid="recipes-page">
      <PageHeader title={title} says={says || ' '}>{tools}</PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className={cn('space-y-4', wide ? 'max-w-6xl' : 'max-w-4xl')} data-testid={testid}>{children}</div>
      </div>
      {foot && <div className="shrink-0 border-t bg-background px-4 sm:px-6 py-3">{foot}</div>}
    </div>
  )
}

export const Waiting = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />

export const HeadContext = createContext(null)
/**
 * For a part drawn inside the page's own header (Dishes, Options, Allergens,
 * a dish's or an option's page): what the header says while it is on screen.
 * title is words; says a sentence. Either may be left out.
 */
export function usePageHead({ title = null, says = null }) {
  const set = useContext(HeadContext)
  useEffect(() => {
    if (!set) return undefined
    set({ title, says })
    return () => set({})
  }, [set, title, says])
}

const opened = new Set()
/**
 * Something rarely needed: its name and what it holds or is set to, folded
 * until tapped. Open once, it stays open on the next recipe for as long as
 * the page is. `alert` is said on it while it is closed (not saved yet).
 */
export function Fold({ id, title, says, alert, onOpen, testid, className, children }) {
  const [open, setOpen] = useState(() => opened.has(id))
  const toggle = () => { if (open) opened.delete(id); else { opened.add(id); onOpen?.() } setOpen(!open) }
  return (
    <section className={cn('rounded-xl bg-muted', className)} data-testid={testid}>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" aria-expanded={open} onClick={toggle} data-testid={testid && testid + '-open'}
        className="w-full flex items-center gap-2 px-4 py-2 min-h-[56px] text-left rounded-xl touch-manipulation hover:bg-accent">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {!open && alert && <span className="block text-sm text-amber-800">{alert}</span>}
          {!open && !alert && says && <span className="block text-sm text-muted-foreground break-words">{says}</span>}
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </button>
      {open && <div className="px-4 pb-4 pt-1 space-y-4">{children}</div>}
    </section>
  )
}

/** A row of a list that opens something, the whole of it to tap: drawn inside a list with divide-y. */
export const rowCls = 'w-full text-left px-4 py-2 min-h-[56px] flex items-center gap-3 bg-background hover:bg-muted touch-manipulation disabled:hover:bg-background'

/** Items (names and units, no prices) and prep recipes for the line pickers. */
export function usePickers() {
  const api = useApi()
  return useQuery({ queryKey: ['recipe-pickers'], queryFn: () => api.get('/recipes/pickers'), staleTime: 30_000 })
}

// The three parts of the editor, each saved with its own button. A save
// sends the whole recipe (rule 13): this part's draft and the rest as stored.
export const detailsOf = r => ({
  name: r.name, kind: r.kind, category: r.category || '', code: r.code || '', status: r.status,
  yield_qty: r.yield_qty, yield_unit: r.yield_unit || '', portions: r.portions, loss_pct: r.loss_pct ?? 0,
  shelf_life_hours: r.shelf_life_hours, variant_of: r.variant_of || '', notes: r.notes || '', is_active: r.is_active,
})
let keySeq = 0
export const lineKey = () => 'l' + (++keySeq)
export const linesOf = r => (r.lines || []).map(l => ({
  key: lineKey(), item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null, qty: l.qty, unit: l.unit,
  yield_pct: l.yield_pct ?? null, note: l.note || '',
}))
export const methodOf = r => ({ method: r.method || '', photo_url: r.photo_url || null })

const blank = v => (v === '' || v === undefined ? null : v)
const lineOut = l => ({
  item_id: l.item_id || null, sub_recipe_id: l.sub_recipe_id || null, qty: Number(l.qty), unit: l.unit,
  yield_pct: l.yield_pct == null || l.yield_pct === '' ? null : Number(l.yield_pct), note: blank((l.note || '').trim()),
})

/** The whole recipe as PUT wants it: every field, the stored ones with `parts` over them. */
export function saveBody(server, parts = {}) {
  const d = { ...detailsOf(server), ...(parts.details || {}) }
  const m = { ...methodOf(server), ...(parts.method || {}) }
  const lines = parts.lines || linesOf(server)
  return {
    name: d.name.trim(), kind: d.kind, category: blank(d.category.trim()), code: blank(d.code.trim()), status: d.status,
    yield_qty: d.kind === 'prep' ? blank(d.yield_qty) : null,
    yield_unit: d.kind === 'prep' ? blank(d.yield_unit) : null,
    portions: d.kind === 'dish' ? blank(d.portions) : null,
    loss_pct: d.kind === 'prep' ? Number(d.loss_pct || 0) : 0,
    shelf_life_hours: blank(d.shelf_life_hours), variant_of: blank(d.variant_of), notes: blank(d.notes.trim()), is_active: d.is_active,
    method: blank(m.method.trim()), photo_url: m.photo_url || null,
    lines: lines.map(lineOut),
  }
}

export const sameLines = (a, b) => JSON.stringify(a.map(lineOut)) === JSON.stringify(b.map(lineOut))
export const sameObj = (a, b) => JSON.stringify(a) === JSON.stringify(b)

// ── Phase 2: links, options, margins ───────────────────────────

/** Pence as pounds: £12.50 (sales are in pence; costs come back in pounds). */
export const penceText = p => (p == null ? '' : (p < 0 ? '-£' : '£') + (Math.abs(p) / 100).toFixed(2))
export const pctText = p => (p == null ? '' : Number(p).toFixed(1) + '%')

const BAND_WORDS = { good: 'On target', watch: 'Over target', over: 'Over the limit' }
export const bandWord = band => BAND_WORDS[band] || ''

/**
 * A search box over a list, each match a 48 px row to tap (design rule 1):
 * items, recipes, dishes. options: [{ id, name, hint }]; value: the id picked.
 */
export function SearchPick({ options, value, onChange, placeholder = 'Search', testid, max = 8, disabled }) {
  const [q, setQ] = useState('')
  const picked = options.find(o => o.id === value)
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean)
  const hits = words.length ? options.filter(o => words.every(w => (o.name + ' ' + (o.hint || '')).toLowerCase().includes(w))).slice(0, max) : []
  return (
    <div className="space-y-1" data-testid={testid}>
      {picked && (
        <div className="flex items-center gap-2 rounded-lg border bg-muted/40 pl-3 min-h-[48px]">
          <span className="flex-1 text-sm font-medium">{picked.name}</span>
          {!disabled && <Btn kind="quiet" onClick={() => onChange(null)}>Change</Btn>}
        </div>
      )}
      {!picked && !disabled && (
        <>
          <input className={inputCls} value={q} onChange={e => setQ(e.target.value)} placeholder={placeholder} aria-label={placeholder} />
          {hits.length > 0 && (
            <div className="rounded-lg border divide-y overflow-hidden">
              {hits.map(o => (
                // kit-ok: the whole row is one tap target
                <button key={o.id} type="button" onClick={() => { onChange(o.id); setQ('') }} className={rowCls}>
                  <span className="flex-1 text-sm">{o.name}</span>
                  {o.hint && <span className="text-sm text-muted-foreground">{o.hint}</span>}
                </button>
              ))}
            </div>
          )}
          {words.length > 0 && !hits.length && <p className="text-sm text-muted-foreground px-1">Nothing matches.</p>}
        </>
      )}
    </div>
  )
}

/** "Soho, take out": a matrix cell's row and column in words. */
export const cellWords = (row, col) => (row?.kind === 'stream' ? row.name + ' (' + row.venue_name + ')' : row?.name || '') + ', ' + String(col?.name || '').toLowerCase()

/** Every venue (the group's prices), or one. */
export function VenuePick({ venueId, onVenue, className, testid = 'recipe-venue' }) {
  const { data: venues = [] } = useVenues()
  return (
    <Pick value={venueId} onChange={onVenue} label="Venue" className={className} data-testid={testid}
      options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
  )
}

/** Which price costs are worked out at (Costing view only): standard, last paid, average paid. */
export function BasisPick({ basis, onBasis, className }) {
  return (
    <Pick value={basis} onChange={onBasis} label="Priced by" className={className} data-testid="recipe-basis"
      options={BASES.map(b => ({ value: b.key, label: b.key === 'standard' ? 'Standard prices' : b.label }))} />
  )
}
