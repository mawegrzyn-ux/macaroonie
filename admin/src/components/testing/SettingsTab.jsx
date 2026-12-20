// src/components/testing/SettingsTab.jsx
//
// The Testing page's Settings tab (docs/TESTING.md, wave 1): the read-only
// GitHub key the test-runs job reads runs with, whether runs are being
// recorded, and what is mailed to platform admins. The key is checked with
// GitHub before it is saved and refused when it can change the repository;
// it is never sent back, only its last four characters. Only a platform admin
// signed in in person can save or remove it (not a connector token, not
// someone switched in on a shared device). GET/PUT/DELETE /api/platform/testing/github-key.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, CircleAlert, CircleCheck, KeyRound, Mail, Radio } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { WatchNotice } from './runParts'
import { ago, clock, day } from './words'

const WARN_DAYS = 14
/** The repository the key reads (api/src/testing/tools.js REPOSITORY). */
const REPOSITORY = 'mawegrzyn-ux/macaroonie'

/** "5 minutes ago", or "on 3 Dec 2026, 14:20" for an older time. */
const when = t => { const a = ago(t); return /ago$|^just now$/.test(a) ? a : 'on ' + a }

/** Midnight at the start of a time's day, here. */
const startOf = t => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d }

function Expiry({ at }) {
  if (!at) {
    return <span>GitHub did not say when it expires. A key with no expiry is never warned about: give the next one an expiry date.</span>
  }
  if (new Date(at) < Date.now()) return <span className="text-red-700 font-medium">It expired on {day(at)}. Save a new key: nothing is recorded until then.</span>
  // Calendar days from today to the day it expires (rounded: a clock change makes a day 23 or 25 hours).
  const days = Math.round((startOf(at) - startOf(Date.now())) / 86_400_000)
  const soon = days <= WARN_DAYS
  return (
    <span className={cn(soon && 'text-amber-800 font-medium')}>
      It expires on {day(at)}{days === 0 ? ', today' : days === 1 ? ', tomorrow' : ', in ' + days + ' days'}.
      {soon ? ' Make a new key on GitHub and save it here before then.' : ' Platform admins are mailed 14 days before.'}
    </span>
  )
}

function KeyCard({ info, isLoading, error, onRetry }) {
  const api = useApi()
  const qc = useQueryClient()
  const [draft, setDraft] = useState('')
  const [notice, setNotice] = useState(null) // { tone: 'ok' | 'error', text }
  const [confirmRemove, setConfirmRemove] = useState(false)
  const done = res => {
    qc.setQueryData(['testing-github-key'], res)
    qc.invalidateQueries({ queryKey: ['testing-tools'] })
    qc.invalidateQueries({ queryKey: ['testing-runs'] })
  }
  const save = useMutation({
    mutationFn: () => api.put('/platform/testing/github-key', { key: draft.trim() }),
    onSuccess: res => { setDraft(''); done(res); setNotice({ tone: 'ok', text: 'Key checked with GitHub and saved. Runs are read from GitHub within a minute.' }) },
    onError: err => setNotice({ tone: 'error', text: err.message }),
  })
  const remove = useMutation({
    mutationFn: () => api.delete('/platform/testing/github-key'),
    onSuccess: res => { setConfirmRemove(false); done(res); setNotice({ tone: 'ok', text: 'Key removed. Nothing more is recorded until a key is saved again; the runs already recorded stay.' }) },
    onError: err => { setConfirmRemove(false); setNotice({ tone: 'error', text: err.message }) },
  })
  const saved = info?.saved

  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid="github-key-card">
      <div className="px-5 py-3 section-head font-semibold text-sm flex items-center gap-2">
        <KeyRound className="w-4 h-4" aria-hidden="true" /> GitHub key (read-only)
      </div>
      <div className="p-5 space-y-4">
        {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" /> : error && !info ? (
          <div className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 flex flex-wrap items-center gap-2" role="alert" data-testid="github-key-error">
            <CircleAlert className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span className="flex-1 min-w-[200px]">Whether a key is saved could not be loaded: {error.message || 'the server did not answer'}.</span>
            <button type="button" onClick={onRetry} data-testid="github-key-retry"
              className="min-h-[48px] px-4 rounded-md border border-red-300 bg-background text-sm font-medium touch-manipulation">
              Try again
            </button>
          </div>
        ) : saved ? (
          <div className="text-sm space-y-1" data-testid="github-key-saved">
            <p>
              <span className="font-medium">A key is saved</span>, ending <span className="font-mono">{saved.hint}</span>.
              <span className="text-muted-foreground">{' '}Saved{saved.updated_by ? ' by ' + saved.updated_by : ''} {when(saved.updated_at)}.</span>
            </p>
            <p data-testid="github-key-expiry"><Expiry at={info.expires_at} /></p>
          </div>
        ) : (
          <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900 flex items-start gap-2" data-testid="github-key-none">
            <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <span>No key: nothing is recorded. The Tools and Runs tabs fill in once a read-only key is saved here.</span>
          </div>
        )}

        <form className="space-y-2" autoComplete="off"
          onSubmit={e => { e.preventDefault(); if (draft.trim()) { setNotice(null); save.mutate() } }}>
          <label className="block text-sm font-medium" htmlFor="github-key-input">{saved ? 'Replace the key' : 'Add a key'}</label>
          <div className="flex flex-wrap gap-2">
            <input id="github-key-input" type="password" autoComplete="new-password" spellCheck={false} maxLength={255}
              value={draft} onChange={e => setDraft(e.target.value)} data-testid="github-key-input"
              className="flex-1 min-w-[220px] rounded-md border bg-background px-3 min-h-[48px] text-sm font-mono touch-manipulation" />
            <button type="submit" disabled={!draft.trim() || save.isPending} data-testid="github-key-save"
              className="min-h-[48px] px-5 rounded-md bg-primary text-primary-foreground text-sm font-medium disabled:opacity-40 touch-manipulation">
              {save.isPending ? <span className="flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Checking</span> : 'Check and save'}
            </button>
          </div>
          <div className="text-xs text-muted-foreground space-y-1">
            <p data-testid="github-key-how">
              Make it on github.com, signed in as the account that owns <span className="font-mono">{REPOSITORY}</span>: your
              picture at the top right, Settings (your account's, not the repository's), Developer settings, Personal access
              tokens, Fine-grained tokens, Generate new token. Give it an expiry date; Resource owner
              {' '}<span className="font-mono">{REPOSITORY.split('/')[0]}</span>; Repository access
              {' '}<span className="font-mono">Only select repositories</span>, <span className="font-mono">{REPOSITORY}</span>;
              Repository permissions, Actions: <span className="font-mono">Read-only</span> (GitHub adds Metadata, read-only).
              Copy it when GitHub shows it: it is shown once. Help, under Testing: tools and runs, has each step.
            </p>
            <p>
              We check it with one small read before saving. A key that can change the repository (a classic key with the repo or
              workflow scope) is refused. It is kept sealed, never shown again here, never logged and never mailed. Only a platform
              admin signed in in person can save or remove it.
            </p>
          </div>
        </form>

        {notice && (
          <div className={cn('rounded-md border px-3 py-2 text-sm flex items-start gap-2',
            notice.tone === 'ok' ? 'border-green-300 bg-green-50 text-green-800' : 'border-red-300 bg-red-50 text-red-800')}
            role={notice.tone === 'ok' ? 'status' : 'alert'} data-testid="github-key-notice">
            {notice.tone === 'ok' ? <CircleCheck className="w-4 h-4 shrink-0 mt-0.5" /> : <CircleAlert className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{notice.text}</span>
          </div>
        )}

        {saved && (confirmRemove ? (
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-red-300 bg-red-50 px-3 py-1.5" data-testid="github-key-confirm">
            <span className="text-sm text-red-800">Remove it? Nothing more is recorded or mailed until a key is saved again.</span>
            <button type="button" onClick={() => remove.mutate()} disabled={remove.isPending} data-testid="github-key-remove-yes"
              className="min-h-[48px] px-4 rounded-md bg-destructive text-destructive-foreground text-sm font-medium touch-manipulation">
              {remove.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Yes, remove'}
            </button>
            <button type="button" onClick={() => setConfirmRemove(false)} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Cancel</button>
          </div>
        ) : (
          <button type="button" onClick={() => setConfirmRemove(true)} data-testid="github-key-remove"
            className="min-h-[48px] px-4 rounded-md border text-sm font-medium text-destructive hover:bg-destructive/10 touch-manipulation">
            Remove saved key
          </button>
        ))}
      </div>
    </section>
  )
}

function RecordingCard({ info }) {
  const w = info?.watch
  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid="github-recording-card">
      <div className="px-5 py-3 section-head font-semibold text-sm flex items-center gap-2">
        <Radio className="w-4 h-4" aria-hidden="true" /> Recording runs
      </div>
      <div className="p-5 space-y-3">
        <WatchNotice watch={w} />
        {w?.key_saved && (
          <dl className="grid grid-cols-1 sm:grid-cols-[12rem_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-muted-foreground">Last read from GitHub</dt>
            <dd>{w.polled_at ? ago(w.polled_at) : 'Not yet'}</dd>
            <dt className="text-muted-foreground">Mail counts runs from</dt>
            <dd>{w.watching_since ? clock(w.watching_since) + ' (when the key was saved)' : 'Not set'}</dd>
            <dt className="text-muted-foreground">GitHub reads left this hour</dt>
            <dd>{w.rate_remaining != null ? w.rate_remaining.toLocaleString('en-GB') : 'Not known yet'}</dd>
          </dl>
        )}
      </div>
    </section>
  )
}

const MAILS = [
  ['A tool fails on main after passing', 'once, when it flips; and once when it passes again'],
  ['A deploy fails', 'every failed deploy, and the next deploy that passes'],
  ['A run looks stuck', 'once, when it has not finished after its tool\'s time limit (CI 40 minutes, the simulator 30), on any branch'],
  ['The key expires within 14 days', 'once for each key'],
  ['A workflow is switched off on GitHub', 'once each time one is switched off'],
]

function MailCard() {
  return (
    <section className="rounded-xl border bg-background overflow-hidden" data-testid="github-mail-card">
      <div className="px-5 py-3 section-head font-semibold text-sm flex items-center gap-2">
        <Mail className="w-4 h-4" aria-hidden="true" /> What is mailed
      </div>
      <div className="p-5 space-y-3 text-sm">
        <p className="text-muted-foreground" data-testid="github-mail-rule">
          Every platform admin is mailed when something changes, never for each run. A tool's or a deploy's change counts only
          runs on main (not pull requests) that finished after the key was saved. A run that looks stuck is mailed on any
          branch, pull requests too. Runs from forks are never mailed about.
        </p>
        <dl className="grid grid-cols-1 sm:grid-cols-[18rem_1fr] gap-x-4 gap-y-2">
          {MAILS.map(([what, when]) => <div key={what} className="contents"><dt className="font-medium">{what}</dt><dd className="text-muted-foreground">{when}</dd></div>)}
        </dl>
      </div>
    </section>
  )
}

export default function SettingsTab() {
  const api = useApi()
  const { data: info, isLoading, error, refetch } = useQuery({
    queryKey: ['testing-github-key'],
    queryFn: () => api.get('/platform/testing/github-key'),
    refetchInterval: 60_000,
  })
  return (
    <div className="space-y-4" data-testid="testing-settings">
      <KeyCard info={info} isLoading={isLoading} error={error} onRetry={() => refetch()} />
      <RecordingCard info={info} />
      <MailCard />
    </div>
  )
}
