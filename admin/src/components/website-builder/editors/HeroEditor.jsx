// Editor for the hero block.
//
// The hero is a composable single-block layout: optional pre-header
// "eyebrow", optional dotted divider, optional centered logo flanked by
// decorative flourishes, headline (rich-html for its accent words),
// subheading, and a list of CTAs. Its background is the Design tab; its
// fonts are the Fonts sections here. What each setting draws is
// shared/heroBlock.js, which the site and the canvas both use.

import { Plus, X } from 'lucide-react'
import { ImageField, FormRow, Pills, Check } from '../shared'
import { FontChoice } from '../FontChoice'
import { LinkPicker } from '../LinkPicker'
import { HERO_FONT_DEFAULTS } from '@shared/heroBlock.js'

const select = 'w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[48px] touch-manipulation'

function Input({ value, onChange, placeholder = '', className = '' }) {
  return (
    <input value={value || ''} onChange={e => onChange(e.target.value)}
      placeholder={placeholder}
      className={`w-full text-sm border rounded-md px-2 py-1.5 min-h-[48px] touch-manipulation ${className}`} />
  )
}
function Area({ value, onChange, placeholder = '', rows = 3 }) {
  return (
    <textarea value={value || ''} onChange={e => onChange(e.target.value)}
      placeholder={placeholder} rows={rows}
      className="w-full text-sm border rounded-md px-2 py-1.5 touch-manipulation" />
  )
}
export function HeroEditor({ data, onChange, openDesign }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []

  function patchCta(i, patch) {
    const next = ctas.slice(); next[i] = { ...next[i], ...patch }
    set('ctas')(next)
  }
  function addCta() {
    set('ctas')([...ctas, { text: 'New button', link: '/', style: 'secondary' }])
  }
  function removeCta(i) {
    set('ctas')(ctas.filter((_, j) => j !== i))
  }

  return (
    <div className="space-y-5">
      {/* ── Background: the Design tab ────── */}
      <div>
        <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Background</p>
        <p className="text-xs text-muted-foreground">
          The picture behind the hero (with its focal point and shade), a gradient or a colour is in the Design tab.
        </p>
        {openDesign && (
          <button type="button" onClick={openDesign} data-testid="hero-open-design"
            className="mt-2 text-sm border rounded-md px-3 min-h-[48px] bg-background hover:bg-accent touch-manipulation">
            Open the Design tab
          </button>
        )}
      </div>

      {/* ── Eyebrow + dotted divider ──────── */}
      <div>
        <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Small line above the heading</p>
        <div className="space-y-3">
          <FormRow label="Pre-header text" hint="Small uppercase line above the logo. Leave blank to hide.">
            <Input value={data.eyebrow_text} onChange={set('eyebrow_text')}
              placeholder="e.g. Welcome" />
          </FormRow>
          <Check checked={!!data.show_dotted_divider}
            onChange={set('show_dotted_divider')}
            label="Show dotted-line ornament under the eyebrow" />
        </div>
      </div>

      {/* ── Logo + flourishes ─────────────── */}
      <div>
        <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Centered logo</p>
        <div className="space-y-3">
          <FormRow label="Logo image" hint="Optional centered hero logo (overrides the brand logo). Its alt text is the picture's in the Media library, else the heading.">
            <ImageField url={data.logo_url} onChange={set('logo_url')}
              scope="website:hero-logo" />
          </FormRow>
          {data.logo_url && (
            <FormRow label="Logo size">
              <select value={data.logo_size || 'medium'}
                onChange={e => set('logo_size')(e.target.value)}
                className={select}>
                <option value="small">Small (180px)</option>
                <option value="medium">Medium (240px)</option>
                <option value="large">Large (320px)</option>
              </select>
            </FormRow>
          )}
          <FormRow label="Decoration on the LEFT of the logo"
            hint="Small image / icon flanking the logo. Leave blank to hide.">
            <ImageField url={data.flourish_left_url} onChange={set('flourish_left_url')}
              scope="website:hero-flourish" />
          </FormRow>
          <FormRow label="Decoration on the RIGHT of the logo">
            <ImageField url={data.flourish_right_url} onChange={set('flourish_right_url')}
              scope="website:hero-flourish" />
          </FormRow>
        </div>
      </div>

      {/* ── Heading + subheading ──────────── */}
      <div>
        <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Headline</p>
        <div className="space-y-3">
          <FormRow label="Heading (HTML)"
            hint="Put words in <em>...</em> to make them accent words, in the accent font (Accent words, below). Use <br /> for line breaks.">
            <Area value={data.heading_html || data.heading || ''}
              onChange={v => onChange({ ...data, heading_html: v, heading: v.replace(/<[^>]+>/g, '') })}
              placeholder="e.g. Good food,<br />made <em>with care</em>."
              rows={4} />
          </FormRow>
          <FormRow label="Subheading">
            <Area value={data.subheading || ''} onChange={set('subheading')}
              placeholder="One or two lines under the heading." rows={3} />
          </FormRow>
        </div>
      </div>

      {/* ── CTAs ──────────────────────────── */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide">Buttons</p>
          <button type="button" onClick={addCta}
            className="text-sm inline-flex items-center gap-1 bg-primary/10 text-primary rounded-md px-3 min-h-[48px] font-medium touch-manipulation">
            <Plus className="w-3 h-3" /> Add button
          </button>
        </div>
        <div className="space-y-2">
          {ctas.map((cta, i) => (
            <div key={i} className="border rounded p-2 space-y-2 bg-muted/30">
              <div className="flex items-center gap-2">
                <Input value={cta.text} onChange={v => patchCta(i, { text: v })}
                  placeholder="Button text" />
                <button type="button" onClick={() => removeCta(i)} aria-label="Remove this button" title="Remove this button"
                  className="text-destructive hover:bg-destructive/10 w-12 h-12 shrink-0 inline-flex items-center justify-center rounded touch-manipulation">
                  <X className="w-4 h-4" />
                </button>
              </div>
              {/* The link on a row of its own, so its name and any warning
                  have the panel's width. */}
              <LinkPicker value={cta.link} onChange={v => patchCta(i, { link: v })} />
              <select value={cta.style || 'primary'} aria-label="Button style"
                onChange={e => patchCta(i, { style: e.target.value })}
                className="w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[48px]">
                <option value="primary">Primary button</option>
                <option value="secondary">Secondary button</option>
              </select>
            </div>
          ))}
        </div>
      </div>

      {/* ── Size and alignment ────────────── */}
      <div>
        <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Size and alignment</p>
        <div className="grid grid-cols-2 gap-2">
          <FormRow label="Height">
            <select value={data.height || 'medium'} onChange={e => set('height')(e.target.value)}
              aria-label="Height" className={select}>
              <option value="small">Small</option>
              <option value="medium">Medium</option>
              <option value="large">Large</option>
              <option value="full">Full screen</option>
            </select>
          </FormRow>
          <FormRow label="Align">
            <select value={data.align || 'center'} onChange={e => set('align')(e.target.value)}
              aria-label="Align" className={select}>
              <option value="center">Center</option>
              <option value="left">Left</option>
            </select>
          </FormRow>
        </div>
      </div>

      {/* ── Fonts ─────────────────────────── */}
      <div data-testid="hero-fonts" className="space-y-5">
        <div>
          <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Heading font</p>
          <div className="space-y-3">
            <FontChoice label="Heading font" value={data.heading_font} onChange={set('heading_font')} part="heading" />
            <FormRow label="Size" hint="Shrinks to fit on phones.">
              <Pills value={data.heading_size || HERO_FONT_DEFAULTS.heading_size} onChange={set('heading_size')} label="Heading size"
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Huge']]} />
            </FormRow>
            <FormRow label="Weight">
              <select value={String(data.heading_weight || '')} onChange={e => set('heading_weight')(e.target.value)}
                aria-label="Heading weight" className={select}>
                <option value="">Theme heading weight</option>
                <option value="300">Light (300)</option>
                <option value="400">Regular (400)</option>
                <option value="500">Medium (500)</option>
                <option value="600">Semi-bold (600)</option>
                <option value="700">Bold (700)</option>
                <option value="800">Extra bold (800)</option>
              </select>
            </FormRow>
            <div className="flex flex-wrap gap-x-5">
              <Check label="Italic" checked={data.heading_italic} onChange={set('heading_italic')} />
              <Check label="Capitals" checked={data.heading_caps} onChange={set('heading_caps')} />
            </div>
          </div>
        </div>

        <div>
          <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Accent words</p>
          <p className="text-xs text-muted-foreground mb-2">
            The words you put in &lt;em&gt; in the heading. A handwriting font stands them upright; any other leans them.
          </p>
          <FontChoice label="Accent words font" value={data.accent_font} onChange={set('accent_font')} part="accent" />
        </div>

        <div>
          <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Text font</p>
          <p className="text-xs text-muted-foreground mb-2">The small line above and the line below the heading.</p>
          <div className="space-y-3">
            <FontChoice label="Text font" value={data.text_font} onChange={set('text_font')} part="body" />
            <FormRow label="Size of the line below">
              <Pills value={data.text_size || HERO_FONT_DEFAULTS.text_size} onChange={set('text_size')} label="Size of the line below"
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
            </FormRow>
            <Check label="Line below in italics" checked={data.text_italic} onChange={set('text_italic')} />
          </div>
        </div>

        <div>
          <p className="text-[10px] uppercase font-semibold text-muted-foreground tracking-wide mb-2">Button font</p>
          <div className="space-y-3">
            <FontChoice label="Button font" value={data.button_font} onChange={set('button_font')} part="body" />
            <Check label="Capitals" checked={data.button_caps} onChange={set('button_caps')} />
          </div>
        </div>
      </div>
    </div>
  )
}
