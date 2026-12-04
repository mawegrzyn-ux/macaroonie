// Editor for the Columns block: how many columns, how wide each is, the gap,
// alignment, when they stack into one and their order on phones. The
// columns' contents are edited on the canvas (each column is its own drop
// target). The layout itself is shared/columnsBlock.js (site and canvas).

import {
  DndContext, closestCenter, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical } from 'lucide-react'
import { cn } from '@/lib/utils'
import { COLUMN_RATIOS, stackOrder } from '@shared/columnsBlock.js'
import { BLOCK_BY_KEY } from '../blockRegistry'
import { FormRow } from '../shared'

const SELECT = 'w-full text-sm border rounded-md px-2 bg-background min-h-[48px] touch-manipulation'

export function ColumnsEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const cols = Array.isArray(data.columns) ? data.columns : []
  const ratios = COLUMN_RATIOS[cols.length] || []
  const ratio = ratios.some(r => r.value === data.ratio) ? data.ratio : 'equal'
  const stacks = (data.stackOn || 'mobile') !== 'never'

  function setCount(n) {
    if (n === cols.length) return
    const next = cols.slice()
    while (next.length < n) next.push({ id: crypto.randomUUID(), blocks: [] })
    if (next.length > n) {
      // Merge dropped columns' blocks into the last surviving column so
      // nothing is silently lost when the operator shrinks the layout.
      const dropped = next.splice(n)
      const trailing = dropped.flatMap(c => c.blocks || [])
      if (trailing.length) {
        const last = next[next.length - 1]
        next[next.length - 1] = { ...last, blocks: [...(last.blocks || []), ...trailing] }
      }
    }
    // Another number of columns: equal widths, and the phone order of the
    // columns still there.
    const ids = new Set(next.map(c => String(c.id)))
    const order = (Array.isArray(data.mobile_order) ? data.mobile_order : []).filter(id => ids.has(String(id)))
    onChange({ ...data, columns: next, ratio: 'equal', mobile_order: order })
  }

  return (
    <div className="space-y-4">
      <FormRow label="Columns">
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Number of columns">
          {[1, 2, 3, 4].map(n => (
            <button key={n} type="button" onClick={() => setCount(n)} aria-pressed={cols.length === n}
              className={cn('text-sm border rounded-md min-h-[48px] touch-manipulation',
                cols.length === n ? 'bg-primary/10 border-primary text-primary font-medium' : 'bg-background hover:bg-accent')}>
              {n}
            </button>
          ))}
        </div>
      </FormRow>

      {ratios.length > 0 && (
        <FormRow label="Widths">
          <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Column widths">
            {ratios.map(r => (
              <button key={r.value} type="button" onClick={() => set('ratio')(r.value)} aria-pressed={ratio === r.value}
                className={cn('border rounded-md px-2 py-2 min-h-[48px] text-xs touch-manipulation flex flex-col gap-1.5 items-stretch',
                  ratio === r.value ? 'bg-primary/10 border-primary text-primary font-medium' : 'bg-background hover:bg-accent')}>
                <span className="flex gap-1 h-3" aria-hidden="true">
                  {r.parts.map((p, i) => (
                    <span key={i} className={cn('rounded-sm', ratio === r.value ? 'bg-primary/60' : 'bg-muted-foreground/30')} style={{ flex: p }} />
                  ))}
                </span>
                {r.label}
              </button>
            ))}
          </div>
        </FormRow>
      )}

      <FormRow label="Gap" hint="Space between columns.">
        <select value={data.gap || 'normal'} onChange={e => set('gap')(e.target.value)} className={SELECT}>
          <option value="tight">Tight (16px)</option>
          <option value="normal">Normal (32px)</option>
          <option value="wide">Wide (56px)</option>
        </select>
      </FormRow>

      <FormRow label="Vertical align">
        <select value={data.align || 'top'} onChange={e => set('align')(e.target.value)} className={SELECT}>
          <option value="top">Top</option>
          <option value="center">Centre</option>
          <option value="bottom">Bottom</option>
          <option value="stretch">Stretch</option>
        </select>
      </FormRow>

      <FormRow label="Stack on"
        hint="When the block is this narrow or less, the columns go one under the other; the phone preview shows it. A pop-up is at most 720 px wide, so there Phones and tablets always stacks.">
        <select value={data.stackOn || 'mobile'} onChange={e => set('stackOn')(e.target.value)} className={SELECT}>
          <option value="mobile">Phones (700 px wide or less)</option>
          <option value="tablet">Phones and tablets (900 px or less)</option>
          <option value="never">Never (always side by side)</option>
        </select>
      </FormRow>

      {stacks && cols.length > 1 && cols.every(c => c.id != null) && (
        <MobileOrder columns={cols} order={data.mobile_order}
          onChange={ids => set('mobile_order')(ids)} />
      )}

      <FormRow label="Background">
        <select value={data.background || 'default'} onChange={e => set('background')(e.target.value)} className={SELECT}>
          <option value="default">None</option>
          <option value="surface">Subtle</option>
          <option value="accent">Accent</option>
        </select>
      </FormRow>
    </div>
  )
}

// What a column holds, for its row in the phone order.
function columnSummary(col) {
  const blocks = col.blocks || []
  if (!blocks.length) return 'Empty'
  const names = blocks.slice(0, 2).map(b => BLOCK_BY_KEY[b.type]?.label || b.type)
  return names.join(', ') + (blocks.length > 2 ? ` and ${blocks.length - 2} more` : '')
}

// The order the columns stack in: drag a column up or down. The grip is
// touch-none, as the canvas's own handles: with pointer events a touch on a
// touch-manipulation grip scrolls the panel instead of dragging.
function MobileOrder({ columns, order, onChange }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const places = stackOrder(columns, order)
  // The columns as they stack: each column's place, first to last.
  const stacked = columns.map((c, i) => ({ col: c, i })).sort((a, b) => places[a.i] - places[b.i])
  const ids = stacked.map(x => String(x.col.id))
  const asRow = places.every((p, i) => p === i)

  function onDragEnd(e) {
    const { active, over } = e
    if (!over || active.id === over.id) return
    onChange(arrayMove(ids, ids.indexOf(active.id), ids.indexOf(over.id)))
  }

  return (
    <FormRow label="Order when stacked"
      hint="Once stacked (on phones, or tablets too), the columns go top to bottom in this order. Drag a column by its handle.">
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="space-y-1.5" data-testid="columns-mobile-order">
            {stacked.map(({ col, i }) => (
              <OrderRow key={String(col.id)} id={String(col.id)} name={`Column ${i + 1}`}
                where={columnPlace(i, columns.length)} summary={columnSummary(col)} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {!asRow && (
        <button type="button" onClick={() => onChange([])}
          className="mt-1.5 text-sm text-primary underline underline-offset-2 min-h-[48px] touch-manipulation">
          Same as side by side
        </button>
      )}
    </FormRow>
  )
}

function columnPlace(i, n) {
  if (i === 0) return 'left'
  if (i === n - 1) return 'right'
  return n === 3 ? 'middle' : (i === 1 ? 'second' : 'third')
}

function OrderRow({ id, name, where, summary }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('flex items-center gap-2 border rounded-md bg-background pr-3', isDragging && 'shadow-md relative z-10')}>
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={`Move ${name}`}
        className="w-12 h-12 shrink-0 inline-flex items-center justify-center text-muted-foreground cursor-grab touch-none">
        <GripVertical className="w-4 h-4" />
      </button>
      <span className="min-w-0 text-sm">
        <span className="font-medium">{name}</span>
        <span className="text-muted-foreground"> ({where})</span>
        <span className="block text-xs text-muted-foreground truncate">{summary}</span>
      </span>
    </li>
  )
}
