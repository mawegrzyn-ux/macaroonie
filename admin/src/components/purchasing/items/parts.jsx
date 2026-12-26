// src/components/purchasing/items/parts.jsx
//
// What the forms of Items and prices, Order lists and Suppliers share:
//   useEdits(stored)   a form over a stored row: only what was changed is held,
//                      so a fresh copy shows through everything else, and what is
//                      typed while a save is on its way stays
//   FilePick           choosing a file, as a button that then says its name
//   Spinner

import { useState } from 'react'
import { FileUp, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { btnCls } from '@/components/kit'

const flat = v => (typeof v === 'string' ? v.trim() : v == null ? '' : Array.isArray(v) ? JSON.stringify([...v].sort()) : typeof v === 'object' ? JSON.stringify(v) : v)
/** The same to the person looking: spaces at the ends, empty for nothing and the order of picked days don't count. */
export const alike = (a, b) => flat(a) === flat(b)

/**
 * f: the row with the changes on it; changed: the fields that differ from it;
 * after a save, settle(what was sent) lets go of the changes it holds.
 */
export function useEdits(stored) {
  const [edits, setEdits] = useState({})
  const changed = Object.keys(edits).filter(k => !alike(edits[k], stored[k]))
  return {
    f: { ...stored, ...edits },
    changed,
    dirty: changed.length > 0,
    set: (k, v) => setEdits(e => ({ ...e, [k]: v })),
    settle: sent => setEdits(e => Object.fromEntries(Object.entries(e).filter(([k, v]) => !(k in sent) || !alike(v, sent[k])))),
  }
}

export function FilePick({ file, onPick, accept, disabled, label = 'Choose a file', testid }) {
  return (
    <span className="flex flex-wrap items-center gap-3">
      <label className={cn(btnCls('plain', 'h-12'), disabled ? 'opacity-50' : 'cursor-pointer', 'focus-within:ring-2 focus-within:ring-primary/40')}>
        <FileUp className="w-4 h-4" />{file ? 'Choose another file' : label}
        <input type="file" accept={accept} className="sr-only" disabled={disabled} data-testid={testid}
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ''; if (f) onPick(f) }} />
      </label>
      {file && <span className="text-sm break-all">{file.name}</span>}
    </span>
  )
}

export const Spinner = () => <Loader2 className="w-5 h-5 my-6 animate-spin text-muted-foreground" aria-label="Loading" />
