// src/components/localInfo/EventWindow.jsx
//
// Add or change an event typed in by hand, for one venue or every venue.
// What a capture found can't be changed, only hidden (EntryActions, in the
// page). `day` fills in the first day; `today` is the venue's day.

import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Btn, DateButton, ErrorNote, Field, Modal, Pick, Segmented, inputCls } from '@/components/kit'
import { KINDS, KIND_LABELS, addDays } from '@shared/localInfo.js'
import { typedLink } from '@shared/links.js'
import { useOneTap } from './shared'

const SEV_OPTIONS = [
  { value: 'info', label: 'Info' },
  { value: 'notice', label: 'Worth knowing' },
  { value: 'warning', label: 'Warning' },
]

export function EventWindow({ venues, item, defaultVenueId, day, today, onClose, onSaved }) {
  const api = useApi()
  const { tap } = useOneTap()
  const editing = !!item
  const [first] = useState(() => ({
    venue_id: editing ? (item.venue_id || '') : (defaultVenueId || ''),
    kind: item?.kind || 'events',
    title: item?.title || '',
    details: item?.details || '',
    place: item?.place || '',
    url: item?.url || '',
    starts_on: item?.starts_on || day || today,
    ends_on: item?.ends_on || '',
    time_text: item?.time_text || '',
    severity: item?.severity || 'info',
  }))
  const [f, setF] = useState(first)
  const set = (k, v) => setF(p => ({ ...p, [k]: v }))
  // A last day on or before the new first one is no longer a last day.
  const setStart = v => setF(p => ({ ...p, starts_on: v, ends_on: p.ends_on && p.ends_on <= v ? '' : p.ends_on }))
  // Only a web address can be a link (the API refuses anything else); www.example.com gets its https:// here.
  const link = typedLink(f.url, { mail: false, paths: false })
  const linkBad = !!f.url.trim() && !link
  const save = useMutation({
    mutationFn: () => {
      const body = {
        kind: f.kind, title: f.title.trim(), details: f.details.trim() || null, place: f.place.trim() || null,
        url: link, starts_on: f.starts_on, ends_on: f.ends_on || null,
        time_text: f.time_text.trim() || null, severity: f.severity,
      }
      return editing
        ? api.patch(`/local-info/items/${item.id}`, body)
        : api.post('/local-info/items', { ...body, venue_id: f.venue_id || null })
    },
    onSuccess: onSaved,
  })
  const where = item?.venue_id ? (venues.find(v => v.id === item.venue_id)?.name || 'one venue') : 'every venue'
  return (
    <Modal title={editing ? 'Change this event' : 'Add an event'} onClose={onClose} dirty={Object.keys(first).some(k => f[k] !== first[k])}
      footer={<>
        {save.error && <div className="basis-full" data-testid="li-ev-error"><ErrorNote error={save.error} /></div>}
        <Btn kind="main" data-testid="li-ev-save" disabled={!f.title.trim() || linkBad} busy={save.isPending} onClick={tap(() => save.mutate())}>
          {editing ? 'Save changes' : 'Add this event'}
        </Btn>
        <Btn onClick={onClose} disabled={save.isPending}>Cancel</Btn>
        {linkBad && <span className="self-center text-sm text-amber-800" role="status" data-testid="li-ev-why">The link isn&apos;t a web address: change it or take it out.</span>}
      </>}>
      {/* Held still while it saves: the window closes on what was sent. */}
      <fieldset disabled={save.isPending} className="space-y-4" data-testid="li-event-modal">
        <Field label="What's on">
          <input value={f.title} onChange={e => set('title', e.target.value)} maxLength={200} data-testid="li-ev-title"
            placeholder="Street market on the High Street" className={inputCls} />
        </Field>
        <Field label="Kind" group>
          <Segmented value={f.kind} onChange={v => set('kind', v)} label="Kind" options={KINDS.map(k => ({ value: k, label: KIND_LABELS[k] }))} />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field label="First day" group>
            <DateButton value={f.starts_on} onChange={setStart} label="First day" />
          </Field>
          <Field label="Last day, if it runs on" group>
            <span className="inline-flex items-center gap-1">
              <DateButton value={f.ends_on} onChange={v => set('ends_on', v)} min={addDays(f.starts_on, 1)} label="Last day" placeholder="One day only" />
              {f.ends_on && <Btn kind="quiet" onClick={() => set('ends_on', '')}>Clear</Btn>}
            </span>
          </Field>
        </div>
        <Field label="How much it matters" group>
          <Segmented value={f.severity} onChange={v => set('severity', v)} label="How much it matters" options={SEV_OPTIONS} />
        </Field>
        {!editing && venues.length > 1 && (
          <Field label="For">
            <Pick value={f.venue_id} onChange={v => set('venue_id', v)} label="For" data-testid="li-ev-venue" className="w-full"
              options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
          </Field>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Time (optional)">
            <input value={f.time_text} onChange={e => set('time_text', e.target.value)} maxLength={40} data-testid="li-ev-time"
              placeholder="19:00, or all day" className={inputCls} />
          </Field>
          <Field label="Place (optional)">
            <input value={f.place} onChange={e => set('place', e.target.value)} maxLength={200} data-testid="li-ev-place" className={inputCls} />
          </Field>
        </div>
        <Field label="Details (optional)">
          <textarea value={f.details} onChange={e => set('details', e.target.value)} maxLength={1000} rows={2} data-testid="li-ev-details"
            className={cn(inputCls, 'h-auto py-2 min-h-[72px]')} />
        </Field>
        <Field label="Link (optional)">
          <input value={f.url} onChange={e => set('url', e.target.value)} maxLength={500} placeholder="www.example.com" inputMode="url" data-testid="li-ev-url"
            aria-invalid={linkBad || undefined} className={inputCls} />
          {linkBad && <span className="block text-xs text-red-700 mt-1" role="alert" data-testid="li-ev-url-problem">Use a web address, such as www.example.com</span>}
        </Field>
        {editing && venues.length > 1 && <p className="text-sm text-muted-foreground">This event is for {where}.</p>}
      </fieldset>
    </Modal>
  )
}
