// The website's own address: the macaroonie.com one, a domain of the group's
// own with its DNS steps, and its certificate.

import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, X, ExternalLink, Loader2, HelpCircle, Copy } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { SectionCard, FormRow, TextInput, Toggle, refusalText, SaveBar } from '@/components/website-builder/pages/formParts'

// ── Tenant-level: domain + publish ───────────────────────────

export function CopyChip({ value, label, className }) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setTimeout(() => setCopied(false), 1400)
    } catch { /* ignore */ }
  }
  return (
    <button type="button" onClick={copy} disabled={!value}
      className={cn('inline-flex items-center gap-1.5 font-mono text-xs bg-muted border rounded-md px-2 py-1 min-h-[32px] hover:bg-accent disabled:opacity-40 touch-manipulation', className)}>
      {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
      <span className="break-all text-left">{label || value || '—'}</span>
    </button>
  )
}

function nextTryLabel(ms) {
  if (!ms || ms <= Date.now()) return 'in a moment'
  const d = new Date(ms)
  const time = d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  return d.toDateString() === new Date().toDateString()
    ? `at ${time}`
    : `on ${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} at ${time}`
}

// Shown once DNS is verified but this server doesn't serve the domain yet:
// no nginx block for it, or no certificate. `auto`: the domain sync on the
// server switches it on by itself (scripts/custom-domains-sync.sh) and `state`
// is its progress; otherwise platform admins get the command to run.
function DomainServerNotice({ domain, status, auto, state, isPlatformAdmin }) {
  if (auto) {
    const s = state?.status
    const failed = s === 'http' || s === 'error'
    return (
      <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900 space-y-1.5">
        {s === 'waiting_dns' ? (
          <>
            <p className="font-medium">Waiting for {domain}&apos;s DNS</p>
            <p>{state.message}</p>
            <p>We check again every minute and switch it on as soon as the DNS is right.</p>
          </>
        ) : failed ? (
          <>
            <p className="font-medium">
              {status === 'http' ? `${domain} works on http:// only for now` : `${domain} isn't switched on yet`}
            </p>
            <p>
              The HTTPS certificate couldn&apos;t be issued yet. We try again by ourselves {nextTryLabel(state.next_try)};
              pressing Verify DNS tries again sooner.
            </p>
            {state.message && <p className="font-mono break-words text-[11px]">{state.message}</p>}
            <p>
              Usual causes: Cloudflare&apos;s proxy is on (it must be grey cloud, DNS only), or an old IPv6
              (AAAA) record still points elsewhere.
            </p>
          </>
        ) : (
          <p className="font-medium inline-flex items-center gap-1.5">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            Switching {domain} on. This usually takes a minute or two; this page updates by itself.
          </p>
        )}
        {isPlatformAdmin && (
          <p className="pt-1">Platform admin: progress is in <code>journalctl -u macaroonie-domains</code> on the server.</p>
        )}
      </div>
    )
  }
  const command = `sudo bash scripts/nginx-custom-domain.sh ${domain}`
  return (
    <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900 space-y-1.5">
      {status === 'http' ? (
        <>
          <p className="font-medium">{domain} works on http:// only</p>
          <p>The HTTPS certificate hasn&apos;t been issued yet, so browsers warn on https://{domain}.</p>
        </>
      ) : (
        <>
          <p className="font-medium">{domain} isn&apos;t switched on yet</p>
          <p>
            DNS is right, but our server doesn&apos;t serve this domain yet, so guests get a 404.
            Macaroonie switches it on on the server (web address and HTTPS certificate); your
            Macaroonie address keeps working meanwhile.
          </p>
        </>
      )}
      {isPlatformAdmin && (
        <div className="space-y-1 pt-1">
          <p>
            Platform admin: the automatic switch-on isn&apos;t running on the server (the deploy installs it
            with scripts/install-domain-sync.sh). Meanwhile run this on the server, in /home/ubuntu/app
            {status === 'http' ? ', once DNS points at the server' : ''}:
          </p>
          <CopyChip value={command} />
          <p>Add the www or bare version after it (space separated) to send that one here too.</p>
        </div>
      )}
    </div>
  )
}

function DnsTable({ rows }) {
  return (
    <div className="border rounded-lg overflow-hidden text-xs">
      <div className="grid grid-cols-[70px_1fr_1fr] bg-muted/60 px-3 py-1.5 font-semibold text-muted-foreground uppercase tracking-wide">
        <span>Type</span><span>Name / Host</span><span>Value / Target</span>
      </div>
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[70px_1fr_1fr] px-3 py-2 border-t items-center gap-2">
          <span className="font-semibold">{r.type}</span>
          <CopyChip value={r.name} />
          <CopyChip value={r.value} />
        </div>
      ))}
    </div>
  )
}

function CustomDomainGuideModal({ open, onClose, domain, slug, onVerify, verifying, verifyResult, verified }) {
  const api = useApi()
  const { data: dns } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn:  () => api.get('/website/tenant-site/dns-setup'),
    enabled:  open,
  })
  if (!open) return null

  const host = (domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '')
  const cnameTarget = dns?.cname_target || (slug ? `${slug}.macaroonie.com` : 'macaroonie.com')
  const aRecords = dns?.a_records || []
  const prefix = host.includes('.') ? host.split('.')[0] : ''
  const looksSub = host.startsWith('www.') || (prefix && prefix !== 'www' && host.split('.').length > 2 && !host.endsWith('.co.uk') && !host.endsWith('.com.au'))
  const cnameHost = host.startsWith('www.') ? 'www' : (looksSub ? prefix : 'www')

  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div className="bg-background sm:rounded-xl shadow-2xl w-full sm:max-w-2xl max-h-[92vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-background px-5 h-14 border-b flex items-center justify-between">
          <h2 className="font-semibold text-sm">Connect a custom domain</h2>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-accent"><X className="w-4 h-4" /></button>
        </div>
        <div className="p-5 space-y-5 text-sm">
          <p className="text-muted-foreground">
            Your site already works at{' '}
            <code className="text-xs bg-muted px-1 py-0.5 rounded">{cnameTarget}</code>.
            A custom domain is extra — guests visit <em>your</em> address instead.
            Nothing here is automatic: you add a DNS record at the company that sold you the domain, then we check it.
          </p>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">1. Save the domain in Macaroonie</h3>
            <ol className="list-decimal ml-5 space-y-1 text-muted-foreground">
              <li>Type the exact hostname guests will use (e.g. <code className="text-xs">www.yourrestaurant.com</code> or <code className="text-xs">yourrestaurant.com</code> — they are different).</li>
              <li>Click <strong>Save</strong> on this page. Status becomes “DNS not verified” until step 4.</li>
              <li>Do not include <code className="text-xs">https://</code> or a trailing slash.</li>
            </ol>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">2. Open DNS at your registrar</h3>
            <p className="text-muted-foreground">
              Log in where you <em>bought</em> the domain (or where nameservers point — often Cloudflare).
              Find <strong>DNS</strong>, <strong>DNS management</strong>, or <strong>Advanced DNS</strong>.
            </p>
            <ul className="list-disc ml-5 space-y-1 text-muted-foreground">
              <li><strong>Cloudflare</strong> — domain → DNS → Records → Add record. Proxy must be <strong>DNS only</strong> (grey cloud), not orange.</li>
              <li><strong>GoDaddy</strong> — My Products → DNS / Manage DNS → Add New Record.</li>
              <li><strong>Namecheap</strong> — Domain List → Manage → Advanced DNS → Add New Record.</li>
              <li><strong>Google Domains / Squarespace</strong> — DNS → Custom records → Add.</li>
              <li><strong>123-reg / Ionos / Cloudflare via the registrar</strong> — same idea: type, host, value, save.</li>
            </ul>
          </section>

          <section className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">3. Add one of these records</h3>
            <p className="text-muted-foreground">
              Copy the values. TTL: Auto or 300 seconds. No <code className="text-xs">https://</code>, no trailing dot unless the form insists.
            </p>

            <div className={cn('space-y-2 rounded-lg border p-3', looksSub || !host ? 'border-primary/40 bg-primary/5' : 'border-border')}>
              <p className="text-xs font-semibold">Option A — subdomain (<code>www</code>, <code>book</code>, …)</p>
              <p className="text-xs text-muted-foreground">Use this if the custom domain has a prefix. CNAME is the right record.</p>
              <DnsTable rows={[{ type: 'CNAME', name: cnameHost, value: cnameTarget }]} />
            </div>

            <div className={cn('space-y-2 rounded-lg border p-3', host && !looksSub ? 'border-primary/40 bg-primary/5' : 'border-border')}>
              <p className="text-xs font-semibold">Option B — root / apex (<code>yourrestaurant.com</code>)</p>
              <p className="text-xs text-muted-foreground">
                Most registrars block a CNAME on <code className="text-xs">@</code>. Use A records instead.
                Cloudflare can CNAME <code className="text-xs">@</code> to <CopyChip value={cnameTarget} /> (flattening) — still set proxy to DNS only.
              </p>
              {aRecords.length ? (
                <DnsTable rows={aRecords.map(ip => ({ type: 'A', name: '@', value: ip }))} />
              ) : (
                <p className="text-xs text-muted-foreground">
                  Point an A record named <code className="text-xs">@</code> at the same IP address as{' '}
                  <code className="text-xs">{cnameTarget}</code>.
                </p>
              )}
            </div>

            <p className="text-xs text-muted-foreground">
              Want both <code className="text-xs">yourrestaurant.com</code> and <code className="text-xs">www.</code>? Enter <em>one</em> of them here (that is the site&apos;s address).
              Point the other one at us too (the same kind of record): it is switched on with the first and sends visitors to it,
              even if you add it later.
            </p>
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">4. Wait, then verify</h3>
            <ol className="list-decimal ml-5 space-y-1 text-muted-foreground">
              <li>Save the DNS record. Changes are often live in a few minutes, sometimes up to 24 hours.</li>
              <li>Your <code className="text-xs">{cnameTarget}</code> site stays up the whole time.</li>
              <li>Come back here and click <strong>Verify DNS</strong> next to the domain field (or the button below). We look for a CNAME ending in {dns?.root_domain || 'macaroonie.com'}, or an A record matching our IPs.</li>
            </ol>
            <button type="button" onClick={onVerify} disabled={verifying || !host}
              className="inline-flex items-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 min-h-[40px] disabled:opacity-50">
              {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
              {verified ? 'Verified — check again' : verifying ? 'Checking…' : host ? 'Verify DNS now' : 'Enter a domain first'}
            </button>
            {verified && (
              <p className="text-xs text-emerald-700 font-medium inline-flex items-center gap-1">
                <Check className="w-3.5 h-3.5" /> DNS verified.
              </p>
            )}
            {verifyResult && !verifyResult.verified && (
              <div className="text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
                <p className="font-medium mb-1">Not verified yet</p>
                <p>{verifyResult.hint || verifyResult.error}</p>
                {!!verifyResult.cname_records?.length && (
                  <p className="mt-1 font-mono">CNAME we saw: {verifyResult.cname_records.join(', ')}</p>
                )}
                {!!verifyResult.a_records?.length && (
                  <p className="mt-1 font-mono">A we saw: {verifyResult.a_records.join(', ')}</p>
                )}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">5. We switch it on</h3>
            <p className="text-muted-foreground">
              Once DNS verifies, our server switches the domain on by itself and gets its HTTPS certificate,
              usually within a minute or two. Until then <code className="text-xs">{host || 'your-domain'}</code> shows
              a 404 page; the Domain section shows how it is going. Your <code className="text-xs">{cnameTarget}</code> address
              keeps working throughout.
            </p>
          </section>

          <section className="space-y-1 text-xs text-muted-foreground border-t pt-3">
            <p><strong className="text-foreground">Changing the domain</strong> clears verification — you will need to save and verify again.</p>
            <p><strong className="text-foreground">Cloudflare orange cloud</strong> hides our IPs and verification will fail. Grey cloud only.</p>
          </section>
        </div>
      </div>
    </div>
  )
}

// The site's address, custom domain and the Site is live switch. Changing
// an address the site already has stops every preview link (website S3
// part 3): they are on preview-{old address}, no longer the site's. The form
// says so, with how many are running, before the save, and how many stopped
// after it.
export function TenantDomainSection({ tenantSite }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [slug,   setSlug]   = useState(tenantSite.subdomain_slug || '')
  const [domain, setDomain] = useState(tenantSite.custom_domain  || '')
  const [pubd,   setPubd]   = useState(!!tenantSite.is_published)
  // Whether a typed address is free: { slug, ok, msg? } from slug-available
  // (msg: the API's reason when it refuses the address, e.g. reserved).
  const [availability, setAvailability] = useState(null)
  const [verifying,  setVerifying]  = useState(false)
  const [verifyResult, setVerifyResult] = useState(null)
  const [guideOpen, setGuideOpen] = useState(false)
  // server_status: whether this server serves the domain yet (an nginx block
  // from scripts/nginx-custom-domain.sh): 'https' | 'http' | 'none' | null.
  // server_auto / server_state: the domain sync switching it on by itself;
  // while it does, this refetches so the notice follows its progress.
  const { data: dnsSetup } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn:  () => api.get('/website/tenant-site/dns-setup'),
    enabled:  !!tenantSite.custom_domain,
    refetchInterval: (query) => {
      const d = query.state.data
      return d?.server_auto && d.custom_domain_verified && d.server_status && d.server_status !== 'https'
        ? 10_000 : false
    },
  })
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })
  const serverStatus = tenantSite.custom_domain ? dnsSetup?.server_status : null

  const dirty = slug !== (tenantSite.subdomain_slug || '') ||
                domain !== (tenantSite.custom_domain || '') ||
                pubd !== !!tenantSite.is_published
  // A new address for a site that has one: its preview links stop on Save.
  const slugMoves = !!tenantSite.subdomain_slug && slug !== tenantSite.subdomain_slug
  const { data: previewData } = useQuery({
    queryKey: ['preview-links'],
    queryFn:  () => api.get('/website/tenant-site/preview-links'),
    enabled:  slugMoves,
    staleTime: 30_000,
  })
  const runningPreviews = (previewData?.links || []).filter(l => l.state === 'live').length
  const [stopped, setStopped] = useState(null)

  // What a new address can't be, worked out as it is typed (the API's
  // SlugSchema refuses the same). Whether it is free asks the API, which also
  // says why it refuses one the field lets through (a reserved name such as
  // auth or office: the list is the API's alone, RESERVED_SUBDOMAINS), in
  // an effect that sets state once its answer comes: setting a fresh object
  // in the effect itself re-ran it on every render (useApi() is a new object
  // each render), and React stopped with "Maximum update depth exceeded".
  const slugNew = !!slug && slug !== tenantSite.subdomain_slug
  const slugRefusal = !slugNew ? null
    : slug.length > 55 ? 'At most 55 characters, so the staging and preview addresses fit'
    : slug.startsWith('preview-') || slug.startsWith('staging-') ? 'An address can\'t start with preview- or staging-'
    : !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? 'Invalid format'
    : null
  const apiRef = useRef(api)
  apiRef.current = api
  useEffect(() => {
    if (!slugNew || slugRefusal) return
    let gone = false
    const id = setTimeout(async () => {
      try {
        const r = await apiRef.current.get(`/website/tenant-site/slug-available?slug=${encodeURIComponent(slug)}`)
        if (!gone) setAvailability({ slug, ok: !!r.available })
      } catch (e) {
        // A 400 is the address refused, with its reason; anything else (the
        // network, a server error) says nothing either way.
        if (!gone) setAvailability(e?.status === 400 && e.body?.error ? { slug, ok: false, msg: e.body.error } : null)
      }
    }, 400)
    return () => { gone = true; clearTimeout(id) }
  }, [slug, slugNew, slugRefusal])
  const slugCheck = slugRefusal ? { ok: false, msg: slugRefusal }
    : slugNew && availability?.slug === slug
      ? { ok: availability.ok, msg: availability.msg || (availability.ok ? 'Available' : 'Already taken') }
    : null
  // The address goes in a save only when it changed: an address the site
  // already has may be longer than today's 55 (migration 341), and the API
  // checks any address sent.
  const slugField = slug !== (tenantSite.subdomain_slug || '') ? { subdomain_slug: slug } : {}

  const save = useMutation({
    mutationFn: () => api.patch('/website/tenant-site', {
      ...slugField,
      custom_domain:  domain || null,
      is_published:   pubd,
    }),
    onSuccess: r => {
      setStopped(r?.stopped_previews > 0 ? r.stopped_previews : null)
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['tenant-dns-setup'] })
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
  })

  const verify = useMutation({
    mutationFn: async () => {
      const next = (domain || '').trim().toLowerCase()
      if (!next) throw Object.assign(new Error('Enter a custom domain first'), { body: { error: 'Enter a custom domain first' } })
      if (next !== (tenantSite.custom_domain || '')) {
        await api.patch('/website/tenant-site', {
          ...slugField,
          custom_domain:  next,
          is_published:   pubd,
        })
      }
      return api.post('/website/tenant-site/verify-domain', {})
    },
    onMutate:   () => setVerifying(true),
    onSettled:  () => setVerifying(false),
    onSuccess:  (r) => {
      setVerifyResult(r)
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['tenant-dns-setup'] })
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
    onError:    (e) => setVerifyResult({ verified: false, error: refusalText(e) }),
  })

  function onReset() {
    setSlug(tenantSite.subdomain_slug || '')
    setDomain(tenantSite.custom_domain || '')
    setPubd(!!tenantSite.is_published)
  }

  const liveUrl = tenantSite.subdomain_slug
    ? `https://${tenantSite.subdomain_slug}.macaroonie.com`
    : null
  // Only link the domain once guests can open it (null = can't tell, e.g. local dev).
  const customLiveUrl = tenantSite.custom_domain && tenantSite.custom_domain_verified && dnsSetup
    && (serverStatus === 'https' || serverStatus == null)
    ? `https://${tenantSite.custom_domain}` : null

  return (
    <div className="space-y-5">
      <SectionCard
        title="Domain"
        description="One URL for the whole tenant — venues live at /locations/{slug}."
        action={liveUrl && (
          <a href={liveUrl} target="_blank" rel="noopener"
             className="text-xs text-primary hover:underline inline-flex items-center gap-1">
            Visit <ExternalLink className="w-3 h-3" />
          </a>
        )}
      >
        <FormRow label="Subdomain" hint="Site lives at {subdomain}.macaroonie.com">
          <div className="flex items-stretch gap-2">
            <TextInput value={slug}
              onChange={e => setSlug(e.target.value.toLowerCase())} className="flex-1" />
            <span className="inline-flex items-center px-3 text-sm text-muted-foreground bg-muted rounded-md">
              .macaroonie.com
            </span>
          </div>
          {slugCheck && (
            <p className={cn('text-xs mt-1', slugCheck.ok ? 'text-emerald-600' : 'text-destructive')}>
              {slugCheck.msg}
            </p>
          )}
          {slugMoves && (
            <p className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900" data-testid="slug-stops-previews">
              Saving a new address stops every preview link
              {runningPreviews > 0
                ? ' (' + runningPreviews + ' running now)'
                : ''}: they are on the old address. Make new ones in Publish, Preview links, afterwards.
            </p>
          )}
          {stopped && !slugMoves && (
            <p className="mt-2 text-xs text-muted-foreground" data-testid="slug-stopped-previews">
              {stopped === 1 ? '1 preview link was stopped' : stopped + ' preview links were stopped'} by the new address.
            </p>
          )}
        </FormRow>

        <FormRow label="Custom domain (optional)"
          hint="A domain you own, e.g. www.yourrestaurant.com.">
          <div className="flex items-stretch gap-2">
            <TextInput value={domain}
              onChange={e => setDomain(e.target.value.toLowerCase().trim())}
              placeholder="www.example.com" className="flex-1" />
            <button
              type="button"
              onClick={() => verify.mutate()}
              disabled={verifying || !domain}
              className="shrink-0 inline-flex items-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 min-h-[44px] disabled:opacity-50"
            >
              {verifying && <Loader2 className="w-4 h-4 animate-spin" />}
              {verifying ? 'Checking…' : 'Verify DNS'}
            </button>
          </div>
          <button type="button" onClick={() => setGuideOpen(true)}
            className="mt-2 inline-flex items-center gap-1.5 text-xs text-primary hover:underline">
            <HelpCircle className="w-3.5 h-3.5" />
            How to connect your domain
          </button>
          <div className="flex items-center justify-between mt-2 text-xs">
            {tenantSite.custom_domain ? (
              <span className={cn(
                'inline-flex items-center gap-1 font-medium',
                tenantSite.custom_domain_verified ? 'text-emerald-600' : 'text-amber-600',
              )}>
                {tenantSite.custom_domain_verified
                  ? <><Check className="w-3.5 h-3.5"/> DNS verified</>
                  : <><AlertTriangle className="w-3.5 h-3.5"/> DNS not verified yet — add the records, then click Verify DNS</>}
              </span>
            ) : (
              <span className="text-muted-foreground">
                Type your domain, add the DNS records (see How to connect), then click Verify DNS.
              </span>
            )}
          </div>
          {tenantSite.custom_domain && tenantSite.custom_domain_verified && (serverStatus === 'none' || serverStatus === 'http') && (
            <DomainServerNotice domain={tenantSite.custom_domain} status={serverStatus}
              auto={!!dnsSetup?.server_auto} state={dnsSetup?.server_state}
              isPlatformAdmin={!!me?.is_platform_admin} />
          )}
          {verifyResult && !verifyResult.verified && (
            <div className="mt-2 text-xs bg-amber-50 border border-amber-200 rounded p-2 text-amber-900">
              <p className="font-medium mb-1">Verification failed</p>
              <p>{verifyResult.hint || verifyResult.error}</p>
            </div>
          )}
          {customLiveUrl && (
            <a href={customLiveUrl} target="_blank" rel="noopener"
               className="text-xs text-primary hover:underline inline-flex items-center gap-1 mt-2">
              {customLiveUrl} <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </FormRow>
      </SectionCard>

      <SectionCard title="Publish"
        description="Hide or expose your site to the public.">
        <div className="flex items-start gap-4">
          <div className="flex-1">
            <p className="text-sm font-medium">Site is live</p>
            <p className="text-xs text-muted-foreground mt-0.5">
              When off, visitors see a 404 page.
            </p>
          </div>
          <Toggle value={pubd} onChange={setPubd} label="Published" />
        </div>
      </SectionCard>

      <SaveBar dirty={dirty} saving={save.isPending} error={save.error}
        onReset={onReset} onSave={() => save.mutate()} />

      <p className="text-xs text-muted-foreground">
        To put your edits live, use <strong>Publish</strong> at the top of the website menu.
      </p>

      <CustomDomainGuideModal
        open={guideOpen}
        onClose={() => setGuideOpen(false)}
        domain={domain || tenantSite.custom_domain || ''}
        slug={slug || tenantSite.subdomain_slug || ''}
        onVerify={() => verify.mutate()}
        verifying={verifying}
        verifyResult={verifyResult}
        verified={!!tenantSite.custom_domain_verified}
      />
    </div>
  )
}
