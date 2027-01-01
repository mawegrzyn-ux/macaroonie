// src/components/pos/KitchenSection.jsx
//
// Store tech > Kitchen screens (/pos/kitchen, docs/POS.md section 9), a tab
// for each part (?part= in the address):
//   screens    the tablets and TVs in the kitchen: is each working, what it
//              shows, its settings, linking; and the live view and the test
//              kitchen (pos/src/kitchen/Live.jsx, Bench.jsx)
//   stations   prep stations (Grill, Fryer, Bar ...) make dishes; the expo
//              (the pass) checks whole orders; runners take them out; order
//              ready boards show the numbers; Splitters, Sleepers, Setters and
//              printers work by themselves (the window: KitchenStation.jsx)
//   prep       how long each dish takes at each prep station (migration 323,
//              KitchenPrepTimes.jsx), for a Sleeper set to finish together
//   designs    how tickets look (migration 355, KitchenDesigns.jsx): the
//              group's designs, each opened in pages/KitchenDesigner.jsx; a
//              screen may pick its own (ScreenModal)
//   online     online orders into the kitchen when accepted, ready when
//              finished; GloriaFood's too when the venue is linked (178)
// The kitchen flows have their own page (/pos/kitchen-flow, migration 241):
// KitchenFlowSection at the end of this file draws KitchenFlow.jsx.
// The words are kitchenWords.js.

import { useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, CookingPot, MonitorPlay, Radio, Route } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import {
  Btn, Check, Chip, EmptyPage, ErrorNote, Field, Modal, NumberBox, PageLink, Pick, SaveRow, Section, Segmented, SortableRows, Tabs, ViewOnly, inputCls,
} from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { KIND_LABELS, isBumpKind } from '@shared/pos/kitchen.js'
import { TYPE_LABELS as GF_TYPE_LABELS } from '@shared/gloriafood.js'
import KitchenFlow, { useKitchenDesigns, printAsWords, KIND_STRIP } from './KitchenFlow'
import ScreenDesignsCard, { useScreenDesigns } from './KitchenDesigns'
import { PrepTimesCard } from './KitchenPrepTimes'
import { StationModal } from './KitchenStation'
import { DeviceRow, InstallerLine, ShownCodeField, LinkDeviceModal, LinkDeviceButton, TakeOff, linkShownCode, codeReady, ReusePick, defaultReuse, reuseLabel, RemovedDevices, deviceUrl, LinkLater, WaitingAdded, addWaiting } from './TillsSection'
import { WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { deviceNow, laterWords } from '@shared/deviceWords.js'
import { Fold, Picks, useDraft } from './shared'
import { changedOnly } from './tillWords'
import { TechPage } from './TechPage'
import { kitchenSentence, screenLine, stationLine } from './kitchenWords'

const VIEWS = [
  { value: 'tickets', label: 'Tickets' },
  { value: 'on_order', label: 'On order counts' },
]
const TICKET_TITLES = [
  { value: 'auto', label: 'Table or name' },
  { value: 'number', label: 'Order number' },
  { value: 'tent', label: 'Tent' },
  { value: 'table', label: 'Table' },
  { value: 'name', label: 'Name' },
]
const TEXT_SIZES = [
  { value: 'normal', label: 'Normal' },
  { value: 'large', label: 'Large' },
  { value: 'xl', label: 'Extra large' },
]
const labelOf = (list, v) => list.find(x => x.value === v)?.label || list[0].label

// ── Kitchen screens (devices) ────────────────────────────────────

function ScreenModal({ venueId, setup, device, now, onReplace, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const qc = useQueryClient()
  const s = device?.settings || {}
  const [code, setCode] = useState('')
  const [later, setLater] = useState(false) // added now, its code typed another day
  const [reusePick, setReuseId] = useState(() => device ? null : defaultReuse(setup, 'kds'))
  const reuseId = later ? null : reusePick
  const [form, setForm] = useState({
    name: device?.name || '',
    station_ids: s.station_ids || [],
    view: s.view || 'tickets',
    columns: s.columns ?? null,
    text_size: s.text_size || 'normal',
    sound: s.sound !== false,
    can_switch_flow: s.can_switch_flow !== false,
    ticket_main: s.ticket_main || 'auto',
    kds_design_id: s.kds_design_id || '',
  })
  const opened = useRef(JSON.stringify(form))
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const stations = setup.kds_stations.filter(x => x.is_active && isBumpKind(x.kind))
  // The screen's design (K3): the group's default unless it picks another. A
  // pick of a design that has gone shows (and draws) the default.
  const { data: looks } = useScreenDesigns()
  const designs = looks?.designs || []
  const defaultDesign = designs.find(d => d.is_default)
  const designPick = !looks || designs.some(d => d.id === form.kds_design_id) ? form.kds_design_id : ''
  // Every setting the modal edits, sent whole: PATCH replaces the screen's settings.
  const body = () => ({
    name: form.name.trim(),
    settings: {
      station_ids: form.station_ids, view: form.view, columns: form.columns || undefined, text_size: form.text_size, sound: form.sound,
      can_switch_flow: form.can_switch_flow, ticket_main: form.ticket_main, kds_design_id: designPick || null,
    },
  })
  // The Screen designs card and the designer read each design's Used on from
  // ['kds-designs']: a pick, a new screen or a removed one changes those counts.
  const changed = useSetupChanged(venueId)
  const refresh = () => {
    changed()
    qc.invalidateQueries({ queryKey: ['kds-designs'] })
  }
  const save = useMutation({
    mutationFn: () => device
      ? api.patch(`/pos/devices/${device.id}`, body())
      : later
        ? addWaiting(api, venueId, 'kds', body())
        : linkShownCode(api, venueId, 'kds', code, reuseId ? { device_id: reuseId } : body()),
    onSuccess: () => { refresh(); if (!later) onClose() },
  })
  const toggle = id => set({ station_ids: form.station_ids.includes(id) ? form.station_ids.filter(x => x !== id) : [...form.station_ids, id] })
  const missing = !device && !later && !codeReady(code) ? 'Type the code the screen shows.' : !reuseId && !form.name.trim() ? 'Give it a name first.' : null
  const dirty = !!code || JSON.stringify(form) !== opened.current
  const go = () => { if (!missing && !save.isPending) save.mutate() }
  const st = device && deviceNow(device, now)
  if (later && save.isSuccess) {
    return <WaitingAdded device={save.data.device} onClose={onClose} onAnother={() => { save.reset(); set({ name: '' }) }} />
  }

  const tickets = (
    <>
      <Field label="Design" hint={designs.length ? 'Its colours, what each ticket shows and what stands out. Designs are on the Designs tab.' : 'No designs made yet, so every screen has the standard look. Make one on the Designs tab.'}>
        <Pick className="w-full" value={designPick} onChange={v => set({ kds_design_id: v })} data-testid="screen-design">
          <option value="">{defaultDesign ? 'The group\'s default (' + defaultDesign.name + ')' : 'The standard look'}</option>
          {designs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </Pick>
      </Field>
      <Field group label="Size of the words"><Segmented value={form.text_size} options={TEXT_SIZES} onChange={v => set({ text_size: v })} label="Size of the words" /></Field>
      <Field group label="Big at the top of each ticket" hint={form.ticket_main === 'auto'
        ? 'The table, or the name typed on the till or kiosk, with the order number beside it.'
        : 'An order without one shows its table or name instead. The rest stays beside it, smaller.'}>
        <Segmented value={form.ticket_main} options={TICKET_TITLES} onChange={v => set({ ticket_main: v })} label="Big at the top of each ticket" />
      </Field>
      <Field label="Tickets side by side" hint="Leave it empty to fit as many as there is room for.">
        <NumberBox value={form.columns} min={3} max={10} onChange={v => set({ columns: v })} ariaLabel="Tickets across" placeholder="Auto" />
      </Field>
    </>
  )
  const staff = (
    <div>
      <Check label="Beep when a new order comes in" checked={form.sound} onChange={v => set({ sound: v })} />
      <Check label="Staff can switch the kitchen flow here"
        hint={(setup.kds_flows || []).length > 1
          ? 'The flow button at the top right of the screen changes it for the whole kitchen.'
          : 'Once there is more than one kitchen flow, a button at the top right of the screen changes it for the whole kitchen.'}
        checked={form.can_switch_flow} onChange={v => set({ can_switch_flow: v })} />
    </div>
  )
  return (
    <Modal title={device ? device.name : 'Add a kitchen screen' + atVenue} onClose={onClose} testid={later ? 'device-later-window' : 'screen-window'} dirty={dirty}
      footer={<WindowFoot label={device ? 'Save changes' : reuseId ? reuseLabel(setup, reuseId) : 'Add the screen'} onSave={go} busy={save.isPending} disabled={!!missing}
        onCancel={later ? () => { save.reset(); setLater(false) } : onClose} cancel={later ? 'Back' : 'Cancel'} error={save.error} why={missing} testid={later ? 'device-later-save' : 'device-save'} />}>
      {later && <p className="text-sm">{laterWords('kds').waits}</p>}
      {!device && !later && <>
        <ShownCodeField setup={setup} kind="kds" value={code} onChange={setCode} onEnter={go} autoFocus />
        <LinkLater kind="kds" onClick={() => { save.reset(); setLater(true) }} />
        <ReusePick setup={setup} kind="kds" value={reuseId} onChange={setReuseId} />
      </>}
      {!reuseId && <>
        <Field label="Name" hint="Say where it is or what it is for.">
          <input className={inputCls} value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="e.g. Grill screen" />
        </Field>
        <Field group label="Stations it shows" hint={!stations.length ? undefined : form.station_ids.length > 1 ? 'It opens on the first, and staff can switch between them.' : form.station_ids.length ? undefined : 'None picked, so staff can switch between all of them.'}>
          {stations.length
            ? <Picks label="Stations" value={form.station_ids} onToggle={toggle} options={stations.map(x => ({ value: x.id, label: x.name, hint: x.kind === 'expo' && !/pass|expo/i.test(x.name) ? 'the pass' : x.kind === 'runner' && !/runner/i.test(x.name) ? 'runner' : undefined }))} />
            : <p className="text-sm text-muted-foreground">There are no stations yet. Add one on the Stations tab first.</p>}
        </Field>
        <Field group label="Opens on"><Segmented value={form.view} options={VIEWS} onChange={v => set({ view: v })} label="Opens on" /></Field>
        {device ? (
          <>
            <Section title="How its tickets look">{tickets}</Section>
            <Section title="What it does">{staff}</Section>
            <Section title="The tablet or TV it is on">
              <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
              <div className="flex flex-wrap gap-2">
                <LinkDeviceButton device={device} onClick={onReplace} disabled={dirty} />
                <TakeOff venueId={venueId} device={device} disabled={dirty} onGone={() => { refresh(); onClose() }} text="Orders stop showing on it." />
              </div>
              {dirty && <p className="text-sm text-muted-foreground">Save your changes first to replace the device or take it off.</p>}
            </Section>
          </>
        ) : (
          <Fold id="screen-more" title="More settings" says={labelOf(TEXT_SIZES, form.text_size) + ' words, beeps for new orders. You can change these later.'} testid="screen-more">{tickets}{staff}</Fold>
        )}
      </>}
    </Modal>
  )
}

function ScreensTab({ venueId, setup, now, canManage, onAdd, onStations }) {
  const [open, setOpen] = useState(null) // { settings: id } | { replace: id }
  const { data: looks } = useScreenDesigns()
  const at = id => setup.devices.find(d => d.id === id)
  const screens = setup.devices.filter(d => d.kind === 'kds' && !d.revoked_at)
  const removed = setup.devices.filter(d => d.kind === 'kds' && d.revoked_at)
  const stations = setup.kds_stations.filter(x => isBumpKind(x.kind))
  const flow = (setup.kds_flows || []).find(f => f.id === setup.kds_active_flow_id) || (setup.kds_flows || [])[0]
  return (
    <>
      {!stations.length && (
        <EmptyPage icon={CookingPot} title="Start with your stations" testid="kitchen-empty"
          text="A station is a place dishes go: Grill, Fryer, the pass. Add them first, then link a screen for each.">
          {canManage && <Btn kind="main" onClick={onStations}><Plus className="w-4 h-4" /> Add a station</Btn>}
        </EmptyPage>
      )}
      {/* A screen still linked is always here, also with every station gone: this is where it is taken off. */}
      {!screens.length ? stations.length > 0 && (
        <EmptyPage icon={CookingPot} title="No kitchen screens yet" testid="kitchen-empty"
          text="A kitchen screen is an Android tablet or a TV that shows orders as they come in, in place of paper tickets.">
          {canManage && <Btn kind="main" onClick={onAdd}><Plus className="w-4 h-4" /> Add a kitchen screen</Btn>}
        </EmptyPage>
      ) : (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {screens.map(d => (
            <DeviceRow key={d.id} device={d} now={now} testid="kds-screen-row" lines={[screenLine(d, setup.kds_stations, looks?.designs)]}>
              {canManage && !d.in_picture && deviceNow(d, now).tone !== 'done' && <LinkDeviceButton device={d} onClick={() => setOpen({ replace: d.id })} />}
              {canManage && <Btn onClick={() => setOpen({ settings: d.id })} title={'Settings for ' + d.name} data-testid="kds-screen-settings">Settings</Btn>}
            </DeviceRow>
          ))}
        </div>
      )}
      {canManage && <RemovedDevices devices={removed} onBringBack={d => setOpen({ replace: d.id })} />}
      {stations.length > 0 && (
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Kitchen screens open at <span className="font-medium text-foreground break-all" data-testid="kds-address">{String(deviceUrl(setup, 'kds') || '').replace(/^https?:\/\//, '')}</span> in Chrome.</p>
          <InstallerLine setup={setup} />
        </div>
      )}
      <Section title="See the kitchen from here" hint="Every kitchen screen at this venue side by side, in a new window.">
        <div className="divide-y rounded-xl border bg-background">
          <KitchenPageRow venueId={venueId} path="kitchen-live" title="The real orders, live" label="Open the live view" icon={Radio} testid="kitchen-live-open" noteId="kitchen-live-note"
            note={(canManage
              ? 'It only watches. To tap dishes done from there, switch on Allow bumping: it asks first, and is off again each time the page opens. Anyone you give the link to can switch it on too.'
              : 'It only watches: tapping dishes done from there needs Store tech manage.') + ' The link works for 12 hours.'} />
          <KitchenPageRow venueId={venueId} path="kitchen-test" title="Pretend orders, to try things" label="Open the test kitchen" icon={MonitorPlay} testid="kitchen-test-open"
            note="Send test orders and watch where each dish goes. The real kitchen screens, the till and the reports never see them." />
        </div>
      </Section>
      <PageLink to="/pos/kitchen-flow" icon={Route} title="Kitchen flow designer" label="Open" testId="kitchen-flow-link">
        Where each dish goes, from the order to the pass.{flow ? ' Dishes follow ' + flow.name + ' now.' : ''}
      </PageLink>
      {at(open?.settings) && <ScreenModal key={open.settings} venueId={venueId} setup={setup} device={at(open.settings)} now={now} onReplace={() => setOpen({ replace: open.settings })} onClose={() => setOpen(null)} />}
      {at(open?.replace) && <LinkDeviceModal venueId={venueId} setup={setup} device={at(open.replace)} onClose={() => setOpen(null)} />}
    </>
  )
}

// ── Stations ─────────────────────────────────────────────────────

function StationsTab({ venueId, setup, canManage, onEdit }) {
  const api = useApi()
  const qc = useQueryClient()
  const reorder = useMutation({
    mutationFn: ids => api.put(`/pos/venues/${venueId}/kds-stations/order`, { ids }),
    // After a refusal too: the list goes back to the order that is kept.
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
      // The Prep times tab lists the prep stations in this order.
      qc.invalidateQueries({ queryKey: ['prep-times', venueId] })
    },
  })
  // Printer boxes with a ticket design of their own show its name.
  const kd = useKitchenDesigns(setup.kds_stations.some(st => st.kind === 'printer' && st.settings?.design_id) ? venueId : null)
  const line = st => {
    const design = st.kind === 'printer' && kd.ready ? kd.designs.find(x => x.id === st.settings.design_id) : null
    return stationLine(st, setup, {
      printer: setup.printers.find(p => p.id === st.settings.printer_id)?.name,
      design: design && { name: design.name, prints: printAsWords(design.layout) },
    })
  }
  if (!setup.kds_stations.length) {
    return (
      <EmptyPage icon={CookingPot} title="No stations yet" testid="stations-empty"
        text="A station is a place dishes go: Grill, Fryer, Bar, the pass. Kitchen screens start working once there is one.">
        {canManage && <Btn kind="main" onClick={() => onEdit({ kind: 'prep' })}><Plus className="w-4 h-4" /> Add a station</Btn>}
      </EmptyPage>
    )
  }
  return (
    <>
      <p className="text-sm text-muted-foreground">
        The tabs on a kitchen screen are in this order{canManage ? ': drag to change it' : ''}. {!setup.kds_stations.some(st => st.kind === 'expo' && st.is_active) && 'With no expo, an order is ready once its last station has tapped it done.'}
      </p>
      <SortableRows items={setup.kds_stations} locked={!canManage} onReorder={ids => reorder.mutate(ids)}
        renderItem={st => (
          <div className="flex items-center gap-3 py-1" data-testid="kds-station-row">
            <span className="w-1.5 self-stretch rounded-full shrink-0" style={{ background: st.colour || KIND_STRIP[st.kind] }} />
            <div className="flex-1 min-w-0">
              <p className="flex flex-wrap items-center gap-2">
                <span className="text-base font-semibold">{st.name}</span>
                <Chip>{KIND_LABELS[st.kind]}</Chip>
                {!st.is_active && <Chip tone="due">Not in use</Chip>}
              </p>
              <p className="text-sm text-muted-foreground">{line(st)}</p>
            </div>
            {canManage && <Btn onClick={() => onEdit(st)} title={'Settings for ' + st.name} data-testid="kds-station-settings">Settings</Btn>}
          </div>
        )} />
      <ErrorNote error={reorder.error} />
      <PageLink to="/pos/kitchen-flow" icon={Route} title="Where dishes go between them" label="Open the flow designer">
        The Kitchen flow designer draws the way from one station to the next.
      </PageLink>
    </>
  )
}

// ── Online orders ────────────────────────────────────────────────

// GloriaFood order types (shared/gloriafood.js), in the order they're listed.
const GF_TYPES = Object.entries(GF_TYPE_LABELS)

function onlineForm(settings, gloriafood) {
  return {
    kds_online_orders: settings.kds_online_orders !== false,
    kds_online_ready: settings.kds_online_ready !== false,
    kds_gloriafood: !!settings.kds_gloriafood,
    kds_gloriafood_lead_mins: settings.kds_gloriafood_lead_mins ?? 20,
    // What each GloriaFood type goes to now: the server matched the ones not
    // picked yet by name.
    kds_gloriafood_types: { ...(gloriafood?.types || {}) },
  }
}

function OnlineTab({ venueId, setup, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const gf = setup.gloriafood
  const saved = useMemo(() => onlineForm(setup.settings, gf), [setup.settings, gf])
  // What is typed stays when a fresh copy comes in, also after a save.
  const { form, set, dirty } = useDraft(saved)
  const save = useMutation({
    mutationFn: () => {
      const changed = changedOnly(saved, form)
      // Saving anything about GloriaFood keeps the types as they are shown, matched by name too.
      const types = Object.keys(changed).some(k => k.startsWith('kds_gloriafood')) ? { kds_gloriafood_types: form.kds_gloriafood_types } : {}
      return api.patch(`/pos/venues/${venueId}/settings`, { ...changed, ...types })
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }),
  })
  const types = (setup.order_types || []).filter(t => t.is_active || Object.values(form.kds_gloriafood_types).includes(t.id))
  const setType = (k, v) => set(f => ({ kds_gloriafood_types: { ...f.kds_gloriafood_types, [k]: v || null } }))
  return (
    <>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Section title="Orders from your website">
          <Check label="Show them on the kitchen screens" checked={form.kds_online_orders} onChange={v => set({ kds_online_orders: v })}
            hint="Once an order is accepted. One for later comes up when it is time to start it: its collection time, less the time online ordering allows to make it." />
        </Section>
        {gf && (
          <Section title="Orders from GloriaFood" testid="kds-gloriafood">
            <Check label="Show them on the kitchen screens" checked={form.kds_gloriafood} onChange={v => set({ kds_gloriafood: v })}
              hint="Dishes are matched to your menus by name. One with no match goes where its order type goes. An order cancelled in GloriaFood comes off the screens." />
            {form.kds_gloriafood && (
              <>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  An order for later comes up
                  <NumberBox value={form.kds_gloriafood_lead_mins} min={0} max={240} ariaLabel="Minutes before the order's time" className="w-20"
                    onChange={v => set({ kds_gloriafood_lead_mins: v ?? 0 })} />
                  minutes before its time.
                </div>
                <Field group label="What each kind counts as" hint="Which of your order types a GloriaFood order is, on the screens and in the kitchen flow.">
                  <div className="grid gap-2 sm:grid-cols-2">
                    {GF_TYPES.map(([k, label]) => (
                      <label key={k} className="flex items-center gap-2">
                        <span className="text-sm w-32 shrink-0">{label}</span>
                        <Pick className="w-full" value={form.kds_gloriafood_types[k] || ''} label={'GloriaFood ' + label} onChange={v => setType(k, v)}>
                          <option value="">None of them</option>
                          {types.map(t => <option key={t.id} value={t.id}>{t.name}</option>)}
                        </Pick>
                      </label>
                    ))}
                  </div>
                </Field>
              </>
            )}
          </Section>
        )}
        <Section title="When the kitchen has finished">
          <Check label="Tell the guest it is ready" checked={form.kds_online_ready} onChange={v => set({ kds_online_ready: v })}
            hint={'The guest gets the ready email. An order marked collected at the pass is completed too.' + (gf ? ' GloriaFood orders move on the Online orders page, and GloriaFood isn\'t told.' : '')} />
        </Section>
      </ReadOnlyFieldset>
      {canManage && <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate()} label="Save changes" testid="kds-online-save" />}
    </>
  )
}

// ── The live view and the test kitchen ───────────────────────────

/**
 * A row that opens one of the kitchen pages on the kitchen screens' address
 * (the live view, the test kitchen) in a new window, with a link made for it.
 * View is enough for both.
 */
function KitchenPageRow({ title, note, noteId, ...button }) {
  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="flex-1 min-w-[16rem]">
        <p className="text-sm font-semibold">{title}</p>
        <p className="text-sm text-muted-foreground" data-testid={noteId}>{note}</p>
      </div>
      <KitchenPageButton {...button} />
    </div>
  )
}

function KitchenPageButton({ venueId, path, label, icon: Icon, testid }) {
  const api = useApi()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [link, setLink] = useState(null)
  async function open() {
    if (busy) return
    setBusy(true)
    setError(null)
    // Opened straight away, so the browser doesn't block it as a pop-up; the
    // address follows once the link is made.
    const win = window.open('', '_blank')
    try {
      const res = await api.post(`/pos/venues/${venueId}/${path}`, {})
      if (win && !win.closed) { win.location.href = res.url; setLink(null) } else setLink(res.url)
    } catch (e) {
      if (win && !win.closed) win.close()
      setError(e)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="space-y-2">
      <Btn busy={busy} onClick={open} data-testid={testid}>{!busy && <Icon className="w-4 h-4" />} {label}</Btn>
      {link && <a href={link} target="_blank" rel="noreferrer" className="block text-sm font-medium underline min-h-[48px] py-3">Your browser stopped the new window. Open it here.</a>}
      <ErrorNote error={error} />
    </div>
  )
}

// ── The page ─────────────────────────────────────────────────────

const PARTS = [
  { key: 'screens', label: 'Screens' },
  { key: 'stations', label: 'Stations' },
  { key: 'prep', label: 'Prep times' },
  { key: 'designs', label: 'Designs' },
  { key: 'online', label: 'Online orders' },
]

// A venue of its own each time: nothing typed or open goes along to another.
export default function KitchenSection(props) {
  return <Kitchen key={props.venueId} {...props} />
}

function Kitchen({ venueId, setup: read, canManage = true }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const perm = usePermission('pos_setup')
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  // { kind } = a new station of that kind, a station row = edit it
  const [editing, setEditing] = useState(null)
  const [adding, setAdding] = useState(null) // 'screen' | 'design'
  const part = PARTS.some(p => p.key === params.get('part')) ? params.get('part') : 'screens'
  // Prep times and online orders may hold changes not saved: the office's question asks first.
  const show = (key, then) => leave(() => {
    setAdding(null)
    setParams(p => { const n = new URLSearchParams(p); if (key === 'screens') n.delete('part'); else n.set('part', key); return n }, { replace: true })
    then?.()
  })
  const screens = setup.devices.filter(d => d.kind === 'kds' && !d.revoked_at)
  const taps = setup.kds_stations.filter(x => isBumpKind(x.kind))
  const flows = setup.kds_flows || []
  const active = flows.find(f => f.id === setup.kds_active_flow_id) || flows[0]
  const { data: looks } = useScreenDesigns()
  // An empty list has its own first step: the page's button waits for something to be there.
  const main = !canManage ? null
    : part === 'screens' && screens.length && taps.length ? { label: 'Add a kitchen screen', go: () => setAdding('screen'), testid: 'kds-screen-add' }
      : part === 'stations' && setup.kds_stations.length ? { label: 'Add a station', go: () => setEditing({ kind: 'prep' }), testid: 'kds-station-add' }
        : part === 'designs' && looks?.designs?.length ? { label: 'New design', go: () => setAdding('design'), testid: 'kds-design-new', disabled: looks.designs.length >= (looks.max || 20) } : null
  return (
    <TechPage readOnly wide={false} says={kitchenSentence({ screens, stations: setup.kds_stations, flow: active?.name }, now)}
      tools={<>
        <ViewOnly perm={perm} />
        {main && <Btn kind="main" disabled={main.disabled} onClick={main.go} data-testid={main.testid}><Plus className="w-4 h-4" /> {main.label}</Btn>}
      </>}>
      <div className="space-y-4">
        <Tabs value={part} tabs={PARTS} onChange={k => show(k)} label="Kitchen screens" testid="kitchen-tabs" />
        {part === 'screens' && <ScreensTab venueId={venueId} setup={setup} now={now} canManage={canManage} onAdd={() => setAdding('screen')} onStations={() => show('stations', () => setEditing({ kind: 'prep' }))} />}
        {part === 'stations' && <StationsTab venueId={venueId} setup={setup} canManage={canManage} onEdit={setEditing} />}
        {part === 'prep' && <PrepTimesCard venueId={venueId} canManage={canManage} onStations={() => show('stations', () => setEditing({ kind: 'prep' }))} />}
        {part === 'designs' && <ScreenDesignsCard canManage={canManage} adding={adding === 'design'} setAdding={on => setAdding(on ? 'design' : null)} />}
        {part === 'online' && <OnlineTab venueId={venueId} setup={setup} canManage={canManage} />}
      </div>
      {adding === 'screen' && <ScreenModal venueId={venueId} setup={setup} device={null} onClose={() => setAdding(null)} />}
      {editing && (
        <StationModal venueId={venueId} setup={setup} station={editing.id ? editing : null} kind={editing.kind}
          onClose={() => setEditing(null)} />
      )}
    </TechPage>
  )
}

// Store tech > Kitchen flow designer (/pos/kitchen-flow): the venue's kitchen
// flows drawn as boxes and links. Its boxes are the venue's stations, so the
// station window opens here too.
export function KitchenFlowSection({ venueId, setup, canManage = true }) {
  const [editing, setEditing] = useState(null)
  return (
    <>
      <KitchenFlow key={venueId} venueId={venueId} setup={setup} canManage={canManage} onStation={setEditing}
        test={<KitchenPageButton venueId={venueId} path="kitchen-test" label="Test it" icon={MonitorPlay} testid="kitchen-test-open" />} />
      {editing && (
        <StationModal venueId={venueId} setup={setup} station={editing.id ? editing : null} kind={editing.kind}
          onClose={() => setEditing(null)} />
      )}
    </>
  )
}
