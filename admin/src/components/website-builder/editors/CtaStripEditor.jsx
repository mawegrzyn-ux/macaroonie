// Editor for the CTA strip block (api/src/views/site/blocks/cta_strip.eta).
// What each setting does is in shared/ctaBlock.js, which the site and the
// canvas both draw with. `ctas[]` has the Hero block's shape ({ text, link,
// style }), with the same rows as HeroEditor.jsx.
import { Plus, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { FormRow, ImageField } from '../shared'
import { LinkPicker } from '../LinkPicker'
import { FontPicker } from '../FontPicker'
import { FONT_OPTIONS } from '@shared/fonts.js'
import { CTA_ICONS, ctaIconSrc } from '@shared/ctaBlock.js'

const input = 'w-full text-sm border rounded-md px-2 py-1.5 bg-background min-h-[48px]'

function Pills({ value, options, onChange, label }) {
  return (
    <div className="flex flex-wrap gap-1.5" role="group" aria-label={label}>
      {options.map(([k, text]) => (
        <button key={k} type="button" onClick={() => onChange(k)} aria-pressed={value === k}
          className={cn('text-sm border rounded-md px-3 min-h-[48px] touch-manipulation',
            value === k ? 'bg-primary/10 border-primary text-primary font-medium' : 'bg-background hover:bg-accent')}>
          {text}
        </button>
      ))}
    </div>
  )
}

function Check({ label, checked, onChange }) {
  return (
    <label className="flex items-center gap-2 text-sm min-h-[48px] cursor-pointer touch-manipulation">
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} className="w-5 h-5" />
      {label}
    </label>
  )
}

function Section({ title, children }) {
  return (
    <div className="pt-4 border-t first:pt-0 first:border-t-0">
      <h3 className="text-[13px] font-semibold text-foreground mb-2">{title}</h3>
      <div className="space-y-3">{children}</div>
    </div>
  )
}

// Theme font, the other theme font, or one picked from the list.
function FontChoice({ value, onChange, themeKey, themeLabel, otherKey, otherLabel }) {
  const mode = !value ? themeKey : value === otherKey ? 'other' : 'custom'
  return (
    <>
      <Pills value={mode} label="Font"
        onChange={m => onChange(m === themeKey ? '' : m === 'other' ? otherKey : (FONT_OPTIONS[0] || 'Inter'))}
        options={[[themeKey, themeLabel], ['other', otherLabel], ['custom', 'Pick a font']]} />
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

  function patchCta(i, patch) {
    const next = ctas.slice(); next[i] = { ...next[i], ...patch }
    set('ctas')(next)
  }
  function addCta() {
    set('ctas')([...ctas, { text: 'New button', link: '#reservations', style: 'primary' }])
  }
  function removeCta(i) {
    set('ctas')(ctas.filter((_, j) => j !== i))
  }

  return (
    <div className="space-y-4">
      <Section title="Text">
        <FormRow label="Heading">
          <input value={data.heading || ''} onChange={e => set('heading')(e.target.value)} className={input} />
        </FormRow>
        <FormRow label="Line of text (optional)">
          <textarea rows={2} value={data.subheading || ''} onChange={e => set('subheading')(e.target.value)}
            className={input} />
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
              <button type="button" onClick={() => removeCta(i)} aria-label="Remove this button" title="Remove this button"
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
        {ctas.length < 3 && (
          <button type="button" onClick={addCta}
            className="w-full min-h-[48px] text-sm inline-flex items-center justify-center gap-1.5 border border-dashed rounded-md text-primary font-medium hover:bg-primary/5 touch-manipulation">
            <Plus className="w-4 h-4" /> Add button
          </button>
        )}
      </Section>

      <Section title="Band and layout">
        <FormRow label="Band colour">
          <select value={data.bg_style || 'primary'} onChange={e => set('bg_style')(e.target.value)} className={input}>
            <option value="primary">Primary brand colour</option>
            <option value="accent">Accent colour</option>
            <option value="dark">Dark</option>
            <option value="light">Light</option>
          </select>
        </FormRow>
        <FormRow label="Alignment">
          <Pills value={data.align || 'center'} onChange={set('align')} label="Alignment"
            options={[['left', 'Left'], ['center', 'Centre'], ['right', 'Right']]} />
        </FormRow>
      </Section>

      <Section title="Icon or picture">
        <Pills value={visual} onChange={set('visual')} label="Icon or picture"
          options={[['none', 'None'], ['icon', 'Icon'], ['image', 'Picture']]} />
        {visual === 'icon' && (
          <>
            <FormRow label="Icon" hint="Drawn in the band's colour.">
              <div className="grid grid-cols-4 gap-1.5" role="radiogroup" aria-label="Icon">
                {CTA_ICONS.map(ic => {
                  const on = !data.icon_url && (data.icon || 'chilli') === ic.key
                  const src = ctaIconSrc(ic.key)
                  return (
                    <button key={ic.key} type="button" role="radio" aria-checked={on} aria-label={ic.label} title={ic.label}
                      onClick={() => onChange({ ...data, icon: ic.key, icon_url: null })}
                      className={cn('h-14 rounded-md border flex items-center justify-center touch-manipulation',
                        on ? 'border-primary bg-primary/10 text-primary' : 'bg-background text-foreground hover:bg-accent')}>
                      <span aria-hidden="true" className="block w-9 h-9"
                        style={{ backgroundColor: 'currentColor', WebkitMask: `url('${src}') center / contain no-repeat`, mask: `url('${src}') center / contain no-repeat` }} />
                    </button>
                  )
                })}
              </div>
            </FormRow>
            <FormRow label="Or your own icon" hint="Shown as it is, in its own colours. Remove it to use one above.">
              <ImageField url={data.icon_url} onChange={v => set('icon_url')(v || null)} scope="website:cta_strip" />
            </FormRow>
            <FormRow label="Where">
              <Pills value={data.icon_place || 'above'} onChange={set('icon_place')} label="Where the icon goes"
                options={[['above', 'Above the heading'], ['sides', 'Either side of the heading']]} />
            </FormRow>
            <FormRow label="Size">
              <Pills value={data.icon_size || 'md'} onChange={set('icon_size')} label="Icon size"
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
            </FormRow>
          </>
        )}
        {visual === 'image' && (
          <>
            <FormRow label="Picture">
              <ImageField url={data.image_url} onChange={v => set('image_url')(v || null)} scope="website:cta_strip" />
            </FormRow>
            <FormRow label="Picture side" hint="On a phone the picture goes above or below the text, in this order.">
              <Pills value={data.image_side === 'left' ? 'left' : 'right'} onChange={set('image_side')} label="Picture side"
                options={[['left', 'Left'], ['right', 'Right']]} />
            </FormRow>
          </>
        )}
      </Section>

      <Section title="Heading font">
        <FontChoice value={data.heading_font} onChange={set('heading_font')}
          themeKey="theme" themeLabel="Theme heading" otherKey="@body" otherLabel="Theme body" />
        <FormRow label="Size">
          <select value={data.heading_size || 'md'} onChange={e => set('heading_size')(e.target.value)} className={input}>
            <option value="sm">Small</option>
            <option value="md">Medium</option>
            <option value="lg">Large</option>
            <option value="xl">Extra large</option>
            <option value="xxl">Huge</option>
          </select>
        </FormRow>
        <FormRow label="Weight">
          <select value={String(data.heading_weight || '')} onChange={e => set('heading_weight')(e.target.value)} className={input}>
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

      <Section title="Text font">
        <FontChoice value={data.text_font} onChange={set('text_font')}
          themeKey="theme" themeLabel="Theme body" otherKey="@heading" otherLabel="Theme heading" />
        <FormRow label="Size">
          <Pills value={data.text_size || 'md'} onChange={set('text_size')} label="Text size"
            options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
        </FormRow>
        <Check label="Italic" checked={data.text_italic} onChange={set('text_italic')} />
      </Section>

      <Section title="Button font">
        <FontChoice value={data.button_font} onChange={set('button_font')}
          themeKey="theme" themeLabel="Theme body" otherKey="@heading" otherLabel="Theme heading" />
        <Check label="Capitals" checked={data.button_caps} onChange={set('button_caps')} />
      </Section>
    </div>
  )
}
