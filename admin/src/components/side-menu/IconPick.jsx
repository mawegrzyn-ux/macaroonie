// components/side-menu/IconPick.jsx (shell)
//
// A menu entry's picture: the ones the standard menu uses, and with a word
// typed any of lucide's, by its name (pizza, truck). The name is what is
// kept (nav_items.icon); none means the standard one.

import { useMemo, useState } from 'react'
import * as LucideIcons from 'lucide-react'
import { cn } from '@/lib/utils'
import { inputCls } from '@/components/kit'
import { resolveIcon } from '@/components/layout/icons'

const NAMES = Object.keys(LucideIcons).filter(k => /^[A-Z]/.test(k) && !/^Lucide|Icon$/.test(k))
const wordsOf = name => name.replace(/([a-z])([A-Z0-9])/g, '$1 $2').toLowerCase()
const SHOWN = 48

export function IconPick({ value, onChange, usual }) {
  const [find, setFind] = useState('')
  const shown = useMemo(() => {
    const q = find.trim().toLowerCase()
    const names = q ? NAMES.filter(x => wordsOf(x).includes(q)).slice(0, SHOWN) : usual
    return value && !q && !names.includes(value) ? [value, ...names] : names
  }, [find, usual, value])
  return (
    <div className="space-y-2">
      <input type="search" value={find} onChange={e => setFind(e.target.value)} placeholder="Find a picture: truck, pizza, star" aria-label="Find a picture" className={inputCls} />
      <div className="flex flex-wrap gap-1 max-h-[212px] overflow-y-auto" role="group" aria-label="Pictures">
        {shown.map(name => {
          const Icon = resolveIcon(name)
          return (
            // kit-ok: a picture to choose, with nothing but the picture in it
            <button key={name} type="button" onClick={() => onChange(name === value ? '' : name)} aria-pressed={name === value} aria-label={wordsOf(name)} title={wordsOf(name)}
              className={cn('w-12 h-12 rounded-lg flex items-center justify-center touch-manipulation', name === value ? 'bg-foreground text-background' : 'hover:bg-accent')}>
              <Icon className="w-5 h-5" />
            </button>
          )
        })}
        {!shown.length && <p className="text-sm text-muted-foreground py-3">No picture by that name. Try another word.</p>}
      </div>
    </div>
  )
}
