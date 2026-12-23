// Editor for the Welcome banner (hero).
//
// The hero is a composable single-block layout: optional pre-header
// "eyebrow", optional dotted divider, optional centered logo flanked by
// decorative flourishes, headline (rich-html for its accent words),
// subheading, and a list of CTAs. Its background is the Look tab; its
// fonts are the folds at the end here. What each setting draws is
// shared/heroBlock.js, which the site and the canvas both use.

import { ArrowRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Field, inputCls } from '@/components/kit'
import { HERO_FONT_DEFAULTS, heroHeadingHtml } from '@shared/heroBlock.js'
import { InlineAccentText, accentPlain } from '../canvas/InlineAccentText'
import { ButtonRows, Choice, Fold, FontRow, Group, Hint, Line, PictureRow, Tick, WeightRow, Words } from './parts'

// A hero made before accent words has its heading as plain words.
const asHtml = d => heroHeadingHtml(d.heading_html) || String(d.heading || '').replace(/&/g, '&amp;').replace(/</g, '&lt;')

export function HeroEditor({ data, onChange, openDesign }) {
  const set = (k) => (v) => onChange({ ...data, [k]: v })
  const ctas = Array.isArray(data.ctas) ? data.ctas : []

  return (
    <div className="space-y-5">
      <Group>
        <Line label="Small line above" hint="Shown in capitals." value={data.eyebrow_text} onChange={set('eyebrow_text')} placeholder="Such as Welcome" />
        <Field group label="Heading" hint="To make some words stand out in your accent font, select them and tap Accent words. Enter starts a new line.">
          <div className="relative">
            <InlineAccentText as="div" html={asHtml(data)} below lines label="Heading"
              onChange={v => onChange({ ...data, heading_html: v, heading: accentPlain(v) })}
              className={cn(inputCls, 'h-auto border-muted-foreground/60 min-h-[var(--control-h,2.75rem)] py-2.5 leading-snug [&_em]:font-semibold')} />
          </div>
        </Field>
        <Words label="Line below" rows={3} value={data.subheading} onChange={set('subheading')} placeholder="One or two lines under the heading" />
      </Group>

      <Group title="Buttons">
        <ButtonRows items={ctas} onChange={set('ctas')} fresh={() => ({ text: 'New button', link: '/', style: 'secondary' })} />
      </Group>

      <Group title="How it looks">
        <Hint>The picture or colour behind it is under Look.</Hint>
        {openDesign && <Btn onClick={openDesign} data-testid="hero-open-design">Choose the background <ArrowRight className="w-4 h-4" /></Btn>}
        <Choice label="Height" value={data.height || 'medium'} onChange={set('height')}
          options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large'], ['full', 'Full screen']]} />
        <Choice label="Line the words up" value={data.align || 'center'} onChange={set('align')}
          options={[['center', 'Middle'], ['left', 'Left']]} />
        <div>
          <Fold id="hero-logo" title="Logo and decorations"
            says={data.logo_url || data.flourish_left_url || data.flourish_right_url || data.show_dotted_divider ? 'Shown above the heading.' : 'None.'}>
            <PictureRow label="Logo above the heading" hint="It takes the place of your brand logo here." url={data.logo_url} onChange={set('logo_url')} scope="website:hero-logo" />
            {data.logo_url && (
              <Choice label="Size of the logo" value={data.logo_size || 'medium'} onChange={set('logo_size')}
                options={[['small', 'Small'], ['medium', 'Medium'], ['large', 'Large']]} />
            )}
            <PictureRow label="Decoration left of the logo" url={data.flourish_left_url} onChange={set('flourish_left_url')} scope="website:hero-flourish" />
            <PictureRow label="Decoration right of the logo" url={data.flourish_right_url} onChange={set('flourish_right_url')} scope="website:hero-flourish" />
            <Tick label="A dotted line under the small line" checked={!!data.show_dotted_divider} onChange={set('show_dotted_divider')} />
          </Fold>
          <div data-testid="hero-fonts">
            <Fold id="hero-heading" title="Letters of the heading" says="Font, size, how bold.">
              <FontRow label="Font" part="heading" value={data.heading_font} onChange={set('heading_font')} />
              <Choice label="Size" hint="It shrinks to fit on phones." value={data.heading_size || HERO_FONT_DEFAULTS.heading_size} onChange={set('heading_size')}
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large'], ['xl', 'Huge']]} />
              <WeightRow value={data.heading_weight} onChange={set('heading_weight')} />
              <div>
                <Tick label="Italic" checked={data.heading_italic} onChange={set('heading_italic')} />
                <Tick label="Capitals" checked={data.heading_caps} onChange={set('heading_caps')} />
              </div>
              <FontRow label="Font of the accent words" hint="A handwriting font stands them upright, any other leans them."
                part="accent" value={data.accent_font} onChange={set('accent_font')} />
            </Fold>
            <Fold id="hero-text" title="Letters of the lines above and below" says="Font, size and italic.">
              <FontRow label="Font" part="body" value={data.text_font} onChange={set('text_font')} />
              <Choice label="Size of the line below" value={data.text_size || HERO_FONT_DEFAULTS.text_size} onChange={set('text_size')}
                options={[['sm', 'Small'], ['md', 'Medium'], ['lg', 'Large']]} />
              <Tick label="Line below in italics" checked={data.text_italic} onChange={set('text_italic')} />
            </Fold>
            <Fold id="hero-buttons" title="Letters of the buttons" says="Font and capitals.">
              <FontRow label="Font" part="body" value={data.button_font} onChange={set('button_font')} />
              <Tick label="Capitals" checked={data.button_caps} onChange={set('button_caps')} />
            </Fold>
          </div>
        </div>
      </Group>
    </div>
  )
}
