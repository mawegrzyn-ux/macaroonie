// components/website-builder/Outline.jsx
//
// The list of the page's blocks (website builder step E3): the page as a tree
// (blocks, and the columns and tabs inside Columns and Tabs blocks), to
// select a block, drag it to another place (into or out of a column or a
// tab too) and hide or lock it. Its own drag area with the same drop rule as
// the canvas (PageBuilder's handleAnyDragEnd), by pointer, touch or keyboard
// (Space to pick up, the arrows, Space to drop).

import { useEffect, useRef } from 'react'
import {
  DndContext, closestCorners, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Eye, EyeOff, Lock, Unlock, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { IconBtn } from '@/components/kit'
import { BLOCK_BY_KEY } from './blockRegistry'
import { blockLabel } from './blockLabel'
import { slotsOf, parentKey } from './blockTree'

export function slotLabel(container, slot, i) {
  return container.type === 'tabs' ? `Tab: ${tabName(slot, i)}` : `Column ${i + 1}`
}

export function tabName(slot, i) {
  return String(slot.label || '').trim() || String(i + 1)
}

export function Outline({
  blocks, selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock, onDragEnd, onClose,
  onDragStart, onDragCancel, shared = false, readOnly = false,   // readOnly: View, a list to go to a block with
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const rowProps = { selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock, readOnly }
  // The block picked on the page is in view in the list too.
  const box = useRef(null)
  useEffect(() => {
    const row = selectedId && box.current?.querySelector('[data-block-id="' + window.CSS.escape(selectedId) + '"]')
    if (!row) return
    const r = row.getBoundingClientRect(), b = box.current.getBoundingClientRect()
    if (r.top < b.top) box.current.scrollTop -= b.top - r.top + 8
    else if (r.bottom > b.bottom) box.current.scrollTop += r.bottom - b.bottom + 8
  }, [selectedId, shared])
  return (
    // In the builder's side column: on its own it takes the column, with the
    // block's settings below it it takes up to two fifths.
    <aside data-testid="builder-outline" aria-label="Blocks on this page"
      className={cn('border bg-background rounded-xl flex flex-col w-full min-h-0', shared ? 'max-h-[40%] shrink-0' : 'flex-1')}>
      <div className="flex items-start gap-2 pl-4 pr-1 pt-1 pb-1">
        <div className="flex-1 min-w-0 pt-2.5">
          <h2 className="text-base font-extrabold">Blocks on this page</h2>
          {!shared && blocks.length > 0 && <p className="text-sm text-muted-foreground">{'Tap one to go to it.' + (readOnly ? '' : ' Drag one by its handle to move it, into a column or a tab too.')}</p>}
        </div>
        <IconBtn icon={X} label="Close the list of blocks" onClick={onClose} />
      </div>
      <div ref={box} className="flex-1 overflow-y-auto overscroll-contain pb-2">
        {blocks.length === 0 ? (
          <p className="text-sm text-muted-foreground px-4 py-2">Nothing on this page yet.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragCancel={onDragCancel} onDragEnd={onDragEnd}>
            <OutlineList list={blocks} parent={{ kind: 'top' }} depth={0} {...rowProps} />
          </DndContext>
        )}
      </div>
    </aside>
  )
}

function OutlineList({ list, parent, depth, ...rowProps }) {
  return (
    <SortableContext id={'outline:' + parentKey(parent)} items={list.map(b => b.id)} strategy={verticalListSortingStrategy}>
      {list.map(b => <OutlineRow key={b.id} block={b} depth={depth} {...rowProps} />)}
    </SortableContext>
  )
}

function OutlineRow({ block, depth, selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock, readOnly }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id })
  const { name, type } = blockLabel(block)
  const Icon = BLOCK_BY_KEY[block.type]?.icon
  const slots = slotsOf(block)
  const selected = selectedId === block.id
  const locked = !!block.locked
  const insideLocked = !locked && lockedIds?.has(block.id)
  const chrome = block.type === 'header' || block.type === 'footer'
  const rowProps = { selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock, readOnly }
  const small = [block.hidden && 'Hidden from guests', type].filter(Boolean).join(', ')
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}>
      <div data-testid="outline-row" data-block-id={block.id}
        className={cn('flex items-center pr-1 min-h-[52px] mx-1 rounded-lg', selected ? 'bg-accent' : 'hover:bg-muted')}
        style={{ paddingLeft: depth * 14 }}>
        {readOnly ? <span className="w-3" /> : (
          /* kit-ok: the grip */
          <button type="button" {...attributes} {...listeners} aria-label={'Drag to move ' + name}
            className="w-12 h-12 shrink-0 inline-flex items-center justify-center text-muted-foreground cursor-grab touch-none">
            <GripVertical className="w-5 h-5" />
          </button>
        )}
        {/* kit-ok: the row goes to its block */}
        <button type="button" onClick={() => onSelect(block.id)} aria-current={selected ? 'true' : undefined}
          className={cn('flex-1 min-w-0 flex items-center gap-2 text-left min-h-[48px] touch-manipulation', block.hidden && 'opacity-60')}>
          {Icon && !depth && <Icon className="w-4 h-4 shrink-0 text-muted-foreground" />}
          <span className="min-w-0">
            <span className={cn('block text-sm leading-tight truncate', selected && 'font-bold')}>{name}</span>
            {small && <span className="block text-sm leading-tight text-muted-foreground truncate">{small}</span>}
          </span>
        </button>
        {!chrome && !readOnly && (
          // Locked: still tappable, so the tap gets the lock note.
          <IconBtn icon={block.hidden ? EyeOff : Eye} label={block.hidden ? 'Show ' + name + ' to guests' : 'Hide ' + name + ' from guests'}
            aria-disabled={locked || insideLocked ? 'true' : undefined} onClick={() => onToggleHidden(block.id)}
            className={cn((locked || insideLocked) && 'opacity-40', block.hidden && 'text-amber-800')} />
        )}
        {!readOnly && (canLock || locked || insideLocked) && (
          // Without the right, or inside a locked block: still tappable, so the
          // tap gets the lock note.
          <IconBtn icon={locked || insideLocked ? Lock : Unlock}
            label={insideLocked ? name + ' is inside a locked block' : locked ? (canLock ? 'Unlock ' + name : name + ' is locked') : 'Lock ' + name + ': only owners and admins can change it'}
            aria-disabled={!canLock || insideLocked ? 'true' : undefined} onClick={() => onToggleLock(block.id)}
            className={cn((!canLock || insideLocked) && 'cursor-default', (locked || insideLocked) && 'text-foreground')} />
        )}
      </div>
      {slots && slots.map((slot, i) => {
        const parent = { kind: 'column', blockId: block.id, columnId: slot.id }
        return (
          <div key={slot.id}>
            <SlotRow parent={parent} label={slotLabel(block, slot, i)} depth={depth + 1} empty={!(slot.blocks || []).length} />
            <OutlineList list={slot.blocks || []} parent={parent} depth={depth + 2} {...rowProps} />
          </div>
        )
      })}
    </div>
  )
}

// A column or a tab: dropping a row on it puts the block at its end.
function SlotRow({ parent, label, depth, empty }) {
  const { setNodeRef, isOver } = useDroppable({ id: parentKey(parent) })
  return (
    <div ref={setNodeRef} data-testid="outline-slot"
      className={cn('flex items-center min-h-[36px] text-sm font-medium text-muted-foreground pr-2 mx-1 rounded-lg', isOver && 'bg-accent text-foreground')}
      style={{ paddingLeft: 14 + depth * 14 }}>
      {label}{empty && <span className="ml-1 font-normal">(empty, drop a block here)</span>}
    </div>
  )
}
