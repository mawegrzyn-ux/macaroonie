// src/components/pos/DisplaysSection.jsx
//
// Store tech > Customer displays (/pos/displays): screens that face the guest
// (docs/CUSTOMER_DISPLAY.md). A display is a device of kind 'display', set up like a
// till: open its address on it, it shows a code, type the code here (or add it now
// and link it later). Its windows are the tills' own (TillsSection.jsx). In its
// settings: the till or kiosk whose order it shows, and its design. The designs
// are the whole group's: the Customer display designer page (/pos/display-designs,
// DisplayDesignsSection below), each edited at /pos/display-designs/:id.
// What both pages say comes from displayWords.js.

import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Copy, MonitorCheck, PanelTop, Plus } from 'lucide-react'
import { DISPLAY_TEMPLATES, sampleView } from '@shared/customerDisplay.js'
import { useApi } from '@/lib/api'
import { Btn, Chip, ConfirmDelete, Drawer, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, PageLink, Pick, Section, btnCls, inputCls } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { EditWindow, Fold } from './shared'
import { TechPage } from './TechPage'
import { Facts, WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { agoWords, codeProblem, deviceNow, devicesSentence, laterWords } from '@shared/deviceWords.js'
import {
  DeviceRow, InstallerLine, LinkDeviceButton, LinkDeviceModal, LinkLater, RemovedDevices, ReusePick, ShownCodeField, TakeOff, WaitingAdded,
  addWaiting, codeReady, defaultReuse, deviceUrl, linkShownCode, reuseLabel,
} from './TillsSection'
import { DisplayStage } from './DisplayStage'
import { displayDesignOf, displayDesignsSentence, displayLines, displaySource, shapeNote, shownOn } from './displayWords'

export function useDisplayDesigns() {
  const api = useApi()
  return useQuery({ queryKey: ['display-designs'], queryFn: () => api.get('/customer-displays/designs') })
}

const formOf = d => ({ name: d?.name || '', source_id: d?.settings?.source_id || '', display_design_id: d?.settings?.display_design_id || '' })
const bodyOf = f => ({ name: f.name.trim(), settings: { source_id: f.source_id || null, display_design_id: f.display_design_id || null } })

function NameField({ form, set, autoFocus }) {
  return (
    <Field label="Name" hint="For your team, e.g. Counter display.">
      <input className={inputCls} value={form.name} maxLength={60} autoFocus={autoFocus} onChange={e => set({ name: e.target.value })} data-testid="display-name" />
    </Field>
  )
}

function DisplayFields({ setup, designs, form, set, gone }) {
  const sources = setup.devices.filter(d => ['terminal', 'kiosk'].includes(d.kind) && !d.revoked_at)
  return (
    <Section title="What it shows">
      <Field label="Shows the order on" hint="The guest sees that till's or kiosk's order as it is made. A till can ask its guest for an email address or a signature.">
        <Pick value={form.source_id} onChange={v => set({ source_id: v })} label="Shows the order on" className="w-full" data-testid="display-source"
          options={[{ value: '', label: 'Nothing: it is on its own' }, ...sources.map(d => ({ value: d.id, label: d.name + (d.kind === 'kiosk' ? ' (kiosk)' : '') }))]} />
      </Field>
      {gone && <Note>The till or kiosk it showed was taken off. Pick another.</Note>}
      <Field label="Design" hint="Its size and what is on it. Designs are made on the Customer display designer page.">
        <Pick value={form.display_design_id} onChange={v => set({ display_design_id: v })} label="Design" className="w-full" data-testid="display-design"
          options={[{ value: '', label: designs.length ? 'The first design, ' + designs[0].name : 'The standard design' }, ...designs.map(d => ({ value: d.id, label: d.name }))]} />
      </Field>
    </Section>
  )
}

function DisplaySettings({ venueId, setup, designs, device, now, onReplace, onClose }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const qc = useQueryClient()
  const gone = displaySource(device, setup.devices).gone
  const [start] = useState(() => ({ ...formOf(device), ...(gone ? { source_id: '' } : {}) }))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const dirty = JSON.stringify(form) !== JSON.stringify(start)
  const save = useMutation({
    mutationFn: () => api.patch(`/pos/devices/${device.id}`, bodyOf(form)),
    onSuccess: () => { changed(); qc.invalidateQueries({ queryKey: ['display-designs'] }); onClose() },
  })
  useUnsavedWork(dirty && !save.isSuccess)
  const why = form.name.trim() ? null : 'Give the display a name.'
  const st = deviceNow(device, now)
  return (
    <Drawer title={start.name + ' settings'} onClose={onClose} wide dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !!why} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={why} testid="device-save" />}>
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <Section title="The display"><NameField form={form} set={set} /></Section>
        <DisplayFields setup={setup} designs={designs} form={form} set={set} gone={gone && !form.source_id} />
        <Section title="The screen it is on">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
          <div className="flex flex-wrap gap-2">
            <LinkDeviceButton device={device} onClick={onReplace} disabled={dirty} />
            <TakeOff venueId={venueId} device={device} disabled={dirty} onGone={onClose} text="A guest who is typing on it loses what they typed." />
          </div>
          {dirty && <p className="text-sm text-muted-foreground">Save your changes first to replace the device or take it off.</p>}
          <Fold id="display-details" title="Technical details">
            <Facts rows={[
              ['Short name', device.short_code], ['Its screen', device.info?.width ? device.info.width + ' x ' + device.info.height : null],
              ['Last seen', agoWords(device.last_seen_at, now)], ['App version', device.app_version], ['Browser', device.user_agent],
            ]} />
            <p className="text-sm text-muted-foreground">
              Its address is <span className="font-medium text-foreground break-all">{deviceUrl(setup, 'display')}</span>. Set it as the start page of the display&apos;s browser, full screen.
              On an Android device, use Macaroonie Player and pick Customer display.
            </p>
          </Fold>
        </Section>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

function AddDisplay({ venueId, setup, designs, now, onSettings, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [step, setStep] = useState('code') // code | name | done, or later | added
  const [code, setCode] = useState('')
  const [reuseId, setReuseId] = useState(() => defaultReuse(setup, 'display'))
  // With one till and no display on it yet, that is the one it is for.
  const [form, setForm] = useState(() => {
    const tills = setup.devices.filter(d => d.kind === 'terminal' && !d.revoked_at)
    const free = tills.filter(t => !setup.devices.some(d => d.kind === 'display' && !d.revoked_at && d.settings?.source_id === t.id))
    return { ...formOf(null), source_id: free.length === 1 ? free[0].id : '' }
  })
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const check = useMutation({
    mutationFn: async () => {
      const problem = codeProblem(await api.post('/installer/lookup', { code }), 'display')
      if (problem) throw new Error(problem)
    },
    onSuccess: () => setStep('name'),
  })
  const link = useMutation({
    mutationFn: () => linkShownCode(api, venueId, 'display', code, reuseId ? { device_id: reuseId } : bodyOf(form)),
    onSuccess: () => { changed(); setStep('done') },
  })
  const later = useMutation({ mutationFn: () => addWaiting(api, venueId, 'display', bodyOf(form)), onSuccess: () => { changed(); setStep('added') } })
  const next = () => { if (codeReady(code) && !check.isPending) check.mutate() }
  if (step === 'done') {
    const made = link.data?.device
    const device = setup.devices.find(d => d.id === made?.id) || made
    const st = deviceNow(device, now)
    return (
      <Modal title={device.name + ' is linked'} onClose={onClose} dirty={false} testid="display-linked"
        footer={<WindowFoot label="Done" onSave={onClose}><Btn onClick={() => onSettings(device.id)}>Its settings</Btn></WindowFoot>}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {displayLines(device, setup.devices, designs)[0]}</p>
      </Modal>
    )
  }
  if (step === 'added') {
    return <WaitingAdded device={later.data.device} onSettings={onSettings} onClose={onClose} onAnother={() => { later.reset(); setForm(f => ({ ...f, name: '', source_id: '' })); setStep('later') }} />
  }
  const fields = <><NameField form={form} set={set} /><DisplayFields setup={setup} designs={designs} form={form} set={set} /></>
  if (step === 'later') {
    return (
      <Modal title={'Add a customer display' + atVenue} onClose={onClose} testid="device-later-window"
        footer={<WindowFoot testid="device-later-save" label="Add the display" busy={later.isPending} disabled={!form.name.trim()} onSave={() => later.mutate()} error={later.error}
          onCancel={() => { later.reset(); setStep('code') }} cancel="Back" />}>
        <p className="text-sm">{laterWords('display').waits}</p>
        <ReadOnlyFieldset disabled={later.isPending} className="space-y-4">{fields}</ReadOnlyFieldset>
      </Modal>
    )
  }
  const naming = step === 'name'
  return (
    <Modal title={'Add a customer display' + atVenue} onClose={onClose} testid="display-add-window"
      footer={(
        <WindowFoot testid={naming ? 'device-save' : 'display-code-next'} label={!naming ? 'Next: name it' : reuseId ? reuseLabel(setup, reuseId) : 'Link the display'}
          busy={check.isPending || link.isPending} disabled={naming ? !reuseId && !form.name.trim() : !codeReady(code)}
          onSave={naming ? () => link.mutate() : next} error={naming ? link.error : check.error}
          onCancel={naming ? () => { link.reset(); setStep('code') } : onClose} cancel={naming ? 'Back' : 'Cancel'} />
      )}>
      <ReadOnlyFieldset disabled={check.isPending || link.isPending} className="space-y-4">
        {!naming ? (
          <>
            <ShownCodeField setup={setup} kind="display" value={code} onChange={v => { setCode(v); check.reset() }} onEnter={next} autoFocus />
            <LinkLater kind="display" onClick={() => { check.reset(); setStep('later') }} />
          </>
        ) : (
          <>
            <ReusePick setup={setup} kind="display" value={reuseId} onChange={setReuseId} />
            {!reuseId && fields}
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

function Displays({ venueId, setup: read, canManage }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const { data, error } = useDisplayDesigns()
  const designs = data?.designs || []
  const [open, setOpen] = useState(null) // { add } | { settings: id } | { replace: id }
  const displays = setup.devices.filter(d => d.kind === 'display')
  const live = displays.filter(d => !d.revoked_at)
  const at = id => displays.find(d => d.id === id)
  const close = () => setOpen(null)
  const add = canManage && <Btn kind="main" onClick={() => setOpen({ add: true })} data-testid="display-add"><Plus className="w-4 h-4" /> Add a customer display</Btn>
  return (
    <TechPage says={devicesSentence(live, 'display', now)} tools={!!live.length && add}>
      <ErrorNote error={error} />
      {!live.length ? (
        <EmptyPage icon={MonitorCheck} title="No customer displays here yet"
          text="A screen that faces your guests. It shows them their order as you take it, and they can type an email address for the receipt or sign on it. It can be any tablet or screen.">{add}</EmptyPage>
      ) : (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {live.map(d => {
            const note = shapeNote(d, displayDesignOf(designs, d))
            return (
              <div key={d.id}>
                <DeviceRow device={d} now={now} lines={displayLines(d, setup.devices, designs)} testid="display-row">
                  {deviceNow(d, now).tone !== 'done' && <LinkDeviceButton device={d} onClick={() => setOpen({ replace: d.id })} />}
                  <Btn onClick={() => setOpen({ settings: d.id })} title={'Settings for ' + d.name} data-testid="display-settings">Settings</Btn>
                </DeviceRow>
                {note && <div className="px-4 pb-3"><Note testid="display-shape">{note}</Note></div>}
              </div>
            )
          })}
        </div>
      )}
      <PageLink to="/pos/display-designs" icon={PanelTop} title="What they show" label="Open the Customer display designer" testId="display-designer-link">{displayDesignsSentence(designs.length)}</PageLink>
      <InstallerLine setup={setup} />
      <RemovedDevices devices={displays.filter(d => d.revoked_at)} onBringBack={d => setOpen({ replace: d.id })} />
      {open?.add && <AddDisplay venueId={venueId} setup={setup} designs={designs} now={now} onSettings={id => setOpen({ settings: id })} onClose={close} />}
      {at(open?.settings) && data && <DisplaySettings key={open.settings} venueId={venueId} setup={setup} designs={designs} device={at(open.settings)} now={now} onReplace={() => setOpen({ replace: open.settings })} onClose={close} />}
      {at(open?.replace) && <LinkDeviceModal venueId={venueId} setup={setup} device={at(open.replace)} onClose={close} />}
    </TechPage>
  )
}

// A venue at a time: what was open at one never shows at the next.
export default function DisplaysSection(props) {
  return <Displays key={props.venueId} {...props} />
}

// ── The designs (/pos/display-designs) ─────────────────

function NewDesign({ designs, onClose, onMade }) {
  const api = useApi()
  const [name, setName] = useState('')
  const [from, setFrom] = useState('tablet')
  const create = useMutation({
    mutationFn: () => api.post('/customer-displays/designs', from.startsWith('copy:') ? { name: name.trim(), copy_from: from.slice(5) } : { name: name.trim(), template: from }),
    onSuccess: onMade,
  })
  return (
    <EditWindow title="New customer display design" isNew dirty={!!name.trim() || from !== 'tablet'} problem={name.trim() ? null : 'Give it a name.'}
      save={create} onSave={() => create.mutate()} saveLabel="Make it and open it" saveTestid="new-display-design-create" onClose={onClose}>
      <Field label="Name" hint="For your team, e.g. Counter, Upright tablet.">
        <input className={inputCls} value={name} maxLength={60} autoFocus data-testid="new-display-design-name" onChange={e => setName(e.target.value)} />
      </Field>
      <Field label="Start from" hint={DISPLAY_TEMPLATES.find(t => t.key === from)?.hint}>
        <Pick value={from} onChange={setFrom} className="w-full" data-testid="new-display-design-from"
          options={[...DISPLAY_TEMPLATES.map(t => ({ value: t.key, label: t.label })), ...designs.map(d => ({ value: 'copy:' + d.id, label: 'A copy of ' + d.name }))]} />
      </Field>
      <p className="text-sm text-muted-foreground">You can change its size and everything on it afterwards.</p>
    </EditWindow>
  )
}

export function DisplayDesignsSection({ setup, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const { data, error } = useDisplayDesigns()
  const designs = data?.designs || []
  const [making, setMaking] = useState(false)
  const refresh = () => qc.invalidateQueries({ queryKey: ['display-designs'] })
  const opened = d => { refresh(); navigate('/pos/display-designs/' + d.id) }
  const copy = useMutation({ mutationFn: d => api.post('/customer-displays/designs', { name: d.name.slice(0, 52) + ' (copy)', copy_from: d.id }), onSuccess: opened })
  const remove = useMutation({ mutationFn: id => api.delete('/customer-displays/designs/' + id), onSettled: refresh })
  const make = canManage && <Btn kind="main" onClick={() => setMaking(true)} data-testid="display-design-new"><Plus className="w-4 h-4" /> New design</Btn>
  return (
    <TechPage says={data && displayDesignsSentence(designs.length)} tools={!!designs.length && make}>
      <ErrorNote error={error || copy.error} />
      {data && !designs.length && (
        <EmptyPage icon={PanelTop} title="No designs yet"
          text="A design sets a customer display's size and shape, and what guests see before, during and after their order. Every venue can use it.">{make}</EmptyPage>
      )}
      {!!designs.length && (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {designs.map((d, i) => (
            <div key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid="display-design-row">
              <Link to={'/pos/display-designs/' + d.id} className="flex-1 min-w-[15rem] flex items-center gap-4 rounded-lg touch-manipulation">
                <span className="w-32 shrink-0 flex justify-center" aria-hidden="true">
                  <DisplayStage design={d.design} page="order" view={sampleView('order')} venue={setup.venue} maxWidth={128} maxHeight={96} />
                </span>
                <span className="min-w-0">
                  <span className="block text-base font-semibold break-words">{d.name}</span>
                  <span className="block text-sm text-muted-foreground">{d.design.width} x {d.design.height}. {shownOn(d.shown_on, i === 0)}</span>
                  <span className="block text-sm text-muted-foreground">Changed {agoWords(d.updated_at)}.</span>
                </span>
              </Link>
              <span className="flex flex-wrap items-center gap-2">
                <Link to={'/pos/display-designs/' + d.id} title={(canManage ? 'Change ' : 'Open ') + d.name} className={btnCls('plain')}>{canManage ? 'Change' : 'Open'}</Link>
                {canManage && <IconBtn icon={Copy} label={'Copy ' + d.name} onClick={() => copy.mutate(d)} disabled={copy.isPending} />}
                {canManage && <ConfirmDelete label={'Delete ' + d.name} confirmLabel="Yes, delete" onConfirm={() => remove.mutate(d.id)} disabled={remove.isPending}
                  message={d.shown_on.length ? 'The displays that show it go to ' + (designs.find(x => x.id !== d.id)?.name || 'the standard design') + '.' : 'No display shows it.'} />}
              </span>
              {remove.error && remove.variables === d.id && <div className="basis-full"><ErrorNote error={remove.error} /></div>}
            </div>
          ))}
        </div>
      )}
      <PageLink to="/pos/displays" icon={MonitorCheck} title="Which display shows which" label="Open Customer displays" testId="displays-link">Pick a display&apos;s design in its settings.</PageLink>
      {making && <NewDesign designs={designs} onClose={() => setMaking(false)} onMade={opened} />}
    </TechPage>
  )
}
