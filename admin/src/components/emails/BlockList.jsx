// components/emails/BlockList.jsx (emails)
//
// A guest email's blocks as a list (the email designer's spec 4.3): a
// design's blocks, or the look's header or footer. Each row has an
// always-visible 48 px grip, the block's icon, a one-line summary and a
// problem marker; tapping a row opens its settings (BlockInspector) under it.
// A section shows its columns as lists of their own. Blocks are dragged
// within a list, into a column and out of one (website's blockTree.js, the
// page builder's tree helpers, over the same { id, type, data } shape) by
// pointer, touch or keyboard (Space on a grip, the arrows, Space), or put
// somewhere with Move to. What goes where follows shared/emailDesign.js: a
// column takes COLUMN_TYPES, never a section, the details or the footer.
// Each list has its own Add block with the types allowed there.
//
// The drop rule is the page builder's (PageBuilder's handleAnyDragEnd and
// Outline.jsx): dropped on a row, the block goes in that row's place; on a
// column's label row, at the column's end.

import { useState } from 'react'
import {
  DndContext, closestCorners, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors, useDroppable,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import {
  GripVertical, Columns2, Heading, Type, Image as ImageIcon, RectangleHorizontal, Minus, MoveVertical, Table2,
  Stamp, PanelBottom, Plus, AlertCircle, AlertTriangle, X,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  findBlock, listForParent, parentKey, parseParentKey, reorderWithinParent, moveAcrossParents,
  insertAt, removeBlock, patchBlockData, moveTargets, moveToTarget,
} from '@/components/website-builder/blockTree'
import { BLOCK_LABELS, COLUMN_TYPES, newBlock } from '@shared/emailDesign.js'
import { LINK_FIELD } from '@shared/emailRichText.js'
import { BlockInspector } from './BlockInspector'

export const BLOCK_ICONS = {
  columns: Columns2, heading: Heading, text: Type, image: ImageIcon, button: RectangleHorizontal,
  divider: Minus, spacer: MoveVertical, details: Table2, logo: Stamp, footer: PanelBottom,
}

// A rich text tree's words on one line, fields as {key}.
function docWords(doc) {
  const out = []
  const walk = n => {
    if (!n || typeof n !== 'object') return
    if (n.type === 'text') out.push(n.text || '')
    else if (n.type === 'field') out.push('{' + (n.attrs?.key || '') + '}')
    else if (n.type === 'hardBreak') out.push(' ')
    for (const c of n.content || []) walk(c)
    if (['paragraph', 'heading', 'listItem'].includes(n.type)) out.push(' ')
  }
  walk(doc)
  return out.join('').replace(/\s+/g, ' ').trim()
}

/** A block's one-line summary in its row. */
export function blockSummary(block, fields) {
  const d = block.data || {}
  const label = key => (fields || []).find(f => f.key === key)?.label
  const linkWords = l => {
    const m = LINK_FIELD.exec(String(l || '').trim())
    return m ? (label(m[1]) || l) : l
  }
  switch (block.type) {
    case 'columns': {
      const n = d.columns?.length || 1
      return n === 1 ? 'One column' : 'Two columns'
    }
    case 'heading': return d.text?.trim() || 'No words yet'
    case 'text': case 'footer': return docWords(d.doc) || 'No words yet'
    case 'image': return d.alt?.trim() || (d.src ? d.src.split('/').pop() : 'No picture yet')
    case 'button': return [d.label?.trim() || 'No words yet', d.link ? linkWords(d.link) : 'no link'].join(': ')
    case 'divider': return d.thickness === 2 ? 'Thick line' : 'Thin line'
    case 'spacer': return d.height + ' px of space'
    case 'details': return d.heading?.trim() || "The email's details"
    case 'logo': return d.src ? 'A picture of its own' : "The brand's logo"
    default: return ''
  }
}

/**
 * @param blocks     the list (a design's blocks, or the look's header or footer)
 * @param onChange   (blocks) => void
 * @param types      the block types this list's Add block offers at its top level
 * @param listName   what the list is called in Move to ('the email', 'the header')
 * @param ctx        { fields, kind, tokens, readOnly, problems: [{ block, ... }] }
 */
export function BlockList({ blocks, onChange, types, listName, ctx, selectedId, onSelect, testId }) {
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const readOnly = ctx.readOnly

  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    const src = findBlock(blocks, active.id)
    if (!src) return
    const overId = String(over.id)
    const onList = overId.startsWith('col:')
    let dest, at
    if (onList) {
      dest = parseParentKey(overId)
      if (!dest) return
      at = listForParent(blocks, dest).length
    } else {
      const o = findBlock(blocks, over.id)
      if (!o) return
      dest = o.parent
      at = listForParent(blocks, dest).findIndex(b => b.id === over.id)
    }
    // A column takes COLUMN_TYPES only: never a section, the details or the footer.
    if (dest.kind === 'column' && !COLUMN_TYPES.includes(src.block.type)) return
    if (parentKey(src.parent) === parentKey(dest)) {
      if (onList) return
      onChange(reorderWithinParent(blocks, src.parent, active.id, over.id))
    } else {
      onChange(moveAcrossParents(blocks, active.id, src.parent, dest, at))
    }
  }

  function add(parent, type) {
    const data = type === 'details'
      ? { options: Object.fromEntries((ctx.kind?.detail_options || []).map(o => [o.key, !!o.default])) }
      : {}
    const block = newBlock(type, data)
    onChange(insertAt(blocks, parent, null, block))
    onSelect(block.id)
  }

  const rowCtx = {
    ...ctx,
    selectedId,
    onSelect,
    blocks,
    listName,
    add,
    update: (id, data) => onChange(patchBlockData(blocks, id, data)),
    remove: id => { onChange(removeBlock(blocks, id)); onSelect(null) },
    move: (id, target) => onChange(moveToTarget(blocks, id, target)),
  }
  const topTypes = types.filter(t => t !== 'details' || !blocks.some(b => b.type === 'details'))

  return (
    <div data-testid={testId}>
      {blocks.length === 0 && <p className="text-sm text-muted-foreground px-3 py-3">No blocks yet.</p>}
      <DndContext sensors={sensors} collisionDetection={closestCorners} onDragEnd={onDragEnd}>
        <SortableContext id={'email:top'} items={blocks.map(b => b.id)} strategy={verticalListSortingStrategy}>
          {blocks.map(b => <Row key={b.id} block={b} depth={0} ctx={rowCtx} />)}
        </SortableContext>
      </DndContext>
      {!readOnly && <AddBlock types={topTypes} onAdd={type => add({ kind: 'top' }, type)} label="Add block" testId={testId && testId + '-add'} />}
    </div>
  )
}

function Marker({ problems }) {
  if (!problems.length) return null
  const error = problems.some(p => p.level === 'error')
  return error
    ? <AlertCircle className="w-4 h-4 shrink-0 text-destructive" aria-label="Has a problem" data-problem="error" />
    : <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" aria-label="Has a warning" data-problem="warning" />
}

function Row({ block, depth, ctx, inColumn = false }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: block.id, disabled: ctx.readOnly })
  const Icon = BLOCK_ICONS[block.type] || Type
  const label = BLOCK_LABELS[block.type] || block.type
  const selected = ctx.selectedId === block.id
  const problems = (ctx.problems || []).filter(p => p.block === block.id)
  const cols = block.type === 'columns' ? (block.data?.columns || []) : null
  // A block in one of this section's columns: its settings open under the section.
  const child = cols && cols.flatMap(c => c.blocks || []).find(b => b.id === ctx.selectedId)
  const inspector = b => (
    <BlockInspector key={b.id} block={b} onChange={data => ctx.update(b.id, data)}
      ctx={{
        ...ctx,
        problems: (ctx.problems || []).filter(p => p.block === b.id),
        targets: moveTargets(ctx.blocks, b.id),
        onMove: target => ctx.move(b.id, target),
        onDelete: () => ctx.remove(b.id),
      }} />
  )
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.5 : 1 }}
      data-testid="email-block" data-block-id={block.id} data-type={block.type}>
      <div className={cn('flex items-center gap-1 pr-2 min-h-[48px] border-b', selected ? 'bg-primary/10' : 'bg-background')}
        style={{ paddingLeft: depth * 16 }}>
        <button type="button" {...attributes} {...listeners} aria-label={'Drag to move the ' + label.toLowerCase()}
          disabled={ctx.readOnly}
          className="w-12 h-12 shrink-0 inline-flex items-center justify-center text-muted-foreground cursor-grab touch-none disabled:cursor-default disabled:opacity-40">
          <GripVertical className="w-4 h-4" />
        </button>
        <button type="button" onClick={() => ctx.onSelect(selected ? null : block.id)} aria-expanded={selected}
          data-testid="email-block-open"
          className="flex-1 min-w-0 flex items-center gap-2 text-left min-h-[48px] touch-manipulation">
          <Icon className={cn('w-4 h-4 shrink-0', selected ? 'text-primary' : 'text-muted-foreground')} />
          <span className="flex-1 min-w-0">
            <span className={cn('block text-sm truncate', selected && 'font-semibold text-primary')}>{label}</span>
            <span className="block text-[11px] text-muted-foreground truncate">{blockSummary(block, ctx.fields)}</span>
          </span>
          <Marker problems={problems} />
        </button>
      </div>
      {selected && !inColumn && inspector(block)}
      {cols && cols.map((col, i) => (
        <ColumnList key={col.id} section={block} col={col} index={i} count={cols.length} depth={depth + 1} ctx={ctx} />
      ))}
      {child && inspector(child)}
    </div>
  )
}

function ColumnList({ section, col, index, count, depth, ctx }) {
  const parent = { kind: 'column', blockId: section.id, columnId: col.id }
  const { setNodeRef, isOver } = useDroppable({ id: parentKey(parent), disabled: ctx.readOnly })
  const list = col.blocks || []
  return (
    <div data-testid="email-column" data-column={index + 1}>
      <div ref={setNodeRef}
        className={cn('flex items-center min-h-[40px] text-xs text-muted-foreground pr-2 border-b border-dashed', isOver && 'bg-primary/10 text-primary')}
        style={{ paddingLeft: 12 + depth * 16 }}>
        {count > 1 ? 'Column ' + (index + 1) : 'Column'}
        {!list.length && <span className="ml-1 italic">(empty: drag a block here)</span>}
      </div>
      <SortableContext id={'email:' + parentKey(parent)} items={list.map(b => b.id)} strategy={verticalListSortingStrategy}>
        {list.map(b => <Row key={b.id} block={b} depth={depth + 1} ctx={ctx} inColumn />)}
      </SortableContext>
      {!ctx.readOnly && (
        <div style={{ paddingLeft: depth * 16 }}>
          <AddBlock types={COLUMN_TYPES} onAdd={type => ctx.add(parent, type)}
            label={count > 1 ? 'Add to column ' + (index + 1) : 'Add to the section'} small />
        </div>
      )}
    </div>
  )
}

/** Add block: the types allowed in this list, as 48 px buttons on the page. */
function AddBlock({ types, onAdd, label, small = false, testId }) {
  const [open, setOpen] = useState(false)
  if (!types.length) return null
  return (
    <div className={cn('px-2', small ? 'py-1 border-b' : 'py-2')} data-testid={testId}>
      <button type="button" onClick={() => setOpen(o => !o)} aria-expanded={open}
        className={cn('min-h-[48px] px-3 rounded-md text-sm inline-flex items-center gap-1.5 touch-manipulation',
          small ? 'text-muted-foreground hover:text-foreground hover:bg-accent' : 'border border-dashed w-full justify-center hover:bg-accent')}>
        {open ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}{open ? 'Close' : label}
      </button>
      {open && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 mt-1" role="group" aria-label={label}>
          {types.map(t => {
            const Icon = BLOCK_ICONS[t] || Type
            return (
              <button key={t} type="button" onClick={() => { setOpen(false); onAdd(t) }} data-add={t}
                className="min-h-[48px] px-2 rounded-md border bg-background text-sm inline-flex items-center gap-1.5 hover:bg-accent touch-manipulation">
                <Icon className="w-4 h-4 text-muted-foreground shrink-0" />{BLOCK_LABELS[t]}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
