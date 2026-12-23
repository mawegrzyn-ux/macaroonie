// The kit's list that can be put in another order (design rule 3).

import { useEffect, useState } from 'react'
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor, TouchSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy, useSortable, arrayMove,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'

function SortableRow({ id, children }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id })
  const style = { transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }
  return (
    <div ref={setNodeRef} style={style} className="flex items-center gap-2 px-2 py-1.5 bg-background">
      <button type="button" {...attributes} {...listeners} aria-label="Drag to reorder"
        className="w-11 h-11 office:w-12 office:h-12 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-manipulation">
        <GripVertical className="w-4 h-4" />
      </button>
      <div className="flex-1 min-w-0">{children}</div>
    </div>
  )
}

/** Drag-reorder list (design rule 3). Calls onReorder(ids) after a drop. */
// `locked` (View access) shows the rows in order with no dragging.
export function SortableRows({ items, onReorder, renderItem, locked = false }) {
  const [order, setOrder] = useState(items)
  useEffect(() => setOrder(items), [items])
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),   // Space, the arrows, Space
  )
  function handleDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const next = arrayMove(order, order.findIndex(i => i.id === active.id), order.findIndex(i => i.id === over.id))
    setOrder(next)
    onReorder(next.map(i => i.id))
  }
  if (locked) {
    return (
      <div className="rounded-xl border divide-y overflow-hidden">
        {order.map(item => <div key={item.id} className="px-2 py-1">{renderItem(item)}</div>)}
      </div>
    )
  }
  return (
    <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
      <SortableContext items={order.map(i => i.id)} strategy={verticalListSortingStrategy}>
        <div className="rounded-xl border divide-y overflow-hidden">
          {order.map(item => (
            <SortableRow key={item.id} id={item.id}>{renderItem(item)}</SortableRow>
          ))}
        </div>
      </SortableContext>
    </DndContext>
  )
}
