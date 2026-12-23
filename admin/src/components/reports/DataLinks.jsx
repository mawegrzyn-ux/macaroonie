// src/components/reports/DataLinks.jsx
//
// Data links (docs/REPORTS.md 15, migration 256): addresses other apps read a
// report's current figures from, with a key shown once. Owners and admins with
// Manage on Reports make and change them (routes/reportDataLinks.js).
//
// Switching one off, a new key and deleting one all stop the apps reading it,
// so each asks first. While a new key is on screen, closing the window asks
// too: it isn't shown again.

import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Check as Tick, Copy, KeyRound, Loader2, Plus, Trash2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Check, Chip, DateButton, EmptyPage, Field, IconBtn, Modal, Note, inputCls } from '@/components/kit'
import { Problems, retryUnlessRefused } from '@/components/reports/shared'
import { cn } from '@/lib/utils'

const STATES = { on: { tone: 'done', label: 'On' }, off: { tone: 'plain', label: 'Switched off' }, expired: { tone: 'due', label: 'Ran out' } }

const whenText = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })

function CopyButton({ text, testid, label = 'Copy' }) {
  const [said, setSaid] = useState(null)   // 'done' | 'failed'
  const copy = async () => {
    try { await navigator.clipboard.writeText(text); setSaid('done'); setTimeout(() => setSaid(null), 2000) } catch { setSaid('failed') }
  }
  return (
    <>
      <Btn onClick={copy} data-testid={testid}>
        {said === 'done' ? <Tick className="w-4 h-4" /> : <Copy className="w-4 h-4" />}{said === 'done' ? 'Copied' : label}
      </Btn>
      {said === 'failed' && <span className="basis-full text-xs break-all" role="alert">This browser didn't copy it. Select it here: <code>{text}</code></span>}
    </>
  )
}

// The key, once: after making a link or a new key.
function KeyShown({ link, keyText, onDone }) {
  const code = 'block break-all rounded-lg bg-background border px-3 py-2 text-xs text-foreground'
  return (
    <Note testid="link-key" className="py-3 space-y-2">
      <p className="font-semibold" role="alert">Copy the key now: it isn't shown again.</p>
      <p>The app sends it in an Authorization: Bearer header (or X-Report-Key). Anyone with the address and the key can read “{link.name}”.</p>
      <code className={code} data-testid="link-key-text">{keyText}</code>
      <code className={code} data-testid="link-key-url">{link.url}</code>
      <div className="flex flex-wrap gap-2 text-foreground">
        <CopyButton text={keyText} testid="link-key-copy" label="Copy the key" />
        <CopyButton text={link.url} testid="link-url-copy" label="Copy the address" />
        <Btn onClick={onDone} data-testid="link-key-done">I have it</Btn>
      </div>
    </Note>
  )
}

const QUESTIONS = {
  off: { title: 'Switch this link off?', text: 'Apps reading it get no figures until it is switched on again.', yes: 'Yes, switch it off' },
  key: { title: 'Make a new key?', text: 'The key it has now stops working at once: every app reading it needs the new one.', yes: 'Yes, make a new key' },
  delete: { title: 'Delete this link?', text: 'Apps reading it stop at once, and its address can\'t be used again.', yes: 'Yes, delete it' },
}

function LinkRow({ link, onChanged, onKey }) {
  const api = useApi()
  const [busy, setBusy] = useState(null)
  const [error, setError] = useState(null)
  const [asking, setAsking] = useState(null)   // 'off' | 'key' | 'delete'
  const path = '/reports/data-links/' + link.id
  const act = async (what, fn) => {
    setBusy(what); setError(null)
    try { await fn(); setAsking(null); onChanged() } catch (e) { setError(e) } finally { setBusy(null) }
  }
  const DO = {
    on: () => api.patch(path, { enabled: true }),
    off: () => api.patch(path, { enabled: false }),
    key: async () => { const r = await api.post(path + '/new-key', {}); onKey(r.link, r.key) },
    delete: () => api.delete(path),
  }
  const ask = what => { setError(null); setAsking(what) }
  const state = STATES[link.state] || STATES.off
  return (
    <li className="px-4 py-3 space-y-2" data-testid="link-row" data-id={link.id} data-state={link.state}>
      <div>
        <p className="text-sm font-semibold break-words flex flex-wrap items-center gap-2">{link.name} <Chip tone={state.tone}>{state.label}</Chip></p>
        <p className="text-xs text-muted-foreground mt-0.5">
          {link.uses ? 'Read ' + (link.uses === 1 ? 'once' : link.uses.toLocaleString('en-GB') + ' times') + ', last on ' + whenText(link.last_used_at) + '.' : 'Not read yet.'} Its key ends in {link.key_hint}. {link.rate_per_hour} calls an hour at most
          {link.expires_at ? ', until ' + new Date(link.expires_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : ''}.
          {link.open_params.length ? ' The app can set ' + link.open_params.join(', ') + '.' : ''}
          {link.personal ? ' It shows people\'s details.' : ''}
        </p>
      </div>
      {asking ? (
        <Ask {...QUESTIONS[asking]} testid={'link-' + asking} no={asking === 'delete' ? 'Keep it' : 'Cancel'} busy={busy === asking}
          onYes={() => act(asking, DO[asking])} onNo={() => setAsking(null)} />
      ) : (
        <div className="flex flex-wrap gap-2">
          <CopyButton text={link.url} testid="link-copy-url" label="Copy the address" />
          <Btn busy={busy === 'on'} disabled={!!busy} data-testid="link-toggle" onClick={() => (link.enabled ? ask('off') : act('on', DO.on))}>{link.enabled ? 'Switch off' : 'Switch on'}</Btn>
          <Btn disabled={!!busy} data-testid="link-new-key" onClick={() => ask('key')}><KeyRound className="w-4 h-4" /> New key</Btn>
          <Btn disabled={!!busy} data-testid="link-delete" onClick={() => ask('delete')}><Trash2 className="w-4 h-4" /> Delete</Btn>
        </div>
      )}
      <Problems error={error} title="That didn't work" />
    </li>
  )
}

function MakeLink({ reportId, spec, given, canPersonal, onDirty, onMade, onCancel }) {
  const api = useApi()
  const params = spec?.params || []
  const [name, setName] = useState('')
  const [open, setOpen] = useState(() => params.filter(p => p.type === 'period').map(p => p.key))
  const [rate, setRate] = useState('60')
  const [until, setUntil] = useState('')
  const [personal, setPersonal] = useState(false)
  const [state, setState] = useState({ busy: false, error: null })
  const rateNum = Number(rate)
  const rateOk = Number.isInteger(rateNum) && rateNum >= 1 && rateNum <= 3600
  const make = async () => {
    setState({ busy: true, error: null })
    try {
      const fixed = Object.fromEntries(params.filter(p => p.key in given).map(p => [p.key, given[p.key]]))
      const r = await api.post('/reports/' + encodeURIComponent(reportId) + '/data-links', {
        name: name.trim(), params: fixed, open_params: open, rate_per_hour: rateNum,
        expires_on: until || null, ...(canPersonal ? { personal } : {}),
      })
      onMade(r.link, r.key)
    } catch (error) {
      setState({ busy: false, error })
    }
  }
  return (
    <section className="rounded-xl bg-muted p-4 space-y-4" data-testid="link-make" onInput={() => onDirty(true)}>
      <h3 className="text-base font-bold">New data link</h3>
      <fieldset disabled={state.busy} className="space-y-4">
      <Field label="Name">
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="e.g. Power BI sales feed" data-testid="link-name" className={inputCls} />
      </Field>
      {params.length > 0 && (
        <Field group label="What the app may set in the address" hint="The rest stays as picked on this page.">
          <div className="grid sm:grid-cols-2 gap-x-4" data-testid="link-open">
            {params.map(p => (
              <div key={p.key} data-testid="link-open-param" data-key={p.key}>
                <Check label={p.label || p.key} checked={open.includes(p.key)} onChange={on => setOpen(o => (on ? [...o, p.key] : o.filter(k => k !== p.key)))} />
              </div>
            ))}
          </div>
        </Field>
      )}
      <div className="flex flex-wrap gap-4">
        <Field label="Calls an hour at most" error={!rateOk && 'A whole number from 1 to 3,600.'}>
          <input type="text" inputMode="numeric" value={rate} onChange={e => setRate(e.target.value.replace(/\D/g, ''))} data-testid="link-rate" className={cn(inputCls, 'w-28 tabular-nums')} />
        </Field>
        <Field group label="Last day it works">
          <span className="flex items-center gap-1" data-testid="link-until">
            <DateButton value={until} onChange={v => { setUntil(v); onDirty(true) }} label="Last day it works" placeholder="No last day" />
            {until && <IconBtn icon={X} label="No last day" onClick={() => setUntil('')} />}
          </span>
        </Field>
      </div>
      {canPersonal && (
        <Check checked={personal} onChange={setPersonal} testid="link-personal" label="Include people's details" hint="Names, emails and phone numbers. Not ticked, those columns are left out." />
      )}
      </fieldset>
      <Problems error={state.error} title="The link wasn't made" />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" onClick={make} busy={state.busy} disabled={!name.trim() || !rateOk} data-testid="link-make-go">Make the link</Btn>
        <Btn onClick={onCancel} disabled={state.busy} data-testid="link-make-cancel">Cancel</Btn>
      </div>
    </section>
  )
}

export function DataLinksWindow({ reportId, reportName, spec, given, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['report-data-links', reportId]
  const q = useQuery({
    queryKey: key, queryFn: () => api.get('/reports/data-links?report=' + encodeURIComponent(reportId)),
    retry: retryUnlessRefused, staleTime: 0, gcTime: 0,
  })
  const [making, setMaking] = useState(false)
  const [typed, setTyped] = useState(false)
  const [shown, setShown] = useState(null)   // { link, key }
  const refresh = () => qc.invalidateQueries({ queryKey: key })
  const start = on => { setMaking(on); setTyped(false) }
  const links = q.data?.links || []
  return (
    <Modal title={'Data links: ' + reportName} onClose={onClose} dirty={!!shown || (making && typed)}
      losing={shown ? 'The key isn\'t shown again. Without it the other app can\'t read this report.' : undefined}>
      <div className="space-y-4" data-testid="data-links">
        <p className="text-sm text-muted-foreground">
          An address other apps (Power BI, Google Sheets, your own systems) read this report's current figures from, as JSON or CSV. It runs with your access each time it is read.
        </p>
        {shown && <KeyShown key={shown.key} link={shown.link} keyText={shown.key} onDone={() => setShown(null)} />}
        <Problems error={q.error} title="The links couldn't be loaded" />
        {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
        {q.data && !links.length && !making && (
          <EmptyPage title="No data links yet" text="Make one for each app, so that you can stop one without the others." testid="links-none">
            <Btn kind="main" onClick={() => start(true)} data-testid="link-add"><Plus className="w-4 h-4" /> Make a data link</Btn>
          </EmptyPage>
        )}
        {links.length > 0 && (
          <ul className="rounded-xl border divide-y overflow-hidden" data-testid="links-list">
            {links.map(l => <LinkRow key={l.id} link={l} onChanged={refresh} onKey={(link, k) => setShown({ link, key: k })} />)}
          </ul>
        )}
        {making ? (
          <MakeLink reportId={reportId} spec={spec} given={given} canPersonal={!!q.data?.can_personal} onDirty={setTyped}
            onCancel={() => start(false)}
            onMade={(link, k) => { start(false); setShown({ link, key: k }); refresh() }} />
        ) : links.length > 0 && (
          <Btn onClick={() => start(true)} data-testid="link-add"><Plus className="w-4 h-4" /> Make a data link</Btn>
        )}
        <p className="text-sm text-muted-foreground">Never put a key in an email or a message.</p>
      </div>
    </Modal>
  )
}
