// components/emails/LookEditor.jsx (emails)
//
// The look in the guest email designer (the email designer's spec 2.1, 2.5
// and 4.2): the header and the footer round every guest email, one look per
// group. Each is a block list of its own (logo, text, a section with a logo
// in one column and words in the other, the footer with the legal lines),
// with the look's fields: the venue's (blank in an email that isn't one
// venue's, where their line is left out) and the common ones. Its colours
// follow each venue's Brand & theme, so picking a venue changes the preview,
// not the look.

import { useState } from 'react'
import { LOOK_FIELDS, LOOK_TYPES } from '@shared/emailDesign.js'
import { Section, Segmented } from '@/components/kit'
import { BlockList } from './BlockList'
import { Problems } from './FieldPicker'

/**
 * @param look      { v: 1, header, footer, fonts }
 * @param onChange  (look) => void
 * @param ctx       { tokens, readOnly, problems }
 */
export function LookEditor({ look, onChange, ctx }) {
  const [selected, setSelected] = useState(null)
  const parts = [
    { key: 'header', title: 'At the top', about: 'Above the words of every email.', listName: 'the header' },
    { key: 'footer', title: 'At the foot', about: 'Under the words of every email.', listName: 'the footer' },
  ]
  return (
    <div className="space-y-3" data-testid="email-look">
      {/* The emails' fonts (brand fonts, shared/emailDesign.js LOOK_FONTS). */}
      <Section title="Fonts" testid="email-look-fonts" hint="Apple Mail, iPhones and a few others show your brand's fonts. The rest show Arial in their place.">
        <Segmented label="Fonts" value={look.fonts || 'standard'} disabled={ctx.readOnly} onChange={v => onChange({ ...look, fonts: v })}
          options={[
            { value: 'standard', label: 'Arial', testid: 'email-look-fonts-standard' },
            { value: 'brand', label: "Your brand's fonts", testid: 'email-look-fonts-brand' },
          ]} />
      </Section>
      {parts.map(p => {
        const problems = (ctx.problems || []).filter(x => x.where === p.key)
        return (
          <Section key={p.key} title={p.title} hint={p.about} bodyClass="p-2 space-y-0">
            <Problems list={problems.filter(x => !x.block)} className="px-2 pb-2" />
            <BlockList blocks={look[p.key] || []} onChange={blocks => onChange({ ...look, [p.key]: blocks })}
              types={LOOK_TYPES} listName={p.listName} selectedId={selected} onSelect={setSelected}
              testId={'email-look-' + p.key}
              ctx={{ ...ctx, fields: LOOK_FIELDS, kind: null, problems }} />
          </Section>
        )
      })}
    </div>
  )
}
