// components/website-builder/PublishHistory.jsx
//
// The Publish window's History tab (website S3 part 2, migration 340),
// loaded on its own (React.lazy in publishWindow.jsx). The last 10 publishes,
// newest first (GET /website/tenant-site/publishes): when, who and how,
// what changed, the check errors it went out with, the Live one marked.
//
// Manage on Website rolls back, from any row (the words on the buttons are in
// brackets; "staging" is what is saved and not published yet):
//   Copy to staging  (Bring it back; on the Live row, Undo what isn't
//                    published) the version back into staging (POST .../restore);
//                    nothing goes live until someone publishes. On the Live
//                    row it puts staging's content back to the live copy,
//                    but for what a roll back keeps (the brand too unless
//                    ticked): not what Override staging with production was.
//   Put live now     (Put it live now) the version checked, then copied to staging and
//                    published in one step (POST .../put-live), double
//                    confirmed; not on the Live row.
//   Preview          (See it) the version in a new tab, on the site's preview address
//                    (website S3 part 3): a preview link of the person's own
//                    that lasts an hour (POST .../preview-links { own: true }).
//   Share link       (Share a link) the Preview links tab with this version chosen (onShare).
// Each confirm reads the version first (GET .../publishes/:id?brand=): the
// staging changes it replaces (a live page hidden or deleted since among
// them), drafts whose unpublished work it replaces (they are published
// again), what a roll back keeps, pages kept as drafts, files gone among
// what it takes from the version (missing_files: both actions write the
// same, so a picture it keeps never counts), where a kept page sits after
// (pages inside pages, migration 378: its new address when a restored page
// takes its slug or a page it sits inside moves, and the pages the roll back
// moves to the top level because the page they sit inside can't hold them
// in that version: renamed_to, new_path, moved_to_top), a scheduled publish
// waiting, the brand tick
// (Copy to staging: only when its brand differs from staging's; Put live
// now: from staging's or the live site's) and, for Put live now, the check
// of what would go live. Both refuse while the page builder or a page's
// details has changes not saved (useUnsavedCheck), and onRestored() starts
// the builder afresh after, so a later Save or Undo can't put the old
// blocks back. What it did shows under the row acted on, scrolled into view
// (at the top only when that row has left History), since the row can be
// far down a list scrolled in the window.
// Only Manage on Website opens the Publish window (View sees nothing of it).

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { ExternalLink, Loader2, X } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Ask, Btn, Check, Chip, EmptyPage, ErrorNote, IconBtn, Note } from '@/components/kit'
import { answersNow } from '@/components/kit/rules'
import { changeName } from '@/components/website/websiteWords'
import { useUnsavedCheck } from './leaveGuard'
import { PublishCheck } from './PublishCheck'
import { whenLabel, momentWords, publishedBy, restoredFrom } from './publishWords'
import { refusalText } from './pages/formParts'
import { pagePath, locationPagePath } from '@shared/sitePages.js'

// Everything a roll back changes is read again: staging's rows, the live
// copy's status and its check, History itself. The versions' previews
// (publish-version) are dropped instead, once the confirm has closed: Put
// live now can push the version it read out of History, and reading it
// again would only answer 404.
const ROLLED_BACK = [
  ['publishes'], ['publish-status'], ['publish-check'], ['publish-changes'], ['preview-links'],
  ['tenant-site'], ['brand-defaults'], ['website-config'], ['website-configs'], ['website-pages'],
]

// Where the brand and theme are read straight away, for the brand tick's confirm.
const BRAND_PLACES = 'the till, order screens, voucher pages, emails and prints, report print pages, the guest\'s booking page, ' +
  'loyalty, menu prints, this office\'s colours and the designers\' swatches, the email logo and new venues'

const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many)

/** A kept page's address for a path below /p/ (the site's, or its location's). */
const draftAddress = (d, path) => d.venue_slug ? locationPagePath(d.venue_slug, { path }) : pagePath({ path })

/**
 * Where a kept page goes after the roll back, in words, or null when its
 * address stays. A kept modal is named by its #modal/<slug> link (the last
 * part of new_path), as addressOf() in pages/pageForm.jsx names it.
 */
function draftMove(d) {
  if (!d.new_path) return null
  const at = d.kind === 'modal' ? '#modal/' + String(d.new_path).split('/').pop() : draftAddress(d, d.new_path)
  if (d.moved_to_top) return 'it moves to the top level, at ' + at + ': the page it sits inside can\'t hold it in this version'
  if (d.renamed_to) return 'its address becomes ' + at + ', as the version uses ' + d.slug
  return 'its address becomes ' + at + ', with the page it sits inside'
}

export default function PublishHistory({ onRestored, onShare }) {
  const api = useApi()
  const qc = useQueryClient()
  const isUnsaved = useUnsavedCheck()
  const { data: rows, error, isLoading, isError, isFetching, refetch } = useQuery({
    queryKey: ['publishes'],
    queryFn: () => api.get('/website/tenant-site/publishes'),
    staleTime: 0,
    refetchOnMount: 'always',
  })
  // The confirm open under a row: { id, action: 'copy' | 'live' }.
  const [open, setOpen] = useState(null)
  // "Save or discard your changes first", under the row tapped.
  const [unsavedAt, setUnsavedAt] = useState(null)
  // What the last roll back did: { row, action, data }, under that row.
  const [result, setResult] = useState(null)
  // Preview: the row being opened, and why one couldn't be: { id, text }.
  const [previewing, setPreviewing] = useState(null)
  const [previewErr, setPreviewErr] = useState(null)

  // A 1-hour preview link of the person's own, opened in a new tab. The tab
  // is opened during the tap, so it isn't blocked as a pop-up, then sent to
  // the link once it arrives (as the Staging button does).
  async function preview(row) {
    setPreviewErr(null)
    setPreviewing(row.id)
    const w = window.open('', '_blank')
    try {
      const link = await api.post('/website/tenant-site/preview-links', { publish_id: row.id, own: true })
      if (w) { w.opener = null; w.location.href = link.url }
      else window.open(link.url, '_blank', 'noopener')
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    } catch (err) {
      w?.close()
      setPreviewErr({ id: row.id, text: err?.status === 404 ? 'That version is no longer kept.' : 'It didn\'t open: ' + refusalText(err) })
    } finally {
      setPreviewing(null)
    }
  }

  // The question opens under the button, which stays: the second tap of a
  // double tap doesn't close it again.
  const askedAt = useRef(0)
  function start(row, action) {
    if (!answersNow(askedAt.current, Date.now())) return
    askedAt.current = Date.now()
    setResult(null)
    if (isUnsaved()) { setOpen(null); setUnsavedAt(row.id); return }
    setUnsavedAt(null)
    setOpen(o => (o?.id === row.id && o.action === action ? null : { id: row.id, action }))
  }

  async function done(row, action, data, brand) {
    setOpen(null)
    setResult({ row, action, data })
    await Promise.all([
      ...ROLLED_BACK.map(queryKey => qc.invalidateQueries({ queryKey })),
      ...(brand ? [qc.invalidateQueries({ queryKey: ['me'] })] : []),
    ])
    // The confirm has closed by now, so nothing reads its version again;
    // the next confirm opened reads afresh (one opened meanwhile is left be).
    qc.removeQueries({ queryKey: ['publish-version'], type: 'inactive' })
    // History has been read again (Put live now adds a row at the top, which
    // moves the rest down): a new object, so the note scrolls into view again.
    setResult(r => (r && r.row.id === row.id ? { ...r } : r))
    onRestored?.()
  }

  if (isLoading) {
    return (
      <p className="text-sm text-muted-foreground inline-flex items-center gap-2 py-2">
        <Loader2 className="w-4 h-4 animate-spin" /> Reading History
      </p>
    )
  }
  if (isError) {
    return (
      <div className="space-y-2">
        <ErrorNote error={{ message: 'Couldn\'t read History: ' + refusalText(error) }} />
        <Btn onClick={() => refetch()} busy={isFetching}>Try again</Btn>
      </div>
    )
  }

  return (
    <div className="space-y-4" data-testid="publish-history">
      <p className="text-sm">
        The last 10 times the website was published. Look at one, bring it back to work on, or put it straight back in front of guests.
      </p>

      {/* The row acted on has left History (Put it live now pushed it past the 10): the note goes here. */}
      {result && !rows?.some(r => r.id === result.row.id) && <Result result={result} onClose={() => setResult(null)} />}

      {!rows?.length ? (
        <EmptyPage title="Nothing published yet" text="Every publish is kept here, so you can go back to an earlier one." testid="publish-history-empty" />
      ) : (
        <ul className="divide-y border rounded-xl">
          {rows.map(row => (
            <HistoryRow key={row.id} row={row}
              open={open?.id === row.id ? open.action : null}
              unsaved={unsavedAt === row.id}
              previewing={previewing === row.id}
              previewErr={previewErr?.id === row.id ? previewErr.text : null}
              result={result?.row.id === row.id ? result : null}
              onCloseResult={() => setResult(null)}
              onPreview={() => preview(row)}
              onShare={onShare ? () => onShare(row.id) : null}
              onStart={action => start(row, action)}
              onCancel={() => setOpen(null)}
              onDone={(action, data, brand) => done(row, action, data, brand)} />
          ))}
        </ul>
      )}
    </div>
  )
}

/** What the last roll back did, brought into view each time it is set. */
function Result({ result, onClose }) {
  const { row, action, data } = result
  const box = useRef(null)
  useEffect(() => {
    box.current?.scrollIntoView?.({ block: 'nearest' })
  }, [result])
  const drafts = data?.drafts || []
  const off = drafts.filter(d => d.was_live).length
  const moved = drafts.filter(d => d.moved_to_top).length
  const readdressed = drafts.filter(d => d.new_path && !d.moved_to_top).length
  const version = 'The version from ' + momentWords(row.published_at)
  let text
  if (action === 'copy') text = (row.is_live ? 'Your unpublished changes are undone, apart from what stays as it is.' : version + ' is back in the page builder.') + ' Guests see nothing new until you publish.'
  // Put live now always replaces staging first; identical only means the live
  // site already showed this version, so it stays as it was.
  else if (data?.identical) text = 'Guests already saw ' + version.replace(/^The/, 'the') + ', so nothing changes for them. The page builder has it now, in place of what it had.'
  else text = version + ' is live now, and the page builder has it too.'
  const extra = [
    off ? plural(off, 'page', 'pages') + ' this version doesn\'t have ' + (off === 1 ? 'is' : 'are') + ' now a draft' + (action === 'copy' ? ', and comes off the website at your next publish' : ', and off the website') : null,
    moved ? plural(moved, 'draft', 'drafts') + ' moved to the top level, as the page ' + (moved === 1 ? 'it sat' : 'they sat') + ' inside can\'t hold ' + (moved === 1 ? 'it' : 'them') + ' in this version' : null,
    readdressed ? plural(readdressed, 'draft has', 'drafts have') + ' a new address, as the version uses theirs or moves the page they sit inside' : null,
  ].filter(Boolean)
  return (
    <div ref={box} role="status" className="scroll-mt-28 scroll-mb-4">
      <Note tone="done" testid="publish-history-done" className="flex items-center gap-2">
        <div className="flex-1 min-w-0 space-y-1">
          <p className="font-medium">{text}</p>
          {extra.map((x, i) => <p key={i}>{x}.</p>)}
        </div>
        <IconBtn icon={X} label="Close the note" onClick={onClose} />
      </Note>
    </div>
  )
}

function HistoryRow({ row, open, unsaved, previewing, previewErr, result, onCloseResult, onPreview, onShare, onStart, onCancel, onDone }) {
  const [all, setAll] = useState(false)
  const changes = row.changes || []
  const shown = all ? changes : changes.slice(0, 5)
  const restored = restoredFrom(row)
  return (
    <li className="px-4 py-4 space-y-3" data-testid="publish-history-row" data-live={row.is_live ? 'true' : 'false'}>
      {/* The words take the row's width and the buttons go under them: beside
          four buttons the words were squeezed to a word or two a line. */}
      <div className="min-w-0 space-y-1">
        <p className="text-base font-bold flex flex-wrap items-center gap-2">
          {whenLabel(row.published_at)}
          {row.is_live && <Chip tone="done" testid="publish-live-badge">What guests see now</Chip>}
        </p>
        <p className="text-sm text-muted-foreground">{publishedBy(row) + (restored ? ', ' + restored : '')}</p>
        {row.how === 'first' ? (
          <p className="text-sm text-muted-foreground">What changed wasn&apos;t kept before History.</p>
        ) : changes.length ? (
          <>
            <p className="text-sm">{shown.map(c => changeName(c.label)).join(', ')}</p>
            {changes.length > 5 && (
              <Btn kind="quiet" onClick={() => setAll(v => !v)} data-testid="history-more-changes" className="-ml-3">
                {all ? 'Show fewer' : 'and ' + (changes.length - 5) + ' more'}
              </Btn>
            )}
          </>
        ) : (
          <p className="text-sm text-muted-foreground">No changes listed.</p>
        )}
        {row.check_errors > 0 && (
          <p className="text-sm text-amber-800">Published with {plural(row.check_errors, 'problem', 'problems')} the check found.</p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Btn onClick={onPreview} busy={previewing} data-testid="history-preview" title="See this version in a new tab, for an hour">
          See it <ExternalLink className="w-4 h-4" />
        </Btn>
        {onShare && <Btn onClick={onShare} data-testid="history-share">Share a link</Btn>}
        <Btn onClick={() => onStart('copy')} aria-expanded={open === 'copy'} data-testid="history-copy">
          {row.is_live ? 'Undo what isn\'t published' : 'Bring it back'}
        </Btn>
        {!row.is_live && <Btn onClick={() => onStart('live')} aria-expanded={open === 'live'} data-testid="history-put-live">Put it live now</Btn>}
      </div>
      {previewErr && <div data-testid="history-preview-error"><ErrorNote error={{ message: previewErr }} /></div>}
      {unsaved && (
        <Note testid="history-unsaved">
          Something on this page isn&apos;t saved yet. Close this window and save or undo it first. Nothing was changed.
        </Note>
      )}
      {result && <Result result={result} onClose={onCloseResult} />}
      {open && <VersionConfirm key={open} row={row} action={open} onCancel={onCancel} onDone={onDone} />}
    </li>
  )
}

/** A page kept as a draft, in words: 'Ware: page "Summer menu"'. */
function draftName(d) {
  return (d.venue_name ? d.venue_name + ': ' : '') + (d.kind === 'modal' ? 'pop-up' : 'page') + ' "' + (d.title || d.slug) + '"'
}

function Points({ title, items, testid }) {
  return (
    <div data-testid={testid}>
      <p className="font-semibold">{title}</p>
      <ul className="list-disc ml-5 space-y-1">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </div>
  )
}

/**
 * The confirm under a row, from the version's preview. Bring it back is one
 * step (this panel is the "Are you sure?"); Put it live now asks again.
 */
function VersionConfirm({ row, action, onCancel, onDone }) {
  const api = useApi()
  const live = action === 'live'
  const [brand, setBrand] = useState(false)
  const [cancelScheduled, setCancelScheduled] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [sure, setSure] = useState(false)
  // It opens under the finger that asked: the second tap of a double tap answers nothing.
  const openedAt = useRef(Date.now())
  const box = useRef(null)
  const preview = useQuery({
    queryKey: ['publish-version', row.id, brand],
    queryFn: () => api.get('/website/tenant-site/publishes/' + row.id + '?brand=' + (brand ? 'true' : 'false')),
    staleTime: 0,
    refetchOnMount: 'always',
    retry: false,
    // Ticking the brand reads the version again: keep the panel as it was meanwhile.
    placeholderData: prev => prev,
  })
  const v = preview.data
  // Under the last row it would open out of sight.
  const ready = !!v || preview.isError
  useEffect(() => { box.current?.scrollIntoView?.({ block: 'nearest' }) }, [ready])
  const errors = v?.check?.errors?.length || 0
  const blocked = live && errors > 0 && !accepted
  // The brand tick: Bring it back writes what is saved only; Put it live now
  // writes both, keeping each one's own brand unless ticked.
  const brandFrom = live
    ? [v?.brand_differs_live && 'what guests see', v?.brand_differs && 'what you have saved'].filter(Boolean).join(' and ')
    : v?.brand_differs ? 'what you have saved' : ''

  const run = useMutation({
    mutationFn: () => live
      ? api.post('/website/tenant-site/publishes/' + row.id + '/put-live', { brand, accept_errors: accepted, cancel_scheduled: cancelScheduled })
      : api.post('/website/tenant-site/publishes/' + row.id + '/restore', { brand, cancel_scheduled: cancelScheduled }),
    onSuccess: data => onDone(action, data, brand),
    onError: err => {
      // The check or the site changed since this panel read the version:
      // read it again, untick, and ask again.
      const code = err?.body?.code
      if (code === 'publish_check' || code === 'site_changed') {
        preview.refetch()
        setAccepted(false)
      }
      setSure(false)
    },
  })

  const version = 'the version from ' + momentWords(row.published_at)
  // Saved changes it replaces; a draft's ('draft') is said on its own, as the
  // draft is published again too.
  const lost = (v?.lost || []).filter(c => c.kind !== 'draft')
  const replacedDrafts = (v?.lost || []).filter(c => c.kind === 'draft')
  const drafts = v?.drafts || []
  // Files among what it takes from the version, into staging (and live).
  const missing = v?.missing_files || { count: 0 }

  if (preview.isLoading || preview.isError) {
    return (
      <div ref={box} className="rounded-lg bg-muted px-4 py-3 space-y-3 scroll-mt-20" data-testid={live ? 'history-confirm-live' : 'history-confirm-copy'}>
        {preview.isLoading ? (
          <p className="text-sm inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Reading what it would change</p>
        ) : (
          <>
            <ErrorNote error={{ message: errText(preview.error) }} />
            <Btn onClick={onCancel}>Close</Btn>
          </>
        )}
      </div>
    )
  }
  return (
    <div ref={box} className="rounded-lg bg-muted px-4 py-3 space-y-4 text-sm scroll-mt-20" data-testid={live ? 'history-confirm-live' : 'history-confirm-copy'}>
      <div className="space-y-1">
        <p className="text-base font-bold">
          {live ? 'Put ' + version + ' in front of guests now?'
            : row.is_live ? 'Undo everything that isn\'t published?'
              : 'Bring back ' + version + '?'}
        </p>
        <p>
          {live ? 'It replaces what guests see and what you have saved. '
            : row.is_live ? 'The page builder and the website\'s settings go back to what guests see now. '
              : 'It replaces what you have saved in the page builder and the website\'s settings. '}
          {lost.length ? '' : replacedDrafts.length ? '' : 'You have no unpublished changes to lose. '}
          {live ? '' : 'Guests see nothing new until you publish.'}
        </p>
      </div>

      {lost.length > 0 && <Points title={lost.length === 1 ? 'This unpublished change is lost:' : 'These ' + lost.length + ' unpublished changes are lost:'} items={lost.map(c => changeName(c.label))} />}

      {replacedDrafts.length > 0 && (
        <Points testid="history-drafts-replaced" title={replacedDrafts.length === 1 ? 'A draft it replaces:' : replacedDrafts.length + ' drafts it replaces:'}
          items={replacedDrafts.map(c => changeName(c.label) + ': the work on it since is replaced by this version\'s page, which is no longer a draft' +
            (live ? ' and goes live.' : ' and goes live at your next publish.'))} />
      )}

      {brandFrom && (
        <Check checked={brand} onChange={on => { setBrand(on); setSure(false) }} testid="history-brand" label="Bring back the brand and theme too"
          hint={brand
            ? 'Its logo, colours, fonts, template and tagline, and each venue\'s own look, come back and change at once everywhere they are used: ' + BRAND_PLACES + '.'
            : 'This version\'s brand and theme differ from ' + brandFrom + '. Left unticked, they stay as they are now.'} />
      )}

      {v?.kept?.length > 0 && <Points title="These stay as they are now:" items={v.kept} />}

      {drafts.length > 0 && (
        <Points title="Pages this version doesn't have stay as drafts:"
          items={drafts.map(d => draftName(d) + (d.was_live ? (live ? ', which comes off the website' : ', which comes off the website at your next publish') : '') + (draftMove(d) ? ' (' + draftMove(d) + ')' : ''))} />
      )}

      {missing.count > 0 && (
        <Note testid="history-missing-files">
          {missing.words} it uses {missing.count === 1 ? 'is' : 'are'} no longer in your files and will show blank.
        </Note>
      )}

      {v?.scheduled_publish_at && (
        <Check checked={cancelScheduled} onChange={setCancelScheduled} testid="history-cancel-scheduled" label="Cancel the publish that is set for later"
          hint={'One is set for ' + momentWords(v.scheduled_publish_at) + '. It publishes whatever is saved by then, so it would publish this version too.'} />
      )}

      {live && (v?.check?.checked ? (
        <PublishCheck heading="The check of this version" anyway="Put it live anyway"
          query={{ data: v.check, isLoading: false, isError: false, isFetching: preview.isFetching, refetch: preview.refetch }}
          accepted={accepted} onAccept={a => { setAccepted(a); setSure(false) }} />
      ) : (
        <p>The check couldn&apos;t run on this version. You can still put it live.</p>
      ))}

      {run.isError && <div data-testid="history-error"><ErrorNote error={{ message: errText(run.error) }} /></div>}

      {live && sure ? (
        <Ask title="Are you sure?" text="Guests see it as soon as you say yes." yes="Yes, put it live" no="Not yet" busy={run.isPending}
          onYes={() => { if (!blocked) run.mutate() }} onNo={() => setSure(false)} testid="history-put-live" />
      ) : (
        <div className="flex flex-wrap gap-2">
          <Btn kind={live || lost.length || replacedDrafts.length ? 'danger' : 'main'} busy={run.isPending} disabled={blocked || preview.isFetching} data-testid={live ? 'history-put-live-go' : 'history-copy-yes'}
            onClick={() => { if (!answersNow(openedAt.current, Date.now())) return; if (live) setSure(true); else run.mutate() }}>
            {live ? 'Put it live now' : row.is_live ? 'Yes, undo them' : 'Yes, bring it back'}
          </Btn>
          <Btn onClick={onCancel} disabled={run.isPending}>Cancel</Btn>
        </div>
      )}
      {blocked && <p className="text-red-700">Tick Put it live anyway to put it live with its problems.</p>}
    </div>
  )
}

/** A refusal in words: the API's own, with what to do for the known codes. */
function errText(err) {
  const body = err?.body || {}
  if (err?.status === 404) return 'That version is no longer kept: History has the last 10 publishes.'
  if (body.code === 'locked_blocks') return (body.error || 'This version would change a locked block.') + ' Only an owner or an admin can go back over it.'
  if (body.code === 'publish_check') return 'The check found problems in this version. Look at them above, or tick Put it live anyway.'
  if (body.code === 'site_changed') return body.error || 'The website changed while the version was being checked. Try again.'
  return refusalText(err)
}
