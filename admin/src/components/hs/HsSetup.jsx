// src/components/hs/HsSetup.jsx
//
// A venue's food safety set-up, shown in H&S settings (HsSettings.jsx): its
// fridges and freezers and when they are read, its hot and cold holding
// stations and when they are read (two lists of check times, kept apart:
// /capture-times and /hold-capture-times), and its cooking checks: the
// sessions of the day and the dishes to tap (the menus, the venue's own list,
// or both, migration 142). The check pages (Food safety, the H&S dashboards'
// widgets) only record; everything they are set up with lives here.
//
// Lists save as they are changed: Add and the pencil open a small window with
// its own Save, dragging reorders straight away, Remove asks first. Where the
// dishes come from is a choice with its own Save.

import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Loader2, Pencil, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { TYPE_LABELS, timeLabel } from '@/components/foodSafety/shared'
import { boxValue, rangeWords } from '@/components/foodSafety/safetyWords'
import {
  Btn, ConfirmDelete, ErrorNote, Field, IconBtn, Modal, NumberBox, Pick, SaveRow, Segmented, SortableRows, inputCls,
} from '@/components/kit'

// The usual safe ranges, as the API's DEFAULT_TEMPS.
const RANGES = {
  fridge:    { target: 5,   min: -2,  max: 8 },
  freezer:   { target: -18, min: -30, max: -15 },
  hot_hold:  { target: 63,  min: 63,  max: 100 },
  cold_hold: { target: 5,   min: -2,  max: 8 },
  other:     { target: null, min: null, max: null },
}

// Every query key that shows food safety setup or readings, refreshed
// after any change here so open check pages pick it up.
const FS_KEYS = [
  'fs-equipment', 'fs-capture-times', 'fs-temp-logs', 'fs-hold-stations',
  'fs-hold-capture-times', 'fs-holds', 'fs-cooking-sessions', 'fs-cooking',
  'fs-cooking-items', 'fs-cooking-settings', 'fs-cooking-own-items',
  'dashboard-hs-status-today', 'dashboard-hs-status-week',
]

export const SETUP_SECTIONS = [
  { key: 'equipment', label: 'Fridges and freezers' },
  { key: 'hold_stations', label: 'Hot and cold holding' },
  { key: 'cooking', label: 'Cooking' },
]
// Every list by its own name, and the section it is in.
const IN_SECTION = { capture_times: 'equipment', hold_capture_times: 'hold_stations', cooking_sessions: 'cooking', cooking_items: 'cooking' }
export const setupSectionFor = key => IN_SECTION[key] ?? key

export function HsSetupSection({ section, venueId, onUnsaved }) {
  if (!venueId) return <p className="text-sm text-muted-foreground py-6">Add a venue first.</p>
  return (
    <div className="space-y-8">
      {section === 'equipment' && <><Places kind="fridge" venueId={venueId} /><CheckTimes kind="fridge" venueId={venueId} /></>}
      {section === 'hold_stations' && <><Places kind="hold" venueId={venueId} /><CheckTimes kind="hold" venueId={venueId} /></>}
      {section === 'cooking' && <><Sessions venueId={venueId} /><Dishes venueId={venueId} onUnsaved={onUnsaved} /></>}
    </div>
  )
}

// ── What every list here does ────────────────────────────────────────────────

/** A venue's list at `path`: its rows, and add, change, remove and order, each saved at once. */
function useList(key, path, venueId) {
  const api = useApi()
  const qc = useQueryClient()
  const [open, setOpen] = useState(null)   // null | 'new' | the row being changed
  const queryKey = [key, venueId]
  const q = useQuery({ queryKey, queryFn: () => api.get(`${path}?venue_id=${venueId}`) })
  const refresh = () => { for (const k of FS_KEYS) qc.invalidateQueries({ queryKey: [k] }) }
  const save = useMutation({
    mutationFn: body => (open === 'new' ? api.post(path, { venue_id: venueId, ...body }) : api.patch(`${path}/${open.id}`, body)),
    onSuccess: () => { refresh(); setOpen(null) },
  })
  const remove = useMutation({ mutationFn: id => api.delete(`${path}/${id}`), onSuccess: refresh })
  const reorder = useMutation({ mutationFn: ids => api.patch(`${path}/reorder`, { ids }), onSettled: refresh })
  return {
    rows: q.data ?? [], q, open, save, remove,
    openOn: row => { save.reset(); setOpen(row) }, close: () => setOpen(null),
    onReorder: ids => {
      qc.setQueryData(queryKey, rows => ids.map(id => rows.find(r => r.id === id)))
      reorder.mutate(ids)
    },
    listError: (q.data ? null : q.error) || remove.error || reorder.error,
  }
}

function ListBlock({ title, hint, add, list, empty, line, sortable = true, removeNote, children }) {
  const row = r => {
    const { name, about } = line(r)
    return (
      <div className="flex flex-wrap items-center gap-x-1">
        <span className="flex-1 min-w-[8rem] py-1.5">
          <span className="block text-sm font-semibold break-words">{name}</span>
          {about && <span className="block text-sm text-muted-foreground break-words">{about}</span>}
        </span>
        <IconBtn icon={Pencil} label={'Change ' + name} onClick={() => list.openOn(r)} />
        <ConfirmDelete label={'Remove ' + name} confirmLabel="Yes, remove" message={removeNote} disabled={list.remove.isPending} onConfirm={() => list.remove.mutate(r.id)} />
      </div>
    )
  }
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-start gap-3">
        <div className="flex-1 min-w-[12rem]">
          <h3 className="text-base font-extrabold">{title}</h3>
          <p className="text-sm text-muted-foreground">{hint}</p>
        </div>
        <Btn onClick={() => list.openOn('new')}><Plus className="w-4 h-4" /> {add}</Btn>
      </div>
      {list.q.isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-4" aria-label="Loading" />
        : list.q.error && !list.q.data ? null
          : !list.rows.length ? <p className="text-sm rounded-xl bg-muted px-4 py-4">{empty}</p>
            : sortable ? <SortableRows items={list.rows} onReorder={list.onReorder} renderItem={row} />
              : <div className="rounded-xl border bg-background divide-y">{list.rows.map(r => <div key={r.id} className="pl-4 pr-2 py-1.5">{row(r)}</div>)}</div>}
      <ErrorNote error={list.listError} />
      {list.open && children}
    </section>
  )
}

/** The small window a row is added or changed in. */
function RowWindow({ title, list, ready, onSave, children }) {
  function submit(e) {
    e?.preventDefault()
    if (ready && !list.save.isPending) onSave()
  }
  return (
    <Modal title={title} onClose={list.close}
      footer={<><Btn kind="main" busy={list.save.isPending} disabled={!ready} onClick={submit}>Save</Btn><Btn onClick={list.close}>Cancel</Btn></>}>
      <form onSubmit={submit} className="space-y-4">
        {children}
        <ErrorNote error={list.save.error} />
        {/* kit-ok: never seen, it lets Enter in a box save as the button does */}
        <input type="submit" hidden />
      </form>
    </Modal>
  )
}

// ── Fridges, freezers and holding stations ───────────────────────────────────

const PLACES = {
  fridge: {
    key: 'fs-equipment', path: '/food-safety/equipment', type: 'equipment_type', types: ['fridge', 'freezer', 'hot_hold', 'cold_hold', 'other'],
    title: 'Fridges and freezers', add: 'Add a fridge or freezer', change: 'Change this fridge or freezer', example: 'e.g. Walk-in fridge',
    hint: 'Each one read every day, with its safe range. Drag them into the order staff walk round.',
    empty: 'None yet. Add each fridge and freezer, and staff can log its temperature.',
  },
  hold: {
    key: 'fs-hold-stations', path: '/food-safety/hold-stations', type: 'hold_type', types: ['hot_hold', 'cold_hold'],
    title: 'Holding stations', add: 'Add a station', change: 'Change this station', example: 'e.g. Bain-marie',
    hint: 'Where food is kept hot or cold for service. Drag them into the order staff walk round.',
    empty: 'None yet. Add each place food waits: a bain-marie, a hot cupboard, a salad bar.',
  },
}

function Places({ kind, venueId }) {
  const p = PLACES[kind]
  const list = useList(p.key, p.path, venueId)
  return (
    <ListBlock title={p.title} hint={p.hint} add={p.add} empty={p.empty} list={list} removeNote="Its readings are kept."
      line={r => ({ name: r.name, about: [TYPE_LABELS[r[p.type]], rangeWords(r.min_temp_c, r.max_temp_c) || 'no safe range set', r.location].filter(Boolean).join(', ') })}>
      <PlaceWindow p={p} list={list} />
    </ListBlock>
  )
}

const num = v => (v === '' ? null : Number(v))

function PlaceWindow({ p, list }) {
  const was = list.open === 'new' ? null : list.open
  const [f, setF] = useState(() => {
    const type = was?.[p.type] ?? p.types[0]
    const range = was ? { target: was.target_temp_c, min: was.min_temp_c, max: was.max_temp_c } : RANGES[type]
    return { name: was?.name ?? '', type, target: boxValue(range.target), min: boxValue(range.min), max: boxValue(range.max), location: was?.location ?? '', notes: was?.notes ?? '' }
  })
  const set = patch => setF(o => ({ ...o, ...patch }))
  const crossed = f.min !== '' && f.max !== '' && Number(f.min) > Number(f.max)
  const box = (key, label) => (
    <Field label={label}>
      <input type="number" step="0.1" value={f[key]} onChange={e => set({ [key]: e.target.value })} className={cn(inputCls, 'tabular-nums')} />
    </Field>
  )
  return (
    <RowWindow title={was ? p.change : p.add} list={list} ready={!!f.name.trim() && !crossed} onSave={() => list.save.mutate({
      name: f.name.trim(), [p.type]: f.type, target_temp_c: num(f.target), min_temp_c: num(f.min), max_temp_c: num(f.max),
      location: f.location.trim() || null, notes: f.notes.trim() || null,
    })}>
      <Field label="Name">
        <input value={f.name} onChange={e => set({ name: e.target.value })} autoFocus={!was} maxLength={200} placeholder={p.example} className={inputCls} />
      </Field>
      <Field label="Kind" hint="Choosing one fills in its usual safe range.">
        <Pick label="Kind" value={f.type} className="w-full" options={p.types.map(value => ({ value, label: TYPE_LABELS[value] }))}
          onChange={type => set({ type, target: boxValue(RANGES[type].target), min: boxValue(RANGES[type].min), max: boxValue(RANGES[type].max) })} />
      </Field>
      <div>
        <div className="grid grid-cols-3 gap-3 items-end">
          {box('min', 'No colder than (°C)')}{box('max', 'No hotter than (°C)')}{box('target', 'Aim for (°C)')}
        </div>
        {crossed ? <p className="text-sm text-red-700 mt-1" role="alert">The first is hotter than the second, so no reading could be in range. Swap them.</p>
          : <p className="text-sm text-muted-foreground mt-1">A reading outside these asks staff what they did about it.</p>}
      </div>
      <Field label="Where it is">
        <input value={f.location} onChange={e => set({ location: e.target.value })} maxLength={200} placeholder="e.g. Kitchen" className={inputCls} />
      </Field>
      <Field label="Notes">
        <textarea value={f.notes} onChange={e => set({ notes: e.target.value })} rows={2} maxLength={2000} className={cn(inputCls, 'h-auto py-2 resize-y')} />
      </Field>
    </RowWindow>
  )
}

// ── Check times ──────────────────────────────────────────────────────────────

const TIMES = {
  fridge: { key: 'fs-capture-times', path: '/food-safety/capture-times', what: 'each fridge and freezer', example: 'e.g. Opening' },
  hold: { key: 'fs-hold-capture-times', path: '/food-safety/hold-capture-times', what: 'each station', example: 'e.g. Lunch' },
}

function CheckTimes({ kind, venueId }) {
  const t = TIMES[kind]
  const list = useList(t.key, t.path, venueId)
  return (
    <ListBlock title="Check times" hint={'When ' + t.what + ' is read, in time order.'} add="Add a check time" list={list} sortable={false}
      empty={'None yet, so ' + t.what + ' is read once a day.'} removeNote="Its readings are kept."
      line={r => ({ name: r.label, about: timeLabel(r.time_of_day) })}>
      <TimeWindow list={list} example={t.example} />
    </ListBlock>
  )
}

function TimeWindow({ list, example }) {
  const was = list.open === 'new' ? null : list.open
  const [label, setLabel] = useState(was?.label ?? '')
  const [time, setTime] = useState(was ? timeLabel(was.time_of_day) : '09:00')
  return (
    <RowWindow title={was ? 'Change this check time' : 'Add a check time'} list={list} ready={!!label.trim() && !!time}
      onSave={() => list.save.mutate({ label: label.trim(), time_of_day: time })}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name">
          <input value={label} onChange={e => setLabel(e.target.value)} autoFocus={!was} maxLength={100} placeholder={example} className={inputCls} />
        </Field>
        <Field label="Time"><input type="time" value={time} onChange={e => setTime(e.target.value)} className={inputCls} /></Field>
      </div>
    </RowWindow>
  )
}

// ── Cooking ──────────────────────────────────────────────────────────────────

function Sessions({ venueId }) {
  const list = useList('fs-cooking-sessions', '/food-safety/cooking-sessions', venueId)
  return (
    <ListBlock title="Cooking sessions" hint="How many times a day cooking is checked, and how many dishes each time. Drag to put them in order." add="Add a session"
      empty="None yet, so no number of dishes is asked for." list={list} removeNote="Its readings are kept."
      line={s => ({ name: s.label, about: [s.time_of_day && 'from ' + timeLabel(s.time_of_day), s.required_items_count + (s.required_items_count === 1 ? ' dish' : ' dishes') + ' to check'].filter(Boolean).join(', ') })}>
      <SessionWindow list={list} />
    </ListBlock>
  )
}

function SessionWindow({ list }) {
  const was = list.open === 'new' ? null : list.open
  const [label, setLabel] = useState(was?.label ?? '')
  const [time, setTime] = useState(timeLabel(was?.time_of_day))
  const [count, setCount] = useState(was?.required_items_count ?? 1)
  return (
    <RowWindow title={was ? 'Change this session' : 'Add a session'} list={list} ready={!!label.trim()}
      onSave={() => list.save.mutate({ label: label.trim(), time_of_day: time || null, required_items_count: Number(count) || 1 })}>
      <Field label="Name">
        <input value={label} onChange={e => setLabel(e.target.value)} autoFocus={!was} maxLength={100} placeholder="e.g. Lunch" className={inputCls} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Starts at" hint="From then, a new check goes into this session. Leave it empty if there is no time.">
          <input type="time" value={time} onChange={e => setTime(e.target.value)} className={inputCls} />
        </Field>
        <Field label="Dishes to check"><NumberBox value={count} onChange={setCount} min={1} max={100} ariaLabel="Dishes to check" /></Field>
      </div>
    </RowWindow>
  )
}

const SOURCES = [
  { value: 'menus', label: 'Our menus', hint: "The dishes on this venue's published menus, a tab for each section." },
  { value: 'own', label: 'Our own list', hint: 'Only the list below, a tab for each group.' },
  { value: 'both', label: 'Both', hint: 'The menus first, then the list below.' },
]

function Dishes({ venueId, onUnsaved }) {
  const api = useApi()
  const qc = useQueryClient()
  const list = useList('fs-cooking-own-items', '/food-safety/cooking-items', venueId)
  const [source, setSource] = useState(null)
  const { data: settings, error } = useQuery({
    queryKey: ['fs-cooking-settings', venueId],
    queryFn: () => api.get(`/food-safety/cooking-settings?venue_id=${venueId}`),
  })
  const saved = settings?.item_source ?? 'menus'
  const value = source ?? saved
  const dirty = source !== null && source !== saved
  useEffect(() => { onUnsaved(dirty); return () => onUnsaved(false) }, [dirty, onUnsaved])
  const save = useMutation({
    mutationFn: () => api.put('/food-safety/cooking-settings', { venue_id: venueId, item_source: value }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['fs-cooking-settings', venueId] })
      qc.invalidateQueries({ queryKey: ['fs-cooking-items', venueId] })
      setSource(null)
    },
  })
  const groups = [...new Set(list.rows.map(r => r.category).filter(Boolean))]
  return (
    <>
      <section className="space-y-3">
        <div>
          <h3 className="text-base font-extrabold">Dishes to tap</h3>
          <p className="text-sm text-muted-foreground">Where the dishes on the Cooking tab come from. Staff can always type one that isn&apos;t there.</p>
        </div>
        <Segmented label="Where the dishes come from" value={value} onChange={setSource} options={SOURCES} />
        <p className="text-sm">{SOURCES.find(s => s.value === value)?.hint}</p>
        <ErrorNote error={settings ? null : error} />
        <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} />
      </section>
      <ListBlock title="Our own list" add="Add a dish" list={list} empty="Nothing on it yet."
        hint={(value === 'menus' ? "It isn't used while the dishes come from the menus. " : '') + 'Dishes in the same group share a tab. Drag to put them in order.'}
        line={r => ({ name: r.name, about: r.category || 'Our items' })} removeNote="Its readings are kept.">
        <DishWindow list={list} groups={groups} />
      </ListBlock>
    </>
  )
}

function DishWindow({ list, groups }) {
  const was = list.open === 'new' ? null : list.open
  const [name, setName] = useState(was?.name ?? '')
  const [category, setCategory] = useState(was?.category ?? '')
  return (
    <RowWindow title={was ? 'Change this dish' : 'Add a dish'} list={list} ready={!!name.trim()}
      onSave={() => list.save.mutate({ name: name.trim(), category: category.trim() || null })}>
      <Field label="Name">
        <input value={name} onChange={e => setName(e.target.value)} autoFocus={!was} maxLength={200} placeholder="e.g. Chicken breast" className={inputCls} />
      </Field>
      <Field label="Group" hint={'Its tab on the Cooking page. With none it goes under "Our items".'}>
        <input value={category} onChange={e => setCategory(e.target.value)} maxLength={100} list="fs-cooking-groups" placeholder="e.g. Meat" className={inputCls} />
        <datalist id="fs-cooking-groups">{groups.map(g => <option key={g} value={g} />)}</datalist>
      </Field>
    </RowWindow>
  )
}
