// src/components/pos/CardMachinesSection.jsx
//
// Store tech > Card machines (/pos/cards, migration 193): the card machines
// at this venue, the card payments taken lately, and the group's accounts
// with Dojo, Stripe Terminal or SumUp, a tab each. A till or kiosk picks its
// machine in its own settings (CardMachinePick). The money moves on the card
// machine; the till records a payment only once the provider says it was
// approved, so this page shows what went through and flags money taken that
// no check shows.

import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Plus, Loader2, CreditCard, RefreshCw, KeyRound } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { useUnsavedWork } from '@/components/layout/leaveGuard'
import { Btn, Chip, EmptyPage, ErrorNote, Field, Modal, Note, Pick, Segmented, Tabs, ViewOnly, inputCls } from '@/components/kit'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Fold, money } from './shared'
import { TechPage } from './TechPage'
import { AskFirst, Facts, WindowFoot, useAtVenue } from './deviceParts'
import { agoWords, cardsSentence, list as listWords } from '@shared/deviceWords.js'
import StripeAccountCard, { useStripeAccount } from '@/components/orders/StripeAccountCard'

const PROVIDERS = [
  { value: 'dojo', label: 'Dojo' },
  { value: 'stripe', label: 'Stripe Terminal' },
  { value: 'sumup', label: 'SumUp' },
]

// Where each provider keeps the key, in staff words.
const KEY_HINT = {
  dojo: 'The secret key from the Dojo developer portal, under API keys. It starts sk_prod_ for real payments, or sk_sandbox_ to try it.',
  stripe: 'A secret key from the Stripe Dashboard, under Developers, API keys. It starts sk_live_ or sk_test_. A restricted key works too, if it can write to Terminal and PaymentIntents.',
  sumup: 'An API key from SumUp, under Developer settings, API keys. It starts sup_sk_.',
}

const ADD_HINT = {
  dojo: 'The Dojo card machines on this account are below. Add the one at this venue.',
  stripe: 'Pick a machine already on the account, or type the code a new one shows (on the machine: Settings, Generate pairing code).',
  sumup: 'On the Solo: Connections, API, Connect. Type the code it shows. Solos already on the account are below.',
}

const STATUS = {
  pending: ['Waiting for the card', 'due'],
  signature: ['Signature check', 'due'],
  approved: ['Approved', 'done'],
  declined: ['Declined', 'late'],
  cancelled: ['Cancelled', 'plain'],
  failed: ['Failed', 'late'],
}
const MODE = { test: 'Test, no real money', live: 'Real payments' }
const Spinner = () => <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

/** The venue's card machines (Store tech view). */
export function useCardReaders(venueId) {
  const api = useApi()
  return useQuery({
    queryKey: ['pos-card-readers', venueId],
    queryFn: () => api.get(`/pos/venues/${venueId}/card-readers`),
    enabled: !!venueId,
  })
}

/** The card machine picker in a till's or kiosk's settings. */
export function CardMachinePick({ venueId, value, onChange, kiosk = false }) {
  const { data: readers = [], isLoading } = useCardReaders(venueId)
  const missing = value && value !== 'none' && !readers.some(r => r.id === value) && !isLoading
  return (
    <Field label="Card machine" hint={kiosk
      ? 'Guests pay on it. With none, they pay at the counter, if the kiosk\'s design allows it. Add machines on the Card machines page.'
      : 'Card payments go to it, and are recorded once it approves them. With none, staff take cards on any machine and tap Card. Add machines on the Card machines page.'}>
      <Pick value={missing ? 'none' : (value || 'none')} onChange={onChange} label="Card machine" className="w-full" data-testid="device-card-machine"
        options={[{ value: 'none', label: 'None' }, ...readers.map(r => ({ value: r.id, label: r.name + ' (' + r.provider_label + (r.test ? ', test' : '') + ')' }))]} />
    </Field>
  )
}

// back: someone is here from Stripe's sign-up, which StripeAccountCard finishes.
function AccountModal({ account, back = false, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const stripe = useStripeAccount()
  const [start] = useState(() => ({
    provider: account?.provider || 'stripe', name: account?.name || '', secret: '',
    // Stripe through the group's connected account (no key of its own,
    // migration 215); null = the connected account when it is ready.
    connect: account ? !!account.connect : back || null,
    merchant_code: account?.settings?.merchant_code || '',
    software_house_id: account?.settings?.software_house_id || '', reseller_id: account?.settings?.reseller_id || '',
  }))
  const [form, setForm] = useState(start)
  const set = patch => setForm(f => ({ ...f, ...patch }))
  const connect = form.connect ?? !!stripe.data?.ready
  const refresh = () => qc.invalidateQueries({ queryKey: ['pos-card-accounts'] })
  const settings = () => {
    if (form.provider === 'sumup') return form.merchant_code.trim() ? { merchant_code: form.merchant_code.trim() } : {}
    if (form.provider === 'dojo') {
      const s = {}
      if (form.software_house_id.trim()) s.software_house_id = form.software_house_id.trim()
      if (form.reseller_id.trim()) s.reseller_id = form.reseller_id.trim()
      return s
    }
    return {}
  }
  const save = useMutation({
    mutationFn: () => account
      ? api.patch(`/pos/card-accounts/${account.id}`, {
        name: form.name.trim(),
        ...(form.secret.trim() ? { secret: form.secret.trim() } : {}),
        ...(form.provider !== 'stripe' ? { settings: settings() } : {}),
      })
      : form.provider === 'stripe' && connect
        ? api.post('/pos/card-accounts', { provider: 'stripe', name: form.name.trim(), connect: true })
        : api.post('/pos/card-accounts', { provider: form.provider, name: form.name.trim(), secret: form.secret.trim(), settings: settings() }),
    onSuccess: () => { refresh(); onClose() },
  })
  const check = useMutation({ mutationFn: () => api.post(`/pos/card-accounts/${account.id}/check`), onSuccess: refresh })
  const remove = useMutation({
    mutationFn: () => api.delete(`/pos/card-accounts/${account.id}`),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['pos-card-readers'] }); qc.invalidateQueries({ queryKey: ['pos-setup'] }); onClose() },
  })
  const connectMode = form.provider === 'stripe' && connect
  // The group's own Stripe account (migration 332), set by the platform: the same choice, other words.
  const ownStripe = stripe.data?.stripe_mode === 'own'
  const who = PROVIDERS.find(p => p.value === form.provider)?.label
  const ready = form.name.trim() && (account || (connectMode ? !!stripe.data?.ready : form.secret.trim().length >= 8))
  const dirty = Object.keys(start).some(k => k !== 'connect' && k !== 'provider' && form[k] !== start[k])
  const busy = save.isPending || remove.isPending
  useUnsavedWork(dirty && !save.isSuccess && !remove.isSuccess)
  return (
    <Modal title={account ? start.name + ' settings' : 'Add an account'} onClose={onClose} dirty={dirty}
      footer={<WindowFoot label={account ? 'Save changes' : connectMode ? 'Add the account' : 'Check the key and add it'} busy={save.isPending} disabled={!ready || busy || (!!account && !dirty)}
        onSave={() => save.mutate()} onCancel={onClose} error={save.error} testid="card-account-save" />}>
      <ReadOnlyFieldset disabled={busy} className="space-y-4">
        {!account && (
          <Field group label="Who makes your card machines?">
            <Segmented value={form.provider} options={PROVIDERS} onChange={v => set({ provider: v })} />
          </Field>
        )}
        <Field label="Name" hint="Only seen here, to tell your accounts apart.">
          <input className={inputCls} value={form.name} maxLength={60} onChange={e => set({ name: e.target.value })} placeholder="e.g. Dojo" data-testid="card-account-name" />
        </Field>
        {form.provider === 'stripe' && !account && (
          <Field group label="Which Stripe account">
            <Segmented value={connect ? 'connect' : 'key'} onChange={v => set({ connect: v === 'connect' })}
              options={[{ value: 'connect', label: ownStripe ? 'Our own Stripe account' : 'Our connected Stripe account' }, { value: 'key', label: 'Another, with a key' }]} />
          </Field>
        )}
        {connectMode ? (
          account
            ? <p className="text-sm text-muted-foreground" data-testid="card-account-connect">It uses your group&apos;s Stripe account, so there is no key here. That account is in Online ordering setup, under Payment methods.</p>
            : <div className="space-y-2" data-testid="card-account-connect">
                <p className="text-sm text-muted-foreground">
                  {ownStripe
                    ? 'The card machines use your own Stripe account, the one online orders are paid to, with the keys saved below. There is nothing to copy.'
                    : 'The card machines use your group\'s Stripe account, the one online orders are paid to. There is no key to copy.'}
                </p>
                <StripeAccountCard module="pos_setup" purpose="terminal" />
              </div>
        ) : (
          <Field label="Key" hint={(account ? 'Saved, ending ' + (account.hint || '…') + '. Leave this empty to keep it, or type a new one. ' : '') + KEY_HINT[form.provider]}>
            <input className={inputCls} type="password" autoComplete="off" value={form.secret} maxLength={400}
              onChange={e => set({ secret: e.target.value })} placeholder={account ? 'Keep the saved key' : 'Paste the key'} data-testid="card-account-secret" />
          </Field>
        )}
        {!connectMode && <p className="text-sm text-muted-foreground">We check the key with {who} before saving it. It is locked away and never shown again.</p>}
        {form.provider === 'sumup' && (
          <Field label="Merchant code" hint="Only if the key works for several SumUp merchant accounts: the code of the one to use, such as MCXXXXXX.">
            <input className={inputCls} value={form.merchant_code} maxLength={40} onChange={e => set({ merchant_code: e.target.value })} />
          </Field>
        )}
        {form.provider === 'dojo' && (
          <Fold id="dojo-ids" title="Software house and reseller ids" says="Only if Dojo gave you your own. Leave them empty to use Macaroonie's.">
            <Field label="Software house id"><input className={inputCls} value={form.software_house_id} maxLength={80} onChange={e => set({ software_house_id: e.target.value })} /></Field>
            <Field label="Reseller id"><input className={inputCls} value={form.reseller_id} maxLength={80} onChange={e => set({ reseller_id: e.target.value })} /></Field>
          </Fold>
        )}
        {account && (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Chip tone={account.mode === 'live' ? 'done' : account.mode === 'test' ? 'due' : 'plain'}>{MODE[account.mode] || 'Not checked yet'}</Chip>
              <span className="text-muted-foreground flex-1 min-w-[10rem]">{account.checked_at ? 'The key was checked ' + agoWords(check.data?.checked_at || account.checked_at) + '.' : ''}</span>
              <Btn onClick={() => check.mutate()} busy={check.isPending}>{!check.isPending && <RefreshCw className="w-4 h-4" />} Check it now</Btn>
            </div>
            {check.error && <ErrorNote error={check.error} />}
            {check.isSuccess && <Note tone="done">{who} says it works.</Note>}
            <AskFirst label="Remove the account" title={'Remove ' + start.name + '?'} yes="Yes, remove it" mutation={remove} disabled={busy} testid="card-account-remove"
              text={(account.readers ? (account.readers === 1 ? 'Its card machine stops' : 'Its ' + account.readers + ' card machines stop') + ' taking payments from the tills and kiosks, at every venue. ' : '') + 'Past payments stay in the list.'} />
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

// Adding a machine: which account it is on, its name, then its code or the
// machine itself from the account's list.
function AddReaderModal({ venueId, accounts, canAddAccount, onAddAccount, onClose }) {
  const atVenue = useAtVenue(venueId)
  const api = useApi()
  const qc = useQueryClient()
  const [accountId, setAccountId] = useState(accounts[0]?.id || 'test')
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [location, setLocation] = useState('')
  const account = accounts.find(a => a.id === accountId) || null
  const list = useQuery({
    queryKey: ['pos-card-account-readers', accountId],
    queryFn: () => api.get(`/pos/card-accounts/${accountId}/readers`),
    enabled: !!account,
    retry: false,
  })
  const done = () => {
    qc.invalidateQueries({ queryKey: ['pos-card-readers', venueId] })
    qc.invalidateQueries({ queryKey: ['pos-card-accounts'] })
    qc.invalidateQueries({ queryKey: ['tech-board', venueId] })
    onClose()
  }
  const add = useMutation({
    mutationFn: body => api.post(`/pos/venues/${venueId}/card-readers`, body),
    onSuccess: done,
  })
  const canPair = account && account.provider !== 'dojo'
  const locations = account?.settings?.locations || []
  // A Stripe location from this venue's address (POST /card-accounts/:id/locations).
  const makeLocation = useMutation({
    mutationFn: () => api.post(`/pos/card-accounts/${accountId}/locations`, { venue_id: venueId }),
    onSuccess: r => { qc.invalidateQueries({ queryKey: ['pos-card-accounts'] }); setLocation(r.location.id) },
  })
  const testing = accountId === 'test'
  const why = !name.trim() ? 'Give the card machine a name first.' : null
  const byCode = canPair && code.trim().length >= 3
  return (
    <Modal title={'Add a card machine' + atVenue} onClose={onClose}
      footer={testing
        ? <WindowFoot label="Add the test card machine" busy={add.isPending} disabled={!!why} onSave={() => add.mutate({ provider: 'test', name: name.trim() })} onCancel={onClose} error={add.error} testid="card-reader-add-test" />
        : canPair
          ? <WindowFoot label="Add the card machine" busy={add.isPending} disabled={!!why || !byCode || (account.provider === 'stripe' && !location)} onCancel={onClose} error={add.error} testid="card-reader-pair"
              why={byCode && (why || (account.provider === 'stripe' && !location ? 'Pick the Stripe location it belongs to.' : null))}
              onSave={() => add.mutate({ account_id: accountId, code: code.trim(), name: name.trim(), ...(location ? { location } : {}) })} />
          : <><Btn onClick={onClose} disabled={add.isPending}>Cancel</Btn>{add.error && <div className="basis-full"><ErrorNote error={add.error} /></div>}</>}>
      <ReadOnlyFieldset disabled={add.isPending} className="space-y-4">
        {!accounts.length && (
          <Note tone="info">
            <p>To take real cards, first add your account with Dojo, Stripe or SumUp{canAddAccount ? '.' : '. An owner or admin does that.'}</p>
            {canAddAccount && <Btn className="mt-2 text-foreground" onClick={onAddAccount}><KeyRound className="w-4 h-4" /> Add an account</Btn>}
          </Note>
        )}
        {!!accounts.length && (
          <Field label="Which account it is on">
            <Pick className="w-full" value={accountId} onChange={v => { setAccountId(v); setCode(''); setLocation(''); add.reset(); makeLocation.reset() }} label="Which account it is on" data-testid="card-reader-account"
              options={[...accounts.map(a => ({ value: a.id, label: a.name + ' (' + a.provider_label + (a.mode === 'test' ? ', test' : '') + ')' })), { value: 'test', label: 'A test card machine, with no account and no money' }]} />
          </Field>
        )}
        <Field label="Name" hint="Staff see it on the till.">
          <input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} placeholder="e.g. Counter, Bar" data-testid="card-reader-name" />
        </Field>
        {testing ? (
          <p className="text-sm text-muted-foreground">A test card machine is for training. The till shows Approve and Decline in place of waiting for a card, and marks the payment Test card. Don't use it for real sales.</p>
        ) : (
          <>
            {canPair && (
              <>
                <Field label="The code it shows" hint={ADD_HINT[account.provider]}>
                  <input className={cn(inputCls, 'h-14 font-mono !text-xl tracking-wider', account.provider !== 'stripe' && 'uppercase')} value={code} maxLength={40} autoComplete="off" spellCheck={false}
                    onChange={e => setCode(e.target.value)} placeholder={account.provider === 'stripe' ? 'e.g. apple-banana-cherry' : 'e.g. 4K8T2P'} data-testid="card-reader-code" />
                </Field>
                {account.provider === 'stripe' && (
                  <Field group label="Its Stripe location" hint="Stripe keeps the address each machine is used at.">
                    <div className="flex flex-wrap gap-2">
                      <Pick className="flex-1 min-w-[12rem]" value={location} onChange={setLocation} label="Its Stripe location" options={[{ value: '', label: 'Pick a location' }, ...locations.map(l => ({ value: l.id, label: l.name }))]} />
                      <Btn onClick={() => makeLocation.mutate()} busy={makeLocation.isPending} data-testid="card-location-make">Make one from this venue's address</Btn>
                    </div>
                    <ErrorNote error={makeLocation.error} />
                  </Field>
                )}
              </>
            )}
            <div className="space-y-2">
              <p className="text-sm font-semibold">{canPair ? 'Or one already on the account' : 'On the account'}</p>
              {!canPair && <p className="text-sm text-muted-foreground">{ADD_HINT[account?.provider]}</p>}
              {list.isLoading && <Spinner />}
              <ErrorNote error={list.error} />
              {list.data && !list.data.length && <p className="text-sm text-muted-foreground">No card machines on this account yet.</p>}
              {!!list.data?.length && (
                <div className="rounded-xl border divide-y">
                  {list.data.map(r => (
                    <div key={r.ref} className="flex flex-wrap items-center gap-3 px-3 py-2" data-testid="card-account-reader">
                      <div className="flex-1 min-w-[10rem]">
                        <p className="text-sm font-medium break-words">{r.name}</p>
                        <p className="text-xs text-muted-foreground break-words">
                          {[r.model, r.serial, r.online === true ? 'online' : r.online === false ? 'offline' : null, r.added_at ? 'used at ' + r.added_at.venue_name : null].filter(Boolean).join(', ')}
                        </p>
                      </div>
                      <Btn disabled={!!r.added_at || add.isPending} busy={add.isPending && add.variables?.provider_reader_id === r.ref} title={'Add ' + r.name}
                        onClick={() => add.mutate({ account_id: accountId, provider_reader_id: r.ref, name: name.trim() || r.name })}>
                        {r.added_at ? 'Added' : 'Add it'}
                      </Btn>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
      </ReadOnlyFieldset>
    </Modal>
  )
}

function ReaderSettings({ venueId, reader, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const [start] = useState(reader.name)
  const [name, setName] = useState(start)
  const done = () => { for (const k of ['pos-card-readers', 'pos-setup', 'tech-board']) qc.invalidateQueries({ queryKey: [k, venueId] }); onClose() }
  const save = useMutation({ mutationFn: () => api.patch(`/pos/card-readers/${reader.id}`, { name: name.trim() }), onSuccess: done })
  const remove = useMutation({ mutationFn: () => api.delete(`/pos/card-readers/${reader.id}`), onSuccess: done })
  const busy = save.isPending || remove.isPending
  const dirty = name !== start
  useUnsavedWork(dirty && !save.isSuccess && !remove.isSuccess)
  const users = reader.devices.map(d => d.name)
  return (
    <Modal title={start + ' settings'} onClose={onClose} dirty={dirty}
      footer={<WindowFoot label="Save changes" busy={save.isPending} disabled={!name.trim() || !dirty || busy} onSave={() => save.mutate()} onCancel={onClose} error={save.error} testid="card-reader-save" />}>
      <ReadOnlyFieldset disabled={busy} className="space-y-4">
        <Field label="Name" hint="Staff see it on the till."><input className={inputCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} data-testid="card-reader-rename" /></Field>
        <Facts rows={[['Made by', reader.provider_label], ['Account', reader.account_name], ['Model', reader.model], ['Serial number', reader.serial], ['Used by', users.length ? listWords(users) : 'No till or kiosk yet']]} />
        <AskFirst label="Take it off" title={'Take ' + start + ' off?'} yes="Yes, take it off" mutation={remove} disabled={busy} testid="card-reader-remove"
          text={(users.length ? listWords(users) + (users.length === 1 ? ' is' : ' are') + ' left without a card machine. ' : '') + 'Past payments stay in the list.'} />
      </ReadOnlyFieldset>
    </Modal>
  )
}

const DAYS = [{ value: 1, label: 'Today and yesterday' }, { value: 7, label: 'The last 7 days' }, { value: 30, label: 'The last 30 days' }]
const paymentsKey = (venueId, status, days) => ['pos-card-payments', venueId, status, days]
function usePayments(venueId, status, days) {
  const api = useApi()
  return useQuery({
    queryKey: paymentsKey(venueId, status, days),
    queryFn: () => api.get(`/pos/venues/${venueId}/card-payments?days=${days}&status=${status}`),
    enabled: !!venueId,
    refetchInterval: 30_000,
  })
}
const lostOf = rows => (rows || []).filter(r => r.not_on_check)
const sumOf = rows => money(rows.reduce((s, r) => s + r.amount + r.tip, 0))

function Payments({ venueId }) {
  const [status, setStatus] = useState('all')
  const [days, setDays] = useState(7)
  const q = usePayments(venueId, status, days)
  const rows = q.data || []
  const lost = lostOf(rows)
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={status} onChange={setStatus} label="Which payments" options={[
          { value: 'all', label: 'All' }, { value: 'approved', label: 'Approved' }, { value: 'problems', label: 'Needs a look' },
        ]} />
        <Pick value={days} onChange={v => setDays(Number(v))} label="From when" options={DAYS} />
      </div>
      {lost.length > 0 && (
        <Note testid="card-payments-lost">
          <span className="font-semibold">{lost.length === 1 ? 'One payment was approved and isn\'t on a check' : lost.length + ' payments were approved and aren\'t on a check'}: {sumOf(lost)}.</span>{' '}
          Open the check on the till: if it lost its connection part way, it offers to add the payment. If not, record it there, or refund it on the card machine.
        </Note>
      )}
      {q.isLoading && <Spinner />}
      <ErrorNote error={q.error} />
      {q.data && !rows.length && <p className="text-sm text-muted-foreground">{status === 'problems' ? 'Nothing needs a look in this time.' : 'No card machine payments in this time.'}</p>}
      {rows.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-background">
          <table className="w-full text-sm min-w-[620px]" data-testid="card-payments">
            <thead>
              <tr className="text-left text-xs text-muted-foreground border-b">
                <th className="px-4 py-2 font-medium">When</th>
                <th className="px-2 py-2 font-medium">Card machine</th>
                <th className="px-2 py-2 font-medium">From</th>
                <th className="px-2 py-2 font-medium text-right">Amount</th>
                <th className="px-2 py-2 font-medium">Card</th>
                <th className="px-4 py-2 font-medium">How it went</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {rows.map(r => {
                const [label, tone] = STATUS[r.status] || [r.status, 'plain']
                return (
                  <tr key={r.id} className={cn(r.not_on_check && 'bg-amber-50')} data-testid="card-payment-row">
                    <td className="px-4 py-2 whitespace-nowrap">{new Date(r.created_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                    <td className="px-2 py-2">{r.reader_name}</td>
                    <td className="px-2 py-2">{[r.device_name, r.staff_name].filter(Boolean).join(', ')}</td>
                    <td className="px-2 py-2 text-right tabular-nums whitespace-nowrap">
                      {r.kind === 'refund' ? '−' : ''}{money(r.amount + r.tip)}
                      {r.tip > 0 && <div className="text-xs text-muted-foreground">with a tip of {money(r.tip)}</div>}
                      {r.refunded > 0 && <div className="text-xs text-muted-foreground">{money(r.refunded)} refunded</div>}
                    </td>
                    <td className="px-2 py-2">{r.card_text || ''}</td>
                    <td className="px-4 py-2">
                      <Chip tone={tone}>{r.kind === 'refund' ? 'Refund ' + label.toLowerCase() : label}</Chip>
                      {r.not_on_check && <div className="text-xs text-amber-800 mt-1">Not on a check</div>}
                      {r.message && r.status !== 'approved' && <div className="text-xs text-muted-foreground mt-1">{r.message}</div>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}

function CardMachines({ venueId, canManage }) {
  const api = useApi()
  const perm = usePermission('pos_setup')
  const keyHolder = canManage && perm.isOwnerOrAdmin
  // Back from Stripe's own sign-up (?stripe=return): the account window finishes it.
  const [params] = useSearchParams()
  const back = params.has('stripe') && keyHolder
  const [tab, setTab] = useState(back ? 'accounts' : 'machines')
  const [open, setOpen] = useState(back ? 'add-account' : null)        // { account } | { reader } | 'add-account' | 'add-reader'
  const readers = useCardReaders(venueId)
  const accounts = useQuery({ queryKey: ['pos-card-accounts'], queryFn: () => api.get('/pos/card-accounts') })
  const lost = lostOf(usePayments(venueId, 'all', 7).data)
  const accountList = accounts.data?.accounts || []
  const machines = readers.data || []
  const close = () => setOpen(null)
  const addReader = canManage && <Btn kind="main" disabled={accounts.isLoading} onClick={() => setOpen('add-reader')} data-testid="card-reader-add"><Plus className="w-4 h-4" /> Add a card machine</Btn>
  const addAccount = keyHolder && <Btn kind="main" onClick={() => setOpen('add-account')} data-testid="card-account-add"><Plus className="w-4 h-4" /> Add an account</Btn>
  return (
    <TechPage says={readers.data ? cardsSentence(machines, lost.length, sumOf(lost)) : 'The card machines your tills and kiosks use.'}
      readOnly /* the tabs work for View; what changes anything is drawn for canManage only */
      tools={<><ViewOnly perm={perm} />{tab === 'machines' ? !!machines.length && addReader : tab === 'accounts' && !!accountList.length && addAccount}</>}>
      <Tabs value={tab} onChange={setTab} tabs={[
        { key: 'machines', label: 'Card machines' }, { key: 'payments', label: 'Payments', count: lost.length }, { key: 'accounts', label: 'Accounts' },
      ]} />
      {tab === 'machines' && (
        <>
          {readers.isLoading && <Spinner />}
          <ErrorNote error={readers.error} />
          {readers.data && !machines.length && (
            <EmptyPage icon={CreditCard} title="No card machines here yet" text="With one, the till sends the amount to the card machine and records the payment once it is approved. You can start with a test one.">{addReader}</EmptyPage>
          )}
          {!!machines.length && (
            <div className="rounded-xl border bg-background divide-y overflow-hidden">
              {machines.map(r => (
                <div key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="card-reader-row">
                  <div className="flex-1 min-w-[15rem]">
                    <p className="flex flex-wrap items-center gap-2"><span className="text-base font-semibold break-words min-w-0">{r.name}</span>{r.test && <Chip tone="due">Test, no real money</Chip>}</p>
                    <p className="text-sm text-muted-foreground">{r.test ? 'A pretend card machine for training.' : [r.provider_label, r.model].filter(Boolean).join(', ') + '.'}</p>
                    <p className="text-sm text-muted-foreground">{r.devices.length ? 'Used by ' + listWords(r.devices.map(d => d.name)) + '.' : 'No till or kiosk uses it yet. Pick it in a till\'s or kiosk\'s settings.'}</p>
                  </div>
                  {canManage && <Btn title={'Settings for ' + r.name} onClick={() => setOpen({ reader: r })}>Settings</Btn>}
                </div>
              ))}
            </div>
          )}
        </>
      )}
      {tab === 'payments' && <Payments venueId={venueId} />}
      {tab === 'accounts' && (
        <>
          <p className="text-sm text-muted-foreground">Your group's accounts with the companies that make the card machines, used at every venue.{keyHolder ? '' : ' An owner or admin adds and changes them, as each holds a key.'}</p>
          {accounts.isLoading && <Spinner />}
          <ErrorNote error={accounts.error} />
          {accounts.data && !accountList.length && (
            <EmptyPage icon={KeyRound} title="No accounts yet" text="Add your account with Dojo, Stripe or SumUp, then its card machines.">{addAccount}</EmptyPage>
          )}
          {!!accountList.length && (
            <div className="rounded-xl border bg-background divide-y overflow-hidden">
              {accountList.map(a => (
                <div key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3" data-testid="card-account-row">
                  <div className="flex-1 min-w-[15rem]">
                    <p className="flex flex-wrap items-center gap-2"><span className="text-base font-semibold break-words min-w-0">{a.name}</span>{MODE[a.mode] && <Chip tone={a.mode === 'live' ? 'done' : 'due'}>{MODE[a.mode]}</Chip>}</p>
                    <p className="text-sm text-muted-foreground">
                      {[a.provider_label, a.settings.merchant_name || a.settings.merchant_code, a.readers === 1 ? '1 card machine' : (a.readers || 'no') + ' card machines'].filter(Boolean).join(', ')}.{' '}
                      {a.connect ? 'It uses your group\'s Stripe account.' : 'Its key ends ' + (a.hint || '…') + '.'}
                    </p>
                  </div>
                  {keyHolder && <Btn title={'Settings for ' + a.name} onClick={() => setOpen({ account: a })}>Settings</Btn>}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {open === 'add-account' && <AccountModal back={back} onClose={close} />}
      {open?.account && <AccountModal key={open.account.id} account={accountList.find(a => a.id === open.account.id) || open.account} onClose={close} />}
      {open === 'add-reader' && <AddReaderModal venueId={venueId} accounts={accountList} canAddAccount={keyHolder} onAddAccount={() => { setTab('accounts'); setOpen('add-account') }} onClose={close} />}
      {open?.reader && <ReaderSettings key={open.reader.id} venueId={venueId} reader={open.reader} onClose={close} />}
    </TechPage>
  )
}

export default function CardMachinesSection(props) {
  return <CardMachines key={props.venueId} {...props} />
}
