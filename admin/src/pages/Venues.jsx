// src/pages/Venues.jsx
//
// Venues (/venues): every venue of the group, and one venue's own details in
// a window. A new one is made with New venue (/new-location). The words are
// components/venues/venueWords.js.

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Building2, CalendarClock, Grid2x2, Loader2, Pencil, Plus } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useOfficeVenue } from '@/components/layout/venue'
import {
  Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Modal, Note, PageHeader, Pick, Segmented, Switch, ViewOnly, btnCls, inputCls,
} from '@/components/kit'
import { venueLine, venueProblem, venuesSentence, zoneName } from '@/components/venues/venueWords'

const TIMEZONES = [
  'Europe/London', 'Europe/Dublin', 'Europe/Warsaw', 'Europe/Paris', 'Europe/Berlin',
  'Europe/Madrid', 'Europe/Rome', 'America/New_York', 'America/Chicago',
  'America/Los_Angeles', 'Asia/Dubai', 'Asia/Singapore', 'Australia/Sydney',
]
const FIELDS = ['name', 'slug', 'timezone', 'currency', 'zero_cap_display', 'is_active', 'is_training', 'google_place_id']

function VenueWindow({ venue, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const start = Object.fromEntries(FIELDS.map(f => [f, venue[f] ?? (f === 'google_place_id' ? '' : venue[f])]))
  const [form, setForm] = useState(start)
  const [asking, setAsking] = useState(false)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const changed = FIELDS.filter(f => form[f] !== start[f])
  const problem = venueProblem(form)
  const save = useMutation({
    mutationFn: () => api.patch('/venues/' + venue.id, Object.fromEntries(changed.map(f => [f, f === 'google_place_id' ? form[f].trim() || null : f === 'name' ? form[f].trim() : form[f]]))),
    // What a training venue is left out of is on most pages.
    onSuccess: () => qc.invalidateQueries(changed.includes('is_training') ? undefined : { queryKey: ['venues'] }),
    onError: () => setAsking(false),
  })
  // Given to mutate(): it closes this window, never one opened since.
  const send = () => save.mutate(undefined, { onSuccess: () => onClose() })
  const hiding = start.is_active && !form.is_active
  const training = !start.is_training && form.is_training
  return (
    <Modal title={venue.name} onClose={onClose} dirty={changed.length > 0} testid="venue-window"
      footer={<>
        <Btn kind="main" busy={save.isPending} disabled={!changed.length || !!problem || asking} onClick={() => (hiding || training ? setAsking(true) : send())} data-testid="venue-save">Save</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
        {changed.length > 0 && problem && <span className="self-center text-sm text-amber-800">{problem}</span>}
      </>}>
      <Field label="Name, as guests see it">
        <input value={form.name} onChange={e => set({ name: e.target.value })} maxLength={200} className={inputCls} />
      </Field>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p className="text-sm font-medium">Open to guests</p>
          <p className="text-sm text-muted-foreground">{form.is_active ? 'Guests can find it, book and order.' : 'Hidden: guests can\'t find it, book or order.'}</p>
        </div>
        <Switch words checked={form.is_active} label="Open to guests" onChange={v => set({ is_active: v })} testid="venue-active" />
      </div>
      <div className="flex items-center gap-3">
        <div className="flex-1">
          <p className="text-sm font-medium">For training</p>
          <p className="text-sm text-muted-foreground">{form.is_training ? 'Its figures are only in a report that picks this venue.' : 'Its figures are in your reports and totals.'}</p>
        </div>
        <Switch words checked={form.is_training} label="For training" onChange={v => set({ is_training: v })} testid="venue-training" />
      </div>
      {form.is_training && <Note tone="info">Everything else works as at any venue: its tills print, a real card is charged and guests get their emails.{form.is_active ? ' Guests can find it too, unless you hide it.' : ''}</Note>}
      <Field group label="A time with no table left" hint="On your website and the booking widget.">
        <Segmented value={form.zero_cap_display} label="A time with no table left" onChange={v => set({ zero_cap_display: v })}
          options={[{ value: 'hidden', label: 'Leave it out' }, { value: 'unavailable', label: 'Show it as full' }]} />
      </Field>
      <div className="flex flex-wrap gap-4">
        <Field label="Time zone">
          <Pick value={form.timezone} label="Time zone" onChange={v => set({ timezone: v })}
            options={[...new Set([form.timezone, ...TIMEZONES])].filter(Boolean).map(tz => ({ value: tz, label: zoneName(tz) }))} />
        </Field>
        <Field label="Currency">
          <input value={form.currency} onChange={e => set({ currency: e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3) })} className={inputCls + ' w-28'} />
        </Field>
      </div>
      <Field label="Its part of web addresses" hint="Lower case letters, numbers and hyphens, such as covent-garden.">
        <input value={form.slug} onChange={e => set({ slug: e.target.value.toLowerCase().replace(/\s+/g, '-') })} maxLength={100} className={inputCls} data-testid="venue-slug" />
      </Field>
      {form.slug !== start.slug && <Note>Links to the old address stop working: change it on anything you have printed or shared.</Note>}
      <Field label="On Google, for its reviews" hint="Find the venue on Google Maps, tap Share and paste the link here. Empty if you don't collect its reviews.">
        <input value={form.google_place_id} onChange={e => set({ google_place_id: e.target.value })} maxLength={500} placeholder="A Google Maps link" className={inputCls} />
      </Field>
      {asking && (
        <Ask title={hiding && training ? 'Change ' + venue.name + ' like this?' : hiding ? 'Hide ' + venue.name + ' from guests?' : 'Use ' + venue.name + ' for training?'}
          text={[hiding && 'It leaves your website and guests can\'t book or order there until you open it again. Bookings already made stay.',
            training && 'All it has sold so far leaves your reports and totals too. Nothing is deleted: switch this off and it is back.'].filter(Boolean).join(' ')}
          yes={hiding && training ? 'Yes, change it' : hiding ? 'Yes, hide it' : 'Yes, for training'}
          busy={save.isPending} onYes={send} onNo={() => setAsking(false)} testid="venue-hide" />
      )}
      <p className="text-sm text-muted-foreground">Its address is on your website: open Website, pick the venue, then Find us.</p>
      <ErrorNote error={save.error} />
    </Modal>
  )
}

function Venues() {
  const api = useApi()
  // Venues = View: the list can be read; adding and changing need Manage.
  const perm = usePermission('venues')
  const { canManage } = perm
  const tables = usePermission('tables'), hours = usePermission('schedule')
  const office = useOfficeVenue()
  const [open, setOpen] = useState(null)
  const q = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const venues = q.data ?? []
  const add = canManage && <Link to="/new-location" className={btnCls('main')} data-testid="venues-new-location"><Plus className="w-4 h-4" /> New venue</Link>
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Venues" says={q.data ? venuesSentence(venues) : ' '}><ViewOnly perm={perm} />{venues.length > 0 && add}</PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={q.error} />
          {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />}
          {q.data && !venues.length && <EmptyPage icon={Building2} title="No venues yet" text="A venue is one place you run: its tables, hours, menus and tills belong to it. Setting one up takes a few steps, and you can stop and come back.">{add}</EmptyPage>}
          {venues.map(v => (
            <section key={v.id} className="rounded-xl border bg-background px-4 py-4 flex flex-wrap items-center gap-x-4 gap-y-3" data-testid="venue-row" data-venue={v.name}>
              <div className="flex-1 basis-60 min-w-0">
                <h2 className="text-lg font-extrabold flex flex-wrap items-center gap-2 break-words">{v.name}{!v.is_active && <Chip tone="due">Hidden from guests</Chip>}{v.is_training && <Chip tone="info">Training</Chip>}</h2>
                <p className="text-sm text-muted-foreground">{venueLine(v)}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {/* The page opens at this venue: the office's venue is picked first. */}
                {tables.canView && <Link to="/tables" onClick={() => office?.setVenueId(v.id)} className={btnCls('plain')}><Grid2x2 className="w-4 h-4" /> Tables</Link>}
                {hours.canView && <Link to="/schedule" onClick={() => office?.setVenueId(v.id)} className={btnCls('plain')}><CalendarClock className="w-4 h-4" /> Booking hours</Link>}
                {canManage && <Btn onClick={() => setOpen(v)} data-testid="venue-change"><Pencil className="w-4 h-4" /> Change</Btn>}
              </div>
            </section>
          ))}
        </div>
      </div>
      {open && <VenueWindow venue={open} onClose={() => setOpen(null)} />}
    </div>
  )
}

export default inRole('venues', 'Venues', Venues)
