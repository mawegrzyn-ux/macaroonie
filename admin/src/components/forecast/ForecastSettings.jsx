// src/components/forecast/ForecastSettings.jsx
//
// The Forecast page's Settings tab (docs/FORECAST.md 3.1, 3.2 and 8.2, step
// F2): one venue's forecast settings, each section with its own Save (design
// rule 5):
//   Level          Daily, Per part of the day or Weekly; a new level applies
//                  to weeks with no figures yet
//   Parts of the day
//                  named clock ranges on the half hour, dragged into order,
//                  saved as one list (rule 13); a part with figures that is
//                  deleted or whose times change is archived by the server
//   Delivery apps  count the venue's delivery income from Cash Recon as a
//                  channel, with the sources it would count
//   Pepper's notes on or off
//   Use for every venue
//                  copies the level, parts and switches to the other venues
// Manage changes them; View reads them (ReadOnlyFieldset).
// GET and PUT /api/forecast/venues/:venueId/settings, PUT .../parts,
// POST .../copy-settings.

import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Save, Copy } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Segmented, SortableRows, TimeSelect, ConfirmDelete, ErrorNote, inputCls } from '@/components/staff/shared'
import { FORECAST_LEVELS, STARTING_PARTS, partsProblem } from '@shared/channelSales.js'

export function ForecastSettings({ venueId, venues, canManage }) {
  const api = useApi()
  const q = useQuery({
    queryKey: ['forecast-settings', venueId],
    queryFn: () => api.get(`/forecast/venues/${venueId}/settings`),
    enabled: !!venueId,
  })
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Loading the settings...</p>
  if (q.error) return <ErrorNote error={q.error} />
  const data = q.data
  if (!data) return null
  const others = venues.filter(v => v.id !== venueId)
  return (
    <div className="space-y-4 max-w-3xl" data-testid="fc-settings">
      {!canManage && <ReadOnlyNotice what="the forecast settings" />}
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <LevelSection key={'l' + venueId + data.settings.level} venueId={venueId} data={data} canManage={canManage} />
        <PartsSection key={'p' + venueId + data.parts.map(p => p.id).join()} venueId={venueId} data={data} canManage={canManage} />
        <SwitchSection key={'d' + venueId + data.settings.delivery_from_recon} venueId={venueId} data={data} canManage={canManage} field="delivery_from_recon"
          title="Delivery apps" label="Count Delivery apps from Cash Recon"
          hint="Adds the venue's delivery income from Cash Recon as a channel: in the actual sales, last year and the calendar. Leave it off if these orders are rung into the till as well, or they count twice.">
          <DeliverySources sources={data.delivery_sources} />
        </SwitchSection>
        <SwitchSection key={'n' + venueId + data.settings.pepper_notes} venueId={venueId} data={data} canManage={canManage} field="pepper_notes"
          title="Pepper's notes" label="Pepper writes notes on each week"
          hint="A few words on the week beside Pepper's proposal, once Pepper proposes figures. The figures never need the notes." />
        {canManage && others.length > 0 && <CopySection venueId={venueId} others={others} />}
      </ReadOnlyFieldset>
    </div>
  )
}

function Section({ title, children, testid }) {
  return (
    <section className="rounded-xl border bg-background" data-testid={testid}>
      <div className="section-head px-4 py-2 rounded-t-xl"><h2 className="text-sm font-semibold">{title}</h2></div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  )
}

/** Save a section: PUT, put the answer in the cache, and refresh what reads the settings. */
function useSaveSettings(venueId) {
  const api = useApi()
  const qc = useQueryClient()
  return async patch => {
    const next = await api.put(`/forecast/venues/${venueId}/settings`, patch)
    qc.setQueryData(['forecast-settings', venueId], old => (old ? { ...old, ...next } : old))
    qc.invalidateQueries({ queryKey: ['forecast-week', venueId] })
    qc.invalidateQueries({ queryKey: ['forecast-sales'] })
    return next
  }
}

function SaveRow({ onSave, dirty, saving, saved, error, testid }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <button type="button" onClick={onSave} disabled={!dirty || saving} data-testid={testid}
        className="h-12 px-5 inline-flex items-center gap-2 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation disabled:opacity-50">
        <Save className="w-4 h-4" /> {saving ? 'Saving...' : 'Save'}
      </button>
      {saved && !dirty && <span className="text-sm text-green-700" role="status">Saved</span>}
      {error && <div className="basis-full"><ErrorNote error={error} /></div>}
    </div>
  )
}

function LevelSection({ venueId, data, canManage }) {
  const [level, setLevel] = useState(data.settings.level)
  const [state, setState] = useState({ saving: false, saved: false, error: null })
  const save = useSaveSettings(venueId)
  const dirty = level !== data.settings.level
  async function onSave() {
    setState({ saving: true, saved: false, error: null })
    try {
      await save({ level })
      setState({ saving: false, saved: true, error: null })
    } catch (e) { setState({ saving: false, saved: false, error: e }) }
  }
  const words = FORECAST_LEVELS.find(l => l.key === level)?.words
  return (
    <Section title="Level" testid="fc-level">
      <Segmented value={level} onChange={v => { setLevel(v); setState(s => ({ ...s, saved: false })) }} testid="fc-level-pick"
        options={FORECAST_LEVELS.map(l => ({ value: l.key, label: l.label }))} className="flex-wrap" />
      <p className="text-xs text-muted-foreground">
        The manager types {words}. A new level applies to weeks with no figures yet: weeks already forecast keep the level they were forecast at.
        {level === 'part' && !data.parts.length && ` Saving it gives the venue ${STARTING_PARTS.map(p => `${p.name} (${p.starts_at} to ${p.ends_at})`).join(' and ')} as parts of the day, to change below.`}
      </p>
      {canManage && <SaveRow onSave={onSave} dirty={dirty} {...state} testid="fc-level-save" />}
    </Section>
  )
}

let newId = 0
const blankPart = () => ({ id: 'new-' + ++newId, name: '', starts_at: '11:00', ends_at: '15:00' })

function PartsSection({ venueId, data, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [list, setList] = useState(data.parts)
  const [dirty, setDirty] = useState(false)
  const [state, setState] = useState({ saving: false, saved: false, error: null, archived: [] })
  useEffect(() => { setList(data.parts); setDirty(false) }, [data.parts])
  const problem = list.length ? partsProblem(list) : null
  const change = next => { setList(next); setDirty(true); setState(s => ({ ...s, saved: false })) }
  const edit = (id, patch) => change(list.map(p => (p.id === id ? { ...p, ...patch } : p)))

  async function onSave() {
    if (problem) return
    setState({ saving: true, saved: false, error: null, archived: [] })
    try {
      const body = { parts: list.map(p => ({ ...(String(p.id).startsWith('new-') ? {} : { id: p.id }), name: p.name.trim(), starts_at: p.starts_at, ends_at: p.ends_at })) }
      const next = await api.put(`/forecast/venues/${venueId}/parts`, body)
      qc.setQueryData(['forecast-settings', venueId], old => (old ? { ...old, parts: next.parts } : old))
      qc.invalidateQueries({ queryKey: ['forecast-week', venueId] })
      setList(next.parts)
      setDirty(false)
      setState({ saving: false, saved: true, error: null, archived: next.archived || [] })
    } catch (e) { setState({ saving: false, saved: false, error: e, archived: [] }) }
  }

  return (
    <Section title="Parts of the day" testid="fc-parts">
      <p className="text-xs text-muted-foreground">
        Used at Per part of the day: each part is forecast on its own, and hours in no part are the Rest of the day.
        Times are on the hour or half hour, and a part may run past midnight. A part that has figures keeps them:
        deleting it, or changing its times, keeps the old part for its figures.
      </p>
      {list.length > 0 ? (
        <SortableRows items={list} locked={!canManage}
          onReorder={ids => change(ids.map(id => list.find(p => p.id === id)))}
          renderItem={p => (
            <div className="flex flex-wrap items-center gap-2 py-0.5" data-testid="fc-part" data-id={p.id}>
              <input value={p.name} onChange={e => edit(p.id, { name: e.target.value })} maxLength={40} placeholder="Name, like Lunch"
                aria-label="Part name" className={cn(inputCls, 'h-12 flex-1 min-w-[8rem]')} data-testid="fc-part-name" />
              <span className="inline-flex items-center gap-1.5">
                <TimeSelect value={p.starts_at} onChange={v => edit(p.id, { starts_at: v })} step={30} label={`${p.name || 'Part'} starts`} className="h-12" />
                <span className="text-sm text-muted-foreground">to</span>
                <TimeSelect value={p.ends_at} onChange={v => edit(p.id, { ends_at: v })} step={30} label={`${p.name || 'Part'} ends`} className="h-12" />
              </span>
              {canManage && (
                <ConfirmDelete big label={`Delete ${p.name || 'this part'}`} onConfirm={() => change(list.filter(x => x.id !== p.id))}
                  message="Gone from the list when you save; its figures stay." />
              )}
            </div>
          )} />
      ) : (
        <p className="text-sm text-muted-foreground">No parts of the day yet: the whole day is one.</p>
      )}
      {canManage && (
        <button type="button" onClick={() => change([...list, blankPart()])} disabled={list.length >= 24} data-testid="fc-part-add"
          className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
          <Plus className="w-4 h-4" /> Add a part
        </button>
      )}
      {problem && dirty && <p className="text-sm text-red-700" data-testid="fc-parts-problem">{problem}</p>}
      {state.archived.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="fc-parts-archived">
          Kept for their figures: {state.archived.join(', ')}. Weeks forecast with them still show them.
        </p>
      )}
      {canManage && <SaveRow onSave={onSave} dirty={dirty && !problem} saving={state.saving} saved={state.saved} error={state.error} testid="fc-parts-save" />}
    </Section>
  )
}

function SwitchSection({ venueId, data, canManage, field, title, label, hint, children }) {
  const [on, setOn] = useState(!!data.settings[field])
  const [state, setState] = useState({ saving: false, saved: false, error: null })
  const save = useSaveSettings(venueId)
  const dirty = on !== !!data.settings[field]
  async function onSave() {
    setState({ saving: true, saved: false, error: null })
    try {
      await save({ [field]: on })
      setState({ saving: false, saved: true, error: null })
    } catch (e) { setState({ saving: false, saved: false, error: e }) }
  }
  return (
    <Section title={title} testid={'fc-' + field}>
      <button type="button" role="switch" aria-checked={on} onClick={() => { setOn(!on); setState(s => ({ ...s, saved: false })) }}
        data-testid={'fc-' + field + '-switch'} className="w-full flex items-start gap-3 text-left min-h-[48px] touch-manipulation">
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-medium">{label}</span>
          <span className="block text-xs text-muted-foreground mt-0.5">{hint}</span>
        </span>
        <span className={cn('relative w-11 h-6 mt-0.5 rounded-full transition-colors shrink-0', on ? 'bg-primary' : 'bg-muted-foreground/30')}>
          <span className={cn('absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all', on ? 'left-[22px]' : 'left-0.5')} />
        </span>
      </button>
      {children}
      {canManage && <SaveRow onSave={onSave} dirty={dirty} {...state} testid={'fc-' + field + '-save'} />}
    </Section>
  )
}

function DeliverySources({ sources = [] }) {
  if (!sources.length) {
    return <p className="text-xs text-muted-foreground">This venue has no delivery income sources in Cash Recon yet.</p>
  }
  return (
    <ul className="rounded-lg border divide-y text-sm" data-testid="fc-delivery-sources">
      {sources.map(s => (
        <li key={s.id} className="px-3 py-2 flex items-baseline justify-between gap-2">
          <span className="min-w-0 truncate">{s.name}</span>
          <span className={cn('text-xs shrink-0', s.counts ? 'text-green-700' : 'text-muted-foreground')}>{s.counts ? 'Counted' : s.why}</span>
        </li>
      ))}
    </ul>
  )
}

function CopySection({ venueId, others }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(false)
  const [state, setState] = useState({ saving: false, done: null, error: null })
  async function copy() {
    setAsking(false)
    setState({ saving: true, done: null, error: null })
    try {
      const r = await api.post(`/forecast/venues/${venueId}/copy-settings`, {})
      qc.invalidateQueries({ queryKey: ['forecast-settings'] })
      qc.invalidateQueries({ queryKey: ['forecast-week'] })
      qc.invalidateQueries({ queryKey: ['forecast-sales'] })
      setState({ saving: false, done: r.venues.length, error: null })
    } catch (e) { setState({ saving: false, done: null, error: e }) }
  }
  return (
    <Section title="Use for every venue" testid="fc-copy">
      <p className="text-xs text-muted-foreground">
        Gives {others.length === 1 ? 'the other venue' : `the other ${others.length} venues`} this venue's saved level, parts of the day,
        Delivery apps and Pepper's notes. A part there that has figures is kept for them.
      </p>
      {asking ? (
        <div className="flex flex-wrap items-center gap-2" role="alert">
          <span className="basis-full text-sm">Replace the forecast settings of {others.map(v => v.name).join(', ')}?</span>
          <button type="button" onClick={copy} data-testid="fc-copy-yes"
            className="h-12 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation">Yes, use these settings</button>
          <button type="button" onClick={() => setAsking(false)}
            className="h-12 px-4 rounded-lg border text-sm touch-manipulation hover:bg-muted">Cancel</button>
        </div>
      ) : (
        <button type="button" onClick={() => setAsking(true)} disabled={state.saving} data-testid="fc-copy-ask"
          className="h-12 px-4 inline-flex items-center gap-2 rounded-lg border text-sm touch-manipulation hover:bg-muted disabled:opacity-50">
          <Copy className="w-4 h-4" /> {state.saving ? 'Copying...' : 'Use for every venue'}
        </button>
      )}
      {state.done != null && <p className="text-sm text-green-700" role="status">Copied to {state.done === 1 ? 'one venue' : state.done + ' venues'}.</p>}
      <ErrorNote error={state.error} />
    </Section>
  )
}
