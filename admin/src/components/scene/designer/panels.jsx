// The store designer's panels (pages/StoreDesigner.jsx; the things to add are
// things.jsx): what is picked with its settings, the floor itself with what is worth a look, and
// where a plan starts from. Sizes are typed in centimetres and kept in
// millimetres. The rules are shared/scene/edit.js and things.js.

import { useContext, useRef, useState } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { format } from 'date-fns'
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Copy, Group, RotateCcw, RotateCw, Trash2, Ungroup, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Check, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick, Section, Segmented, Tabs, inputCls } from '@/components/kit'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { boxOf, change, changeWay, degrees, emptyRoom, leanTo, leans, limitsOf, moveTo, sizeTo, sortTo, turnTo } from '@shared/scene/edit.js'
import { ROOM_SHAPES } from '@shared/scene/rooms.js'
import { coldOf } from '@shared/scene/cold.js'
import { frameOf } from '@shared/scene/frame.js'
import { isPlatform, shapesFloor } from '@shared/scene/raised.js'
import { COLDEST, WARMEST } from '@shared/scene/sizes.js'
import { levelOf } from '@shared/scene/levels.js'
import { fromFront, isWallPiece } from '@shared/scene/piece.js'
import { chairOf, chairsFor, mostSeats, takesSeats } from '@shared/scene/seats.js'
import { NEON_KIND } from '@shared/scene/neon.js'
import { cabinOf, escalatorOf, hoistOf, isHoist, isWay, riseOf, shapeOf, sillOf, spans, stairsOf } from '@shared/scene/ways.js'
import { isGroup, moveAll, turnAll } from '@shared/scene/several.js'
import { sortOf, sortsOf, standsOn, thingOf } from '@shared/scene/things.js'
import { READY_PLANS } from '@shared/scene/plans/index.js'
import { SAMPLE_PLAN } from '@shared/scene/plans/sample.js'
import { MAX_IN_A_ROW } from '@shared/scene/plan.js'
import { PicturePick } from '@/components/media/PicturePick'
import { Brand } from './finishes'
import { Balustrades, Raised } from './floors'
import { PieceShape } from './pieces'
import { PartColours } from './things'

const Cm = ({ label, value, min = 1, max = 2000, onChange }) => <Field label={label}><NumberBox value={Math.round(value) / 10} decimals={1} min={min} max={max} className="w-full" onChange={v => v != null && onChange(Math.round(v * 10))} /></Field>

/** How wide a picture is for its height; null when it can't be had. */
const pictureShape = url => new Promise(done => { const i = new Image(); i.onload = () => done(i.naturalWidth && i.naturalHeight ? i.naturalWidth / i.naturalHeight : null); i.onerror = () => done(null); i.src = url })

/** A size's least and most, as typed. */
const cm = ([lo, hi]) => ({ min: Math.max(1, lo / 10), max: Math.min(2000, hi / 10) })

// What the sorts of a thing are counted in.
const SORTS = { gasHob: 'Burners', wokCooker: 'Woks', shadeLamp: 'Shade', pizzaOven: 'Decks' }

const SHAPE_NAMES = { straight: 'Straight', landing: 'With a landing', l: 'L turn', u: 'U turn', spiral: 'Spiral' }
const RUN_NAMES = { up: 'Up', down: 'Down', pair: 'Both' }
/** Stairs, an escalator or a lift: its shape and sizes, and the levels it joins. */
function Way({ plan, item, onPlan }) {
  const set = more => onPlan(changeWay(plan, item.id, more))
  const opt = options => set({ options })
  const rise = riseOf(plan, item)
  const s = shapeOf(item, rise)
  const [x, y] = s.size.map(v => (v / 1000).toFixed(1))
  const joins = (
    item.kind === 'lift'
      ? <Field label="Where it stops" group>{[...plan.levels].reverse().map(l => { const on = item.joins.includes(l.id); return <Check key={l.id} label={l.name} checked={on} disabled={on && item.joins.length < 3} onChange={v => set({ joins: v ? [...item.joins, l.id] : item.joins.filter(j => j !== l.id) })} /> })}</Field>
      : (
        <div className="grid grid-cols-2 gap-3">
          {['From', 'To'].map((label, i) => <Field key={label} label={label}><Pick className="w-full" value={item.joins[i]} onChange={v => set({ joins: i ? [item.joins[0], v] : [v, item.joins[1]] })} options={plan.levels.filter(l => l.id !== item.joins[1 - i]).map(l => ({ value: l.id, label: l.name }))} /></Field>)}
        </div>
      )
  )
  return (
    <>
      {joins}
      {item.kind === 'stairs' && (() => {
        const { shape, turn, wide, going } = stairsOf(item)
        return (
          <>
            <Field label="Their shape"><Pick className="w-full" value={shape} onChange={v => opt({ shape: v })} options={Object.entries(SHAPE_NAMES).map(([value, label]) => ({ value, label }))} /></Field>
            {['l', 'u', 'spiral'].includes(shape) && <Field label="Which way they turn, going up" group><Segmented label="Which way they turn" value={turn} onChange={v => opt({ turn: v })} options={[{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }]} /></Field>}
            <div className="grid grid-cols-2 gap-3">
              <Cm label="Width, cm" value={wide} min={50} max={500} onChange={v => v >= 500 && opt({ wide: v })} />
              {shape !== 'spiral' && <Cm label="Step depth, cm" value={going} min={15} max={60} onChange={v => v >= 150 && opt({ going: v })} />}
              <Field label="How many steps"><NumberBox value={s.steps} min={2} max={80} className="w-full" onChange={v => v >= 2 && opt({ steps: v })} /></Field>
            </div>
            <p className="text-sm">Each step is {(s.riser / 10).toFixed(1)} cm high.{item.options?.steps ? '' : ' As many steps as make them easy to climb.'}</p>
            {item.options?.steps && <Btn onClick={() => opt({ steps: null })}>Work the steps out again</Btn>}
          </>
        )
      })()}
      {item.kind === 'escalator' && (
        <>
          <Field label="Which way it runs" group><Segmented label="Which way it runs" value={escalatorOf(item).runs} onChange={v => opt({ runs: v })} options={Object.entries(RUN_NAMES).map(([value, label]) => ({ value, label }))} /></Field>
          <Field label="Step width" group><Segmented label="Step width" value={escalatorOf(item).step} onChange={v => opt({ step: v })} options={[{ value: 600, label: '60 cm' }, { value: 800, label: '80 cm' }, { value: 1000, label: '1 m' }]} /></Field>
          <p className="text-sm">It climbs at 30 degrees, so its length follows from the height.</p>
        </>
      )}
      {item.kind !== 'lift' && <Balustrades plan={plan} item={item} onPlan={onPlan} />}
      {item.kind === 'lift' && (() => { const c = cabinOf(item); return (
        <div className="grid grid-cols-2 gap-3">
          <Cm label="Cabin width, cm" value={c.wide} min={60} max={400} onChange={v => v >= 600 && opt({ wide: v })} />
          <Cm label="Cabin depth, cm" value={c.deep} min={60} max={400} onChange={v => v >= 600 && opt({ deep: v })} />
          <Cm label="Door width, cm" value={c.door} min={50} max={300} onChange={v => v >= 500 && opt({ door: v })} />
        </div>
      ) })()}
      <p className="text-sm">It takes {x} by {y} metres of floor and climbs {(rise / 1000).toFixed(2)} metres, from {levelOf(plan, item.joins[0]).name} to {levelOf(plan, item.joins.at(-1)).name}.</p>
    </>
  )
}

/** A food lift: the floors it opens on, how high each opening is, and its cabin. */
/** A cold room: a fridge or a freezer, how cold, where its door is, and a freezer that is reached through it. */
function Cold({ item, onChange, onFreezer }) {
  const { freezer, temp } = coldOf(item)
  return (
    <>
      <Field label="Fridge or freezer" group><Segmented label="Fridge or freezer" value={freezer ? 'freezer' : 'fridge'} onChange={v => onChange({ cold: v === 'freezer' ? v : null, temp: null })} options={[{ value: 'fridge', label: 'Fridge' }, { value: 'freezer', label: 'Freezer' }]} /></Field>
      <Field label="Set to, °C"><NumberBox value={temp} decimals={1} min={COLDEST} max={WARMEST} className="w-full" onChange={v => v != null && onChange({ temp: v })} /></Field>
      <Field label="Door, as you face it" group><Segmented label="Door, as you face it" value={item.options?.door || 'middle'} onChange={v => onChange({ door: v === 'middle' ? null : v })} options={[{ value: 'left', label: 'Left' }, { value: 'middle', label: 'Middle' }, { value: 'right', label: 'Right' }]} /></Field>
      {onFreezer && <Field label="A freezer behind it" group hint="It is reached through this one. You can also put any cold room against another, with its door to it: they open into each other."><Btn onClick={onFreezer} data-testid="cold-add-freezer">Add a walk in freezer</Btn></Field>}
    </>
  )
}
function Hoist({ plan, item, onPlan }) {
  const set = more => onPlan(changeWay(plan, item.id, more))
  const { wide, deep, high } = hoistOf(item)
  const [x, y] = shapeOf(item).size.map(v => Math.round(v / 10))
  const past = plan.levels.slice(plan.levels.findIndex(l => l.id === item.joins[0]), plan.levels.findIndex(l => l.id === item.joins.at(-1)) + 1).length
  return (
    <>
      <Field label="Floors it opens on" group hint={plan.levels.length > 1 ? 'It goes through the floors between them. One you don\'t tick has a closed shaft.' : 'Add a level above or below to take it there.'}>
        <div className="space-y-1" data-testid="hoist-floors">
          {[...plan.levels].reverse().map(l => {
            const on = item.joins.includes(l.id)
            return (
              <div key={l.id} className="space-y-1">
                <Check label={l.name} checked={on} disabled={on && item.joins.length < 2} onChange={v => set({ joins: v ? [...item.joins, l.id] : item.joins.filter(j => j !== l.id) })} />
                {on && (
                  <div className="flex items-center gap-2 pl-8">
                    <span className="text-sm">Opening starts at</span>
                    <NumberBox value={sillOf(item, l.id) / 10} decimals={1} min={0} max={300} ariaLabel={'How high the opening on ' + l.name + ' starts, cm'} className="w-20" onChange={v => v != null && set({ options: { sills: { ...item.options?.sills, [l.id]: Math.round(v * 10) } } })} />
                    <span className="text-sm">cm</span>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Cm label="Opening width, cm" value={wide} min={30} max={200} onChange={v => v >= 300 && set({ options: { wide: v } })} />
        <Cm label="Opening height, cm" value={high} min={30} max={220} onChange={v => v >= 300 && set({ options: { high: v } })} />
        <Cm label="Cabin depth, cm" value={deep} min={30} max={200} onChange={v => v >= 300 && set({ options: { deep: v } })} />
      </div>
      <p className="text-sm">It takes {x} by {y} cm of {past > 1 ? 'each of the ' + past + ' floors it goes through' : 'the floor'}. An opening starts 90 cm up unless you say otherwise; 0 is for trolleys that roll in.</p>
    </>
  )
}

/** 5 cm at a time with the arrow buttons: onBy(dx, dy). */
const Nudge = ({ onBy }) => (
  <Field label="Move it 5 cm" group>
    <div className="flex">
      <IconBtn icon={ArrowLeft} label="Left" onClick={() => onBy(-50, 0)} /><IconBtn icon={ArrowUp} label="Up" onClick={() => onBy(0, -50)} />
      <IconBtn icon={ArrowDown} label="Down" onClick={() => onBy(0, 50)} /><IconBtn icon={ArrowRight} label="Right" onClick={() => onBy(50, 0)} />
    </div>
  </Field>
)

/** Several things: what is done to all of them, and each by its name. `picking`: a tap adds one more. */
export function Several({ plan, picked, picking, onPlan, onPick, onOne, onGroup, onUngroup, onCopy, onRemove, onDone }) {
  const items = plan.items.filter(i => picked.includes(i.id))
  const group = isGroup(plan, picked)
  const many = items.length > 1
  return (
    <Section title={group ? 'A group of ' + items.length : many ? items.length + ' things' : 'Pick several'} testid="designer-several" actions={<Btn onClick={onDone}>Done</Btn>}>
      {picking && <p className="text-sm">Tap each thing you want, and again to take it out. On the plan you can also drag a box round them.</p>}
      {many && <>
        <div className="flex flex-wrap gap-2">
          {group ? <Btn onClick={onUngroup}><Ungroup className="w-4 h-4" /> Ungroup</Btn> : <Btn onClick={onGroup}><Group className="w-4 h-4" /> Group them</Btn>}
          <Btn onClick={onCopy}><Copy className="w-4 h-4" /> Copy</Btn><Btn onClick={onRemove}><Trash2 className="w-4 h-4" /> Remove</Btn>
        </div>
        <Field label="Turn them together" group>
          <div className="flex flex-wrap items-center gap-1">
            <IconBtn icon={RotateCcw} label="Turn them left" onClick={() => onPlan(turnAll(plan, picked, 15))} />
            <IconBtn icon={RotateCw} label="Turn them right" onClick={() => onPlan(turnAll(plan, picked, -15))} />
            <Btn className="!px-2" onClick={() => onPlan(turnAll(plan, picked, 90))}>A quarter</Btn>
          </div>
        </Field>
        <Nudge onBy={(dx, dy) => onPlan(moveAll(plan, picked, [dx, dy]).plan)} />
      </>}
      {items.length > 0 && (
        <Field label={group ? 'What is in it' : 'What is picked'} group hint={group ? 'Tap one to change that one alone. The group stays.' : null}>
          <ul className="max-h-72 overflow-y-auto rounded-lg border divide-y" data-testid="several-list">
            {items.map(i => (
              <li key={i.id} className="flex items-center">
                <Btn kind="quiet" className="flex-1 min-w-0 !justify-start !shrink" onClick={() => onOne(i.id)}><span className="truncate">{i.name || thingOf(i)?.name || 'Thing'}</span></Btn>
                {!group && <IconBtn icon={X} label={'Leave out ' + (i.name || 'this')} onClick={() => onPick(picked.filter(id => id !== i.id))} />}
              </li>
            ))}
          </ul>
        </Field>
      )}
    </Section>
  )
}

/** `group`: how many are in a group with it (0 for none). */
export function Picked({ plan, item, group = 0, onPlan, onCopy, onRemove, onDone, onMore, onWhole, onLeave, onFreezer }) {
  const { id } = item
  const { mid, wide, deep } = boxOf(item)
  const [z1, z2] = item.z || [0, 900]
  const turn = degrees(item)
  const hangs = standsOn(item) === 'wall' || z1 > 0 || item.kind === 'balustrade' || isWallPiece(item)
  const nudge = (dx, dy) => onPlan(moveTo(plan, id, [mid[0] + dx, mid[1] + dy], 0).plan)
  const sorts = sortsOf(item.kind)
  const limits = limitsOf(item)
  const logo = useContext(Brand)?.logo
  // Once its shape is known a picture's frame takes it, as wide as it was; not when another was picked since.
  const fits = useRef(null)
  fits.current = (image, shape) => { if (item.options?.image === image) onPlan(sizeTo(plan, id, { z: [z1, z1 + Math.round(Math.min(2400, wide / shape))] })) }
  const opt = options => onPlan(change(plan, id, { options }))
  return (
    <Section title={thingOf(item)?.called || thingOf(item)?.name || item.name || 'Thing'} testid="designer-picked-panel" actions={<Btn onClick={onDone}>Done</Btn>}>
      <div className="flex flex-wrap gap-2"><Btn onClick={onCopy}><Copy className="w-4 h-4" /> Copy</Btn><Btn onClick={onRemove}><Trash2 className="w-4 h-4" /> Remove</Btn><Btn onClick={onMore} data-testid="designer-more">Pick more</Btn></div>
      {group > 0 && <div className="space-y-2" data-testid="designer-in-group"><p className="text-sm">It is in a group of {group}. What you change here changes it alone.</p><div className="flex flex-wrap gap-2"><Btn onClick={onWhole}>Pick the group</Btn><Btn onClick={onLeave}>Take it out</Btn></div></div>}
      <Field label="Name"><input value={item.name || ''} maxLength={120} onChange={e => onPlan(change(plan, id, { name: e.target.value }))} className={inputCls} /></Field>
      {isHoist(item) && <Hoist plan={plan} item={item} onPlan={onPlan} />}
      {['void', 'balustrade'].includes(item.kind) && <Balustrades plan={plan} item={item} onPlan={onPlan} />}
      {isWallPiece(item) && <PieceShape plan={plan} item={item} onPlan={onPlan} />}
      {isPlatform(item) && <Raised plan={plan} item={item} onPlan={onPlan} />}
      {item.kind === 'coldRoom' && <Cold item={item} onChange={opt} onFreezer={onFreezer && !item.lean && !item.tip ? onFreezer : null} />}
      {item.kind === 'till' && <Field label="Its stand" group><Segmented label="Its stand" value={item.options?.stand || 'low'} onChange={v => opt({ stand: v === 'low' ? null : v })} options={[{ value: 'low', label: 'Low' }, { value: 'tall', label: 'Tall' }]} /></Field>}
      {item.kind === 'kiosk' && <Field label="Screens" group hint={item.options?.sides === 2 ? 'Two kiosks back to back: each side has a device of its own.' : null}>
        <Segmented label="Screens" value={item.options?.sides === 2 ? '2' : '1'} onChange={v => opt({ sides: v === '2' ? 2 : null })} options={[{ value: '1', label: 'One side' }, { value: '2', label: 'Two sides' }]} /></Field>}
      {item.kind === 'menuScreens' && <Field label="Screens in the row"><NumberBox value={item.options?.count || 3} min={1} max={MAX_IN_A_ROW} onChange={v => v && opt({ count: v })} /></Field>}
      {takesSeats(item) && (() => {
        const most = mostSeats(item, frameOf(item).size)
        return (
          <>
            <Field label="Seats" hint={most + ' at most'}><NumberBox value={Math.min(item.options?.seats || 0, most)} min={0} max={most} className="w-24" onChange={v => v != null && opt({ seats: Math.min(v, most) || null })} /></Field>
            {item.options?.seats > 0 && <Field label="Kind of seat"><Pick className="w-full" value={chairOf(item)} onChange={v => opt({ chair: v })} options={chairsFor(item)} /></Field>}
          </>
        )
      })()}
      {sorts.length > 0 && <Field label={SORTS[item.kind]} group hint={item.kind === 'wokCooker' ? '2+1 is two woks with one small burner behind them.' : null}>
        <Segmented label={SORTS[item.kind]} value={sortOf(item)?.sort} onChange={v => onPlan(sortTo(plan, id, sorts.find(s => s.sort === v)))} options={sorts.map(s => ({ value: s.sort, label: s.sort }))} /></Field>}
      {item.kind === 'picture' && <Field label="Which picture" group><div className="flex items-center gap-3"><PicturePick url={item.options?.image || null} onChange={image => { opt({ image }); if (image) pictureShape(image).then(shape => shape && fits.current?.(image, shape)) }} label="picture" testId="designer-picture" /><p className="text-sm">{item.options?.image ? 'What doesn\'t fit its frame is cut off.' : 'Pick one from your Media, or drop one here.'}</p></div></Field>}
      {item.kind === NEON_KIND && <Check label="It is on" checked={!item.options?.off} onChange={v => opt({ off: v ? null : true })} testid="neon-on" />}
      {item.kind === 'logo' && <>
        {logo ? <Check label="Lit from inside" checked={!!item.options?.lit} onChange={v => opt({ lit: v || null })} /> : <p className="text-sm">You have no logo yet. Add it in Brand &amp; theme and it shows here.</p>}
      </>}
      {thingOf(item)?.options?.words && <Words value={item.options?.words || ''} onChange={words => opt({ words })} />}
      <PartColours plan={plan} item={item} onPlan={onPlan} />
      <Angle label="Which way it looks" hint={shapesFloor(item) || item.kind === 'balustrade' ? null : isWay(item) ? 'People step on at the bottom from the side it faces.' : isHoist(item) ? 'It opens on the side it faces, the same on every floor.' : item.kind === 'coldRoom' ? 'Its door is at its front.' : 'The thick line on the plan is its front.'}
        value={turn} min={0} max={360} less="Turn it left" more="Turn it right" step={-15} onChange={v => onPlan(turnTo(plan, id, v))} />
      {leans(item) && <>
        <Angle label="Lean it forward or back" hint="The green handle in the 3D room. Below 0 is back; -90 lies on its back." value={item.lean || 0} less="Lean it back" more="Lean it forward" onChange={lean => onPlan(leanTo(plan, id, { lean }))} />
        <Angle label="Tip it to its side" hint="The orange handle. 90 lies on its side." value={item.tip || 0} less="Tip it left" more="Tip it right" onChange={tip => onPlan(leanTo(plan, id, { tip }))} />
        {(item.lean || item.tip) && <Btn onClick={() => onPlan(leanTo(plan, id, { lean: 0, tip: 0 }))}>Stand up</Btn>}
      </>}
      {isWay(item) && <Way plan={plan} item={item} onPlan={onPlan} />}
      {!spans(item) && <div className="grid grid-cols-2 gap-3">
        <Cm label={item.kind === 'balustrade' ? 'Length, cm' : 'Width, cm'} value={wide} {...cm(limits.wide)} onChange={v => onPlan(sizeTo(plan, id, { wide: v }))} />
        <Cm label={item.kind === 'balustrade' || (isWallPiece(item) && fromFront(item)) ? 'Thickness, cm' : 'Depth, cm'} value={deep} {...cm(limits.deep)} onChange={v => onPlan(sizeTo(plan, id, { deep: v }))} />
        <Cm label={item.kind === 'void' ? 'Balustrade height, cm' : 'Height, cm'} value={z2 - z1} {...cm(limits.high)} onChange={v => onPlan(sizeTo(plan, id, { z: [z1, z1 + v] }))} />
        {hangs && <Cm label="Off the floor, cm" value={z1} min={0} max={1000} onChange={v => onPlan(sizeTo(plan, id, { z: [v, v + z2 - z1] }))} />}
      </div>}
      {thingOf(item)?.file && <p className="text-sm">Its size can go a fifth either way.</p>}
      <Nudge onBy={nudge} />
    </Section>
  )
}

/** An angle in degrees: typed, by `step` with the arrow buttons (`more` adds it), or a quarter at a time. */
function Angle({ label, hint, value, min = -180, max = 180, less, more, step = 15, onChange }) {
  return (
    <Field label={label} group hint={hint}>
      <div className="flex flex-wrap items-center gap-1">
        <IconBtn icon={RotateCcw} label={less} onClick={() => onChange(value - step)} />
        <NumberBox value={value} min={min} max={max} decimals={1} ariaLabel={label + ', degrees'} className="w-20" onChange={v => v != null && onChange(v)} />
        <IconBtn icon={RotateCw} label={more} onClick={() => onChange(value + step)} />
        <Btn className="!px-2" aria-label={label + ', a quarter more'} onClick={() => onChange(value + 90)}>+90</Btn>
      </div>
    </Field>
  )
}

/** What a sign says: painted when it is typed, not letter by letter. */
function Words({ value, onChange }) {
  const [typed, setTyped] = useState(null)
  const done = () => { const now = typed?.trim(); setTyped(null); if (now && now !== value) onChange(now) }
  return <Field label="What it says" hint="24 letters at most."><input value={typed ?? value} maxLength={24} onChange={e => setTyped(e.target.value)} onBlur={done} onKeyDown={e => e.key === 'Enter' && done()} className={inputCls} data-testid="designer-words" /></Field>
}

const hex = n => '#' + (n ?? 0x9a3222).toString(16).padStart(6, '0')

export function Problems({ problems, onPick }) {
  return (
    <Section title="Worth a look" testid="designer-problems" hint={problems.length ? 'You can save with these.' : null}>
      {!problems.length && <p className="text-sm">Nothing is in the way.</p>}
      {problems.length > 0 && <ul className="space-y-2">{problems.map(p => <li key={(p.id || p.room || p.wall || p.level) + p.text} className="space-y-1"><p className="text-sm">{p.text}</p><Btn onClick={() => onPick(p)}>Show it</Btn></li>)}</ul>}
    </Section>
  )
}

export function Floor({ plan, onPlan, locked, onAnother }) {
  return (
    <>
      {!locked && (
        <Section title="The floor">
          <Field label="Name"><input value={plan.name || ''} maxLength={120} onChange={e => onPlan({ ...plan, name: e.target.value })} className={inputCls} /></Field>
          <Field label="Colour" hint="The counter, the panels and the uniforms."><input type="color" value={hex(plan.accent)} onChange={e => onPlan({ ...plan, accent: parseInt(e.target.value.slice(1), 16) })} className="block h-12 w-20 rounded-lg border bg-background touch-manipulation" /></Field>
          <Field label="Where people stand" group hint={plan.spots?.auto ? 'Worked out from the tills, the doors and the kitchen each time something moves.' : 'As this plan came: guests keep to it when you move the counter.'}>
            {plan.spots?.auto ? <p className="text-sm">By itself.</p> : <Btn onClick={() => onPlan({ ...plan, spots: { auto: true } })}>Work it out again</Btn>}
          </Field>
          <Btn onClick={onAnother}>Start from another plan</Btn>
        </Section>
      )}
    </>
  )
}

/** Where a plan starts: a ready made one, an empty room, or one saved here before. `onClose` null: there is nothing to go back to. */
export function StartFrom({ venueId, first, onStart, onDrawing, onClose }) {
  const api = useApi()
  const [tab, setTab] = useState('new')
  const [wide, setWide] = useState(8)
  const [deep, setDeep] = useState(6)
  const [shape, setShape] = useState('rect')
  const kept = useQuery({ queryKey: ['scene-plan-versions', venueId], queryFn: () => api.get(`/scene/venues/${venueId}/plan/versions`), staleTime: 0 })
  const versions = kept.data?.versions || []
  const open = useMutation({ mutationFn: id => api.get(`/scene/venues/${venueId}/plan/versions/${id}`), onSuccess: r => onStart(r.plan) })
  return (
    <Modal title={first ? 'Where do you want to start?' : 'Start from another plan'} onClose={onClose} dirty={false} testid="designer-start">
      {!first && <p className="text-sm">It takes the place of what is on the page. Nothing is saved until you save, and Undo brings this one back.</p>}
      {versions.length > 0 && <Tabs label="Where from" value={tab} onChange={setTab} tabs={[{ key: 'new', label: 'A new plan' }, { key: 'before', label: 'Saved before' }]} />}
      {tab === 'new' && <>
        <Section title="An empty room">
          <div className="flex flex-wrap items-end gap-3">
            <Field label="Shape"><Pick value={shape} onChange={setShape} options={ROOM_SHAPES} data-testid="start-shape" /></Field>
            <Field label="Width, metres"><NumberBox value={wide} decimals={2} min={2} max={38} onChange={setWide} /></Field>
            <Field label="Depth, metres"><NumberBox value={deep} decimals={2} min={2} max={38} onChange={setDeep} /></Field>
            <Btn kind={first ? 'main' : 'plain'} disabled={!wide || !deep} onClick={() => onStart(emptyRoom({ wide: wide * 1000, deep: deep * 1000, shape }))}>Start with this room</Btn>
          </div>
          <p className="text-sm">Every corner and side can be changed after, and more rooms and levels added.</p>
        </Section>
        <Section title="A drawing you have">
          <Btn onClick={onDrawing} data-testid="start-drawing">Start from a drawing</Btn>
          <p className="text-sm">A photo, a picture, a PDF or a DXF of the place. Trace it, or let {ASSISTANT_NAME} draw it for you to check.</p>
        </Section>
        <Section title="A ready made plan">
          <div className="flex flex-wrap gap-2">{[...READY_PLANS, SAMPLE_PLAN].map(p => <Btn key={p.name} onClick={() => onStart(p)}>{p.name}</Btn>)}</div>
        </Section>
      </>}
      {tab === 'before' && versions.map(v => (
        <div key={v.id} className="flex flex-wrap items-center gap-3 border-b pb-3">
          <p className="text-sm flex-1 min-w-[12rem]"><strong>{v.name || 'Floor plan'}</strong>, {v.things === 1 ? '1 thing' : v.things + ' things'}. Saved {format(new Date(v.saved_at), 'd MMM yyyy, HH:mm')}{v.saved_by ? ' by ' + v.saved_by : ''}.</p>
          <Btn busy={open.isPending && open.variables === v.id} onClick={() => open.mutate(v.id)}>Open it</Btn>
        </div>
      ))}
      <ErrorNote error={kept.error || open.error} />
    </Modal>
  )
}
