// canvas/DesignPanel.jsx
//
// The block settings' Design tab (website builder step D1): the block's
// data.design, the same for every block (shared/blockStyle.js). Each part
// starts at "Theme"; one that is set shows a dot and a Reset. The site's
// blocks/renderer.eta and the canvas's BlockNode draw it from the same rule.

import { useState } from 'react'
import { Check } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  normaliseDesign, schemeColours, designContrast, withPicture, SCHEMES, SPACE_STEPS, GRADIENT_ANGLES,
  DEFAULT_GRADIENT, DEFAULT_SHADE,
} from '@shared/blockStyle.js'
import { DEFAULT_BOXED_STEPS } from '../boxedLayout'
import { ThemeColourPicker } from '../ThemeColourPicker'
import { ImageField, FormRow } from '../shared'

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

  const ratio = designContrast(d, colours, type)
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
        {ratio != null && ratio < 4.5 && (
          <p className="text-xs mt-1.5 text-amber-700" data-testid="design-contrast">
            Words on this background: {ratio.toFixed(1)} to 1, hard to read (aim for 4.5 or more). Try a scheme, or another colour.
          </p>
        )}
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
        <p className="text-xs text-muted-foreground mt-1.5">Phones are screens 700 px wide or less. A hidden block shows faded in that preview.</p>
      </Part>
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
