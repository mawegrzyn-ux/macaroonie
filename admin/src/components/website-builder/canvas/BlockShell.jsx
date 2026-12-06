// canvas/BlockShell.jsx
//
// Wraps every block on the canvas with the editor chrome:
//   - Click anywhere in the block to select it
//   - Hover/selected outline
//   - Drag handle on the left edge (on hover, on the selected block, and
//     always on touch screens, which have no hover)
//   - Floating toolbar above the block (only when selected): duplicate,
//     delete, settings, move up/down (through containers, step E2), add a
//     block after, and More (in words: select the block around it, move to,
//     add a block before). It sits at the block's right edge, or its left
//     when it would run past the canvas (a narrow column, the phone preview)
//   - A locked block (step E3) can't be edited in place: a layer over it
//     takes the taps (they select it) and its words can't be reached by Tab
//   - A hidden block (step E3) is faded, with a note: the site doesn't draw it
//
// The actual block content is rendered as `children`.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  GripVertical, Copy, Trash2, ChevronUp, ChevronDown, Settings, Plus, CornerLeftUp, MoveRight, Lock, EyeOff,
  BetweenHorizontalStart, MoreHorizontal,
} from 'lucide-react'
import { Popover, useBlockAvailability, offeredBlocks } from './BlockInserter'

export function BlockShell({
  blockId,
  selected,
  onSelect,
  onRemove,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onOpenInspector,
  onInsertAfter,
  onInsertBefore,
  onSelectParent,   // inside a column or tab: select the block around it
  moveTargets,      // () => [{ key, label, current }]: Move to's list
  onMoveTo,         // (key) => void
  canMoveUp = true,
  canMoveDown = true,
  children,
  label,
  anchorId,
  nested = false,   // inside a column or tab
  locked = false,   // locked, or inside a locked block (step E3)
  hidden = false,   // hidden on the site (step E3)
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: blockId })
  // The toolbar hangs from the block's right edge; when that would run past
  // the left of the area that clips it (a block in a narrow column, the
  // phone preview), it hangs from the left edge instead.
  const barRef = useRef(null)
  const [barLeft, setBarLeft] = useState(false)
  useLayoutEffect(() => {
    if (!selected) { setBarLeft(false); return }
    const el = barRef.current
    if (!el) return
    let min = 0
    for (let a = el.parentElement?.parentElement; a; a = a.parentElement) {
      const st = getComputedStyle(a)
      if (st.overflowX !== 'visible' || st.overflowY !== 'visible') { min = a.getBoundingClientRect().left; break }
    }
    if (el.getBoundingClientRect().left < min) setBarLeft(true)
  }, [selected])

  const wrapperStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    position: 'relative',
    outline: isDragging
      ? '2px dashed rgba(99, 8, 18, 0.6)'
      : selected
      ? '2px solid var(--c-primary)'
      : '2px solid transparent',
    outlineOffset: -2,
    opacity: isDragging ? 0.5 : 1,
  }

  return (
    <div
      ref={setNodeRef}
      id={anchorId || undefined}
      style={wrapperStyle}
      data-selected={selected ? 'true' : 'false'}
      data-block-id={blockId}
      data-locked={locked ? 'true' : undefined}
      data-hidden={hidden ? 'true' : undefined}
      className="pcf-block group"
      onClick={(e) => { e.stopPropagation(); onSelect?.() }}
    >
      {/* Drag handle: at the left edge outside the block, or for a block in
          a column or tab inside its own top corner (in the primary colour),
          so it can't be taken for its neighbour's or its container's. */}
      <button
        type="button"
        {...attributes}
        {...listeners}
        onClick={(e) => e.stopPropagation()}
        title={label ? 'Drag to move ' + label : 'Drag to reorder'}
        aria-label={label ? 'Drag to move ' + label : 'Drag to reorder'}
        style={{
          position: 'absolute',
          left: nested ? 6 : -36, top: nested ? 6 : 16,
          width: 28, height: 28,
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          background: '#fff',
          color: nested ? 'var(--c-primary)' : '#6b7280',
          border: '1px solid ' + (nested ? 'var(--c-primary)' : '#e5e7eb'),
          borderRadius: 6,
          boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
          cursor: 'grab',
          zIndex: 20,
          // Shown by ThemeFrame's CSS (hover, selected, touch screens): an
          // inline opacity here would win over those rules and hide it for good.
          touchAction: 'none',
        }}
        className="pcf-drag-handle"
      >
        <GripVertical size={16} />
      </button>

      {/* Selection toolbar — floats above the block when selected */}
      {selected && (
        <div
          ref={barRef}
          role="toolbar"
          aria-label={(label || 'Block') + ' tools'}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: -40, ...(barLeft ? { left: 0 } : { right: 0 }),
            display: 'flex', alignItems: 'center', gap: 2,
            background: '#1f2937', color: '#fff',
            padding: '4px 6px',
            borderRadius: 6,
            boxShadow: '0 4px 12px rgba(0,0,0,0.18)',
            zIndex: 25,
            fontFamily: 'system-ui, -apple-system, sans-serif',
            fontSize: 13,
          }}
        >
          {label && (
            <span style={{
              padding: '0 8px',
              fontSize: 11,
              textTransform: 'uppercase',
              letterSpacing: '0.05em',
              color: '#9ca3af',
              fontWeight: 600,
              maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              display: 'inline-flex', alignItems: 'center', gap: 4,
            }}>
              {locked && <Lock size={11} aria-label="Locked" />}
              {hidden && <EyeOff size={11} aria-label="Hidden on the site" />}
              {label}
            </span>
          )}
          <ToolbarBtn title="Move up (Alt+Up)"     disabled={!canMoveUp}   onClick={onMoveUp}><ChevronUp size={14}/></ToolbarBtn>
          <ToolbarBtn title="Move down (Alt+Down)" disabled={!canMoveDown} onClick={onMoveDown}><ChevronDown size={14}/></ToolbarBtn>
          {onInsertAfter && <InsertAfterButton onPick={onInsertAfter} nested={nested} />}
          <MoreButton nested={nested} onSelectParent={onSelectParent} moveTargets={moveTargets} onMoveTo={onMoveTo} onInsertBefore={onInsertBefore} />
          <ToolbarSep />
          <ToolbarBtn title="Settings"  onClick={onOpenInspector}><Settings size={14}/></ToolbarBtn>
          <ToolbarBtn title="Duplicate (Ctrl+D)" onClick={onDuplicate}><Copy size={14}/></ToolbarBtn>
          {/* Locked: still tappable, so the tap gets the lock note. */}
          <ToolbarBtn title={locked ? 'Locked: unlock it to delete it' : 'Delete (Delete key)'} dimmed={locked} onClick={onRemove} danger><Trash2 size={14}/></ToolbarBtn>
        </div>
      )}

      {/* The block content itself. Locked: a layer over it takes the taps
          (they select the block), and its words are out of Tab's reach. */}
      {locked ? (
        <div style={{ position: 'relative' }}>
          <div inert="" aria-disabled="true">{children}</div>
          <div aria-hidden="true" data-testid="locked-layer" style={{ position: 'absolute', inset: 0, zIndex: 15, cursor: 'default' }} />
        </div>
      ) : children}
      {(hidden || locked) && (
        <span style={{
          position: 'absolute', left: nested ? 40 : 8, top: 8, zIndex: 16, display: 'inline-flex', gap: 4, pointerEvents: 'none',
        }}>
          {hidden && <span data-testid="hidden-block-note" style={{ ...NOTE_STYLE, background: '#7c2d12' }}>Hidden: not on the site</span>}
          {locked && <span data-testid="locked-block-note" style={{ ...NOTE_STYLE, background: '#1f2937', display: 'inline-flex', alignItems: 'center', gap: 4 }}><Lock size={11} aria-hidden="true" />Locked</span>}
        </span>
      )}
    </div>
  )
}

const NOTE_STYLE = { padding: '2px 8px', borderRadius: 999, color: '#fff', font: '600 11px/18px system-ui, sans-serif' }

const MENU_STYLE = {
  position: 'absolute', top: 32, right: 0, zIndex: 40, width: 260, maxHeight: 340, overflowY: 'auto',
  background: '#fff', color: '#111827', border: '1px solid #e5e7eb', borderRadius: 8,
  boxShadow: '0 10px 30px rgba(0,0,0,0.18)', padding: 6,
}

function MenuRow({ onClick, disabled, children, testid }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} data-testid={testid}
      className="touch-manipulation"
      style={{
        display: 'flex', alignItems: 'center', gap: 8, width: '100%', textAlign: 'left', minHeight: 48, padding: '6px 10px',
        border: 'none', borderRadius: 6, background: 'transparent', fontSize: 13, color: '#111827',
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.5 : 1,
      }}
      onMouseEnter={e => { if (!disabled) e.currentTarget.style.background = '#f3f4f6' }}
      onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}>
      {children}
    </button>
  )
}

// More (step E2): the toolbar's rarer actions, in words. Select the Columns
// or Tabs block around it; Move to (the start or end of the page, or the end
// of a column or a tab); Add block before (the same picker as Add block after).
function MoreButton({ nested, onSelectParent, moveTargets, onMoveTo, onInsertBefore }) {
  const { hidden } = useBlockAvailability()
  const [view, setView] = useState(null)   // null | 'menu' | 'move' | 'before'
  const wrapRef = useRef(null)
  useEffect(() => {
    if (!view) return
    function onDoc(e) { if (!wrapRef.current?.contains(e.target)) setView(null) }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setView(null) } }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('mousedown', onDoc); document.removeEventListener('keydown', onKey, true) }
  }, [view])
  const canParent = nested && !!onSelectParent
  const canMove = !!(onMoveTo && moveTargets)
  if (!canParent && !canMove && !onInsertBefore) return null
  const list = view === 'move' ? moveTargets() : []
  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <ToolbarBtn title="More" onClick={() => setView(v => v ? null : 'menu')}><MoreHorizontal size={14}/></ToolbarBtn>
      {view === 'menu' && (
        <div role="menu" aria-label="More" data-testid="block-more" onClick={e => e.stopPropagation()} style={MENU_STYLE}>
          {canParent && (
            <MenuRow testid="more-parent" onClick={() => { setView(null); onSelectParent() }}>
              <CornerLeftUp size={16} aria-hidden="true" /> Select the Columns or Tabs block around it
            </MenuRow>
          )}
          {canMove && (
            <MenuRow testid="more-move" onClick={() => setView('move')}>
              <MoveRight size={16} aria-hidden="true" /> Move to…
            </MenuRow>
          )}
          {onInsertBefore && (
            <MenuRow testid="more-before" onClick={() => setView('before')}>
              <BetweenHorizontalStart size={16} aria-hidden="true" /> Add block before
            </MenuRow>
          )}
        </div>
      )}
      {view === 'move' && (
        <div role="dialog" aria-label="Move this block to" data-testid="move-to" onClick={e => e.stopPropagation()} style={MENU_STYLE}>
          <p style={{ margin: '4px 8px 6px', fontSize: 11, fontWeight: 600, color: '#6b7280', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Move to</p>
          {list.map(t => (
            <MenuRow key={t.key} disabled={t.current} onClick={() => { onMoveTo(t.key); setView(null) }}>
              {t.label}{t.current ? ' (here now)' : ''}
            </MenuRow>
          ))}
        </div>
      )}
      {view === 'before' && (
        <Popover onClose={() => setView(null)} onPick={(k) => { onInsertBefore(k); setView(null) }}
          blocks={offeredBlocks(hidden, nested)} />
      )}
    </div>
  )
}

// dimmed: looks unavailable but still takes the tap (a locked block's
// Delete, which answers with the lock note).
function ToolbarBtn({ title, onClick, disabled, dimmed, danger, children }) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      disabled={disabled}
      aria-disabled={dimmed ? 'true' : undefined}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className="touch-manipulation"
      style={{
        padding: '5px 6px',
        background: 'transparent',
        color: danger ? '#fca5a5' : '#fff',
        border: 'none',
        borderRadius: 4,
        cursor: disabled || dimmed ? 'default' : 'pointer',
        opacity: disabled || dimmed ? 0.4 : 1,
        display: 'inline-flex', alignItems: 'center',
      }}
      onMouseEnter={(e) => { if (!disabled && !dimmed) e.currentTarget.style.background = danger ? '#7f1d1d' : '#374151' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >{children}</button>
  )
}

function ToolbarSep() {
  return <span style={{ width: 1, alignSelf: 'stretch', background: '#374151', margin: '0 2px' }} />
}

// Toolbar button that opens the same block-type picker as the between-block
// "+" inserters, but inserts immediately after THIS block instead of at an
// arbitrary index — handy when the hover strip below the block is easy to
// miss or the block is nested inside a column. It offers what the "+"
// inserters offer: never a block the page can't use (BlockAvailabilityContext:
// PDF menus while they are off, the gift voucher shop and balance blocks
// while Vouchers are off), and no Columns or Tabs after a block in a column.
function InsertAfterButton({ onPick, nested }) {
  const { hidden } = useBlockAvailability()
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return
    function onDoc(e) { if (!wrapRef.current?.contains(e.target)) setOpen(false) }
    function onKey(e) { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const offered = offeredBlocks(hidden, nested)

  return (
    <div ref={wrapRef} style={{ position: 'relative', display: 'inline-flex' }}>
      <ToolbarBtn title="Add block after" onClick={() => setOpen(o => !o)}>
        <Plus size={14}/>
      </ToolbarBtn>
      {open && (
        <Popover onClose={() => setOpen(false)} onPick={(k) => { onPick(k); setOpen(false) }}
          blocks={offered} />
      )}
    </div>
  )
}
