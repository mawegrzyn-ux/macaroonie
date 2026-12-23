// src/components/foodSafety/deliveries.jsx
//
// Delivery checks: what came, whether it was fit to take, and what was done
// about it if not. One set of fields (DeliveryFields) in two places:
//   DeliveryChecksBoard   Food safety's Deliveries tab: the form beside the
//                         week's deliveries, tap one to correct it
//   DeliveryChecksPanel   the day's list with a window to add one: the
//                         dashboards' widget and the form sheet

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { format, parseISO } from 'date-fns'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useFormFill, FilledMark, filledClass } from '@/components/forms/fill'
import { Ask, Btn, Check, Chip, DateButton, ErrorNote, Field, Modal, SaveRow, Section, Segmented, inputCls } from '@/components/kit'
import { Spinner, TempBox, useFoodSafetyReadOnly } from './parts'
import { DELIVERY_CHECKS, boxValue, degrees, deliveryFaults, deliveryNeedsAction } from './safetyWords'

const blank = day => ({
  id: null, delivery_date: day, vendor_name: '',
  packaging_ok: true, damage_ok: true, quality_ok: true, temp_ok: true,
  product_temp_c: '', accepted: true, corrective_action: '', notes: '',
})
// A delivery's date as YYYY-MM-DD, whatever shape the API sent it in.
const deliveryDay = d => String(d.delivery_date || '').slice(0, 10)
const formOf = d => ({
  id: d.id, delivery_date: deliveryDay(d), vendor_name: d.vendor_name,
  packaging_ok: d.packaging_ok, damage_ok: d.damage_ok, quality_ok: d.quality_ok, temp_ok: d.temp_ok,
  product_temp_c: boxValue(d.product_temp_c), accepted: d.accepted,
  corrective_action: d.corrective_action ?? '', notes: d.notes ?? '',
})
const toSend = (f, venueId) => ({
  venue_id: venueId, delivery_date: f.delivery_date, vendor_name: f.vendor_name.trim(),
  packaging_ok: f.packaging_ok, damage_ok: f.damage_ok, quality_ok: f.quality_ok, temp_ok: f.temp_ok,
  product_temp_c: f.product_temp_c !== '' ? Number(f.product_temp_c) : null,
  accepted: f.accepted, corrective_action: f.corrective_action.trim() || null, notes: f.notes.trim() || null,
})

// Pepper's names for the fields it fills in a form sheet.
const PEPPER = { vendor_name: 'supplier', product_temp_c: 'product_temp', accepted: 'accepted', corrective_action: 'corrective_action', notes: 'notes' }

function DeliveryFields({ form, set, fill = null, focus = false, disabled = false }) {
  const v = fill?.values || {}
  const has = key => v[PEPPER[key]] !== undefined && v[PEPPER[key]] !== null
  // A field the person changes loses Pepper's mark, and goes into the draft.
  const edit = (key, asValue = x => x) => x => {
    set({ [key]: x })
    if (PEPPER[key]) { fill?.clear(PEPPER[key]); fill?.change(PEPPER[key], asValue(x)) }
  }
  const label = (words, key) => <span className="inline-flex flex-wrap items-center gap-2">{words} <FilledMark fill={fill} k={PEPPER[key]} has={has(key)} /></span>
  const tint = key => filledClass(fill, PEPPER[key], has(key))
  const temp = edit('product_temp_c', x => (x === '' ? null : Number(x)))
  const wrong = deliveryFaults(form).length > 0
  return (
    <div className="space-y-4">
      <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
        <Field label={label('Supplier', 'vendor_name')}>
          <input value={form.vendor_name} onChange={e => edit('vendor_name')(e.target.value)} maxLength={200} autoFocus={focus} placeholder="Who brought it"
            className={cn(inputCls, tint('vendor_name'))} />
        </Field>
        <Field group label="Day">
          <DateButton label="Day" value={form.delivery_date} onChange={edit('delivery_date')} className="w-full" />
        </Field>
      </div>
      <Field group label="Untick anything that was wrong">
        <div className="grid gap-x-4 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
          {DELIVERY_CHECKS.map(c => <Check key={c.key} checked={form[c.key]} onChange={edit(c.key)} label={c.ok} className="min-h-[48px] py-3" />)}
        </div>
      </Field>
      <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(100%,13rem),1fr))]">
        <Field group label={label('Its temperature (°C)', 'product_temp_c')} hint="For chilled and frozen food.">
          <TempBox value={form.product_temp_c} label="The delivery's temperature" onType={temp} onSet={temp} disabled={disabled}
            className={cn('w-28', tint('product_temp_c'))} />
        </Field>
        <Field group label={label('Did you take it?', 'accepted')}>
          <Segmented label="Did you take it?" value={form.accepted} onChange={edit('accepted')} className={tint('accepted')}
            options={[{ value: true, label: 'Accepted' }, { value: false, label: 'Rejected' }]} />
        </Field>
      </div>
      {(wrong || form.corrective_action || has('corrective_action')) && (
        <Field label={label('What did you do about it?', 'corrective_action')}>
          <input value={form.corrective_action} onChange={e => edit('corrective_action')(e.target.value)} maxLength={2000}
            placeholder="e.g. Sent two boxes back, told the supplier" className={cn(inputCls, tint('corrective_action'))} />
        </Field>
      )}
      <Field label={label('Notes', 'notes')}>
        <textarea value={form.notes} onChange={e => edit('notes')(e.target.value)} rows={2} maxLength={2000} className={cn(inputCls, 'h-auto py-2 resize-y', tint('notes'))} />
      </Field>
    </div>
  )
}

/** One delivery in a list: who and when, and only what was wrong with it. */
function DeliveryLine({ d, showDay }) {
  const faults = deliveryFaults(d)
  const about = [showDay && format(parseISO(deliveryDay(d)), 'EEE d MMM'), d.product_temp_c != null && degrees(d.product_temp_c)].filter(Boolean).join(', ')
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1.5 w-full">
      <span className="flex-1 min-w-[7rem]">
        <span className="block text-sm font-semibold break-words">{d.vendor_name}</span>
        {about && <span className="block text-[13px] text-muted-foreground">{about}</span>}
      </span>
      <span className="flex flex-wrap gap-1.5">
        {faults.length ? faults.map(f => <Chip key={f} tone="late">{f}</Chip>) : <Chip tone="done">All fine</Chip>}
      </span>
      {faults.length > 0 && (
        <span className={cn('basis-full text-[13px] break-words', deliveryNeedsAction(d) ? 'text-red-700 font-medium' : 'text-muted-foreground')}>
          {deliveryNeedsAction(d) ? 'Nobody has said what was done about it.' : 'What was done: ' + d.corrective_action}
        </span>
      )}
    </span>
  )
}

/** A new delivery in a window. In a form sheet Pepper filled (fill) it starts from Pepper's values, each marked until the person changes it or presses OK. */
function DeliveryModal({ venueId, date, onClose, onSave, isSaving, error, fill = null }) {
  const v = fill?.values || {}
  const [form, setForm] = useState(() => ({
    ...blank(date), vendor_name: v.supplier ?? '', product_temp_c: boxValue(v.product_temp),
    accepted: v.accepted ?? true, corrective_action: v.corrective_action ?? '', notes: v.notes ?? '',
  }))
  function submit(e) {
    e?.preventDefault()
    if (form.vendor_name.trim()) onSave(toSend(form, venueId))
  }
  return (
    <Modal title="Log a delivery" onClose={onClose} testid="delivery-window"
      footer={<><Btn kind="main" busy={isSaving} disabled={!form.vendor_name.trim()} onClick={submit}>Save delivery</Btn><Btn onClick={onClose}>Cancel</Btn></>}>
      <form onSubmit={submit} className="space-y-4">
        <DeliveryFields form={form} set={p => setForm(f => ({ ...f, ...p }))} fill={fill} />
        <ErrorNote error={error} />
      </form>
    </Modal>
  )
}

/** A venue's deliveries of one day, with a button to log another. */
export function DeliveryChecksPanel({ venueId, date, emptyState }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  // In a form sheet with Pepper's values (or a draft), the new check opens with them.
  const fill = useFormFill()
  const [adding, setAdding] = useState(false)
  const opened = useRef(false)
  useEffect(() => {
    if (opened.current || readOnly || !fill || !Object.keys(fill.values).length) return
    opened.current = true
    setAdding(true)
  }, [readOnly, fill])

  const { data: deliveries = [], isLoading, error } = useQuery({
    queryKey: ['fs-deliveries', venueId, date],
    queryFn: () => api.get(`/food-safety/deliveries?venue_id=${venueId}&date=${date}`),
    enabled: !!venueId,
  })
  const create = useMutation({
    mutationFn: body => api.post('/food-safety/deliveries', body),
    onSuccess: (_, body) => {
      for (const key of ['fs-deliveries', 'fs-deliveries-week']) qc.invalidateQueries({ queryKey: [key, venueId] })
      setAdding(false)
      fill?.saved(body.vendor_name + ': ' + (body.accepted ? 'accepted' : 'rejected') +
        (body.product_temp_c != null ? ', ' + body.product_temp_c + '°C' : ''))
    },
  })

  if (!venueId) return null
  return (
    <div className="space-y-3">
      {!readOnly && <Btn onClick={() => { create.reset(); setAdding(true) }}><Plus className="w-4 h-4" /> Log a delivery</Btn>}
      {isLoading ? <Spinner /> : error ? <ErrorNote error={error} />
        : !deliveries.length ? emptyState ?? <p className="text-sm text-muted-foreground py-2">No deliveries logged on this day.</p>
          : <ul className="rounded-xl border bg-background divide-y">{deliveries.map(d => <li key={d.id} className="px-3 py-3"><DeliveryLine d={d} /></li>)}</ul>}
      {adding && (
        <DeliveryModal venueId={venueId} date={date} onClose={() => setAdding(false)} onSave={body => create.mutate(body)}
          isSaving={create.isPending} error={create.error} fill={fill} />
      )}
    </div>
  )
}

function mondayOf(day) {
  const d = new Date(day + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7)
  return d.toISOString().slice(0, 10)
}
function addDays(day, n) {
  const d = new Date(day + 'T00:00:00Z')
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/**
 * The form, always there, beside the week's deliveries: tap one to load it
 * into the form and correct it without typing it all again. Give it the venue
 * as its key: what is being typed belongs to one venue.
 */
export function DeliveryChecksBoard({ venueId, date }) {
  const api = useApi()
  const qc = useQueryClient()
  const readOnly = useFoodSafetyReadOnly()
  const [form, setForm] = useState(() => blank(date))
  const [saved, setSaved] = useState(() => blank(date))
  const [asked, setAsked] = useState(null)   // the delivery tapped while something typed isn't saved
  const top = useRef(null)
  const dirty = JSON.stringify(form) !== JSON.stringify(saved)
  const load = f => { setForm(f); setSaved(f); setAsked(null) }

  const weekStart = mondayOf(date), weekEnd = addDays(weekStart, 6)
  const { data: deliveries = [], isLoading, error } = useQuery({
    queryKey: ['fs-deliveries-week', venueId, weekStart],
    queryFn: () => api.get(`/food-safety/deliveries?venue_id=${venueId}&from=${weekStart}&to=${weekEnd}&limit=200`),
    enabled: !!venueId,
  })

  const save = useMutation({
    mutationFn: f => (f.id ? api.patch(`/food-safety/deliveries/${f.id}`, toSend(f, venueId)) : api.post('/food-safety/deliveries', toSend(f, venueId))),
    onSuccess: (row, f) => {
      for (const key of ['fs-deliveries', 'fs-deliveries-week']) qc.invalidateQueries({ queryKey: [key, venueId] })
      if (form === f) return load(f.id ? f : blank(date))
      // Typed on while it was on its way: those words go on this delivery, and aren't saved yet.
      setSaved({ ...f, id: row.id })
      setForm(now => ({ ...now, id: row.id }))
    },
  })

  // Another day on the page: a new delivery starts on it, but one being
  // corrected or partly typed stays as it is.
  useEffect(() => {
    if (!form.id && !dirty) load(blank(date))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [date])

  if (!venueId) return null
  function open(f) {
    save.reset()
    load(f)
    top.current?.scrollIntoView({ block: 'nearest' })
  }
  const editing = !!form.id
  const tap = d => (dirty ? setAsked(d) : open(formOf(d)))
  return (
    <div ref={top} className="flex flex-wrap items-start gap-4">
      <Section className="flex-[2_1_24rem] min-w-0" testid="delivery-form"
        title={readOnly ? (editing ? form.vendor_name : 'A delivery') : editing ? 'Change this delivery' : 'Log a delivery'}
        hint={editing ? (readOnly ? '' : saved.vendor_name + ', ') + format(parseISO(saved.delivery_date), 'EEEE d MMMM') : undefined}
        actions={editing && !readOnly ? <Btn onClick={() => (dirty ? setAsked('new') : open(blank(date)))}><Plus className="w-4 h-4" /> Log another</Btn> : null}>
        {readOnly && !editing ? <p className="text-sm text-muted-foreground">Tap a delivery to see its check.</p> : (
          <form className="space-y-4" onSubmit={e => { e.preventDefault(); if (form.vendor_name.trim() && !save.isPending) save.mutate(form) }}>
            {readOnly && <ReadOnlyNotice what="delivery checks" />}
            <ReadOnlyFieldset disabled={readOnly}>
              <DeliveryFields form={form} set={p => setForm(f => ({ ...f, ...p }))} disabled={readOnly} />
            </ReadOnlyFieldset>
            {asked && (
              <Ask title="Leave what you typed?" text="It isn't saved." yes="Yes, leave it" no="Keep typing"
                onYes={() => open(asked === 'new' ? blank(date) : formOf(asked))} onNo={() => setAsked(null)} />
            )}
            {!readOnly && <SaveRow dirty={dirty} mutation={save} label={editing ? 'Save changes' : 'Save delivery'} disabled={!form.vendor_name.trim()} />}
          </form>
        )}
      </Section>

      <Section className="flex-[1_1_18rem] min-w-0" title="This week" bodyClass="p-0 space-y-0" testid="delivery-week"
        hint={format(parseISO(weekStart), 'd MMM') + ' to ' + format(parseISO(weekEnd), 'd MMM')}>
        <div className="px-3 pb-3">
          {isLoading ? <Spinner /> : error ? <ErrorNote error={error} />
            : !deliveries.length ? <p className="text-sm text-muted-foreground px-1 py-2">No deliveries logged this week.</p> : (
              <ul className="rounded-xl border bg-background divide-y overflow-hidden">
                {deliveries.map(d => (
                  <li key={d.id}>
                    {/* kit-ok: a whole row that opens a delivery */}
                    <button type="button" onClick={() => tap(d)} aria-pressed={form.id === d.id} data-testid="delivery-row"
                      className={cn('w-full text-left px-3 py-3 min-h-[60px] touch-manipulation hover:bg-muted', form.id === d.id && 'bg-accent')}>
                      <DeliveryLine d={d} showDay />
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </div>
      </Section>
    </div>
  )
}
