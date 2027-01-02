// What the store designer says about balustrades, holes in floors and raised floors
// (panels.jsx has the rest of what is picked): which sides have a balustrade and how
// it looks, which have steps, how high a raised floor is and what it is laid with.
// The rules are shared/scene/rails.js and raised.js.

import { Btn, Check, Field, Pick, Segmented } from '@/components/kit'
import { change, changeWay, sizeTo } from '@shared/scene/edit.js'
import { levelOf } from '@shared/scene/levels.js'
import { hasRail, outerSide, planSides } from '@shared/scene/rails.js'
import { platformOf } from '@shared/scene/raised.js'
import { SIDES } from '@shared/scene/sizes.js'
import { spans, stairsOf } from '@shared/scene/ways.js'
import { FinishPick } from './finishes'

const DESIGN_NAMES = { glass: 'Glass', posts: 'Posts and a hand rail', bars: 'Upright bars', rails: 'Rails along it', panel: 'A solid panel' }
// As they are on the plan, whichever way the thing is turned.
const PLAN_SIDES = [['top', 'Top of the plan'], ['bottom', 'Bottom of the plan'], ['left', 'Left of the plan'], ['right', 'Right of the plan']]

const Design = ({ item, usual, onChange }) => <Field label="What the balustrade looks like"><Pick className="w-full" value={item.options?.design || usual} onChange={onChange} options={Object.entries(DESIGN_NAMES).map(([value, label]) => ({ value, label }))} data-testid="rail-design" /></Field>

/** Some of a thing's sides, ticked as they are on the plan. on: the sides that are. onChange(sides). */
function Sides({ item, label, hint, on, onChange, testid, children }) {
  const at = planSides(item)
  return (
    <Field label={label} group hint={hint}>
      <div className="grid grid-cols-2 gap-x-3" data-testid={testid}>
        {PLAN_SIDES.map(([where, words]) => <Check key={where} label={words} checked={on.includes(at[where])} testid={testid + '-' + where} onChange={v => onChange(SIDES.filter(s => (s === at[where] ? v : on.includes(s))))} />)}
      </div>
      {children}
    </Field>
  )
}

/** The balustrade of stairs, an escalator, a hole in the floor or one by itself. */
export function Balustrades({ plan, item, onPlan }) {
  const { kind } = item
  const opt = options => onPlan(spans(item) ? changeWay(plan, item.id, { options }) : change(plan, item.id, { options }))
  const open = item.options?.open || []
  const has = SIDES.filter(s => !open.includes(s))
  const put = sides => opt({ open: sides.length === SIDES.length ? null : SIDES.filter(s => !sides.includes(s)) })
  const spiral = kind === 'stairs' && stairsOf(item).shape === 'spiral'
  return (
    <>
      {kind === 'stairs' && (spiral
        ? <Check label="A balustrade on the stairs" checked={hasRail(item, outerSide(item))} onChange={v => opt({ handrail: v ? null : 'none' })} testid="stairs-rail" />
        : <Field label="Balustrade on the stairs, as you go up" group><Segmented label="Balustrade on the stairs, as you go up" value={item.options?.handrail || 'both'} onChange={v => opt({ handrail: v === 'both' ? null : v })} options={[{ value: 'both', label: 'Both' }, { value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'none', label: 'None' }]} testid="stairs-rail" /></Field>)}
      {kind !== 'balustrade' && (
        <Sides item={item} label={spans(item) ? 'Balustrade round the hole on ' + levelOf(plan, item.joins.at(-1)).name : 'Balustrade round it'} testid="hole-rail" on={has} onChange={put}
          hint={(spans(item) ? 'Where people step off there is none. ' : '') + 'A side against a wall, or where the floor ends, has none by itself.'}>
          <div className="flex flex-wrap gap-2"><Btn disabled={!has.length} onClick={() => put([])}>None of them</Btn><Btn disabled={!open.length} onClick={() => put(SIDES)}>All of them</Btn></div>
        </Sides>
      )}
      <Design item={item} usual={kind === 'stairs' ? 'posts' : 'glass'} onChange={design => opt({ design })} />
      {kind === 'void' && <Field label="Its shape" group><Segmented label="Its shape" value={item.options?.round ? 'round' : 'square'} onChange={v => opt({ round: v === 'round' ? true : null })} options={[{ value: 'square', label: 'Rectangle' }, { value: 'round', label: 'Round' }]} testid="hole-shape" /></Field>}
      {kind === 'void' && <p className="text-sm">For another shape put two or more together: where they touch they are one hole.</p>}
    </>
  )
}

const STEP = 150 // the usual height of one
const COUNTS = ['One', 'Two', 'Three', 'Four', 'Five']
/** How high a raised floor is, where its steps are and what it is laid with. */
export function Raised({ plan, item, onPlan }) {
  const { high, steps, sides } = platformOf(item)
  const own = item.options?.floor
  const opt = options => onPlan(change(plan, item.id, { options }))
  const usual = [1, 2, 3].find(n => n * STEP === Math.round(high * 1000))
  return (
    <>
      <Field label="How high" group hint={`${COUNTS[steps - 1]} ${steps === 1 ? 'step' : 'steps'} of ${(high * 100 / steps).toFixed(1)} cm. Type another height below.`}>
        <Segmented label="How high" value={usual ? String(usual) : ''} onChange={v => onPlan(sizeTo(plan, item.id, { z: [0, v * STEP] }))} options={[1, 2, 3].map(n => ({ value: String(n), label: n === 1 ? '1 step' : n + ' steps' }))} testid="raised-high" />
      </Field>
      {steps === 1 ? <p className="text-sm">One step is walked onto from every side.</p>
        : <Sides item={item} label="Steps on" testid="raised-steps" on={sides} onChange={s => opt({ stepsAt: s })} hint="People go up there and nowhere else. Put a balustrade along the other sides if you like." />}
      <Check label="The same floor as the room" checked={!own} onChange={v => opt({ floor: v ? null : 'wood' })} testid="raised-same" />
      {own && <FinishPick label="Its floor" on="floor" value={own} onChange={floor => opt({ floor })} testid="raised-floor" />}
      <p className="text-sm">What stands on it goes up with it.</p>
    </>
  )
}
