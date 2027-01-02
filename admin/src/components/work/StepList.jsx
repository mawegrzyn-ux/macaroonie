// A process as a list: its parts as tiles, the steps as rows. Steps and parts
// move by their grip, by mouse and by finger, a step into any part; the panel
// beside has Up and Down for the same. While something is dragged the list
// shows where it would land (`moving`); the draft changes once, on the drop.

import { useMemo, useState } from 'react'
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, TouchSensor, closestCenter, pointerWithin, useDroppable, useSensor, useSensors } from '@dnd-kit/core'
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable'
import { CSS } from '@dnd-kit/utilities'
import { GripVertical, Plus, SlidersHorizontal } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn } from '@/components/kit'
import { LIMITS, allSteps, movePart, moveStep, partName, stepNo, timesOf } from '@shared/work/steps.js'
import { StationTag } from './parts'
import { partHint, stepTime } from './workWords'

function Grip({ listeners, attributes, label }) {
  return (
    // kit-ok: a grip
    <button type="button" {...attributes} {...listeners} aria-label={label} className="w-12 h-12 shrink-0 flex items-center justify-center text-muted-foreground cursor-grab active:cursor-grabbing touch-none">
      <GripVertical className="w-4 h-4" />
    </button>
  )
}

function StepRow({ step, no, station, on, canManage, onPick, missing }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: 's:' + step.id, disabled: !canManage })
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid="work-step" data-step={step.id}
      className={cn('flex items-center rounded-lg bg-background', isDragging && 'opacity-40', on && 'ring-2 ring-foreground')}>
      {canManage && <Grip listeners={listeners} attributes={attributes} label={'Move step ' + no} />}
      {/* kit-ok: the whole row is one tap target */}
      <button type="button" onClick={onPick} aria-pressed={on} data-row={step.id} className={cn('flex-1 min-w-0 min-h-[52px] flex flex-wrap items-center gap-x-3 gap-y-1 py-1.5 pr-3 text-left touch-manipulation', !canManage && 'pl-3')}>
        <span className="w-5 text-right text-sm tabular-nums text-muted-foreground">{no}</span>
        <StationTag station={station} />
        <span className={cn('flex-1 min-w-[7rem] text-sm font-medium break-words', !step.words && 'text-amber-800')}>{step.words || 'What happens?'}</span>
        {step.picture && <img src={step.picture} alt="" loading="lazy" className="w-10 h-10 rounded-md border object-cover" />}
        <span className={cn('text-sm tabular-nums whitespace-nowrap', missing ? 'text-amber-800' : 'text-muted-foreground')}>{stepTime(step)}</span>
      </button>
    </div>
  )
}

function Part({ part, index, alone, above, time, on, canManage, onPick, onAdd, children, full }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: 'p:' + part.id, disabled: !canManage })
  const drop = useDroppable({ id: 'e:' + part.id })
  return (
    <section ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} data-testid="work-part" data-part={part.id}
      className={cn('rounded-xl border bg-background', isDragging && 'opacity-40', on && 'ring-2 ring-foreground')}>
      <div className="section-head flex items-center gap-1 pr-2 py-1">
        {canManage && <Grip listeners={listeners} attributes={attributes} label={'Move part ' + (index + 1)} />}
        {/* kit-ok: the part's whole heading is one tap target */}
        <button type="button" disabled={!canManage} onClick={onPick} aria-pressed={on} data-row={part.id} className={cn('flex-1 min-w-0 min-h-[48px] flex items-center gap-3 text-left touch-manipulation', !canManage && 'pl-3')}>
          <span className="flex-1 min-w-0">
            <span className="block text-sm font-semibold break-words">{part.name || (alone ? 'Steps' : 'Part ' + (index + 1))}</span>
            {partHint({ together: part.together, above, time }) && <span className="block text-xs text-muted-foreground font-normal">{partHint({ together: part.together, above, time })}</span>}
          </span>
          {canManage && <SlidersHorizontal className="w-4 h-4 shrink-0 text-muted-foreground" aria-hidden="true" />}
        </button>
      </div>
      <div ref={drop.setNodeRef} className="p-2 pt-0 space-y-1.5">
        {children}
        {canManage && <Btn onClick={onAdd} disabled={full} className="w-full border-dashed" data-testid="work-add-step"><Plus className="w-4 h-4" /> Add a step{part.name ? ' to ' + part.name : ''}</Btn>}
      </div>
    </section>
  )
}

// A step lands between steps, or in a part with none; a part lands between parts.
const collide = args => {
  const step = String(args.active.id).startsWith('s:')
  const kinds = step ? ['s:', 'e:'] : ['p:']
  const droppableContainers = args.droppableContainers.filter(c => kinds.includes(String(c.id).slice(0, 2)))
  const under = step ? pointerWithin({ ...args, droppableContainers }) : []
  const steps = under.filter(c => String(c.id).startsWith('s:'))
  return steps.length ? steps : under.length ? under : closestCenter({ ...args, droppableContainers })
}
const idOf = x => String(x).slice(2)

export function StepList({ doc, stations, problems, picked, onPick, onMove, onAddStep, onAddPart, canManage }) {
  const [moving, setMoving] = useState(null)   // { doc, active }
  const shown = moving?.doc || doc
  const times = useMemo(() => timesOf(shown), [shown])
  const byId = useMemo(() => new Map(stations.map(s => [s.id, s])), [stations])
  const flagged = new Set(problems.filter(p => p.step_id).map(p => p.step_id))
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  /** The doc with what is dragged where it is held over. */
  const landed = (from, active, over) => {
    if (!over || active === over) return from
    if (active.startsWith('p:')) return movePart(from, idOf(active), from.parts.findIndex(p => p.id === idOf(over)))
    const to = over.startsWith('e:') ? from.parts.find(p => p.id === idOf(over)) : from.parts.find(p => p.steps.some(s => s.id === idOf(over)))
    if (!to) return from
    const here = to.steps.findIndex(s => s.id === idOf(active))
    if (over.startsWith('e:')) return here >= 0 ? from : moveStep(from, idOf(active), to.id, to.steps.length)
    return moveStep(from, idOf(active), to.id, to.steps.findIndex(s => s.id === idOf(over)))
  }
  const onDragOver = ({ active, over }) => {
    if (!over || !String(active.id).startsWith('s:')) return
    // Only into another part: within one, the rows make room by themselves.
    setMoving(m => {
      const at = d => d.parts.findIndex(p => p.steps.some(s => s.id === idOf(active.id)))
      const next = landed(m.doc, String(active.id), String(over.id))
      return at(next) === at(m.doc) ? m : { ...m, doc: next }
    })
  }
  const onDragEnd = ({ active, over }) => {
    const next = moving ? landed(moving.doc, String(active.id), over && String(over.id)) : doc
    setMoving(null)
    if (next !== doc) onMove(next)
  }
  const heldStep = moving?.active.startsWith('s:') && allSteps(doc).find(s => s.id === idOf(moving.active))
  const heldName = heldStep ? heldStep.words || 'A step' : moving && partName(doc, idOf(moving.active))
  const full = allSteps(doc).length >= LIMITS.steps
  /** What is heard while it moves by keyboard: names and numbers, never ids. */
  const where = (active, over) => {
    const at = landed(moving?.doc || doc, active, over)
    if (active.startsWith('p:')) return partName(doc, idOf(active)) + ' is now part ' + (at.parts.findIndex(p => p.id === idOf(active)) + 1) + ' of ' + at.parts.length + '.'
    const p = at.parts.find(x => x.steps.some(s => s.id === idOf(active)))
    return 'Now step ' + stepNo(at, idOf(active)) + (at.parts.length > 1 ? ', in ' + partName(at, p.id) : '') + '.'
  }
  const nameOf = id => (id.startsWith('p:') ? partName(doc, idOf(id)) : 'Step ' + stepNo(doc, idOf(id)) + ', ' + (allSteps(doc).find(s => s.id === idOf(id))?.words || 'no words yet'))
  const heard = {
    announcements: {
      onDragStart: ({ active }) => nameOf(String(active.id)) + ' is picked up.',
      onDragOver: ({ active, over }) => (over ? where(String(active.id), String(over.id)) : undefined),
      onDragEnd: ({ active, over }) => (over ? 'Put down. ' + where(String(active.id), String(over.id)) : 'Put back.'),
      onDragCancel: ({ active }) => nameOf(String(active.id)) + ' is back where it was.',
    },
    screenReaderInstructions: { draggable: 'Press space to pick it up, the arrow keys to move it, space again to put it down, or Escape to put it back.' },
  }
  let no = 0

  return (
    <DndContext sensors={sensors} collisionDetection={collide} accessibility={heard} onDragStart={({ active }) => setMoving({ doc, active: String(active.id) })}
      onDragOver={onDragOver} onDragCancel={() => setMoving(null)} onDragEnd={onDragEnd}>
      <SortableContext items={shown.parts.map(p => 'p:' + p.id)} strategy={verticalListSortingStrategy}>
        <div className="space-y-3" data-testid="work-steps">
          {shown.parts.map((part, i) => (
            <Part key={part.id} part={part} index={i} alone={shown.parts.length === 1} above={i ? partName(shown, shown.parts[i - 1].id) : ''} time={times.parts[i]} on={picked === part.id} canManage={canManage}
              onPick={() => onPick(part.id)} onAdd={() => onAddStep(part.id)} full={full}>
              <SortableContext items={part.steps.map(s => 's:' + s.id)} strategy={verticalListSortingStrategy}>
                {part.steps.map(s => (
                  <StepRow key={s.id} step={s} no={++no} station={byId.get(s.station_id)} on={picked === s.id} missing={flagged.has(s.id)} canManage={canManage} onPick={() => onPick(s.id)} />
                ))}
              </SortableContext>
              {!part.steps.length && !canManage && <p className="px-3 py-2 text-sm text-muted-foreground">No steps in it yet.</p>}
            </Part>
          ))}
          {canManage && <Btn kind="quiet" onClick={onAddPart} disabled={doc.parts.length >= LIMITS.parts} data-testid="work-add-part"><Plus className="w-4 h-4" /> Add a part</Btn>}
        </div>
      </SortableContext>
      <DragOverlay dropAnimation={null}>
        {moving && <div className="inline-flex items-center gap-2 rounded-xl bg-foreground text-background px-4 h-12 max-w-[22rem] text-base font-bold shadow-xl"><GripVertical className="w-4 h-4 shrink-0" /><span className="truncate">{heldName}</span></div>}
      </DragOverlay>
    </DndContext>
  )
}
