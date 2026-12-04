// Editor for the CTA strip block (api/src/views/site/blocks/cta_strip.eta).
// What each setting does is in shared/ctaBlock.js, which the site and the
// canvas both draw with. `ctas[]` has the Hero block's shape ({ text, link,
// style }), with the same rows as HeroEditor.jsx.
import { Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FormRow, ImageField, Pills, Check } from '../shared'
import { LinkPicker } from '../LinkPicker'
import { FontPicker } from '../FontPicker'
import { FONT_OPTIONS } from '@shared/fonts.js'
import { styleObject } from '@shared/headingBlock.js'
import { CTA_DEFAULTS, CTA_ICONS, CTA_NEW_BUTTON, ctaIconMask, ctaIconSrc, ctaLayout } from '@shared/ctaBlock.js'

const input = 'w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[48px] touch-manipulation'
const MAX_BUTTONS = 3

function Section({ title, children }) {
  return (
    <div className="pt-4 border-t first:pt-0 first:border-t-0">
      <h3 className="text-[13px] font-semibold text-foreground mb-2">{title}</h3>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

// Theme font, the other theme font, or one picked from the list.
function FontChoice({ label, value, onChange, themeLabel, otherKey, otherLabel }) {
  const mode = !value ? 'theme' : value === otherKey ? 'other' : 'custom'
  return (
    <>
      <Pills value={mode} label={label}
        onChange={m => onChange(m === 'theme' ? '' : m === 'other' ? otherKey : (FONT_OPTIONS[0] || 'Inter'))}
        options={[['theme', themeLabel], ['other', otherLabel], ['custom', 'Pick a font']]} />
      {mode === 'custom' && (
        <div className="mt-2"><FontPicker fonts={FONT_OPTIONS} value={value} onChange={onChange} /></div>
      )}
    </>
  )
}

export function CtaStripEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []
  const visual = ['icon', 'image'].includes(data.visual) ? data.visual : 'none'
  // What the site will draw, so the grid marks the icon actually in use.
  const c = ctaLayout(data)
  const chosen = CTA_ICONS.find(ic => ic.key === c.iconKey)
  const noHeading = !String(data.heading || '').trim()

  function patchCta(i, patch) {
    const next = ctas.slice(); next[i] = { ...next[i], ...patch }
    set('ctas')(next)
  }

  return (
    <div className="space-y-4">
      <Section title="Text">
        <FormRow label="Heading">
          <input value={data.heading || ''} onChange={e => set('heading')(e.target.value)} aria-label="Heading" className={input} />
        </FormRow>
        <FormRow label="Line of text (optional)">
          <textarea rows={2} value={data.subheading || ''} onChange={e => set('subheading')(e.target.value)}
            aria-label="Line of text" className={input} />
        </FormRow>
      </Section>

      <Section title="Buttons">
        {ctas.length === 0 && (
          <p className="text-xs text-muted-foreground">No buttons yet. Add one below.</p>
        )}
        {ctas.map((cta, i) => (
          <div key={i} className="border rounded p-2 space-y-2 bg-muted/30">
            <div className="flex items-center gap-2">
              <input value={cta.text || ''} onChange={e => patchCta(i, { text: e.target.value })}
                placeholder="Button text" aria-label="Button text" className={input} />
              <button type="button" onClick={() => set('ctas')(ctas.filter((_, j) => j !== i))}
                aria-label="Remove this button" title="Remove this button"
                className="text-destructive hover:bg-destructive/10 w-12 h-12 shrink-0 inline-flex items-center justify-center rounded touch-manipulation">
                <X className="w-4 h-4" />
              </button>
            </div>
            <LinkPicker value={cta.link || ''} onChange={v => patchCta(i, { link: v })} />
            <select value={cta.style || 'primary'} aria-label="Button style"
              onChange={e => patchCta(i, { style: e.target.value })} className={input}>
              <option value="primary">Primary button</option>
              <option value="secondary">Secondary button</option>
            </select>
          </div>
        ))}
        {ctas.length < MAX_BUTTONS ? (
          <button type="button" onClick={() => set('ctas')([...ctas, { ...CTA_NEW_BUTTON }])}
            className="w-full min-h-[48px] text-sm inline-flex items-center justify-center gap-1.5 border border-dashed rounded-md text-primary font-medium hover:bg-primary/5 touch-manipulation">
            <Plus className="w-4 h-4" /> Add button
          </button>
        ) : (
          <p className="text-xs text-muted-foreground">Up to {MAX_BUTTONS} buttons.</p>
        )}
      </Section>

      <Section title="Band colour and alignment">
        <select value={data.bg_style || CTA_DEFAULTS.bg_style} onChange={e => set('bg_style')(e.target.value)}
          aria-label="Band colour" className={input}>
          <option value="primary">Primary brand colour</option>
          <option value="accent">Accent colour</option>
          <option value="dark">Dark</option>
          <option value="light">Light</option>
        </select>
        <Pills value={data.align || CTA_DEFAULTS.align} onChange={set('align')} label="Alignment"
          options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} />
      </Section>

      <Section title="Icon or picture">
        <Pills value={visual} onChange={set('visual')} label="Icon or picture"
          options={[['none', 'None'], ['icon', 'Icon'], ['image', 'Picture']]} />
        {visual === 'icon' && (
          <>
            <FormRow label="Icon" hint="Drawn in white, or in your brand colour on a light band.">
              <div className="grid grid-cols-4 gap-1.5" role="group" aria-label="Icon">
                {CTA_ICONS.map(ic => {
                  const on = ic.key === c.iconKey
                  return (
                    <button key={ic.key} type="button" aria-pressed={on} aria-label={ic.label} title={ic.label}
                      onClick={() => onChange({ ...data, icon: ic.key, icon_url: null })}
                      className={cn('h-14 rounded-md border flex items-center justify-center touch-manipulation',
                        on ? 'border-primary bg-primary/10 text-primary' : 'bg-background text-foreground hover:bg-accent')}>
                      <span aria-hidden="true" className="block w-9 h-9"
                        style={{ backgroundColor: 'currentColor', ...styleObject(ctaIconMask(ctaIconSrc(ic.key))) }} />
                    </button>
                  )
                })}
              </div>
              <p className="text-xs text-muted-foreground mt-1.5">
                {chosen ? <>Chosen: <span className="font-medium text-foreground">{chosen.label}</span></>
                  : c.iconIsOwn ? 'Your own icon is in use.' : 'Tap an icon to choose it.'}
              </p>
            </FormRow>
            <FormRow label="Or your own icon" hint="Used instead of the icons above, in its own colours. Tap an icon above to go back to it.">
              <ImageField url={data.icon_url} onChange={v => set('icon_url')(v || null)} scope="website:cta_strip" />
            </FormRow>
            <FormRow label="Where the icon goes"
              hint={data.icon_place === 'sides' && noHeading ? 'With no heading, the icon goes above the text.' : null}>
              <Pills value={data.icon_place || CTA_DEFAULTS.icon_place} onChange={set('icon_place')} label="Where the icon goes"
                options={[['above', 'Above the heading'], ['sides', 'On both sides of the heading']]} />
            </FormRow>
            <FormRow label="Size">
              <Pills value={data.icon_size || CTA_DEFAULTS.icon_size} onChange={set('icon_size')} label="Icon size"
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
            </FormRow>
          </>
        )}
        {visual === 'image' && (
          <>
            <FormRow label="Picture">
              <ImageField url={data.image_url} onChange={v => set('image_url')(v || null)} scope="website:cta_strip" />
            </FormRow>
            <FormRow label="Describe the picture (optional)"
              hint="Read out by screen readers and used by search engines. Leave it blank if the picture is only decoration.">
              <input value={data.image_alt || ''} onChange={e => set('image_alt')(e.target.value)}
                aria-label="Describe the picture" className={input} />
            </FormRow>
            <FormRow label="Picture side"
              hint="When there isn't room beside the text, as on a phone, Left puts the picture above the text and Right puts it below.">
              <Pills value={data.image_side === 'left' ? 'left' : 'right'} onChange={set('image_side')} label="Picture side"
                options={[['left', 'Left'], ['right', 'Right']]} />
            </FormRow>
          </>
        )}
      </Section>

      <Section title="Heading font">
        <FontChoice label="Heading font" value={data.heading_font} onChange={set('heading_font')}
          themeLabel="Theme heading" otherKey="@body" otherLabel="Theme body" />
        <FormRow label="Size">
          <select value={data.heading_size || CTA_DEFAULTS.heading_size} onChange={e => set('heading_size')(e.target.value)}
            aria-label="Heading size" className={input}>
            <option value="sm">Small</option>
            <option value="md">Medium</option>
            <option value="lg">Large</option>
            <option value="xl">Extra large</option>
            <option value="xxl">Huge</option>
          </select>
        </FormRow>
        <FormRow label="Weight">
          <select value={String(data.heading_weight || '')} onChange={e => set('heading_weight')(e.target.value)}
            aria-label="Heading weight" className={input}>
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
      </Section>

      <Section title="Line of text font">
        <FontChoice label="Line of text font" value={data.text_font} onChange={set('text_font')}
          themeLabel="Theme body" otherKey="@heading" otherLabel="Theme heading" />
        <FormRow label="Size">
          <Pills value={data.text_size || CTA_DEFAULTS.text_size} onChange={set('text_size')} label="Line of text size"
            options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
        </FormRow>
        <Check label="Italic" checked={data.text_italic} onChange={set('text_italic')} />
      </Section>

      <Section title="Button font">
        <FontChoice label="Button font" value={data.button_font} onChange={set('button_font')}
          themeLabel="Theme body" otherKey="@heading" otherLabel="Theme heading" />
        <Check label="Capitals" checked={data.button_caps} onChange={set('button_caps')} />
      </Section>
    </div>
  )
}
