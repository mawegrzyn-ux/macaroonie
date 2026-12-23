// src/components/platform/StripeKeysCard.jsx
//
// Platform page, Payments tab (migration 215): the platform's Stripe keys,
// which every group's connected Stripe account is used through (online
// ordering's Card (Stripe), Stripe card machines in connect mode). The
// secret key is checked with Stripe before it is saved; no key is ever
// sent back, only where it comes from and its last four characters. Saved
// keys win over STRIPE_SECRET_KEY / STRIPE_PUBLISHABLE_KEY /
// STRIPE_CONNECT_WEBHOOK_SECRET in the server's .env.
// GET / PUT /api/platform/stripe. One Save for the three (a secret and a
// publishable key must be the same mode, so they are changed together).
import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, ErrorNote, Field, Note, Section, inputCls } from '@/components/kit'
import { failed, Notice, Spinner } from './parts'

const FIELDS = [
  ['secret', 'sk_live_... or sk_test_...', 'In Stripe under Developers, API keys, Secret key. It is checked with Stripe before it is saved.'],
  ['publishable', 'pk_live_... or pk_test_...', 'In Stripe under Developers, API keys, Publishable key. Both keys must be live, or both test.'],
  ['webhook', 'whsec_...', 'In Stripe under Developers, Webhooks: the signing secret of an endpoint for connected accounts.'],
]
const STOPS = {
  secret: 'Groups that take card payments through Macaroonie can\'t take any until there is a key again.',
  publishable: 'Groups that take card payments through Macaroonie can\'t take any until there is a key again.',
  webhook: 'Stripe can\'t tell Macaroonie when a payment goes through until there is one again.',
}
const EMPTY = { secret: '', publishable: '', webhook: '' }

export default function StripeKeysCard() {
  const api = useApi()
  const qc = useQueryClient()
  const { data: info, isLoading, error } = useQuery({ queryKey: ['platform-stripe'], queryFn: () => api.get('/platform/stripe') })
  const [draft, setDraft] = useState(EMPTY)
  const [asking, setAsking] = useState(null)   // the key being removed
  const [notice, setNotice] = useState(null)

  const save = useMutation({
    mutationFn: body => api.put('/platform/stripe', body),
    onSuccess: (res, body) => {
      qc.setQueryData(['platform-stripe'], res)
      qc.invalidateQueries({ queryKey: ['stripe-account'] })
      // Only what was sent: a key typed in another box, or since, stays.
      setDraft(d => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim() === body[k] ? '' : v])))
      setAsking(null)
      setNotice({ tone: 'done', text: Object.values(body).includes(null) ? 'Removed.' : 'Saved.' })
    },
    onError: err => setNotice(failed(err)),
  })
  const typed = Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v))
  const dirty = Object.keys(typed).length > 0
  useUnsavedWork(dirty)

  return (
    <Section title="Stripe" testid="stripe-keys"
      hint="Groups connect their own Stripe accounts to take card payments online and on Stripe card machines. The money goes to them, and the platform's online ordering fee is taken from each payment. These are the platform's own keys, from your Stripe dashboard with Connect switched on.">
      {isLoading && <Spinner />}
      <ErrorNote error={error} />
      {info && (
        <form className="space-y-5" autoComplete="off" onSubmit={e => { e.preventDefault(); if (dirty && !save.isPending) { setNotice(null); save.mutate(typed) } }}>
          <Note tone={info.ready ? 'done' : 'due'} testid="stripe-keys-state">
            {info.ready
              ? `Ready${info.mode === 'test' ? ' in test mode' : ''}. ${info.connected_groups} group${info.connected_groups === 1 ? '' : 's'} connected.`
              : 'Not ready. It needs a secret key and a publishable key, both live or both test.'}
          </Note>
          {info.own_groups > 0 && (
            <p className="text-sm text-muted-foreground" data-testid="stripe-own-groups">
              {info.own_groups} group{info.own_groups === 1 ? ' takes' : 's take'} card payments on {info.own_groups === 1 ? 'its' : 'their'} own Stripe account
              (Groups, the group&apos;s Card payments): those payments don&apos;t use these keys and pay no platform fee.
            </p>
          )}
          <div className="divide-y border-y">
            {FIELDS.map(([k, ph, hint]) => {
              const cur = info.keys[k]
              return (
                <div key={k} className="py-4 space-y-2">
                  <Field label={cur.label} hint={hint}>
                    <span className="block text-sm text-muted-foreground mb-2" data-testid={'stripe-key-' + k}>
                      {cur.source === 'platform' ? `Saved here, ending ${cur.hint}.`
                        : cur.source === 'env' ? `From the server's .env file (${cur.env_var}), ending ${cur.hint}.` : 'Not set.'}
                    </span>
                    <input id={'stripe-' + k} type="password" autoComplete="new-password" value={draft[k]} placeholder={cur.source ? 'Type a new one to replace it' : ph}
                      onChange={e => { setDraft(d => ({ ...d, [k]: e.target.value })); setNotice(null) }} className={cn(inputCls, 'font-mono')} />
                  </Field>
                  {cur.source === 'platform' && (asking === k ? (
                    <Ask title={'Remove the ' + cur.label.toLowerCase() + '?'} text={STOPS[k] + ' If the server\'s .env file has one, that is used.'} yes="Yes, remove it" no="Keep it"
                      busy={save.isPending} onYes={() => { setNotice(null); save.mutate({ [k]: null }) }} onNo={() => setAsking(null)} />
                  ) : <Btn onClick={() => { setNotice(null); setAsking(k) }} aria-label={'Remove the ' + cur.label.toLowerCase()}>Remove</Btn>)}
                </div>
              )
            })}
          </div>
          <div className="text-sm text-muted-foreground space-y-1">
            <p>In Stripe, the endpoint for connected accounts is this address:</p>
            <p className="font-mono break-all text-foreground" data-testid="stripe-webhook-url">{info.webhook_url}</p>
            <p>with the events payment_intent.succeeded, payment_intent.payment_failed, payment_intent.canceled, account.updated and account.application.deauthorized.</p>
          </div>
          <Notice notice={notice} testid="stripe-keys-notice" />
          <Btn type="submit" kind="main" busy={save.isPending} disabled={!dirty} data-testid="stripe-keys-save">{save.isPending ? 'Checking' : 'Check and save'}</Btn>
        </form>
      )}
    </Section>
  )
}
