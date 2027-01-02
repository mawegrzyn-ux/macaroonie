// The store designer's rooms, walls and levels (pages/StoreDesigner.jsx): what to
// add, what is picked with its sizes, and the list of levels. The rules are
// shared/scene/rooms.js and levelEdit.js. Lengths are typed in metres, the
// rest in centimetres; a number is taken when the box is left or Enter is
// pressed, as half a number would make half a room.

import { useState } from 'react'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, FileUp, Layers, Plus, Trash2 } from 'lucide-react'
import { Btn, ConfirmDelete, Field, IconBtn, NumberBox, Pick, Section, SortableRows, inputCls } from '@/components/kit'
import { GRID } from '@shared/scene/edit.js'
import { addLevel, changeLevel, copyLevel, growLevel, orderLevels, removeLevel, whatIsOn } from '@shared/scene/levelEdit.js'
import { closeGap, gapsOf } from '@shared/scene/pieceEdit.js'
import { MAX_LEVELS, groundOf, levelOf } from '@shared/scene/levels.js'
import { ROOM_SHAPES, addCorner, addRoom, addWall, bowSide, changeRoom, changeWall, insideAngle, longSide, moveCorner, moveRoom, moveSide, moveWallEnd, outlineOf, removeCorner, removeRoom, removeWall, roomOf, roundCorner, slantOf, splitWall, thingsIn, turnSide, wallById, wallOff, wallsAlong, wallsOf } from '@shared/scene/rooms.js'
import { areaOf, far, sidesOf } from '@shared/scene/shape.js'
import { Colour, FinishPick, WallLook } from './finishes'
import { Styles } from './styles'
import { CEILINGS } from '@shared/scene/finishes.js'

const CEILING_COLOURS = { plaster: 0xf0ebe0, panels: 0xf1efe9, open: 0x2a2b2e }
/** A room's ceiling: seen only by who walks inside. */
function Ceiling({ value, onChange }) {
  return (
    <>
      <Field label="Ceiling" hint="Seen when you walk inside. From above it is left out."><Pick className="w-full" value={value?.look || ''} onChange={look => onChange(look ? { look } : undefined)} options={[{ value: '', label: 'None' }, ...Object.entries(CEILINGS).map(([v, label]) => ({ value: v, label }))]} data-testid="ceiling" /></Field>
      {value && CEILING_COLOURS[value.look] != null && <Colour few label="Colour of the ceiling" value={value.colour ?? null} onChange={colour => onChange({ look: value.look, ...(colour == null ? {} : { colour }) })} />}
    </>
  )
}

/** Said when a change to the rooms can't be made. */
export const ROOM_FULL = 'That doesn\'t fit. A floor can be 40 metres across at most, with 60 rooms, 400 walls and 400 things, and a side or a wall needs room for what you asked. Nothing was changed.'

/** A number taken when it is finished: `per` is how many millimetres one of it is. */
export function Typed({ label, hint, value, per = 10, decimals = 0, min = 0, max = 2000, act, onSet }) {
  const now = Math.round(value / per * 10 ** decimals) / 10 ** decimals
  const [typed, setTyped] = useState(null)
  const take = () => { if (typed != null && typed !== now) onSet(typed * per); setTyped(null) }
  return (
    <Field label={label} hint={hint}>
      <span className="flex flex-wrap items-center gap-2" onBlur={act ? undefined : take} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); take() } }}>
        <NumberBox value={typed ?? now} decimals={decimals} min={min} max={max} className={act ? 'w-24' : 'w-full'} onChange={setTyped} />
        {act && <Btn onClick={() => { onSet((typed ?? now) * per); setTyped(null) }}>{act}</Btn>}
      </span>
    </Field>
  )
}
const Nudge = ({ onMove }) => (
  <Field label="Move it 5 cm" group>
    <div className="flex">
      <IconBtn icon={ArrowLeft} label="Left" onClick={() => onMove([-GRID, 0])} /><IconBtn icon={ArrowUp} label="Up" onClick={() => onMove([0, -GRID])} />
      <IconBtn icon={ArrowDown} label="Down" onClick={() => onMove([0, GRID])} /><IconBtn icon={ArrowRight} label="Right" onClick={() => onMove([GRID, 0])} />
    </div>
  </Field>
)

// Pieces of wall with a shape of their own, which are things on the plan (things.js).
const PIECES = [['wall-above', 'A wall shaped from above'], ['wall-front', 'A wall shaped from its front']]
/** Rooms and walls to add to a level. onThing(key): a thing of the list. onDraw(): corner by corner on the plan. */
export function AddRooms({ plan, level, busy, onAdded, onDraw, onDrawing, onFull, onThing }) {
  const sizes = { wide: 5000, deep: 4000 }
  const room = shape => { const { plan: next, id } = addRoom(plan, level, outlineOf(shape, shape === 'round' || shape === 'many' ? { wide: 5000, deep: 5000 } : sizes)); if (id) onAdded(next, { kind: 'room', room: id }); else onFull() }
  function wall() {
    const first = plan.rooms.find(r => r.level === level)
    if (!first) return
    // Across the middle of the first room, two metres long.
    const mid = [0, 1].map(k => first.outline.reduce((n, p) => n + p[k], 0) / first.outline.length)
    const { plan: next, id } = addWall(plan, level, [[mid[0] - 1000, mid[1]], [mid[0] + 1000, mid[1]]])
    if (id) onAdded(next, { kind: 'wall', wall: id })
    else onFull()
  }
  return (
    <div className="flex flex-wrap gap-2 min-[960px]:flex-col min-[960px]:flex-nowrap overflow-y-auto min-h-0" data-testid="designer-add-rooms">
      <Btn kind="next" disabled={busy} onClick={onDraw} className="justify-start text-left">Draw a room</Btn>
      <Btn disabled={busy} onClick={onDrawing} className="justify-start text-left" data-testid="rooms-from-drawing"><FileUp className="w-4 h-4" /> From a drawing</Btn>
      {ROOM_SHAPES.map(s => <Btn key={s.value} disabled={busy} onClick={() => room(s.value)} className="justify-start text-left"><Plus className="w-4 h-4" /> {s.label}</Btn>)}
      <Btn onClick={wall} disabled={busy || !plan.rooms.some(r => r.level === level)} className="justify-start text-left"><Plus className="w-4 h-4" /> A wall in a room</Btn>
      {PIECES.map(([key, label]) => <Btn key={key} onClick={() => onThing(key)} disabled={busy || !plan.rooms.some(r => r.level === level)} className="justify-start text-left" data-testid={'add-' + key}><Plus className="w-4 h-4" /> {label}</Btn>)}
    </div>
  )
}

/** What would close a gap beside a wall that leans: a piece of wall each. */
function Gaps({ wall, plan, onPlan }) {
  const gaps = gapsOf(plan, wall.id)
  if (!gaps.length) return null
  return (
    <Field label={wall.lean ? 'Close the gap this leaning wall leaves' : 'Close the gap to the leaning wall'} group hint="Left and right are as seen from inside. It adds a piece of wall, made of what stands beside it: tap that to change it.">
      <div className="flex flex-wrap gap-2" data-testid="wall-gaps">{gaps.map(g => <Btn key={g.key} onClick={() => onPlan(closeGap(plan, wall.id, g.key).plan)} data-testid={'gap-' + g.key}>{g.label}</Btn>)}</div>
    </Field>
  )
}

function Look({ wall, plan, onPlan }) {
  const [low, high] = wall.z || [0, 2600]
  const set = patch => onPlan(changeWall(plan, wall.id, patch))
  return (
    <>
      <Gaps wall={wall} plan={plan} onPlan={onPlan} />
      <WallLook walls={[wall]} plan={plan} onPlan={onPlan} />
      <div className="grid grid-cols-2 gap-3">
        <Typed label="From the floor, cm" value={low} max={1900} onSet={v => set({ z: [Math.min(v, high - 50), high] })} />
        <Typed label="Up to, cm" value={high} min={5} max={2000} onSet={v => set({ z: [Math.min(low, v - 50), v] })} />
        <Typed label="Thickness, cm" value={wall.thick || 100} min={2} max={100} onSet={v => set({ thick: Math.max(20, v) })} />
      </div>
    </>
  )
}

/** What of the rooms is picked. onPart(part): another. onThing(key, room): a thing of the list goes in the middle of it. */
export function PickedPart({ plan, part, onPlan, onPart, onThing, onDone }) {
  const done = <Btn onClick={onDone}>Done</Btn>
  if (part.kind === 'wall') return <PickedWall key={part.wall} plan={plan} wall={wallById(plan, part.wall)} onPlan={onPlan} onPart={onPart} done={done} />
  const room = roomOf(plan, part.room)
  const { outline } = room
  const n = outline.length
  const whole = () => onPart({ kind: 'room', room: room.id })
  if (part.kind === 'corner') {
    const p = outline[part.i]
    return (
      <Section title="Corner" testid="designer-corner" hint={`${insideAngle(outline, part.i)} degrees inside. Drag it on the plan, or move it here.`} actions={<><Btn onClick={whole}>The whole room</Btn>{done}</>}>
        <Nudge onMove={([x, y]) => onPlan(moveCorner(plan, room.id, part.i, [p[0] + x, p[1] + y]))} />
        <Typed label="Round it off, radius in cm" hint="Made of short straight walls." value={1000} min={10} act="Round it" onSet={v => { const next = roundCorner(plan, room.id, part.i, v); onPlan(next); if (next !== plan) whole() }} />
        <Btn disabled={n <= 3} onClick={() => { onPlan(removeCorner(plan, room.id, part.i)); whole() }}><Trash2 className="w-4 h-4" /> Take this corner out</Btn>
      </Section>
    )
  }
  if (part.kind === 'side') {
    const side = sidesOf(outline)[part.i]
    const walls = wallsAlong(plan, room.id, part.i)
    return (
      <>
        <Section title="Side of the room" testid="designer-side" hint="Drag it on the plan to push the wall in or out." actions={<><Btn onClick={whole}>The whole room</Btn>{done}</>}>
          <div className="grid grid-cols-2 gap-3">
            <Typed label="Length, metres" value={far(...side)} per={1000} decimals={2} min={0.1} max={39} onSet={v => onPlan(longSide(plan, room.id, part.i, v))} />
            <Typed label="Angle, degrees" hint="Inside the room, at its first corner." value={insideAngle(outline, part.i)} per={1} decimals={1} min={5} max={355} onSet={v => onPlan(turnSide(plan, room.id, part.i, v))} />
          </div>
          <Typed label="Push it out, cm" hint="Under 0 pushes it in." value={0} min={-2000} act="Push" onSet={v => v && onPlan(moveSide(plan, room.id, part.i, v))} />
          <Typed label="Curve it, cm at the middle" hint="How far it bows out; under 0, in. Made of short straight walls." value={500} min={-1500} act="Curve" onSet={v => { const next = bowSide(plan, room.id, part.i, v); onPlan(next); if (next !== plan) whole() }} />
          <Btn onClick={() => { const next = addCorner(plan, room.id, part.i); onPlan(next); if (next !== plan) onPart({ kind: 'corner', room: room.id, i: part.i + 1 }) }}><Plus className="w-4 h-4" /> Add a corner in it</Btn>
        </Section>
        <Section title={walls.length > 1 ? 'Its walls' : 'Its wall'} hint={walls.length ? null : 'This side is open.'}>
          {!walls.length && <Btn onClick={() => onPlan(wallOff(plan, room.id, part.i).plan)}><Plus className="w-4 h-4" /> Put a wall there</Btn>}
          {walls.map(w => (
            <div key={w.id} className="space-y-4 border-b last:border-0 pb-4 last:pb-0">
              {walls.length > 1 && <p className="text-sm font-semibold">{(far(...w.line) / 1000).toFixed(2)} m long</p>}
              <Look wall={w} plan={plan} onPlan={onPlan} />
              <div className="flex flex-wrap gap-2"><Btn onClick={() => onPlan(splitWall(plan, w.id))}>Split it in two</Btn><Btn onClick={() => onPlan(removeWall(plan, w.id))}><Trash2 className="w-4 h-4" /> Take it off</Btn></div>
            </div>
          ))}
        </Section>
      </>
    )
  }
  const own = wallsOf(plan, room).filter(w => !w.inner)
  const things = thingsIn(plan, room).length
  return (
    <Section title={room.name || 'Room'} testid="designer-room" hint={`${(areaOf(outline) / 1e6).toFixed(1)} square metres, ${n} corners.`} actions={done}>
      <Field label="Name"><input value={room.name || ''} maxLength={60} placeholder="Kitchen, terrace..." onChange={e => onPlan(changeRoom(plan, room.id, { name: e.target.value }))} className={inputCls} /></Field>
      <FinishPick label="Floor" on="floor" value={room.floor || 'stone'} onChange={floor => onPlan(changeRoom(plan, room.id, { floor }))} testid="finish-floor" />
      <Field label="A hole in it, or a part that is higher" group hint="Move it and change its size after.">
        <div className="flex flex-wrap gap-2"><Btn onClick={() => onThing('void', room)} data-testid="room-hole">Cut a hole in this floor</Btn><Btn onClick={() => onThing('platform', room)} data-testid="room-raise">Raise part of this floor</Btn></div>
      </Field>
      <Ceiling value={room.ceiling} onChange={ceiling => onPlan(changeRoom(plan, room.id, { ceiling }))} />
      <Styles plan={plan} level={room.level} room={room} onPlan={onPlan} />
      {own.length > 0 && <div className="border-t pt-4"><WallLook label="All its walls" walls={own} plan={plan} onPlan={onPlan} /></div>}
      <Field label="A corner or a side of it" hint="Or tap it on the plan. The + in a side adds a corner.">
        <Pick className="w-full" value="" onChange={v => { const [kind, i] = v.split(':'); if (kind) onPart({ kind, room: room.id, i: +i }) }}
          options={[{ value: '', label: 'Pick one' }, ...sidesOf(outline).map((s, i) => ({ value: 'side:' + i, label: `Side ${i + 1}, ${(far(...s) / 1000).toFixed(2)} m` })), ...outline.map((_, i) => ({ value: 'corner:' + i, label: `Corner ${i + 1}, ${insideAngle(outline, i)} degrees` }))]} />
      </Field>
      <Nudge onMove={by => onPlan(moveRoom(plan, room.id, by))} />
      {plan.rooms.length > 1 && <ConfirmDelete text="Remove this room" label="Remove this room" confirmLabel="Yes, remove it" message={things ? `Its walls and the ${things === 1 ? 'thing' : things + ' things'} in it go too.` : 'Its walls go too.'} onConfirm={() => { onPlan(removeRoom(plan, room.id)); onPart(null) }} />}
    </Section>
  )
}

function PickedWall({ plan, wall, onPlan, onPart, done }) {
  const [a, b] = wall.line
  if (!wall.inner) {
    const room = plan.rooms.find(r => wallsOf(plan, r).some(w => w.id === wall.id))
    return (
      <Section title="Wall" testid="designer-wall" hint={`${(far(a, b) / 1000).toFixed(2)} metres long.`} actions={<>{room && <Btn onClick={() => onPart({ kind: 'room', room: room.id })}>The whole room</Btn>}{done}</>}>
        <Look wall={wall} plan={plan} onPlan={onPlan} />
        <Btn onClick={() => onPlan(splitWall(plan, wall.id))}>Split it in two</Btn>
      </Section>
    )
  }
  const set = (long, slant) => { const r = -slant * Math.PI / 180; onPlan(moveWallEnd(plan, wall.id, 1, [a[0] + Math.cos(r) * long, a[1] + Math.sin(r) * long])) }
  return (
    <Section title="Wall in a room" testid="designer-wall" hint="Drag it, or either end of it, on the plan." actions={done}>
      <div className="grid grid-cols-2 gap-3">
        <Typed label="Length, metres" value={far(a, b)} per={1000} decimals={2} min={0.1} max={39} onSet={v => set(v, slantOf(wall.line))} />
        <Typed label="Angle, degrees" hint="0 runs to the right." value={slantOf(wall.line)} per={1} decimals={1} max={360} onSet={v => set(far(a, b), v)} />
      </div>
      <Look wall={wall} plan={plan} onPlan={onPlan} />
      <div className="flex flex-wrap gap-2"><Btn onClick={() => onPlan(splitWall(plan, wall.id))}>Split it in two</Btn><Btn onClick={() => { onPlan(removeWall(plan, wall.id)); onPart(null) }}><Trash2 className="w-4 h-4" /> Remove</Btn></div>
    </Section>
  )
}

/** The levels, the highest first: open one, add, order, name, copy and remove. */
export function Levels({ plan, level, onPlan, onLevel, locked }) {
  const now = levelOf(plan, level)
  const full = plan.levels.length >= MAX_LEVELS
  const add = (where, more) => { const { plan: next, id } = addLevel(plan, where, more); onPlan(next); if (id) onLevel(id) }
  const on = whatIsOn(plan, level)
  const rest = plan.rooms.some(r => r.level !== level)
  const goes = [on.rooms && (on.rooms === 1 ? 'its room' : on.rooms + ' rooms'), on.things && (on.things === 1 ? '1 thing' : on.things + ' things'), on.ways && (on.ways === 1 ? 'the way to it' : on.ways + ' ways to it')].filter(Boolean)
  return (
    <Section title="Levels" testid="designer-levels" hint={plan.levels.length > 1 ? 'The highest at the top. Tap one to work on it.' : 'Add a level for an upstairs, a basement or a mezzanine.'}>
      <SortableRows items={[...plan.levels].reverse()} locked={locked} onReorder={ids => onPlan(orderLevels(plan, [...ids].reverse()))}
        renderItem={l => <Btn kind="quiet" className="w-full justify-start text-left" aria-pressed={l.id === level} onClick={() => onLevel(l.id)}><Layers className="w-4 h-4 shrink-0" /> <span className={'min-w-0 truncate' + (l.id === level ? ' font-bold underline underline-offset-4' : '')}>{l.name}</span></Btn>} />
      {!locked && <>
        <div className="flex flex-wrap gap-2">
          <Btn disabled={full} onClick={() => add('over')}><Plus className="w-4 h-4" /> Level above</Btn>
          <Btn disabled={full} onClick={() => add('under')}><Plus className="w-4 h-4" /> Level below</Btn>
          <Btn disabled={full} onClick={() => add('mezzanine', { beside: level })}><Plus className="w-4 h-4" /> Mezzanine</Btn>
        </div>
        <Field label="Name of this level"><input value={now.name} maxLength={40} onChange={e => onPlan(changeLevel(plan, level, { name: e.target.value }))} className={inputCls} data-testid="designer-level-name" /></Field>
        <div className="grid grid-cols-2 gap-3">
          <Typed label="Ceiling height, cm" value={now.high} min={50} max={2000} onSet={v => onPlan(growLevel(plan, level, v))} />
          {level !== groundOf(plan) && <Typed label="Floor over the street, cm" value={now.up} min={-10000} max={10000} onSet={v => onPlan(changeLevel(plan, level, { up: v }))} />}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Btn disabled={full} onClick={() => { const { plan: next, id } = copyLevel(plan, level); onPlan(next); if (id) onLevel(id) }}><Copy className="w-4 h-4" /> Copy this level</Btn>
          {plan.levels.length > 1 && rest && <ConfirmDelete text="Remove this level" label={'Remove ' + now.name} confirmLabel="Yes, remove it" message={goes.length ? `${now.name} goes, with ${goes.join(' and ')}.` : `${now.name} is empty.`}
            onConfirm={() => { const next = removeLevel(plan, level); onLevel(groundOf(next)); onPlan(next) }} />}
        </div>
        <p className="text-sm">A copy goes on top, with its things but not its stairs or lifts.</p>
      </>}
    </Section>
  )
}
