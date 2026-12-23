// components/website-builder/BlockPicker.jsx
//
// The Add a block window: every block this page can use, in plain groups,
// each with its picture, its name and one line; a search (best match first,
// Enter adds it); and, first, the other ways to start (`ways`: Pepper, a
// ready-made page). What it offers is offeredBlocks() (canvas/BlockInserter.jsx).

import { useEffect, useRef, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal, inputCls } from '@/components/kit'
import { BLOCK_CATEGORIES } from './blockRegistry'
import { findBlocks } from './builderWords'

/** A thing to pick, the whole of it to tap: its picture, its name and a line. */
export function PickTile({ icon: Icon, title, line, onClick, first, strong, testid }) {
  return (
    /* kit-ok: the whole tile is what is tapped */
    <button type="button" onClick={onClick} data-testid={testid}
      className={cn('flex items-start gap-3 rounded-xl p-3 min-h-[72px] text-left touch-manipulation hover:bg-accent',
        strong ? 'bg-accent hover:bg-muted' : 'bg-muted', first && 'ring-2 ring-foreground')}>
      <span className="w-12 h-12 rounded-lg bg-background shrink-0 flex items-center justify-center">{Icon && <Icon className="w-6 h-6" aria-hidden="true" />}</span>
      <span className="min-w-0 pt-0.5">
        <span className="block text-base font-bold leading-snug">{title}</span>
        <span className="block text-sm text-muted-foreground leading-snug mt-0.5">{line}</span>
      </span>
    </button>
  )
}

export function BlockPicker({ blocks, ways = [], onPick, onClose }) {
  const [typed, setTyped] = useState('')
  const box = useRef(null)
  // With a mouse the search is ready to type in; on a tablet that would bring its keyboard up.
  useEffect(() => { if (window.matchMedia?.('(hover: hover)').matches) box.current?.focus({ preventScroll: true }) }, [])
  const searching = typed.trim() !== ''
  const found = searching ? findBlocks(blocks, typed) : []
  const tile = (b, first) => <PickTile key={b.key} icon={b.icon} title={b.label} line={b.description} first={first} onClick={() => onPick(b.key)} testid={'add-' + b.key} />
  return (
    <Modal title="Add a block" wide dirty={false} onClose={onClose} testid="block-picker">
      <div className="relative">
        <Search className="w-5 h-5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" aria-hidden="true" />
        <input ref={box} type="text" value={typed} onChange={e => setTyped(e.target.value)} aria-label="Find a block" placeholder="Find a block, such as map or photos"
          onKeyDown={e => { if (e.key === 'Enter' && found.length) { e.preventDefault(); onPick(found[0].key) } }}
          className={cn(inputCls, 'pl-10')} />
      </div>
      {searching ? (
        found.length ? (
          <>
            <p className="text-sm text-muted-foreground" aria-live="polite">{found.length === 1 ? 'One block fits. Enter adds it.' : found.length + ' blocks fit. Enter adds the first one.'}</p>
            <div className="grid sm:grid-cols-2 gap-2">{found.map((b, i) => tile(b, i === 0))}</div>
          </>
        ) : <p className="text-sm text-muted-foreground py-6" aria-live="polite">No block fits &quot;{typed.trim()}&quot;. Try another word.</p>
      ) : (
        <>
          {ways.length > 0 && (
            <div className="grid sm:grid-cols-2 gap-2">
              {ways.map(x => <PickTile key={x.key} icon={x.icon} title={x.title} line={x.line} onClick={x.go} strong testid={'way-' + x.key} />)}
            </div>
          )}
          {BLOCK_CATEGORIES.map(g => {
            const inGroup = blocks.filter(b => b.category === g.key)
            if (!inGroup.length) return null
            return (
              <section key={g.key} className="space-y-2 pt-2">
                <div>
                  <h3 className="text-base font-extrabold">{g.label}</h3>
                  {g.hint && <p className="text-sm text-muted-foreground">{g.hint}</p>}
                </div>
                <div className="grid sm:grid-cols-2 gap-2">{inGroup.map(b => tile(b, false))}</div>
              </section>
            )
          })}
        </>
      )}
    </Modal>
  )
}
