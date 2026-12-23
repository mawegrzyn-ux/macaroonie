// src/pages/RemoteAccess.jsx
//
// Store tech > Remote access (/pos/remote; migration 239, module
// remote_access). A venue's Android tablets (the Macaroonie app) and Windows
// PCs (Macaroonie Remote) that someone can see and control from here: their
// state, Connect (opens the viewer, /pos/remote/:id), linking one by the code
// it shows, its name and whether it asks the person at it first, taking it
// off, how to add one, and the record of every session.
// View sees, Use connects, Manage sets up (the API checks the same).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ScreenShare, Loader2, Monitor, TabletSmartphone, Plus, Unplug } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { inRole } from '@/components/InRole'
import { Btn, Chip, EmptyPage, ErrorNote, Field, Modal, PageHeader, Pick, Section, Segmented, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { Fold, usePosVenue } from '@/components/pos/shared'
import { AskFirst, CopyLine, Facts, Step, Steps, WindowFoot, useAtVenue, useNow } from '@/components/pos/deviceParts'
import { agoWords, cap, remoteSentence, sessionOutcome, sessionVerb } from '@/components/pos/deviceWords'
import { PLATFORM_NAMES } from '@shared/remote.js'

export function useRemoteVenue(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['remote', venueId],
    queryFn: () => api.get(`/pos/remote/venues/${venueId}`),
    enabled: !!venueId,
    refetchInterval: 10_000,
  })
}

export function PlatformIcon({ platform, className }) {
  const Icon = platform === 'android' ? TabletSmartphone : Monitor
  return <Icon className={className} aria-hidden="true" />
}

/** What a device says about itself, in one line. */
export function deviceLine(a) {
  const i = a.info || {}
  const screens = (i.screens || []).filter(s => s.w && s.h)
  return [
    i.os,
    i.model || i.hostname,
    screens.length ? (screens.length > 1 ? screens.length + ' screens' : screens[0].w + ' by ' + screens[0].h) : null,
    i.version || i.app_version ? 'Macaroonie ' + (a.platform === 'windows' ? 'Remote ' : 'app ') + (i.version || i.app_version) : null,
  ].filter(Boolean).join(', ')
}

export function StatePill({ agent }) {
  const [tone, text] = !agent.linked ? ['due', 'Not linked']
    : agent.online ? ['done', 'Online']
      : ['plain', agent.last_seen_at ? 'Last seen ' + agoWords(agent.last_seen_at) : 'Not seen yet']
  return <Chip tone={tone} testid="remote-state">{text}</Chip>
}

function RemoteAccess() {
  const { venues, venueId, isLoading: venuesLoading } = usePosVenue()
  return <Remote key={venueId} venueId={venueId} noVenue={!venuesLoading && !venues.length} />
}

function Remote({ venueId, noVenue }) {
  const perm = usePermission('remote_access')
  const { canUse, canManage } = perm
  const { data, isLoading, error } = useRemoteVenue(venueId)
  const [linking, setLinking] = useState(null)
  const [editing, setEditing] = useState(null)
  useNow()   // "Last seen 5 minutes ago" moves on
  const agents = data?.agents || []
  const add = canManage && (
    <Btn kind={agents.length ? 'plain' : 'main'} data-testid="remote-link" onClick={() => setLinking({})}><Plus className="w-4 h-4" /> Link a device</Btn>
  )

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Remote access" says={data ? remoteSentence(agents) : 'See and control a tablet or PC at the venue from here.'}>
        <ViewOnly perm={perm} level="canUse" />
        {!!agents.length && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-6">
          {noVenue && <p className="text-sm text-muted-foreground">Add a venue first.</p>}
          {!data && <ErrorNote error={error} />}
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {data && (
            <>
              {!agents.length ? (
                <EmptyPage icon={ScreenShare} title="No devices here yet" testid="remote-none"
                  text="Link a tablet or a PC once, and you can see its screen and help from here. The person at it is asked first, unless you say otherwise.">{add}</EmptyPage>
              ) : <Devices agents={agents} canUse={canUse} canManage={canManage} onEdit={setEditing} />}
              {data && canUse && !canManage && <p data-testid="remote-use-note" className="text-sm text-muted-foreground">You can connect to these devices. Someone with Manage on Remote access links, changes and takes them off.</p>}
              {agents.length ? (
                <Fold id="remote-how" title="How to add another device" says="A Windows PC, or an Android tablet."><GetIt data={data} /></Fold>
              ) : <Section title="How to add one"><GetIt data={data} /></Section>}
              <Sessions data={data} canManage={canManage} />
              {data.removed.length > 0 && (
                <Fold id="remote-removed" title={data.removed.length === 1 ? 'A device taken off' : data.removed.length + ' devices taken off'} says={data.removed.map(a => a.name).join(', ')} testid="remote-removed">
                  <p className="text-sm text-muted-foreground">One linked again keeps its name and settings.</p>
                  <div className="flex flex-wrap gap-2">
                    {canManage ? data.removed.map(a => <Btn key={a.id} className="max-w-full" onClick={() => setLinking({ agent_id: a.id })}><span className="truncate">Link {a.name} again</span></Btn>)
                      : <p className="text-sm">{data.removed.map(a => a.name).join(', ')}</p>}
                  </div>
                </Fold>
              )}
            </>
          )}
        </div>
      </div>
      {linking && <LinkModal venueId={venueId} data={data} preset={linking} onClose={() => setLinking(null)} />}
      {editing && <SettingsModal key={editing.id} agent={agents.find(a => a.id === editing.id) || editing} onClose={() => setEditing(null)} onLinkAgain={a => { setEditing(null); setLinking({ agent_id: a.id }) }} />}
    </div>
  )
}

export default inRole('remote_access', 'Remote access', RemoteAccess)

function Devices({ agents, canUse, canManage, onEdit }) {
  // Connect is the filled button when there is one device to connect to.
  const ready = agents.filter(a => a.online && !a.session).length
  return (
    <ul className="rounded-xl border bg-background divide-y overflow-hidden">
      {agents.map(a => (
        <li key={a.id} data-testid="remote-device" data-id={a.id} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <PlatformIcon platform={a.platform} className="w-6 h-6 text-muted-foreground shrink-0" />
          <div className="flex-1 min-w-[14rem]">
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="text-base font-semibold break-words min-w-0">{a.name}</span> <StatePill agent={a} /></p>
            <p className="text-sm text-muted-foreground">{PLATFORM_NAMES[a.platform]}. <span data-testid="remote-consent">{a.consent === 'ask' ? 'It asks the person at it first.' : 'It connects without asking.'}</span></p>
            {a.platform === 'android' && a.linked && a.info?.control === false && (
              <p className="text-sm text-amber-800" data-testid="remote-no-control">You can see it and not control it: control isn&apos;t switched on in the tablet&apos;s accessibility settings.</p>
            )}
            {a.session && (
              <p data-testid="remote-busy" className="text-sm text-amber-800">{a.session.started_by_name || 'Someone'} {a.session.state === 'asking' ? 'is asking to connect.' : 'is connected to it now.'}</p>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canUse && (
              a.online && !a.session
                ? <Link to={`/pos/remote/${a.id}`} data-testid="remote-connect" aria-label={'Connect to ' + a.name} className={btnCls(ready === 1 ? 'main' : 'next')}><ScreenShare className="w-4 h-4" /> Connect</Link>
                : <Link to={`/pos/remote/${a.id}`} data-testid="remote-open" aria-label={'Open ' + a.name} className={btnCls()}>Open</Link>
            )}
            {canManage && <Btn title={'Settings for ' + a.name} data-testid="remote-settings" onClick={() => onEdit(a)}>Settings</Btn>}
          </div>
        </li>
      ))}
    </ul>
  )
}

function GetIt({ data }) {
  const base = data.setup_url.replace(/\/remote$/, '')
  const [on, setOn] = useState('windows')
  return (
    <div className="space-y-4">
      <Segmented value={on} onChange={setOn} label="The device is" options={[{ value: 'windows', label: 'A Windows PC', icon: Monitor }, { value: 'android', label: 'An Android tablet', icon: TabletSmartphone }]} />
      {on === 'windows' ? (
        <Steps>
          <Step title="On the PC, open this address">
            <CopyLine text={data.setup_url} shown={data.setup_url.replace(/^https?:\/\//, '')} what="the address" testid="remote-setup-url" />
            <p className="text-sm text-muted-foreground">For Windows 10 or 11. Download Macaroonie Remote there and run it. Windows asks if you allow it. <a href={data.setup_url} target="_blank" rel="noreferrer" className="font-medium text-primary underline">Open it here</a> if you are on that PC.</p>
            <Fold id="remote-command" title="Or run a command" says="In PowerShell, as administrator."><CopyLine text={`irm ${base}/remote-api/windows/install.ps1 | iex`} what="the command" testid="remote-command" /></Fold>
          </Step>
          <Step title="Press Link a device, at the top of this page"><p className="text-sm text-muted-foreground">Type the code of six letters and numbers it shows.</p></Step>
        </Steps>
      ) : (
        <Steps>
          <Step title="In the Macaroonie app on the tablet, tap the top left corner five times"><p className="text-sm text-muted-foreground">Then tap Remote support. It shows a code of six letters and numbers.</p></Step>
          <Step title="Press Link a device, at the top of this page"><p className="text-sm text-muted-foreground">Type the code.</p></Step>
          <Step title="To control it and not only see it, switch Macaroonie on in the tablet's accessibility settings"><p className="text-sm text-muted-foreground">The app takes you there.</p></Step>
        </Steps>
      )}
    </div>
  )
}

function Sessions({ data, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const end = useMutation({
    mutationFn: id => api.post(`/pos/remote/sessions/${id}/end`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['remote'] }),
  })
  const rows = data.sessions
  return (
    <Section title="Who has looked" hint="Every time someone connected: who, to what, and how it ended. The last 100.">
      <ErrorNote error={end.error} />
      {!rows.length ? <p className="text-sm text-muted-foreground">Nobody has connected yet.</p> : (
        <ul className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="remote-sessions">
          {rows.map(s => (
            <li key={s.id} data-testid="remote-session" data-state={s.state} className="px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span className="tabular-nums text-muted-foreground w-32 shrink-0">
                {new Date(s.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
              </span>
              <span className="flex-1 min-w-[14rem]">
                <span className="font-semibold">{s.started_by_name || 'Someone'}</span> {sessionVerb(s)} {s.agent_name}
                <span className="text-muted-foreground" data-testid="remote-session-outcome">, {sessionOutcome(s)}</span>
              </span>
              {s.state !== 'ended' && <Chip tone="info">{s.state === 'asking' ? 'Asking' : 'Connected'}</Chip>}
              {s.state !== 'ended' && canManage && (
                <Btn onClick={() => end.mutate(s.id)} busy={end.isPending && end.variables === s.id} disabled={end.isPending} title={'End ' + (s.started_by_name || 'their') + ' session'} data-testid="remote-session-end"><Unplug className="w-4 h-4" /> End it</Btn>
              )}
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}

const CONSENT_OPTIONS = [
  { value: 'ask', label: 'Ask first' },
  { value: 'unattended', label: 'Don\'t ask' },
]
const consentHint = c => c === 'ask'
  ? 'The person at the device allows each session. With nobody there, nobody can connect.'
  : 'Sessions start with nobody at the device. It still shows who is connected, with a Stop button.'

function LinkModal({ venueId, data, preset, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const qc = useQueryClient()
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [consent, setConsent] = useState('ask')
  const [agentId, setAgentId] = useState(preset.agent_id || '')
  const existing = [...(data?.agents || []), ...(data?.removed || [])]
  const reusing = existing.find(a => a.id === agentId)
  const link = useMutation({
    mutationFn: () => api.post(`/pos/remote/venues/${venueId}/link`, {
      code: code.trim(),
      ...(reusing ? { agent_id: reusing.id } : { name: name.trim(), consent }),
    }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['remote'] }); onClose() },
  })
  const full = code.replace(/[^A-Za-z0-9]/g, '').length === 6
  const ready = full && (reusing || name.trim())
  return (
    <Modal title={preset.agent_id && reusing ? 'Link ' + reusing.name + ' again' : 'Link a device' + atVenue} onClose={onClose}
      footer={<WindowFoot label="Link it" busy={link.isPending} disabled={!ready} onSave={() => link.mutate()} onCancel={onClose} error={link.error} why={full && !ready ? 'Give the device a name.' : null} testid="remote-link-save" />}>
      <ReadOnlyFieldset disabled={link.isPending} className="space-y-4">
        <Field label="The code the device shows" hint="No code yet? Close this, and see how to add one on this page.">
          <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} autoFocus maxLength={9} placeholder="ABC-123"
            data-testid="remote-code" autoCapitalize="characters" autoComplete="off" spellCheck={false}
            className={cn(inputCls, 'h-16 !text-3xl font-bold font-mono tracking-[0.2em] text-center placeholder:opacity-40')} />
        </Field>
        {existing.length > 0 && (
          <Field label="It is">
            <Pick value={agentId} onChange={setAgentId} label="It is" className="w-full" data-testid="remote-link-as"
              options={[{ value: '', label: 'A new device' }, ...existing.map(a => ({ value: a.id, label: a.name + (a.removed_at ? ', taken off before' : '') + ' (keeps its name and settings)' }))]} />
          </Field>
        )}
        {!reusing && (
          <>
            <Field label="Name">
              <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Back office PC, Bar tablet" data-testid="remote-name" className={inputCls} />
            </Field>
            <Field label="Before someone connects" hint={consentHint(consent)} group>
              <Segmented value={consent} onChange={setConsent} options={CONSENT_OPTIONS} />
            </Field>
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

function SettingsModal({ agent, onClose, onLinkAgain }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState({ name: agent.name, consent: agent.consent })
  const [name, setName] = useState(start.name)
  const [consent, setConsent] = useState(start.consent)
  const done = () => { qc.invalidateQueries({ queryKey: ['remote'] }); onClose() }
  const save = useMutation({ mutationFn: () => api.patch(`/pos/remote/agents/${agent.id}`, { name: name.trim(), consent }), onSuccess: done })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/remote/agents/${agent.id}`), onSuccess: done })
  const dirty = name !== start.name || consent !== start.consent
  const busy = save.isPending || remove.isPending
  useUnsavedWork(dirty && !save.isSuccess && !remove.isSuccess)
  return (
    <Modal title={start.name + ' settings'} onClose={onClose} dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!dirty || !name.trim() || busy} onSave={() => save.mutate()} onCancel={onClose} error={save.error} why={name.trim() ? null : 'Give the device a name.'} testid="remote-settings-save" />}>
      <ReadOnlyFieldset disabled={busy} className="space-y-4">
        <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value)} maxLength={60} className={inputCls} data-testid="remote-settings-name" />
        </Field>
        <Field label="Before someone connects" hint={consentHint(consent)} group>
          <Segmented value={consent} onChange={setConsent} options={CONSENT_OPTIONS} />
        </Field>
        <Facts rows={[['It is', PLATFORM_NAMES[agent.platform]], ['It says', deviceLine(agent)], ['Last seen', cap(agoWords(agent.last_seen_at))]]} />
        <div className="space-y-2">
          <p className="text-sm text-muted-foreground">Disconnected, or set up again? Link it again with the new code it shows. It keeps its name and settings.</p>
          <div className="flex flex-wrap gap-2">
            <Btn onClick={() => onLinkAgain(agent)} disabled={dirty} data-testid="remote-link-again">Link it again</Btn>
            <AskFirst label="Take it off" title={'Take ' + start.name + ' off?'} yes="Yes, take it off" mutation={remove} disabled={busy || dirty} testid="remote-remove"
              text="Nobody can connect to it from then on, and a session going on now ends. Its sessions stay in the record." />
          </div>
          {dirty && <p className="text-sm text-muted-foreground">Save your changes first.</p>}
        </div>
      </ReadOnlyFieldset>
    </Modal>
  )
}
