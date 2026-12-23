// src/components/hs/HsSettings.jsx
//
// H&S settings (/api/hs-settings, migration 124), shared by Food safety,
// Checklists and the H&S Dashboards.
//
//   HsSettingsButton   button + settings window: General (one switch for every
//                      venue, owner/admin, explicit Save) and a venue's food
//                      safety set-up from HsSetup.jsx (food safety manage).
//                      Optional venueId / section open it on a venue and section.
//   ClosedDayNotice    banner when checks aren't required at a venue on a
//                      date (setting on + venue closed per its schedule)
//
// The API decides "closed" (services/openDays.js); this file only shows it.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Settings2, Loader2, DoorClosed } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SETUP_SECTIONS, HsSetupSection, setupSectionFor } from '@/components/hs/HsSetup'
import { Ask, Btn, Check, ErrorNote, Modal, Pick, SaveRow, Tabs } from '@/components/kit'

export function useHsDay(venueId, date) {
  const api = useApi()
  return useQuery({
    queryKey: ['hs-settings', venueId ?? null, date ?? null],
    queryFn: () => api.get(venueId && date ? `/hs-settings?venue_id=${venueId}&date=${date}` : '/hs-settings'),
    staleTime: 60_000,
  })
}

export function ClosedDayNotice({ venueId, date, className }) {
  const { data } = useHsDay(venueId, date)
  if (!data?.closed) return null
  return (
    <div className={cn('flex items-start gap-2.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 px-3 py-2.5 text-sm', className)}>
      <DoorClosed className="w-4 h-4 mt-0.5 shrink-0" />
      <p>
        <span className="font-medium">Closed on this day.</span>{' '}
        Food safety checks and daily checklists aren&apos;t needed. Anything you record still counts.
      </p>
    </div>
  )
}

export function HsSettingsButton({ venueId = null, section = null, label = 'H&S settings', kind = 'plain', className }) {
  const api = useApi()
  const [open, setOpen] = useState(false)
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const access = hsAccess(me)
  if (!access.general && !access.setup) return null
  return (
    <>
      <Btn kind={kind} className={className} onClick={() => setOpen(true)}><Settings2 className="w-4 h-4" /> {label}</Btn>
      {open && <HsSettingsModal access={access} initialVenueId={venueId} initialSection={section} onClose={() => setOpen(false)} />}
    </>
  )
}

// General (every venue) needs owner/admin, as the API does; the venue
// set-up lists need food safety manage.
function hsAccess(me) {
  const admin = !!(me?.is_platform_admin || me?.role === 'owner' || me?.role === 'admin')
  return { general: admin, setup: admin || me?.permissions?.food_safety === 'manage' }
}

function HsSettingsModal({ access, initialVenueId, initialSection, onClose }) {
  const api = useApi()
  const sections = [
    ...(access.general ? [{ key: 'general', label: 'General' }] : []),
    ...(access.setup ? SETUP_SECTIONS : []),
  ]
  const [section, setSection] = useState(() => {
    const wanted = setupSectionFor(initialSection)
    return sections.some(s => s.key === wanted) ? wanted : sections[0].key
  })
  const { data: venues = [], error } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues'), enabled: access.setup })
  const [picked, setPicked] = useState(initialVenueId || '')
  const venueId = picked || venues[0]?.id || ''
  // Whether the section shown holds a choice not saved: the lists save as they are changed.
  const [unsaved, setUnsaved] = useState(false)
  const [next, setNext] = useState(null)   // { go }: where the person was off to while it does
  const move = go => (unsaved ? setNext({ go }) : go())

  return (
    <Modal title="H&S settings" onClose={onClose} wide dirty={unsaved} testid="hs-settings">
      <Tabs label="H&S settings" value={section} onChange={k => k !== section && move(() => setSection(k))} tabs={sections} />
      {next && <Ask title="Leave without saving?" text="What you changed here isn't saved." yes="Yes, leave it" no="Stay here"
        onYes={() => { setNext(null); next.go() }} onNo={() => setNext(null)} />}
      {section === 'general' ? <GeneralSettings onUnsaved={setUnsaved} /> : (
        <>
          {venues.length > 1 && (
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm font-medium">For</span>
              <Pick label="Venue" value={venueId} onChange={v => move(() => setPicked(v))} options={venues.map(v => ({ value: v.id, label: v.name }))} />
              <span className="text-sm text-muted-foreground">Each venue has its own.</span>
            </div>
          )}
          <ErrorNote error={error} />
          <HsSetupSection key={section + venueId} section={section} venueId={venueId} onUnsaved={setUnsaved} />
        </>
      )}
    </Modal>
  )
}

// One switch for every venue, with its own Save.
function GeneralSettings({ onUnsaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const { data, isLoading, error } = useHsDay(null, null)
  const [follow, setFollow] = useState(null)
  const value = follow ?? data?.follow_opening_days ?? false
  const dirty = follow !== null && follow !== data?.follow_opening_days
  useEffect(() => { onUnsaved(dirty); return () => onUnsaved(false) }, [dirty, onUnsaved])

  const save = useMutation({
    mutationFn: () => api.patch('/hs-settings', { follow_opening_days: value }),
    onSuccess: async () => {
      for (const key of ['checklists-due', 'dashboard-hs-status-today', 'dashboard-hs-status-week']) qc.invalidateQueries({ queryKey: [key] })
      await qc.invalidateQueries({ queryKey: ['hs-settings'] })
      setFollow(null)
    },
  })

  if (isLoading) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-6" aria-label="Loading" />
  if (error && !data) return <ErrorNote error={error} />
  return (
    <div className="max-w-xl space-y-4">
      <Check checked={value} onChange={setFollow} label="No checks on days a venue is closed"
        hint="Food safety checks and daily checklists aren't expected on those days, and the Overview shows Closed. Weekly and monthly checklists are still due." />
      <p className="text-sm text-muted-foreground">
        This is for every venue. The days come from each venue&apos;s opening times, with its closures and special dates. A venue with no opening times counts as open every day.
      </p>
      <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} />
    </div>
  )
}
