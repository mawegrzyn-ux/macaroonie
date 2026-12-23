// components/emails/FieldPicker.jsx (emails)
//
// Fields in the guest email designer (the email designer's spec 2.3 and 4.4).
// A field is a merge value written {key}; each kind lists its own
// (shared/emails/<area>.js) with the common ones (shared/emailDesign.js).
//
//   FieldPicker   a kind's fields by their group, to put one in: words fields
//                 for a box or a text, link fields for a link.
//   LineInput     a one-line box (subject, inbox line, heading, button words):
//                 Field puts {key} at the caret; a brace itself is {{ or }}.
//   LinkInput     a link slot (a button's or a picture's link): the kind's
//                 link fields first, then a typed address.
//   Problems      designProblems() / lookProblems() answers shown under what
//                 they are about: errors refuse a save, warnings don't.

import { useRef, useState } from 'react'
import { AlertCircle, AlertTriangle, Braces, Link2, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Btn, Field, IconBtn, inputCls } from '@/components/kit'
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
export function FieldPicker({ fields, types = WORD_TYPES, only, onPick, onClose, title = 'Filled in for each guest' }) {
  const list = only ? (fields || []).filter(f => only.includes(f.key)) : fields
  const groups = fieldGroups(list, types)
  return (
    <div role="group" aria-label={title} data-testid="field-picker" className="border rounded-lg bg-background p-3 space-y-3">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold flex-1">{title}</p>
        <IconBtn icon={X} label="Close the field list" onClick={onClose} />
      </div>
      {groups.length === 0 && <p className="text-sm text-muted-foreground">This email has none that fit here.</p>}
      {groups.map(g => (
        <div key={g.label}>
          <p className="text-xs text-muted-foreground mb-1">{g.label}</p>
          <div className="flex flex-wrap gap-2">
            {g.fields.map(f => (
              <Btn key={f.key} onClick={() => onPick(f.key)} data-field={f.key} aria-label={f.label}
                title={'{' + f.key + '}, for example ' + f.example} className="px-3">
                {f.label}
              </Btn>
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
          className={cn('flex items-start gap-1.5 text-sm leading-snug', p.level === 'error' ? 'text-red-700' : 'text-amber-800')}>
          {p.level === 'error'
            ? <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            : <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />}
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
      <Field group label={label} hint={hint}>
        <span className="flex gap-2">
          <input ref={ref} value={value ?? ''} maxLength={maxLength} placeholder={placeholder} readOnly={readOnly}
            onChange={e => onChange(e.target.value)} aria-label={label} className={inputCls + ' flex-1 min-w-0'} />
          {fields && !readOnly && (
            <Btn onClick={() => setPicking(p => !p)} aria-expanded={picking} title="Put in something filled in for each guest, like their name"
              aria-label={'Insert a field in ' + label} className={cn('px-3', picking && 'bg-accent')}><Braces className="w-4 h-4" />Field</Btn>
          )}
        </span>
      </Field>
      {picking && <div className="mt-2"><FieldPicker fields={fields} only={only} onPick={insert} onClose={() => setPicking(false)} /></div>}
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
  // The one it goes to now, marked in ink.
  const chosen = on => (on ? 'border-2 border-foreground font-semibold' : undefined)
  return (
    <div data-testid={testId}>
      <Field group label={label}>
        <div className="flex flex-wrap gap-2 mb-2" role="group" aria-label={label + ': link fields'}>
          <Btn onClick={() => onChange('')} aria-pressed={!v.trim()} disabled={readOnly} className={chosen(!v.trim())}>{none}</Btn>
          {links.map(f => (
            <Btn key={f.key} onClick={() => onChange('{' + f.key + '}')} disabled={readOnly} aria-pressed={field === f.key} data-field={f.key} className={chosen(field === f.key)}>
              <Link2 className="w-4 h-4" />{f.label}
            </Btn>
          ))}
        </div>
        <input value={typed} readOnly={readOnly} onChange={e => onChange(e.target.value)} placeholder="or type an address: https://..., mailto: or tel:"
          aria-label={label + ': or type an address'} className={inputCls} />
      </Field>
    </div>
  )
}
