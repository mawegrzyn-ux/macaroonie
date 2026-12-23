// src/components/recipes/marginParts.jsx
//
// What Menu margins' tabs draw with: the figures at the top, the table of
// figures with a head that stays, a cost % with what it means in words, and
// the days a tab looks at. The words are marginWords.js.

import { useEffect } from 'react'
import { DateButton, Pick } from '@/components/kit'
import { cn } from '@/lib/utils'
import { pctText } from './shared'
import { bandSays } from './marginWords'

const BAND_TEXT = { over: 'text-red-700', watch: 'text-amber-800', good: 'text-emerald-700' }

/** The page's header says this tab's sentence: `tell` is the page's. */
export function useTell(tell, words) {
  useEffect(() => { tell?.(words) }, [tell, words])
}

/** A few figures in a row: [{ key, value, label, tone, testid }]. */
export function Figures({ items, testid }) {
  return (
    <div className="flex flex-wrap gap-3" data-testid={testid}>
      {items.map(f => (
        <div key={f.key} className="flex-1 min-w-[8.5rem] rounded-xl bg-muted px-4 py-3" data-testid={f.testid}>
          <p className={cn('text-lg font-extrabold tabular-nums', f.tone)}>{f.value}</p>
          <p className="text-sm text-muted-foreground">{f.label}</p>
        </div>
      ))}
    </div>
  )
}

/** A cost % with what it is against its target, in words. */
export function CostPct({ pct, from, band, thresholds, className }) {
  return (
    <span className={cn('block', className)} data-band={band || 'none'}>
      <span className="block font-semibold tabular-nums whitespace-nowrap">{pct == null ? 'Not known' : (from != null && from !== pct ? pctText(from) + ' to ' : '') + pctText(pct)}</span>
      {band && <span className={cn('block text-xs font-semibold', BAND_TEXT[band])}>{bandSays(band, thresholds)}</span>}
    </span>
  )
}

/** A table of figures people compare: its head stays as the page scrolls. head: [{ label, right }]; the last column is the widest figure. */
export function FigureTable({ head, children, testid }) {
  return (
    <div data-testid={testid}>
      <table className="w-full text-sm">
        <thead className="sticky -top-1 z-10 bg-background">
          <tr className="border-b">
            {head.map((h, i) => <th key={h.label} scope="col" className={cn('py-3 px-2 font-semibold align-bottom whitespace-nowrap', h.right ? 'text-right' : 'text-left', i === 0 && 'pl-0', i === head.length - 1 && 'pr-0')}>{h.label}</th>)}
          </tr>
        </thead>
        {children}
      </table>
    </div>
  )
}
export const cellCls = 'px-2 py-2 text-right tabular-nums align-top whitespace-nowrap'

/** A heading inside the table: a section of the menu. */
export function GroupRow({ title, says, cols }) {
  return (
    <tr>
      <th scope="rowgroup" colSpan={cols} className="text-left pt-6 pb-1 text-base font-extrabold">{title}{says && <span className="font-normal text-sm text-muted-foreground"> {says}</span>}</th>
    </tr>
  )
}

/** From one day to another, with a list of the usual ones. days: { from, to }; quick: [{ key, label, days }] (days null: the server's own). */
export function DayRange({ days, onChange, quick, picked = '', testid }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Pick value={picked} onChange={k => { const q = quick.find(x => x.key === k); if (q) onChange(q.days, k) }} label="Usual days" data-testid={testid}>
        {quick.map(q => <option key={q.key} value={q.key}>{q.label}</option>)}
        {!quick.some(q => q.key === picked) && <option value={picked}>Days picked</option>}
      </Pick>
      <DateButton value={days?.from} max={days?.to} onChange={v => onChange({ ...days, from: v }, 'own')} label="From" dateFormat="EEE d MMM" />
      <span className="text-sm text-muted-foreground">to</span>
      <DateButton value={days?.to} min={days?.from} onChange={v => onChange({ ...days, to: v }, 'own')} label="To" dateFormat="EEE d MMM" />
    </span>
  )
}
