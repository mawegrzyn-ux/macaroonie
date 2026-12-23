// src/components/pos/TillLayoutsSection.jsx
//
// Store tech → Till layouts (migration 228; shared/pos/tillLayout.js): how
// tills arrange their order screen, company wide. Which layout this venue's
// tills use (a till can pick its own in its window on Tills), the company's
// layouts with where each is used, a new one from a starting point or a
// copy, delete. A layout is edited on its own page (pages/TillLayoutDesigner.jsx).
//
// Layouts made for a phone (layout.phone, 12 Nov 2026) are marked Phone: a
// till on a phone-sized screen draws only those (the one picked for it), and
// the built-in phone screen otherwise; the starting points include three
// phone ones.

import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Loader2, PanelsTopLeft, Pencil, Plus, Smartphone } from 'lucide-react'
import { useApi } from '@/lib/api'
import { LAYOUT_TEMPLATES } from '@shared/pos/tillLayout.js'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, Field, Pick, Section, btnCls, inputCls } from '@/components/kit'
import { useLeaveQuestion, useShellLeave } from '@/components/layout/leaveGuard'
import { DraftSave, EditWindow, GoTo, useDraft, usePosVenues } from './shared'
import { TechPage } from './TechPage'
import { layoutName } from './TillsSection'
import { changedOnly, layoutGoes, layoutUsedBy, layoutsSentence, listWords } from './tillWords'

const MAX_LAYOUTS = 30

export function useTillLayouts() {
  const api = useApi()
  return useQuery({ queryKey: ['till-layouts'], queryFn: () => api.get('/pos/till-layouts') })
}

/** Which layout this venue's tills show, on a till and on a phone. */
function VenueLayouts({ venueId, venueName, setup, layouts, canManage, onSaved }) {
  const api = useApi()
  const { till_layout_id: tillId, phone_layout_id: phoneId } = setup.settings
  const saved = useMemo(() => ({ till_layout_id: tillId || '', phone_layout_id: phoneId || '' }), [tillId, phoneId])
  const draft = useDraft(saved)
  const { form, set } = draft
  const save = useMutation({
    mutationFn: f => api.patch(`/pos/venues/${venueId}/settings`, Object.fromEntries(Object.entries(changedOnly(saved, f)).map(([k, v]) => [k, v || null]))),
    onSuccess: onSaved,
  })
  const tills = setup.devices.filter(d => d.kind === 'terminal' && !d.revoked_at)
  const ownChoice = tills.filter(d => d.settings?.till_layout && d.settings.till_layout !== 'venue')
  return (
    <Section title={'What the tills at ' + venueName + ' show'}>
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="On a tablet or bigger screen">
          <Pick value={form.till_layout_id} onChange={v => set({ till_layout_id: v })} disabled={!canManage} className="w-full" data-testid="venue-layout"
            options={[{ value: '', label: 'The standard screen' }, ...layouts.map(l => ({ value: l.id, label: l.name + (l.phone ? ' (phone)' : '') }))]} />
        </Field>
        <Field label="On a phone">
          <Pick value={form.phone_layout_id} onChange={v => set({ phone_layout_id: v })} disabled={!canManage} className="w-full" data-testid="venue-phone-layout"
            options={[{ value: '', label: 'The built-in phone screen' }, ...layouts.filter(l => l.phone).map(l => ({ value: l.id, label: l.name }))]} />
        </Field>
      </div>
      {ownChoice.length > 0 && (
        <p className="text-sm" data-testid="venue-layout-own">
          {listWords(ownChoice.map(d => d.name + ' (' + (d.settings.till_layout === 'standard' ? 'the standard screen' : layoutName(setup, d.settings.till_layout)) + ')'))}
          {ownChoice.length === 1 ? ' has its' : ' have their'} own, picked on <GoTo to="/pos/tills">Tills</GoTo>.
        </p>
      )}
      <p className="text-sm text-muted-foreground" data-testid="venue-layout-phone-note">
        A till on a phone only shows a layout made for a phone. The built-in phone screen can&apos;t be changed: for your own buttons or dishes on phones, start a new layout from one of the phone ones and pick it here.
      </p>
      {canManage && <DraftSave draft={draft} save={save} quiet label="Change the tills" testid="venue-layout-save" />}
    </Section>
  )
}

function NewLayout({ layouts, onClose, onMade }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [from, setFrom] = useState('standard')
  const create = useMutation({
    mutationFn: () => api.post('/pos/till-layouts', from.startsWith('copy:') ? { name: name.trim(), copy_from: from.slice(5) } : { name: name.trim(), template: from }),
    onSuccess: onMade,
  })
  return (
    <EditWindow title="New till layout" isNew dirty={!!name.trim() || from !== 'standard'} problem={name.trim() ? null : 'Give it a name.'}
      save={create} onSave={() => create.mutate()} saveLabel="Make it and open it" saveTestid="new-layout-create" onClose={onClose}>
      <Field label="Name" hint="For your team, e.g. Counter, Bar, Busy Saturday.">
        <input className={inputCls} value={name} maxLength={60} autoFocus data-testid="new-layout-name" onChange={e => setName(e.target.value)} />
      </Field>
      <Field label="Start from">
        <Pick value={from} onChange={setFrom} className="w-full" data-testid="new-layout-from">
          {LAYOUT_TEMPLATES.map(t => <option key={t.key} value={t.key}>{t.label}</option>)}
          {layouts.map(l => <option key={l.id} value={'copy:' + l.id}>A copy of {l.name}{l.phone ? ' (phone)' : ''}</option>)}
        </Pick>
      </Field>
      {LAYOUT_TEMPLATES.find(t => t.key === from)?.phone && (
        <p className="text-sm text-muted-foreground" data-testid="new-layout-phone-hint">
          For a phone held upright: the dishes as a list, and the order behind a button that says its items and total.
        </p>
      )}
      <p className="text-sm text-muted-foreground">No till shows it until you pick it for a venue or a till.</p>
    </EditWindow>
  )
}

export default function TillLayoutsSection({ venueId, setup, canManage = true }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  // Another page opens: what is picked for the venue below and not saved is asked about first.
  const ask = useLeaveQuestion()
  const leave = useShellLeave()
  const { venues } = usePosVenues()
  const venueName = setup.venue?.name || venues.find(v => v.id === venueId)?.name || 'this venue'
  const { data, error } = useTillLayouts()
  const [starting, setStarting] = useState(false)
  const refresh = () => Promise.all([['till-layouts'], ['pos-setup']].map(queryKey => qc.invalidateQueries({ queryKey })))
  const opened = l => { refresh(); navigate('/pos/layouts/' + l.id) }
  const copy = useMutation({ mutationFn: l => api.post('/pos/till-layouts', { name: (l.name + ' (copy)').slice(0, 60), copy_from: l.id }), onSuccess: opened })
  const remove = useMutation({ mutationFn: id => api.delete('/pos/till-layouts/' + id), onSuccess: refresh })

  const layouts = data?.layouts || []
  const full = layouts.length >= MAX_LAYOUTS
  const add = <Btn kind="main" onClick={() => ask(() => setStarting(true))} disabled={full} data-testid="new-layout"><Plus className="w-4 h-4" /> New layout</Btn>
  return (
    <TechPage says={data ? layoutsSentence(layouts, setup.settings, venueName) : ' '} tools={canManage && layouts.length > 0 && add}>
      <ErrorNote error={error || copy.error || remove.error} />
      {!data && !error && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {data && !layouts.length && (
        <EmptyPage icon={PanelsTopLeft} title="No layouts of your own yet" text="Tills show the standard screen. Make a layout to put the order, the dishes and your own buttons where your staff want them.">{canManage && add}</EmptyPage>
      )}
      {layouts.length > 0 && (
        <div className="rounded-xl border divide-y" data-testid="layouts">
          {layouts.map(l => (
            <div key={l.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2 min-h-[68px]" data-testid="layout-row" data-id={l.id}>
              <span className="w-11 h-11 rounded-lg bg-muted flex items-center justify-center shrink-0" data-testid="layout-kind" data-phone={l.phone ? '1' : '0'}>
                {l.phone ? <Smartphone className="w-5 h-5" /> : <PanelsTopLeft className="w-5 h-5" />}
              </span>
              <div className="flex-1 basis-56 min-w-0">
                <p className="text-base font-semibold flex flex-wrap items-center gap-x-2 break-words">{l.name}{l.phone && <Chip>For phones</Chip>}{l.problems > 0 && <Chip tone="due">Needs fixing</Chip>}</p>
                <p className="text-sm text-muted-foreground">{layoutUsedBy(l.used_by, venues)}.{l.problems > 0 ? ' Something in it has to be put right before it can be saved again.' : ''}</p>
              </div>
              <Link to={'/pos/layouts/' + l.id} onClick={leave.link('/pos/layouts/' + l.id)} aria-label={(canManage ? 'Change ' : 'Open ') + l.name} data-testid="layout-edit" className={btnCls('plain')}>
                <Pencil className="w-4 h-4" /> {canManage ? 'Change' : 'Open'}
              </Link>
              {canManage && (
                <>
                  <Btn title={'Make a copy of ' + l.name} busy={copy.isPending && copy.variables?.id === l.id} disabled={copy.isPending || full} data-testid="layout-copy" onClick={() => ask(() => copy.mutate(l))}>
                    <Copy className="w-4 h-4" /> Copy
                  </Btn>
                  <ConfirmDelete label={'Delete ' + l.name} confirmLabel="Yes, delete it" message={layoutGoes(l.used_by, venues)} onConfirm={() => remove.mutate(l.id)} disabled={remove.isPending} />
                </>
              )}
            </div>
          ))}
        </div>
      )}
      {full && <p className="text-sm text-muted-foreground">That is all there can be: {MAX_LAYOUTS} layouts. Delete one to make another.</p>}
      {data && <VenueLayouts key={venueId} venueId={venueId} venueName={venueName} setup={setup} layouts={layouts} canManage={canManage} onSaved={refresh} />}
      {starting && <NewLayout layouts={layouts} onClose={() => setStarting(false)} onMade={opened} />}
    </TechPage>
  )
}
