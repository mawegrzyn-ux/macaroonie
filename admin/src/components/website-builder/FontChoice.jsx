// components/website-builder/FontChoice.jsx
import { Segmented } from '@/components/kit'
import { FontPicker } from './FontPicker'
import { FONT_OPTIONS } from '@shared/fonts.js'

// A block's font for one part (its heading, its text, its buttons, its
// accent words): the theme's font for that part (''), another of the
// theme's three fonts (Brand & theme: '@heading', '@body', '@script' for the
// Accent font), or one picked from the list. What each value draws is
// blockFont() in shared/headingBlock.js. `part` is the theme font that ''
// means: heading, body or accent. With `inheritLabel`, '' means something
// else the block falls back to (the booking widget's own default, named by
// the label), and all three theme fonts are offered by their keys
// (themeFontName() in shared/fonts.js turns them into names).
const THEME_FONT_CHOICES = [['@heading', 'Heading font'], ['@body', 'Text font'], ['@script', 'Accent font']]
const PART_KEY = { heading: '@heading', body: '@body', accent: '@script' }
export function FontChoice({ label, value, onChange, part = 'heading', inheritLabel = null }) {
  const own = inheritLabel ? null : (PART_KEY[part] || '@heading')
  const v = String(value || '').trim()
  // The brand's own font for this part is '', never its key.
  const mode = !v || v === own ? 'theme' : THEME_FONT_CHOICES.some(([k]) => k === v) ? v : 'custom'
  const options = [
    ['theme', inheritLabel || THEME_FONT_CHOICES.find(([k]) => k === own)[1]],
    ...THEME_FONT_CHOICES.filter(([k]) => k !== own),
    ['custom', 'Another font'],
  ]
  return (
    <div data-testid="font-choice">
      <Segmented value={mode} label={label} options={options.map(([value, words]) => ({ value, label: words }))}
        onChange={m => onChange(m === 'theme' ? '' : m === 'custom' ? (FONT_OPTIONS[0] || 'Inter') : m)} />
      {mode === 'custom' && (
        <div className="mt-2"><FontPicker label={label} fonts={FONT_OPTIONS} value={v} onChange={onChange} /></div>
      )}
    </div>
  )
}
