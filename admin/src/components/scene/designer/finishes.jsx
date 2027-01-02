// What a floor or a wall is made of, in the store designer (rooms.jsx): a ready
// made look, an idea, or one of the person's own by its sizes and colours, with a
// piece of it painted as the 3D room paints it (three/looks.js). What a finish
// holds and what it may be is shared/scene/finishes.js.

import { createContext, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { Btn, Check, Field, NumberBox, Pick, Segmented } from '@/components/kit'
import { BONDS, BRAND_KEYS, FRESH, IDEAS, SHINES, SORTS, TILE_SIZES, TRIMS, colourIn, finishName, lookIn, sizeName } from '@shared/scene/finishes.js'
import { changeWall } from '@shared/scene/rooms.js'
import { cn } from '@/lib/utils'
import { paintLook } from '../three/looks.js'
import { fetchModels, modelOf, surfaceUrl } from '../three/models.js'
import { FromPhoto } from './photo'
import thumbs from '../things/surfaces.webp'
import surfaces from '../things/surfaces.json'
import { PicturePick } from '@/components/media/PicturePick'
import { LAID, LOGO, STUFFS, WOODS as REAL_WOODS } from '@shared/scene/stuffs.js'

const named = list => list.map(([value, label]) => ({ value, label }))
export const FLOORS = named([['stone', 'Stone tiles'], ['kitchen', 'Kitchen tiles'], ['green', 'Green tiles'], ['dark', 'Dark tiles'], ['wood', 'Wood']])
export const WALLS = named([['cream', 'Cream plaster'], ['dark', 'Dark plaster'], ['tile', 'White tiles'], ['green', 'Green tiles'], ['brick', 'Brick'], ['panel', 'Panels'], ['glass', 'Glass']])
const READY = { floor: FLOORS, wall: WALLS }
const NAMES = { floor: Object.fromEntries(FLOORS.map(o => [o.value, o.label])), wall: Object.fromEntries(WALLS.map(o => [o.value, o.label])) }
const PLAIN = [0xf4f2ec, 0xe4dccb, 0xb9b4aa, 0x6f7276, 0x26262b, 0x9a4a35, 0xc7623a, 0xd9a441, 0x5c7a5a, 0x1d5c4d, 0x4f7f95, 0x27405e]
const FIRST = [0, 4, 6, 7, 9, 11] // of those, shown before all are asked for
const WOODS = [0xd8b98a, 0xb98a56, 0x8f5f38, 0x5d3f2b, 0x3a2a20, 0x9c9388]
const BRAND_NAMES = { primary: 'Main brand colour', accent: 'Brand accent', text: 'Brand text colour', surface: 'Brand card colour' }
const hex = v => '#' + v.toString(16).padStart(6, '0')

/** The group's colours by name ('#rrggbb'), from the scene's route. */
export const Brand = createContext(null)

/** A floor's colour on the sheet from above: that of what it is made of, paled. */
export function paleFloor(floor, brand) {
  const c = colourIn((floor.of && !(STUFFS[floor.of].dye && floor.colour != null) ? STUFFS[floor.of].colour : floor.colour), brand)
  return `rgb(${[c >> 16, c >> 8 & 255, c & 255].map(v => Math.round(v * 0.42 + 255 * 0.58)).join()})`
}

const AT = new Map(surfaces.map((x, i) => [x.name, i]))
/** A surface from a picture, small, or `across` millimetres of it; in a colour where it takes one. */
function Surface({ of, colour, across, className }) {
  const brand = useContext(Brand)
  const s = STUFFS[of]
  const shown = s.dye ? hex(colourIn(colour ?? s.colour, brand)) : '#ffffff'
  return <span aria-hidden className={cn('block w-full rounded-lg border', className)} style={{ backgroundColor: shown, backgroundBlendMode: 'multiply', backgroundImage: `url(${thumbs})`, backgroundSize: `${surfaces.length * 100}% 100%`, backgroundPosition: `${AT.get(of) / (surfaces.length - 1) * 100}% 0`, ...(across ? { backgroundImage: `url(${surfaceUrl(of)})`, backgroundSize: `${s.across[0] / across * 100}% auto`, backgroundPosition: '0 0' } : {}) }} />
}
/** Which of some surfaces, by their pictures. `none` words the choice of not one of them. */
export function Surfaces({ label, options, value, colour, none, onChange, testid }) {
  return (
    <div className="grid grid-cols-3 gap-2" role="group" aria-label={label} data-testid={testid}>
      {none && <Btn aria-pressed={!value} onClick={() => onChange(null)} className={cn('h-full min-h-[4.5rem] whitespace-normal text-xs', !value && 'ring-[3px] ring-foreground')}>{none}</Btn>}
      {options.map(of => (
        // kit-ok: the picture of the surface is the button
        <button key={of} type="button" aria-pressed={value === of} onClick={() => onChange(of)} className={cn('rounded-lg border bg-background p-1 text-left touch-manipulation', value === of && 'ring-[3px] ring-foreground')}>
          <Surface of={of} colour={value === of ? colour : undefined} className="h-12" /><span className="block text-xs font-medium p-1">{STUFFS[of].name}</span>
        </button>
      ))}
    </div>
  )
}
/** The picture a wood is cut from, once it is here. */
function useWood(of) {
  const [, seen] = useState(0)
  useEffect(() => { if (!of || modelOf('stuff:' + of) !== undefined) return undefined; let on = true; fetchModels(['stuff:' + of]).then(() => on && seen(n => n + 1)); return () => { on = false } }, [of])
  return of ? modelOf('stuff:' + of)?.colour || null : null
}
/** A finish as it looks, `across` millimetres of it. */
export function Piece({ look, across, className }) {
  if (look.sort === 'stuff') return <Surface of={look.of} colour={look.colour} across={across} className={className} />
  if (look.sort === 'picture') return look.image && look.image !== LOGO ? <span aria-hidden className={cn('block w-full rounded-lg border', className)} style={{ backgroundImage: `url("${look.image}")`, backgroundSize: `${look.wide / (across || 1200) * 100}% auto` }} /> : null
  return <Painted look={look} across={across} className={className} />
}

/** A piece of a finish made of numbers, `across` millimetres of it. */
function Painted({ look, across = 1200, className }) {
  const wood = useWood(look.of)
  const brand = useContext(Brand)
  const at = useRef(null)
  const now = JSON.stringify(lookIn(look, brand))
  useEffect(() => {
    const c = at.current
    const t = setTimeout(() => {
      const l = JSON.parse(now)
      const p = paintLook(l, 512, wood)
      const g = c.getContext('2d')
      const [w, h] = [c.width = c.clientWidth * 2, c.height = c.clientHeight * 2]
      const k = w / across
      const picture = p.colour()
      const up = p.lies && l.sort === 'slats' || p.lies && l.painted && l.sort === 'boards'
      // Laid piece by piece, as on a wall: standing boards are painted lying down.
      g.save()
      if (up) { g.translate(0, h); g.rotate(-Math.PI / 2) }
      const [W, H] = up ? [h, w] : [w, h]
      for (let y = 0; y < H; y += p.r.tall * k) for (let x = 0; x < W; x += p.r.wide * k) g.drawImage(picture, x, y, p.r.wide * k + 0.5, p.r.tall * k + 0.5)
      g.restore()
    }, 30)
    return () => clearTimeout(t)
  }, [now, across, wood])
  return <canvas ref={at} className={cn('block w-full rounded-lg border', className)} aria-hidden />
}

/** A colour: the brand's, some that suit, or any. `woods`: true for woods alone, 'too' for some of them as well. `few`: for a part of a thing, that may stay as it comes (null), the first ones and the rest when asked for. */
export function Colour({ label, value, woods, few, onChange }) {
  const [all, setAll] = useState(!few)
  const brand = useContext(Brand)
  const own = typeof value === 'number' ? value : null
  const chip = (v, name) => (
    // kit-ok: a swatch is drawn in the colour it picks
    <button key={String(v)} type="button" onClick={() => onChange(v)} aria-label={name} aria-pressed={value === v} title={name}
      className={cn('h-12 w-12 rounded-lg border touch-manipulation', value === v && 'ring-[3px] ring-foreground ring-offset-2')} style={{ background: hex(colourIn(v, brand)) }} />
  )
  return (
    <Field label={label} group>
      <div className="flex flex-wrap gap-2">
        {woods !== true && BRAND_KEYS.filter(k => BRAND_NAMES[k]).slice(0, all ? undefined : 2).map(k => chip('brand:' + k, BRAND_NAMES[k]))}
        {woods && WOODS.slice(0, woods === 'too' ? 4 : undefined).map((v, i) => chip(v, 'Wood ' + (i + 1)))}
        {woods !== true && PLAIN.filter((_, i) => all || FIRST.includes(i) && (!woods || i < 5)).map(v => chip(v, 'Colour ' + hex(v)))}
        {(all || own != null) && <input type="color" aria-label={label + ', any colour'} value={hex(own ?? (value == null ? 0xffffff : colourIn(value, brand)))} onChange={e => onChange(parseInt(e.target.value.slice(1), 16))} className="h-12 w-20 rounded-lg border bg-background touch-manipulation" />}
        {!all && <Btn onClick={() => setAll(true)}>More</Btn>}
        {few && value != null && <Btn onClick={() => onChange(null)}>As it comes</Btn>}
      </div>
      {typeof value === 'string' && <p className="text-sm mt-1">Your brand&apos;s own: it changes with Brand &amp; theme.</p>}
    </Field>
  )
}
const Cm = ({ label, value, min, max, onChange }) => <Field label={label}><NumberBox value={value / 10} decimals={1} min={min / 10} max={max / 10} className="w-full" onChange={v => v != null && v * 10 >= min && v * 10 <= max && onChange(Math.round(v * 10))} /></Field>

function Tiles({ on, look, set }) {
  const { size, bond } = look
  const key = size.join('x')
  const usual = TILE_SIZES[on].map(s => ({ value: s.join('x'), label: sizeName(s) }))
  const [typed, setTyped] = useState(!usual.some(o => o.value === key))
  const turnTo = to => {
    if (to === 'hex') return set({ bond: to, size: [bond === 'hex' ? size[0] : 60] })
    const two = size.length === 2 ? size : TILE_SIZES[on][0]
    return set({ bond: to, of: undefined, size: to === 'herringbone' && two[0] < two[1] * 2 ? [600, 100] : two, ...(to === 'check' ? { second: look.second ?? 0x26262a } : {}) })
  }
  return (
    <>
      <Field label="Pattern"><Pick className="w-full" value={bond} onChange={turnTo} options={BONDS} data-testid="finish-bond" /></Field>
      {bond === 'hex' ? <Cm label="Across, cm" value={size[0]} min={20} max={600} onChange={v => set({ size: [v] })} /> : (
        <>
          <Field label="Size"><Pick className="w-full" value={typed ? 'own' : key} onChange={v => { setTyped(v === 'own'); if (v !== 'own') set({ size: v.split('x').map(Number) }) }} options={[...usual, { value: 'own', label: 'Another size' }]} data-testid="finish-size" /></Field>
          {typed && <div className="grid grid-cols-2 gap-3"><Cm label="Width, cm" value={size[0]} min={20} max={3000} onChange={v => set({ size: [v, size[1]] })} /><Cm label="Height, cm" value={size[1]} min={20} max={3000} onChange={v => set({ size: [size[0], v] })} /></div>}
        </>
      )}
      {bond === 'herringbone' && <Wood look={look} set={set} />}
      {!look.of && <Colour label="Colour" value={look.colour} woods={bond === 'herringbone'} onChange={colour => set({ colour })} />}
      {bond === 'check' && <Colour label="The other colour" value={look.second} onChange={second => set({ second })} />}
      <Colour label="Joints" value={look.grout} onChange={grout => set({ grout })} />
      <Field label="Width of the joints, mm"><NumberBox value={look.joint} min={0} max={30} className="w-24" onChange={v => v != null && v >= 0 && v <= 30 && set({ joint: Math.round(v) })} /></Field>
      <Field label="Surface" group><Segmented label="Surface" value={look.shine} onChange={shine => set({ shine })} options={SHINES} /></Field>
    </>
  )
}

/** Real wood, or one drawn in any colour. */
const Wood = ({ look, set }) => <Field label="Wood" group><Surfaces label="Wood" none="Any colour" options={REAL_WOODS} value={look.of} onChange={of => set({ of: of || undefined, painted: undefined })} testid="finish-wood" /></Field>

/** What it is made of: `on` 'floor' or 'wall'. onChange(finish). */
export function FinishPick({ label, on, value, onChange, testid, long }) {
  const [ideas, setIdeas] = useState(false)
  const [photo, setPhoto] = useState(false)
  const look = value && typeof value === 'object' ? value : null
  const set = more => onChange({ ...look, ...more })
  const sorts = Object.entries(SORTS).filter(([, s]) => s.on.includes(on))
  const usual = READY[on][0].value
  const ready = value || usual
  const mine = useMemo(() => IDEAS.filter(i => i.on === on), [on])
  return (
    <div className="space-y-4" data-testid={testid}>
      <Field label={label}>
        <Pick className="w-full" value={look ? '#' + look.sort : ready} onChange={v => onChange(v.startsWith('#') ? FRESH[v.slice(1)](on) : v)}
          options={[...sorts.map(([k, s]) => ({ value: '#' + k, label: s.name + ', your own' })), ...READY[on], ...(look || NAMES[on][ready] ? [] : [{ value: ready, label: 'As the plan has it' }])]} />
      </Field>
      {look && <><Piece look={look} across={on === 'floor' ? 2000 : 1200} className="h-28" /><p className="text-sm">{finishName(look)}</p></>}
      <div className="flex flex-wrap gap-2"><Btn aria-expanded={ideas} onClick={() => setIdeas(!ideas)}>{ideas ? 'Hide the ideas' : 'Show ideas'}</Btn><Btn onClick={() => setPhoto(true)} data-testid="finish-photo">From a photo</Btn></div>
      {photo && <FromPhoto on={on} Piece={Piece} onTake={onChange} onClose={() => setPhoto(false)} />}
      {ideas && (
        <div className="grid grid-cols-2 gap-2" role="group" aria-label="Ideas">
          {mine.map(i => (
            // kit-ok: the picture of the finish is the button
            <button key={i.name} type="button" onClick={() => onChange(i.look)} className="rounded-lg border bg-background p-1 text-left touch-manipulation">
              <Piece look={i.look} across={on === 'floor' ? 1200 : 600} className="h-16" /><span className="block text-xs font-medium p-1 [overflow-wrap:anywhere]">{i.name}</span>
            </button>
          ))}
        </div>
      )}
      {(look?.sort === 'tiles') && <Tiles on={on} look={look} set={set} />}
      {look?.sort === 'bricks' && <><Colour label="Colour" value={look.colour} onChange={colour => set({ colour })} /><Colour label="Joints" value={look.grout} onChange={grout => set({ grout })} /></>}
      {look?.sort === 'stuff' && <Surfaces label="What it is" options={LAID[on]} value={look.of} colour={look.colour} onChange={of => onChange({ ...look, of, colour: STUFFS[of].dye ? look.colour : undefined })} testid="finish-stuff" />}
      {look?.sort === 'stuff' && STUFFS[look.of].dye && <Colour label="Colour" value={look.colour ?? STUFFS[look.of].colour} onChange={colour => set({ colour })} />}
      {look?.sort === 'picture' && <OwnPicture look={look} set={set} long={long} />}
      {look?.sort === 'paint' && <Colour label="Colour" value={look.colour} onChange={colour => set({ colour })} />}
      {(look?.sort === 'boards' || look?.sort === 'slats') && <div className="grid grid-cols-2 gap-3"><Cm label={look.sort === 'slats' ? 'Slat, cm' : 'Board, cm'} value={look.wide} min={look.sort === 'slats' ? 10 : 30} max={look.sort === 'slats' ? 200 : 600} onChange={wide => set({ wide })} />{look.sort === 'slats' && <Cm label="Gap, cm" value={look.gap} min={3} max={200} onChange={gap => set({ gap })} />}</div>}
      {(look?.sort === 'boards' || look?.sort === 'slats') && <Wood look={look} set={set} />}
      {look?.sort === 'boards' && !look.of && <Check label="Painted" checked={!!look.painted} onChange={painted => set({ painted, colour: painted ? 0xdedbd0 : WOODS[1] })} />}
      {(look?.sort === 'boards' || look?.sort === 'slats') && !look.of && <Colour label="Colour" value={look.colour} woods={!look.painted} onChange={colour => set({ colour })} />}
      {look?.sort === 'slats' && <Colour label="Behind them" value={look.back} onChange={back => set({ back })} />}
      {look?.sort === 'sheets' && <><Field label="What they are" group><Segmented label="What they are" value={look.stuff} onChange={stuff => set({ stuff, colour: stuff === 'steel' ? 0xe2e6e9 : 0xf2f3f1 })} options={[{ value: 'steel', label: 'Steel' }, { value: 'plastic', label: 'Smooth white' }]} /></Field><Cm label="Width of a sheet, cm" value={look.wide} min={200} max={3000} onChange={wide => set({ wide })} /></>}
      {look && on === 'floor' && <Field label="Laid at an angle" group><Segmented label="Laid at an angle" value={look.turn || 0} onChange={turn => set({ turn: turn || undefined })} options={[0, 45, 90].map(v => ({ value: v, label: v ? v + ' degrees' : 'Straight' }))} /></Field>}
    </div>
  )
}

/** A picture of the group's own on a wall or a floor: one large one, or a pattern that repeats. */
function OwnPicture({ look, set, long }) {
  return (
    <>
      <div className="flex items-center gap-3"><PicturePick url={look.image === LOGO ? null : look.image} onChange={image => set({ image })} label="picture for it" testId="finish-picture" /><p className="text-sm">{look.image ? 'It repeats both ways.' : 'Pick one from your Media, or drop one here.'}</p></div>
      <Cm label="How wide one is, cm" value={look.wide} min={20} max={20000} onChange={wide => set({ wide })} />
      <Field label="Surface" group><Segmented label="Surface" value={look.shine || 'matt'} onChange={shine => set({ shine })} options={SHINES} /></Field>
      <Check label="Light parts stand out a little, as tiles do from their joints" checked={!!look.relief} onChange={relief => set({ relief: relief || undefined })} />
      {long && <Btn onClick={() => set({ wide: Math.round(Math.min(20000, Math.max(200, long))) })}>As wide as the wall</Btn>}
    </>
  )
}

/** What one wall, or some at once, are made of. */
export function WallLook({ walls, plan, onPlan, label }) {
  const [first] = walls
  const mixed = walls.some(w => JSON.stringify([w.finish || 'cream', w.band, w.foot]) !== JSON.stringify([first.finish || 'cream', first.band, first.foot]))
  return <Dressing first={first} mixed={mixed} label={label} long={Math.hypot(...[0, 1].map(k => first.line[1][k] - first.line[0][k]))} set={patch => onPlan(walls.reduce((p, w) => changeWall(p, w.id, patch), plan))} />
}
/** All of a wall, a band of something else, and its foot: `first` has them, set(patch) changes them. `long`: how long it is. */
export function Dressing({ first, mixed = false, label = 'What it is made of', long, set }) {
  const { band } = first
  const setBand = more => set({ band: { ...band, ...more } })
  return (
    <div className="space-y-4">
      {mixed && <p className="text-sm">These walls aren&apos;t all the same now. What you pick goes on all of them.</p>}
      <FinishPick label={label} on="wall" value={first.finish || 'cream'} onChange={finish => set({ finish })} testid="finish-wall" long={long} />
      {first.finish !== 'glass' && <Check label="Something else in a band, such as tiles below and paint above" checked={!!band} onChange={on => set({ band: on ? { from: 0, up: 1200, finish: FRESH.tiles('wall'), trim: 'wood' } : undefined })} testid="finish-band-on" />}
      {band && first.finish !== 'glass' && (
        <div className="space-y-4 border-l-4 pl-3">
          <div className="grid grid-cols-2 gap-3">
            <Cm label="From, cm" value={band.from} min={0} max={band.up - 50} onChange={from => setBand({ from })} />
            <Cm label="Up to, cm" value={band.up} min={band.from + 50} max={20000} onChange={up => setBand({ up })} />
          </div>
          <FinishPick label="The band is made of" on="wall" value={band.finish} onChange={finish => finish !== 'glass' && setBand({ finish })} testid="finish-band" long={long} />
          <Field label="Along its edge"><Pick className="w-full" value={band.trim || 'none'} onChange={trim => setBand({ trim })} options={Object.entries(TRIMS).map(([value, x]) => ({ value, label: x.name }))} /></Field>
        </div>
      )}
      {first.finish !== 'glass' && <Field label="Along the floor"><Pick className="w-full" value={first.foot || ''} onChange={foot => set({ foot: foot || undefined })} options={[{ value: '', label: 'What goes with it' }, ...Object.entries(TRIMS).map(([value, x]) => ({ value, label: x.name }))]} /></Field>}
    </div>
  )
}
