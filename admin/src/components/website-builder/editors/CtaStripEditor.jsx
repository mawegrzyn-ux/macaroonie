// Editor for the Banner with buttons (cta_strip,
// api/src/views/site/blocks/cta_strip.eta). What each setting does is in
// shared/ctaBlock.js, which the site and the canvas both draw with. `ctas[]`
// has the Welcome banner's shape ({ text, link, style }).
import { cn } from '@/lib/utils'
import { Field } from '@/components/kit'
import { styleObject } from '@shared/headingBlock.js'
import { CTA_DEFAULTS, CTA_ICONS, CTA_NEW_BUTTON, ctaIconMask, ctaIconSrc, ctaLayout } from '@shared/ctaBlock.js'
import { ButtonRows, Choice, Fold, FontRow, Group, Hint, Line, List, PictureRow, Tick, WeightRow, Words } from './parts'

const MAX_BUTTONS = 3

export function CtaStripEditor({ data, onChange }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []
  const visual = ['icon', 'image'].includes(data.visual) ? data.visual : 'none'
  // What the site will draw, so the grid marks the icon actually in use.
  const c = ctaLayout(data)
  const chosen = CTA_ICONS.find(ic => ic.key === c.iconKey)
  const noHeading = !String(data.heading || '').trim()

  return (
    <div className="space-y-5">
      <Group>
        <Line label="Heading" value={data.heading} onChange={set('heading')} />
        <Words label="Line of text" rows={2} value={data.subheading} onChange={set('subheading')} placeholder="None" />
      </Group>

      <Group title="Buttons">
        <ButtonRows items={ctas} onChange={set('ctas')} fresh={() => ({ ...CTA_NEW_BUTTON })} max={MAX_BUTTONS} />
      </Group>

      <Group title="Icon or picture">
        <Choice label="Beside the words" value={visual} onChange={set('visual')}
          options={[['none', 'Nothing'], ['icon', 'An icon'], ['image', 'A picture']]} />
        {visual === 'icon' && (
          <>
            <Field group label="Icon" hint={chosen ? 'Chosen: ' + chosen.label + '.' : c.iconIsOwn ? 'Your own icon is in use.' : 'Tap an icon to choose it.'}>
              <div className="grid grid-cols-4 gap-1.5">
                {CTA_ICONS.map(ic => {
                  const on = ic.key === c.iconKey
                  return (
                    /* kit-ok: a picture to choose by, its name for screen readers */
                    <button key={ic.key} type="button" aria-pressed={on} aria-label={ic.label} title={ic.label}
                      onClick={() => onChange({ ...data, icon: ic.key, icon_url: null })}
                      className={cn('h-14 rounded-lg flex items-center justify-center touch-manipulation',
                        on ? 'bg-foreground text-background' : 'bg-accent text-foreground hover:bg-muted')}>
                      <span aria-hidden="true" className="block w-9 h-9"
                        style={{ backgroundColor: 'currentColor', ...styleObject(ctaIconMask(ctaIconSrc(ic.key))) }} />
                    </button>
                  )
                })}
              </div>
            </Field>
            <PictureRow label="Or your own icon" hint="Shown in its own colours. Tap an icon above to go back to it."
              url={data.icon_url} onChange={v => set('icon_url')(v || null)} scope="website:cta_strip" />
            <Choice label="Where the icon goes" hint={data.icon_place === 'sides' && noHeading ? 'With no heading, the icon goes above the text.' : null}
              value={data.icon_place || CTA_DEFAULTS.icon_place} onChange={set('icon_place')}
              options={[['above', 'Above the heading'], ['sides', 'On both sides']]} />
            <Choice label="Size of the icon" value={data.icon_size || CTA_DEFAULTS.icon_size} onChange={set('icon_size')}
              options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
          </>
        )}
        {visual === 'image' && (
          <>
            <PictureRow label="Picture" url={data.image_url} onChange={v => set('image_url')(v || null)} scope="website:cta_strip" />
            <Line label="What the picture shows" hint="Read out to guests who can't see it, and used by search engines. Leave it empty for a picture that is only decoration."
              value={data.image_alt} onChange={set('image_alt')} />
            <Choice label="Side" hint="On a phone, Left puts the picture above the words and Right puts it below them."
              value={data.image_side === 'left' ? 'left' : 'right'} onChange={set('image_side')}
              options={[['left', 'Left'], ['right', 'Right']]} />
          </>
        )}
      </Group>

      <Group title="How it looks">
        <Hint>The band&apos;s colours and background are under Look.</Hint>
        <Choice label="Line the words up" value={data.align || CTA_DEFAULTS.align} onChange={set('align')}
          options={[['left', 'Left'], ['center', 'Middle'], ['right', 'Right']]} />
        <div>
          <Fold id="cta-heading" title="Letters of the heading" says="Font, size, how bold.">
            <FontRow label="Font" part="heading" value={data.heading_font} onChange={set('heading_font')} />
            <List label="Size" value={data.heading_size || CTA_DEFAULTS.heading_size} onChange={set('heading_size')}
              options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Extra large'], ['xxl', 'Huge']]} />
            <WeightRow value={data.heading_weight} onChange={set('heading_weight')} />
            <div>
              <Tick label="Italic" checked={data.heading_italic} onChange={set('heading_italic')} />
              <Tick label="Capitals" checked={data.heading_caps} onChange={set('heading_caps')} />
            </div>
          </Fold>
          <Fold id="cta-text" title="Letters of the line of text" says="Font, size and italic.">
            <FontRow label="Font" part="body" value={data.text_font} onChange={set('text_font')} />
            <Choice label="Size" value={data.text_size || CTA_DEFAULTS.text_size} onChange={set('text_size')}
              options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
            <Tick label="Italic" checked={data.text_italic} onChange={set('text_italic')} />
          </Fold>
          <Fold id="cta-buttons" title="Letters of the buttons" says="Font and capitals.">
            <FontRow label="Font" part="body" value={data.button_font} onChange={set('button_font')} />
            <Tick label="Capitals" checked={data.button_caps} onChange={set('button_caps')} />
          </Fold>
        </div>
      </Group>
    </div>
  )
}
