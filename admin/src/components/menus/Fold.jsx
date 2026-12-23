// src/components/menus/Fold.jsx
//
// A part of the menu editor's side panels that is rarely needed: its name and
// what it is set to, folded until tapped. What was opened stays open on the
// next dish, for as long as the page is.

import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'

const opened = new Set()

export function Fold({ title, says, id = title, children, testid }) {
  const [open, setOpen] = useState(() => opened.has(id))
  const toggle = () => { if (open) opened.delete(id); else opened.add(id); setOpen(!open) }
  // Not a <button>: the panel is a disabled fieldset for people with View, who
  // must still be able to open it.
  const onKey = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggle() } }
  return (
    <section className="rounded-xl bg-muted" data-testid={testid}>
      <div role="button" tabIndex={0} aria-expanded={open} onClick={toggle} onKeyDown={onKey}
        className="flex items-center gap-2 px-3 py-2 min-h-[52px] cursor-pointer select-none touch-manipulation rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {says && !open && <span className="block text-sm text-muted-foreground">{says}</span>}
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </div>
      {open && <div className="px-3 pb-3 space-y-3">{children}</div>}
    </section>
  )
}
