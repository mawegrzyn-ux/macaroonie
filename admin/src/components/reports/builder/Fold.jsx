// src/components/reports/builder/Fold.jsx
//
// A setting that is rarely needed: its name and what it is set to, folded
// until tapped. What was opened stays open on the next report, for as long as
// the page is. `shelf` makes the closed fold a place to drop a field on (the
// builder's drag context, as fold:<shelf>, since the open one has the shelf's
// own id inside it): `added`, how many things it holds, opens it when one
// lands there.

import { useEffect, useRef, useState } from 'react'
import { useDroppable } from '@dnd-kit/core'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'

const opened = new Set()

export function Fold({ id, title, says, children, className, start = false }) {
  const [open, setOpen] = useState(() => start || opened.has(id))
  const toggle = () => { if (open) opened.delete(id); else opened.add(id); setOpen(!open) }
  return <Drawn id={id} title={title} says={says} open={open} onToggle={toggle} className={className}>{children}</Drawn>
}

/** A fold that takes a dropped field while it is closed. */
export function ShelfFold({ id, title, says, shelf, added = 0, over, dimmed, children }) {
  const [open, setOpen] = useState(() => opened.has(id))
  const { setNodeRef } = useDroppable({ id: 'fold:' + shelf, disabled: open })
  const was = useRef(added)
  useEffect(() => {
    if (added > was.current) { opened.add(id); setOpen(true) }
    was.current = added
  }, [added, id])
  const toggle = () => { if (open) opened.delete(id); else opened.add(id); setOpen(!open) }
  return (
    <div ref={setNodeRef} className={cn('rounded-xl', !open && over && 'ring-2 ring-foreground', dimmed && 'opacity-40')}>
      <Drawn id={id} title={title} says={says} open={open} onToggle={toggle}>{children}</Drawn>
    </div>
  )
}

function Drawn({ id, title, says, open, onToggle, className, children }) {
  return (
    <section className={cn('rounded-xl bg-muted', className)} data-testid={'fold-' + id}>
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" aria-expanded={open} onClick={onToggle}
        className="w-full flex items-center gap-2 px-3 py-2 min-h-[56px] text-left rounded-xl touch-manipulation hover:bg-accent">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-extrabold">{title}</span>
          {says && !open && <span className="block text-sm text-muted-foreground break-words" data-testid={'fold-' + id + '-says'}>{says}</span>}
        </span>
        {open ? <ChevronDown className="w-4 h-4 text-muted-foreground shrink-0" /> : <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />}
      </button>
      {open && <div className="px-3 pb-3 space-y-3">{children}</div>}
    </section>
  )
}
