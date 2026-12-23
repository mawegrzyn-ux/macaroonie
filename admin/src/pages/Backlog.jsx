// src/pages/Backlog.jsx
//
// The Backlog (/backlog): the platform's development board, for platform
// admins only. Five columns; an item is dragged by its grip to another place
// or column (an empty one too) and opened with a tap. What a drop sends is
// movesFor() in components/platform/feedbackWords.js: the move route's number
// is a sort order, not a place.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { DndContext, DragOverlay, PointerSensor, TouchSensor, useDroppable, useSensor, useSensors, closestCorners, pointerWithin } from '@dnd-kit/core'
import { SortableContext, verticalListSortingStrategy, useSortable } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Loader2, Lock, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { backlogSentence, boardAfter, movesFor } from '@/components/platform/feedbackWords'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Modal, NumberBox, PageHeader, Pick, inputCls } from '@/components/kit'

const COLUMNS = [
  { status: 'backlog',     label: 'Backlog' },
  { status: 'todo',        label: 'To do' },
  { status: 'in_progress', label: 'In progress' },
  { status: 'in_review',   label: 'In review' },
  { status: 'done',        label: 'Done' },
]
const TYPES = [['epic', 'Epic'], ['story', 'Story'], ['task', 'Task'], ['bug', 'Bug'], ['spike', 'Spike']].map(([value, label]) => ({ value, label }))
const PRIORITIES = [['critical', 'Critical'], ['high', 'High'], ['medium', 'Medium'], ['low', 'Low']].map(([value, label]) => ({ value, label }))
const PRIORITY_TONE = { critical: 'late', high: 'due', medium: 'plain', low: 'plain' }
const named = (list, value) => list.find(x => x.value === value)?.label ?? value

function CardBody({ item }) {
  return (
    <>
      <span className="block text-sm font-semibold break-words line-clamp-4">{item.title}</span>
      <span className="flex flex-wrap items-center gap-1.5 mt-2">
        <Chip tone={item.type === 'bug' ? 'late' : 'info'}>{named(TYPES, item.type)}</Chip>
        <Chip tone={PRIORITY_TONE[item.priority]}>{named(PRIORITIES, item.priority)}</Chip>
        {item.story_points != null && <span className="text-xs text-muted-foreground">{item.story_points} {item.story_points === 1 ? 'point' : 'points'}</span>}
      </span>
      {item.labels?.length > 0 && <span className="block text-xs text-muted-foreground mt-1 break-words">{item.labels.join(', ')}</span>}
    </>
  )
}

function ItemCard({ item, onOpen, locked }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: item.id, data: { status: item.status }, disabled: locked })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid="backlog-item"
      className={cn('flex items-start rounded-lg border bg-background', isDragging && 'opacity-40')}>
      {/* kit-ok: the grip of a board with columns, which SortableRows doesn't draw */}
      <button type="button" {...attributes} {...listeners} aria-label={'Drag ' + item.title}
        className="w-11 h-12 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-none">
        <GripVertical className="w-4 h-4" />
      </button>
      {/* kit-ok: the rest of the card opens the item */}
      <button type="button" onClick={() => onOpen(item)} className="flex-1 min-w-0 min-h-[48px] py-3 pr-3 text-left touch-manipulation">
        <CardBody item={item} />
      </button>
    </div>
  )
}

function Column({ column, items, onOpen, locked }) {
  const { setNodeRef, isOver } = useDroppable({ id: 'column:' + column.status, data: { status: column.status } })
  return (
    <section className="flex flex-col w-72 shrink-0" aria-label={column.label}>
      <h2 className="flex items-baseline gap-2 mb-2 px-1 text-base font-bold">{column.label} <span className="text-sm font-normal text-muted-foreground tabular-nums">{items.length}</span></h2>
      <div ref={setNodeRef} data-testid={'backlog-column-' + column.status}
        className={cn('flex-1 min-h-[8rem] space-y-2 rounded-xl bg-accent p-2', isOver && 'ring-2 ring-foreground/30')}>
        <SortableContext items={items.map(i => i.id)} strategy={verticalListSortingStrategy}>
          {items.map(item => <ItemCard key={item.id} item={item} onOpen={onOpen} locked={locked} />)}
        </SortableContext>
        {!items.length && <p className="text-sm text-muted-foreground text-center py-8">Drag an item here</p>}
      </div>
    </section>
  )
}

function ItemWindow({ item, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [title, setTitle] = useState(item?.title ?? '')
  const [description, setDescription] = useState(item?.description ?? '')
  const [type, setType] = useState(item?.type ?? 'task')
  const [priority, setPriority] = useState(item?.priority ?? 'medium')
  const [labels, setLabels] = useState((item?.labels ?? []).join(', '))
  const [points, setPoints] = useState(item?.story_points ?? null)
  const done = { onSuccess: onClose, onSettled: () => qc.invalidateQueries({ queryKey: ['backlog'] }) }
  const body = {
    title: title.trim(), description: description.trim() || null, type, priority,
    labels: labels.split(',').map(l => l.trim()).filter(Boolean), story_points: points || null,
  }
  const before = item ?? { title: '', type: 'task', priority: 'medium' }
  const dirty = Object.keys(body).some(k => String(body[k] || '') !== String(before[k] || ''))
  const save = useMutation({
    mutationFn: () => (item ? api.patch('/backlog/' + item.id, body) : api.post('/backlog', body)),
    ...done,
  })
  const remove = useMutation({ mutationFn: () => api.delete('/backlog/' + item.id), ...done })
  const busy = save.isPending || remove.isPending
  return (
    <Modal title={item ? 'Change an item' : 'New item'} onClose={onClose} dirty={dirty}
      footer={<>
        <Btn kind="main" type="submit" form="backlog-item" busy={save.isPending} disabled={!title.trim() || busy}>{item ? 'Save changes' : 'Add the item'}</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {item && <span className="ml-auto"><ConfirmDelete text="Delete" label={'Delete ' + item.title} confirmLabel="Yes, delete it" disabled={busy} onConfirm={() => remove.mutate()} /></span>}
      </>}>
      <form id="backlog-item" className="space-y-4" onSubmit={e => { e.preventDefault(); if (title.trim() && !busy) save.mutate() }}>
        <Field label="Title"><input value={title} onChange={e => setTitle(e.target.value)} maxLength={300} className={inputCls} /></Field>
        <Field label="Details (optional)"><textarea value={description} onChange={e => setDescription(e.target.value)} rows={5} className={cn(inputCls, 'h-auto py-2')} /></Field>
        <div className="grid sm:grid-cols-2 gap-4">
          <Field label="Kind"><Pick value={type} onChange={setType} options={TYPES} className="w-full" /></Field>
          <Field label="Priority"><Pick value={priority} onChange={setPriority} options={PRIORITIES} className="w-full" /></Field>
          <Field label="Labels (optional)" hint="With a comma between them."><input value={labels} onChange={e => setLabels(e.target.value)} className={inputCls} placeholder="frontend, api" /></Field>
          <Field label="Story points (optional)"><NumberBox value={points} onChange={setPoints} max={100} ariaLabel="Story points" /></Field>
        </div>
        <ErrorNote error={save.error || remove.error} />
      </form>
    </Modal>
  )
}

// What is under the pointer: a card, else its column (below its last card, or
// an empty one). The keyboard has no pointer: the nearest then.
function under(args) {
  const hits = pointerWithin(args)
  const card = hits.find(h => !String(h.id).startsWith('column:'))
  return card ? [card] : hits.length ? hits : closestCorners(args)
}

const none = Object.fromEntries(COLUMNS.map(c => [c.status, []]))

export default function Backlog() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const [dragged, setDragged] = useState(null)
  const [open, setOpen] = useState(null)   // an item, or 'new'
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 200, tolerance: 5 } }),
  )
  const { data, isLoading, error } = useQuery({ queryKey: ['backlog'], queryFn: () => api.get('/backlog'), enabled: !!me?.is_platform_admin })
  const board = data || none
  const move = useMutation({
    mutationFn: async ({ moves, status }) => { for (const m of moves) await api.patch('/backlog/' + m.id + '/move', { status, sort_order: m.sort_order }) },
    onMutate: ({ item, status, place }) => qc.setQueryData(['backlog'], old => (old ? boardAfter(old, item, status, place) : old)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['backlog'] }),
  })
  const find = id => Object.values(board).flat().find(i => i.id === id)

  function drop({ active, over }) {
    setDragged(null)
    const item = find(active.id)
    if (!over || !item || active.id === over.id) return
    const status = over.data.current?.status ?? item.status
    const column = board[status] ?? []
    const at = column.findIndex(i => i.id === over.id)
    const place = at >= 0 ? at : column.filter(i => i.id !== item.id).length
    move.mutate({ item, status, place, moves: movesFor(column, item.id, place) })
  }

  if (!me) return null
  if (!me.is_platform_admin) {
    return (
      <div className="h-full flex flex-col overflow-hidden">
        <PageHeader title="Backlog" />
        <div className="px-4 sm:px-6"><div className="max-w-3xl"><EmptyPage icon={Lock} title="The Backlog is for platform admins" text="To ask for something, use Feature requests. To say something is wrong, use Report a problem." /></div></div>
      </div>
    )
  }
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Backlog" says={data ? backlogSentence(data) : ' '}>
        <Btn kind="main" onClick={() => setOpen('new')}><Plus className="w-4 h-4" /> New item</Btn>
      </PageHeader>
      <div className="px-4 sm:px-6 space-y-3 empty:hidden">
        <ErrorNote error={error} />
        {move.error && <ErrorNote error={'That item may not be where you dropped it. ' + move.error.message} />}
        {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      </div>
      {data && (
        <DndContext sensors={sensors} collisionDetection={under} onDragStart={e => setDragged(find(e.active.id))} onDragCancel={() => setDragged(null)} onDragEnd={drop}>
          <div className="flex-1 overflow-auto px-4 sm:px-6 pt-1 pb-10">
            <div className="flex gap-4 min-h-full w-max">
              {COLUMNS.map(c => <Column key={c.status} column={c} items={board[c.status] ?? []} onOpen={setOpen} locked={move.isPending} />)}
            </div>
          </div>
          <DragOverlay>
            {dragged && <div className="w-72 rounded-lg border bg-background p-3 shadow-xl"><CardBody item={dragged} /></div>}
          </DragOverlay>
        </DndContext>
      )}
      {open && <ItemWindow item={open === 'new' ? null : open} onClose={() => setOpen(null)} />}
    </div>
  )
}
