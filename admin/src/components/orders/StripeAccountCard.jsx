// src/components/orders/StripeAccountCard.jsx
//
// The group's Stripe account, in one of two ways a platform admin sets on
// the Platform page (GET /api/stripe stripe_mode, migration 332):
//   connect  Stripe Connect (migration 215): connect it, finish Stripe's
//            sign-up, see whether it can take payments, unlink. Stripe's own
//            sign-up page does the rest and sends the person back here
//            (?stripe=return, or ?stripe=refresh when its link ran out,
//            which makes a new one).
//   own      the group's own Stripe account: the owner or admin types its
//            secret (or restricted) key and publishable key; the API checks
//            them with Stripe and sets up payment notices on the account.
//            Only hints come back (the last four), never a key. No platform
//            fee is taken. Live keys are ready only once Stripe says the
//            account can take charges (own.charges_off, shown with what to
//            do); test keys take test payments anyway. A key Stripe refused
//            on Check again (own.key_refused: rolled or deleted) reads as
//            that, add the keys again, never as activation.
// Used by Ordering setup (Card (Stripe) at checkout), Store tech, Card
// machines (Stripe card machines through the group's account) and Gift
// vouchers > Settings (vouchers sold on the website). Every change is a
// button the person presses; removing the keys asks first.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, AlertTriangle, ExternalLink, Loader2, RefreshCw, Unlink, KeyRound, Trash2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'

const STALE_MS = 5 * 60_000

export function useStripeAccount() {
  const api = useApi()
  return useQuery({ queryKey: ['stripe-account'], queryFn: () => api.get('/stripe'), staleTime: 30_000 })
}

const WHAT = {
  terminal: 'card machine payments',
  vouchers: 'gift voucher sales on your website',
  ordering: 'card payments online',
}

export default function StripeAccountCard({ module = 'web_ordering_setup', purpose = 'ordering' }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage, isOwnerOrAdmin } = usePermission(module)
  const canChange = canManage && isOwnerOrAdmin
  const q = useStripeAccount()
  const s = q.data
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  const setData = d => qc.setQueryData(['stripe-account'], d)
  const own = s?.stripe_mode === 'own'

  // A refusal can still change what is stored (a refused own key, an account Stripe no
  // longer knows), so the card reads the account again after one.
  const refresh = useMutation({
    mutationFn: () => api.post('/stripe/refresh', {}),
    onSuccess: setData,
    onError: () => qc.invalidateQueries({ queryKey: ['stripe-account'] }),
  })
  const connect = useMutation({
    mutationFn: () => {
      const back = new URL(window.location.href)
      back.searchParams.delete('stripe')
      return api.post('/stripe/connect', { return_url: back.toString() })
    },
    onSuccess: r => { window.location.href = r.url },
  })
  const unlink = useMutation({
    mutationFn: () => api.delete('/stripe'),
    onSuccess: d => { setData(d); setConfirmUnlink(false); qc.invalidateQueries({ queryKey: ['ordering-settings'] }) },
  })

  // Back from Stripe: ask it how the sign-up went; an expired link makes a new one.
  // An account last checked over 5 minutes ago is checked again (either way).
  const handled = useRef(false)
  useEffect(() => {
    if (handled.current || !s) return
    const url = new URL(window.location.href)
    const flag = url.searchParams.get('stripe')
    if (flag && !own) {
      handled.current = true
      url.searchParams.delete('stripe')
      window.history.replaceState(null, '', url.pathname + url.search + url.hash)
      if (flag === 'refresh' && canChange) connect.mutate()
      else if (s.connected) refresh.mutate()
      return
    }
    const checked = own ? s.own?.checked_at : s.checked_at
    const linked = own ? s.own?.saved : s.connected
    if (linked && (!checked || Date.now() - new Date(checked).getTime() > STALE_MS)) {
      handled.current = true
      refresh.mutate()
    }
  }, [s, canChange, own])   // eslint-disable-line react-hooks/exhaustive-deps

  const busy = refresh.isPending || connect.isPending || unlink.isPending
  const error = refresh.error || connect.error || unlink.error
  const what = WHAT[purpose] || WHAT.ordering

  if (q.isLoading) return <div className="rounded-lg border p-4"><Loader2 className="w-4 h-4 animate-spin" /></div>
  if (q.error) return <p className="text-sm text-destructive">{q.error.message}</p>

  if (own) {
    return <OwnAccount s={s} what={what} purpose={purpose} canChange={canChange} refresh={refresh} setData={setData} />
  }

  return (
    <div className="rounded-lg border p-4 space-y-3" data-testid="stripe-account" data-mode="connect">
      <div className="flex items-start gap-3">
        <StatusIcon ready={s.ready} partly={s.connected} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" data-testid="stripe-account-state">{headline(s)}</p>
          <p className="text-xs text-muted-foreground mt-0.5">{explain(s, what)}</p>
          {s.connected && (
            <p className="text-xs text-muted-foreground mt-1">
              {s.account_name ? <span className="font-medium text-foreground">{s.account_name}</span> : null}
              {s.account_name ? ' · ' : ''}<span className="font-mono break-all">{s.account_id}</span>
              {s.mode === 'test' && <TestBadge />}
            </p>
          )}
        </div>
      </div>

      {!s.platform_ready && (
        <p className="text-xs rounded-md bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2" data-testid="stripe-platform-off">
          Stripe isn't switched on for this platform yet: a platform admin adds Stripe's keys on the{' '}
          <Link to="/platform?tab=payments" className="underline">Platform page, Payments</Link>.
        </p>
      )}

      {s.connected && s.charges_enabled && purpose !== 'terminal' && s.fee_percent > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="stripe-fee">
          The platform fee ({s.fee_percent}% of each {purpose === 'vouchers' ? 'voucher sale' : 'online order, not of tips'}) is taken from each payment by Stripe; refunds give it back.
        </p>
      )}

      <Domains s={s} purpose={purpose} />

      {error && <p className="text-sm text-destructive" data-testid="stripe-error">{error.message}</p>}

      <div className="flex flex-wrap gap-2">
        {canChange && s.platform_ready && (!s.connected || !s.charges_enabled || !s.details_submitted) && (
          <button type="button" onClick={() => connect.mutate()} disabled={busy} data-testid="stripe-connect"
            className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold touch-manipulation disabled:opacity-40">
            {connect.isPending ? 'Opening Stripe…' : s.connected ? 'Continue on Stripe' : 'Connect Stripe'}
          </button>
        )}
        {s.connected && (
          <button type="button" onClick={() => refresh.mutate()} disabled={busy} data-testid="stripe-refresh"
            className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 touch-manipulation disabled:opacity-40">
            <RefreshCw className={'w-4 h-4' + (refresh.isPending ? ' animate-spin' : '')} /> Check again
          </button>
        )}
        {s.connected && s.charges_enabled && <DashboardLink s={s} />}
        {canChange && s.connected && !confirmUnlink && (
          <button type="button" onClick={() => setConfirmUnlink(true)} disabled={busy} data-testid="stripe-unlink"
            className="min-h-[48px] px-3 rounded-md border text-sm text-destructive inline-flex items-center gap-1.5 touch-manipulation">
            <Unlink className="w-4 h-4" /> Unlink
          </button>
        )}
      </div>

      {confirmUnlink && (
        <div className="rounded-md border border-destructive/40 bg-red-50 p-3 space-y-2" data-testid="stripe-unlink-confirm">
          <p className="text-sm">
            Unlink this Stripe account? Card (Stripe) disappears from checkout and Stripe card machines on this account stop working.
            The account itself, and its payments, stay at Stripe.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => unlink.mutate()} disabled={busy} data-testid="stripe-unlink-yes"
              className="min-h-[48px] px-4 rounded-md bg-destructive text-white text-sm font-semibold touch-manipulation">Yes, unlink</button>
            <button type="button" onClick={() => setConfirmUnlink(false)}
              className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Keep it</button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Own mode (migration 332): the group's own Stripe account and its keys. */
function OwnAccount({ s, what, purpose, canChange, refresh, setData }) {
  const api = useApi()
  const qc = useQueryClient()
  const o = s.own || {}
  const [editing, setEditing] = useState(false)
  const [secret, setSecret] = useState('')
  const [publishable, setPublishable] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const done = d => {
    setData(d)
    setSecret('')
    setPublishable('')
    setEditing(false)
    setConfirmRemove(false)
    refresh.reset()   // an earlier Check again's refusal is about the keys just replaced
    qc.invalidateQueries({ queryKey: ['ordering-settings'] })
  }
  const save = useMutation({ mutationFn: () => api.put('/stripe/own', { secret: secret.trim(), publishable: publishable.trim() }), onSuccess: done })
  const remove = useMutation({ mutationFn: () => api.delete('/stripe/own'), onSuccess: done })
  const busy = save.isPending || remove.isPending || refresh.isPending
  // Stripe refused the saved secret key on Check again (o.key_refused: rolled or deleted at
  // Stripe): nothing works until the keys are added again. Kept apart from charges_off, which
  // is what Stripe says of the account, so a refused key never reads as activation.
  const keyRefused = o.saved && o.key_refused
  // Check again's own refusal says what the note below says already.
  const refreshError = keyRefused && refresh.error?.body?.code === 'key_refused' ? null : refresh.error
  const error = save.error || remove.error || refreshError
  const showForm = canChange && (!o.saved || editing)
  // Stripe says the account can't take charges (o.charges_off, from saving the keys or Check again):
  // live keys aren't ready until it can; test keys take test payments anyway.
  const waitingForStripe = !s.ready && o.saved && !keyRefused && o.charges_off && o.mode === 'live'

  return (
    <div className="rounded-lg border p-4 space-y-3" data-testid="stripe-account" data-mode="own">
      <div className="flex items-start gap-3">
        <StatusIcon ready={s.ready} partly={o.saved} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold" data-testid="stripe-account-state">
            {s.ready ? 'Your own Stripe account is ready'
              : keyRefused ? 'Stripe doesn\'t accept your saved secret key'
              : waitingForStripe ? 'Stripe can\'t take payments on your account yet'
              : o.saved ? 'Your Stripe account needs its keys again' : 'Add your own Stripe account'}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5" data-testid="stripe-own-note">
            The platform has set your group to take card payments on its own Stripe account, not through Macaroonie.
            {' '}Payments, refunds, payouts and disputes are all in your own Stripe dashboard, and no platform fee is taken.
            {!o.saved && <> Add your account&apos;s keys to turn on {what}.</>}
          </p>
          {o.saved && (
            <p className="text-xs text-muted-foreground mt-1" data-testid="stripe-own-account">
              {o.account_name ? <span className="font-medium text-foreground">{o.account_name}</span> : null}
              {o.account_name ? ' · ' : ''}<span className="font-mono break-all">{o.account_id}</span>
              {o.mode === 'test' && <TestBadge />}
            </p>
          )}
        </div>
      </div>

      {keyRefused && (
        <p className="text-xs rounded-md bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2" data-testid="stripe-own-key-refused">
          Stripe doesn&apos;t accept your group&apos;s saved secret key any more (it may have been rolled in your Stripe dashboard), so {what} stay off.
          {' '}Add your keys again: <strong>Change keys</strong>{canChange ? '' : ' (an owner or admin)'}, with the new secret key from Developers, API keys.
        </p>
      )}

      {o.saved && o.charges_off && !keyRefused && (
        <p className="text-xs rounded-md bg-amber-50 border border-amber-200 text-amber-900 px-3 py-2" data-testid="stripe-own-charges-off">
          {o.mode === 'live'
            ? <>Stripe says this account can&apos;t take payments yet, so {what} stay off. Finish activating it in your Stripe dashboard (business details, bank account), then press Check again.</>
            : <>Test payments work. Stripe hasn&apos;t activated this account for real payments yet: finish that in your Stripe dashboard before you change to live keys.</>}
        </p>
      )}

      {o.saved && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 text-xs" data-testid="stripe-own-keys">
          <dt className="text-muted-foreground">Secret key</dt>
          <dd>ending <span className="font-mono">{o.secret_hint}</span></dd>
          <dt className="text-muted-foreground">Publishable key</dt>
          <dd>ending <span className="font-mono">{o.publishable_hint}</span></dd>
          <dt className="text-muted-foreground">Payment notices</dt>
          <dd>{o.webhook_ready ? 'Set up on your Stripe account' : 'Not set up: save your keys again'}</dd>
          {o.set_at && (<>
            <dt className="text-muted-foreground">Saved</dt>
            <dd>{new Date(o.set_at).toLocaleDateString('en-GB')}{o.set_by ? ' by ' + o.set_by : ''}</dd>
          </>)}
        </dl>
      )}

      <Domains s={s} purpose={purpose} />

      {showForm && (
        <form className="space-y-3 rounded-md border bg-muted/30 p-3" data-testid="stripe-own-form"
          onSubmit={e => { e.preventDefault(); if (secret.trim() && publishable.trim()) save.mutate() }}>
          <p className="text-xs text-muted-foreground">
            In your Stripe dashboard: Developers, API keys. Use live keys to take real payments (test keys for trying it out); both must be from the same account.
            {' '}A restricted key works too: give it Account read, and write for PaymentIntents, Refunds, Webhook endpoints, Payment method domains and, for card machines, Terminal.
            {' '}We check the keys with Stripe and set up payment notices on your account. The keys are stored locked and never shown again.
          </p>
          <label className="block">
            <span className="text-sm font-medium">Secret key</span>
            <input type="password" autoComplete="off" spellCheck={false} value={secret} onChange={e => setSecret(e.target.value)}
              placeholder="sk_live_… or rk_live_…" data-testid="stripe-own-secret"
              className="mt-1 w-full h-12 rounded-md border bg-background px-3 text-sm font-mono touch-manipulation" />
          </label>
          <label className="block">
            <span className="text-sm font-medium">Publishable key</span>
            <input type="text" autoComplete="off" spellCheck={false} value={publishable} onChange={e => setPublishable(e.target.value)}
              placeholder="pk_live_…" data-testid="stripe-own-publishable"
              className="mt-1 w-full h-12 rounded-md border bg-background px-3 text-sm font-mono touch-manipulation" />
          </label>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy || !secret.trim() || !publishable.trim()} data-testid="stripe-own-save"
              className="min-h-[48px] px-4 rounded-md bg-primary text-primary-foreground text-sm font-semibold inline-flex items-center gap-2 touch-manipulation disabled:opacity-40">
              {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              {save.isPending ? 'Checking with Stripe…' : 'Check and save keys'}
            </button>
            {editing && (
              <button type="button" onClick={() => { setEditing(false); setSecret(''); setPublishable(''); save.reset() }}
                className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Cancel</button>
            )}
          </div>
        </form>
      )}

      {error && <p className="text-sm text-destructive" data-testid="stripe-error">{error.message}</p>}

      {o.saved && !editing && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => refresh.mutate()} disabled={busy} data-testid="stripe-refresh"
            className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 touch-manipulation disabled:opacity-40">
            <RefreshCw className={'w-4 h-4' + (refresh.isPending ? ' animate-spin' : '')} /> Check again
          </button>
          <DashboardLink s={s} />
          {canChange && (
            <button type="button" onClick={() => { setEditing(true); setConfirmRemove(false) }} disabled={busy} data-testid="stripe-own-change"
              className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 touch-manipulation">
              <KeyRound className="w-4 h-4" /> Change keys
            </button>
          )}
          {canChange && !confirmRemove && (
            <button type="button" onClick={() => setConfirmRemove(true)} disabled={busy} data-testid="stripe-own-remove"
              className="min-h-[48px] px-3 rounded-md border text-sm text-destructive inline-flex items-center gap-1.5 touch-manipulation">
              <Trash2 className="w-4 h-4" /> Remove keys
            </button>
          )}
        </div>
      )}

      {confirmRemove && (
        <div className="rounded-md border border-destructive/40 bg-red-50 p-3 space-y-2" data-testid="stripe-own-remove-confirm">
          <p className="text-sm">
            Remove your Stripe keys? Card payments online, deposits, gift voucher sales and Stripe card machines stop until keys are added again.
            Payments already taken stay in your Stripe account.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => remove.mutate()} disabled={busy} data-testid="stripe-own-remove-yes"
              className="min-h-[48px] px-4 rounded-md bg-destructive text-white text-sm font-semibold touch-manipulation">Yes, remove them</button>
            <button type="button" onClick={() => setConfirmRemove(false)}
              className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Keep them</button>
          </div>
        </div>
      )}
    </div>
  )
}

function Domains({ s, purpose }) {
  if (purpose === 'terminal' || !s.ready || !s.domains?.length) return null
  return (
    <ul className="text-xs text-muted-foreground space-y-0.5" data-testid="stripe-domains">
      {s.domains.map(d => (
        <li key={d.domain}>
          Apple Pay / Google Pay on <span className="font-mono">{d.domain}</span>: {d.ok ? 'ready' : 'not set up (' + (d.error || 'refused') + ')'}
        </li>
      ))}
    </ul>
  )
}

function DashboardLink({ s }) {
  return (
    <a href={s.dashboard_url} target="_blank" rel="noreferrer"
      className="min-h-[48px] px-3 rounded-md border text-sm inline-flex items-center gap-1.5 touch-manipulation">
      Stripe dashboard <ExternalLink className="w-3.5 h-3.5" />
    </a>
  )
}

function TestBadge() {
  return <span className="ml-2 rounded bg-amber-100 text-amber-800 px-1.5 py-0.5 text-[11px] font-medium">Test mode</span>
}

function StatusIcon({ ready, partly }) {
  if (ready) return <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
  if (partly) return <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
  return <div className="w-5 h-5 rounded-full border-2 border-muted-foreground/40 shrink-0 mt-0.5" />
}

function headline(s) {
  if (s.ready) return 'Stripe is connected and can take payments'
  if (s.connected && s.charges_enabled) return 'Stripe is connected'
  if (s.connected && s.details_submitted) return 'Stripe is checking your details'
  if (s.connected) return 'Your Stripe sign-up isn\'t finished'
  return 'Stripe isn\'t connected'
}

function explain(s, what) {
  if (s.ready) return 'Payments go straight to your own Stripe account; payouts, disputes and receipts are in your Stripe dashboard.'
  if (s.connected && s.details_submitted) return 'Stripe has your details but can\'t take payments on the account yet. Stripe emails you if it needs anything; check again later.'
  if (s.connected) return 'Finish Stripe\'s sign-up (business details, bank account) to turn on ' + what + '.'
  return 'Connect a Stripe account of your own to take ' + what + '. You set it up on Stripe\'s own page (business details, bank account) and come back here.'
}
