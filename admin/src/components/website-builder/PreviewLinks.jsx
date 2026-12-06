// components/website-builder/PreviewLinks.jsx
//
// The Publish window's Preview links tab (website S3 part 3, migration 341),
// loaded on its own (React.lazy in Website.jsx). A preview link lets anyone
// see one fixed copy of the site, with no password and no sign-in, on the
// site's own preview address (preview-{slug}): what Publish would put live
// now (a frozen copy, decision 4a) or one of History's versions, for 1, 7 or
// 30 days (decision 5), with a band across every page saying so.
//
//   GET  /website/tenant-site/preview-links               the list (website view)
//   POST /website/tenant-site/preview-links               a new link (manage):
//        { publish_id | null, days, label } -> { id, url, ends_at, hint, own }
//   POST /website/tenant-site/preview-links/:id/stop      Stop link (manage)
//
// The link is shown once (decision 6: only its fingerprint is kept), with
// Copy and Open; the window holds it (made / onMade) so moving between tabs
// doesn't lose it, closing the window does. The list names each link by its
// label and its last 4 characters, what it shows, who made it and when it
// ends, with Stop link and an inline "Are you sure?". History's Share link
// opens this tab with its version chosen (shareFrom); its Preview makes a
// 1-hour link of the person's own (own), listed while it runs. Only Manage on
// Website opens the Publish window (View sees nothing of it).

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, Check, Copy, ExternalLink, Link2, Loader2, StopCircle, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { whenLabel, publishedBy } from './publishWords'

const DAYS = [[1, '1 day'], [7, '7 days'], [30, '30 days']]
const FROZEN = 'frozen'

/** What a link shows, in words. */
function showsWords(l) {
  if (l.shows === 'frozen') return 'What Publish would put live, as it was ' + whenLabel(l.version_at)
  return 'The version published ' + whenLabel(l.version_at) +
    (l.in_history ? '' : ' (no longer in History: kept while this link lasts)')
}

/** Running, ended or stopped, in words. */
function stateWords(l) {
  if (l.state === 'stopped') return 'Stopped ' + whenLabel(l.stopped_at) + (l.stopped_by ? ' by ' + l.stopped_by : '')
  if (l.state === 'ended') return 'Ended ' + whenLabel(l.ends_at)
  return 'Ends ' + whenLabel(l.ends_at)
}

function errText(err) {
  const body = err?.body || {}
  if (err?.status === 404) return body.error || 'That version is no longer in History. Pick another.'
  return body.error || err?.message || 'That didn\'t work. Try again.'
}

export default function PreviewLinks({ shareFrom = null, made = null, onMade }) {
  const api = useApi()
  const list = useQuery({
    queryKey: ['preview-links'],
    queryFn: () => api.get('/website/tenant-site/preview-links'),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  const data = list.data

  if (list.isLoading) {
    return (
      <p className="text-sm text-muted-foreground inline-flex items-center gap-2 py-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Loading preview links…
      </p>
    )
  }
  if (list.isError) {
    return (
      <p className="text-sm text-muted-foreground">
        Preview links didn&apos;t load.{' '}
        <button type="button" onClick={() => list.refetch()} className="underline min-h-[48px] touch-manipulation">Try again</button>
      </p>
    )
  }

  const links = data?.links || []
  return (
    <div className="space-y-4" data-testid="preview-links">
      <p className="text-sm text-muted-foreground">
        A preview link lets anyone see one fixed version of your site, with no password and no sign-in,
        on its own preview address{data?.origin ? <> (<span className="font-mono text-xs break-all">{data.origin.replace(/^https?:\/\//, '')}</span>)</> : null}.
        Every page has a band saying it is a preview and when the link ends. Ordering, booking, gift voucher,
        loyalty and chat blocks show switched off, and search engines are told not to list it. Menus, opening
        hours and prices are as they are today.
      </p>

      {made && <MadeLink link={made} onClose={() => onMade?.(null)} />}

      {data?.can_share
        ? <NewLink key={shareFrom || FROZEN} shareFrom={shareFrom} onMade={onMade} />
        : (
          <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex items-start gap-1.5" data-testid="preview-links-no-address">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            {data?.slug
              ? 'Your site\'s address is too long for a preview address (55 characters at most). Choose a shorter one under Domain to make preview links.'
              : 'Give your site an address under Domain first: preview links open on it.'}
          </p>
        )}

      <div className="space-y-2">
        <p className="text-sm font-semibold">Links</p>
        {!links.length ? (
          <p className="text-sm text-muted-foreground" data-testid="preview-links-empty">No preview links yet.</p>
        ) : (
          <ul className="divide-y border rounded-lg">
            {links.map(l => <LinkRow key={l.id} link={l} />)}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Ended and stopped links are listed for a day, then removed. Whoever opens one sees that the
          preview link has ended (once it is removed, that it has ended or isn&apos;t the whole link), and to
          ask for a new one. Changing the staging password leaves preview links working; changing your
          site&apos;s address stops them all.
        </p>
      </div>
    </div>
  )
}

/** The form: what the link shows, how long it lasts, a label. */
function NewLink({ shareFrom, onMade }) {
  const api = useApi()
  const qc = useQueryClient()
  const versions = useQuery({
    queryKey: ['publishes'],
    queryFn: () => api.get('/website/tenant-site/publishes'),
  })
  const rows = versions.data || []
  const [shows, setShows] = useState(shareFrom || FROZEN)
  const [days, setDays] = useState(7)
  const [label, setLabel] = useState('')
  const pickedVersion = shows !== FROZEN
  // A version chosen from History that has dropped off the list since.
  const known = !pickedVersion || !versions.data || rows.some(r => r.id === shows)

  const make = useMutation({
    mutationFn: () => api.post('/website/tenant-site/preview-links', {
      publish_id: pickedVersion ? shows : null, days, label: label.trim(),
    }),
    onSuccess: link => {
      onMade?.(link)
      setLabel('')
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
  })

  return (
    <form className="rounded-lg border p-3 space-y-3" data-testid="preview-link-new"
      onSubmit={e => { e.preventDefault(); if (known && !make.isPending) make.mutate() }}>
      <p className="text-sm font-semibold inline-flex items-center gap-1.5"><Link2 className="w-4 h-4 text-primary" /> New preview link</p>

      <fieldset className="space-y-1">
        <legend className="text-xs font-medium mb-1">What it shows</legend>
        <label className="flex items-start gap-3 min-h-[48px] py-2 touch-manipulation cursor-pointer">
          <input type="radio" name="preview-shows" checked={!pickedVersion} onChange={() => setShows(FROZEN)}
            className="w-5 h-5 shrink-0 mt-0.5" data-testid="preview-shows-frozen" />
          <span className="text-sm">
            What Publish would put live now
            <span className="block text-xs text-muted-foreground">
              A copy of the pages marked Published, taken as you make the link: later edits don&apos;t change what
              the reviewer sees.
            </span>
          </span>
        </label>
        <label className="flex items-start gap-3 min-h-[48px] py-2 touch-manipulation cursor-pointer">
          <input type="radio" name="preview-shows" checked={pickedVersion} disabled={!rows.length}
            onChange={() => rows[0] && setShows(rows[0].id)}
            className="w-5 h-5 shrink-0 mt-0.5" data-testid="preview-shows-version" />
          <span className="text-sm">
            A version from History
            <span className="block text-xs text-muted-foreground">
              {rows.length ? 'One of the last 10 publishes, as it went live.' : 'Nothing published yet.'}
            </span>
          </span>
        </label>
        {pickedVersion && rows.length > 0 && (
          <select value={shows} onChange={e => setShows(e.target.value)} aria-label="The version it shows"
            data-testid="preview-version"
            className="w-full min-h-[48px] border rounded-md px-3 text-sm bg-background touch-manipulation">
            {!known && <option value={shows}>A version no longer in History</option>}
            {rows.map(r => (
              <option key={r.id} value={r.id}>
                {whenLabel(r.published_at)} · {publishedBy(r)}{r.is_live ? ' (Live)' : ''}
              </option>
            ))}
          </select>
        )}
        {!known && <p className="text-xs text-destructive">That version is no longer in History. Pick another.</p>}
      </fieldset>

      <div className="space-y-1">
        <p className="text-xs font-medium">How long it lasts</p>
        <div className="flex flex-wrap gap-2" role="group" aria-label="How long it lasts">
          {DAYS.map(([d, words]) => (
            <button key={d} type="button" onClick={() => setDays(d)} aria-pressed={days === d}
              data-testid={'preview-days-' + d}
              className={cn('min-h-[48px] min-w-[88px] px-3 rounded-md border text-sm font-medium touch-manipulation',
                days === d ? 'border-primary bg-primary/10 text-primary' : 'bg-background hover:bg-accent')}>
              {words}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-1">
        <label className="text-xs font-medium block" htmlFor="preview-label">Label (optional)</label>
        <input id="preview-label" value={label} onChange={e => setLabel(e.target.value)} maxLength={80}
          placeholder="For Sarah at head office" aria-label="Label"
          className="w-full min-h-[48px] border rounded-md px-3 text-sm touch-manipulation" />
        <p className="text-[11px] text-muted-foreground">Only you and your team see it, in this list. The reviewer never does.</p>
      </div>

      {make.isError && <p className="text-sm text-destructive" data-testid="preview-link-error">{errText(make.error)}</p>}

      <button type="submit" disabled={make.isPending || !known} data-testid="preview-link-make"
        className="w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 disabled:opacity-50 touch-manipulation">
        {make.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
        {make.isPending ? 'Making the link…' : 'Make the link'}
      </button>
    </form>
  )
}

/** A link just made: shown this once, with Copy and Open. */
function MadeLink({ link, onClose }) {
  const [copied, setCopied] = useState(false)
  const [copyFailed, setCopyFailed] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(link.url)
      setCopied(true); setCopyFailed(false)
      setTimeout(() => setCopied(false), 1600)
    } catch {
      setCopyFailed(true)
    }
  }
  return (
    <div className="rounded-lg border border-emerald-300 bg-emerald-50 text-emerald-950 p-3 space-y-2" data-testid="preview-link-made">
      <div className="flex items-start gap-2">
        <Check className="w-4 h-4 shrink-0 mt-0.5" />
        <p className="flex-1 text-sm font-medium">
          {link.own ? 'Your preview link' : 'Your new preview link'}, until {whenLabel(link.ends_at)}
        </p>
        <button type="button" onClick={onClose} aria-label="Close the link"
          className="shrink-0 -my-1 -mr-1 min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-md hover:bg-emerald-100 touch-manipulation">
          <X className="w-4 h-4" />
        </button>
      </div>
      <input readOnly value={link.url} aria-label="The preview link" onFocus={e => e.target.select()}
        data-testid="preview-link-url"
        className="w-full min-h-[48px] border border-emerald-300 rounded-md px-3 text-xs font-mono bg-white touch-manipulation" />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={copy} data-testid="preview-link-copy"
          className="flex-1 min-w-[120px] min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-md bg-emerald-700 text-white text-sm font-medium touch-manipulation">
          {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {copied ? 'Copied' : 'Copy link'}
        </button>
        <a href={link.url} target="_blank" rel="noopener noreferrer"
          className="flex-1 min-w-[120px] min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-md border border-emerald-300 bg-white text-sm font-medium touch-manipulation">
          Open <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
      {copyFailed && <p className="text-xs">This browser didn&apos;t let us copy: select the link above and copy it.</p>}
      <p className="text-xs">
        This is the only time the link is shown: copy it now. We keep only a fingerprint of it, so it can&apos;t be
        shown again. If it&apos;s lost, make a new one (and stop this one).
      </p>
    </div>
  )
}

/** One link in the list, with Stop link and its "Are you sure?". */
function LinkRow({ link }) {
  const api = useApi()
  const qc = useQueryClient()
  const [sure, setSure] = useState(false)
  const stop = useMutation({
    mutationFn: () => api.post('/website/tenant-site/preview-links/' + link.id + '/stop', {}),
    onSuccess: () => { setSure(false); qc.invalidateQueries({ queryKey: ['preview-links'] }) },
  })
  const running = link.state === 'live'
  return (
    <li className={cn('px-3 py-3 space-y-1.5', !running && 'bg-muted/40')} data-testid="preview-link-row" data-state={link.state}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-2 justify-between">
        <div className="min-w-0 flex-1 space-y-0.5">
          <p className="text-sm font-medium flex flex-wrap items-center gap-2">
            <span className={cn('text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded',
              running ? 'bg-emerald-100 text-emerald-700' : 'bg-muted text-muted-foreground')}>
              {running ? 'Running' : link.state === 'stopped' ? 'Stopped' : 'Ended'}
            </span>
            <span className={cn(!link.label && 'text-muted-foreground font-normal')}>
              {link.label || (link.own ? 'Preview from History' : 'No label')}
            </span>
            <span className="text-xs text-muted-foreground font-normal font-mono">…{link.hint}</span>
          </p>
          <p className="text-xs">{showsWords(link)}</p>
          <p className="text-xs text-muted-foreground">
            {[
              (link.own ? 'A 1-hour preview from History by ' : 'Made by ') + (link.created_by || 'someone') + ', ' + whenLabel(link.created_at),
              stateWords(link),
            ].join(' · ')}
          </p>
        </div>
        {running && !sure && (
          <button type="button" onClick={() => { setSure(true); stop.reset() }} data-testid="preview-link-stop"
            className="min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border border-destructive/40 text-destructive text-sm font-medium bg-background hover:bg-destructive/5 touch-manipulation">
            <StopCircle className="w-4 h-4" /> Stop link
          </button>
        )}
      </div>
      {sure && (
        <div className="rounded-md border border-destructive/40 bg-destructive/5 p-3 space-y-2" data-testid="preview-link-stop-confirm">
          <p className="text-sm text-destructive">
            Stop this link? It stops working at once for everyone who has it: they see that the preview link
            has ended. It can&apos;t be started again: make a new one if you need it.
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => stop.mutate()} disabled={stop.isPending} data-testid="preview-link-stop-yes"
              className="flex-1 min-w-[140px] min-h-[48px] px-4 inline-flex items-center justify-center gap-1.5 rounded-md bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 touch-manipulation">
              {stop.isPending && <Loader2 className="w-4 h-4 animate-spin" />} {stop.isPending ? 'Stopping…' : 'Yes, stop it'}
            </button>
            <button type="button" onClick={() => setSure(false)} disabled={stop.isPending}
              className="flex-1 min-w-[140px] min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">
              Keep it
            </button>
          </div>
          {stop.isError && <p className="text-xs text-destructive">{errText(stop.error)}</p>}
        </div>
      )}
    </li>
  )
}
