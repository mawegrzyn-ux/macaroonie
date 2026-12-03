// src/pages/RemoteAccess.jsx
//
// Store tech > Remote access (/pos/remote; migration 239, module
// remote_access). A venue's Android tablets (the Macaroonie app) and Windows
// PCs (Macaroonie Remote) that someone can see and control from here: their
// state, Connect (opens the viewer, /pos/remote/:id), linking one by the code
// it shows, its name and whether it asks the person at it first, removing it,
// where to get Macaroonie Remote, and the record of every session.
// View sees, Use connects, Manage sets up (the API checks the same).

import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ScreenShare, Loader2, Monitor, TabletSmartphone, Plus, Settings2, Copy, Check, Eye, MousePointer2, Unplug, ExternalLink,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice } from '@/components/ReadOnlyNotice'
import {
  PageHeader, VenueSelect, usePosVenue, Section, Btn, Modal, Field, inputCls, ErrorNote, ConfirmDelete, Segmented, ago,
} from '@/components/pos/shared'
import { CONSENT_NAMES, PLATFORM_NAMES, endReasonText } from '@shared/remote.js'

const BTN = 'h-12'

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
    screens.length ? screens.map(s => s.w + ' x ' + s.h).join(', ') : null,
    i.version || i.app_version ? 'Macaroonie ' + (a.platform === 'windows' ? 'Remote ' : 'app ') + (i.version || i.app_version) : null,
  ].filter(Boolean).join(' · ')
}

export function StatePill({ agent }) {
  const [cls, text] = !agent.linked ? ['bg-muted text-muted-foreground', 'Not linked']
    : agent.online ? ['bg-green-100 text-green-800', 'Online']
      : ['bg-amber-100 text-amber-900', 'Offline' + (agent.last_seen_at ? ', seen ' + ago(agent.last_seen_at) : '')]
  return <span data-testid="remote-state" className={cn('inline-flex items-center h-6 px-2 rounded-full text-xs font-medium', cls)}>{text}</span>
}

function minutes(from, to) {
  if (!from || !to) return null
  const m = Math.max(0, Math.round((new Date(to) - new Date(from)) / 60000))
  return m < 1 ? 'under a minute' : m + ' min'
}

export default function RemoteAccess() {
  const { venues, venueId, setVenueId, isLoading: venuesLoading } = usePosVenue()
  const { canView, canUse, canManage, loaded } = usePermission('remote_access')
  const { data, isLoading, error } = useRemoteVenue(canView ? venueId : null)
  const [linking, setLinking] = useState(null)
  const [editing, setEditing] = useState(null)

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <PageHeader icon={ScreenShare} title="Remote access">
        <VenueSelect venues={venues} venueId={venueId} onChange={setVenueId} />
        {canManage && (
          <Btn variant="primary" className={BTN} data-testid="remote-link" onClick={() => setLinking({})}>
            <Plus className="w-4 h-4" /> Link a device
          </Btn>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto">
        <div className="max-w-3xl mx-auto p-4 space-y-4">
          {loaded && !canView && <p className="text-sm text-muted-foreground">Your role can't see remote access.</p>}
          {!venuesLoading && !venues.length && <p className="text-sm text-muted-foreground">Add a venue first.</p>}
          <ErrorNote error={error} />
          {(isLoading || venuesLoading) && canView && <div className="flex justify-center py-10"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /></div>}
          {data && !canManage && (
            canUse
              ? <p data-testid="remote-use-note" className="text-sm rounded-lg border border-blue-200 bg-blue-50 text-blue-900 px-3 py-2">You can connect to these devices. Linking, changing and removing them needs Manage.</p>
              : <ReadOnlyNotice what="remote access" />
          )}
          {data && (
            <>
              <Devices data={data} canUse={canUse} canManage={canManage} onEdit={setEditing} onLink={setLinking} />
              <GetIt data={data} />
              <Sessions data={data} />
            </>
          )}
        </div>
      </div>
      {linking && <LinkModal venueId={venueId} data={data} preset={linking} onClose={() => setLinking(null)} />}
      {editing && <SettingsModal venueId={venueId} agent={editing} onClose={() => setEditing(null)} onLinkAgain={a => { setEditing(null); setLinking({ agent_id: a.id }) }} />}
    </div>
  )
}

function Devices({ data, canUse, canManage, onEdit, onLink }) {
  const { agents, removed } = data
  return (
    <Section title="Devices" hint="Android tablets with the Macaroonie app, and Windows PCs with Macaroonie Remote.">
      {!agents.length && (
        <p className="text-sm text-muted-foreground" data-testid="remote-none">
          No devices yet.{canManage ? ' Get Macaroonie Remote on a PC (below), or open Remote support in the Macaroonie app on a tablet, then Link a device with the code it shows.' : ''}
        </p>
      )}
      <ul className="divide-y -my-2">
        {agents.map(a => (
          <li key={a.id} data-testid="remote-device" data-id={a.id} className="py-3 flex flex-wrap items-center gap-3">
            <PlatformIcon platform={a.platform} className="w-6 h-6 text-muted-foreground shrink-0" />
            <div className="flex-1 min-w-[10rem]">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm">{a.name}</span>
                <StatePill agent={a} />
                <span data-testid="remote-consent" className="text-xs text-muted-foreground">{a.consent === 'ask' ? 'Asks first' : 'Connects without asking'}</span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{PLATFORM_NAMES[a.platform]}{deviceLine(a) ? ' · ' + deviceLine(a) : ''}</p>
              {a.platform === 'android' && a.linked && a.info?.control === false && (
                <p className="text-xs text-amber-800 mt-0.5" data-testid="remote-no-control">Control isn't switched on in the tablet's accessibility settings: you can watch, not control.</p>
              )}
              {a.session && (
                <p data-testid="remote-busy" className="text-xs text-amber-800 mt-0.5">
                  {a.session.started_by_name || 'Someone'} {a.session.state === 'asking' ? 'is asking to connect' : 'is connected'}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {canUse && (
                a.online && !a.session
                  ? <Link to={`/pos/remote/${a.id}`} data-testid="remote-connect"
                      className={cn('inline-flex items-center gap-2 px-4 rounded-lg bg-primary text-primary-foreground text-sm font-medium touch-manipulation', BTN)}>
                      <ScreenShare className="w-4 h-4" /> Connect
                    </Link>
                  : <Link to={`/pos/remote/${a.id}`} data-testid="remote-open"
                      className={cn('inline-flex items-center gap-2 px-4 rounded-lg border text-sm font-medium touch-manipulation hover:bg-muted', BTN)}>
                      Open
                    </Link>
              )}
              {canManage && (
                <Btn className={cn(BTN, 'w-12 px-0')} title={'Settings for ' + a.name} data-testid="remote-settings" onClick={() => onEdit(a)}>
                  <Settings2 className="w-4 h-4" />
                </Btn>
              )}
            </div>
          </li>
        ))}
      </ul>
      {removed.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="remote-removed">
          Removed: {removed.map((a, i) => (
            <span key={a.id}>
              {i > 0 && ', '}{a.name}
              {canManage && <button type="button" className="ml-1 underline min-h-[48px] touch-manipulation" onClick={() => onLink({ agent_id: a.id })}>Link again</button>}
            </span>
          ))}
        </p>
      )}
    </Section>
  )
}

function CopyLine({ text, label, testid }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="flex items-center gap-2">
      <code data-testid={testid} className="flex-1 min-w-0 text-xs bg-muted rounded-lg px-3 py-3 break-all">{text}</code>
      <Btn className={cn(BTN, 'w-12 px-0')} title={'Copy ' + label}
        onClick={() => { navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500) }).catch(() => {}) }}>
        {copied ? <Check className="w-4 h-4 text-green-700" /> : <Copy className="w-4 h-4" />}
      </Btn>
    </div>
  )
}

function GetIt({ data }) {
  const base = data.setup_url.replace(/\/remote$/, '')
  return (
    <Section title="Get Macaroonie Remote" hint="Once a device shows its six-letter code, Link a device with it.">
      <div className="space-y-2">
        <p className="text-sm font-medium flex items-center gap-2"><Monitor className="w-4 h-4" /> Windows 10 or 11</p>
        <p className="text-sm text-muted-foreground">On the PC, open this address and download Macaroonie Remote. It asks Windows for permission, then shows the code.</p>
        <CopyLine text={data.setup_url} label="the address" testid="remote-setup-url" />
        <a href={data.setup_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline min-h-[48px] touch-manipulation">
          Open it <ExternalLink className="w-3.5 h-3.5" />
        </a>
        <p className="text-xs text-muted-foreground">Or in PowerShell as administrator:</p>
        <CopyLine text={`irm ${base}/remote-api/windows/install.ps1 | iex`} label="the command" testid="remote-command" />
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium flex items-center gap-2"><TabletSmartphone className="w-4 h-4" /> Android tablets</p>
        <p className="text-sm text-muted-foreground">
          In the Macaroonie app, tap five times in the top left corner, then <b>Remote support</b>: it shows the code.
          To be controlled (not just seen), the tablet also needs Macaroonie switched on in its accessibility settings: the app takes you there.
        </p>
      </div>
    </Section>
  )
}

function Sessions({ data }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('remote_access')
  const end = useMutation({
    mutationFn: id => api.post(`/pos/remote/sessions/${id}/end`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['remote'] }),
  })
  const rows = data.sessions
  return (
    <Section title="Sessions" hint="Every session: who connected, to what, and how it ended. The last 100.">
      {!rows.length && <p className="text-sm text-muted-foreground">No sessions yet.</p>}
      <ErrorNote error={end.error} />
      <ul className="divide-y -my-2" data-testid="remote-sessions">
        {rows.map(s => (
          <li key={s.id} data-testid="remote-session" data-state={s.state} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
            <span className="tabular-nums text-muted-foreground w-36 shrink-0">
              {new Date(s.started_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
            </span>
            <span className="flex-1 min-w-[10rem]">
              <b>{s.started_by_name || 'Someone'}</b> to {s.agent_name}
              {s.view_only
                ? <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><Eye className="w-3 h-3" /> view only</span>
                : <span className="ml-2 inline-flex items-center gap-1 text-xs text-muted-foreground"><MousePointer2 className="w-3 h-3" /> control</span>}
            </span>
            <span className="text-xs text-muted-foreground" data-testid="remote-session-outcome">
              {s.state === 'ended'
                ? (s.accepted_at ? (minutes(s.accepted_at, s.ended_at) + ', ') : '') + endReasonText(s.end_reason).toLowerCase()
                : s.state === 'asking' ? 'asking now' : 'connected now'}
            </span>
            {s.state !== 'ended' && canManage && (
              <Btn className={BTN} onClick={() => end.mutate(s.id)} disabled={end.isPending} data-testid="remote-session-end">
                <Unplug className="w-4 h-4" /> End
              </Btn>
            )}
          </li>
        ))}
      </ul>
    </Section>
  )
}

const CONSENT_OPTIONS = [
  { value: 'ask', label: 'Ask first' },
  { value: 'unattended', label: 'Don\'t ask' },
]
const consentHint = c => c === 'ask'
  ? 'The device asks the person at it to allow each session. Nobody there: nobody can connect.'
  : 'Sessions start without anyone at the device. It still shows who is connected, with a Stop button.'

function LinkModal({ venueId, data, preset, onClose }) {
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
  const ready = code.replace(/[^A-Za-z0-9]/g, '').length === 6 && (reusing || name.trim())
  return (
    <Modal title={reusing ? 'Link ' + reusing.name + ' again' : 'Link a device'} onClose={onClose}
      footer={<>
        <Btn variant="primary" className={BTN} disabled={!ready || link.isPending} onClick={() => link.mutate()} data-testid="remote-link-save">
          {link.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Link it
        </Btn>
        <Btn className={BTN} onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="The code the device shows">
        <input value={code} onChange={e => setCode(e.target.value.toUpperCase())} autoFocus maxLength={9} placeholder="ABC-123"
          data-testid="remote-code" autoCapitalize="characters" autoComplete="off" spellCheck={false}
          className={cn(inputCls, 'h-14 text-2xl font-mono tracking-widest text-center')} />
      </Field>
      {existing.length > 0 && (
        <Field label="Link it as" group>
          <select value={agentId} onChange={e => setAgentId(e.target.value)} className={cn(inputCls, BTN)} data-testid="remote-link-as">
            <option value="">A new device</option>
            {existing.map(a => <option key={a.id} value={a.id}>{a.name}{a.removed_at ? ' (removed)' : ''} (keeps its name and settings)</option>)}
          </select>
        </Field>
      )}
      {!reusing && (
        <>
          <Field label="Name">
            <input value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="e.g. Back office PC, Bar tablet"
              data-testid="remote-name" className={cn(inputCls, BTN)} />
          </Field>
          <Field label="Before someone connects" hint={consentHint(consent)} group>
            <Segmented value={consent} onChange={setConsent} options={CONSENT_OPTIONS} />
          </Field>
        </>
      )}
      <ErrorNote error={link.error} />
    </Modal>
  )
}

function SettingsModal({ agent, onClose, onLinkAgain }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState(agent.name)
  const [consent, setConsent] = useState(agent.consent)
  const done = () => { qc.invalidateQueries({ queryKey: ['remote'] }); onClose() }
  const save = useMutation({ mutationFn: () => api.patch(`/pos/remote/agents/${agent.id}`, { name: name.trim(), consent }), onSuccess: done })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/remote/agents/${agent.id}`), onSuccess: done })
  const changed = name.trim() !== agent.name || consent !== agent.consent
  return (
    <Modal title={agent.name} onClose={onClose}
      footer={<>
        <Btn variant="primary" className={BTN} disabled={!changed || !name.trim() || save.isPending} onClick={() => save.mutate()} data-testid="remote-settings-save">Save</Btn>
        <Btn className={BTN} onClick={onClose}>Cancel</Btn>
      </>}>
      <Field label="Name">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={60} className={cn(inputCls, BTN)} data-testid="remote-settings-name" />
      </Field>
      <Field label="Before someone connects" hint={consentHint(consent)} group>
        <Segmented value={consent} onChange={setConsent} options={CONSENT_OPTIONS} />
      </Field>
      <p className="text-xs text-muted-foreground">{CONSENT_NAMES[agent.consent]} now.</p>
      <div className="border-t pt-4 space-y-3">
        <div>
          <p className="text-sm font-medium">A new code</p>
          <p className="text-xs text-muted-foreground mb-2">For the same PC or tablet linked again (after Disconnect on it, or set up again): it keeps its name and settings.</p>
          <Btn className={BTN} onClick={() => onLinkAgain(agent)} data-testid="remote-link-again">Link it again</Btn>
        </div>
        <div>
          <p className="text-sm font-medium">Remove</p>
          <p className="text-xs text-muted-foreground mb-2">Its link stops at once and a session going on ends. Its sessions stay in the record.</p>
          <ConfirmDelete label="Remove this device" confirmLabel="Yes, remove it" onConfirm={() => remove.mutate()} disabled={remove.isPending} />
        </div>
      </div>
      <ErrorNote error={save.error || remove.error} />
    </Modal>
  )
}
