// src/pages/Integrations.jsx
//
// Integrations (/integrations): other tills whose sales Macaroonie keeps
// (docs/SALES_IMPORT.md, migrations 288 to 294). Each connection (a
// Loyverse or Square account; Simphony later) with its status, last sync,
// webhook and venues: each venue's store or location, trading day start,
// history import progress and the checks stored. Sync now and Fetch history
// queue the background sync; nothing is read from the other till in the
// page's requests but the token check and the location list.
//
// Square (phase 5): a pasted access token per environment (production or
// sandbox), or Sign in with Square when the server has the OAuth app's
// settings (GET /api/square/oauth). Square sends the person back through
// the API's callback to here with ?square_code=&square_state=; the page
// hands both to POST /api/square/oauth/finish (the API checks the state is
// this tenant's and this person's) and clears them from the address.
// Square's webhook signature key can be pasted.
//
// Permissions (Cash reconciliation): View sees it, Manage syncs and fetches
// history, owners and admins with Manage set accounts, links, the webhook
// and pausing (the API's guards are the real check). The Cash Recon field
// mapping stays in Cash Recon settings > Loyverse (Loyverse only).

import { useState, useMemo, useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatDistanceToNow, format } from 'date-fns'
import { Loader2, Plus, Check, RefreshCw, Pencil, Trash2, Plug, Copy, History, Pause, Play, Link2, Shuffle, Settings2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useVenues } from '@/components/staff/shared'
import { DAY_STARTS } from '@/components/cashRecon/reconShared'
import { count, goneWords, importsSentence, keptWords, matchWords, speedWords } from '@/components/cashRecon/importWords'
import { Ask, Btn, Chip, EmptyPage, ErrorNote, Field, Note, PageHeader, Section, Segmented, ViewOnly, btnCls, inputCls } from '@/components/kit'
import { inRole } from '@/components/InRole'

const intoView = el => el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
const ago = at => at ? formatDistanceToNow(new Date(at), { addSuffix: true }) : 'never'
const day = d => d ? format(new Date(d + 'T12:00:00'), 'd MMM yyyy') : ''

function useIntegrations() {
  const api = useApi()
  return useQuery({
    queryKey: ['integrations'],
    queryFn: () => api.get('/integrations/connections'),
    // Poll while something is running or waiting, so progress shows.
    refetchInterval: q => {
      const list = q.state.data?.connections || []
      const busy = list.some(c => c.syncing || c.sync_requested || c.venues.some(v => v.history.started && !v.history.done_at))
      return busy ? 5000 : false
    },
  })
}

function Integrations() {
  const perm = usePermission('cash_recon')
  const canSetup = perm.canManage && perm.isOwnerOrAdmin
  const { data, isLoading, error } = useIntegrations()
  const [adding, setAdding] = useState(false)
  const connections = data?.connections || []
  const signIn = useSquareReturn()

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Sales imports" says={data && perm.canView ? importsSentence(connections, ago) : 'Sales from your other tills, kept here.'}>
        <ViewOnly perm={perm} />
        {canSetup && !adding && <Btn kind="main" onClick={() => setAdding(true)}><Plus className="w-4 h-4" /> Connect a till</Btn>}
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
        {perm.canManage && !perm.isOwnerOrAdmin && (
          <Note tone="info">You can fetch sales and past sales. Connecting a till and linking a venue is for owners and admins.</Note>
        )}

        {signIn.state !== 'idle' && (
          <Section bodyClass="p-4 space-y-3" title="Sign in with Square">
            {signIn.state === 'busy' && <p className="text-sm flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Connecting your Square account…</p>}
            {signIn.state === 'error' && <ErrorNote error={signIn.error} />}
            {signIn.state === 'done' && (
              <>
                <Note tone="done">Square is connected. Now link a venue to one of its locations below.</Note>
                <WebhookShown result={signIn.result?.webhook} system="square" />
              </>
            )}
            {signIn.state !== 'busy' && <Btn onClick={signIn.clear} className="w-fit">Close</Btn>}
          </Section>
        )}
        {adding && <div ref={intoView}><ConnectForm onDone={() => setAdding(false)} /></div>}
        {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />}
        <ErrorNote error={error} />
        {!isLoading && !error && perm.canView && connections.length === 0 && !adding && (
          <EmptyPage icon={Plug} title="No other till is connected"
            text={'Do you also take sales on Loyverse or Square? Connect it and every sale is kept here, to the penny. Loyverse can fill the cash-up too.' + (canSetup ? '' : ' An owner or admin can connect one.')}>
            {canSetup && <Btn kind="main" onClick={() => setAdding(true)}><Plus className="w-4 h-4" /> Connect a till</Btn>}
          </EmptyPage>
        )}
        {connections.map(c => (
          <ConnectionCard key={c.id} conn={c} canManage={perm.canManage} canSetup={canSetup} />
        ))}
        </div>
      </div>
    </div>
  )
}

export default inRole('cash_recon', 'Sales imports', Integrations)

// ── Connect ──────────────────────────────────────────────────────────────────

const LABEL = { loyverse: 'Loyverse', square: 'Square' }
const ENVIRONMENTS = [['production', 'The real one, with your sales'], ['sandbox', 'A Square test account (sandbox)']]

/**
 * After Sign in with Square, Square sends the person to the API's
 * /api/square/oauth/callback, which sends them on here with
 * ?square_code=&square_state= (or square_error=): Auth0's sign-in would take
 * a plain ?code=&state= as its own. They go to the API once, and the
 * address is cleared so a reload doesn't send them again.
 */
function useSquareReturn() {
  const api = useApi()
  const qc = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [s, setS] = useState({ state: 'idle' })
  const sent = useRef(false)
  const code = params.get('square_code')
  const state = params.get('square_state')
  const denied = params.get('square_error')
  useEffect(() => {
    if (sent.current || (!code && !denied)) return
    sent.current = true
    setParams({}, { replace: true })
    if (denied || !state) {
      setS({ state: 'error', error: 'Square didn\'t connect the account' + (denied ? ' (' + (params.get('square_error_description') || denied) + ')' : '') + '. Try again.' })
      return
    }
    setS({ state: 'busy' })
    api.post('/square/oauth/finish', { code, state })
      .then(r => { setS({ state: 'done', result: r }); qc.invalidateQueries({ queryKey: ['integrations'] }) })
      .catch(e => setS({ state: 'error', error: e.message }))
  }, [code, state, denied]) // eslint-disable-line react-hooks/exhaustive-deps
  return { ...s, clear: () => setS({ state: 'idle' }) }
}

function ConnectForm({ onDone }) {
  const api = useApi()
  const qc = useQueryClient()
  const [system, setSystem] = useState('loyverse')
  const [name, setName] = useState('')
  const [token, setToken] = useState('')
  const [environment, setEnvironment] = useState('production')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const [made, setMade] = useState(null)
  const { data: oauth } = useQuery({
    queryKey: ['square-oauth'],
    queryFn: () => api.get('/square/oauth'),
    enabled: system === 'square',
    staleTime: 5 * 60_000,
  })

  async function save() {
    setBusy(true); setError(null)
    try {
      const r = system === 'square'
        ? await api.post('/square/connections', { name: name.trim(), access_token: token.trim(), environment })
        : await api.post('/loyverse/connections', { name: name.trim(), access_token: token.trim() })
      qc.invalidateQueries({ queryKey: ['integrations'] })
      qc.invalidateQueries({ queryKey: ['loyverse-connections'] })
      if (r.webhook && !r.webhook.registered) setMade(r)
      else onDone()
    } catch (e) { setError(e.message) }
    setBusy(false)
  }

  async function signIn() {
    setBusy(true); setError(null)
    try {
      const r = await api.post('/square/oauth/start', { name: name.trim() || 'Square' })
      window.location.assign(r.url)
    } catch (e) { setError(e.message); setBusy(false) }
  }

  if (made) {
    return (
      <Section bodyClass="p-4 space-y-3" title="Connected">
        <WebhookShown result={made.webhook} system={system} />
        <Btn kind="main" onClick={onDone} className="w-fit">Done</Btn>
      </Section>
    )
  }

  const label = LABEL[system]
  return (
    <Section bodyClass="p-4 space-y-3" title="Connect a till">
      <Segmented value={system} label="Which till" testid="till-kind" onChange={k => { setSystem(k); setError(null) }}
        options={Object.entries(LABEL).map(([value, label]) => ({ value, label }))} />
      <Field label="Name">
          <input value={name} onChange={e => setName(e.target.value)} placeholder={'e.g. Main ' + label + ' account'} className={inputCls} />
        </Field>
      {system === 'square' && oauth?.available && (
        <div className="rounded-xl border bg-muted/30 p-3 space-y-2">
          <p className="text-sm">Sign in to Square and allow Macaroonie to read your items and orders. You come back here when it&apos;s done.</p>
          <Btn kind="main" busy={busy} onClick={signIn} disabled={busy} className="w-fit">
             Sign in with Square
          </Btn>
          <p className="text-xs text-muted-foreground">Or paste an access token below.</p>
        </div>
      )}
      {system === 'square' && oauth && !oauth.available && (
        <p className="text-xs text-muted-foreground leading-relaxed" data-testid="square-oauth-off">
          Signing in with Square isn&apos;t set up yet, so paste an access token instead.
        </p>
      )}
      {system === 'square' && (
        <Field label="Which Square account">
          <select value={environment} onChange={e => setEnvironment(e.target.value)} className={inputCls}>
            {ENVIRONMENTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </Field>
      )}
      <Field label="Access token">
          <input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)}
          placeholder={'Paste the token from ' + label} className={inputCls} />
        </Field>
      {system === 'loyverse' ? (
        <p className="text-xs text-muted-foreground leading-relaxed">
          In the Loyverse Back Office open <strong>Integrations &gt; Access tokens</strong>, add a token and paste it
          here. It is checked with Loyverse before it is saved and is never shown again.
        </p>
      ) : (
        <p className="text-xs text-muted-foreground leading-relaxed">
          On Square&apos;s Developer Dashboard open your application, then <strong>Credentials</strong>, and copy the
          access token for the account chosen above. It is checked with Square before it is saved and is never shown again.
        </p>
      )}
      <ErrorNote error={error} />
      <div className="flex gap-2">
        <Btn kind="main" busy={busy} onClick={save} disabled={!name.trim() || token.trim().length < 8 || busy}>Check and connect</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
      </div>
    </Section>
  )
}

function WebhookShown({ result, system = 'loyverse' }) {
  const [copied, setCopied] = useState(false)
  if (!result) return null
  const label = LABEL[system] || 'the till'
  const where = system === 'square'
    ? 'add a webhook subscription in Square\'s Developer Dashboard with this address and the events order.created, order.updated and catalog.version.updated, then paste its signature key on this connection'
    : 'add this address as a webhook for receipts in Loyverse'
  return (
    <div className="rounded-xl bg-muted p-3 space-y-2">
      {result.registered
        ? <Note tone="done">{label} now sends each sale as it happens. New ones show here within a minute or two.</Note>
        : (
          <p className="text-sm">
            {label} didn&apos;t take the address{result.error ? ' (' + result.error + ')' : ''}, so sales arrive every
            15 minutes. To have them sooner, {where}. The address is shown only now, so copy it first.
          </p>
        )}
      {result.url && (
        <div className="flex flex-wrap items-center gap-2">
          <code className="text-xs break-all flex-1 min-w-[200px] rounded-lg border bg-background px-2 py-2">{result.url}</code>
          <Btn onClick={() => { navigator.clipboard?.writeText(result.url).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000) }).catch(() => {}) }}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy'}
          </Btn>
        </div>
      )}
    </div>
  )
}

// ── A connection ─────────────────────────────────────────────────────────────

function Status({ conn }) {
  const [tone, label] = conn.status === 'paused' ? ['plain', 'Paused']
    : conn.status === 'error' || conn.last_sync_error ? ['late', 'Needs a look']
    : conn.syncing ? ['info', 'Fetching sales']
    : conn.late ? ['due', 'Late']
    : ['done', 'Working']
  return <Chip tone={tone} testid="connection-status">{label}</Chip>
}

function ConnectionCard({ conn: c, canManage, canSetup }) {
  const api = useApi()
  const qc = useQueryClient()
  const [mode, setMode] = useState(null)        // null | 'rename' | 'token' | 'remove' | 'link' | 'signature'
  const [settings, setSettings] = useState(false)
  const open = m => { setMode(m); setNote(null) }
  const [name, setName] = useState(c.name)
  const [token, setToken] = useState('')
  const [sigKey, setSigKey] = useState('')
  const square = c.system === 'square'
  const label = c.system_label || LABEL[c.system] || c.system
  const [busy, setBusy] = useState(null)
  const [note, setNote] = useState(null)
  const [webhook, setWebhook] = useState(null)
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['integrations'] })
    qc.invalidateQueries({ queryKey: ['loyverse-connections'] })
    qc.invalidateQueries({ queryKey: ['loyverse-link'] })
  }

  async function run(what, fn) {
    setBusy(what); setNote(null)
    try { await fn() } catch (e) { setNote({ error: true, text: e.message }) }
    setBusy(null)
  }

  const lastWorked = c.last_sync_ok_at ? 'Last fetched ' + ago(c.last_sync_ok_at) : 'Nothing fetched yet'
  const account = [c.business_name, c.currency, square && c.environment === 'sandbox' && 'test account'].filter(Boolean).join(', ')
  const signedIn = c.auth_kind === 'oauth'
    ? 'Signed in with Square' + (c.token_expires_at ? ', renewed before ' + format(new Date(c.token_expires_at), 'd MMM yyyy') : '')
    : 'Access token' + (c.token_hint ? ' ending ' + c.token_hint : '')

  return (
    <Section testid="connection" bodyClass="p-4 space-y-4"
      title={<span className="flex items-center gap-2 flex-wrap">{c.name} <Status conn={c} /></span>}
      hint={[label + (account ? ': ' + account : ''), lastWorked + (c.sync_requested && !c.syncing ? ', another is queued' : '')].join('. ')}
      actions={canManage && c.status !== 'paused' && (
        <Btn busy={busy === 'sync'} disabled={!!busy} onClick={() => run('sync', async () => { await api.post(`/integrations/connections/${c.id}/sync`, {}); setNote({ text: 'Fetching sales now. It carries on if you leave this page.' }); refresh() })}>
          {!(busy === 'sync') && <RefreshCw className="w-4 h-4" />} Fetch sales now
        </Btn>
      )}
    >
      {c.last_sync_error && <Note tone="late">{c.last_sync_error}</Note>}
      {c.late && !c.last_sync_error && (
        <Note>Nothing fetched for over 50 minutes. It keeps trying every 15 minutes.</Note>
      )}
      {note && (note.error ? <ErrorNote error={note.text} /> : <Note tone="done">{note.text}</Note>)}

      <VenueList conn={c} canManage={canManage} canSetup={canSetup} onChanged={refresh} />

      <div className="flex flex-wrap items-center gap-3">
        <Link to={'/integrations/mapping?connection=' + c.id} className={btnCls('plain')}>
          <Shuffle className="w-4 h-4" /> Item mapping
        </Link>
        <span className="text-sm text-muted-foreground" data-testid="mapping-summary">{matchWords(c.mapping)}</span>
      </div>

      {canSetup && mode !== 'link' && (
        <div className="flex flex-wrap gap-2 border-t pt-3">
          <Btn onClick={() => open('link')}><Link2 className="w-4 h-4" /> Link a venue</Btn>
          <Btn kind="quiet" aria-expanded={settings} onClick={() => { setSettings(x => !x); setMode(null) }}>
            <Settings2 className="w-4 h-4" /> Connection settings
          </Btn>
        </div>
      )}
      {mode === 'link' && <LinkForm conn={c} onDone={() => { setMode(null); refresh() }} />}

      {canSetup && settings && (
        <div className="rounded-xl bg-muted p-4 space-y-4" data-testid="connection-settings">
          <SettingRow title="Name" says={c.name} action={mode !== 'rename' && <Btn onClick={() => { setName(c.name); open('rename') }}><Pencil className="w-4 h-4" /> Rename</Btn>}>
            {mode === 'rename' && (
              <div className="flex flex-wrap gap-2">
                <input value={name} onChange={e => setName(e.target.value)} aria-label="Name" className={cn(inputCls, 'flex-1 min-w-[200px]')} />
                <Btn kind="main" busy={busy === 'rename'} disabled={!name.trim() || !!busy} onClick={() => run('rename', async () => { await api.patch(`/integrations/connections/${c.id}`, { name: name.trim() }); setMode(null); refresh() })}>
                  Save
                </Btn>
                <Btn onClick={() => setMode(null)}>Cancel</Btn>
              </div>
            )}
          </SettingRow>

          <SettingRow title={'Access to ' + label} says={signedIn} testid="connection-access"
            action={mode !== 'token' && <>
              <Btn busy={busy === 'check'} disabled={!!busy} onClick={() => run('check', async () => {
                const r = await api.post(`/${c.system}/connections/${c.id}/test`)
                setNote(r.ok ? { text: label + ' still lets Macaroonie in.' } : { error: true, text: r.error })
                refresh()
              })}>Check it works</Btn>
              <Btn onClick={() => { setToken(''); open('token') }}>Replace token</Btn>
            </>}>
            {mode === 'token' && (
              <div className="space-y-2">
                <Field label="New access token"
                  hint={square && c.auth_kind === 'oauth' ? 'A pasted token takes the place of the Square sign-in for this account.' : 'Checked before it is saved, and never shown again.'}>
                  <input type="password" autoComplete="off" value={token} onChange={e => setToken(e.target.value)} placeholder={'Paste the token from ' + label} className={inputCls} />
                </Field>
                <div className="flex gap-2">
                  <Btn kind="main" busy={busy === 'token'} disabled={token.trim().length < 8 || !!busy} onClick={() => run('token', async () => { await api.patch(`/${c.system}/connections/${c.id}`, { access_token: token.trim() }); setMode(null); refresh() })}>
                    Check and replace
                  </Btn>
                  <Btn onClick={() => setMode(null)}>Cancel</Btn>
                </div>
              </div>
            )}
          </SettingRow>

          <SettingRow title="How fast sales arrive" says={speedWords(c, label, ago)}
            action={<>
              {square && c.webhook.set && mode !== 'signature' && <Btn disabled={!!busy} onClick={() => { setSigKey(''); open('signature') }}>Signature key</Btn>}
              <Btn busy={busy === 'webhook'} disabled={!!busy} onClick={() => run('webhook', async () => { setWebhook(await api.post(`/integrations/connections/${c.id}/webhook`, {})); refresh() })}>
                New address
              </Btn>
            </>}>
            {webhook && <WebhookShown result={webhook} system={c.system} />}
            {mode === 'signature' && (
              <div className="space-y-2">
                <Field label="Square's signature key" hint="It proves each message really comes from Square. Kept sealed, never shown again.">
                  <input type="password" autoComplete="off" value={sigKey} onChange={e => setSigKey(e.target.value)}
                    placeholder="Paste it from the webhook subscription in Square" className={inputCls} />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Btn kind="main" disabled={sigKey.trim().length < 8 || !!busy} onClick={() => run('sig', async () => { await api.patch(`/square/connections/${c.id}`, { signature_key: sigKey.trim() }); setMode(null); setNote({ text: 'Signature key saved.' }); refresh() })}>
                    Save key
                  </Btn>
                  {c.webhook.signed && (
                    <Btn disabled={!!busy} onClick={() => run('sig', async () => { await api.patch(`/square/connections/${c.id}`, { signature_key: null }); setMode(null); refresh() })}>
                      Remove key
                    </Btn>
                  )}
                  <Btn onClick={() => setMode(null)}>Cancel</Btn>
                </div>
              </div>
            )}
          </SettingRow>

          <SettingRow title={c.status === 'paused' ? 'Paused' : 'Pause it'}
            says={c.status === 'paused' ? 'No sales are fetched until you start it again.' : 'Stops fetching sales. What is kept stays.'}
            action={<Btn disabled={!!busy} onClick={() => run('pause', async () => { await api.patch(`/integrations/connections/${c.id}`, { status: c.status === 'paused' ? 'active' : 'paused' }); refresh() })}>
              {c.status === 'paused' ? <><Play className="w-4 h-4" /> Start again</> : <><Pause className="w-4 h-4" /> Pause</>}
            </Btn>} />

          {mode === 'remove' ? (
            <Ask title={'Disconnect ' + c.name + '?'} yes="Yes, disconnect" busy={busy === 'remove'} testid="disconnect" onNo={() => setMode(null)}
              text={goneWords(c)}
              onYes={() => run('remove', async () => { await api.delete(`/integrations/connections/${c.id}`); setMode(null); refresh() })} />
          ) : (
            <Btn onClick={() => open('remove')}><Trash2 className="w-4 h-4" /> Disconnect</Btn>
          )}
        </div>
      )}
    </Section>
  )
}

/** One setting of a connection: what it is, how it stands, its buttons, and its form under it. */
function SettingRow({ title, says, action, children, testid }) {
  return (
    <div className="space-y-2" data-testid={testid}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex-1 min-w-[12rem]">
          <p className="text-sm font-semibold">{title}</p>
          <p className="text-sm text-muted-foreground">{says}</p>
        </div>
        {action && <div className="flex flex-wrap gap-2">{action}</div>}
      </div>
      {children}
    </div>
  )
}

// ── Its venues ───────────────────────────────────────────────────────────────

function VenueList({ conn: c, canManage, canSetup, onChanged }) {
  if (!c.venues.length) {
    return <p className="text-sm text-muted-foreground">No venue is linked yet, so no sales are kept. Link a venue to its {c.system === 'square' ? 'Square location' : 'Loyverse store'}.</p>
  }
  return (
    <div className="divide-y rounded-xl border">
      {c.venues.map(v => <VenueRow key={v.venue_id} conn={c} v={v} canManage={canManage} canSetup={canSetup} onChanged={onChanged} />)}
    </div>
  )
}

function VenueRow({ conn: c, v, canManage, canSetup, onChanged }) {
  const api = useApi()
  const [mode, setMode] = useState(null)        // null | 'history' | 'unlink' | 'edit'
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const h = v.history
  const pct = Math.round((h.progress || 0) * 100)

  async function run(fn) {
    setBusy(true); setError(null)
    try { await fn(); setMode(null); onChanged() } catch (e) { setError(e.message) }
    setBusy(false)
  }

  const place = c.system === 'square' ? 'location' : 'store'
  return (
    <div className="p-4 space-y-3" data-testid="linked-venue">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 basis-[14rem]">
          <p className="text-sm font-semibold">{v.venue_name}</p>
          <p className="text-sm text-muted-foreground">{keptWords(v, day)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">
            {c.system_label} {place} {v.store_name || v.store_id}. A day starts at {v.day_starts_at}.
          </p>
        </div>
        {!mode && (canManage || canSetup) && (
          <div className="flex flex-wrap gap-2">
            {c.system === 'loyverse' && <Link to={`/cash-recon?venue=${v.venue_id}`} className={btnCls('plain')}>Open cash-up</Link>}
            {canSetup && <Btn onClick={() => setMode('edit')}><Pencil className="w-4 h-4" /> Change</Btn>}
          </div>
        )}
      </div>

      {(!h.done_at || mode === 'edit') && (
        <div className="space-y-1">
          <div className="flex items-center justify-between gap-3 text-sm">
            <span>Past sales, 13 months back</span>
            <span className="text-muted-foreground">
              {!h.started ? 'Not fetched' : h.done_at ? 'Fetched ' + ago(h.done_at) + ', ' + count(h.count, 'receipt') : pct + '%, ' + count(h.count, 'receipt') + ' so far'}
            </span>
          </div>
          <div className="h-2 rounded-full bg-muted overflow-hidden" role="progressbar" aria-label="Past sales fetched" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100}>
            <div className={cn('h-full', h.done_at ? 'bg-green-600' : 'bg-primary')} style={{ width: (h.started ? Math.max(pct, 2) : 0) + '%' }} />
          </div>
        </div>
      )}

      <ErrorNote error={error} />
      {!mode && canManage && c.status !== 'paused' && !(h.started && !h.done_at) && (
        <Btn kind="quiet" onClick={() => setMode('history')}><History className="w-4 h-4" /> Fetch past sales{h.done_at ? ' again' : ''}</Btn>
      )}
      {mode === 'history' && (
        <Ask title={'Fetch the last 13 months of ' + v.venue_name + "'s receipts" + (h.done_at ? ' again?' : '?')} yes="Yes, fetch" danger={false} busy={busy} onNo={() => setMode(null)}
          text="Receipts already kept are updated, not doubled. It carries on if you leave this page."
          onYes={() => run(() => api.post(`/integrations/connections/${c.id}/venues/${v.venue_id}/history`, {}))} />
      )}
      {mode === 'edit' && (
        <LinkForm conn={c} venue={v} onDone={() => { setMode(null); onChanged() }} onUnlink={() => setMode('unlink')} />
      )}
      {mode === 'unlink' && (
        <Ask title={'Unlink ' + v.venue_name + ' from ' + c.system_label + '?'} yes="Yes, unlink" busy={busy} onNo={() => setMode(null)}
          text={'No more of its sales are fetched' + (c.system === 'loyverse' ? ', and how they fill the cash-up is forgotten' : '') + '. The receipts already kept stay.'}
          onYes={() => run(() => api.delete(`/integrations/connections/${c.id}/venues/${v.venue_id}`))} />
      )}
    </div>
  )
}

/** Link a venue to a store (or change a link): venue, store, day start, one Save. */
function LinkForm({ conn: c, venue = null, onDone, onUnlink }) {
  const api = useApi()
  const { data: venues = [] } = useVenues()
  const [venueId, setVenueId] = useState(venue?.venue_id || '')
  const [storeId, setStoreId] = useState(venue?.store_id || '')
  const [dayStart, setDayStart] = useState(venue?.day_starts_at || '00:00')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(null)
  const { data: located, isLoading, error: storesError } = useQuery({
    queryKey: ['integration-locations', c.id],
    queryFn: () => api.get(`/integrations/connections/${c.id}/locations`),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const linked = useMemo(() => new Set(c.venues.map(v => v.venue_id)), [c.venues])
  const choices = venues.filter(v => v.id === venue?.venue_id || !linked.has(v.id))
  const stores = located?.locations || []
  const place = c.system === 'square' ? 'location' : 'store'

  async function save() {
    setBusy(true); setError(null)
    try {
      await api.put(`/integrations/connections/${c.id}/venues/${venueId}`, { location_id: storeId, day_starts_at: dayStart })
      onDone()
    } catch (e) { setError(e.message) }
    setBusy(false)
  }

  return (
    <div className="rounded-xl bg-muted p-4 space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Venue">
          <select value={venueId} disabled={!!venue} onChange={e => setVenueId(e.target.value)} className={inputCls}>
            <option value="">Choose…</option>
            {choices.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
        </Field>
        <Field label={c.system_label + ' ' + place}>
          <select value={storeId} onChange={e => setStoreId(e.target.value)} className={inputCls} disabled={isLoading}>
            <option value="">{isLoading ? 'Loading…' : 'Choose a ' + place + '…'}</option>
            {stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="A day starts at">
          <select value={dayStart} onChange={e => setDayStart(e.target.value)} className={inputCls}>
            {DAY_STARTS.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </Field>
      </div>
      <p className="text-sm text-muted-foreground">
        Do you trade past midnight? Pick the hour a new day starts, for example 04:00, and later sales count on the day
        before. {venue ? 'Changing the ' + place + ' fetches its last 13 months.' : 'Its last 13 months of sales are fetched too.'}
      </p>
      <ErrorNote error={storesError || error} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" busy={busy} disabled={!venueId || !storeId || busy} onClick={save}>{venue ? 'Save' : 'Link it'}</Btn>
        <Btn onClick={onDone}>Cancel</Btn>
        {onUnlink && <Btn onClick={onUnlink} className="ml-auto">Unlink</Btn>}
      </div>
    </div>
  )
}
