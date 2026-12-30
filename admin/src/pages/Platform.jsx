// src/pages/Platform.jsx
//
// The Platform page (/platform), for platform admins only (the API is the
// real gate; the menu never lists it). Tabs in the address (?tab=):
//   tenants    the restaurant groups: add one, change one, switch one off,
//              and how it takes card payments (Stripe Connect or its own
//              Stripe account, migration 332)
//   interest   who filled in the form on macaroonie.com (InterestPanel)
//   ai         the Anthropic key, each group's use and limit, picture makers
//   payments   the platform's own Stripe keys
//   wallet     the accounts loyalty cards in phone wallets are signed with
//   android    the Macaroonie Player download
//   services   how the platform is running, the scheduled tests, the weather key
// The words are components/platform/platformWords.js.

import { useEffect, useState, lazy, Suspense } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ChevronRight, Lock, Plus } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import InterestPanel from '@/components/platform/InterestPanel'
import AiLimitsPanel from '@/components/platform/AiLimitsPanel'
import WalletCard from '@/components/platform/WalletCard'
import AndroidAppCard from '@/components/platform/AndroidAppCard'
import StripeKeysCard from '@/components/platform/StripeKeysCard'
import WeatherKeyCard from '@/components/platform/WeatherKeyCard'
import PlatformStatusCard from '@/components/platform/PlatformStatusCard'
import { Spinner } from '@/components/platform/parts'
import { dayWords, feeOf, groupLine, PLANS, planWord, platformSentence } from '@/components/platform/platformWords'
import {
  Ask, Btn, Check, Chip, Drawer, EmptyPage, ErrorNote, Field, Modal, Note, PageHeader, Pick, SaveRow, Section, Tabs, inputCls,
} from '@/components/kit'
// The testing area's card (public in areas.json): each scheduled tool's latest
// run. Loaded with the tab, kept out of the main bundle (rule 24).
const ScheduledTestsCard = lazy(() => import('@/components/testing/ScheduledTestsCard'))

// A link to a tab (a run opened from "Scheduled tests" comes back to ?tab=services) needs it here.
const TABS = [
  { key: 'tenants', label: 'Groups' }, { key: 'interest', label: 'Registered interest' }, { key: 'ai', label: 'AI usage' }, { key: 'payments', label: 'Payments' },
  { key: 'wallet', label: 'Loyalty wallets' }, { key: 'android', label: 'Macaroonie Player' }, { key: 'services', label: 'Services' },
]
const slugOf = text => text.toLowerCase().replace(/[^a-z0-9-]/g, '')

export default function Platform() {
  const api = useApi()
  const leave = useLeaveQuestion()
  const [params, setParams] = useSearchParams()
  const tab = TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'tenants'
  // A tab can hold a key or a note typed and not saved: the office's question asks first.
  const setTab = t => leave(() => setParams(t === 'tenants' ? {} : { tab: t }, { replace: true }))
  const [creating, setCreating] = useState(false)
  const [added, setAdded] = useState(null)
  const [openId, setOpenId] = useState(null)

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = !!me?.is_platform_admin
  const groupsQ = useQuery({ queryKey: ['platform-tenants'], queryFn: () => api.get('/platform/tenants'), enabled: isPlatformAdmin })
  const interestQ = useQuery({ queryKey: ['platform-interest'], queryFn: () => api.get('/platform/interest'), enabled: isPlatformAdmin })
  const groups = groupsQ.data || []
  const fresh = (interestQ.data || []).filter(r => r.status === 'new').length
  const open = groups.find(g => g.id === openId)
  const openGroup = id => { setAdded(null); setOpenId(id) }

  if (!me) return null
  if (!isPlatformAdmin) {
    return (
      <div className="h-full flex flex-col overflow-hidden">
        <PageHeader title="Platform" />
        <div className="px-4 sm:px-6"><div className="max-w-3xl"><EmptyPage icon={Lock} title="This page is for platform admins" text="It is where the people who run Macaroonie look after every restaurant group." /></div></div>
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Platform" says={groups.length ? platformSentence(groups) : ' '}>
        {tab === 'tenants' && <Btn kind="main" onClick={() => { setAdded(null); setCreating(true) }}><Plus className="w-4 h-4" /> New group</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-5xl space-y-4">
          <Tabs value={tab} onChange={setTab} label="Platform" testid="platform-tabs" tabs={TABS.map(t => (t.key === 'interest' && fresh ? { ...t, count: fresh + ' new' } : t))} />
          {tab === 'interest' && <InterestPanel rows={interestQ.data || []} isLoading={interestQ.isLoading} error={interestQ.error} />}
          {tab === 'ai' && <AiLimitsPanel />}
          {tab === 'wallet' && <WalletCard />}
          {tab === 'payments' && <StripeKeysCard />}
          {tab === 'android' && <AndroidAppCard />}
          {tab === 'services' && <><PlatformStatusCard /><Suspense fallback={null}><ScheduledTestsCard /></Suspense><WeatherKeyCard /></>}
          {tab === 'tenants' && (
            <>
              {added && <Note tone="done" testid="group-added">{added} is added. To let its owner in, switch to the group and invite them on Logins.</Note>}
              <ErrorNote error={groupsQ.error} />
              {groupsQ.isLoading && <Spinner />}
              {/* The API answers with an empty list when the database is too slow to say. */}
              {groupsQ.data && !groups.length && (
                <Note>
                  <span className="flex flex-wrap items-center gap-3"><span className="flex-1 min-w-[14rem]">No groups to show. If there should be some, the list didn&apos;t load.</span>
                    <Btn className="text-foreground" busy={groupsQ.isFetching} onClick={() => groupsQ.refetch()}>Try again</Btn></span>
                </Note>
              )}
              <GroupList groups={groups.filter(g => g.is_active)} onOpen={openGroup} />
              {groups.some(g => !g.is_active) && (
                <>
                  <h2 className="text-lg font-extrabold pt-2">Switched off</h2>
                  <GroupList groups={groups.filter(g => !g.is_active)} onOpen={openGroup} />
                </>
              )}
            </>
          )}
        </div>
      </div>
      {creating && <NewGroup onClose={() => setCreating(false)} onCreated={name => { setCreating(false); setAdded(name) }} />}
      {/* Keyed by group: its fields are read once, as it opens. */}
      {open && <GroupDrawer key={open.id} group={open} onClose={() => setOpenId(null)} />}
    </div>
  )
}

function GroupList({ groups, onOpen }) {
  if (!groups.length) return null
  return (
    <div className="rounded-xl border bg-background divide-y overflow-hidden">
      {groups.map(g => (
        // kit-ok: the whole row opens the group
        <button key={g.id} type="button" onClick={() => onOpen(g.id)} data-testid="group-row"
          className="w-full min-h-[68px] px-4 py-3 flex items-center gap-3 text-left hover:bg-accent touch-manipulation">
          <span className="flex-1 min-w-0">
            <span className="text-base font-semibold flex flex-wrap items-center gap-2"><span className="break-words min-w-0">{g.name}</span><Chip>{planWord(g.plan)}</Chip>
              {g.is_practice && <Chip tone="info" testid="tenant-practice">Practice</Chip>}
              {!g.auth0_org_id && <Chip tone="late">Nobody can sign in: no Auth0 organisation</Chip>}
              {g.stripe_mode === 'own' && <Chip tone={g.stripe_own_ready ? 'info' : 'due'} testid="tenant-own-stripe">Own Stripe{g.stripe_own_ready ? '' : ', keys not added'}</Chip>}
            </span>
            <span className="block text-sm text-muted-foreground">{groupLine(g)}</span>
          </span>
          <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" />
        </button>
      ))}
    </div>
  )
}

const nameHint = 'Used wherever a group has no Brand name.'
const PRACTICE_HINT = 'A group to try things out in. Its emails are not sent and it takes no real card payments. Tills, kitchen screens and kiosks can be switched on in its live restaurant.'
const slugHint = 'Small letters, digits and hyphens. No two groups share one.'

function NewGroup({ onClose, onCreated }) {
  const api = useApi()
  const qc = useQueryClient()
  const [name, setName] = useState('')
  const [slug, setSlug] = useState('')
  const [plan, setPlan] = useState('starter')
  const [orgId, setOrgId] = useState('')
  const [practice, setPractice] = useState(false)
  const [autoProvision, setAutoProvision] = useState(true)
  const [made, setMade] = useState(null)   // the group, when its sign-in couldn't be set up
  const create = useMutation({
    mutationFn: () => api.post('/platform/tenants', {
      name: name.trim(), slug: slug.trim().toLowerCase(), plan, is_practice: practice,
      auth0_org_id: orgId.trim() || undefined,
      auto_provision: autoProvision && !orgId.trim(),
    }),
    onSuccess: data => {
      qc.invalidateQueries({ queryKey: ['platform-tenants'] })
      if (data?.auth0_provisioning?.error) setMade(data)
      else onCreated(data.name)
    },
  })
  if (made) {
    return (
      <Modal title={made.name + ' is added'} onClose={onClose} dirty={false} footer={<Btn kind="main" onClick={onClose}>Done</Btn>}>
        <Note>
          <p className="font-semibold">Nobody can sign in to it yet: its Auth0 organisation couldn&apos;t be made.</p>
          <p className="mt-1 break-words">{made.auth0_provisioning.error}</p>
        </Note>
        <p className="text-sm">Make the organisation in Auth0 by hand, then open the group in the list and paste the organisation&apos;s id.</p>
      </Modal>
    )
  }
  const ready = !!name.trim() && !!slug.trim()
  return (
    <Modal title="New restaurant group" onClose={onClose} dirty={!!(name || slug || orgId)}
      footer={<>
        <Btn kind="main" type="submit" form="new-group" busy={create.isPending} disabled={!ready}>Add the group</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <form id="new-group" className="space-y-4" onSubmit={e => { e.preventDefault(); if (ready && !create.isPending) create.mutate() }}>
        <Field label="Account name" hint={nameHint}><input value={name} onChange={e => setName(e.target.value)} maxLength={200} placeholder="Wingstop UK" className={inputCls} /></Field>
        <Field label="Short name" hint={slugHint}><input value={slug} onChange={e => setSlug(slugOf(e.target.value))} maxLength={100} placeholder="wingstop-uk" className={cn(inputCls, 'font-mono')} /></Field>
        <Field label="Plan"><Pick value={plan} onChange={setPlan} options={PLANS} className="w-full" /></Field>
        <Check checked={practice} onChange={setPractice} label="For practice only" hint={PRACTICE_HINT} />
        {!orgId.trim() && (
          <Check checked={autoProvision} onChange={setAutoProvision} label="Set up its sign-in for me"
            hint="Makes the group's Auth0 organisation, with passwords and Google sign-in. Macaroonie's Auth0 app needs the create:organizations and create:organization_connections permissions." />
        )}
        <Field label="Auth0 organisation id (optional)" hint="Only for a group that already has one in Auth0. It starts with org_.">
          <input value={orgId} onChange={e => setOrgId(e.target.value)} placeholder="org_..." className={cn(inputCls, 'font-mono')} />
        </Field>
        {!orgId.trim() && !autoProvision && <Note>Nobody can sign in to the group until it has an Auth0 organisation.</Note>}
        <ErrorNote error={create.error} />
      </form>
    </Modal>
  )
}

/** The group in the kept list with what a save answered, so its row and its Saved are right at once. */
const keep = (qc, id, patch) => qc.setQueryData(['platform-tenants'], list => list?.map(g => (g.id === id ? { ...g, ...patch } : g)))

function GroupDrawer({ group, onClose }) {
  const [details, setDetails] = useState(false)
  const [payments, setPayments] = useState(false)
  return (
    <Drawer wide title={group.name} subtitle={groupLine(group) + ', since ' + dayWords(group.created_at)} onClose={onClose} dirty={details || payments}>
      <GroupDetails group={group} onDirty={setDetails} />
      {group.is_practice && <CopyVenue group={group} />}
      <CardPayments group={group} onDirty={setPayments} />
    </Drawer>
  )
}

function GroupDetails({ group: g, onDirty }) {
  const api = useApi()
  const qc = useQueryClient()
  const [f, setF] = useState({ name: g.name, slug: g.slug, plan: g.plan, orgId: g.auth0_org_id || '', active: g.is_active, practice: !!g.is_practice, fee: String(Number(g.ordering_fee_percent ?? 0)) })
  const set = (k, v) => setF(x => ({ ...x, [k]: v }))
  const [asking, setAsking] = useState(false)
  const fee = feeOf(f.fee)
  const body = { name: f.name.trim(), slug: f.slug.trim().toLowerCase(), plan: f.plan, auth0_org_id: f.orgId.trim() || null, is_active: f.active, is_practice: f.practice, ordering_fee_percent: fee }
  const now = { name: g.name, slug: g.slug, plan: g.plan, auth0_org_id: g.auth0_org_id || null, is_active: g.is_active, is_practice: !!g.is_practice, ordering_fee_percent: Number(g.ordering_fee_percent ?? 0) }
  const dirty = Object.keys(now).some(k => body[k] !== now[k])
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  const save = useMutation({
    mutationFn: () => api.patch('/platform/tenants/' + g.id, body),
    onSuccess: row => { setAsking(false); keep(qc, g.id, row); qc.invalidateQueries({ queryKey: ['platform-tenants'] }) },
    onError: () => setAsking(false),
  })
  const turnsOff = g.is_active && !f.active
  // What each of the two that need asking about does, when it is being changed.
  const asks = [
    turnsOff && 'Everyone in the group is shut out until it is switched on again. Nothing is deleted.',
    f.practice && !g.is_practice && 'It becomes a practice group: guests and suppliers get no emails from it, and it takes no real card payments. Never do this to a restaurant that is open.',
    !f.practice && g.is_practice && 'It is no longer for practice: its emails go out and its card payments are real. The sales tried out in it stay in its figures.',
  ].filter(Boolean)
  return (
    <Section title="The group">
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Account name" hint={nameHint}><input value={f.name} onChange={e => set('name', e.target.value)} maxLength={200} className={inputCls} data-testid="platform-account-name" /></Field>
        <Field label="Short name" hint={slugHint}><input value={f.slug} onChange={e => set('slug', slugOf(e.target.value))} maxLength={100} className={cn(inputCls, 'font-mono')} /></Field>
        <Field label="Plan"><Pick value={f.plan} onChange={v => set('plan', v)} options={PLANS} className="w-full" /></Field>
        <Field label="Switched on"><Pick value={f.active ? 'on' : 'off'} onChange={v => set('active', v === 'on')} className="w-full"
          options={[{ value: 'on', label: 'On: its people can sign in' }, { value: 'off', label: 'Off: nobody can sign in' }]} /></Field>
      </div>
      <Check checked={f.practice} onChange={v => set('practice', v)} label="For practice only" hint={PRACTICE_HINT} />
      <Field label="Auth0 organisation id" error={f.orgId.trim() ? null : 'Nobody can sign in to the group without one.'}>
        <input value={f.orgId} onChange={e => set('orgId', e.target.value)} placeholder="org_..." className={cn(inputCls, 'font-mono')} />
      </Field>
      <Field label="Online ordering fee, in %" error={fee == null ? 'Type a number from 0 to 20.' : null}
        hint="The platform's share of each web order, before tips. It is kept with every order and voucher sale, and taken from card payments through Macaroonie. A group on its own Stripe account pays no fee.">
        <input value={f.fee} onChange={e => set('fee', e.target.value.replace(/[^\d.,]/g, ''))} inputMode="decimal" className={cn(inputCls, 'w-28 block tabular-nums')} />
      </Field>
      {asking ? (
        <Ask title={(turnsOff ? 'Switch off ' : 'Change ') + g.name + '?'} text={asks.join(' ') + ' Your other changes here are saved with it.'}
          yes={turnsOff ? 'Yes, switch it off' : 'Yes, change it'} busy={save.isPending} onYes={() => save.mutate()} onNo={() => setAsking(false)} testid="group-off" />
      ) : (
        <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} label="Save changes" disabled={!body.name || !body.slug || fee == null} onSave={() => (asks.length ? setAsking(true) : save.mutate())} />
      )}
    </Section>
  )
}

/** A real restaurant copied into a practice group (POST /api/platform/tenants/:id/copy-venue). */
function CopyVenue({ group: g }) {
  const api = useApi()
  const qc = useQueryClient()
  const [from, setFrom] = useState('')
  const [venueId, setVenueId] = useState('')
  const [asking, setAsking] = useState(false)
  const sources = useQuery({ queryKey: ['practice-sources'], queryFn: () => api.get('/platform/practice-sources') })
  const groups = sources.data?.groups || []
  const venues = groups.find(x => x.id === from)?.venues || []
  const venue = venues.find(v => v.id === venueId)
  const copy = useMutation({
    mutationFn: () => api.post('/platform/tenants/' + g.id + '/copy-venue', { copy: venueId }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['platform-tenants'] }),
    onSettled: () => setAsking(false),
  })
  const done = copy.data
  const pick = id => { setVenueId(id); setAsking(false); copy.reset() }
  return (
    <Section title="Copy a restaurant into it" testid="copy-venue"
      hint="Its menus, till and kiosk screens, kitchen, signage screens with their boards, floor plan and its devices' settings. Nobody's name, no sales and no keys are copied. The real restaurant is only read.">
      <ErrorNote error={sources.error || copy.error} />
      <div className="grid sm:grid-cols-2 gap-4">
        <Field label="Restaurant group"><Pick value={from} onChange={v => { setFrom(v); const only = groups.find(x => x.id === v)?.venues; pick(only?.length === 1 ? only[0].id : '') }} className="w-full" data-testid="copy-group"
          options={[{ value: '', label: 'Pick a group' }, ...groups.map(x => ({ value: x.id, label: x.name }))]} /></Field>
        <Field label="Venue"><Pick value={venueId} onChange={pick} disabled={!from} className="w-full" data-testid="copy-from"
          options={[{ value: '', label: 'Pick a venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
      </div>
      {done && (
        <Note tone="done" testid="copy-done">
          <p className="font-semibold">{done.venue_name} is copied: {done.menus === 1 ? '1 menu' : done.menus + ' menus'}, {done.dishes === 1 ? '1 dish' : done.dishes + ' dishes'}, {done.devices === 1 ? '1 device' : done.devices + ' devices'}, {done.screens === 1 ? '1 signage screen' : done.screens + ' signage screens'}{done.plan ? ' and its floor plan' : ''}.</p>
          {!done.plan && <p className="mt-1">It has no floor plan saved: open one in the practice group&apos;s Live restaurant.</p>}
          {done.staff && <p className="mt-1">Sign in to its tills as <strong>{done.staff.name}</strong> with PIN <strong className="tabular-nums">{done.staff.pin}</strong>. Note it now: it isn&apos;t shown again.</p>}
        </Note>
      )}
      {asking ? (
        <Ask title={'Copy ' + venue?.name + ' into ' + g.name + '?'} text="If it was copied before, its menus and settings there are put back to what the real restaurant has now. What was sold there stays."
          yes="Yes, copy it" busy={copy.isPending} onYes={() => copy.mutate()} onNo={() => setAsking(false)} testid="copy-ask" />
      ) : <Btn disabled={!venue || copy.isPending} onClick={() => { copy.reset(); setAsking(true) }}>Copy it</Btn>}
    </Section>
  )
}

const STRIPE_MODES = [
  {
    key: 'connect', label: 'Through Macaroonie (Stripe Connect)',
    hint: 'The group connects its Stripe account to the platform, under Your Stripe account. The online ordering fee above is taken from each card payment.',
  },
  {
    key: 'own', label: 'On the group\'s own Stripe account',
    hint: 'Not linked to the platform\'s Stripe. The group\'s owner or admin adds the account\'s keys under Your Stripe account (Online ordering setup, Card machines, or the settings of Gift vouchers). No platform fee is taken, because Stripe allows one only through Connect: orders and voucher sales record a fee of 0.',
  },
]

/**
 * How the group takes card payments (migration 332): its own section with its
 * own Save (PUT /api/platform/tenants/:id/stripe-mode). Going back to Connect
 * clears the group's own keys, so it asks first.
 */
function CardPayments({ group: g, onDirty }) {
  const api = useApi()
  const qc = useQueryClient()
  const saved = g.stripe_mode || 'connect'
  const [mode, setMode] = useState(saved)
  const [asking, setAsking] = useState(false)
  const dirty = mode !== saved
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  const save = useMutation({
    mutationFn: () => api.put('/platform/tenants/' + g.id + '/stripe-mode', { mode }),
    onSuccess: res => {
      setMode(res.stripe_mode)
      setAsking(false)
      keep(qc, g.id, { stripe_mode: res.stripe_mode, stripe_own_ready: !!res.own?.saved })
      qc.invalidateQueries({ queryKey: ['platform-tenants'] })
    },
    onError: () => setAsking(false),
  })
  return (
    <Section title="Card payments" testid="tenant-stripe-mode">
      <p className="text-sm" data-testid="tenant-stripe-now">
        Now: {saved === 'own' ? 'on the group\'s own Stripe account' + (g.stripe_own_ready ? ', keys added' : ', keys not added yet') : 'through Macaroonie (Stripe Connect)'}.
      </p>
      <div role="radiogroup" aria-label="How the group takes card payments" className="space-y-2">
        {STRIPE_MODES.map(m => (
          <label key={m.key} className={cn('flex items-start gap-3 rounded-xl border-2 bg-background p-4 min-h-[48px] cursor-pointer touch-manipulation', mode === m.key ? 'border-foreground' : 'border-transparent')}>
            <input type="radio" name={'stripe-mode-' + g.id} value={m.key} checked={mode === m.key} onChange={() => { setMode(m.key); setAsking(false) }}
              className="mt-0.5 h-5 w-5 shrink-0 accent-[hsl(var(--primary-ink,var(--primary)))]" data-testid={'tenant-stripe-' + m.key} />
            <span className="min-w-0">
              <span className="text-sm font-semibold block">{m.label}</span>
              <span className="text-sm text-muted-foreground block">{m.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {asking ? (
        <Ask title="Go back to Stripe Connect?" testid="tenant-stripe-sure" yes="Yes, back to Connect" no="Keep it" busy={save.isPending} onYes={() => save.mutate()} onNo={() => setAsking(false)}
          text="The group's own Stripe keys are removed here, and its payment notices are taken off its Stripe account. Payments already taken stay in that account: they are refunded in its Stripe dashboard." />
      ) : (
        <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} label={<span data-testid="tenant-stripe-save">Save card payments</span>} onSave={() => (saved === 'own' && mode === 'connect' ? setAsking(true) : save.mutate())} />
      )}
    </Section>
  )
}
