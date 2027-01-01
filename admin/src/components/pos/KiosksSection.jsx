// src/components/pos/KiosksSection.jsx
//
// Store tech > Kiosks (/pos/kiosks): self-order kiosks (docs/POS.md section
// 10). A kiosk is a till device of kind 'kiosk', set up like a till: open the
// kiosk address on it, it shows a code, type the code here (or scan its QR
// code with a phone: the installer app). Its windows are the tills' own
// (TillsSection.jsx): the code, its settings, a new device for it, taking it off.
// Guests order and pay on it; its orders are counter checks in its revenue
// stream, so they reach the tills' Counter list, the kitchen, the reports and
// Cash-up like any other. How it looks and behaves is a kiosk design: the
// whole group's, listed on the Kiosk designer page (Store tech > Kiosk
// designer, /pos/kiosk-designs: KioskDesignsSection below, its own menu entry
// since migration 241) and edited at /pos/kiosk-designs/:id with a live
// preview. What both pages say comes from kioskSetupWords.js.

import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Paintbrush, Plus, TabletSmartphone } from 'lucide-react'
import { designProblems } from '@shared/kiosk.js'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  Btn, Chip, ConfirmDelete, Drawer, EmptyPage, ErrorNote, Field, IconBtn, Modal, Note, PageLink, Pick, Section, btnCls, inputCls,
} from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Fold } from './shared'
import { TechPage } from './TechPage'
import { Facts, WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { agoWords, codeProblem, deviceNow, devicesSentence, laterWords } from '@shared/deviceWords.js'
import {
  DeviceRow, InstallerLine, LinkDeviceButton, LinkDeviceModal, LinkLater, OrderNumbersField, RemovedDevices, ReusePick, ShownCodeField, TakeOff, WaitingAdded,
  addWaiting, codeReady, defaultReuse, deviceUrl, linkShownCode, orderRangeOf, orderRangeReady, reuseLabel,
} from './TillsSection'
import { CardMachinePick, useCardReaders } from './CardMachinesSection'
import { designGoes, designOf, designsSentence, kioskLines, kiosksShowing, showsOn } from './kioskSetupWords'

/** The design a kiosk shows: its own pick, else the group's first design. */
export const kioskDesign = (setup, device) => designOf(setup.kiosk_designs || [], device)

// ── A kiosk's settings ─────────────────────────────────

const formOf = device => {
  const s = device?.settings || {}
  return {
    name: device?.name || '',
    revenue_stream_id: s.revenue_stream_id || '',
    design_id: s.design_id || '',
    card_reader: s.card_reader || 'none',
    receipt_printer_id: s.receipt_printer_id || '',
    order_numbers: orderRangeOf(device),
  }
}

// What PATCH /pos/devices/:id and .../link take: the settings are replaced whole.
const bodyOf = (form, device) => ({
  name: form.name.trim(),
  settings: {
    mode: 'counter',
    revenue_stream_id: form.revenue_stream_id || null,
    design_id: form.design_id || null,
    card_reader: form.card_reader,
    receipt_printer_id: form.receipt_printer_id || null,
    ...(device && orderRangeReady(form.order_numbers) ? { order_numbers: form.order_numbers } : {}),
  },
})

const problemsOf = (setup, settings) => {
  const design = kioskDesign(setup, { settings })
  return design ? designProblems(design.settings, settings) : []
}

function NameField({ form, set, autoFocus }) {
  return (
    <Field label="Name" hint="Staff see it on the tills' Counter list, and it is in the reports.">
      <input className={inputCls} value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="e.g. Kiosk 1, Door kiosk" autoFocus={autoFocus} />
    </Field>
  )
}

/** Every setting but the name, in groups by what guests notice. */
function KioskFields({ venueId, setup, device, form, set }) {
  const designs = setup.kiosk_designs || []
  return (
    <>
      <Section title="What guests see">
        <Field label="Design" hint="Its colours, start screen, languages and ways to pay. Designs are made on the Kiosk designer page.">
          <Pick value={form.design_id} onChange={v => set({ design_id: v })} label="Design" className="w-full"
            options={[{ value: '', label: designs.length ? 'The first design, ' + designs[0].name : 'The standard look' }, ...designs.map(d => ({ value: d.id, label: d.name }))]} />
        </Field>
        <Field label="Revenue stream" hint="It decides the menus and order types guests are offered (staying or going), whether they are asked for a name or a table number, and where the sales are counted.">
          <Pick value={form.revenue_stream_id} onChange={v => set({ revenue_stream_id: v })} label="Revenue stream" className="w-full"
            options={[{ value: '', label: 'The first one in the list' }, ...setup.revenue_streams.filter(r => r.is_active || r.id === form.revenue_stream_id).map(r => ({ value: r.id, label: r.name }))]} />
        </Field>
      </Section>
      <Section title="Paying and receipts">
        <CardMachinePick venueId={venueId} kiosk value={form.card_reader} onChange={v => set({ card_reader: v })} />
        {problemsOf(setup, { card_reader: form.card_reader, design_id: form.design_id }).map(p => <Note key={p}>{p}</Note>)}
        <Field label="Receipt printer" hint="For a receipt the guest asks for. With none, the kiosk prints through its own browser.">
          <Pick value={form.receipt_printer_id} onChange={v => set({ receipt_printer_id: v })} label="Receipt printer" className="w-full"
            options={[{ value: '', label: 'None' }, ...setup.printers.filter(p => p.is_active || p.id === form.receipt_printer_id).map(p => ({ value: p.id, label: p.name + (p.is_active ? '' : ' (switched off)') }))]} />
        </Field>
        <OrderNumbersField setup={setup} device={device} value={form.order_numbers} onChange={v => set({ order_numbers: v })} />
      </Section>
    </>
  )
}

function KioskSettings({ venueId, setup, device, now, onReplace, onClose }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [start] = useState(() => formOf(device))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const dirty = JSON.stringify(form) !== JSON.stringify(start)
  const save = useMutation({
    mutationFn: () => api.patch(`/pos/devices/${device.id}`, bodyOf(form, device)),
    onSuccess: () => { changed(); onClose() },
  })
  useUnsavedWork(dirty && !save.isSuccess)
  const why = !form.name.trim() ? 'Give the kiosk a name.' : !orderRangeReady(form.order_numbers) ? 'Put its counter order numbers right first, under Paying and receipts.' : null
  const st = deviceNow(device, now)
  return (
    <Drawer title={start.name + ' settings'} onClose={onClose} wide dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !!why} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={why} testid="device-save" />}>
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <Section title="The kiosk"><NameField form={form} set={set} /></Section>
        <KioskFields venueId={venueId} setup={setup} device={device} form={form} set={set} />
        <Section title="The screen it is on">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
          <div className="flex flex-wrap gap-2">
            <LinkDeviceButton device={device} onClick={onReplace} disabled={dirty} />
            <TakeOff venueId={venueId} device={device} disabled={dirty} onGone={onClose} text="A guest who is ordering on it loses the order." />
          </div>
          {dirty && <p className="text-sm text-muted-foreground">Save your changes first to replace the device or take it off.</p>}
          <Fold id="kiosk-details" title="Technical details">
            <Facts rows={[
              ['Short name', device.short_code], ['Last seen', agoWords(device.last_seen_at, now)], ['App version', device.app_version], ['Browser', device.user_agent],
            ]} />
            <p className="text-sm text-muted-foreground">
              Its address is <span className="font-medium text-foreground break-all" data-testid="kiosk-address">{deviceUrl(setup, 'kiosk')}</span>. Set it as the
              start page of the kiosk&apos;s browser. So that guests can&apos;t leave it, run Chrome in kiosk mode or use a kiosk browser such as Fully Kiosk.
            </p>
          </Fold>
        </Section>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

// ── Add a kiosk: the code, a name, linked; or a name now and the code later ──────────────

function AddKiosk({ venueId, setup, now, onSettings, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [step, setStep] = useState('code') // code | name | done, or later | added
  const [code, setCode] = useState('')
  const [reuseId, setReuseId] = useState(() => defaultReuse(setup, 'kiosk'))
  const [form, setForm] = useState(() => formOf(null))
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const check = useMutation({
    mutationFn: async () => {
      const problem = codeProblem(await api.post('/installer/lookup', { code }), 'kiosk')
      if (problem) throw new Error(problem)
    },
    onSuccess: () => setStep('name'),
  })
  const link = useMutation({
    mutationFn: () => linkShownCode(api, venueId, 'kiosk', code, reuseId ? { device_id: reuseId } : bodyOf(form, null)),
    onSuccess: () => { changed(); setStep('done') },
  })
  const later = useMutation({
    mutationFn: () => addWaiting(api, venueId, 'kiosk', bodyOf(form, null)),
    onSuccess: () => { changed(); setStep('added') },
  })
  const next = () => { if (codeReady(code) && !check.isPending) check.mutate() }

  if (step === 'done') {
    const made = link.data?.device
    const device = setup.devices.find(d => d.id === made?.id) || made
    const st = deviceNow(device, now)
    const problems = problemsOf(setup, device.settings || {})
    return (
      <Modal title={device.name + ' is linked'} onClose={onClose} dirty={false} testid="kiosk-linked"
        footer={<WindowFoot label="Done" onSave={onClose}><Btn onClick={() => onSettings(device.id)}>Its settings</Btn></WindowFoot>}>
        <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.tone === 'done' ? 'Guests can order on it.' : 'The kiosk opens on the screen in a few seconds.'}</p>
        {problems.map(p => <Note key={p}>{p}</Note>)}
        <p className="text-sm text-muted-foreground">So that guests can&apos;t leave it, run Chrome in kiosk mode or use a kiosk browser such as Fully Kiosk, with the kiosk&apos;s address as its start page.</p>
      </Modal>
    )
  }
  if (step === 'added') {
    const { device } = later.data
    return (
      <WaitingAdded device={device} onSettings={onSettings} onClose={onClose} onAnother={() => { later.reset(); setForm(f => ({ ...f, name: '' })); setStep('later') }}>
        {problemsOf(setup, device.settings || {}).map(p => <Note key={p}>{p}</Note>)}
      </WaitingAdded>
    )
  }
  const fields = (
    <>
      <NameField form={form} set={set} />
      <KioskFields venueId={venueId} setup={setup} device={null} form={form} set={set} />
    </>
  )
  if (step === 'later') {
    return (
      <Modal title={'Add a kiosk' + atVenue} onClose={onClose} testid="device-later-window"
        footer={<WindowFoot testid="device-later-save" label="Add the kiosk" busy={later.isPending} disabled={!form.name.trim()} onSave={() => later.mutate()} error={later.error}
          onCancel={() => { later.reset(); setStep('code') }} cancel="Back" />}>
        <p className="text-sm">{laterWords('kiosk').waits}</p>
        <ReadOnlyFieldset disabled={later.isPending} className="space-y-4">{fields}</ReadOnlyFieldset>
      </Modal>
    )
  }
  const naming = step === 'name'
  return (
    <Modal title={'Add a kiosk' + atVenue} onClose={onClose} testid="kiosk-add-window"
      footer={(
        <WindowFoot testid={naming ? 'device-save' : 'kiosk-code-next'} label={!naming ? 'Next: name it' : reuseId ? reuseLabel(setup, reuseId) : 'Link the kiosk'}
          busy={check.isPending || link.isPending} disabled={naming ? !reuseId && !form.name.trim() : !codeReady(code)}
          onSave={naming ? () => link.mutate() : next} error={naming ? link.error : check.error}
          onCancel={naming ? () => { link.reset(); setStep('code') } : onClose} cancel={naming ? 'Back' : 'Cancel'} />
      )}>
      <ReadOnlyFieldset disabled={check.isPending || link.isPending} className="space-y-4">
        {!naming ? (
          <>
            <ShownCodeField setup={setup} kind="kiosk" value={code} onChange={v => { setCode(v); check.reset() }} onEnter={next} autoFocus />
            <LinkLater kind="kiosk" onClick={() => { check.reset(); setStep('later') }} />
          </>
        ) : (
          <>
            <ReusePick setup={setup} kind="kiosk" value={reuseId} onChange={setReuseId} />
            {!reuseId && fields}
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

function Kiosks({ venueId, setup: read, canManage }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const [params, setParams] = useSearchParams()
  const [open, setOpen] = useState(() => (canManage && params.get('kiosk') ? { settings: params.get('kiosk') } : null)) // { add } | { settings: id } | { replace: id }
  useEffect(() => { if (params.get('kiosk')) setParams({}, { replace: true }) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const { data: readers = [] } = useCardReaders(venueId)
  const machine = id => readers.find(r => r.id === id)?.name
  const kiosks = setup.devices.filter(d => d.kind === 'kiosk')
  const live = kiosks.filter(d => !d.revoked_at)
  const at = id => kiosks.find(d => d.id === id)
  const close = () => setOpen(null)
  const designs = setup.kiosk_designs || []
  const add = canManage && <Btn kind="main" onClick={() => setOpen({ add: true })} data-testid="kiosk-add"><Plus className="w-4 h-4" /> Add a kiosk</Btn>
  return (
    <TechPage says={devicesSentence(live, 'kiosk', now)} tools={!!live.length && add}>
      {!live.length ? (
        <EmptyPage icon={TabletSmartphone} title="No kiosks here yet"
          text="A kiosk is a touch screen guests order and pay on by themselves. Their orders go to the kitchen and to the tills' Counter list.">{add}</EmptyPage>
      ) : (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {live.map(d => {
            const problems = problemsOf(setup, d.settings || {})
            return (
              <div key={d.id}>
                <DeviceRow device={d} now={now} lines={kioskLines(d, setup, machine(d.settings?.card_reader))} testid="kiosk-row">
                  {!d.in_picture && deviceNow(d, now).tone !== 'done' && <LinkDeviceButton device={d} onClick={() => setOpen({ replace: d.id })} />}
                  <Btn onClick={() => setOpen({ settings: d.id })} title={'Settings for ' + d.name} data-testid="kiosk-settings">Settings</Btn>
                </DeviceRow>
                {problems.length > 0 && <div className="px-4 pb-3 space-y-2">{problems.map(p => <Note key={p}>{p}</Note>)}</div>}
              </div>
            )
          })}
        </div>
      )}
      <PageLink to="/pos/kiosk-designs" icon={Paintbrush} title="How they look and work" label="Open the Kiosk designer" testId="kiosk-designer-link">{designsSentence(designs, live)}</PageLink>
      <InstallerLine setup={setup} />
      <RemovedDevices devices={kiosks.filter(d => d.revoked_at)} onBringBack={d => setOpen({ replace: d.id })} />
      {open?.add && <AddKiosk venueId={venueId} setup={setup} now={now} onSettings={id => setOpen({ settings: id })} onClose={close} />}
      {at(open?.settings) && <KioskSettings key={open.settings} venueId={venueId} setup={setup} device={at(open.settings)} now={now} onReplace={() => setOpen({ replace: open.settings })} onClose={close} />}
      {at(open?.replace) && <LinkDeviceModal venueId={venueId} setup={setup} device={at(open.replace)} onClose={close} />}
    </TechPage>
  )
}

// A venue at a time: what was open at one never shows at the next.
export default function KiosksSection(props) {
  return <Kiosks key={props.venueId} {...props} />
}

// ── The designs (/pos/kiosk-designs) ───────────────────

/** A design's start screen drawn small: its colours, its first picture, its logo and its buttons. */
function DesignPicture({ design }) {
  const { brand, start } = design.settings
  const c = brand.colors
  const [broken, setBroken] = useState(false)
  const picture = !broken && start.media.find(m => m.type === 'image')?.url
  const full = start.layout === 'full'
  const button = <span className="block h-2.5 rounded-[3px]" style={{ background: c.primary === 'transparent' ? c.text : c.primary }} />
  return (
    <span className="own-look relative w-[72px] h-32 shrink-0 rounded-lg overflow-hidden border flex flex-col" style={{ background: c.background }} aria-hidden="true">
      <span className={cn('block overflow-hidden', full ? 'absolute inset-0' : 'h-16')} style={{ background: c.accent === 'transparent' ? c.background : c.accent }}>
        {picture && <img src={picture} alt="" draggable={false} onError={() => setBroken(true)} className="w-full h-full object-cover" />}
      </span>
      <span className="relative mt-auto p-1.5 space-y-1.5">
        <span className="block h-2 w-4/5 mx-auto rounded-[2px]" style={{ background: c.text }} />
        {button}{button}
      </span>
    </span>
  )
}

// Store tech > Kiosk designer (/pos/kiosk-designs): the group's kiosk designs.
export function KioskDesignsSection({ venueId, setup, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const designs = setup.kiosk_designs || []
  const kiosks = setup.devices.filter(d => !d.revoked_at && d.kind === 'kiosk')
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-setup', venueId] })
  const create = useMutation({
    mutationFn: from => api.post('/pos/kiosk-designs', from
      ? { name: from.name.slice(0, 72) + ' (copy)', settings: {}, copy_from: from.id }
      : { name: designs.length ? 'Kiosk design ' + (designs.length + 1) : 'Kiosk design', settings: {} }),
    onSuccess: row => { refresh(); navigate('/pos/kiosk-designs/' + row.id) },
  })
  const remove = useMutation({
    mutationFn: id => api.delete('/pos/kiosk-designs/' + id),
    onSettled: refresh,
  })
  const make = canManage && <Btn kind="main" onClick={() => create.mutate(null)} busy={create.isPending} data-testid="kiosk-design-new"><Plus className="w-4 h-4" /> New design</Btn>
  return (
    <TechPage says={designsSentence(designs, kiosks)} tools={!!designs.length && make}>
      <ErrorNote error={create.error} />
      {!designs.length && (
        <EmptyPage icon={Paintbrush} title="No designs yet"
          text="A design sets the kiosk's colours, start screen, languages, how dishes and choices are shown, and the ways to pay. Every venue can use it.">{make}</EmptyPage>
      )}
      {!!designs.length && (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {designs.map((d, i) => (
            <div key={d.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3" data-testid="design-row">
              <Link to={'/pos/kiosk-designs/' + d.id} className="flex-1 min-w-[15rem] flex items-center gap-4 rounded-lg touch-manipulation">
                <DesignPicture design={d} />
                <span className="min-w-0">
                  <span className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold break-words min-w-0">{d.name}</span>
                    {d.shared && <Chip tone="info" testid="design-shared">Preview shared</Chip>}
                  </span>
                  <span className="block text-sm text-muted-foreground">{showsOn(kiosksShowing(designs, kiosks, d.id))}</span>
                  {i === 0 && designs.length > 1 && <span className="block text-sm text-muted-foreground">A kiosk with no design picked shows this one.</span>}
                  <span className="block text-sm text-muted-foreground">Changed {agoWords(d.updated_at)}.</span>
                </span>
              </Link>
              <span className="flex flex-wrap items-center gap-2">
                <Link to={'/pos/kiosk-designs/' + d.id} title={(canManage ? 'Change ' : 'Open ') + d.name} className={btnCls('plain')}>{canManage ? 'Change' : 'Open'}</Link>
                {canManage && <IconBtn icon={Copy} label={'Copy ' + d.name} onClick={() => create.mutate(d)} disabled={create.isPending} />}
                {canManage && <ConfirmDelete label={'Delete ' + d.name} confirmLabel="Yes, delete" message={designGoes(d, designs)} onConfirm={() => remove.mutate(d.id)} disabled={remove.isPending} />}
              </span>
              {remove.error && remove.variables === d.id && <div className="basis-full"><ErrorNote error={remove.error} /></div>}
            </div>
          ))}
        </div>
      )}
      <PageLink to="/pos/kiosks" icon={TabletSmartphone} title="Which kiosk shows which" label="Open Kiosks" testId="kiosks-link">Pick a kiosk&apos;s design in its settings.</PageLink>
    </TechPage>
  )
}
