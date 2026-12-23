// Web address: the website's address at macaroonie.com, one of the group's
// own with the records it needs and how connecting it is going, and whether
// guests can open the site at all. One Save for the three; only what changed
// is sent.
//
// Connecting an address of its own (domainStage() in websiteWords.js):
//   saved -> the records to add, to copy or to send on -> Check it now (POST
//   verify-domain) -> our server switches it on and gets its certificate
//   (scripts/custom-domains-sync.sh; `server_state` is its progress, or
//   platform admins get the command to run) -> guests can open it.
//
// Changing an address the site already has stops every preview link (website
// S3 part 3): they are on preview-{old address}, no longer the site's. The
// form says so, with how many are working, before the save, and how many
// stopped after it.

import { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, Loader2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { usePermission } from '@/hooks/usePermission'
import { inWords, refusalText } from '@/components/website-builder/pages/formParts'
import { whenInWords } from '@/components/website-builder/publishWords'
import { Btn, Chip, ErrorNote, Field, Modal, Note, SaveRow, Section, Switch, btnCls, inputCls } from '@/components/kit'
import { CopyChip, useCopy } from './copy'
import { cleanHost, dnsMessage, dnsRecords, domainStage, looksLikeSub } from './websiteWords'

const STAGE = {
  none: null,
  records: ['due', 'Waiting for the record'],
  checking: ['plain', 'Checking'],
  opening: ['info', 'Being switched on'],
  waiting: ['due', 'Waiting for the record'],
  failed: ['due', 'Not on yet'],
  manual: ['due', 'Not on yet'],
  open: ['done', 'Connected'],
}

/** The records, each part with its own Copy. */
function Records({ rows }) {
  return (
    <div className="space-y-3">
      {rows.map((r, i) => (
        <div key={i} className="rounded-lg border bg-background px-4 py-2 divide-y" data-testid="dns-record">
          {[['Type', r.type], ['Name', r.name], ['Value', r.value]].map(([what, value]) => (
            <div key={what} className="flex items-center gap-3 py-1 min-h-[52px]">
              <span className="w-14 shrink-0 text-sm text-muted-foreground">{what}</span>
              <CopyChip value={value} what={'the ' + what.toLowerCase()} className="flex-1 min-w-0" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

const PLACES = [
  ['Cloudflare', 'Open the address, then DNS, Records, Add record. Set it to DNS only (the grey cloud): the orange one hides us and it won\'t connect.'],
  ['GoDaddy', 'My Products, DNS or Manage DNS, Add New Record.'],
  ['Namecheap', 'Domain List, Manage, Advanced DNS, Add New Record.'],
  ['Squarespace', 'Domains, the address, DNS, Custom records, Add record.'],
  ['123 Reg, Ionos and others', 'Look for DNS, Manage DNS or Advanced DNS, then add a record.'],
]

/** Where the record goes, for someone who has never done it. */
function GuideWindow({ host, onClose }) {
  return (
    <Modal title="Where to add the record" onClose={onClose} dirty={false} testid="domain-guide" footer={<Btn onClick={onClose}>Close</Btn>}>
      <p className="text-sm">
        Sign in at the company you bought {host || 'the address'} from, and find its DNS page. Someone else looks after it? Send them the record instead.
      </p>
      <dl className="space-y-3 text-sm">
        {PLACES.map(([who, how]) => <div key={who}><dt className="font-semibold">{who}</dt><dd className="text-muted-foreground">{how}</dd></div>)}
      </dl>
      <p className="text-sm">
        It may ask for a TTL: choose Auto. Type the value just as it is, with no https:// in front. Leave the email records (MX) as they are.
      </p>
      <p className="text-sm">
        Want it to work with and without www? Type one of the two here. Point the other one at us too, with the same kind of record: it sends guests to the first.
      </p>
    </Modal>
  )
}

/** The record is right and our server isn't there yet: how far it is, and what happens next. */
function ServerStage({ stage, domain, dns, isPlatformAdmin }) {
  const state = dns?.server_state
  const httpOnly = dns?.server_status === 'http'
  if (stage === 'checking') return <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
  if (stage === 'opening' || stage === 'waiting' || stage === 'failed') {
    return (
      <Note tone={stage === 'opening' ? 'info' : 'due'} testid="domain-server" className="space-y-2">
        {stage === 'opening' ? (
          <p className="font-semibold flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin shrink-0" /> Switching {domain} on. It usually takes a minute or two, and this page follows by itself.</p>
        ) : stage === 'waiting' ? (
          <>
            <p className="font-semibold">Waiting for the record of {domain}</p>
            {state?.message && <p>{state.message}</p>}
            <p>There is nothing to do here. We look every minute and switch it on as soon as the record is right.</p>
          </>
        ) : (
          <>
            <p className="font-semibold">{httpOnly ? domain + ' opens, but browsers call it not secure' : domain + ' isn\'t on yet'}</p>
            <p>
              Its security certificate couldn&apos;t be made. We try again by ourselves {state?.next_try && state.next_try > Date.now() ? whenInWords(state.next_try) : 'in a moment'}, or sooner when you tap Check again.
            </p>
            <p>It is usually one of two things: on Cloudflare the cloud is orange (it must be grey, DNS only), or an old AAAA record still points somewhere else. Whoever looks after the address can put that right.</p>
            {state?.message && <p className="font-mono break-words">{state.message}</p>}
          </>
        )}
        {isPlatformAdmin && <p>Platform admin: its progress is in <code>journalctl -u macaroonie-domains</code> on the server.</p>}
      </Note>
    )
  }
  return (
    <Note testid="domain-server" className="space-y-2">
      {httpOnly ? (
        <>
          <p className="font-semibold">{domain} opens, but browsers call it not secure</p>
          <p>Its security certificate hasn&apos;t been made yet. Macaroonie does that.</p>
        </>
      ) : (
        <>
          <p className="font-semibold">Your part is done. Macaroonie still has to switch {domain} on.</p>
          <p>Until then guests who type it find nothing. Your Macaroonie address keeps working.</p>
        </>
      )}
      {isPlatformAdmin && (
        <div className="space-y-2 pt-1">
          <p>
            Platform admin: switching on by itself isn&apos;t running on the server (the deploy installs it with scripts/install-domain-sync.sh). Meanwhile run this on the server, in /home/ubuntu/app{httpOnly ? ', once the record points at the server' : ''}:
          </p>
          <CopyChip value={'sudo bash scripts/nginx-custom-domain.sh ' + domain} what="the command" />
          <p>Add the www or plain version after it, with a space, to send that one here too.</p>
        </div>
      )}
    </Note>
  )
}

/** The saved address of its own: the steps to connect it, or how it stands. */
function Connect({ site, dns, isPlatformAdmin, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [guide, setGuide] = useState(false)
  const [copy, copied] = useCopy()
  const domain = site.custom_domain
  const verify = useMutation({
    mutationFn: () => api.post('/website/tenant-site/verify-domain', {}),
    onSettled: () => {
      for (const key of ['tenant-site', 'tenant-dns-setup', 'preview-links']) qc.invalidateQueries({ queryKey: [key] })
    },
  })
  const stage = domainStage(site, dns)
  const { rows, ipsKnown, target } = dnsRecords(domain, dns)
  const missed = verify.isSuccess && !verify.data?.verified ? verify.data : null
  const again = canManage && (
    <Btn kind={stage === 'records' ? 'main' : 'plain'} busy={verify.isPending} onClick={() => verify.mutate()} data-testid="domain-check">
      {stage === 'records' && !verify.isSuccess ? 'Check it now' : 'Check again'}
    </Btn>
  )
  const error = verify.error && <ErrorNote error={{ message: 'The check didn\'t run: ' + refusalText(verify.error) }} />

  if (stage === 'open') {
    return (
      <div className="flex flex-wrap items-center gap-3" data-testid="domain-open">
        <p className="flex-1 basis-56 text-sm">Guests can open the website at {domain}.</p>
        <a href={'https://' + domain} target="_blank" rel="noopener" className={btnCls('plain')}>See it <ExternalLink className="w-4 h-4" /></a>
        {again}
        {error}
      </div>
    )
  }
  if (stage !== 'records') {
    return (
      <div className="space-y-3">
        <ServerStage stage={stage} domain={domain} dns={dns} isPlatformAdmin={isPlatformAdmin} />
        {again}
        {error}
      </div>
    )
  }
  return (
    <ol className="space-y-5" data-testid="domain-steps">
      <li className="space-y-3">
        <div>
          <h3 className="text-base font-bold">1. Add {rows.length > 1 ? 'these records' : 'this record'} where you bought {domain}</h3>
          <p className="text-sm text-muted-foreground">
            It tells the internet that {domain} is this website. If there is an older record with the same name, replace it.
          </p>
        </div>
        {!dns ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
          : ipsKnown ? <Records rows={rows} />
            : (
              <p className="text-sm">Add a record of type A, with the name @, and as its value the same number {target} points to. Ask Macaroonie support for it.</p>
            )}
        <div className="flex flex-wrap items-center gap-2">
          <Btn onClick={() => copy(dnsMessage(domain, dns))} disabled={!dns} data-testid="domain-message">
            {copied === 'copied' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied === 'copied' ? 'Copied, now send it' : 'Copy a message for whoever looks after it'}
          </Btn>
          <Btn kind="quiet" onClick={() => setGuide(true)}>Where do I add it?</Btn>
        </div>
        {copied === 'refused' && <p className="text-sm text-red-700" role="alert">This browser didn&apos;t copy it. Copy the parts of the record one by one.</p>}
      </li>
      <li className="space-y-3">
        <div>
          <h3 className="text-base font-bold">2. Come back and check</h3>
          <p className="text-sm text-muted-foreground">
            A new record often works within the hour, and can take a day. Your website stays at {target} all the while.
          </p>
        </div>
        {again}
        {error}
        {missed && (
          <Note testid="domain-not-yet" className="space-y-1">
            <p className="font-semibold">Not there yet</p>
            <p>{missed.hint || missed.error}</p>
            {!!missed.cname_records?.length && <p>The CNAME we found: <span className="font-mono break-all">{missed.cname_records.join(', ')}</span></p>}
            {!!missed.a_records?.length && <p>The A record we found: <span className="font-mono break-all">{missed.a_records.join(', ')}</span></p>}
            {!missed.cname_records?.length && !missed.a_records?.length && <p>We found no record for {domain} at all. If you have only just added it, try again in a while.</p>}
          </Note>
        )}
      </li>
      <li>
        <h3 className="text-base font-bold">3. We do the rest</h3>
        <p className="text-sm text-muted-foreground">
          Once the check finds the record, we switch {domain} on and make it secure, usually within a few minutes. This page says when guests can open it.
        </p>
      </li>
      {guide && <GuideWindow host={domain} onClose={() => setGuide(false)} />}
    </ol>
  )
}

export function TenantDomainSection({ tenantSite: site }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('website')
  const saved = { slug: site.subdomain_slug || '', domain: site.custom_domain || '', live: !!site.is_published }
  const [slug, setSlug] = useState(saved.slug)
  const [domain, setDomain] = useState(saved.domain)
  const [live, setLive] = useState(saved.live)
  // Whether a typed address is free: { slug, ok, msg? } from slug-available
  // (msg: the API's reason when it refuses the address, e.g. reserved).
  const [availability, setAvailability] = useState(null)
  // server_status: whether our server serves the address yet (an nginx block
  // from scripts/nginx-custom-domain.sh): 'https' | 'http' | 'none' | null.
  // server_auto / server_state: it is switched on by itself; while it is,
  // this reads again so the page follows.
  const { data: dns } = useQuery({
    queryKey: ['tenant-dns-setup'],
    queryFn: () => api.get('/website/tenant-site/dns-setup'),
    enabled: !!site.custom_domain,
    refetchInterval: query => {
      const d = query.state.data
      return d?.server_auto && d.custom_domain_verified && d.server_status && d.server_status !== 'https' ? 10_000 : false
    },
  })
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 60_000 })

  const slugNew = slug !== saved.slug
  // As the server keeps it: https:// or a path typed with it isn't a change.
  const host = cleanHost(domain)
  const domainNew = host !== saved.domain
  const dirty = slugNew || domainNew || live !== saved.live
  // A new address for a site that has one: its preview links stop on Save.
  const slugMoves = !!saved.slug && slugNew
  const { data: previewData } = useQuery({
    queryKey: ['preview-links'],
    queryFn: () => api.get('/website/tenant-site/preview-links'),
    enabled: slugMoves,
    staleTime: 30_000,
  })
  const working = (previewData?.links || []).filter(l => l.state === 'live').length
  const [stopped, setStopped] = useState(0)

  // What a new address can't be, worked out as it is typed (the API's
  // SlugSchema refuses the same). Whether it is free asks the API, which also
  // says why it refuses one the field lets through (a reserved name such as
  // auth or office: the list is the API's alone, RESERVED_SUBDOMAINS), in
  // an effect that sets state once its answer comes: setting a fresh object
  // in the effect itself re-ran it on every render (useApi() is a new object
  // each render), and React stopped with "Maximum update depth exceeded".
  const slugRefusal = !slugNew ? null
    : !slug ? 'The website needs an address.'
      : slug.length > 55 ? 'Use 55 letters at most.'
        : slug.startsWith('preview-') || slug.startsWith('staging-') ? 'An address can\'t start with preview- or staging-.'
          : !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(slug) ? 'Use small letters, numbers and dashes, with a letter or number at both ends.'
            : null
  const apiRef = useRef(api)
  apiRef.current = api
  useEffect(() => {
    if (!slugNew || slugRefusal) return
    let gone = false
    const id = setTimeout(async () => {
      try {
        const r = await apiRef.current.get('/website/tenant-site/slug-available?slug=' + encodeURIComponent(slug))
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
      ? { ok: availability.ok, msg: availability.msg || (availability.ok ? 'This one is free.' : 'Someone else has this one. Try another.') }
      : null

  // Only what changed goes: an address the site already has may be longer
  // than today's 55 (migration 341) and the API checks any address sent, and
  // a switch someone else moved meanwhile isn't put back.
  const save = useMutation({
    mutationFn: sent => api.patch('/website/tenant-site', {
      ...(sent.slug !== saved.slug ? { subdomain_slug: sent.slug } : {}),
      ...(sent.host !== saved.domain ? { custom_domain: sent.host || null } : {}),
      ...(sent.live !== saved.live ? { is_published: sent.live } : {}),
    }),
    onSuccess: (r, sent) => {
      setStopped(r?.stopped_previews || 0)
      setDomain(d => (cleanHost(d) === sent.host ? r?.custom_domain || '' : d))
      if (r?.id) qc.setQueryData(['tenant-site'], old => (old ? { ...old, ...r } : old))
      for (const key of ['tenant-site', 'tenant-dns-setup', 'preview-links', 'staging-access']) qc.invalidateQueries({ queryKey: [key] })
    },
  })
  // "Saved" is about what was sent: something typed while it was on its way isn't.
  const isWhatWasSent = !!save.variables && save.variables.slug === slug && save.variables.host === host && save.variables.live === live
  const reset = () => { setSlug(saved.slug); setDomain(saved.domain); setLive(saved.live); save.reset() }
  const stage = STAGE[domainStage(site, dns)]

  return (
    <div className="space-y-4">
      <Section title="Your Macaroonie address" hint={'The whole website is at one address. It always works, also with an address of your own.'}>
        <Field label="Address" error={slugCheck && !slugCheck.ok ? slugCheck.msg : undefined}>
          <span className="flex items-center gap-2 max-w-lg">
            <input value={slug} aria-label="Address" autoCapitalize="none" spellCheck={false} className={inputCls} data-testid="site-slug"
              onChange={e => { setStopped(0); setSlug(e.target.value.toLowerCase().trim()) }} />
            <span className="text-sm text-muted-foreground shrink-0">.macaroonie.com</span>
          </span>
        </Field>
        {slugCheck?.ok && <p className="text-sm text-emerald-700">{slugCheck.msg}</p>}
        {slugMoves && (
          <Note testid="slug-stops-previews">
            The old address stops working when you save, and so does every preview link{working > 0 ? ' (' + working + ' working now)' : ''}. Make new ones afterwards, under Publish.
          </Note>
        )}
        {stopped > 0 && !slugMoves && (
          <Note tone="info" testid="slug-stopped-previews">
            {stopped === 1 ? '1 preview link was stopped' : stopped + ' preview links were stopped'} by the new address.
          </Note>
        )}
      </Section>

      <Section title="An address of your own" testid="own-domain" hint="Such as www.thaihouse.co.uk. You can leave this out."
        actions={stage && !domainNew && <Chip tone={stage[0]} testid="domain-stage">{stage[1]}</Chip>}>
        <Field label="Address" hint={saved.domain ? 'Empty the box and save to stop using it.' : 'Buy one from a company such as GoDaddy, 123 Reg or Cloudflare first. Then type it here and save: the next step shows here.'}>
          <input value={domain} aria-label="An address of your own" placeholder="www.thaihouse.co.uk" autoCapitalize="none" spellCheck={false} inputMode="url"
            className={inputCls + ' max-w-lg'} data-testid="site-domain" onChange={e => setDomain(e.target.value.toLowerCase().trimStart())} />
        </Field>
        {domainNew && saved.domain && (
          <Note>{saved.domain} stops working when you save{host ? ', and ' + host + ' has to be connected first' : ''}. The Macaroonie address keeps working.</Note>
        )}
        {domainNew && host && !looksLikeSub(host) && !saved.domain && (
          <p className="text-sm text-muted-foreground">www.{host} is the easier one to connect, if you can choose.</p>
        )}
        {!domainNew && saved.domain && (
          <Connect key={saved.domain} site={site} dns={dns} isPlatformAdmin={!!me?.is_platform_admin} canManage={canManage} />
        )}
      </Section>

      <Section title="Who can open it">
        <div className="flex items-center gap-4">
          <div className="flex-1 min-w-0">
            <p className="text-sm font-semibold">Guests can open the website</p>
            <p className="text-sm text-muted-foreground mt-0.5">
              {live ? 'They see what you published last.' : 'Off: anyone who tries finds a page that says it isn\'t there. You still have the preview.'}
            </p>
          </div>
          <Switch checked={live} onChange={setLive} label="Guests can open the website" words testid="site-live" />
        </div>
      </Section>

      {canManage && (
        <div className="sticky -bottom-10 z-10 bg-page border-t py-3">
          <SaveRow dirty={dirty} mutation={{ ...inWords(save), isSuccess: save.isSuccess && isWhatWasSent }} onSave={() => save.mutate({ slug, host, live })} label="Save changes" testid="domain-save"
            disabled={slugCheck?.ok === false} refused={slugCheck?.ok === false && <span className="text-red-700">{slugCheck.msg}</span>}>
            {dirty && !save.isPending && <Btn kind="quiet" onClick={reset}>Undo my changes</Btn>}
          </SaveRow>
        </div>
      )}
    </div>
  )
}
