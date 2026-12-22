// components/emails/LookEditor.jsx (emails)
//
// The look in the guest email designer (the email designer's spec 2.1, 2.5
// and 4.2): the header and the footer round every guest email, one look per
// group. Each is a block list of its own (logo, text, a section with a logo
// in one column and words in the other, the footer with the legal lines),
// with the look's fields: the location's (blank in an email that isn't one
// location's, where their line is left out) and the common ones. Its
// colours follow each location's Brand & theme, so the Location picker
// changes the preview, not the look.

import { useState } from 'react'
import { LOOK_FIELDS, LOOK_TYPES } from '@shared/emailDesign.js'
import { cn } from '@/lib/utils'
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
    { key: 'header', title: 'Header', about: 'At the top of every guest email.', listName: 'the header' },
    { key: 'footer', title: 'Footer', about: 'At the foot of every guest email.', listName: 'the footer' },
  ]
  return (
    <div className="space-y-3" data-testid="email-look">
      <p className="text-xs text-muted-foreground px-1">
        The look goes round every guest email. Its colours follow each location's Brand &amp; theme.
      </p>
      {/* The emails' fonts (brand fonts, shared/emailDesign.js LOOK_FONTS). */}
      <div className="bg-background border rounded-xl overflow-hidden" data-testid="email-look-fonts">
        <div className="px-4 py-2 section-head">
          <h3 className="text-sm font-semibold">Fonts</h3>
          <p className="text-xs opacity-80">
            Apple Mail, iPhones and some other email apps show your brand&apos;s fonts; the rest show Arial in their place.
          </p>
        </div>
        <div className="p-3 flex flex-wrap gap-2" role="group" aria-label="Fonts">
          {[['standard', 'Standard (Arial)'], ['brand', 'Your brand\'s fonts']].map(([v, label]) => (
            <button key={v} type="button" disabled={ctx.readOnly} aria-pressed={(look.fonts || 'standard') === v}
              onClick={() => onChange({ ...look, fonts: v })} data-testid={'email-look-fonts-' + v}
              className={cn('min-h-[48px] px-4 rounded-md border text-sm touch-manipulation disabled:opacity-50',
                (look.fonts || 'standard') === v ? 'bg-primary/10 text-primary border-primary/40 font-medium' : 'hover:bg-accent')}>
              {label}
            </button>
          ))}
        </div>
      </div>
      {parts.map(p => {
        const problems = (ctx.problems || []).filter(x => x.where === p.key)
        return (
          <div key={p.key} className="bg-background border rounded-xl overflow-hidden">
            <div className="px-4 py-2 section-head">
              <h3 className="text-sm font-semibold">{p.title}</h3>
              <p className="text-xs opacity-80">{p.about}</p>
            </div>
            <Problems list={problems.filter(x => !x.block)} className="px-3 pb-1" />
            <BlockList blocks={look[p.key] || []} onChange={blocks => onChange({ ...look, [p.key]: blocks })}
              types={LOOK_TYPES} listName={p.listName} selectedId={selected} onSelect={setSelected}
              testId={'email-look-' + p.key}
              ctx={{ ...ctx, fields: LOOK_FIELDS, kind: null, problems }} />
          </div>
        )
      })}
    </div>
  )
}
