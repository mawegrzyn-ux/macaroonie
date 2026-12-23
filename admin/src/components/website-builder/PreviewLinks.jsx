// components/website-builder/PreviewLinks.jsx
//
// The Publish window's Preview links tab (website S3 part 3, migration 341),
// loaded on its own (React.lazy in publishWindow.jsx). A preview link lets anyone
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
// doesn't lose it, closing the window does (it asks first until the link was
// copied or opened: onUsed). The list names each link by its
// label and its last 4 characters, what it shows, who made it and when it
// ends, with Stop it and an inline "Are you sure?". History's Share a link
// opens this tab with its version chosen (shareFrom); its Preview makes a
// 1-hour link of the person's own (own), listed while it runs. Only Manage on
// Website opens the Publish window (View sees nothing of it).

import { useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, Copy, ExternalLink, Loader2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { Ask, Btn, Chip, ErrorNote, Field, IconBtn, Note, Pick, Segmented, btnCls, inputCls } from '@/components/kit'
import { useCopy } from '@/components/website/copy'
import { whenLabel, whenInWords, momentWords, publishedBy } from './publishWords'
import { refusalText } from './pages/formParts'

const DAYS = [[1, '1 day'], [7, '7 days'], [30, '30 days']].map(([d, label]) => ({ value: d, label, testid: 'preview-days-' + d }))
const FROZEN = 'frozen'
const errText = err => (err?.status === 404 && !err.body?.error ? 'That version is no longer in History. Pick another.' : refusalText(err))

/** What a link shows, in words. */
function showsWords(l) {
  if (l.shows === 'frozen') return 'Shows what publishing would have put live ' + whenInWords(l.version_at)
  return 'Shows the version published ' + whenInWords(l.version_at) + (l.in_history ? '' : ', kept only while this link lasts')
}

/** Running, ended or stopped, in words. */
function stateWords(l) {
  if (l.state === 'stopped') return 'Stopped ' + whenInWords(l.stopped_at) + (l.stopped_by ? ' by ' + l.stopped_by : '')
  return (l.state === 'ended' ? 'Ended ' : 'Ends ') + whenInWords(l.ends_at)
}

export default function PreviewLinks({ shareFrom = null, made = null, onMade, onUsed }) {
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
        <Loader2 className="w-4 h-4 animate-spin" /> Reading the preview links
      </p>
    )
  }
  if (list.isError) {
    return (
      <div className="space-y-2">
        <ErrorNote error={{ message: 'Couldn\'t read the preview links: ' + refusalText(list.error) }} />
        <Btn onClick={() => list.refetch()} busy={list.isFetching}>Try again</Btn>
      </div>
    )
  }

  const links = data?.links || []
  return (
    <div className="space-y-5" data-testid="preview-links">
      <p className="text-sm">
        Show someone the website before guests see it. Whoever has the link needs no password. They see one fixed version, with a band on every page saying it is a preview. Booking, ordering, vouchers and loyalty are switched off in it.
      </p>

      {made && <MadeLink link={made} onUsed={onUsed} onClose={() => onMade?.(null)} />}

      {data?.can_share
        ? <NewLink key={shareFrom || FROZEN} shareFrom={shareFrom} onMade={onMade} quiet={!!made} />
        : (
          <Note testid="preview-links-no-address">
            {data?.slug
              ? 'The website\'s address is too long for preview links: 55 letters at most. Choose a shorter one under Web address.'
              : 'Give the website an address first, under Web address. Preview links open on it.'}
          </Note>
        )}

      <div className="space-y-2">
        <h3 className="text-base font-bold">Links you made</h3>
        {!links.length ? (
          <p className="text-sm text-muted-foreground" data-testid="preview-links-empty">None yet.</p>
        ) : (
          <ul className="divide-y border rounded-xl">
            {links.map(l => <LinkRow key={l.id} link={l} />)}
          </ul>
        )}
        <p className="text-sm text-muted-foreground">
          Changing the website&apos;s address stops them all. One that ended stays in this list for a day.
        </p>
      </div>
    </div>
  )
}

/** The form: what the link shows, how long it lasts, who it is for. */
function NewLink({ shareFrom, onMade, quiet }) {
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
    <form className="rounded-xl bg-muted p-4 space-y-4" data-testid="preview-link-new"
      onSubmit={e => { e.preventDefault(); if (known && !make.isPending) make.mutate() }}>
      <h3 className="text-base font-bold">Make a link</h3>
      <Field group label="What it shows" hint={pickedVersion ? undefined : 'A copy taken now. What you save later doesn\'t change what they see.'}
        error={known ? undefined : 'That version is no longer in History. Pick another.'}>
        <div className="flex flex-wrap items-center gap-2">
          <Segmented value={pickedVersion ? 'version' : FROZEN} label="What it shows"
            onChange={v => setShows(v === FROZEN ? FROZEN : pickedVersion ? shows : rows[0].id)}
            options={[
              { value: FROZEN, label: 'What you have saved now', testid: 'preview-shows-frozen' },
              { value: 'version', label: 'An earlier publish', disabled: !rows.length, testid: 'preview-shows-version' },
            ]} />
          {pickedVersion && rows.length > 0 && (
            <Pick value={shows} onChange={setShows} label="The version it shows" data-testid="preview-version" className="w-full">
              {!known && <option value={shows}>A version no longer in History</option>}
              {rows.map(r => (
                <option key={r.id} value={r.id}>
                  {whenLabel(r.published_at) + ', ' + publishedBy(r).replace(/^P/, 'p') + (r.is_live ? ' (what guests see now)' : '')}
                </option>
              ))}
            </Pick>
          )}
        </div>
      </Field>
      <Field group label="How long it lasts">
        <Segmented value={days} onChange={setDays} options={DAYS} label="How long it lasts" />
      </Field>
      <Field label="Who it is for" hint="Only your team sees this, in the list below. You can leave it empty.">
        <input id="preview-label" value={label} onChange={e => setLabel(e.target.value)} maxLength={80} placeholder="Sarah at head office" className={inputCls} />
      </Field>
      {make.isError && <div data-testid="preview-link-error"><ErrorNote error={{ message: errText(make.error) }} /></div>}
      <Btn kind={quiet ? 'plain' : 'main'} type="submit" busy={make.isPending} disabled={!known} data-testid="preview-link-make">Make the link</Btn>
    </form>
  )
}

/** A link just made: shown this once, with Copy and Open. */
function MadeLink({ link, onClose, onUsed }) {
  const [copy, state] = useCopy()
  return (
    <Note tone="done" testid="preview-link-made" className="space-y-3 p-4">
      <div className="flex items-start gap-2">
        <p className="flex-1 text-base font-bold">Your link, until {momentWords(link.ends_at)}. Copy it now: it is shown only this once.</p>
        <IconBtn icon={X} label="Close the link" onClick={onClose} className="-my-2 -mr-1" />
      </div>
      <input readOnly value={link.url} aria-label="The preview link" onFocus={e => e.target.select()} onCopy={onUsed}
        data-testid="preview-link-url" className={cn(inputCls, 'font-mono text-foreground')} />
      <div className="flex flex-wrap gap-2">
        <Btn kind="main" data-testid="preview-link-copy" onClick={async () => { if (await copy(link.url)) onUsed?.() }}>
          {state === 'copied' ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />} {state === 'copied' ? 'Copied' : 'Copy the link'}
        </Btn>
        <a href={link.url} target="_blank" rel="noopener noreferrer" onClick={onUsed} className={btnCls('plain', 'text-foreground')}>
          Open it <ExternalLink className="w-4 h-4" />
        </a>
      </div>
      {state === 'refused' && <p>This browser didn&apos;t copy it. Select the link above and copy it yourself.</p>}
      <p>If it gets lost, make another one and stop this one.</p>
    </Note>
  )
}

/** One link in the list, with Stop it and its "Are you sure?". */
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
    <li className="px-4 py-3 space-y-3" data-testid="preview-link-row" data-state={link.state}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="min-w-0 flex-1 basis-64 space-y-0.5">
          <p className="text-sm font-semibold flex flex-wrap items-center gap-2">
            {link.label || (link.own ? 'A look from History' : 'No name')}
            <Chip tone={running ? 'done' : 'plain'}>{running ? 'Working' : link.state === 'stopped' ? 'Stopped' : 'Ended'}</Chip>
          </p>
          <p className="text-sm">{showsWords(link)}. {stateWords(link)}.</p>
          <p className="text-sm text-muted-foreground">
            {(link.own ? 'Opened from History by ' : 'Made by ') + (link.created_by || 'someone') + ' ' + whenInWords(link.created_at) + '. The link ends in ' + link.hint + '.'}
          </p>
        </div>
        {running && !sure && <Btn onClick={() => { setSure(true); stop.reset() }} data-testid="preview-link-stop">Stop it</Btn>}
      </div>
      {sure && (
        <div data-testid="preview-link-stop-confirm">
          <Ask title="Stop this link?" text="It stops at once for everyone who has it, and can't be started again." yes="Yes, stop it" no="Keep it"
            busy={stop.isPending} error={stop.error && { message: errText(stop.error) }} onYes={() => stop.mutate()} onNo={() => setSure(false)} testid="preview-link-stop" />
        </div>
      )}
    </li>
  )
}
