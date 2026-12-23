// src/components/forms/CustomFields.jsx
//
// A group's own fields (Pepper-first step 8B1, migration 285): fields an
// owner adds to customers, staff members, suppliers and inventory items in
// Settings, filled on each one's page, drawn on the plain forms, offered in
// reports and taken by Pepper's tools by their names. The rules of a
// definition and a value are shared/customFields.js; the API checks again.
//
//   CustomFieldSettings              the Settings part: each object's fields as
//                                    rows that open a window (name, choices,
//                                    required, help, delete); Manage on the
//                                    object's module
//   CustomFieldsCard({ objectKey, values, canEdit, onSave })
//                                    one row's own fields with its own Save
//                                    (onSave(custom) -> the route's PATCH)
//   useCustomFields(objectKey)       the group's definitions for one object
//   CustomFieldInputs({ defs, form, onChange, problems, showProblems })
//                                    the fields themselves, for a form that makes
//                                    a row (the Items and prices page's New item, step 9d)
//                                    and for the card; required ones are marked
//   newRowCustom(defs, form)         -> { custom, problems }: what a new row sends
//                                    (only filled fields; the API needs the
//                                    required ones) and what is wrong

import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Loader2, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Check, DateButton, ErrorNote, Field, Modal, Pick, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import {
  CUSTOM_TYPES, TYPE_LABELS, MAX_FIELDS, valueProblem, cleanValue, definitionProblem,
} from '@shared/customFields.js'


export function useCustomFields(objectKey) {
  const api = useApi()
  return useQuery({
    queryKey: ['custom-fields', objectKey || 'all'],
    queryFn: () => api.get('/custom-fields' + (objectKey ? '?object=' + encodeURIComponent(objectKey) : '')),
    staleTime: 30_000,
  })
}

// ── One value ───────────────────────────────────────────────────

function ValueInput({ def, value, onChange, disabled }) {
  const test = { 'data-testid': 'custom-input-' + def.field_key }
  if (def.type === 'yesno') {
    return <Segmented label={def.label} value={value} disabled={disabled} onChange={onChange} testid={test['data-testid']}
      options={[{ value: '', label: 'Not set' }, { value: true, label: 'Yes' }, { value: false, label: 'No' }]} />
  }
  if (def.type === 'choice') {
    return <Pick value={value ?? ''} disabled={disabled} onChange={onChange} {...test}
      options={[{ value: '', label: def.required ? 'Pick one' : 'Not set' }, ...def.options.map(o => ({ value: o, label: o }))]} />
  }
  if (def.type === 'date') {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <DateButton value={value || ''} disabled={disabled} onChange={onChange} label={def.label} testid={test['data-testid']} />
        {value && !def.required && !disabled && <Btn kind="quiet" onClick={() => onChange('')}>No date</Btn>}
      </span>
    )
  }
  return (
    <input className={inputCls} value={value ?? ''} disabled={disabled}
      inputMode={def.type === 'number' ? 'decimal' : undefined}
      onChange={e => onChange(def.type === 'number' ? e.target.value.replace(/[^0-9.,-]/g, '') : e.target.value)} {...test} />
  )
}

const NO_FIELDS = []

/** The group's own fields as inputs: label (required marked), the value's control, help, a problem. */
export function CustomFieldInputs({ defs, form, onChange, disabled, problems = {}, showProblems = true }) {
  return defs.map(d => (
    <div key={d.id} data-testid={'custom-field-' + d.field_key}>
      <Field label={d.label + (d.required ? ' (needed)' : '')} group={d.type === 'yesno' || d.type === 'date'} hint={d.help}
        error={showProblems ? problems[d.field_key] : null}>
        <ValueInput def={d} value={form[d.field_key] ?? ''} disabled={disabled} onChange={v => onChange(d.field_key, v)} />
      </Field>
    </div>
  ))
}

/** A new row's own fields: the filled ones as the API takes them, and each field's problem (a required one left empty). */
export function newRowCustom(defs, form) {
  const custom = {}
  const problems = {}
  for (const d of defs) {
    const v = form[d.field_key]
    const p = valueProblem(d, v ?? '')
    if (p) problems[d.field_key] = p
    if (v !== undefined && v !== '') custom[d.field_key] = cleanValue(d, v) ?? v
  }
  return { custom, problems }
}
const startOf = (def, v) => (v === undefined || v === null ? '' : def.type === 'yesno' ? !!v : String(v))

/**
 * One row's own fields, with its own Save: only what changed is sent (an
 * emptied field as null, which takes it off). Nothing when the group has none.
 */
export function CustomFieldsCard({ objectKey, values, canEdit, onSave, className }) {
  const { data } = useCustomFields(objectKey)
  const defs = data?.fields || NO_FIELDS
  // Keyed by what the values are, so a parent's new object with the same values doesn't reset what is being typed.
  const valuesKey = JSON.stringify(values || {})
  const start = useMemo(() => Object.fromEntries(defs.map(d => [d.field_key, startOf(d, values?.[d.field_key])])), [defs, valuesKey])
  const [form, setForm] = useState(start)
  useEffect(() => { setForm(start) }, [start])
  const save = useMutation({ mutationFn: changed => onSave(changed) })
  if (!defs.length) return null
  const problems = Object.fromEntries(defs.map(d => [d.field_key, valueProblem(d, form[d.field_key])]).filter(([, p]) => p))
  const changed = Object.fromEntries(defs.filter(d => form[d.field_key] !== start[d.field_key]).map(d => {
    const v = form[d.field_key]
    return [d.field_key, v === '' ? null : (cleanValue(d, v) ?? v)]
  }))
  const dirty = Object.keys(changed).length > 0
  return (
    <Section title="Your own fields" className={className} testid="custom-fields-card">
      <CustomFieldInputs defs={defs} form={form} disabled={!canEdit || save.isPending} problems={problems} showProblems={dirty}
        onChange={(k, v) => setForm(f => ({ ...f, [k]: v }))} />
      {canEdit && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(changed)} disabled={Object.keys(problems).length > 0} testid="custom-save" />}
    </Section>
  )
}

// ── Settings ────────────────────────────────────────────────────

const choicesOf = text => text.split(',').map(s => s.trim()).filter(Boolean)

/** One field: what it's called, its kind (set once), its choices and help. */
function FieldWindow({ def, object, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [form, setForm] = useState({ label: def?.label ?? '', type: def?.type ?? 'text', options: (def?.options || []).join(', '), required: !!def?.required, help: def?.help ?? '' })
  const [asking, setAsking] = useState(false)
  const start = useRef(JSON.stringify(form))
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const choice = form.type === 'choice'
  const opts = choice ? choicesOf(form.options) : []
  const body = { label: form.label.trim(), required: form.required, help: form.help.trim() || null, ...(choice ? { options: opts } : {}) }
  const problem = body.label ? definitionProblem({ ...body, type: form.type, options: opts }) : null
  const dirty = JSON.stringify(form) !== start.current
  const done = () => {
    for (const k of ['custom-fields', 'plain-form', 'report-catalogue']) qc.invalidateQueries({ queryKey: [k] })
    onClose()
  }
  const save = useMutation({
    mutationFn: () => (def ? api.patch('/custom-fields/' + def.id, body)
      : api.post('/custom-fields', { object_key: object.key, label: body.label, type: form.type, required: body.required, ...(body.help ? { help: body.help } : {}), ...(choice ? { options: opts } : {}) })),
    onSuccess: done,
  })
  const del = useMutation({ mutationFn: () => api.delete('/custom-fields/' + def.id), onSuccess: done })
  return (
    <Modal title={def ? def.label : 'Add a field to ' + object.plural.toLowerCase()} onClose={onClose} dirty={dirty} testid="custom-field-window"
      footer={!asking && (
        <>
          <Btn kind="main" disabled={!body.label || !!problem || (def && !dirty)} busy={save.isPending} onClick={() => save.mutate()} data-testid={def ? 'custom-def-save' : 'custom-new-add'}>
            {def ? 'Save' : 'Add the field'}
          </Btn>
          <Btn onClick={onClose}>Cancel</Btn>
          {def && <Btn kind="quiet" onClick={() => setAsking(true)} data-testid="custom-def-delete" className="ml-auto">Delete this field</Btn>}
        </>
      )}>
      <div className="space-y-5">
        <Field label="Name" hint={def ? null : 'Payment terms, for example.'}>
          <input className={inputCls} value={form.label} onChange={e => set({ label: e.target.value })} autoFocus={!def} data-testid={def ? 'custom-def-label' : 'custom-new-label'} />
        </Field>
        {def ? <p className="text-sm text-muted-foreground">Kind: {TYPE_LABELS[def.type]}. A field keeps its kind once it is made.</p> : (
          <Field label="Kind" group>
            <Segmented value={form.type} onChange={type => set({ type })} label="Kind" className="flex-wrap" options={CUSTOM_TYPES.map(t => ({ value: t, label: TYPE_LABELS[t] }))} />
          </Field>
        )}
        {choice && (
          <Field label="Choices" hint="Separated by commas.">
            <input className={inputCls} value={form.options} onChange={e => set({ options: e.target.value })} data-testid="custom-new-options" />
          </Field>
        )}
        <Field label="A line of help" hint="Shown under the field. You can leave it empty.">
          <input className={inputCls} value={form.help} onChange={e => set({ help: e.target.value })} />
        </Field>
        <Check checked={form.required} onChange={required => set({ required })} label="Has to be filled in" hint={'On a new one. The ' + object.plural.toLowerCase() + ' you already have stay as they are.'} />
        {problem && dirty && <p className="text-sm text-red-700">{problem}</p>}
        <ErrorNote error={save.error} />
        {asking && <Ask title={'Delete ' + def.label + '?'} text={'What was filled in goes from all your ' + object.plural.toLowerCase() + '. It can\'t be brought back.'} yes="Yes, delete it" no="Keep it"
          busy={del.isPending} error={del.error} onYes={() => del.mutate()} onNo={() => setAsking(false)} testid="custom-def-delete-ask" />}
      </div>
    </Modal>
  )
}

/** The Settings part: each kind of record the person can see, its fields, and (with Manage) changes. */
export function CustomFieldSettings() {
  const { data, isLoading, error } = useCustomFields(null)
  const [open, setOpen] = useState(null)   // { object, def }
  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />
  if (error) return <ErrorNote error={error} />
  if (!data?.objects?.length) return <p className="text-sm text-muted-foreground">Your login doesn&apos;t open customers, staff, suppliers or inventory, so there is nothing to add fields to.</p>
  return (
    <div className="space-y-4" data-testid="custom-field-settings">
      {data.objects.map(o => {
        const defs = data.fields.filter(f => f.object_key === o.key)
        const full = defs.length >= (data.max || MAX_FIELDS)
        const says = d => [TYPE_LABELS[d.type], d.type === 'choice' && (d.options || []).join(', '), d.required && 'has to be filled in', d.help].filter(Boolean).join('. ')
        return (
          <Section key={o.key} title={o.plural} testid={'custom-object-' + o.key} bodyClass={defs.length ? 'p-0' : undefined}
            actions={o.can_manage && !full && <Btn onClick={() => setOpen({ object: o })} data-testid={'custom-new-' + o.key}><Plus className="w-4 h-4" /> Add a field</Btn>}>
            {!defs.length ? <p className="text-sm text-muted-foreground">No fields of your own yet.</p> : (
              <ul className="divide-y bg-background">
                {defs.map(d => {
                  const words = (
                    <span className="flex-1 min-w-0 py-2">
                      <span className="block text-sm font-semibold break-words">{d.label}</span>
                      <span className="block text-sm text-muted-foreground break-words">{says(d)}</span>
                    </span>
                  )
                  return (
                    <li key={d.id} data-testid={'custom-def-' + d.field_key}>
                      {o.can_manage ? (
                        // kit-ok: a whole row opens
                        <button type="button" onClick={() => setOpen({ object: o, def: d })} className="w-full min-h-[56px] px-4 flex items-center gap-3 text-left touch-manipulation hover:bg-accent">
                          {words}<ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
                        </button>
                      ) : <div className="min-h-[56px] px-4 flex items-center">{words}</div>}
                    </li>
                  )
                })}
              </ul>
            )}
            {o.can_manage && full && <p className="text-sm text-muted-foreground px-4 py-3">That is as many as there can be.</p>}
          </Section>
        )
      })}
      {open && <FieldWindow key={open.def?.id ?? open.object.key} def={open.def} object={open.object} onClose={() => setOpen(null)} />}
    </div>
  )
}

export default CustomFieldSettings
