// canvas/BlockShell.jsx
//
// Wraps every block on the canvas with the editor chrome:
//   - Tap anywhere in the block to select it; a line shows which one is
//   - The selected block's tools (BlockBar): big keys with their words in the
//     canvas's left margin, level with the block, so they never cover what is
//     written. They stay in view while a tall block scrolls. Move (drag it),
//     Settings, Copy, Delete, and More in words: add a block above or below,
//     move to, one place up or down, the block around it
//   - A block that isn't selected has a drag handle in the same margin (on
//     hover, and always on touch screens, which have no hover); one inside a
//     column or a tab is dragged by its Move key once it is selected
//   - The block's name on the gap above it while it is selected
//   - A locked block (step E3) can't be edited in place: a layer over it
//     takes the taps (they select it) and its words can't be reached by Tab
//   - A hidden block (step E3) is faded, with a note: the site doesn't draw it
//
// The actual block content is rendered as `children`.

import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  GripVertical, Copy, Trash2, ChevronUp, ChevronDown, Settings, CornerLeftUp, MoveRight, Lock, EyeOff,
  BetweenHorizontalEnd, BetweenHorizontalStart, MoreHorizontal, ArrowLeft,
} from 'lucide-react'
import { answersNow } from '@/components/kit/rules'
import { useBlockAvailability } from './BlockInserter'

// Where the tools are drawn, provided by PageBuilder: host is the canvas's
// own box (the margin and the page), top what the builder's bar covers of it.
export const BlockBarContext = createContext({ host: null, top: 0 })

const FONT = 'Figtree, system-ui, -apple-system, sans-serif'
const INK = '#1b2026'
const LATE = '#b3261e'
const KEY_W = 64
const BAR_W = KEY_W + 6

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
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id: blockId })
  const box = useRef(null)
  const name = label || 'Block'

  const wrapperStyle = {
    transform: CSS.Transform.toString(transform),
    transition,
    position: 'relative',
    outline: isDragging ? '2px dashed ' + INK : selected ? '3px solid ' + INK : '2px solid transparent',
    outlineOffset: selected && !isDragging ? -1 : -2,
    boxShadow: selected && !isDragging ? '0 0 0 4px #fff' : undefined,
    opacity: isDragging ? 0.5 : 1,
    // Brought into view, it stops clear of the builder's bar.
    scrollMarginTop: 170, scrollMarginBottom: 90,
  }

  return (
    <div
      ref={el => { box.current = el; setNodeRef(el) }}
      id={anchorId || undefined}
      style={wrapperStyle}
      data-selected={selected ? 'true' : 'false'}
      data-block-id={blockId}
      data-locked={locked ? 'true' : undefined}
      data-hidden={hidden ? 'true' : undefined}
      className="pcf-block group"
      onClick={(e) => { e.stopPropagation(); onSelect?.() }}
    >
      {!selected && !nested && (
        // Shown by ThemeFrame's CSS (hover, touch screens, the keyboard): an
        // inline opacity here would win over those rules and hide it for good.
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          title={'Drag to move ' + name}
          aria-label={'Drag to move ' + name}
          style={{
            position: 'absolute', left: -56, top: 8, width: 48, height: 48,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            background: '#fff', color: INK, border: '1px solid #cfd4da', borderRadius: 14,
            cursor: 'grab', zIndex: 20, touchAction: 'none',
          }}
          className="pcf-drag-handle"
        >
          <GripVertical size={20} />
        </button>
      )}

      {selected && (
        <>
          <span style={{
            position: 'absolute', left: 0, top: -25, height: 21, maxWidth: '40%', zIndex: 21, pointerEvents: 'none',
            display: 'inline-flex', alignItems: 'center', gap: 5, padding: '0 8px', borderRadius: '7px 7px 0 0',
            background: INK, color: '#fff', font: '600 13px/21px ' + FONT, letterSpacing: 'normal', textTransform: 'none',
          }}>
            {locked && <Lock size={12} aria-label="Locked" style={{ flexShrink: 0 }} />}
            {hidden && <EyeOff size={12} aria-label="Hidden from guests" style={{ flexShrink: 0 }} />}
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name}</span>
          </span>
          <BlockBar block={box} name={name} dragging={isDragging} locked={locked} nested={nested}
            grip={{ ref: setActivatorNodeRef, ...attributes, ...listeners }}
            onOpenInspector={onOpenInspector} onDuplicate={onDuplicate} onRemove={onRemove}
            onMoveUp={canMoveUp ? onMoveUp : null} onMoveDown={canMoveDown ? onMoveDown : null}
            onInsertAfter={onInsertAfter} onInsertBefore={onInsertBefore}
            onSelectParent={nested ? onSelectParent : undefined} moveTargets={moveTargets} onMoveTo={onMoveTo} />
        </>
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
          position: 'absolute', left: 8, top: 8, zIndex: 16, display: 'inline-flex', gap: 4, pointerEvents: 'none',
        }}>
          {hidden && <span data-testid="hidden-block-note" style={{ ...NOTE_STYLE, background: '#7a4d00' }}>Hidden from guests</span>}
          {locked && <span data-testid="locked-block-note" style={{ ...NOTE_STYLE, background: INK, display: 'inline-flex', alignItems: 'center', gap: 4 }}><Lock size={12} aria-hidden="true" />Locked</span>}
        </span>
      )}
    </div>
  )
}

const NOTE_STYLE = { padding: '2px 10px', borderRadius: 999, color: '#fff', font: '600 13px/20px ' + FONT, letterSpacing: 'normal' }

// The selected block's tools, in the margin beside the page. `block` is the
// ref of the block's box, `grip` what makes Move drag it.
function BlockBar({
  block, name, dragging, locked, nested, grip, onOpenInspector, onDuplicate, onRemove,
  onMoveUp, onMoveDown, onInsertAfter, onInsertBefore, onSelectParent, moveTargets, onMoveTo,
}) {
  const { host, top: stick } = useContext(BlockBarContext)
  const { openPicker, readOnly } = useBlockAvailability()
  const [place, setPlace] = useState(null)      // { left, top, height } in the host
  const [view, setView] = useState(null)        // null | 'more' | 'move'
  const root = useRef(null)
  // The bar of a copy comes up where the last one was: the second tap of a double tap does nothing.
  const shownAt = useRef(Date.now())
  const once = fn => () => { if (answersNow(shownAt.current, Date.now())) { setView(null); fn?.() } }

  const measure = useRef(null)
  measure.current = () => {
    const el = block.current
    if (!host || !el || dragging) return
    const h = host.getBoundingClientRect(), r = el.getBoundingClientRect()
    const page = host.querySelector('[data-preview]')?.getBoundingClientRect() || r
    const next = { left: Math.max(2, Math.round(page.left - h.left - BAR_W - 4)), top: Math.round(r.top - h.top), height: Math.round(r.height) }
    setPlace(p => (p && p.left === next.left && p.top === next.top && p.height === next.height ? p : next))
  }
  useLayoutEffect(() => { measure.current() })
  useEffect(() => {
    if (!host || !block.current || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measure.current())
    ro.observe(host)
    ro.observe(block.current)
    return () => ro.disconnect()
  }, [host, block])

  useEffect(() => {
    if (!view) return
    function onDown(e) { if (!root.current?.contains(e.target)) setView(null) }
    function onKey(e) { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setView(null) } }
    document.addEventListener('pointerdown', onDown)
    document.addEventListener('keydown', onKey, true)
    return () => { document.removeEventListener('pointerdown', onDown); document.removeEventListener('keydown', onKey, true) }
  }, [view])

  if (!host || !place || readOnly) return null
  const add = onPick => once(() => openPicker({ nested, onPick }))
  return createPortal(
    <div style={{ position: 'absolute', left: place.left, top: place.top, minHeight: place.height, width: BAR_W, zIndex: 30, pointerEvents: 'none', opacity: dragging ? 0 : 1 }}>
      <div ref={root} role="toolbar" aria-label={name + ' tools'} aria-orientation="vertical" data-testid="block-tools"
        onClick={e => e.stopPropagation()}
        style={{
          position: 'sticky', top: stick + 8, pointerEvents: 'auto', boxSizing: 'border-box', width: BAR_W, padding: 2,
          background: '#fff', border: '1px solid #cfd4da', borderRadius: 16, boxShadow: '0 2px 10px rgba(0,0,0,0.14)', fontFamily: FONT,
        }}>
        <style>{'.pcf-key, .pcf-menu-row { background: transparent; } .pcf-key:hover, .pcf-key[aria-expanded="true"], .pcf-menu-row:not(:disabled):hover { background: #eef0f2; }'}</style>
        <Key icon={GripVertical} words="Move" title={'Drag to move ' + name} buttonRef={grip.ref} {...without(grip, 'ref')} style={{ cursor: 'grab', touchAction: 'none' }} />
        <Key icon={Settings} words="Settings" onClick={once(onOpenInspector)} />
        <Key icon={Copy} words="Copy" title="Copy (Ctrl+D)" onClick={once(onDuplicate)} />
        {/* Locked: still tappable, so the tap gets the lock note. */}
        <Key icon={Trash2} words="Delete" title={locked ? 'Locked: unlock it to delete it' : 'Delete (Delete key)'} dimmed={locked} colour={LATE} onClick={once(onRemove)} />
        <Key icon={MoreHorizontal} words="More" expanded={!!view} onClick={() => setView(v => (v ? null : 'more'))} />
        {view === 'more' && (
          <div role="menu" aria-label="More" data-testid="block-more" style={MENU_STYLE}>
            {onInsertBefore && <MenuRow testid="more-before" icon={BetweenHorizontalStart} onClick={add(onInsertBefore)}>Add a block above it</MenuRow>}
            {onInsertAfter && <MenuRow testid="more-after" icon={BetweenHorizontalEnd} onClick={add(onInsertAfter)}>Add a block below it</MenuRow>}
            {onMoveTo && moveTargets && <MenuRow testid="more-move" icon={MoveRight} onClick={() => setView('move')}>Move it to another place</MenuRow>}
            <MenuRow testid="more-up" icon={ChevronUp} title="Alt and the up arrow" disabled={!onMoveUp} onClick={onMoveUp}>Move it up one place</MenuRow>
            <MenuRow testid="more-down" icon={ChevronDown} title="Alt and the down arrow" disabled={!onMoveDown} onClick={onMoveDown}>Move it down one place</MenuRow>
            {onSelectParent && <MenuRow testid="more-parent" icon={CornerLeftUp} onClick={once(onSelectParent)}>Go to the Columns or Tabs block around it</MenuRow>}
          </div>
        )}
        {view === 'move' && (
          <div role="menu" aria-label="Move this block to" data-testid="move-to" style={MENU_STYLE}>
            <MenuRow icon={ArrowLeft} onClick={() => setView('more')}>Back</MenuRow>
            {moveTargets().map(t => (
              <MenuRow key={t.key} disabled={t.current} onClick={() => { onMoveTo(t.key); setView(null) }}>
                {t.label}{t.current ? ' (here now)' : ''}
              </MenuRow>
            ))}
          </div>
        )}
      </div>
    </div>,
    host,
  )
}

const without = (o, key) => { const n = { ...o }; delete n[key]; return n }

const MENU_STYLE = {
  position: 'absolute', bottom: -1, left: BAR_W + 4, zIndex: 40, width: 290, maxHeight: 'min(420px, 60vh)', overflowY: 'auto',
  background: '#fff', color: INK, border: '1px solid #cfd4da', borderRadius: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.18)', padding: 6,
}

function MenuRow({ onClick, disabled, icon: Icon, title, children, testid }) {
  return (
    <button type="button" role="menuitem" disabled={disabled} onClick={onClick} data-testid={testid} title={title} className="pcf-menu-row touch-manipulation"
      style={{
        display: 'flex', alignItems: 'center', gap: 10, width: '100%', textAlign: 'left', minHeight: 48, padding: '8px 10px',
        border: 'none', borderRadius: 10, font: '500 15px/1.3 ' + FONT, color: INK,
        cursor: disabled ? 'default' : 'pointer', opacity: disabled ? 0.45 : 1,
      }}>
      {Icon && <Icon size={18} aria-hidden="true" style={{ flexShrink: 0 }} />}{children}
    </button>
  )
}

// A big key: its picture and its word. dimmed: looks unavailable but still
// takes the tap (a locked block's Delete, which answers with the lock note).
function Key({ icon: Icon, words, title, colour = INK, dimmed, expanded, buttonRef, style, ...rest }) {
  return (
    <button type="button" ref={buttonRef} {...rest} title={title || words} aria-disabled={dimmed ? 'true' : undefined}
      aria-expanded={expanded} className="pcf-key touch-manipulation"
      style={{
        width: KEY_W, height: 54, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 3,
        border: 'none', borderRadius: 13, color: colour, cursor: 'pointer', opacity: dimmed ? 0.45 : 1,
        font: '600 13px/1.1 ' + FONT, letterSpacing: 'normal', ...style,
      }}>
      <Icon size={20} aria-hidden="true" />{words}
    </button>
  )
}
