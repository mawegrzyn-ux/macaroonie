// The small parts Kitchen screens, the Kitchen flow designer and Order flows
// share, made of the kit: a choice with a line under its name, a panel beside
// a picture, and a search that adds what is tapped. (Several choices at once
// and a folded part: Picks and Fold in shared.jsx.)

import { Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { IconBtn, inputCls } from '@/components/kit'

/** One of a few, each with a line saying what it does. options: [{ value, label, hint, colour, testid }]. */
export function Cards({ value, options, onChange, label, testid, className }) {
  return (
    <div className={cn('grid gap-2 sm:grid-cols-2', className)} role="group" aria-label={label} data-testid={testid}>
      {options.map(o => (
        // kit-ok: a choice with a line under its name
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)} data-value={o.value} data-testid={o.testid}
          className={cn('text-left rounded-xl border-2 bg-background px-3 py-2.5 min-h-[64px] touch-manipulation disabled:opacity-60 flex gap-2.5',
            value === o.value ? 'border-foreground' : 'border-border hover:border-foreground/40')}>
          {o.colour && <span className="w-1.5 self-stretch rounded-full shrink-0" style={{ background: o.colour }} />}
          <span className="min-w-0">
            <span className="block text-sm font-semibold">{o.label}</span>
            <span className="block text-sm text-muted-foreground">{o.hint}</span>
          </span>
        </button>
      ))}
    </div>
  )
}

/** A panel beside a picture: what is picked in it. */
export function Panel({ title, onClose, children, testid, actions }) {
  return (
    <section className="rounded-xl border bg-background" data-testid={testid}>
      <div className="flex items-start gap-1 pl-4 pr-1 pt-1.5">
        <h2 className="flex-1 min-w-0 text-base font-extrabold break-words py-2.5">{title}</h2>
        {actions}
        {onClose && <IconBtn icon={X} label="Close" onClick={onClose} />}
      </div>
      <div className="px-4 pb-4 space-y-3 text-sm">{children}</div>
    </section>
  )
}

/** A search box over a list of what it found; a tap on a row takes it. rows: [{ key, name, sub }]. */
export function FindOne({ value, onChange, rows, onPick, label, empty = 'Nothing found.', testid }) {
  const asked = value.trim().length >= 2
  return (
    <div className="space-y-1.5">
      <label className="relative block">
        <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
        <input type="search" className={cn(inputCls, 'pl-9')} value={value} onChange={e => onChange(e.target.value)} placeholder={label} aria-label={label} data-testid={testid} />
      </label>
      {asked && rows.length > 0 && (
        <div className="rounded-xl border bg-background divide-y max-h-60 overflow-y-auto">
          {rows.map(r => (
            // kit-ok: a whole row that is picked
            <button key={r.key} type="button" onClick={() => onPick(r)}
              className="w-full text-left px-3 py-1.5 min-h-[48px] text-sm hover:bg-muted touch-manipulation">
              <span className="block">{r.name}</span>
              {r.sub && <span className="block text-muted-foreground">{r.sub}</span>}
            </button>
          ))}
        </div>
      )}
      {asked && !rows.length && <p className="text-sm text-muted-foreground">{empty}</p>}
    </div>
  )
}
