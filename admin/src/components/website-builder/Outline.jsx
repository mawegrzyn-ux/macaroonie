// components/website-builder/Outline.jsx
//
// The page builder's outline (website builder step E3): the page as a tree
// (blocks, and the columns and tabs inside Columns and Tabs blocks), to
// select a block, drag it to another place (into or out of a column or a
// tab too) and hide or lock it. Its own drag area with the same drop rule as
// the canvas (PageBuilder's handleAnyDragEnd), by pointer, touch or keyboard
// (Space to pick up, the arrows, Space to drop).

import {
  DndContext, closestCorners, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Eye, EyeOff, Lock, Unlock, X, ListTree } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BLOCK_BY_KEY } from './blockRegistry'
import { slotsOf, parentKey } from './blockTree'

export function blockLabel(b) {
  const type = BLOCK_BY_KEY[b?.type]?.label || b?.type || 'Block'
  const name = String(b?.name || '').trim()
  return { name: name || type, type: name ? type : null }
}

export function slotLabel(container, slot, i) {
  return container.type === 'tabs' ? `Tab: ${tabName(slot, i)}` : `Column ${i + 1}`
}

export function tabName(slot, i) {
  return String(slot.label || '').trim() || String(i + 1)
}

export function Outline({
  blocks, selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock, onDragEnd, onClose,
  onDragStart, onDragCancel, shared = false,
}) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const rowProps = { selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock }
  return (
    // In the builder's side column: on its own it takes the column, with the
    // block's settings below it it takes up to two fifths.
    <aside data-testid="builder-outline" aria-label="Page outline"
      className={cn('border bg-background rounded-lg flex flex-col w-full min-h-0', shared ? 'max-h-[40%] shrink-0' : 'flex-1')}>
      <div className="flex items-center gap-2 pl-4 pr-1 border-b min-h-[48px]">
        <ListTree className="w-4 h-4 text-primary" />
        <p className="text-sm font-semibold flex-1">Outline</p>
        <button type="button" onClick={onClose} aria-label="Close the outline" title="Close the outline"
          className="w-12 h-12 inline-flex items-center justify-center rounded text-muted-foreground hover:text-foreground hover:bg-accent touch-manipulation">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto py-1">
        {blocks.length === 0 ? (
          <p className="text-sm text-muted-foreground px-4 py-3">No blocks yet.</p>
        ) : (
          <DndContext sensors={sensors} collisionDetection={closestCorners} onDragStart={onDragStart} onDragCancel={onDragCancel} onDragEnd={onDragEnd}>
            <OutlineList list={blocks} parent={{ kind: 'top' }} depth={0} {...rowProps} />
          </DndContext>
        )}
      </div>
      <p className="border-t px-4 py-2 text-xs text-muted-foreground">
        Drag a row by its handle to move the block, also into a column or a tab. Keyboard: Space on a handle, the arrows, Space.
      </p>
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

function OutlineRow({ block, depth, selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id })
  const { name, type } = blockLabel(block)
  const slots = slotsOf(block)
  const selected = selectedId === block.id
  const locked = !!block.locked
  const insideLocked = !locked && lockedIds?.has(block.id)
  const chrome = block.type === 'header' || block.type === 'footer'
  const rowProps = { selectedId, lockedIds, canLock, onSelect, onToggleHidden, onToggleLock }
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}>
      <div data-testid="outline-row" data-block-id={block.id}
        className={cn('flex items-center gap-1 pr-1 min-h-[48px]', selected ? 'bg-primary/10' : 'hover:bg-accent/60')}
        style={{ paddingLeft: 4 + depth * 16 }}>
        <button type="button" {...attributes} {...listeners} aria-label={'Drag to move ' + name}
          className="w-12 h-12 shrink-0 inline-flex items-center justify-center text-muted-foreground cursor-grab touch-none">
          <GripVertical className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => onSelect(block.id)} aria-current={selected ? 'true' : undefined}
          className={cn('flex-1 min-w-0 text-left min-h-[48px] touch-manipulation', block.hidden && 'opacity-50')}>
          <span className={cn('block text-sm truncate', selected && 'font-semibold text-primary')}>{name}</span>
          {(type || block.hidden) && (
            <span className="block text-[11px] text-muted-foreground truncate">
              {[block.hidden && 'Hidden', type].filter(Boolean).join(' · ')}
            </span>
          )}
        </button>
        {!chrome && (
          // Locked: still tappable, so the tap gets the lock note.
          <button type="button" onClick={() => onToggleHidden(block.id)} aria-disabled={locked || insideLocked ? 'true' : undefined}
            aria-pressed={!!block.hidden}
            aria-label={'Hide ' + name + ' on the site'}
            title={block.hidden ? 'Hidden: tap to show it on the site' : 'Hide it on the site'}
            className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded touch-manipulation',
              (locked || insideLocked) && 'opacity-40',
              block.hidden ? 'text-amber-700' : 'text-muted-foreground hover:text-foreground')}>
            {block.hidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}
        {(canLock || locked || insideLocked) && (
          // Without the right, or inside a locked block: still tappable, so the
          // tap gets the lock note.
          <button type="button" onClick={() => onToggleLock(block.id)} aria-disabled={!canLock || insideLocked ? 'true' : undefined}
            aria-pressed={locked || insideLocked}
            aria-label={'Lock ' + name}
            title={insideLocked ? 'Inside a locked block' : locked ? (canLock ? 'Locked: tap to unlock' : 'Locked: only an owner or an admin can unlock it') : 'Lock it: only owners and admins can change it'}
            className={cn('w-12 h-12 shrink-0 inline-flex items-center justify-center rounded touch-manipulation',
              (!canLock || insideLocked) && 'cursor-default',
              locked || insideLocked ? 'text-primary' : 'text-muted-foreground hover:text-foreground')}>
            {locked || insideLocked ? <Lock className="w-4 h-4" /> : <Unlock className="w-4 h-4" />}
          </button>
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
      className={cn('flex items-center min-h-[36px] text-xs text-muted-foreground pr-2', isOver && 'bg-primary/10 text-primary')}
      style={{ paddingLeft: 12 + depth * 16 }}>
      {label}{empty && <span className="ml-1 italic">(empty: drop a block here)</span>}
    </div>
  )
}
