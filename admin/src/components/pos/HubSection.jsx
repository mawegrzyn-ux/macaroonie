// src/components/pos/HubSection.jsx
//
// Store tech > Venue hub (/pos/hub): the venue's hubs, each a small program
// on a mini PC on the venue network (hub/; migrations 191, 195, 218). It
// prints the network printers and the USB printers plugged into it, updates
// itself, and with orders going through it (Hub first, pos_settings.hub_first)
// the location's tills, kiosks, kitchen screens and order ready boards trade
// through it, with the internet down too (docs/POS.md section 11). Here: how
// each hub is, its updates, the USB printers it found (Add it opens the
// printer window from PrintersSection.jsx), whether orders go through it, and
// how to install one (Link a hub: install, the code it shows, a name).

import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Plus, Download, Usb, ExternalLink } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Check, Chip, Drawer, ErrorNote, Field, Modal, Note, SaveRow, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Fold } from './shared'
import { TechPage } from './TechPage'
import { CodeStep, LinkDeviceModal, LinkDeviceButton, linkShownCode, codeReady, ReusePick, defaultReuse, reuseLabel, RemovedDevices, TakeOff } from './TillsSection'
import { PrinterModal, liveHubs, onHub } from './PrintersSection'
import { CopyLine, Facts, Step, Steps, WindowFoot, useAtVenue, useLiveSetup, useSetupChanged } from './deviceParts'
import { agoWords, cap, deviceNow, hubFirstWait, hubSentence, hubTrading, hubUpdate } from '@shared/deviceWords.js'

const NAME_HINT = 'Only people in Store tech see it.'
const AUTO_HINT = 'It installs a new version at a quiet moment, when nothing is printing, and goes back to the one before if the new one doesn\'t run. Off: it waits for Update now.'

/** How to put a hub on a mini PC: an address to open there, or a command to run. */
function InstallSteps({ setup, children }) {
  const api = (setup.device_urls?.terminal || setup.till_url || '').replace(/\/+$/, '')
  const page = api + '/hub'
  const [os, setOs] = useState('windows')
  const cmd = os === 'linux'
    ? `curl -fsSL ${api}/pos-api/hub/install.sh | sudo sh`
    : `irm ${api}/pos-api/hub/install.ps1 | iex`
  return (
    <Steps testid="hub-install">
      <Step title="Pick a mini PC that stays on">
        <p className="text-sm text-muted-foreground">Windows 10 or 11, Ubuntu or Debian. Connect it to the venue's network, by cable if you can, and to the internet.</p>
      </Step>
      <Step title="On that PC, open this address in its browser">
        <CopyLine text={page} shown={page.replace(/^https?:\/\//, '')} what="the address" testid="hub-install-page" copyTestid="hub-install-page-copy" />
        <p className="text-sm text-muted-foreground">Download the installer there and run it. When it finishes it shows a code of six letters and numbers. The hub starts by itself whenever the PC does.</p>
        <Fold id="hub-other-ways" title="Other ways to install it" says="You are on that PC now, or you would rather run a command.">
          <div className="flex flex-wrap gap-2">
            <a className={btnCls()} href={api + '/pos-api/hub/setup.cmd'} download data-testid="hub-download-windows"><Download className="w-4 h-4" /> Windows installer</a>
            <a className={btnCls()} href={api + '/pos-api/hub/setup.sh'} download data-testid="hub-download-linux"><Download className="w-4 h-4" /> Linux installer</a>
          </div>
          <Segmented value={os} options={[{ value: 'windows', label: 'Windows' }, { value: 'linux', label: 'Linux' }]} onChange={setOs} label="The mini PC runs" />
          <p className="text-sm text-muted-foreground">{os === 'linux' ? 'Open a terminal on the mini PC and run this:' : 'Open PowerShell as administrator on the mini PC and run this:'}</p>
          <CopyLine text={cmd} what="the command" testid="hub-install-command" copyTestid="hub-install-copy" />
        </Fold>
      </Step>
      {children}
    </Steps>
  )
}

/** Link a hub: how to install it, the code it shows, its name. */
function AddHub({ venueId, setup, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [code, setCode] = useState('')
  const [reuseId, setReuseId] = useState(() => defaultReuse(setup, 'hub'))
  const [name, setName] = useState('Venue hub')
  const [autoUpdate, setAutoUpdate] = useState(true)
  const save = useMutation({
    mutationFn: () => linkShownCode(api, venueId, 'hub', code, reuseId ? { device_id: reuseId } : { name: name.trim(), settings: { auto_update: autoUpdate } }),
    onSuccess: () => { changed(); onClose() },
  })
  const ready = codeReady(code) && (reuseId || name.trim())
  return (
    <Modal title={'Link a venue hub' + atVenue} onClose={onClose}
      footer={<WindowFoot label={reuseId ? reuseLabel(setup, reuseId) : 'Link the hub'} busy={save.isPending} disabled={!ready} onSave={() => save.mutate()} onCancel={onClose} error={save.error} testid="hub-save" />}>
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <InstallSteps setup={setup}><CodeStep kind="hub" value={code} onChange={setCode} /></InstallSteps>
        <ReusePick setup={setup} kind="hub" value={reuseId} onChange={setReuseId} />
        {!reuseId && (
          <>
            <Field label="Name" hint={NAME_HINT}><input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} data-testid="hub-name" /></Field>
            <Check label="It updates by itself" hint={AUTO_HINT} checked={autoUpdate} onChange={setAutoUpdate} />
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

function HubSettings({ venueId, setup, hub, now, onReplace, onClose }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const [start] = useState({ name: hub.name, auto: hub.settings?.auto_update !== false })
  const [name, setName] = useState(start.name)
  const [autoUpdate, setAutoUpdate] = useState(start.auto)
  const dirty = name !== start.name || autoUpdate !== start.auto
  const save = useMutation({
    mutationFn: () => api.patch(`/pos/devices/${hub.id}`, { name: name.trim(), settings: { ...(hub.settings || {}), auto_update: autoUpdate } }),
    onSuccess: () => { changed(); onClose() },
  })
  useUnsavedWork(dirty && !save.isSuccess)
  const st = deviceNow(hub, now)
  const info = hub.info || {}
  const plugged = setup.printers.filter(p => p.is_active && onHub(p, setup) && p.device_id === hub.id).map(p => p.name)
  return (
    <Drawer title={start.name + ' settings'} onClose={onClose} dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !name.trim()} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={name.trim() ? null : 'Give the hub a name.'} testid="hub-save" />}>
      <ReadOnlyFieldset disabled={save.isPending} className="space-y-4">
        <Section title="The hub">
          <Field label="Name" hint={NAME_HINT}><input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} data-testid="hub-name" /></Field>
          <Check label="It updates by itself" hint={AUTO_HINT} checked={autoUpdate} onChange={setAutoUpdate} />
        </Section>
        <Section title="The mini PC it is on">
          <p className="flex flex-wrap items-center gap-2 text-sm"><Chip tone={st.tone}>{st.word}</Chip> {st.todo}</p>
          <div className="flex flex-wrap gap-2">
            <LinkDeviceButton device={hub} onClick={onReplace} disabled={dirty} />
            <TakeOff venueId={venueId} device={hub} disabled={dirty} onGone={onClose}
              text={(liveHubs(setup).length === 1 ? 'The network printers here stop printing' + (setup.settings?.hub_first !== false ? ', and orders go over the internet' : '') + '. ' : '') + (plugged.length ? plugged.join(' and ') + (plugged.length === 1 ? ', plugged into it, stops too.' : ', plugged into it, stop too.') : '')} />
          </div>
          {dirty && <p className="text-sm text-muted-foreground">Save your changes first to replace the PC or take the hub off.</p>}
          <Fold id="hub-details" title="Technical details">
            <Facts rows={[
              ['Short name', hub.short_code], ['Computer', info.hostname], ['Runs', [info.os, info.arch].filter(Boolean).join(', ')], ['Hub version', hub.app_version],
              ['Addresses', (info.addresses || []).join(', ')], ['Last seen', cap(agoWords(hub.last_seen_at, now))], ['Last report', hub.info_at ? cap(agoWords(hub.info_at, now)) : ''],
            ]} />
          </Fold>
        </Section>
      </ReadOnlyFieldset>
    </Drawer>
  )
}

const TONE = { done: 'text-emerald-700', due: 'text-amber-800', late: 'text-red-700' }

function HubTile({ venueId, setup, hub: d, now, canManage, onSettings, onLink, onAddPrinter }) {
  const api = useApi()
  const changed = useSetupChanged(venueId)
  const st = deviceNow(d, now)
  const info = d.info || {}
  const hubFirst = setup.settings?.hub_first !== false
  const latest = setup.hub_release?.version || null
  const [update, tone] = hubUpdate(d, latest)
  const go = useMutation({ mutationFn: () => api.post(`/pos/devices/${d.id}/update`, {}), onSuccess: changed })
  const found = info.local_printers || []
  const setUp = new Map(setup.printers.filter(p => onHub(p, setup) && p.device_id === d.id).map(p => [p.local_id, p.name]))
  const pages = info.status_port ? (info.addresses || []).map(a => `http://${a}:${info.status_port}`) : []
  const canUpdate = latest && d.app_version && d.app_version !== latest && info.update?.updates !== 'manual' && !d.update_requested_at
  const wait = hubFirst && hubFirstWait(d)
  const m = info.mirror
  return (
    <Section testid="hub-row" title={<span className="flex flex-wrap items-center gap-2">{d.name} <Chip tone={st.tone}>{st.word}</Chip></span>}
      actions={<>
        {st.tone !== 'done' && <LinkDeviceButton device={d} onClick={onLink} />}
        <Btn onClick={onSettings} title={'Settings for ' + d.name} data-testid="hub-settings">Settings</Btn>
      </>}>
      {st.todo && <p className="text-sm">{st.todo}</p>}
      {d.app_version && (
        <div className="flex flex-wrap items-center gap-3">
          <p className="text-sm flex-1 min-w-[14rem]"><span className="font-semibold">Updates.</span> <span className={TONE[tone]} data-testid="hub-update">{update}</span></p>
          {canManage && canUpdate && <Btn busy={go.isPending} onClick={() => go.mutate()} data-testid="hub-update-now"><Download className="w-4 h-4" /> Update now</Btn>}
        </div>
      )}
      <ErrorNote error={go.error} />
      {wait && <Note testid="hub-first-update">{wait}</Note>}
      {d.info && (
        <div className="space-y-3 text-sm" data-testid="hub-info">
          {m && !wait && (
            <div className="space-y-1">
              <p data-testid="hub-first-state"><span className="font-semibold">Orders.</span> {hubTrading(m, hubFirst, now)}</p>
              {hubFirst && m.on && m.conflicts > 0 && <Note tone="late" testid="hub-first-conflicts">{m.conflicts === 1 ? '1 change wasn\'t' : m.conflicts + ' changes weren\'t'} saved. Each till lists its own under Not saved, and Till reports lists them all under Not saved.</Note>}
              {hubFirst && m.on && m.error && <p className="text-amber-800">Its last problem: {m.error}</p>}
            </div>
          )}
          <div>
            <p className="font-semibold">Printers plugged into it</p>
            {!found.length && <p className="text-muted-foreground">None. One plugged into its USB port shows here within a minute.</p>}
            {!!found.length && (
              <div className="rounded-xl border bg-background divide-y mt-2">
                {found.map(p => (
                  <div key={p.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 min-h-[52px]" data-testid="hub-found-printer">
                    <Usb className="w-4 h-4 shrink-0 text-muted-foreground" />
                    <span className="flex-1 min-w-[8rem] font-medium break-words">{p.name}</span>
                    {setUp.has(p.id) ? <span className="text-muted-foreground">Set up as {setUp.get(p.id)}</span>
                      : canManage && <Btn onClick={() => onAddPrinter({ connection: 'hub_usb', device_id: d.id, local_id: p.id, name: p.name })} title={'Add ' + p.name} data-testid="hub-found-add">Add it</Btn>}
                  </div>
                ))}
              </div>
            )}
          </div>
          {!!pages.length && (
            <p className="text-muted-foreground flex flex-wrap items-center gap-x-3">
              <span>Its own page, from a computer on the venue's network:</span>
              {pages.map(u => <a key={u} href={u} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 min-h-[48px] underline text-foreground touch-manipulation" data-testid="hub-page">{u.replace('http://', '')}<ExternalLink className="w-3.5 h-3.5" /></a>)}
            </p>
          )}
        </div>
      )}
    </Section>
  )
}

/** Whether the location's orders go through its hub (Hub first), with its own Save. */
function HubFirst({ venueId, setup, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = setup.settings?.hub_first !== false
  const [pick, setPick] = useState(null)
  const on = pick ?? saved
  const save = useMutation({
    mutationFn: v => api.patch(`/pos/venues/${venueId}/settings`, { hub_first: v }),
    // Until the fresh copy is in, the choice just saved is what shows.
    onSuccess: async (_, v) => { await qc.invalidateQueries({ queryKey: ['pos-setup', venueId] }); setPick(p => (p === v ? null : p)) },
  })
  return (
    <Section title="When the internet is down" testid="hub-first">
      <Check checked={on} disabled={!canManage || save.isPending} onChange={setPick} label="Send orders through the hub, so the venue keeps trading (Hub first)"
        hint="Tills, kiosks, kitchen screens and order ready boards share orders and print over the venue's own network, and the hub sends everything to Macaroonie. The devices need the Macaroonie Android app for this. Off: they all use the internet, and the hub only prints." />
      {canManage && <SaveRow dirty={on !== saved} mutation={save} onSave={() => save.mutate(on)} testid="hub-first-save" />}
    </Section>
  )
}

function Hub({ venueId, setup: read, canManage }) {
  const { setup, now } = useLiveSetup(venueId, read)
  const [open, setOpen] = useState(null)       // { add } | { settings: id } | { replace: id }
  const [printer, setPrinter] = useState(null)
  const hubs = liveHubs(setup)
  const at = id => setup.devices.find(d => d.id === id)
  const close = () => setOpen(null)
  const needsHub = setup.printers.some(p => p.is_active && p.connection !== 'device')
  const last = (
    <Step title="Link it here">
      <p className="text-sm text-muted-foreground">Press Link a hub, at the top of this page, and type the code.</p>
    </Step>
  )
  return (
    <TechPage says={hubSentence(hubs, { needsHub, hubFirst: setup.settings?.hub_first !== false }, now)}
      tools={canManage && <Btn kind={hubs.length ? 'plain' : 'main'} onClick={() => setOpen({ add: true })} data-testid="hub-add"><Plus className="w-4 h-4" /> Link a hub</Btn>}>
      {hubs.map(d => (
        <HubTile key={d.id} venueId={venueId} setup={setup} hub={d} now={now} canManage={canManage}
          onSettings={() => setOpen({ settings: d.id })} onLink={() => setOpen({ replace: d.id })} onAddPrinter={setPrinter} />
      ))}
      {!hubs.length && (
        <Section title="Set one up" hint="A venue hub is a small program on a mini PC at the venue. It prints on the network printers and on the printers plugged into it, and keeps the venue trading when the internet is down. It updates itself.">
          <InstallSteps setup={setup}>{last}</InstallSteps>
        </Section>
      )}
      <HubFirst venueId={venueId} setup={setup} canManage={canManage} />
      {!!hubs.length && (
        <Fold id="hub-install-again" title="Install another hub, or this one again" says="For a new mini PC, or to move the hub to another venue.">
          <InstallSteps setup={setup}>{last}</InstallSteps>
          <p className="text-sm text-muted-foreground">Run on a PC that is a hub already, the installer asks whether to keep it and update it, link it to another restaurant or venue, or remove it. Help has the details, under Set up the venue hub on a mini PC.</p>
        </Fold>
      )}
      <RemovedDevices devices={setup.devices.filter(d => d.kind === 'hub' && d.revoked_at)} onBringBack={d => setOpen({ replace: d.id })} />
      {open?.add && <AddHub venueId={venueId} setup={setup} onClose={close} />}
      {at(open?.settings) && <HubSettings key={open.settings} venueId={venueId} setup={setup} hub={at(open.settings)} now={now} onReplace={() => setOpen({ replace: open.settings })} onClose={close} />}
      {at(open?.replace) && <LinkDeviceModal venueId={venueId} setup={setup} device={at(open.replace)} onClose={close} />}
      {printer && <PrinterModal venueId={venueId} setup={setup} printer={null} preset={printer} onClose={() => setPrinter(null)} />}
    </TechPage>
  )
}

export default function HubSection(props) {
  return <Hub key={props.venueId} {...props} />
}
