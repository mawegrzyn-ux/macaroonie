// src/components/forms/PlainForm.jsx
//
// The plain renderer (Pepper-first step 8A3; docs/PEPPER_FIRST.md 13
// decision 3): one component that draws a flat set-up form (a new supplier,
// staff member, expense or closure: shared/forms.js plain: true) from the
// field list the API derives from the schema its route validates with
// (GET /api/forms/:key, api/src/forms/plain.js). Deterministic: the same
// list and role draw the same form; nothing here adds a field, a rule or a
// layout of its own. The route checks everything again on Save.
//
// Pepper's values (open_form, step 3) come through ./fill.jsx: each field
// starts from fill.values and is marked "Filled by Pepper" until the person
// changes it or presses OK. A field that picks from the group's list (a role,
// a category) gets Pepper's name and finds the row here. Every change goes to
// fill.change() (the sheet's draft) and Save to fill.saved() (the chat's line).
//
// A save that can't go says which fields stop it beside Save, writes why under
// each (what the route refused too: its issues, ./plainWords.js) and goes to
// the first of them.
//
// A form that makes something new each time (`once`: its route's key field)
// sends a key of its own, the same on every try, so a save sent again after a
// lost answer makes nothing twice (the kit's useSaveKey() and SaveError).
//
// Props: formKey; venueId (':venue' in its routes); date (the sheet's day, for
// a field the form takes from it); onSaved(row, line); onCancel (shows Cancel).

import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { Camera, Loader2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { amountKeys } from '@shared/amounts.js'
import { useApi } from '@/lib/api'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import { Btn, Check, DateButton, ErrorNote, Field, Note, Pick, SaveError, Segmented, inputCls, useSaveKey } from '@/components/kit'
import { noAnswer, savedBefore } from '@/components/kit/rules'
import { useFormFill, FilledMark, filledClass } from './fill'
import { issuesByField, stopsSaving } from './plainWords'
import { photoCapture } from '../../lib/officeApp'
import {
  NUMBER_TYPES, controlOf, layoutOf, selectOptions, startOf, problemOf, bodyOf, savedLine,
} from '@shared/plainForm.js'

const withVenue = (path, venueId) => path.replace(':venue', venueId || '')

/** One field, drawn with the control shared/plainForm.js gives it. */
function FieldInput({ field, value, onChange, options, disabled, filled }) {
  const cls = cn(inputCls, filled)
  const test = { 'data-testid': 'plain-input-' + field.key }
  const control = controlOf(field)
  if (control === 'checkbox') return <span {...test}><Check checked={!!value} disabled={disabled} onChange={onChange} label={field.label} className={filled} /></span>
  if (control === 'buttons') {
    return <Segmented label={field.label} value={value} disabled={disabled} className={cn('flex-wrap', filled)} testid={test['data-testid']} options={field.choices}
      onChange={v => onChange(value === v && !field.required ? '' : v)} />
  }
  if (control === 'select') {
    return <Pick label={field.label} value={value ?? ''} disabled={disabled} onChange={onChange} className={cn('w-full', filled)} {...test}
      options={selectOptions(field, options, value)} />
  }
  if (control === 'date') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1">
        <DateButton value={value || ''} onChange={onChange} disabled={disabled} label={field.label} className={filled} testid={test['data-testid']} />
        {value && !field.required && !disabled && <Btn kind="quiet" onClick={() => onChange('')} data-testid={'plain-clear-' + field.key}>No date</Btn>}
      </span>
    )
  }
  if (control === 'textarea') {
    return <textarea rows={3} aria-label={field.label} className={cn(cls, 'h-auto py-2')} value={value ?? ''} disabled={disabled}
      maxLength={field.maxLength} onChange={e => onChange(e.target.value)} {...test} />
  }
  const type = control.slice('input:'.length)
  const mode = { email: 'email', tel: 'tel', url: 'url' }[type]
    || (field.type === 'int' ? 'numeric' : NUMBER_TYPES.includes(field.type) ? 'decimal' : undefined)
  return <input type={type} aria-label={field.label} inputMode={mode} className={cls} value={value ?? ''} disabled={disabled} maxLength={field.maxLength}
    placeholder={field.examples?.[0] ? 'e.g. ' + field.examples[0] : field.type === 'money' ? '0.00' : undefined}
    onChange={e => onChange(NUMBER_TYPES.includes(field.type) ? amountKeys(e.target.value) : e.target.value)}
    {...test} />
}

export function PlainForm({ formKey, venueId, date = null, onSaved, onCancel, className }) {
  const api = useApi()
  const qc = useQueryClient()
  const fill = useFormFill()
  const { data: form, isLoading, error } = useQuery({
    queryKey: ['plain-form', formKey],
    queryFn: () => api.get('/forms/' + formKey),
    staleTime: Infinity,
  })
  const fields = form?.fields || []
  // The group's own lists a field picks from (a role, a category), one query each.
  const listed = fields.filter(f => f.options)
  const lists = useQueries({
    queries: listed.map(f => ({
      queryKey: ['plain-form-options', formKey, f.key, venueId],
      queryFn: () => api.get(withVenue(f.options.path, venueId)),
      enabled: !!form && (!f.options.path.includes(':venue') || !!venueId),
    })),
  })
  const options = useMemo(() => Object.fromEntries(listed.map((f, i) => {
    const data = lists[i]?.data
    const rows = (f.options.list ? data?.[f.options.list] : data) || []
    return [f.key, rows.filter(r => !f.options.only || r[f.options.only]).map(r => ({ value: r.id, label: String(r[f.options.label] ?? '') }))]
  })), [listed, lists])
  const optionsReady = lists.every(q => !q.isLoading)

  if (isLoading || (form && !optionsReady)) {
    return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" data-testid="plain-form-loading" />
  }
  if (error || !form) return <div data-testid="plain-error"><ErrorNote error={error || new Error('This form can\'t open.')} /></div>
  return <PlainFields form={form} fill={fill} options={options} venueId={venueId} date={date} api={api} qc={qc}
    onSaved={onSaved} onCancel={onCancel} className={className} />
}

function PlainFields({ form, fill, options, venueId, date, api, qc, onSaved, onCancel, className }) {
  const fields = form.fields
  const start = () => Object.fromEntries(fields.map(f => [f.key, startOf(f, fill?.values?.[f.key], options[f.key] || [])]))
  const [values, setValues] = useState(start)
  const [touched, setTouched] = useState(false)
  const [saving, setSaving] = useState(false)
  const [failed, setFailed] = useState(null)
  const [refused, setRefused] = useState({})   // what the route said of a field, by its key
  const [look, setLook] = useState(0)           // a save that couldn't go: the page goes to the first problem
  const box = useRef(null)
  const [done, setDone] = useState(null)
  const [file, setFile] = useState(null)
  const [lost, setLost] = useState(false)   // saved, but its photo wasn't
  const fileRef = useRef(null)
  const saveKey = useSaveKey(venueId)
  const readOnly = !!form.read_only

  const change = key => v => {
    setValues(p => ({ ...p, [key]: v }))
    setDone(null)
    setFailed(null)
    setRefused(({ [key]: _fixed, ...others }) => others)
    fill?.clear(key)
    // The draft keeps a pick from the group's list by its name, as Pepper gives it.
    const f = fields.find(x => x.key === key)
    fill?.change(key, f?.options ? (options[key]?.find(o => o.value === v)?.label ?? '') : v)
  }
  // What is drawn: the shared rules' layout, in its order (deterministic).
  const layout = layoutOf(fields, values)
  const visible = layout.map(l => fields.find(f => f.key === l.key))
  const problems = Object.fromEntries(visible.map(f => [f.key, problemOf(f, values[f.key])]).filter(([, p]) => p))
  const said = { ...refused, ...problems }
  const stops = touched ? stopsSaving(visible, said) : ''
  useEffect(() => {
    if (!look) return
    const first = box.current?.querySelector('[data-problem]')
    // Its box, before the button that accepts Pepper's value beside its name.
    ;(first?.querySelector('input, select, textarea') ?? first?.querySelector('button'))?.focus({ preventScroll: true })
    first?.scrollIntoView({ block: 'center' })
  }, [look])

  async function save() {
    setTouched(true)
    if (readOnly) return
    if (Object.keys(problems).length) return setLook(n => n + 1)
    setSaving(true)
    setFailed(null)
    setRefused({})
    setLost(false)
    try {
      const body = bodyOf(fields, values, form.from, date)
      const path = withVenue(form.save.path, venueId)
      const method = form.save.method.toLowerCase()
      const row = await api[method](path, form.once ? { ...body, [form.once]: saveKey.now() } : body)
      saveKey.next()
      if (file && form.attach && row?.id) {
        await api.upload(withVenue(form.attach.path, venueId).replace(':id', row.id), file).catch(() => setLost(true))
      }
      const line = savedLine(form.saved, fields, values, options)
      // What the form changed shows wherever it is listed.
      qc.invalidateQueries()
      fill?.saved(line)
      onSaved?.(row, line)
      setDone(line)
      setValues(Object.fromEntries(fields.map(f => [f.key, startOf(f, null, [])])))
      setFile(null)
      setTouched(false)
    } catch (err) {
      const { byField, rest } = issuesByField(err?.body?.issues, visible)
      setRefused(byField)
      if (Object.keys(byField).length) setLook(n => n + 1)
      setFailed(rest.length ? Object.assign(new Error('Not saved. ' + rest.join('. ') + '.'), { status: err.status }) : Object.keys(byField).length ? null : err)
      // It may have got there: wherever it is listed shows it.
      if (form.once && (noAnswer(err) || savedBefore(err))) qc.invalidateQueries()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div ref={box} className={cn('space-y-4', className)} data-testid="plain-form" data-form={form.key}>
      {readOnly && <ReadOnlyNotice what="this form" />}
      {visible.map(f => {
        const has = fill?.values?.[f.key] !== undefined && fill?.values?.[f.key] !== null && fill?.values?.[f.key] !== ''
        const mark = has ? filledClass(fill, f.key) : ''
        return (
          <div key={f.key} data-testid={'plain-field-' + f.key} data-type={f.type} data-problem={touched && said[f.key] ? '' : undefined}>
            {f.type === 'bool' && has && <FilledMark fill={fill} k={f.key} has={has} className="mb-1" />}
            <Field group label={f.type !== 'bool' && <span className="flex flex-wrap items-center gap-2">{f.label}{f.required && <span className="font-normal text-muted-foreground">(needed)</span>}<FilledMark fill={fill} k={f.key} has={has} /></span>}
              hint={f.help} error={touched && said[f.key] ? <span data-testid={'plain-problem-' + f.key}>{said[f.key]}</span> : null}>
              <FieldInput field={f} value={values[f.key]} onChange={change(f.key)} options={options[f.key]} disabled={readOnly || saving} filled={mark} />
            </Field>
          </div>
        )
      })}
      {form.attach && !readOnly && (
        <div>
          <input ref={fileRef} type="file" accept="image/*" capture={photoCapture()} className="hidden" data-testid="plain-attach-input"
            onChange={e => setFile(e.target.files?.[0] || null)} />
          <Btn onClick={() => fileRef.current?.click()} data-testid="plain-attach"><Camera className="w-4 h-4" /> {file ? file.name : form.attach.label}</Btn>
        </div>
      )}
      {done && <Note tone="done" testid="plain-saved">Saved: {done}</Note>}
      {lost && <Note tone="late" testid="plain-photo-lost">The photo wasn&apos;t kept. Add it again on the page.</Note>}
      {failed && <div data-testid="plain-error">{form.once ? <SaveError error={failed} busy={saving} onAlso={() => { saveKey.next(); save() }} /> : <ErrorNote error={failed} />}</div>}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Btn kind="main" onClick={save} busy={saving} data-testid="plain-save">Save</Btn>
          {onCancel && <Btn onClick={onCancel} data-testid="plain-cancel">Cancel</Btn>}
          {stops && <span role="alert" className="text-sm text-red-700" data-testid="plain-stops">{stops}</span>}
        </div>
      )}
    </div>
  )
}

export default PlainForm
