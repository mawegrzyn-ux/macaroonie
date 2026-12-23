// src/pages/EmailTemplates.jsx (emails)
//
// The Emails page, /email-templates: every email a guest gets.
//   Designs     the guest email designer (components/emails/EmailDesigner.jsx):
//               each kind's design (shared/emails/), per group or per
//               location, and the look round them all, with the preview.
//   Settings    each location's sender: provider, keys, from name and address,
//               reply-to, the inbox logo.
//   Sent emails the last 50 deliveries (email_log).
// Loaded with React.lazy (routes/emails.jsx): the designer brings TipTap,
// @dnd-kit and the website builder's pickers.
//
// Guest emails = View: everything can be read and previewed (provider
// secrets aren't sent), nothing saved, reset or sent. Leaving the Designs
// tab with a design not saved asks first (website's leaveGuard.jsx).

import { useState, useEffect, useMemo, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Mail, Save, Loader2, Check, Settings, Send, Copy,
  Image as ImageIcon, Palette,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { ReadOnlyNotice, ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { cn } from '@/lib/utils'
import { LeaveGuardProvider, useLeaveGuardRoot } from '@/components/website-builder/leaveGuard'
import EmailDesigner from '@/components/emails/EmailDesigner'

const PROVIDERS = [
  { value: 'sendgrid', label: 'SendGrid',       desc: 'Default. Uses SENDGRID_API_KEY from env if no per-venue key.' },
  { value: 'postmark', label: 'Postmark',       desc: 'Recommended for transactional. Strong deliverability; branded click domain handled automatically.' },
  { value: 'mailgun',  label: 'Mailgun',         desc: 'Good high-volume option. Requires API key + domain per venue (US or EU region).' },
  { value: 'ses',      label: 'AWS SES',         desc: 'Cheapest at scale. Requires production-access form on first use.' },
  { value: 'smtp',     label: 'SMTP (custom)',   desc: 'Any SMTP server (Outlook, Gmail, self-hosted).' },
]

function SectionCard({ title, description, action, children }) {
  return (
    <div className="bg-background border rounded-xl overflow-hidden">
      <div className="px-5 py-3 section-head flex items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold">{title}</h2>
          {description && <p className="text-xs text-muted-foreground mt-0.5">{description}</p>}
        </div>
        {action}
      </div>
      <div className="p-5 space-y-4">{children}</div>
    </div>
  )
}

function FormRow({ label, hint, children }) {
  return (
    <div>
      <label className="text-sm font-medium block mb-1">{label}</label>
      {hint && <p className="text-xs text-muted-foreground mb-1.5">{hint}</p>}
      {children}
    </div>
  )
}

function TextInput({ className = '', ...props }) {
  return (
    <input className={cn(
      'w-full border rounded-md px-3 py-2 text-sm bg-background',
      'focus:outline-none focus:ring-1 focus:ring-primary min-h-[44px] touch-manipulation',
      className,
    )} {...props} />
  )
}

function Toggle({ value, onChange, label }) {
  return (
    <button type="button" onClick={() => onChange(!value)}
      className={cn(
        'relative inline-flex h-6 w-11 items-center rounded-full transition-colors touch-manipulation',
        value ? 'bg-primary' : 'bg-muted-foreground/30',
      )} aria-label={label}>
      <span className={cn(
        'inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform',
        value ? 'translate-x-6' : 'translate-x-1',
      )} />
    </button>
  )
}

// ── Email settings ──────────────────────────────────────────

function InboxLogoCard({ fromEmail }) {
  const api = useApi()
  const qc  = useQueryClient()
  const fileRef = useRef(null)
  const [copied, setCopied] = useState(false)
  const [error, setError] = useState(null)

  const { data: tenantSite } = useQuery({
    queryKey: ['tenant-site'],
    queryFn:  () => api.get('/website/tenant-site'),
  })

  const host = tenantSite?.custom_domain && tenantSite.custom_domain_verified
    ? tenantSite.custom_domain
    : tenantSite?.subdomain_slug
      ? `${tenantSite.subdomain_slug}.macaroonie.com`
      : null
  const logoUrl = host ? `https://${host}/bimi.svg` : null
  const fromDomain = (fromEmail || '').split('@')[1] || host || 'yourdomain.com'
  const dnsValue = logoUrl ? `v=BIMI1; l=${logoUrl};` : ''

  const save = useMutation({
    mutationFn: (bimi_svg) => api.patch('/website/tenant-site', { bimi_svg }),
    onSuccess: (row) => {
      qc.setQueryData(['tenant-site'], row)
      setError(null)
    },
    onError: (e) => setError(e?.body?.error || e.message || 'Upload failed'),
  })

  function onFile(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => save.mutate(String(reader.result || ''))
    reader.readAsText(file)
  }

  async function copyDns() {
    if (!dnsValue) return
    try {
      await navigator.clipboard.writeText(dnsValue)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch { /* ignore */ }
  }

  return (
    <SectionCard title="Inbox logo (BIMI)"
      description="The picture next to your name in Gmail, Apple Mail, Yahoo and Fastmail. It is not set inside the email — mail clients look up a DNS record on the From domain.">
      <ol className="list-decimal ml-5 space-y-1 text-xs text-muted-foreground">
        <li>Authenticate the From domain (SPF + DKIM) and set DMARC to <code>p=quarantine</code> or <code>p=reject</code>.</li>
        <li>Upload a square SVG logo (solid background, no photos, no transparency).</li>
        <li>Add the TXT record below at your DNS host. Gmail and Apple Mail also need a Verified Mark Certificate (VMC) from DigiCert or Entrust — about £1k/year. Yahoo and Fastmail show the logo without one.</li>
      </ol>

      <div className="flex items-center gap-4">
        <div className="w-16 h-16 rounded-md border bg-muted/40 overflow-hidden flex items-center justify-center shrink-0">
          {tenantSite?.bimi_svg
            ? <img src={`data:image/svg+xml;utf8,${encodeURIComponent(tenantSite.bimi_svg)}`} alt="" className="w-full h-full object-contain" />
            : <Mail className="w-6 h-6 text-muted-foreground" />}
        </div>
        <div className="space-y-1.5">
          <input ref={fileRef} type="file" accept=".svg,image/svg+xml" hidden
            onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }} />
          <button type="button" onClick={() => fileRef.current?.click()}
            disabled={save.isPending}
            className="inline-flex items-center gap-1.5 border rounded-md px-3 py-2 text-sm hover:bg-accent min-h-[40px]">
            {save.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImageIcon className="w-4 h-4" />}
            {tenantSite?.bimi_svg ? 'Replace SVG' : 'Upload SVG'}
          </button>
          {tenantSite?.bimi_svg && (
            <button type="button" onClick={() => save.mutate(null)}
              className="block text-xs text-destructive hover:underline">Remove</button>
          )}
        </div>
      </div>
      {error && <p className="text-xs text-destructive">{error}</p>}

      {logoUrl && (
        <FormRow label="Public logo URL">
          <code className="text-xs break-all">{logoUrl}</code>
        </FormRow>
      )}

      <FormRow label={`DNS TXT on ${fromDomain}`}
        hint="Host name: default._bimi  — add this at the registrar for the From domain, not Macaroonie.">
        <div className="flex items-start gap-2">
          <pre className="flex-1 text-xs bg-muted/50 border rounded-md px-3 py-2 overflow-x-auto whitespace-pre-wrap break-all">
            {dnsValue || 'Upload a logo and set From email first.'}
          </pre>
          <button type="button" onClick={copyDns} disabled={!dnsValue}
            className="inline-flex items-center gap-1 border rounded-md px-2 py-2 text-xs hover:bg-accent min-h-[36px] shrink-0 disabled:opacity-40">
            {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
        </div>
      </FormRow>
    </SectionCard>
  )
}

const SECRET_KEYS = ['provider_api_key', 'provider_secret', 'smtp_pass']

/**
 * A provider key box. The saved key is never sent to the browser: with one
 * saved, the box says so (its last four) and stays empty until a new key is
 * typed; Remove clears it on Save.
 */
function SecretInput({ field, state, setState, hint, placeholder }) {
  const removing = state[field] === null
  if (removing) {
    return (
      <div className="flex items-center gap-2 min-h-[40px]">
        <span className="text-sm text-muted-foreground flex-1">Will be removed when you save.</span>
        <button type="button" onClick={() => setState(s => ({ ...s, [field]: '' }))}
          className="text-sm underline min-h-[40px] px-2 touch-manipulation">Keep it</button>
      </div>
    )
  }
  return (
    <div className="flex items-center gap-2">
      <TextInput type="password" autoComplete="new-password" value={state[field]}
        onChange={e => setState(s => ({ ...s, [field]: e.target.value }))}
        placeholder={hint ? 'Saved, ends ' + hint + '. Type a new one to replace it' : placeholder} />
      {hint && !state[field] && (
        <button type="button" onClick={() => setState(s => ({ ...s, [field]: null }))}
          className="text-sm underline min-h-[40px] px-2 shrink-0 touch-manipulation">Remove</button>
      )}
    </div>
  )
}

function EmailSettings({ venueId }) {
  const api = useApi()
  const qc  = useQueryClient()

  const { data: settings = {} } = useQuery({
    queryKey: ['email-settings', venueId],
    queryFn:  () => api.get(`/email-templates/settings/${venueId}`),
    enabled:  !!venueId,
  })
  const hasSettings = !!settings?.id

  const initial = useMemo(() => ({
    email_provider:        settings.email_provider || 'sendgrid',
    from_name:             settings.from_name || '',
    from_email:            settings.from_email || '',
    reply_to:              settings.reply_to || '',
    // Saved keys never come back from the server (migration 179): the boxes
    // start empty, show the saved key's last four, and only a typed key (or
    // Remove, which sets null) is sent.
    provider_api_key:      '',
    provider_secret:       '',
    provider_domain:       settings.provider_domain || '',
    provider_region:       settings.provider_region || '',
    smtp_host:             settings.smtp_host || '',
    smtp_port:             settings.smtp_port || 587,
    smtp_user:             settings.smtp_user || '',
    smtp_pass:             '',
    smtp_secure:           settings.smtp_secure ?? true,
    reminder_enabled:      settings.reminder_enabled ?? true,
    reminder_hours_before: settings.reminder_hours_before ?? 24,
    allow_guest_modify:    settings.allow_guest_modify ?? true,
    allow_guest_cancel:    settings.allow_guest_cancel ?? true,
    cancel_cutoff_hours:   settings.cancel_cutoff_hours ?? 2,
  }), [settings])

  const [state, setState] = useState(initial)
  useEffect(() => setState(initial), [initial])
  const dirty = JSON.stringify(state) !== JSON.stringify(initial)

  const save = useMutation({
    mutationFn: () => {
      const body = { ...state }
      for (const k of ['from_name','from_email','reply_to','provider_domain','provider_region','smtp_host','smtp_user']) {
        if (!body[k]) body[k] = null
      }
      // Keys: typed = replace, null = remove, empty = keep the saved one.
      for (const k of SECRET_KEYS) if (body[k] === '') delete body[k]
      return hasSettings
        ? api.patch(`/email-templates/settings/${venueId}`, body)
        : api.post(`/email-templates/settings/${venueId}`, body)
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['email-settings', venueId] }),
  })

  const set = (k) => (v) => setState(s => ({ ...s, [k]: typeof v === 'object' && v?.target ? v.target.value : v }))
  const provider = state.email_provider

  return (
    <div className="space-y-5">
      {/* Provider */}
      <SectionCard title="Email provider"
        description="Choose how emails are delivered for this venue. SendGrid uses the platform key by default.">
        <div className="grid grid-cols-2 gap-2">
          {PROVIDERS.map(p => (
            <button key={p.value} onClick={() => setState(s => ({ ...s, email_provider: p.value }))}
              className={cn(
                'text-left border rounded-lg p-3 transition-colors touch-manipulation',
                provider === p.value ? 'border-primary bg-primary/5' : 'hover:border-primary/40',
              )}>
              <div className="text-sm font-medium">{p.label}</div>
              <div className="text-xs text-muted-foreground mt-0.5">{p.desc}</div>
            </button>
          ))}
        </div>
      </SectionCard>

      {/* Provider credentials */}
      {(provider === 'sendgrid' || provider === 'postmark' || provider === 'mailgun' || provider === 'ses') && (
        <SectionCard title="Provider credentials"
          description={provider === 'sendgrid' ? 'Optional — falls back to the platform SENDGRID_API_KEY.'
                     : provider === 'postmark' ? 'Required. Use the Server Token from Postmark → Servers → your server → API Tokens.'
                     : 'Required for this provider.'}>
          <FormRow label={provider === 'postmark' ? 'Server token' : provider === 'ses' ? 'Access key ID' : 'API key'}>
            <SecretInput field="provider_api_key" state={state} setState={setState} hint={settings.provider_api_key_hint}
              placeholder={provider === 'sendgrid' ? 'Leave blank to use platform key' : 'Required'} />
          </FormRow>
          {provider === 'postmark' && (
            <FormRow label="Message stream" hint="Leave as 'outbound' for booking confirmations. Use a different stream for marketing if you set one up.">
              <TextInput value={state.provider_domain} onChange={set('provider_domain')} placeholder="outbound" />
            </FormRow>
          )}
          {provider === 'mailgun' && (
            <>
              <FormRow label="Mailgun domain" hint="e.g. mg.yourdomain.com">
                <TextInput value={state.provider_domain} onChange={set('provider_domain')} />
              </FormRow>
              <FormRow label="Mailgun region" hint="EU accounts MUST select EU — the US endpoint silently 401s on EU keys.">
                <select value={state.provider_region || 'us'} onChange={set('provider_region')}
                  className="text-sm border rounded-md px-3 py-2 bg-background min-h-[40px] touch-manipulation">
                  <option value="us">US (api.mailgun.net)</option>
                  <option value="eu">EU (api.eu.mailgun.net)</option>
                </select>
              </FormRow>
            </>
          )}
          {provider === 'ses' && (
            <>
              <FormRow label="Secret access key">
                <SecretInput field="provider_secret" state={state} setState={setState} hint={settings.provider_secret_hint} placeholder="Required" />
              </FormRow>
              <FormRow label="AWS region" hint="e.g. eu-west-1">
                <TextInput value={state.provider_region} onChange={set('provider_region')} placeholder="eu-west-1" />
              </FormRow>
            </>
          )}
        </SectionCard>
      )}

      {provider === 'smtp' && (
        <SectionCard title="SMTP settings">
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Host">
              <TextInput value={state.smtp_host} onChange={set('smtp_host')} placeholder="smtp.gmail.com" />
            </FormRow>
            <FormRow label="Port">
              <TextInput type="number" value={state.smtp_port} onChange={e => setState(s => ({ ...s, smtp_port: Number(e.target.value) }))} />
            </FormRow>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <FormRow label="Username">
              <TextInput value={state.smtp_user} onChange={set('smtp_user')} />
            </FormRow>
            <FormRow label="Password">
              <SecretInput field="smtp_pass" state={state} setState={setState} hint={settings.smtp_pass_hint} />
            </FormRow>
          </div>
          <div className="flex items-center gap-3">
            <Toggle value={state.smtp_secure} onChange={set('smtp_secure')} label="Use TLS" />
            <span className="text-sm text-muted-foreground">Secure connection (TLS)</span>
          </div>
        </SectionCard>
      )}

      {/* From / reply-to */}
      <SectionCard title="Sender identity">
        <div className="grid grid-cols-2 gap-3">
          <FormRow label="From name" hint="e.g. Wingstop Covent Garden">
            <TextInput value={state.from_name} onChange={set('from_name')} />
          </FormRow>
          <FormRow label="From email" hint="Must be verified with your provider.">
            <TextInput type="email" value={state.from_email} onChange={set('from_email')} placeholder="noreply@yourdomain.com" />
          </FormRow>
        </div>
        <FormRow label="Reply-to" hint="Where guest replies go. Defaults to from email.">
          <TextInput type="email" value={state.reply_to} onChange={set('reply_to')} />
        </FormRow>
      </SectionCard>

      <InboxLogoCard fromEmail={state.from_email} />

      {/* Reminder */}
      <SectionCard title="Reminders">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Send reminder emails</p>
            <p className="text-xs text-muted-foreground">Automatically send a reminder before each booking.</p>
          </div>
          <Toggle value={state.reminder_enabled} onChange={set('reminder_enabled')} label="Reminders" />
        </div>
        {state.reminder_enabled && (
          <FormRow label="Hours before booking" hint="1 = 1 hour before, 24 = 1 day before, 48 = 2 days before.">
            <div className="flex items-center gap-3">
              <input type="range" min={1} max={72} value={state.reminder_hours_before}
                onChange={e => setState(s => ({ ...s, reminder_hours_before: Number(e.target.value) }))}
                className="flex-1 accent-primary" />
              <span className="text-sm font-mono w-16 text-right">{state.reminder_hours_before}h</span>
            </div>
          </FormRow>
        )}
      </SectionCard>

      {/* Guest permissions */}
      <SectionCard title="Guest self-service"
        description="Controls what guests can do from the manage-booking link in their email.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Allow guests to modify</p>
            <p className="text-xs text-muted-foreground">Change date, time, or number of guests.</p>
          </div>
          <Toggle value={state.allow_guest_modify} onChange={set('allow_guest_modify')} label="Allow modify" />
        </div>
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Allow guests to cancel</p>
            <p className="text-xs text-muted-foreground">Cancel their booking from the email link.</p>
          </div>
          <Toggle value={state.allow_guest_cancel} onChange={set('allow_guest_cancel')} label="Allow cancel" />
        </div>
        {state.allow_guest_cancel && (
          <FormRow label="Cancel cutoff (hours before)"
            hint="Guests cannot cancel within this many hours of the booking start time.">
            <div className="flex items-center gap-3">
              <input type="range" min={0} max={48} value={state.cancel_cutoff_hours}
                onChange={e => setState(s => ({ ...s, cancel_cutoff_hours: Number(e.target.value) }))}
                className="flex-1 accent-primary" />
              <span className="text-sm font-mono w-16 text-right">{state.cancel_cutoff_hours}h</span>
            </div>
          </FormRow>
        )}
      </SectionCard>

      {/* Save */}
      {dirty && (
        <div className="flex items-center justify-end gap-2 pt-2 border-t">
          <button onClick={() => setState(initial)}
            className="text-xs text-muted-foreground hover:text-foreground px-3 py-1.5">Reset</button>
          <button onClick={() => save.mutate()} disabled={save.isPending}
            className="bg-primary text-primary-foreground text-sm font-medium rounded-md px-4 py-2 min-h-[40px] inline-flex items-center gap-2 disabled:opacity-50">
            {save.isPending && <Loader2 className="w-3.5 h-3.5 animate-spin"/>}
            Save settings
          </button>
        </div>
      )}
    </div>
  )
}

// ── Email log ───────────────────────────────────────────────

function EmailLog() {
  const api = useApi()
  const { data: log = [], isLoading } = useQuery({
    queryKey: ['email-log'],
    queryFn:  () => api.get('/email-templates/log?limit=50'),
    refetchInterval: 30_000,
  })

  const STATUS_COLOURS = {
    sent:   'bg-emerald-100 text-emerald-700',
    queued: 'bg-blue-100 text-blue-700',
    failed: 'bg-red-100 text-red-700',
    bounced:'bg-amber-100 text-amber-700',
    skipped:'bg-slate-100 text-slate-600',
  }

  return (
    <SectionCard title="Recent emails" description="Last 50 deliveries across all venues.">
      {isLoading ? (
        <div className="flex justify-center py-8"><Loader2 className="w-5 h-5 animate-spin text-muted-foreground"/></div>
      ) : log.length === 0 ? (
        <p className="text-sm text-muted-foreground text-center py-6">No emails sent yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-muted-foreground border-b">
                <th className="pb-2 pr-3 font-medium">Time</th>
                <th className="pb-2 pr-3 font-medium">Type</th>
                <th className="pb-2 pr-3 font-medium">To</th>
                <th className="pb-2 pr-3 font-medium">Subject</th>
                <th className="pb-2 pr-3 font-medium">Status</th>
              </tr>
            </thead>
            <tbody>
              {log.map(e => (
                <tr key={e.id} className="border-b last:border-0">
                  <td className="py-2 pr-3 whitespace-nowrap text-muted-foreground">
                    {new Date(e.created_at).toLocaleString('en-GB', { day:'numeric', month:'short', hour:'2-digit', minute:'2-digit' })}
                  </td>
                  <td className="py-2 pr-3 capitalize">{e.template_type}</td>
                  <td className="py-2 pr-3 truncate max-w-[160px]">{e.recipient}</td>
                  <td className="py-2 pr-3 truncate max-w-[200px] text-muted-foreground">{e.subject}</td>
                  <td className="py-2">
                    <span className={cn('rounded-full px-2 py-0.5 text-[10px] font-medium', STATUS_COLOURS[e.status] || '')}>
                      {e.status}
                    </span>
                    {e.error && e.status !== 'skipped' && <span className="ml-1 text-destructive" title={e.error}>!</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </SectionCard>
  )
}

// ── Page shell ──────────────────────────────────────────────

const TABS = [
  { key: 'designs',  label: 'Designs',     icon: Palette },
  { key: 'settings', label: 'Settings',    icon: Settings },
  { key: 'log',      label: 'Sent emails', icon: Send },
]

export default function EmailTemplatesPage() {
  const api = useApi()
  const { canView, canManage, loaded } = usePermission('email_templates')
  // View only: the notice. No access at all (the menu hides the page): the
  // API's answer says so where the designs would be.
  const viewOnly = loaded && canView && !canManage
  const [tab, setTab] = useState('designs')
  const [venueId, setVenueId] = useState(null)   // the Settings tab's location
  const { value: guardValue, guard, question } = useLeaveGuardRoot()

  const { data: venues = [] } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  useEffect(() => {
    if (!venueId && venues.length) setVenueId(venues[0].id)
  }, [venues, venueId])

  return (
    <LeaveGuardProvider value={guardValue}>
      <div className="flex flex-col h-full overflow-hidden bg-page">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-6 max-lg:notouch:pl-14 py-2 border-b shrink-0 bg-background">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <h1 className="font-semibold">Emails</h1>
            <div className="flex flex-wrap gap-1 bg-muted rounded-lg p-0.5" role="tablist" aria-label="Emails">
              {TABS.map(t => {
                const Icon = t.icon
                return (
                  <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} data-testid={'email-tab-' + t.key}
                    onClick={() => { if (t.key !== tab) guard(() => setTab(t.key)) }}
                    className={cn(
                      'min-h-[48px] px-3 rounded-md text-sm font-medium inline-flex items-center gap-1.5 transition-colors touch-manipulation',
                      tab === t.key ? 'bg-background shadow-sm text-foreground' : 'text-muted-foreground hover:text-foreground',
                    )}>
                    <Icon className="w-4 h-4"/>
                    {t.label}
                  </button>
                )
              })}
            </div>
          </div>

          {tab === 'settings' && (
            <select value={venueId ?? ''} onChange={e => setVenueId(e.target.value)} aria-label="Location"
              className="text-sm border rounded-md px-2 h-12 bg-background touch-manipulation max-w-full">
              {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
            </select>
          )}
        </div>

        {/* Content */}
        {tab === 'designs' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            {viewOnly && <ReadOnlyNotice what="the guest emails" className="m-3 mb-0 shrink-0" />}
            <div className="flex-1 min-h-0">
              <EmailDesigner canManage={canManage} />
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <div className="max-w-3xl mx-auto p-4 sm:p-6">
              {viewOnly && tab === 'settings' && <ReadOnlyNotice what="the guest emails" className="mb-4" />}
              {tab === 'settings' && <ReadOnlyFieldset disabled={!canManage}><EmailSettings venueId={venueId} /></ReadOnlyFieldset>}
              {tab === 'log'      && <EmailLog />}
            </div>
          </div>
        )}
        {question}
      </div>
    </LeaveGuardProvider>
  )
}
