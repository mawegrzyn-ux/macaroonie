// src/components/pos/KitchenStation.jsx
//
// A station's window, from Kitchen screens (KitchenSection.jsx) and from a box
// of the Kitchen flow designer (KitchenFlow.jsx): what it is (eight kinds,
// shared/pos/kitchen.js STATION_KINDS), its name, then only the settings its
// kind has, in groups by what people in the kitchen notice. What is rarely
// changed is folded. It saves the whole station: PATCH and POST take every
// setting of its kind (the body below), and a Finish together Sleeper's typed
// prep times go with it (KitchenPrepTimes.jsx, the same values as Prep times).

import { useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Trash2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Check, ErrorNote, Field, IconBtn, Modal, Note, NumberBox, Pick, Section, Segmented, inputCls } from '@/components/kit'
import { ColourPicker } from '@/components/ColourPicker'
import { STATION_KINDS, KIND_LABELS, isBumpKind, STATUS_LOOKS, STATUS_ANIMS, RUSH_COUNT_MAX, flowName, EXTRA_MINS_MAX, SLEEP_MINS_MAX } from '@shared/pos/kitchen.js'
import { ColourPick, Fold } from './shared'
import { useKitchenDesigns, printerDesignOf, printAsWords, KIND_STRIP } from './KitchenFlow'
import { SleeperDishes, changedTimes, usePrepTimes } from './KitchenPrepTimes'
import { KIND_DOES, KIND_MORE, count, listWords, offWords } from './kitchenWords'
import { Cards, FindOne } from './flowParts'
import { WindowFoot } from './deviceParts'

const newId = () => Math.random().toString(36).slice(2, 10)

const NAME_FOR = {
  prep: 'e.g. Grill, Fryer, Bar', expo: 'e.g. Pass', runner: 'e.g. Runner', board: 'e.g. ORB 1', balance: 'e.g. Wings',
  sleeper: 'e.g. Delivery wait', setter: 'e.g. Cooking, Bagging', printer: 'e.g. Grill tickets',
}

/** Dishes and options with what each counts (On order counts groups, a Splitter's pieces). */
function MembersEditor({ setup, members, onChange }) {
  const [search, setSearch] = useState('')
  const q = search.trim().toLowerCase()
  const rows = setup.items.filter(i => i.name.toLowerCase().includes(q) && !members.some(m => m.kind === 'dish' && m.id === i.id))
    .slice(0, 6).map(i => ({ key: i.id, name: i.name }))
  const updateMember = (mi, patch) => onChange(members.map((m, i) => (i === mi ? { ...m, ...patch } : m)))
  return (
    <>
      {members.map((m, mi) => (
        <div key={(m.id || m.label) + mi} className="flex items-center gap-2 text-sm" data-testid="count-member">
          <span className="flex-1 min-w-0 break-words">{m.kind === 'option' && 'The option '}<b>{m.label}</b></span>
          <span className="text-muted-foreground">counts</span>
          <NumberBox value={m.qty} min={1} max={100} onChange={v => updateMember(mi, { qty: v || 1 })} ariaLabel={'Count for ' + m.label} className="w-16" />
          <IconBtn icon={X} label={'Remove ' + m.label} onClick={() => onChange(members.filter((_, i) => i !== mi))} />
        </div>
      ))}
      <FindOne value={search} onChange={setSearch} rows={rows} label="Find a dish to add" empty="No dish with that name is left to add."
        onPick={r => { onChange([...members, { kind: 'dish', id: r.key, label: r.name, qty: 1 }]); setSearch('') }} />
      <OptionAdd onAdd={label => onChange([...members, { kind: 'option', label, qty: 1 }])} />
    </>
  )
}

function OptionAdd({ onAdd }) {
  const [text, setText] = useState('')
  const add = () => { if (text.trim()) { onAdd(text.trim()); setText('') } }
  return (
    <div className="flex gap-2">
      <input className={cn(inputCls, 'flex-1 min-w-0')} value={text} maxLength={120} onChange={e => setText(e.target.value)} placeholder="Or type an option, e.g. 10 Wings" aria-label="Option name"
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); add() } }} />
      <Btn onClick={add} disabled={!text.trim()}>Add it</Btn>
    </div>
  )
}

function GroupsEditor({ setup, groups, onChange }) {
  const update = (gi, patch) => onChange(groups.map((g, i) => (i === gi ? { ...g, ...patch } : g)))
  return (
    <div className="space-y-3">
      {groups.map((g, gi) => (
        <div key={g.id} className="rounded-xl bg-muted p-3 space-y-2" data-testid="summary-group">
          <div className="flex items-center gap-2">
            <input className={cn(inputCls, 'flex-1')} value={g.name} maxLength={40} onChange={e => update(gi, { name: e.target.value })} placeholder="e.g. Wings" aria-label="Group name" />
            <IconBtn icon={Trash2} danger label={'Remove ' + (g.name || 'the group')} onClick={() => onChange(groups.filter((_, i) => i !== gi))} />
          </div>
          <MembersEditor setup={setup} members={g.members} onChange={members => update(gi, { members })} />
        </div>
      ))}
      {groups.length < 12 && (
        <Btn onClick={() => onChange([...groups, { id: newId(), name: '', members: [] }])}><Plus className="w-4 h-4" /> Add a group</Btn>
      )}
    </div>
  )
}

/** The stations a Splitter links to in any of this venue's flows (a shared flow's boxes by name). */
function linkedFrom(setup, station) {
  const ids = new Set()
  if (!station) return ids
  const byName = new Map(setup.kds_stations.map(s => [flowName(s.name), s.id]))
  for (const f of setup.kds_flows || []) {
    if (!f.shared) {
      for (const l of f.links || []) if (l.from === station.id) ids.add(l.to)
      continue
    }
    const boxes = Object.fromEntries((f.boxes || []).map(b => [b.id, b]))
    for (const l of f.links || []) {
      if (!l.from || flowName(boxes[l.from]?.name) !== flowName(station.name)) continue
      const to = byName.get(flowName(boxes[l.to]?.name))
      if (to) ids.add(to)
    }
  }
  return ids
}

/** A Splitter's busy order type rule: the type, the count and the station. */
function BusyTypeRule({ setup, station, form, set }) {
  const linked = linkedFrom(setup, station)
  const types = (setup.order_types || []).filter(t => t.is_active !== false || t.id === form.rush_type_id)
  const stations = setup.kds_stations
    .filter(x => isBumpKind(x.kind) && x.id !== station?.id && (x.is_active || x.id === form.rush_station_id))
    .sort((a, b) => Number(linked.has(b.id)) - Number(linked.has(a.id)))
  const type = types.find(t => t.id === form.rush_type_id)?.name || 'those'
  return (
    <div className="space-y-3" data-testid="balance-busy">
      <Segmented value={form.rush_on ? 'on' : 'off'} label="When one order type gets busy"
        options={[{ value: 'off', label: 'Share as usual' }, { value: 'on', label: 'Give it its own station' }]}
        onChange={v => set({ rush_on: v === 'on' })} />
      {form.rush_on && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          From
          <NumberBox value={form.rush_count} min={1} max={RUSH_COUNT_MAX} onChange={v => set({ rush_count: v })} ariaLabel="Waiting orders of that type" className="w-20" />
          waiting
          <Pick value={form.rush_type_id} onChange={v => set({ rush_type_id: v })} label="Order type" data-testid="balance-busy-type">
            <option value="">Pick an order type</option>
            {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
          </Pick>
          orders, send {type} orders to
          <Pick value={form.rush_station_id} onChange={v => set({ rush_station_id: v })} label="Station for those orders" data-testid="balance-busy-station">
            <option value="">Pick a station</option>
            {stations.map(x => <option key={x.id} value={x.id}>{x.name}{linked.has(x.id) ? '' : ' (not linked to it yet)'}</option>)}
          </Pick>
          and every other order to the other stations.
        </div>
      )}
      {form.rush_on && form.rush_station_id && station && !linked.has(form.rush_station_id) && (
        <Note>Link this Splitter to that station in the kitchen flow, or this never happens.</Note>
      )}
    </div>
  )
}

/** What a station becomes when its kind is changed: what it loses. */
function leaves(was, kind) {
  if (!was || was === kind) return null
  if (kind === 'setter') return 'As a Setter it comes off the kitchen screens, and any link into it from a Splitter goes.'
  if (kind === 'balance') return 'As a Splitter it comes off the kitchen screens, its links to order ready boards go, and its other links take every dish.'
  if (kind === 'sleeper') return 'As a Sleeper it comes off the kitchen screens, and any link into it from a Splitter goes.'
  return null
}

export function StationModal({ venueId, setup, station, kind: newKind, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const s = station?.settings || {}
  const startKind = station?.kind || newKind || 'prep'
  const [form, setForm] = useState({
    name: station?.name || '', kind: startKind, colour: station?.colour || null,
    target_mins: s.target_mins ?? 8, late_mins: s.late_mins ?? 12, show_held: s.show_held !== false,
    show_upcoming: s.show_upcoming ?? startKind === 'expo',
    bump_when_checked: !!s.bump_when_checked,
    summary_groups: s.summary_groups || [], pieces: s.pieces || [], is_active: station ? station.is_active : true,
    share: s.split_above != null, split_above: s.split_above ?? 20,
    share_mode: s.share_mode === 'speed' ? 'speed' : 'pieces',
    rush_on: !!s.rush_type_id, rush_type_id: s.rush_type_id || '', rush_count: s.rush_count ?? 5, rush_station_id: s.rush_station_id || '',
    printer_id: s.printer_id || '',
    design_id: s.design_id || '',
    delay_mins: s.delay_mins ?? 5,
    hold_mode: s.hold_mode === 'together' ? 'together' : 'fixed',
    extra_mins: s.extra_mins ?? 0,
    status_look: s.status_look || 'text', status_colour: s.status_colour || '#f59e0b', status_text: s.status_text || '',
    status_anim: s.status_anim || 'none', status_lamp: s.status_lamp || 2,
  })
  const opened = useRef(JSON.stringify(form))
  const [upcomingSet, setUpcomingSet] = useState(!!station)
  const [picking, setPicking] = useState(!station)
  const [asking, setAsking] = useState(false)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  // Prep times typed in a Finish together Sleeper's list ('station|dish': text), saved with the station.
  const [prepEdits, setPrepEdits] = useState({})
  const setKind = k => set({ kind: k, ...(upcomingSet ? {} : { show_upcoming: k === 'expo' }) })
  const { kind } = form
  const board = kind === 'board', balance = kind === 'balance', printerBox = kind === 'printer', sleeper = kind === 'sleeper', setter = kind === 'setter', prepKind = kind === 'prep'
  const together = sleeper && form.hold_mode === 'together'
  const orderLevel = kind === 'expo' || kind === 'runner'
  const done = kind === 'runner' ? 'DONE' : 'READY'
  // A printer box's ticket design: the venue's kitchen design, or one of the company's kitchen designs.
  const kd = useKitchenDesigns(printerBox ? venueId : null)
  // A design no longer in the list (deleted meanwhile) saves as the venue's.
  const designId = kd.ready && !kd.designs.some(d => d.id === form.design_id) ? '' : form.design_id
  const printsIn = printerDesignOf({ design_id: designId }, kd)
  // The busy order type rule needs its type and station before it can be saved.
  const busyUnfinished = balance && form.rush_on && (!form.rush_type_id || !form.rush_station_id)
  // The prep times typed in the Sleeper's list: only what changed, all of it readable.
  const prepData = usePrepTimes(venueId, !!station && together).data
  const prepChanges = together ? changedTimes(prepData, prepEdits) : { times: [], bad: false }
  // A station saved or deleted can change where a design is used: the designs
  // list's printer box lines and its delete confirm (used_at, every venue's
  // boxes, in ['print-designs', any venue]), so that answer is refreshed too.
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
    qc.invalidateQueries({ queryKey: ['print-designs'] })
    // A Sleeper's mode or a prep station's extra time is in the prep times view.
    qc.invalidateQueries({ queryKey: ['prep-times', venueId] })
  }
  const body = () => ({
    name: form.name.trim(), kind: form.kind, colour: form.colour, is_active: form.is_active,
    settings: {
      target_mins: form.target_mins || 8, late_mins: Math.max(form.late_mins || 12, form.target_mins || 8), show_held: form.show_held,
      show_upcoming: !!form.show_upcoming,
      bump_when_checked: orderLevel && form.bump_when_checked,
      summary_groups: form.summary_groups.filter(g => g.name.trim()).map(g => ({ ...g, name: g.name.trim() })),
      pieces: balance ? form.pieces : [],
      split_above: balance && form.share ? (form.split_above ?? 20) : null,
      ...(balance ? {
        share_mode: form.share_mode,
        rush_type_id: form.rush_on ? form.rush_type_id || null : null,
        rush_station_id: form.rush_on ? form.rush_station_id || null : null,
        rush_count: Math.min(RUSH_COUNT_MAX, Math.max(1, form.rush_count || 5)),
      } : {}),
      ...(printerBox ? { printer_id: form.printer_id || null, design_id: designId || null } : {}),
      ...(sleeper ? { delay_mins: Math.min(SLEEP_MINS_MAX, Math.max(1, form.delay_mins || 5)), hold_mode: form.hold_mode } : {}),
      ...(prepKind ? { extra_mins: Math.min(EXTRA_MINS_MAX, Math.max(0, form.extra_mins || 0)) } : {}),
      ...(setter ? {
        status_look: form.status_look, status_colour: form.status_colour, status_text: form.status_text.trim(),
        status_anim: form.status_anim, status_lamp: form.status_lamp,
      } : {}),
    },
  })
  const save = useMutation({
    mutationFn: async () => {
      const saved = station ? await api.patch(`/pos/kds-stations/${station.id}`, body()) : await api.post(`/pos/venues/${venueId}/kds-stations`, body())
      // The prep times typed in the Sleeper's list, the same values as Prep times.
      if (prepChanges.times.length) await api.put(`/pos/venues/${venueId}/prep-times`, { times: prepChanges.times })
      return saved
    },
    onSuccess: () => { refresh(); onClose() },
  })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/kds-stations/${station.id}`), onSuccess: () => { refresh(); onClose() } })
  const what = KIND_LABELS[kind]
  const missing = !form.name.trim() ? 'Give it a name first.'
    : busyUnfinished ? 'Pick the order type that gets busy, and its station.'
      : prepChanges.bad ? 'One of the prep times can\'t be read: type it as 4:30, or in minutes.' : null
  const lost = leaves(station?.kind, kind)
  return (
    <Modal title={station ? station.name : 'Add a station'} onClose={onClose} testid="station-window"
      dirty={JSON.stringify(form) !== opened.current || prepChanges.times.length > 0 || prepChanges.bad}
      footer={(
        <WindowFoot label={station ? 'Save changes' : 'Add the station'} onSave={() => save.mutate()} busy={save.isPending} disabled={!!missing || remove.isPending} testid="station-save"
          onCancel={onClose} error={save.error} why={missing} />
      )}>
      {picking ? (
        <Field group label="What is it?">
          <Cards value={kind} onChange={k => { setKind(k); if (station) setPicking(false) }} label="What is it?" testid="station-kinds"
            options={STATION_KINDS.map(k => ({ value: k, label: KIND_LABELS[k], hint: KIND_DOES[k], colour: KIND_STRIP[k], testid: 'station-kind-' + k }))} />
        </Field>
      ) : (
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-muted px-4 py-2" data-testid="station-kind">
          <p className="flex-1 min-w-[12rem] text-sm"><b>{what}.</b> {KIND_DOES[kind]}</p>
          <Btn onClick={() => setPicking(true)}>Make it something else</Btn>
        </div>
      )}
      {lost && <Note>{lost}</Note>}

      <Field label={setter ? 'The status' : 'Name'} hint={board ? 'Signage screens find a board by its name, so call it the same at every venue.'
        : setter ? 'What guests read. Each Setter at a venue needs its own, called the same at every venue.' : undefined}>
        <input className={inputCls} value={form.name} maxLength={40} onChange={e => set({ name: e.target.value })} placeholder={NAME_FOR[kind]} data-testid="station-name" />
      </Field>
      <p className="text-sm text-muted-foreground" data-testid="station-more">{KIND_MORE[kind]}</p>

      {balance && (
        <Section title="How it shares">
          <div data-testid="balance-mode">
            <Cards value={form.share_mode} onChange={v => set({ share_mode: v })} label="How it shares" options={[
              { value: 'pieces', label: 'By what is left to cook', hint: 'Each ticket goes to the station with the fewest pieces to cook. They take turns when they are level.' },
              { value: 'speed', label: 'By how fast they are', hint: 'Each ticket goes where it should be done soonest. A station falling behind gets fewer until it catches up.' },
            ]} />
          </div>
          <Field group label="What each dish counts as" hint={form.pieces.length ? 'Any other dish counts as its quantity.' : 'So a big dish weighs more than a small one: the 8pc Wings dish counts 8. With nothing here, a dish counts as its quantity.'}>
            <div className="space-y-2" data-testid="balance-pieces"><MembersEditor setup={setup} members={form.pieces} onChange={pieces => set({ pieces })} /></div>
          </Field>
          <Field group label="A big ticket" hint={form.share
            ? 'Its dishes are dealt out, biggest first, to whichever station has the fewest pieces. One line of a ticket is never split.'
            : 'The whole ticket goes to one station, however big it is.'}>
            <div className="space-y-3" data-testid="balance-big">
              <Segmented value={form.share ? 'share' : 'keep'} label="A big ticket"
                options={[{ value: 'keep', label: 'Stays on one station' }, { value: 'share', label: 'Is shared out' }]}
                onChange={v => set({ share: v === 'share' })} />
              {form.share && (
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  Share a ticket out when it has more than
                  <NumberBox value={form.split_above} min={0} max={999} onChange={v => set({ split_above: v })} ariaLabel="Share a ticket with more than this many pieces" className="w-20" />
                  pieces.
                </div>
              )}
            </div>
          </Field>
          <Field group label="When one order type gets busy" hint={form.rush_on
            ? 'Waiting means it has dishes still to cook at the stations this shares between. The new order counts too.'
            : 'Every order type is shared the same way.'}>
            <BusyTypeRule setup={setup} station={station} form={form} set={set} />
          </Field>
        </Section>
      )}

      {printerBox && (
        <Section title="What it prints">
          <Field label="Printer" hint="Printers are added on the Printers page.">
            <Pick className="w-full" value={form.printer_id} onChange={v => set({ printer_id: v })} data-testid="station-printer">
              <option value="">Pick a printer</option>
              {setup.printers.filter(p => p.is_active && !(p.connection === 'device' && setup.devices.find(d => d.id === p.device_id)?.kind === 'kiosk')).map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Pick>
          </Field>
          {!form.printer_id && <Note>Until a printer is picked, nothing prints here.</Note>}
          <Field label="Ticket design" hint="Kitchen ticket designs are made in the Receipt & ticket designer.">
            <Pick className="w-full" value={designId} onChange={v => set({ design_id: v })} data-testid="station-design">
              <option value="">The venue&apos;s kitchen design ({kd.venueDesign?.name || 'the built-in layout'})</option>
              {kd.designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </Pick>
          </Field>
          <p className="text-sm text-muted-foreground" data-testid="station-design-note">
            {kd.ready ? 'Prints ' + printAsWords(printsIn.design?.layout) + '.' : 'Loading the designs…'}
          </p>
          <ErrorNote error={kd.error} />
        </Section>
      )}

      {sleeper && (
        <Section title="How long it holds a dish">
          <div data-testid="station-hold-mode">
            <Cards value={form.hold_mode} onChange={v => set({ hold_mode: v })} label="How long it holds a dish" options={[
              { value: 'fixed', label: 'The same time every time', hint: 'For orders to start later: delivery waits 10 minutes before the grill starts.' },
              { value: 'together', label: 'So they finish together', hint: 'The slowest dish starts at once, and quicker ones start later, by their prep times.' },
            ]} />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {together ? 'Never hold a dish for more than' : 'Hold each dish for'}
            <NumberBox value={form.delay_mins} min={1} max={SLEEP_MINS_MAX} onChange={v => set({ delay_mins: v })} ariaLabel={together ? 'Hold at most minutes' : 'Hold dishes for minutes'} className="w-20" />
            minutes{together ? ', whatever the prep times say.' : ' from when it gets here.'}
          </div>
          {together
            ? <p className="text-sm text-muted-foreground">A dish with no prep time isn&apos;t held. A rush sends everything on at once, and a dish sent later finishes with what is still cooking if it can.</p>
            : <p className="text-sm text-muted-foreground">For two waits, say 10 and 20 minutes, add two Sleepers.</p>}
        </Section>
      )}
      {together && (
        <Section title="The dishes it holds">
          <SleeperDishes venueId={venueId} station={station} capMins={form.delay_mins}
            edits={prepEdits} onEdit={(k, text) => setPrepEdits(e => ({ ...e, [k]: text }))} />
          {prepChanges.bad && <p className="text-sm text-red-700">Type a time as 4:30, or in minutes (4.5), up to 240 minutes.</p>}
        </Section>
      )}

      {setter && (
        <Section title="How guests see it" hint="On the order ready boards. A signage screen can change this for each status.">
          <div className="space-y-3" data-testid="setter-look">
            <Field group label="Shown as">
              <Segmented value={form.status_look} label="Shown as" options={STATUS_LOOKS.map(x => ({ value: x.key, label: x.label }))} onChange={v => set({ status_look: v })} />
            </Field>
            <ColourPicker label="Colour" value={form.status_colour} onChange={v => set({ status_colour: v || '#f59e0b' })} size="touch" testId="setter-colour" />
            {(form.status_look === 'text' || form.status_look === 'flag') && (
              <Field label="Other words to show" hint="Leave it empty to show the status itself.">
                <input className={inputCls} value={form.status_text} maxLength={40} placeholder={form.name || 'The status'}
                  onChange={e => set({ status_text: e.target.value })} data-testid="setter-text" />
              </Field>
            )}
            {form.status_look === 'light' && (
              <Field group label="Which light is lit">
                <Segmented value={form.status_lamp} label="Which light is lit" options={[{ value: 1, label: 'Top' }, { value: 2, label: 'Middle' }, { value: 3, label: 'Bottom' }]}
                  onChange={v => set({ status_lamp: v })} />
              </Field>
            )}
            <Field group label="Does it move">
              <Segmented value={form.status_anim} label="Does it move" options={STATUS_ANIMS.map(x => ({ value: x.key, label: x.label }))} onChange={v => set({ status_anim: v })} />
            </Field>
          </div>
        </Section>
      )}

      {isBumpKind(kind) && (
        <>
          <Section title="When a ticket is late">
            <div className="flex flex-wrap items-center gap-2 text-sm">
              Turn a ticket amber after
              <NumberBox value={form.target_mins} min={1} max={120} onChange={v => set({ target_mins: v })} ariaLabel="Amber after minutes" className="w-16" />
              minutes and red after
              <NumberBox value={form.late_mins} min={1} max={240} onChange={v => set({ late_mins: v })} ariaLabel="Red after minutes" className="w-16" />
              minutes.
            </div>
            <p className="text-sm text-muted-foreground">Reports count a ticket as on time up to the amber time.</p>
            {form.late_mins != null && form.target_mins != null && form.late_mins < form.target_mins && (
              <Note>Red comes after amber: it will be saved as {form.target_mins} minutes.</Note>
            )}
          </Section>
          <Section title="What its screen shows">
            <div>
              <Check label="Dishes on hold" hint="Dishes waiting for their course show in grey at the bottom of the ticket." checked={form.show_held} onChange={v => set({ show_held: v })} />
              <Check label="Orders on their way here"
                hint={orderLevel
                  ? 'A ticket comes up as soon as the order is sent, and says where each dish is now.'
                  : 'Dishes still at an earlier station show in grey, so the cook can get ready. They can be tapped done once they arrive.'}
                checked={form.show_upcoming} onChange={v => { setUpcomingSet(true); set({ show_upcoming: v }) }} />
            </div>
          </Section>
          {orderLevel && (
            <Section title="Ticking off dishes" hint="Tapping a dish ticks it off as it is checked or packed.">
              <div data-testid="station-tick-mode">
                <Cards value={form.bump_when_checked ? 'bump' : 'keep'} label="Ticking off dishes" onChange={v => set({ bump_when_checked: v === 'bump' })} options={[
                  { value: 'keep', label: 'The ticket waits for ' + done, hint: 'With every dish ticked it shows CHECKED and stays until ' + done + ' is tapped.' },
                  { value: 'bump', label: 'The last tick finishes it', hint: kind === 'runner' ? 'It hands the order over, as DONE does.' : 'It marks the order ready, as READY does.' },
                ]} />
              </div>
            </Section>
          )}
          <Fold id="station-groups" title="Count dishes together" says={form.summary_groups.length ? 'Counts ' + listWords(form.summary_groups.map(g => g.name || 'a group with no name')) + '.' : 'Each dish is counted on its own.'} testid="station-groups">
            <p className="text-sm text-muted-foreground">For the On order counts and the SUM panel. A group called Wings can count the 8pc Wings dish as 8 and the 6 Wings option as 6.</p>
            <GroupsEditor setup={setup} groups={form.summary_groups} onChange={g => set({ summary_groups: g })} />
          </Fold>
        </>
      )}
      {prepKind && (
        <Fold id="station-extra" title="Extra time" says={form.extra_mins ? count(form.extra_mins, 'minute') + ' on top of every prep time here.' : 'None on top of the prep times.'} testid="station-extra">
          <div className="flex flex-wrap items-center gap-2 text-sm">
            Add
            <NumberBox value={form.extra_mins} min={0} max={EXTRA_MINS_MAX} onChange={v => set({ extra_mins: v ?? 0 })} ariaLabel="Extra minutes for every dish here" className="w-20" />
            minutes to every prep time here.
          </div>
          <p className="text-sm text-muted-foreground">Only used when a Sleeper makes dishes finish together, for a station that needs longer than its times say.</p>
        </Fold>
      )}
      <Fold id="station-colour" title="Colour" says={form.colour ? 'Its own colour in the list and on the kitchen flow.' : 'The usual colour for its kind.'} testid="station-colour">
        <ColourPick value={form.colour} onChange={v => set({ colour: v })} />
      </Fold>
      {station && (
        <Check label="In use" hint={'Switched off, ' + offWords(form.kind) + '.' + (isBumpKind(form.kind) ? (form.kind === 'prep' ? ' Their tickets say it is off.' : '') + ' They go on to the next station. With none after it, and no other link that takes them, they show on no screen.' : '')} checked={form.is_active} onChange={v => set({ is_active: v })} testid="station-active" />
      )}
      {station && (asking
        ? (
          <Ask title={'Delete ' + station.name + '?'} testid="station-delete-ask" busy={remove.isPending} error={remove.error}
            text={station.name + ' comes off its screens and out of every kitchen flow at this venue, the one in use too. To close it for a while, switch In use off instead.'}
            yes="Yes, delete it" no="Keep it" onYes={() => remove.mutate()} onNo={() => { remove.reset(); setAsking(false) }} />
        )
        : <Btn className="text-red-700" disabled={save.isPending} onClick={() => setAsking(true)} data-testid="station-delete">Delete the station</Btn>)}
    </Modal>
  )
}
