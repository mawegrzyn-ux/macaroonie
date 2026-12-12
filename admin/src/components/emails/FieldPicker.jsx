// components/emails/FieldPicker.jsx (emails)
//
// Fields in the guest email designer (the email designer's spec 2.3 and 4.4).
// A field is a merge value written {key}; each kind lists its own
// (shared/emails/<area>.js) with the common ones (shared/emailDesign.js).
//
//   FieldPicker   a kind's fields by their group, to put one in: words fields
//                 for a box or a text, link fields for a link.
//   LineInput     a one-line box (subject, inbox line, heading, button words):
//                 Insert field puts {key} at the caret; a brace itself is
//                 {{ or }}.
//   LinkInput     a link slot (a button's or a picture's link): the kind's
//                 link fields first, then a typed address.
//   Problems      designProblems() / lookProblems() answers shown under what
//                 they are about: errors refuse a save, warnings don't.

import { useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, Braces, Link2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { LINK_FIELD } from '@shared/emailRichText.js'

export const WORD_TYPES = ['text', 'multiline']

/** A kind's fields of these types, in groups in the kind's order: [{ label, fields }]. */
export function fieldGroups(fields, types) {
  const groups = []
  for (const f of fields || []) {
    if (types && !types.includes(f.type)) continue
    let g = groups.find(x => x.label === (f.group || 'Other'))
    if (!g) groups.push(g = { label: f.group || 'Other', fields: [] })
    g.fields.push(f)
  }
  return groups
}

/** The fields to pick from: only those keys when `only` is given (a subject's subject_fields). */
export function FieldPicker({ fields, types = WORD_TYPES, only, onPick, onClose, title = 'Insert a field' }) {
  const list = only ? (fields || []).filter(f => only.includes(f.key)) : fields
  const groups = fieldGroups(list, types)
  return (
    <div role="group" aria-label={title} data-testid="field-picker" className="border rounded-md bg-background p-2 space-y-2">
      <div className="flex items-center gap-2">
        <p className="text-xs font-semibold flex-1 pl-1">{title}</p>
        <button type="button" onClick={onClose} aria-label="Close the field list"
          className="w-12 h-12 inline-flex items-center justify-center rounded text-muted-foreground hover:bg-accent touch-manipulation">
          <X className="w-4 h-4" />
        </button>
      </div>
      {groups.length === 0 && <p className="text-xs text-muted-foreground px-1 pb-1">No fields of that kind in this email.</p>}
      {groups.map(g => (
        <div key={g.label}>
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground mb-1 px-1">{g.label}</p>
          <div className="flex flex-wrap gap-1">
            {g.fields.map(f => (
              <button key={f.key} type="button" onClick={() => onPick(f.key)} data-field={f.key}
                title={'{' + f.key + '}, for example ' + f.example}
                className="min-h-[48px] px-3 py-1 rounded-md border text-left hover:bg-accent touch-manipulation">
                <span className="block text-sm leading-tight">{f.label}</span>
                <span className="block text-[11px] text-muted-foreground font-mono leading-tight">{'{' + f.key + '}'}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** Problems, errors first: [{ level, message }]. */
export function Problems({ list, className }) {
  if (!list?.length) return null
  const sorted = [...list].sort((a, b) => (a.level === b.level ? 0 : a.level === 'error' ? -1 : 1))
  return (
    <ul className={cn('space-y-1 mt-1', className)} data-testid="email-problems">
      {sorted.map((p, i) => (
        <li key={i} data-level={p.level} data-code={p.code}
          className={cn('flex items-start gap-1.5 text-xs leading-snug', p.level === 'error' ? 'text-destructive' : 'text-amber-700')}>
          {p.level === 'error'
            ? <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-px" />
            : <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-px" />}
          <span>{p.message}</span>
        </li>
      ))}
    </ul>
  )
}

/**
 * A one-line box with Insert field. `fields` are the kind's; `only` limits
 * the list (a subject's subject_fields). No Insert field without fields.
 */
export function LineInput({ label, value, onChange, fields, only, maxLength, placeholder, problems, readOnly, testId, hint }) {
  const ref = useRef(null)
  const [picking, setPicking] = useState(false)
  function insert(key) {
    const el = ref.current
    const v = String(value ?? '')
    const start = el?.selectionStart ?? v.length
    const end = el?.selectionEnd ?? v.length
    const token = '{' + key + '}'
    const next = v.slice(0, start) + token + v.slice(end)
    if (maxLength && next.length > maxLength) return
    onChange(next)
    setPicking(false)
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(start + token.length, start + token.length) })
  }
  return (
    <div data-testid={testId}>
      <label className="text-xs font-medium block mb-1">{label}</label>
      <div className="flex gap-1">
        <input ref={ref} value={value ?? ''} maxLength={maxLength} placeholder={placeholder} readOnly={readOnly}
          onChange={e => onChange(e.target.value)} aria-label={label}
          className="flex-1 min-w-0 h-12 border rounded-md px-3 text-sm bg-background touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
        {fields && !readOnly && (
          <button type="button" onClick={() => setPicking(p => !p)} aria-expanded={picking} title="Insert a field"
            aria-label={'Insert a field in ' + label}
            className={cn('h-12 min-w-[48px] px-3 border rounded-md inline-flex items-center justify-center gap-1 text-sm touch-manipulation',
              picking ? 'bg-primary/10 border-primary text-primary' : 'hover:bg-accent')}>
            <Braces className="w-4 h-4" />
            <span className="hidden sm:inline">Field</span>
          </button>
        )}
      </div>
      {hint && <p className="text-[11px] text-muted-foreground mt-1">{hint}</p>}
      {picking && <div className="mt-1"><FieldPicker fields={fields} only={only} onPick={insert} onClose={() => setPicking(false)} /></div>}
      <Problems list={problems} />
    </div>
  )
}

/**
 * A link slot: the kind's link fields as buttons ({manage_link}), then a
 * typed address (https://..., mailto:, tel: or a path on the site). The
 * checks say when a typed one can't be sent.
 */
export function LinkInput({ label = 'Link', value, onChange, fields, readOnly, testId, none = 'No link' }) {
  const links = (fields || []).filter(f => f.type === 'link')
  const v = String(value ?? '')
  const field = LINK_FIELD.exec(v.trim())?.[1] || null
  const typed = field ? '' : v
  return (
    <div data-testid={testId}>
      <p className="text-xs font-medium mb-1">{label}</p>
      <div className="flex flex-wrap gap-1 mb-1" role="group" aria-label={label + ': link fields'}>
        <button type="button" onClick={() => onChange('')} aria-pressed={!v.trim()} disabled={readOnly}
          className={cn('min-h-[48px] px-3 rounded-md border text-sm touch-manipulation', !v.trim() ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent')}>
          {none}
        </button>
        {links.map(f => (
          <button key={f.key} type="button" onClick={() => onChange('{' + f.key + '}')} disabled={readOnly}
            aria-pressed={field === f.key} data-field={f.key}
            className={cn('min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 touch-manipulation',
              field === f.key ? 'bg-primary/10 border-primary text-primary font-medium' : 'hover:bg-accent')}>
            <Link2 className="w-3.5 h-3.5" />{f.label}
          </button>
        ))}
      </div>
      <input value={typed} readOnly={readOnly}
        onChange={e => onChange(e.target.value)}
        placeholder="or type an address: https://..., mailto: or tel:"
        aria-label={label + ': or type an address'}
        className="w-full h-12 border rounded-md px-3 text-sm bg-background touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
    </div>
  )
}
