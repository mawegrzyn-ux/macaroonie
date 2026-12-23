// components/emails/SenderSettings.jsx (emails)
//
// Emails, Settings: one venue's (the one in the bar above the page). Who its
// emails come from, the booking reminder, and what guests can do from their
// booking email. The service that sends them and the inbox logo are set up
// once, if ever, so they are behind one button at the end, which stays open
// while the service still needs something.
//
// One Save sends everything (PATCH, or POST the first time). A saved key is
// never sent to the browser (migration 179): its box says its last four and
// stays empty until a new one is typed; Remove sends null, and an empty box
// keeps the saved one. What was typed is kept apart from what is saved, so a
// fresh copy from the server never puts old words back over it.

import { useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Copy, Image as ImageIcon, Loader2, Mail, Settings2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { ReadOnlyFieldset } from '@/components/ReadOnlyNotice'
import { Btn, ConfirmDelete, ErrorNote, Field, Note, NumberBox, Pick, SaveRow, Section, Switch, inputCls } from '@/components/kit'
import { SERVICES, senderSentence, serviceNeeds, settingsProblems } from './emailWords'

const NONE = {}
const SECRET_KEYS = ['provider_api_key', 'provider_secret', 'smtp_pass']
const MAY_BE_EMPTY = ['from_name', 'from_email', 'reply_to', 'provider_domain', 'provider_region', 'smtp_host', 'smtp_user']

/** The saved settings as the boxes hold them. */
const boxesOf = s => ({
  email_provider:        s.email_provider || 'sendgrid',
  from_name:             s.from_name || '',
  from_email:            s.from_email || '',
  reply_to:              s.reply_to || '',
  provider_api_key:      '',
  provider_secret:       '',
  provider_domain:       s.provider_domain || '',
  provider_region:       s.provider_region || '',
  smtp_host:             s.smtp_host || '',
  smtp_port:             s.smtp_port || 587,
  smtp_user:             s.smtp_user || '',
  smtp_pass:             '',
  smtp_secure:           s.smtp_secure ?? true,
  reminder_enabled:      s.reminder_enabled ?? true,
  reminder_hours_before: s.reminder_hours_before ?? 24,
  allow_guest_modify:    s.allow_guest_modify ?? true,
  allow_guest_cancel:    s.allow_guest_cancel ?? true,
  cancel_cutoff_hours:   s.cancel_cutoff_hours ?? 2,
})

/** A key or password: see the header. */
function Secret({ label, hint, value, onChange, saved, placeholder }) {
  if (value === null) {
    return (
      <Field group label={label}>
        <span className="flex flex-wrap items-center gap-3 min-h-[48px]">
          <span className="text-sm">Taken off when you save.</span>
          <Btn onClick={() => onChange('')}>Keep it</Btn>
        </span>
      </Field>
    )
  }
  return (
    <Field group label={label} hint={hint}>
      <span className="flex flex-wrap gap-2">
        <input type="password" autoComplete="new-password" value={value} onChange={e => onChange(e.target.value)} aria-label={label}
          placeholder={saved ? 'Saved, ends ' + saved + '. Type a new one to replace it' : placeholder} className={inputCls + ' flex-1 min-w-[14rem]'} />
        {saved && !value && <Btn onClick={() => onChange(null)}>Remove</Btn>}
      </span>
    </Field>
  )
}

/** A setting that is on or off, in a row with what it does. */
function OnOff({ label, about, checked, onChange }) {
  return (
    <div className="flex items-center gap-4">
      <span className="flex-1 min-w-0">
        <span className="block text-base font-semibold">{label}</span>
        {about && <span className="block text-sm text-muted-foreground">{about}</span>}
      </span>
      <Switch words checked={checked} onChange={onChange} label={label} />
    </div>
  )
}

/** The logo mail apps show beside the sender's name (BIMI): the group's, not one venue's. */
function InboxLogo({ fromEmail }) {
  const api = useApi()
  const qc = useQueryClient()
  const fileRef = useRef(null)
  const [copied, setCopied] = useState(null)   // null | 'yes' | 'no'
  const { data: site, error: siteError } = useQuery({ queryKey: ['tenant-site'], queryFn: () => api.get('/website/tenant-site') })

  const host = site?.custom_domain && site.custom_domain_verified ? site.custom_domain : site?.subdomain_slug ? `${site.subdomain_slug}.macaroonie.com` : null
  const logoUrl = host ? `https://${host}/bimi.svg` : null
  const fromDomain = (fromEmail || '').split('@')[1] || host || 'yourdomain.com'
  const record = logoUrl ? `v=BIMI1; l=${logoUrl};` : ''

  const save = useMutation({
    mutationFn: bimi_svg => api.patch('/website/tenant-site', { bimi_svg }),
    onSuccess: row => qc.setQueryData(['tenant-site'], row),
  })
  function onFile(file) {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => save.mutate(String(reader.result || ''))
    reader.readAsText(file)
  }
  async function copy() {
    try { await navigator.clipboard.writeText(record); setCopied('yes') } catch { setCopied('no') }
    setTimeout(() => setCopied(null), 2500)
  }

  return (
    <Section title="Your logo in the inbox" hint="The round picture beside your name in Gmail, Apple Mail, Yahoo and Fastmail. The same for every venue, and kept as soon as you choose it.">
      <div className="flex flex-wrap items-center gap-4">
        <span className="w-16 h-16 rounded-lg border bg-background overflow-hidden flex items-center justify-center shrink-0">
          {site?.bimi_svg
            ? <img src={`data:image/svg+xml;utf8,${encodeURIComponent(site.bimi_svg)}`} alt="Your inbox logo" className="w-full h-full object-contain" />
            : <Mail className="w-6 h-6 text-muted-foreground" />}
        </span>
        <input ref={fileRef} type="file" accept=".svg,image/svg+xml" hidden onChange={e => { onFile(e.target.files?.[0]); e.target.value = '' }} />
        <Btn busy={save.isPending} onClick={() => fileRef.current?.click()}><ImageIcon className="w-4 h-4" />{site?.bimi_svg ? 'Choose another logo' : 'Choose a logo'}</Btn>
        {site?.bimi_svg && <ConfirmDelete text="Remove" label="Remove the inbox logo" confirmLabel="Yes, remove it" big disabled={save.isPending} onConfirm={() => save.mutate(null)} />}
      </div>
      <p className="text-sm text-muted-foreground">A square SVG file on a plain background, with no photos in it.</p>
      <ErrorNote error={save.error || siteError} />
      <div className="space-y-2 border-t pt-4">
        <p className="text-base font-semibold">For whoever looks after {fromDomain}</p>
        <p className="text-sm">
          Mail apps look the logo up on your domain, so it needs one TXT record there, named <strong>default._bimi</strong>. The domain also needs SPF and DKIM, and DMARC
          set to quarantine or reject.
        </p>
        <span className="flex flex-wrap items-start gap-2">
          <code className="flex-1 min-w-[16rem] text-sm bg-background border rounded-lg px-3 py-3 break-all">{record || 'It shows here once your website has an address.'}</code>
          <Btn onClick={copy} disabled={!record}><Copy className="w-4 h-4" />{copied === 'yes' ? 'Copied' : 'Copy'}</Btn>
        </span>
        {copied === 'no' && <p className="text-sm text-red-700" role="alert">It couldn&apos;t be copied. Select the text and copy it.</p>}
        <p className="text-sm text-muted-foreground">
          Yahoo and Fastmail show it as it is. Gmail and Apple Mail also ask for a mark certificate from DigiCert or Entrust, about £1,000 a year.
        </p>
      </div>
    </Section>
  )
}

/** The service's own boxes. b: the boxes, set(field, value), saved: the row, for a key's last four. */
function ServiceBoxes({ b, set, saved }) {
  const secret = (field, label, rest = {}) => (
    <Secret label={label} value={b[field]} onChange={v => set(field, v)} saved={saved[field + '_hint']} {...rest} />
  )
  const text = (field, label, rest = {}) => {
    const { hint, className, ...input } = rest
    return <Field label={label} hint={hint} className={className}><input value={b[field]} onChange={e => set(field, e.target.value)} className={inputCls} {...input} /></Field>
  }
  switch (b.email_provider) {
    case 'sendgrid': return secret('provider_api_key', 'Your SendGrid key', { hint: "Leave it empty and Macaroonie's account sends them.", placeholder: "None: Macaroonie's account is used" })
    case 'postmark': return (
      <>
        {secret('provider_api_key', 'Server token', { hint: 'In Postmark: Servers, your server, API Tokens.', placeholder: 'Needed before anything goes out' })}
        {text('provider_domain', 'Message stream', { placeholder: 'outbound', hint: 'Leave it as outbound unless you made one for these emails.' })}
      </>
    )
    case 'mailgun': return (
      <>
        {secret('provider_api_key', 'Mailgun key', { placeholder: 'Needed before anything goes out' })}
        {text('provider_domain', 'Mailgun domain', { hint: 'For example mg.yourplace.com' })}
        <Field label="Where your Mailgun account is" hint="An account made in Europe only works with Europe chosen.">
          <Pick value={b.provider_region || 'us'} label="Where your Mailgun account is" onChange={v => set('provider_region', v)} options={[{ value: 'us', label: 'United States' }, { value: 'eu', label: 'Europe' }]} />
        </Field>
      </>
    )
    case 'ses': return (
      <>
        {secret('provider_api_key', 'Access key ID', { placeholder: 'Needed' })}
        {secret('provider_secret', 'Secret access key', { placeholder: 'Needed' })}
        {text('provider_region', 'Region', { placeholder: 'eu-west-1', hint: 'For example eu-west-1' })}
      </>
    )
    case 'smtp': return (
      <>
        <div className="flex flex-wrap gap-4">
          {text('smtp_host', 'Server', { placeholder: 'smtp.gmail.com', className: 'flex-1 min-w-[14rem]' })}
          <Field label="Port"><NumberBox value={b.smtp_port} max={65535} onChange={v => set('smtp_port', v)} /></Field>
        </div>
        {text('smtp_user', 'User name', { autoComplete: 'off' })}
        {secret('smtp_pass', 'Password')}
        <OnOff label="Secure connection" about="On for port 465. Off for port 587, which makes it secure itself." checked={b.smtp_secure} onChange={v => set('smtp_secure', v)} />
      </>
    )
    default: return null
  }
}

export function SenderSettings({ venueId, venueName, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const key = ['email-settings', venueId]
  const q = useQuery({ queryKey: key, queryFn: () => api.get(`/email-templates/settings/${venueId}`), enabled: !!venueId })
  const settings = q.data || NONE
  const saved = boxesOf(settings)

  const [typed, setTyped] = useState(NONE)
  const latest = useRef(typed)
  latest.current = typed
  const boxes = { ...saved, ...typed }
  const set = (field, v) => setTyped(t => ({ ...t, [field]: v }))
  const dirty = Object.keys(typed).some(k => typed[k] !== saved[k])
  const problems = settingsProblems(boxes)
  const firstProblem = Object.values(problems)[0]

  const save = useMutation({
    mutationFn: b => {
      const body = { ...b }
      // A box whose switch is off isn't on the page: emptied before, it keeps its saved number.
      if (!b.reminder_enabled) body.reminder_hours_before = saved.reminder_hours_before
      if (!b.allow_guest_cancel) body.cancel_cutoff_hours = saved.cancel_cutoff_hours
      for (const k of MAY_BE_EMPTY) if (!body[k]) body[k] = null
      // Keys: typed = replace, null = remove, empty = keep the saved one.
      for (const k of SECRET_KEYS) if (body[k] === '') delete body[k]
      return settings.id ? api.patch(`/email-templates/settings/${venueId}`, body) : api.post(`/email-templates/settings/${venueId}`, body)
    },
    onSuccess: (row, sent) => {
      qc.setQueryData(key, row)
      // What was typed while it saved stays, not saved yet: and it doesn't say Saved then.
      const left = t => Object.entries(t).filter(([k, v]) => v !== sent[k])
      setTyped(t => Object.fromEntries(left(t)))
      if (left(latest.current).length) save.reset()
    },
  })

  const needs = serviceNeeds(settings)
  const [more, setMore] = useState(null)   // null: open while the service needs something
  const open = more ?? !!needs

  if (q.error) return <ErrorNote error={q.error} />
  if (!q.data) return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />

  return (
    <div className="space-y-4" data-testid="email-settings">
      <p className="text-base" data-testid="email-sender-says"><strong>{venueName}.</strong> {senderSentence(settings)}</p>
      <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
        <Section title="Who they come from">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Name guests see" hint="Usually the venue's name.">
              <input value={boxes.from_name} onChange={e => set('from_name', e.target.value)} placeholder={venueName} className={inputCls} />
            </Field>
            <Field label="Address they come from" error={problems.from_email} hint="Only one your email service has approved.">
              <input type="email" value={boxes.from_email} onChange={e => set('from_email', e.target.value)} placeholder="bookings@yourplace.com" className={inputCls} />
            </Field>
          </div>
          <Field label="Replies go to" error={problems.reply_to} hint="Empty: to the address they come from.">
            <input type="email" value={boxes.reply_to} onChange={e => set('reply_to', e.target.value)} className={inputCls} />
          </Field>
        </Section>

        <Section title="Booking reminder">
          <OnOff label="Remind guests before their booking" checked={boxes.reminder_enabled} onChange={v => set('reminder_enabled', v)} />
          {boxes.reminder_enabled && (
            <Field group label="When it goes" error={problems.reminder_hours_before} hint="24 is the day before, 48 two days before. A booking made later than that gets no reminder.">
              <span className="flex flex-wrap items-center gap-2 text-base">
                Send it <NumberBox value={boxes.reminder_hours_before} min={1} max={72} ariaLabel="Hours before the booking" onChange={v => set('reminder_hours_before', v)} /> hours before.
              </span>
            </Field>
          )}
        </Section>

        <Section title="What guests can do from their booking email">
          <OnOff label="Change their booking" about="The day, the time or how many they are." checked={boxes.allow_guest_modify} onChange={v => set('allow_guest_modify', v)} />
          <OnOff label="Cancel their booking" checked={boxes.allow_guest_cancel} onChange={v => set('allow_guest_cancel', v)} />
          {boxes.allow_guest_cancel && (
            <Field group label="Until when" error={problems.cancel_cutoff_hours}>
              <span className="flex flex-wrap items-center gap-2 text-base">
                They can cancel up to <NumberBox value={boxes.cancel_cutoff_hours} min={0} max={48} ariaLabel="Hours before the booking guests can still cancel" onChange={v => set('cancel_cutoff_hours', v)} /> hours before.
              </span>
            </Field>
          )}
        </Section>
      </ReadOnlyFieldset>

      <Btn onClick={() => setMore(!open)} aria-expanded={open} data-testid="email-service-open"><Settings2 className="w-4 h-4" />{open ? 'Hide the email service and the inbox logo' : 'Email service and inbox logo'}</Btn>
      {open && (
        <ReadOnlyFieldset disabled={!canManage} className="space-y-4">
          <Section title="The service that sends them" hint="Most venues leave this as it is.">
            {needs && boxes.email_provider === saved.email_provider && <Note tone="late">Nothing goes out from {venueName} yet: {needs}.</Note>}
            <Field label="Sent through" hint={SERVICES.find(s => s.value === boxes.email_provider)?.about}>
              <Pick value={boxes.email_provider} label="Sent through" onChange={v => set('email_provider', v)} options={SERVICES} data-testid="email-provider" />
            </Field>
            <ServiceBoxes b={boxes} set={set} saved={settings} />
          </Section>
          <InboxLogo fromEmail={boxes.from_email} />
        </ReadOnlyFieldset>
      )}

      {canManage && (
        <div className="sticky -bottom-10 z-10 bg-page py-3 border-t">
          <SaveRow dirty={dirty} mutation={save} onSave={() => save.mutate(boxes)} disabled={!!firstProblem} label="Save changes" testid="email-settings-save"
            refused={firstProblem && <span className="text-red-700">{firstProblem}</span>}>
            {dirty && <Btn disabled={save.isPending} onClick={() => { setTyped(NONE); save.reset() }}>Undo changes</Btn>}
          </SaveRow>
        </div>
      )}
    </div>
  )
}
