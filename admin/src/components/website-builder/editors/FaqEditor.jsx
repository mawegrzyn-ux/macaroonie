// Editor for the FAQ block: the questions and answers, in the order they
// show. Drag a question by its handle to move it (design rule 3). An
// answer is plain text; a link in it is written [words](address), which
// "Add a link" writes for you (shared/faqBlock.js draws it on the site and
// the canvas).
import { useState } from 'react'
import {
  DndContext, closestCenter, PointerSensor, TouchSensor, KeyboardSensor, useSensor, useSensors,
} from '@dnd-kit/core'
import {
  SortableContext, verticalListSortingStrategy, useSortable, arrayMove, sortableKeyboardCoordinates,
} from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Link2, Plus, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { faqLink } from '@shared/faqBlock.js'
import { FormRow } from '../shared'
import { LinkPicker } from '../LinkPicker'

const INPUT = 'w-full text-sm border rounded-md px-2 bg-background min-h-[48px] touch-manipulation'

export function FaqEditor({ data, onChange }) {
  const items = Array.isArray(data.items) ? data.items : []
  const set = (next) => onChange({ ...data, ...next })
  const setItem = (i, patch) => set({ items: items.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
  // The questions carry no ids: a row is known by its place while dragging.
  const ids = items.map((_, i) => 'faq-' + i)
  // The question whose Add a link box is open, by place and the number of
  // questions then: closed when the list is reordered or a question added
  // or removed (here, on the canvas or by Undo), so the box (and what is
  // typed in it) never moves under another question.
  const [linkingAt, setLinkingAt] = useState(null)
  const openAt = linkingAt && linkingAt.count === items.length ? linkingAt.at : null
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  function onDragEnd({ active, over }) {
    if (!over || active.id === over.id) return
    setLinkingAt(null)
    set({ items: arrayMove(items, ids.indexOf(active.id), ids.indexOf(over.id)) })
  }

  return (
    <div className="space-y-3">
      <FormRow label="Heading">
        <input value={data.heading || ''} onChange={e => set({ heading: e.target.value })} className={INPUT} />
      </FormRow>
      <p className="text-xs text-muted-foreground">
        Drag a question by its handle to move it. Search engines read the questions and answers too.
      </p>
      <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="space-y-2" data-testid="faq-items">
            {items.map((qa, i) => (
              <FaqRow key={ids[i]} id={ids[i]} n={i + 1} qa={qa}
                linking={openAt === i} onLinking={on => setLinkingAt(on ? { at: i, count: items.length } : null)}
                onPatch={patch => setItem(i, patch)}
                onRemove={() => { setLinkingAt(null); set({ items: items.filter((_, j) => j !== i) }) }} />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      <button type="button" onClick={() => set({ items: [...items, { q: '', a: '' }] })}
        className="inline-flex items-center gap-1 text-sm text-primary min-h-[48px] px-1 touch-manipulation">
        <Plus className="w-4 h-4" /> Add a question
      </button>
    </div>
  )
}

function FaqRow({ id, n, qa, linking, onLinking, onPatch, onRemove }) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({ id })
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn('border rounded-md bg-muted/20 flex', isDragging && 'shadow-md relative z-10 bg-background')}>
      {/* touch-none, as the canvas's handles: a touch-manipulation grip scrolls the panel instead. */}
      <button type="button" ref={setActivatorNodeRef} {...attributes} {...listeners}
        aria-label={`Move question ${n}`}
        className="w-12 shrink-0 inline-flex items-start justify-center pt-3 text-muted-foreground cursor-grab touch-none">
        <GripVertical className="w-4 h-4" />
      </button>
      <div className="flex-1 min-w-0 py-2 pr-2 space-y-1.5">
        <input value={qa.q || ''} placeholder="Question" aria-label={`Question ${n}`}
          onChange={e => onPatch({ q: e.target.value })}
          className={cn(INPUT, 'font-medium')} />
        <textarea value={qa.a || ''} placeholder="Answer" rows={3} aria-label={`Answer ${n}`}
          onChange={e => onPatch({ a: e.target.value })}
          className="w-full text-sm border rounded-md px-2 py-2 bg-background touch-manipulation" />
        {linking ? (
          <AddLink onCancel={() => onLinking(false)}
            onAdd={text => { onPatch({ a: (qa.a || '').replace(/\s*$/, '') + ((qa.a || '').trim() ? ' ' : '') + text }); onLinking(false) }} />
        ) : (
          <p className="text-[11px] text-muted-foreground">
            A link in an answer is written [words](address), such as [our menu](/menu).
          </p>
        )}
        <div className="flex flex-wrap justify-between gap-2">
          {!linking && (
            <button type="button" onClick={() => onLinking(true)}
              className="inline-flex items-center gap-1 text-sm text-primary min-h-[48px] px-1 touch-manipulation">
              <Link2 className="w-4 h-4" /> Add a link
            </button>
          )}
          <button type="button" onClick={onRemove}
            className="ml-auto inline-flex items-center gap-1 text-sm text-destructive min-h-[48px] px-2 touch-manipulation">
            <Trash2 className="w-4 h-4" /> Remove
          </button>
        </div>
      </div>
    </li>
  )
}

// The words and where they go: added to the end of the answer as
// [words](address).
function AddLink({ onAdd, onCancel }) {
  const [words, setWords] = useState('')
  const [href, setHref] = useState('')
  const text = faqLink(words, href)
  return (
    <div className="rounded-md border bg-background p-2 space-y-1.5" data-testid="faq-add-link">
      <input value={words} onChange={e => setWords(e.target.value)} placeholder="Words to show, such as our menu"
        aria-label="Link words" className={INPUT} />
      <LinkPicker value={href} onChange={setHref} />
      <div className="flex gap-2 justify-end">
        <button type="button" onClick={onCancel}
          className="text-sm text-muted-foreground min-h-[48px] px-3 touch-manipulation">Cancel</button>
        <button type="button" disabled={!text} onClick={() => onAdd(text)}
          className="text-sm font-medium bg-primary text-primary-foreground rounded-md min-h-[48px] px-4 disabled:opacity-50 touch-manipulation">
          Add to the answer
        </button>
      </div>
    </div>
  )
}
