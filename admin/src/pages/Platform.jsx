// src/pages/Platform.jsx
//
// Platform admin dashboard — tenant list, create, edit, stats, and the
// register-interest forms from the platform page (InterestPanel). A tenant's
// edit card has its own Card payments section: Stripe Connect or the group's
// own Stripe account (migration 332, StripeModeSection).
// Only accessible to platform admins (gated in API + hidden in nav).

import { useState, lazy, Suspense } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Building2, Plus, Loader2, X, Check, Users, MapPin,
  Calendar, Globe, ChevronRight,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import InterestPanel from '@/components/platform/InterestPanel'
import AiLimitsPanel from '@/components/platform/AiLimitsPanel'
import WalletCard from '@/components/platform/WalletCard'
import AndroidAppCard from '@/components/platform/AndroidAppCard'
import StripeKeysCard from '@/components/platform/StripeKeysCard'
import WeatherKeyCard from '@/components/platform/WeatherKeyCard'
import PlatformStatusCard from '@/components/platform/PlatformStatusCard'
// The testing area's card (public in areas.json): each nightly tool's run of
// last night. Loaded with the tab, kept out of the main bundle (rule 24).
const TestsLastNightCard = lazy(() => import('@/components/testing/TestsLastNightCard'))

const PLAN_COLOURS = {
  starter:    'bg-gray-100 text-gray-600',
  pro:        'bg-blue-100 text-blue-700',
  enterprise: 'bg-purple-100 text-purple-700',
}

export default function Platform() {
  const api = useApi()
  const qc  = useQueryClient()
  const [creating, setCreating] = useState(false)
  const [editing,  setEditing]  = useState(null)
  const [tab,      setTab]      = useState(() => {   // 'tenants' | 'interest' | 'ai' | 'payments' | 'wallet' | 'android' | 'services'
    // ?tab=services is where a run opened from "Tests last night" comes back to.
    const t = new URLSearchParams(window.location.search).get('tab')
    return ['interest', 'ai', 'payments', 'wallet', 'android', 'services'].includes(t) ? t : 'tenants'
  })

  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })

  const isPlatformAdmin = !!me?.is_platform_admin

  const { data: tenants = [], isLoading } = useQuery({
    queryKey: ['platform-tenants'],
    queryFn:  () => api.get('/platform/tenants'),
    enabled:  isPlatformAdmin,
  })

  const { data: interest = [], isLoading: interestLoading } = useQuery({
    queryKey: ['platform-interest'],
    queryFn:  () => api.get('/platform/interest'),
    enabled:  isPlatformAdmin,
  })
  const newInterest = interest.filter(r => r.status === 'new').length

  const activeTenants   = tenants.filter(t => t.is_active)
  const inactiveTenants = tenants.filter(t => !t.is_active)

  if (!isPlatformAdmin) {
    return (
      <div className="flex items-center justify-center h-full text-sm text-muted-foreground">
        Platform admin access required.
      </div>
    )
  }

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between px-6 h-14 border-b shrink-0 bg-background">
        <div>
          <h1 className="font-semibold">Platform</h1>
          <p className="text-xs text-muted-foreground">
            {activeTenants.length} active tenant{activeTenants.length !== 1 ? 's' : ''}
          </p>
        </div>
        <button onClick={() => setCreating(true)}
          className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[44px] inline-flex items-center gap-2 touch-manipulation">
          <Plus className="w-4 h-4" /> New tenant
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto p-6 space-y-6">
          <div className="inline-flex flex-wrap rounded-lg border overflow-hidden">
            {[['tenants', 'Tenants'], ['interest', 'Registered interest'], ['ai', 'AI usage'], ['payments', 'Payments'], ['wallet', 'Loyalty wallets'], ['android', 'Macaroonie Player'], ['services', 'Services']].map(([v, l]) => (
              <button key={v} type="button" onClick={() => setTab(v)}
                className={cn('h-11 px-4 text-sm font-medium touch-manipulation inline-flex items-center gap-2',
                  tab === v ? 'bg-primary text-primary-foreground' : 'bg-background hover:bg-muted')}>
                {l}
                {v === 'interest' && newInterest > 0 && (
                  <span className={cn('rounded-full px-1.5 text-[11px]', tab === v ? 'bg-white/20' : 'bg-amber-100 text-amber-800')}>{newInterest} new</span>
                )}
              </button>
            ))}
          </div>

          {tab === 'interest' && <InterestPanel rows={interest} isLoading={interestLoading} />}
          {tab === 'ai' && <AiLimitsPanel />}
          {tab === 'wallet' && <WalletCard />}
          {tab === 'payments' && <StripeKeysCard />}
          {tab === 'android' && <AndroidAppCard />}
          {tab === 'services' && <><PlatformStatusCard /><Suspense fallback={null}><TestsLastNightCard /></Suspense><WeatherKeyCard /></>}

          {tab === 'tenants' && <>
          {/* Stats overview */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <StatCard icon={Building2} label="Active tenants" value={activeTenants.length} />
            <StatCard icon={MapPin} label="Total venues"
              value={tenants.reduce((s, t) => s + Number(t.venue_count || 0), 0)} />
            <StatCard icon={Users} label="Total users"
              value={tenants.reduce((s, t) => s + Number(t.user_count || 0), 0)} />
            <StatCard icon={Calendar} label="Tenants on Pro+"
              value={tenants.filter(t => t.plan !== 'starter').length} />
          </div>

          {creating && (
            <CreateTenantCard onClose={() => setCreating(false)}
              onCreated={() => { setCreating(false); qc.invalidateQueries({ queryKey: ['platform-tenants'] }) }} />
          )}

          {/* Keyed by tenant: tapping another row while the card is open starts it again from that tenant (its fields and Card payments). */}
          {editing && (
            <EditTenantCard key={editing.id} tenant={editing} onClose={() => setEditing(null)}
              onSaved={() => { setEditing(null); qc.invalidateQueries({ queryKey: ['platform-tenants'] }) }} />
          )}

          {isLoading ? (
            <div className="flex justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          ) : (
            <>
              <div className="border rounded-xl overflow-hidden bg-background">
                <div className="px-5 py-3 section-head">
                  <h2 className="text-sm font-semibold">Active tenants</h2>
                </div>
                <div className="divide-y">
                  {activeTenants.map(t => (
                    <TenantRow key={t.id} tenant={t} onEdit={() => setEditing(t)} />
                  ))}
                  {activeTenants.length === 0 && (
                    <p className="text-sm text-muted-foreground text-center py-6">No tenants yet.</p>
                  )}
                </div>
              </div>

              {inactiveTenants.length > 0 && (
                <div className="border rounded-xl overflow-hidden bg-background">
                  <div className="px-5 py-3 section-head">
                    <h2 className="text-sm font-semibold text-muted-foreground">Inactive tenants</h2>
                  </div>
                  <div className="divide-y">
                    {inactiveTenants.map(t => (
                      <TenantRow key={t.id} tenant={t} onEdit={() => setEditing(t)} inactive />
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
          </>}
        </div>
      </div>
    </div>
  )
}

function StatCard({ icon: Icon, label, value }) {
  return (
    <div className="border rounded-xl p-4 bg-background">
      <div className="flex items-center gap-2 text-muted-foreground mb-1">
        <Icon className="w-4 h-4" />
        <span className="text-xs">{label}</span>
      </div>
      <p className="text-2xl font-bold">{value}</p>
    </div>
  )
}

function TenantRow({ tenant, onEdit, inactive }) {
  return (
    <button onClick={onEdit}
      className={cn(
        'w-full flex items-center gap-4 px-5 py-3 text-left hover:bg-accent/50 transition-colors touch-manipulation',
        inactive && 'opacity-50',
      )}>
      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <p className="text-sm font-medium truncate">{tenant.name}</p>
          <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-medium', PLAN_COLOURS[tenant.plan])}>
            {tenant.plan}
          </span>
          {!tenant.is_active && (
            <span className="rounded-full px-2 py-0.5 text-[10px] font-medium bg-red-100 text-red-700">inactive</span>
          )}
        </div>
        <p className="text-xs text-muted-foreground truncate">
          {tenant.slug}
          {tenant.stripe_mode === 'own' && (
            <span className="ml-2 rounded-full px-2 py-0.5 text-[10px] font-medium bg-indigo-100 text-indigo-800" data-testid="tenant-own-stripe">
              Own Stripe{tenant.stripe_own_ready ? '' : ': keys not added'}
            </span>
          )}
        </p>
        {tenant.auth0_org_id
          ? <p className="text-xs text-muted-foreground font-mono truncate">{tenant.auth0_org_id}</p>
          : <p className="text-xs text-amber-600 font-medium">No Auth0 org ID — logins will fail</p>
        }
      </div>
      <div className="flex items-center gap-4 text-xs text-muted-foreground shrink-0">
        <span className="flex items-center gap-1"><MapPin className="w-3 h-3" /> {tenant.venue_count}</span>
        <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {tenant.user_count}</span>
      </div>
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

function CreateTenantCard({ onClose, onCreated }) {
  const api = useApi()
  const [name, setName]               = useState('')
  const [slug, setSlug]               = useState('')
  const [plan, setPlan]               = useState('starter')
  const [orgId, setOrgId]             = useState('')
  const [autoProvision, setAutoProvision] = useState(true)
  const [error, setError]             = useState(null)
  const [result, setResult]           = useState(null)

  const create = useMutation({
    mutationFn: () => api.post('/platform/tenants', {
      name: name.trim(),
      slug: slug.trim().toLowerCase(),
      plan,
      auth0_org_id: orgId.trim() || undefined,
      auto_provision: autoProvision && !orgId.trim(),
    }),
    onSuccess: (data) => {
      // Stay open briefly to show provisioning result (or call onCreated immediately).
      const prov = data?.auth0_provisioning
      if (prov?.error) {
        setResult(data)   // surface partial failure inline
      } else {
        onCreated?.()
      }
    },
    onError: (e) => setError(e?.body?.error || e.message),
  })

  return (
    <div className="border rounded-xl overflow-hidden bg-background">
      <div className="px-5 py-3 section-head flex items-center justify-between">
        <h2 className="text-sm font-semibold">Create tenant</h2>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5 space-y-4">
        <div>
          <label className="text-sm font-medium block mb-1">Account name</label>
          <input value={name} autoFocus onChange={e => setName(e.target.value)} placeholder="Wingstop UK"
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
          <p className="text-xs text-muted-foreground mt-1">Used wherever a group has no Brand name.</p>
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Slug</label>
          <input value={slug} onChange={e => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))} placeholder="wingstop-uk"
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary font-mono" />
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Plan</label>
          <select value={plan} onChange={e => setPlan(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background touch-manipulation">
            <option value="starter">Starter</option>
            <option value="pro">Pro</option>
            <option value="enterprise">Enterprise</option>
          </select>
        </div>
        {!orgId.trim() && (
          <label className="flex items-start gap-3 p-3 rounded-md border bg-muted/30 cursor-pointer">
            <input type="checkbox" checked={autoProvision}
              onChange={e => setAutoProvision(e.target.checked)}
              className="mt-0.5 w-4 h-4" />
            <div className="text-sm">
              <p className="font-medium">Auto-provision Auth0 organisation</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Recommended. Creates the Auth0 org, enables Username/Password
                + Google connections, and turns on auto-membership — no Auth0
                dashboard work needed. Requires <code className="font-mono">create:organizations</code>
                {' '}and <code className="font-mono">create:organization_connections</code> scopes
                on the M2M app.
              </p>
            </div>
          </label>
        )}
        <div>
          <label className="text-sm font-medium block mb-1">
            Auth0 Org ID {autoProvision && !orgId.trim() ? '(filled automatically)' : '(paste existing)'}
          </label>
          <p className="text-xs text-muted-foreground mb-1">
            Leave empty to auto-create. Paste an existing <code className="font-mono">org_…</code> id
            to link a tenant to an org you already created in Auth0.
          </p>
          <input value={orgId} onChange={e => setOrgId(e.target.value)} placeholder="org_xxxxxxxxx"
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary font-mono" />
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        {result?.auth0_provisioning?.error && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900">
            <p className="font-medium">Tenant created, but Auth0 provisioning failed:</p>
            <p className="mt-1 font-mono">{result.auth0_provisioning.error}</p>
            <p className="mt-2">
              The tenant exists in the database. To finish setup: create the org manually
              in Auth0, then click the tenant row and paste the org id.
            </p>
            <button onClick={() => { setResult(null); onCreated?.() }}
              className="mt-2 text-xs text-primary underline">Continue</button>
          </div>
        )}
        <div className="flex justify-end gap-2 pt-2 border-t">
          <button onClick={onClose} className="text-xs text-muted-foreground px-3 py-1.5">Cancel</button>
          <button onClick={() => create.mutate()} disabled={!name || !slug || create.isPending}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {create.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Create tenant
          </button>
        </div>
      </div>
    </div>
  )
}

const STRIPE_MODES = [
  {
    key: 'connect', label: 'Through Macaroonie (Stripe Connect)',
    hint: 'The group connects a Stripe account to the platform in Your Stripe account. The online ordering fee above is taken from each card payment.',
  },
  {
    key: 'own', label: 'The group\'s own Stripe account',
    hint: 'Not linked to the platform\'s Stripe. The group\'s owner or admin adds their account\'s keys in Your Stripe account (Online ordering setup, Card machines or Gift vouchers > Settings). No platform fee is taken: Stripe allows one only through Connect, so orders and voucher sales record a fee of 0.',
  },
]

/**
 * How the tenant takes card payments (migration 332): its own section with its
 * own Save (PUT /api/platform/tenants/:id/stripe-mode). Going back to Connect
 * clears the group's own keys, so it asks first.
 */
function StripeModeSection({ tenant }) {
  const api = useApi()
  const qc = useQueryClient()
  const [saved, setSaved] = useState(tenant.stripe_mode || 'connect')
  const [mode, setMode] = useState(tenant.stripe_mode || 'connect')
  const [ownReady, setOwnReady] = useState(!!tenant.stripe_own_ready)
  const [sure, setSure] = useState(false)
  const [error, setError] = useState(null)
  const save = useMutation({
    mutationFn: () => api.put(`/platform/tenants/${tenant.id}/stripe-mode`, { mode }),
    onSuccess: res => {
      setSaved(res.stripe_mode)
      setMode(res.stripe_mode)
      setOwnReady(!!res.own?.saved)
      setSure(false)
      setError(null)
      qc.invalidateQueries({ queryKey: ['platform-tenants'] })
    },
    onError: e => { setError(e?.body?.error || e.message); setSure(false) },
  })
  const changed = mode !== saved
  const clears = saved === 'own' && mode === 'connect'
  const onSave = () => (clears && !sure ? setSure(true) : save.mutate())

  return (
    <fieldset className="border rounded-lg p-4 space-y-3" data-testid="tenant-stripe-mode">
      <legend className="text-sm font-medium px-1">Card payments (Stripe)</legend>
      <p className="text-xs text-muted-foreground" data-testid="tenant-stripe-now">
        Now: {saved === 'own'
          ? 'the group\'s own Stripe account' + (ownReady ? ', keys added' : ', keys not added yet')
          : 'through Macaroonie (Stripe Connect)'}
      </p>
      <div className="space-y-2">
        {STRIPE_MODES.map(m => (
          <label key={m.key} className={cn('flex items-start gap-3 rounded-md border p-3 min-h-[48px] cursor-pointer touch-manipulation',
            mode === m.key ? 'border-primary bg-primary/5' : 'hover:bg-muted/40')}>
            <input type="radio" name={'stripe-mode-' + tenant.id} value={m.key} checked={mode === m.key}
              onChange={() => { setMode(m.key); setSure(false) }} className="mt-1 h-5 w-5" data-testid={'tenant-stripe-' + m.key} />
            <span className="min-w-0">
              <span className="text-sm font-medium block">{m.label}</span>
              <span className="text-xs text-muted-foreground block">{m.hint}</span>
            </span>
          </label>
        ))}
      </div>
      {sure && (
        <div className="rounded-md border border-destructive/40 bg-red-50 p-3 text-sm" data-testid="tenant-stripe-sure">
          Switch back to Stripe Connect? The group&apos;s own Stripe keys are removed here and its payment notices taken off
          its Stripe account. Payments already taken stay in that account: refunds of them are made in its Stripe dashboard.
        </div>
      )}
      {error && <p className="text-xs text-destructive">{error}</p>}
      <div className="flex flex-wrap justify-end gap-2">
        {sure && (
          <button type="button" onClick={() => setSure(false)} className="min-h-[48px] px-4 rounded-md border text-sm touch-manipulation">Keep it</button>
        )}
        <button type="button" onClick={onSave} disabled={!changed || save.isPending} data-testid="tenant-stripe-save"
          className={cn('text-sm font-medium rounded-md px-4 min-h-[48px] inline-flex items-center gap-2 touch-manipulation disabled:opacity-50',
            sure ? 'bg-destructive text-white' : 'bg-primary text-primary-foreground')}>
          {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
          {sure ? 'Yes, back to Connect' : 'Save card payments'}
        </button>
      </div>
    </fieldset>
  )
}

function EditTenantCard({ tenant, onClose, onSaved }) {
  const api = useApi()
  const [name, setName]       = useState(tenant.name)
  const [slug, setSlug]       = useState(tenant.slug)
  const [plan, setPlan]       = useState(tenant.plan)
  const [orgId, setOrgId]     = useState(tenant.auth0_org_id || '')
  const [active, setActive]   = useState(tenant.is_active)
  const [feePct, setFeePct]   = useState(String(Number(tenant.ordering_fee_percent ?? 0)))
  const [error, setError]     = useState(null)

  const save = useMutation({
    mutationFn: () => api.patch(`/platform/tenants/${tenant.id}`, {
      name: name.trim(),
      slug: slug.trim().toLowerCase(),
      plan,
      auth0_org_id: orgId.trim() || null,
      is_active: active,
      ordering_fee_percent: Math.min(20, Math.max(0, Number(feePct) || 0)),
    }),
    onSuccess: () => onSaved?.(),
    onError: (e) => setError(e?.body?.error || e.message),
  })

  return (
    <div className="border rounded-xl overflow-hidden bg-background">
      <div className="px-5 py-3 section-head flex items-center justify-between">
        <h2 className="text-sm font-semibold">Edit: {tenant.name}</h2>
        <button onClick={onClose} className="p-1 text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
      </div>
      <div className="p-5 space-y-4">
        <div>
          <label className="text-sm font-medium block mb-1">Account name</label>
          <input value={name} onChange={e => setName(e.target.value)} data-testid="platform-account-name"
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
          <p className="text-xs text-muted-foreground mt-1">Used wherever a group has no Brand name.</p>
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Slug</label>
          <input value={slug} onChange={e => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary font-mono" />
        </div>
        <div className="grid grid-cols-2 gap-4">
          <div>
            <label className="text-sm font-medium block mb-1">Plan</label>
            <select value={plan} onChange={e => setPlan(e.target.value)}
              className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background touch-manipulation">
              <option value="starter">Starter</option>
              <option value="pro">Pro</option>
              <option value="enterprise">Enterprise</option>
            </select>
          </div>
          <div>
            <label className="text-sm font-medium block mb-1">Status</label>
            <select value={active ? 'active' : 'inactive'} onChange={e => setActive(e.target.value === 'active')}
              className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] bg-background touch-manipulation">
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Auth0 Org ID</label>
          <input value={orgId} onChange={e => setOrgId(e.target.value)}
            className="w-full border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary font-mono" />
        </div>
        <div>
          <label className="text-sm font-medium block mb-1">Online ordering fee (%)</label>
          <input value={feePct} onChange={e => setFeePct(e.target.value)} inputMode="decimal" type="number" min="0" max="20" step="0.1"
            className="w-32 border rounded-md px-3 py-2 text-sm min-h-[44px] touch-manipulation focus:outline-none focus:ring-1 focus:ring-primary" />
          <p className="text-xs text-muted-foreground mt-1">The platform's fee on this tenant's web orders, as a % of the order subtotal (tips excluded). Recorded on every order and voucher sale, and taken from card payments through Stripe Connect. A tenant on its own Stripe account (Card payments below) pays no fee: it is recorded as 0.</p>
        </div>
        <StripeModeSection tenant={tenant} />
        <div className="text-xs text-muted-foreground space-y-1">
          <p>Venues: {tenant.venue_count} · Users: {tenant.user_count}</p>
          <p>Created: {new Date(tenant.created_at).toLocaleDateString('en-GB')}</p>
        </div>
        {error && <p className="text-xs text-destructive">{error}</p>}
        <div className="flex justify-end gap-2 pt-2 border-t">
          <button onClick={onClose} className="text-xs text-muted-foreground px-3 py-1.5">Cancel</button>
          <button onClick={() => save.mutate()} disabled={!name || !slug || save.isPending}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save changes
          </button>
        </div>
      </div>
    </div>
  )
}
