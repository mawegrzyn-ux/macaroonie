// canvas/DesignPanel.jsx
//
// The block settings' Look tab (website builder steps D1 and D2): the
// block's data.design, the same for every block (shared/blockStyle.js):
// colours, background and the space above and below first; then, folded, the
// colours of each part, the letters, its size and edges, and where it shows.
// Everything starts "As usual" (the website's own); a part that is changed
// says so and has a Reset. The site's blocks/renderer.eta and the canvas's
// BlockNode draw it from the same rule.

import { useState } from 'react'
import { cn } from '@/lib/utils'
import { Btn, Check, Field, Segmented } from '@/components/kit'
import {
  normaliseDesign, schemeColours, designContrasts, withPicture, SCHEMES, GRADIENT_ANGLES,
  DEFAULT_GRADIENT, DEFAULT_SHADE, HEADING_SIZES, TEXT_SIZES, HEADING_WEIGHTS, RADII, SHADOWS, BOX_WIDTHS,
  MIN_HEIGHTS, BORDER_WIDTHS, OWN_FONT_BLOCKS, MIN_CONTRAST,
} from '@shared/blockStyle.js'
import { DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { spaceChoices } from '../builderWords'
import { Choice, ColourRow, Fold, FontRow, Hint, List, PictureRow, Slide } from '../editors/parts'

const SCHEME_LABELS = {
  light: ['Light', 'The page\'s colours'],
  dark: ['Dark', 'Light words on dark'],
  brand: ['Brand', 'Your primary colour'],
  accent: ['Accent', 'Your accent colour'],
}
const ANGLE_LABELS = { 0: 'Upwards', 45: 'To the top right', 90: 'Left to right', 135: 'To the bottom right',
  180: 'Downwards', 225: 'To the bottom left', 270: 'Right to left', 315: 'To the top left' }
const SIZE_LABELS = { sm: 'Small', md: 'Medium', lg: 'Large', xl: 'Extra large' }
const WEIGHT_LABELS = { 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }
const RADIUS_LABELS = { none: 'Square', sm: 'A little round', md: 'Round', lg: 'Very round' }
const SHADOW_LABELS = { sm: 'Soft', md: 'Medium', lg: 'Deep' }
const HEIGHT_LABELS = { sm: 'Short', md: 'Medium', lg: 'Tall', screen: 'Full screen' }
const WIDTH_LABELS = { narrow: 'Narrow', medium: 'Medium', wide: 'Wide' }
const LINE_LABELS = { 0: 'None', 1: 'Thin', 2: 'Medium', 4: 'Thick', 8: 'Very thick' }
// The element colours: [key, label, hint], button ones under colours.button.
const ELEMENT_COLOURS = [
  ['heading', 'Headings', null],
  ['text', 'Words', 'Paragraphs and lists. Quieter words follow them.'],
  ['link', 'Links', null],
  ['button.bg', 'Buttons', null],
  ['button.fg', 'Words on buttons', 'As usual: dark or light, whichever reads on the button.'],
  ['card', 'Boxes', 'Boxes inside the block, such as dishes, reviews and hours.'],
]
const CONTRAST_PARTS = { text: 'The words', heading: 'The headings', link: 'The links', button: 'The words on the buttons' }
const usual = list => [['', 'As usual'], ...list]

export function DesignPanel({ design, onChange, colours, boxedSteps, scope, type }) {
  const d = normaliseDesign(design)
  const [device, setDevice] = useState('desktop')
  const steps = (Array.isArray(boxedSteps) && boxedSteps.length === DEFAULT_BOXED_STEPS.length) ? boxedSteps : DEFAULT_BOXED_STEPS

  // Every change goes through normaliseDesign(), so what is stored is the
  // shape the site reads; an empty design is removed.
  function put(next) {
    const clean = normaliseDesign(next)
    // Picture chosen with none picked yet: kept, so it stays chosen while
    // other parts change (the site draws nothing for it).
    if (!clean.bg && next?.bg?.type === 'image' && !next.bg.image_url) clean.bg = { type: 'image', image_url: null }
    onChange(Object.keys(clean).length ? clean : undefined)
  }
  // What the panel builds on: the clean design, and a Picture chosen but not
  // picked yet, which the clean design leaves out.
  const pending = design?.bg?.type === 'image' && !d.bg
  const cur = pending ? { ...d, bg: { type: 'image', image_url: null } } : d
  const without = (key) => { const n = { ...cur }; delete n[key]; return n }

  const contrasts = designContrasts(d, colours, type).filter(x => x.ratio < MIN_CONTRAST)
  const textOwn = !!d.colours?.text
  // The words on the background are noted under Background, unless their
  // colour is set here: then under Colours of each part, with the rest.
  const bgLow = textOwn ? [] : contrasts.filter(x => x.part === 'text')
  const partLow = contrasts.filter(x => x.part !== 'text' || textOwn)

  // Step D2's parts: each setting is set, or left to the theme ('' / null).
  const ec = d.colours || {}
  function elementColour(key) { return key.startsWith('button.') ? ec.button?.[key.slice(7)] : ec[key] }
  function setElementColour(key, v) {
    const next = { ...ec, button: { ...(ec.button || {}) } }
    if (key.startsWith('button.')) { if (v) next.button[key.slice(7)] = v; else delete next.button[key.slice(7)] }
    else if (v) next[key] = v; else delete next[key]
    put({ ...cur, colours: next })
  }
  const ty = d.type || {}
  function setType(part, key, v) {
    const next = { ...ty, [part]: { ...(ty[part] || {}) } }
    if (v == null || v === '') delete next[part][key]; else next[part][key] = v
    put({ ...cur, type: next })
  }
  const bx = d.box || {}
  function setBox(key, v) {
    const next = { ...bx }
    if (v == null || v === '') delete next[key]; else next[key] = v
    put({ ...cur, box: next })
  }
  const ownFonts = OWN_FONT_BLOCKS.has(type)
  // Picture chosen with no picture yet: kept as chosen (the stored design
  // keeps it; the site draws nothing for it until a picture is picked).
  const bgType = design?.bg?.type === 'image' ? 'image' : (d.bg?.type || '')
  const sp = d.space || {}
  const spFor = device === 'mobile' ? (sp.mobile || {}) : sp
  function setSpace(side, v) {
    const next = { ...sp, mobile: { ...(sp.mobile || {}) } }
    const target = device === 'mobile' ? next.mobile : next
    if (v === null) delete target[side]; else target[side] = v
    put({ ...cur, space: next })
  }
  const devices = d.visibility ? d.visibility.devices : ['desktop', 'mobile']
  function toggleDevice(k) {
    const next = devices.includes(k) ? devices.filter(x => x !== k) : [...devices, k]
    if (!next.length) return
    put({ ...cur, visibility: { devices: next } })
  }
  const low = (x, on) => CONTRAST_PARTS[x.part] + ' are hard to read ' + on + ' (' + x.ratio.toFixed(1) + ' to 1, aim for ' + MIN_CONTRAST + ' or more). '

  return (
    <div className="space-y-5" data-testid="design-panel">
      <Part title="Colours" changed={!!d.scheme} onReset={() => put(without('scheme'))}>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Colours">
          <Scheme on={!d.scheme} onClick={() => put(without('scheme'))} label="As usual" />
          {SCHEMES.map(k => (
            <Scheme key={k} on={d.scheme === k} onClick={() => put({ ...cur, scheme: k })}
              colours={schemeColours(k, colours)} label={SCHEME_LABELS[k][0]} says={SCHEME_LABELS[k][1]} />
          ))}
        </div>
        <Hint>One tap sets the background, words, links and buttons from Brand &amp; theme. Blocks inside this one follow.</Hint>
      </Part>

      <Part title="Background" changed={!!cur.bg} onReset={() => put(without('bg'))}>
        <Segmented label="Background" value={bgType} options={[['', 'As usual'], ['colour', 'Colour'], ['gradient', 'Two colours'], ['image', 'Picture']].map(([value, label]) => ({ value, label }))}
          onChange={k => {
            if (!k) return put(without('bg'))
            if (k === bgType) return
            if (k === 'colour') return put({ ...cur, bg: { type: 'colour', colour: 'surface' } })
            if (k === 'gradient') return put({ ...cur, bg: { ...DEFAULT_GRADIENT } })
            // A picture is chosen below; until then the type shows as chosen.
            put(withPicture(cur, null))
          }} />
        {d.bg?.type === 'colour' && (
          <ColourRow label="Colour" required value={d.bg.colour} onChange={v => put({ ...cur, bg: { type: 'colour', colour: v } })} />
        )}
        {d.bg?.type === 'gradient' && (
          <>
            <ColourRow label="From" required value={d.bg.from} onChange={v => put({ ...cur, bg: { ...d.bg, from: v } })} />
            <ColourRow label="To" required value={d.bg.to} onChange={v => put({ ...cur, bg: { ...d.bg, to: v } })} />
            <List label="Which way" value={String(d.bg.angle)} onChange={v => put({ ...cur, bg: { ...d.bg, angle: Number(v) } })}
              options={GRADIENT_ANGLES.map(a => [String(a), ANGLE_LABELS[a]])} />
          </>
        )}
        {bgType === 'image' && (
          <PictureBackground bg={d.bg?.type === 'image' ? d.bg : null} scope={scope}
            onChange={bg => put(bg ? { ...cur, bg } : withPicture(cur, null))} />
        )}
        {bgLow.map(x => (
          <p key={x.part} className="text-sm text-amber-800" data-testid="design-contrast">
            {low(x, 'on this background') + 'Try one of the colours above, or another background.'}
          </p>
        ))}
      </Part>

      <Part title="Space above and below" changed={!!d.space} onReset={() => put(without('space'))}>
        <Segmented label="The space on" value={device} onChange={setDevice}
          options={[{ value: 'desktop', label: 'Computers' }, { value: 'mobile', label: 'Phones' }]} />
        {device === 'mobile' && <Hint>Phones take the same space as computers unless you set theirs here. The phone view shows it.</Hint>}
        <div className="grid grid-cols-2 gap-2">
          {[['top', 'Above'], ['bottom', 'Below']].map(([side, label]) => (
            <List key={side} label={label} value={spFor[side] == null ? '' : String(spFor[side])}
              onChange={v => setSpace(side, v === '' ? null : Number(v))}
              options={spaceChoices(steps, { usual: device === 'mobile' ? 'As on computers' : 'As usual' }).map(o => [o.value, o.label])} />
          ))}
        </div>
      </Part>

      <div>
        <Fold id="look-parts" title="Colours of each part" says={says(d.colours)}>
          <Hint>As usual: from the colours above, or from Brand &amp; theme.</Hint>
          {ELEMENT_COLOURS.map(([key, label, hint]) => (
            <ColourRow key={key} label={label} hint={hint} testid={'design-colour-' + key.replace('.', '-')}
              value={elementColour(key) || ''} onChange={v => setElementColour(key, v)} />
          ))}
          <Reset on={!!d.colours} onClick={() => put(without('colours'))} />
        </Fold>
        {partLow.map(x => (
          <p key={x.part} className="text-sm text-amber-800 mt-2" data-testid={'design-contrast-' + x.part}>
            {low(x, x.part === 'button' ? 'on them' : 'on this background') + 'Pick a darker or lighter colour under Colours of each part.'}
          </p>
        ))}

        <Fold id="look-letters" title="Letters" says={ownFonts ? 'Under What it says for this block.' : says(d.type)}>
          {ownFonts ? (
            <Hint testid="design-type-own">This block&apos;s fonts and sizes are under What it says.</Hint>
          ) : (
            <>
              <FontRow label="Font of the headings" part="heading" value={ty.heading?.font || ''} onChange={v => setType('heading', 'font', v)} />
              <List label="Size of the headings" value={ty.heading?.size || ''} onChange={v => setType('heading', 'size', v)}
                options={usual(Object.keys(HEADING_SIZES).map(k => [k, SIZE_LABELS[k]]))} />
              <List label="How bold the headings are" testid="design-heading-weight" value={String(ty.heading?.weight || '')}
                onChange={v => setType('heading', 'weight', v ? Number(v) : null)}
                options={usual(HEADING_WEIGHTS.map(w => [String(w), WEIGHT_LABELS[w]]))} />
              <Choice label="Letters of the headings" value={ty.heading?.case || ''} onChange={v => setType('heading', 'case', v)}
                options={usual([['none', 'As typed'], ['upper', 'CAPITALS']])} />
              <FontRow label="Font of the words" part="body" value={ty.text?.font || ''} onChange={v => setType('text', 'font', v)} />
              <List label="Size of the words" value={ty.text?.size || ''} onChange={v => setType('text', 'size', v)}
                options={usual(Object.keys(TEXT_SIZES).map(k => [k, SIZE_LABELS[k]]))} />
              <Reset on={!!d.type} onClick={() => put(without('type'))} />
            </>
          )}
        </Fold>

        <Fold id="look-box" title="Size and edges" says={says(d.box)}>
          <Choice label="No wider than" hint="The whole block with its background, in the middle of the page." value={bx.width || ''} onChange={v => setBox('width', v)}
            options={[['', 'No limit'], ...Object.keys(BOX_WIDTHS).map(k => [k, WIDTH_LABELS[k]])]} />
          <List label="At least this tall" hint="What is in it sits in the middle when there is room to spare." value={bx.min_height || ''} onChange={v => setBox('min_height', v)}
            options={usual(Object.keys(MIN_HEIGHTS).map(k => [k, HEIGHT_LABELS[k]]))} />
          <List label="Corners" value={bx.radius || ''} onChange={v => setBox('radius', v)}
            options={usual(Object.keys(RADII).map(k => [k, RADIUS_LABELS[k]]))} />
          <Choice label="Shadow" value={bx.shadow || ''} onChange={v => setBox('shadow', v)}
            options={[['', 'None'], ...Object.keys(SHADOWS).map(k => [k, SHADOW_LABELS[k]])]} />
          <List label="Line round it" value={String(bx.border?.width || 0)}
            onChange={v => setBox('border', Number(v) ? { width: Number(v), colour: bx.border?.colour || 'border' } : null)}
            options={BORDER_WIDTHS.map(w => [String(w), LINE_LABELS[w] || w + ' px'])} />
          {bx.border && (
            <ColourRow label="Colour of the line" required value={bx.border.colour} onChange={v => setBox('border', { ...bx.border, colour: v })} />
          )}
          <Reset on={!!d.box} onClick={() => put(without('box'))} />
        </Fold>

        <Fold id="look-devices" title="Computers and phones" says={devices.length === 2 ? 'Shows on both.' : devices[0] === 'mobile' ? 'Shows on phones only.' : 'Shows on computers only.'}>
          <div role="group" aria-label="Show on">
            {[['desktop', 'Show on computers'], ['mobile', 'Show on phones']].map(([k, label]) => (
              <Check key={k} label={label} checked={devices.includes(k)} disabled={devices.includes(k) && devices.length === 1} onChange={() => toggleDevice(k)} />
            ))}
          </div>
          <Hint>A phone is a screen up to 700 px wide. To hide the block everywhere, use Hide from guests under More.</Hint>
          <Reset on={!!d.visibility} onClick={() => put(without('visibility'))} />
        </Fold>
      </div>
    </div>
  )
}

const says = set => (set ? 'Changed for this block.' : 'As usual.')

function Reset({ on, onClick }) {
  return on ? <Btn kind="quiet" onClick={onClick}>Reset</Btn> : null
}

// Colours that go together, shown on a pair of letters.
function Scheme({ on, onClick, colours, label, says: line }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={on}
      className={cn('flex items-center gap-2 text-left text-sm rounded-lg min-h-[56px] px-2.5 py-1.5 touch-manipulation',
        on ? 'bg-foreground text-background font-medium' : 'bg-accent hover:bg-muted')}>
      {colours && (
        <span aria-hidden="true" className="w-8 h-8 rounded-md border shrink-0 inline-flex items-center justify-center text-sm font-bold"
          style={{ background: colours.bg, color: colours.text }}>Aa</span>
      )}
      <span className="min-w-0 leading-tight">
        <span className="block">{label}</span>
        {line && <span className={cn('block text-xs font-normal', on ? 'opacity-80' : 'text-muted-foreground')}>{line}</span>}
      </span>
    </button>
  )
}

function Part({ title, changed, onReset, children }) {
  return (
    <section className="space-y-3">
      <div className="flex items-center gap-2 min-h-[48px] -mb-1">
        <h3 className="text-base font-extrabold flex-1">{title}</h3>
        {changed && <Btn kind="quiet" aria-label={'Reset ' + title.toLowerCase()} onClick={onReset}>Reset</Btn>}
      </div>
      {children}
    </section>
  )
}

// A picture behind the block: choose it, tap where its focal point is (the
// part kept in view however the block is cropped), and a shade over it.
function PictureBackground({ bg, onChange, scope }) {
  const focal = bg?.focal || [0.5, 0.5]
  const overlay = bg?.overlay || null
  function setFocal(e) {
    // A key press (Enter or Space) has no point on the picture: the arrows move it.
    if (e.detail === 0) return
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width))
    const y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    onChange({ ...bg, focal: [Math.round(x * 100) / 100, Math.round(y * 100) / 100] })
  }
  function nudgeFocal(e) {
    const move = { ArrowLeft: [-0.05, 0], ArrowRight: [0.05, 0], ArrowUp: [0, -0.05], ArrowDown: [0, 0.05] }[e.key]
    if (!move) return
    e.preventDefault()
    const at = (v, dv) => Math.round(Math.min(1, Math.max(0, v + dv)) * 100) / 100
    onChange({ ...bg, focal: [at(focal[0], move[0]), at(focal[1], move[1])] })
  }
  return (
    <>
      <PictureRow label="Picture" url={bg?.image_url || null} scope={scope || 'website:block-background'}
        onChange={url => onChange(url ? withPicture({ bg }, url).bg : null)} />
      {bg?.image_url && (
        <>
          <Field group label="Keep this part in view" hint="Tap what should always show, whatever the size of the screen.">
            <button type="button" onClick={setFocal} onKeyDown={nudgeFocal} aria-label="Set the part to keep in view: tap the picture, or use the arrow keys" data-testid="design-focal"
              className="relative block w-full rounded-lg border overflow-hidden touch-manipulation bg-muted">
              <img src={bg.image_url} alt="" draggable={false} className="block w-full h-auto" />
              <span aria-hidden="true" className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.6)]"
                style={{ left: `${focal[0] * 100}%`, top: `${focal[1] * 100}%` }} />
            </button>
          </Field>
          <ColourRow label="Shade over the picture" hint="Darkens or tints the picture so the words read." none="None" value={overlay?.colour || ''}
            onChange={v => onChange(v ? { ...bg, overlay: { colour: v, opacity: overlay?.opacity || DEFAULT_SHADE.opacity } } : { ...bg, overlay: undefined })} />
          {overlay && (
            <Slide label="How strong the shade is" min={0.05} max={0.9} step={0.05} value={overlay.opacity} says={Math.round(overlay.opacity * 100) + '%'}
              onChange={v => onChange({ ...bg, overlay: { ...overlay, opacity: v } })} />
          )}
        </>
      )}
    </>
  )
}
