// canvas/DesignPanel.jsx
//
// The block settings' Design tab (website builder steps D1 and D2): the
// block's data.design, the same for every block (shared/blockStyle.js):
// scheme, background, spacing and devices (D1), then the colours of its
// headings, words, links, buttons and cards, its fonts and type, and its box
// (border, corners, shadow, width and height) (D2). Each part starts at
// "Theme"; one that is set shows a dot and a Reset, and so does each setting
// in it. The site's blocks/renderer.eta and the canvas's BlockNode draw it
// from the same rule.

import { useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  normaliseDesign, schemeColours, designContrasts, withPicture, SCHEMES, SPACE_STEPS, GRADIENT_ANGLES,
  DEFAULT_GRADIENT, DEFAULT_SHADE, HEADING_SIZES, TEXT_SIZES, HEADING_WEIGHTS, RADII, SHADOWS, BOX_WIDTHS,
  MIN_HEIGHTS, BORDER_WIDTHS, OWN_FONT_BLOCKS, MIN_CONTRAST,
} from '@shared/blockStyle.js'
import { DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { ThemeColourPicker } from '../ThemeColourPicker'
import { ImageField, FormRow } from '../shared'
import { FontChoice } from '../FontChoice'

const SCHEME_LABELS = {
  light: ['Light', "The page's own colours"],
  dark: ['Dark', 'A dark band, light words'],
  brand: ['Brand', 'Your primary colour'],
  accent: ['Accent', 'Your accent colour'],
}
const BG_LABELS = [['', 'Theme'], ['colour', 'Colour'], ['gradient', 'Gradient'], ['image', 'Picture']]
const ANGLE_LABELS = { 0: 'Upwards', 45: 'To top right', 90: 'Left to right', 135: 'To bottom right',
  180: 'Downwards', 225: 'To bottom left', 270: 'Right to left', 315: 'To top left' }

const choice = (on) => cn('text-sm border rounded-md min-h-[48px] px-2 touch-manipulation',
  on ? 'bg-primary/10 border-primary text-primary font-medium' : 'bg-background hover:bg-accent')

const SIZE_LABELS = { sm: 'Small', md: 'Medium', lg: 'Large', xl: 'Extra large' }
const WEIGHT_LABELS = { 400: 'Regular', 500: 'Medium', 600: 'Semi-bold', 700: 'Bold', 800: 'Extra bold', 900: 'Black' }
const RADIUS_LABELS = { none: 'Square', sm: 'Small', md: 'Medium', lg: 'Large' }
const SHADOW_LABELS = { sm: 'Soft', md: 'Medium', lg: 'Deep' }
const HEIGHT_LABELS = { sm: 'Short', md: 'Medium', lg: 'Tall', screen: 'Full screen' }
// The element colours: [key, label, hint], button ones under colours.button.
const ELEMENT_COLOURS = [
  ['heading', 'Headings', null],
  ['text', 'Text', 'The block\'s paragraphs and lists; quieter words follow them.'],
  ['link', 'Links', null],
  ['button.bg', 'Buttons', null],
  ['button.fg', 'Button words', 'Theme picks dark or light words that read on the button.'],
  ['card', 'Cards', 'Boxes inside the block (menu items, reviews, hours).'],
]
const CONTRAST_PARTS = { text: 'Text', heading: 'Headings', link: 'Links', button: 'Button words' }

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
  // colour is set here: then under Colours of parts, with the rest.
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

  return (
    <div className="space-y-5" data-testid="design-panel">
      <Part title="Colours" changed={!!d.scheme} onReset={() => put(without('scheme'))}>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Colour scheme">
          <button type="button" onClick={() => put(without('scheme'))} aria-pressed={!d.scheme} className={choice(!d.scheme)}>
            Theme
          </button>
          {SCHEMES.map(k => {
            const s = schemeColours(k, colours)
            return (
              <button key={k} type="button" onClick={() => put({ ...cur, scheme: k })} aria-pressed={d.scheme === k}
                className={cn(choice(d.scheme === k), 'flex items-center gap-2 text-left')}>
                <span aria-hidden="true" className="w-7 h-7 rounded-md border shrink-0 inline-flex items-center justify-center text-[11px] font-bold"
                  style={{ background: s.bg, color: s.text }}>Aa</span>
                <span className="min-w-0 leading-tight">
                  <span className="block">{SCHEME_LABELS[k][0]}</span>
                  <span className="block text-[10px] text-muted-foreground font-normal truncate">{SCHEME_LABELS[k][1]}</span>
                </span>
              </button>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">A scheme sets the block&apos;s background, words, links and buttons from Brand &amp; theme; blocks inside it follow.</p>
      </Part>

      <Part title="Background" changed={!!cur.bg} onReset={() => put(without('bg'))}>
        <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Background">
          {BG_LABELS.map(([k, label]) => (
            <button key={k || 'theme'} type="button" aria-pressed={bgType === k} className={choice(bgType === k)}
              onClick={() => {
                if (!k) return put(without('bg'))
                if (k === bgType) return
                if (k === 'colour') return put({ ...cur, bg: { type: 'colour', colour: 'surface' } })
                if (k === 'gradient') return put({ ...cur, bg: { ...DEFAULT_GRADIENT } })
                // A picture is chosen below; until then the type shows as chosen.
                put(withPicture(cur, null))
              }}>
              {label}
            </button>
          ))}
        </div>
        {d.bg?.type === 'colour' && (
          <FormRow label="Colour">
            <ThemeColourPicker value={d.bg.colour} allowNone={false}
              onChange={v => put({ ...cur, bg: { type: 'colour', colour: v } })} />
          </FormRow>
        )}
        {d.bg?.type === 'gradient' && (
          <>
            <FormRow label="From">
              <ThemeColourPicker value={d.bg.from} allowNone={false} onChange={v => put({ ...cur, bg: { ...d.bg, from: v } })} />
            </FormRow>
            <FormRow label="To">
              <ThemeColourPicker value={d.bg.to} allowNone={false} onChange={v => put({ ...cur, bg: { ...d.bg, to: v } })} />
            </FormRow>
            <FormRow label="Direction">
              <select value={d.bg.angle} onChange={e => put({ ...cur, bg: { ...d.bg, angle: Number(e.target.value) } })}
                className="w-full text-sm border rounded-md px-2 bg-background min-h-[48px] touch-manipulation">
                {GRADIENT_ANGLES.map(a => <option key={a} value={a}>{ANGLE_LABELS[a]}</option>)}
              </select>
            </FormRow>
          </>
        )}
        {bgType === 'image' && (
          <PictureBackground bg={d.bg?.type === 'image' ? d.bg : null} scope={scope}
            onChange={bg => put(bg ? { ...cur, bg } : withPicture(cur, null))} />
        )}
        {bgLow.map(x => (
          <p key={x.part} className="text-xs mt-1.5 text-amber-700" data-testid="design-contrast">
            Text on this background: {x.ratio.toFixed(1)} to 1, hard to read (aim for {MIN_CONTRAST} or more). Try a scheme, or another colour.
          </p>
        ))}
      </Part>

      <Part title="Colours of parts" changed={!!d.colours} onReset={() => put(without('colours'))}>
        <p className="text-xs text-muted-foreground -mt-1">Theme: the colour from the scheme above, or from Brand &amp; theme.</p>
        {ELEMENT_COLOURS.map(([key, label, hint]) => (
          <Setting key={key} label={label} hint={hint} set={!!elementColour(key)} onReset={() => setElementColour(key, '')}
            testid={'design-colour-' + key.replace('.', '-')}>
            <ThemeColourPicker value={elementColour(key) || ''} noneLabel="Theme"
              onChange={v => setElementColour(key, v)} />
          </Setting>
        ))}
        {partLow.map(x => (
          <p key={x.part} className="text-xs text-amber-700" data-testid={'design-contrast-' + x.part}>
            {CONTRAST_PARTS[x.part]}: {x.ratio.toFixed(1)} to 1 {x.part === 'button' ? 'on the button' : 'on this background'}, hard to read (aim for {MIN_CONTRAST} or more). Pick a darker or lighter colour, or Theme.
          </p>
        ))}
      </Part>

      <Part title="Type" changed={!!d.type} onReset={() => put(without('type'))}>
        {ownFonts ? (
          <p className="text-xs text-muted-foreground" data-testid="design-type-own">
            This block&apos;s fonts and sizes are in its Content tab.
          </p>
        ) : (
          <>
            <Setting label="Heading font" set={!!ty.heading?.font} onReset={() => setType('heading', 'font', '')}>
              <FontChoice label="Heading font" part="heading" value={ty.heading?.font || ''} onChange={v => setType('heading', 'font', v)} />
            </Setting>
            <Setting label="Heading size" set={!!ty.heading?.size} onReset={() => setType('heading', 'size', '')}>
              <Choices label="Heading size" value={ty.heading?.size || ''} onChange={v => setType('heading', 'size', v)}
                options={[['', 'Theme'], ...Object.keys(HEADING_SIZES).map(k => [k, SIZE_LABELS[k]])]} />
            </Setting>
            <Setting label="Heading weight" set={!!ty.heading?.weight} onReset={() => setType('heading', 'weight', null)}>
              <select value={ty.heading?.weight || ''} aria-label="Heading weight" data-testid="design-heading-weight"
                onChange={e => setType('heading', 'weight', e.target.value ? Number(e.target.value) : null)}
                className="w-full text-sm border rounded-md px-2 bg-background min-h-[48px] touch-manipulation">
                <option value="">Theme</option>
                {HEADING_WEIGHTS.map(w => <option key={w} value={w}>{WEIGHT_LABELS[w]} ({w})</option>)}
              </select>
            </Setting>
            <Setting label="Heading letters" set={!!ty.heading?.case} onReset={() => setType('heading', 'case', '')}>
              <Choices label="Heading letters" value={ty.heading?.case || ''} onChange={v => setType('heading', 'case', v)}
                options={[['', 'Theme'], ['none', 'As typed'], ['upper', 'CAPITALS']]} />
            </Setting>
            <Setting label="Text font" set={!!ty.text?.font} onReset={() => setType('text', 'font', '')}>
              <FontChoice label="Text font" part="body" value={ty.text?.font || ''} onChange={v => setType('text', 'font', v)} />
            </Setting>
            <Setting label="Text size" set={!!ty.text?.size} onReset={() => setType('text', 'size', '')}>
              <Choices label="Text size" value={ty.text?.size || ''} onChange={v => setType('text', 'size', v)}
                options={[['', 'Theme'], ...Object.keys(TEXT_SIZES).map(k => [k, SIZE_LABELS[k]])]} />
            </Setting>
          </>
        )}
      </Part>

      <Part title="Box" changed={!!d.box} onReset={() => put(without('box'))}>
        <Setting label="Largest width" hint="The whole block, background too, centred on the page. Container width (above) is for what is inside it." set={!!bx.width} onReset={() => setBox('width', '')}>
          <Choices label="Largest width" value={bx.width || ''} onChange={v => setBox('width', v)}
            options={[['', 'No limit'], ...Object.keys(BOX_WIDTHS).map(k => [k, BOX_WIDTHS[k] + ' px'])]} />
        </Setting>
        <Setting label="Minimum height" hint="Its content sits in the middle when the block is taller." set={!!bx.min_height} onReset={() => setBox('min_height', '')}>
          <Choices label="Minimum height" value={bx.min_height || ''} onChange={v => setBox('min_height', v)}
            options={[['', 'Theme'], ...Object.keys(MIN_HEIGHTS).map(k => [k, HEIGHT_LABELS[k]])]} />
        </Setting>
        <Setting label="Corners" set={!!bx.radius} onReset={() => setBox('radius', '')}>
          <Choices label="Corners" value={bx.radius || ''} onChange={v => setBox('radius', v)}
            options={[['', 'Theme'], ...Object.keys(RADII).map(k => [k, RADIUS_LABELS[k]])]} />
        </Setting>
        <Setting label="Shadow" set={!!bx.shadow} onReset={() => setBox('shadow', '')}>
          <Choices label="Shadow" value={bx.shadow || ''} onChange={v => setBox('shadow', v)}
            options={[['', 'None'], ...Object.keys(SHADOWS).map(k => [k, SHADOW_LABELS[k]])]} />
        </Setting>
        <Setting label="Border" set={!!bx.border} onReset={() => setBox('border', null)}>
          <Choices label="Border" value={bx.border?.width || 0}
            onChange={w => setBox('border', w ? { width: w, colour: bx.border?.colour || 'border' } : null)}
            options={BORDER_WIDTHS.map(w => [w, w ? w + ' px' : 'None'])} />
          {bx.border && (
            <div className="mt-2">
              <ThemeColourPicker value={bx.border.colour} allowNone={false}
                onChange={v => setBox('border', { ...bx.border, colour: v })} />
            </div>
          )}
        </Setting>
      </Part>

      <Part title="Spacing" changed={!!d.space} onReset={() => put(without('space'))}>
        <div className="grid grid-cols-2 gap-1.5 mb-2" role="group" aria-label="Spacing for">
          {[['desktop', 'Desktop'], ['mobile', 'Phones']].map(([k, label]) => (
            <button key={k} type="button" onClick={() => setDevice(k)} aria-pressed={device === k} className={choice(device === k)}>
              {label}
            </button>
          ))}
        </div>
        {device === 'mobile' && (
          <p className="text-xs text-muted-foreground mb-2">Phones use the desktop spacing unless you set theirs here. The phone preview shows it.</p>
        )}
        {[['top', 'Space above'], ['bottom', 'Space below']].map(([side, label]) => (
          <FormRow key={side} label={label}>
            <div className="grid grid-cols-4 gap-1.5" role="group" aria-label={label + (device === 'mobile' ? ' on phones' : '')}>
              <button type="button" onClick={() => setSpace(side, null)} aria-pressed={spFor[side] == null}
                className={cn(choice(spFor[side] == null), 'text-xs px-0')}>
                {device === 'mobile' ? 'Same' : 'Theme'}
              </button>
              {SPACE_STEPS.map(n => (
                <button key={n} type="button" onClick={() => setSpace(side, n)} aria-pressed={spFor[side] === n}
                  title={n === 0 ? 'None' : `Step ${n}: ${steps[n - 1].value}${steps[n - 1].unit}`}
                  className={cn(choice(spFor[side] === n), 'text-xs px-0 leading-tight')}>
                  <span className="block">{n}</span>
                  <span className="block text-[9px] text-muted-foreground">{n === 0 ? '0' : `${steps[n - 1].value}${steps[n - 1].unit}`}</span>
                </button>
              ))}
            </div>
          </FormRow>
        ))}
      </Part>

      <Part title="Show on" changed={!!d.visibility} onReset={() => put(without('visibility'))}>
        <div className="grid grid-cols-2 gap-1.5" role="group" aria-label="Show on">
          {[['desktop', 'Desktop'], ['mobile', 'Phones']].map(([k, label]) => {
            const on = devices.includes(k)
            return (
              <button key={k} type="button" role="checkbox" aria-checked={on} onClick={() => toggleDevice(k)}
                disabled={on && devices.length === 1} className={cn(choice(on), 'disabled:opacity-60')}>
                <span className="inline-flex items-center gap-1.5">{on && <Check className="w-4 h-4" />}{label}</span>
              </button>
            )
          })}
        </div>
        <p className="text-xs text-muted-foreground mt-1.5">Phones are screens 700 px wide or less. A hidden block shows faded in that preview. To hide it everywhere, use Hide on the site (Advanced tab).</p>
      </Part>
    </div>
  )
}

// One setting in a part: its label, a dot and its own Reset when it is set.
function Setting({ label, hint, set, onReset, testid, children }) {
  return (
    <div data-testid={testid}>
      <div className="flex items-center gap-2 min-h-[32px]">
        <p className="text-xs font-medium text-foreground flex items-center gap-1.5">
          {label}
          {set && <span className="w-1.5 h-1.5 rounded-full bg-primary" aria-label="set" />}
        </p>
        {set && (
          <button type="button" onClick={onReset} aria-label={'Reset ' + label.toLowerCase()}
            className="ml-auto text-xs text-primary underline underline-offset-2 min-h-[48px] -my-2 px-2 touch-manipulation">
            Reset
          </button>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground mb-1">{hint}</p>}
      {children}
    </div>
  )
}

// Choice buttons in a wrapping row (values may be numbers or '').
function Choices({ label, value, options, onChange }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={String(k)} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={cn(choice(value === k), 'px-3')}>
          {text}
        </button>
      ))}
    </div>
  )
}

function Part({ title, changed, onReset, children }) {
  return (
    <section>
      <div className="flex items-center gap-2 mb-2 min-h-[48px]">
        <h4 className="text-[13px] font-semibold text-foreground flex items-center gap-1.5">
          {title}
          {changed && <span className="w-2 h-2 rounded-full bg-primary" aria-label="changed from the theme" />}
        </h4>
        {changed && (
          <button type="button" onClick={onReset}
            className="ml-auto text-sm text-primary underline underline-offset-2 min-h-[48px] px-2 touch-manipulation">
            Reset
          </button>
        )}
      </div>
      <div className="space-y-3">{children}</div>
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
      <FormRow label="Picture">
        <ImageField url={bg?.image_url || null} scope={scope || 'website:block-background'}
          onChange={url => onChange(url ? withPicture({ bg }, url).bg : null)} />
      </FormRow>
      {bg?.image_url && (
        <>
          <FormRow label="Focal point" hint="Tap the part of the picture that should always stay in view.">
            <button type="button" onClick={setFocal} onKeyDown={nudgeFocal} aria-label="Set the focal point: tap the picture, or use the arrow keys" data-testid="design-focal"
              className="relative block w-full rounded-md border overflow-hidden touch-manipulation bg-muted">
              <img src={bg.image_url} alt="" draggable={false} className="block w-full h-auto" />
              <span aria-hidden="true" className="absolute w-6 h-6 -ml-3 -mt-3 rounded-full border-2 border-white shadow-[0_0_0_2px_rgba(0,0,0,0.6)]"
                style={{ left: `${focal[0] * 100}%`, top: `${focal[1] * 100}%` }} />
            </button>
          </FormRow>
          <FormRow label="Shade over the picture" hint="Darken or tint the picture so the words read.">
            <ThemeColourPicker value={overlay?.colour || ''} noneLabel="None"
              onChange={v => onChange(v ? { ...bg, overlay: { colour: v, opacity: overlay?.opacity || DEFAULT_SHADE.opacity } } : { ...bg, overlay: undefined })} />
            {overlay && (
              <label className="flex items-center gap-3 min-h-[48px]">
                <span className="text-xs text-muted-foreground w-16">Strength</span>
                <input type="range" min={0.05} max={0.9} step={0.05} value={overlay.opacity}
                  aria-label="Shade strength"
                  onChange={e => onChange({ ...bg, overlay: { ...overlay, opacity: Number(e.target.value) } })}
                  className="flex-1 h-12 touch-manipulation" />
                <span className="text-xs tabular-nums w-10 text-right">{Math.round(overlay.opacity * 100)}%</span>
              </label>
            )}
          </FormRow>
        </>
      )}
    </>
  )
}
