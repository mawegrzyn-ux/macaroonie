// components/website-builder/PublishHistory.jsx
//
// The Publish window's History tab (website S3 part 2, migration 340),
// loaded on its own (React.lazy in Website.jsx). The last 10 publishes,
// newest first (GET /website/tenant-site/publishes): when, who and how,
// what changed, the check errors it went out with, the Live one marked.
//
// Manage on Website rolls back, from any row:
//   Copy to staging  the version back into staging (POST .../restore);
//                    nothing goes live until someone publishes. On the Live
//                    row it puts staging's content back to the live copy,
//                    but for what a roll back keeps (the brand too unless
//                    ticked): not what Override staging with production was.
//   Put live now     the version checked, then copied to staging and
//                    published in one step (POST .../put-live), double
//                    confirmed; not on the Live row.
//   Preview          the version in a new tab, on the site's preview address
//                    (website S3 part 3): a preview link of the person's own
//                    that lasts an hour (POST .../preview-links { own: true }).
//   Share link       the Preview links tab with this version chosen (onShare).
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
import { AlertTriangle, Check, Loader2, RotateCcw, Rocket, CalendarClock, FileWarning, X, Eye, Link2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedCheck } from './leaveGuard'
import { PublishCheck } from './PublishCheck'
import { whenLabel, publishedBy, restoredFrom } from './publishWords'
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
  'loyalty, menu prints, this office\'s colours and the designers\' swatches, the email logo and new locations'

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
  const { data: rows, isLoading, isError, refetch } = useQuery({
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
      setPreviewErr({ id: row.id, text: err?.status === 404 ? 'That version is no longer kept.' : (err?.body?.error || err?.message || 'The preview didn\'t open.') })
    } finally {
      setPreviewing(null)
    }
  }

  function start(row, action) {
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
        <Loader2 className="w-4 h-4 animate-spin" /> Loading History…
      </p>
    )
  }
  if (isError) {
    return (
      <p className="text-sm text-muted-foreground">
        History didn&apos;t load.{' '}
        <button type="button" onClick={() => refetch()} className="underline min-h-[48px] touch-manipulation">Try again</button>
      </p>
    )
  }

  return (
    <div className="space-y-3" data-testid="publish-history">
      <p className="text-sm text-muted-foreground">
        The last 10 publishes, newest first. Preview opens a version in a new tab for an hour; Share link makes a
        preview link for someone else. Copy to staging puts a version back into staging to look at, change and
        publish. Put live now puts it straight back on your live site.
      </p>

      {/* The row acted on has left History (Put live now pushed it past the 10): the note goes here. */}
      {result && !rows?.some(r => r.id === result.row.id) && <Result result={result} onClose={() => setResult(null)} />}

      {!rows?.length ? (
        <p className="text-sm text-muted-foreground" data-testid="publish-history-empty">
          Nothing published yet. History starts with your first publish.
        </p>
      ) : (
        <ul className="divide-y border rounded-lg">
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
  let text
  if (action === 'copy') text = 'Staging now has the version published ' + whenLabel(row.published_at) + '. Nothing is live until you publish.'
  // Put live now always replaces staging first; identical only means the live
  // site already showed this version, so it stays as it was.
  else if (data?.identical) text = 'Your live site already matched the version published ' + whenLabel(row.published_at) + ', so it stays as it is. Staging has this version now, in place of what it had.'
  else text = 'The version published ' + whenLabel(row.published_at) + ' is live now, and staging has it too.'
  const extra = [
    off ? plural(off, 'page', 'pages') + ' this version doesn\'t have ' + (off === 1 ? 'is' : 'are') + ' now a draft' + (action === 'copy' ? ', off the live site at your next publish' : ', off the live site') : null,
    moved ? plural(moved, 'draft', 'drafts') + ' moved to the top level, as the page ' + (moved === 1 ? 'it sat' : 'they sat') + ' inside can\'t hold ' + (moved === 1 ? 'it' : 'them') + ' in this version' : null,
    readdressed ? plural(readdressed, 'draft has', 'drafts have') + ' a new address, as the version uses theirs or moves the page they sit inside' : null,
  ].filter(Boolean)
  return (
    <div ref={box} className="text-sm bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3 py-2 flex items-start gap-2 scroll-mt-28 scroll-mb-4"
      role="status" data-testid="publish-history-done">
      <Check className="w-4 h-4 shrink-0 mt-0.5" />
      <div className="flex-1 min-w-0 space-y-0.5">
        <p>{text}</p>
        {extra.map((x, i) => <p key={i} className="text-xs">{x}.</p>)}
      </div>
      <button type="button" onClick={onClose} aria-label="Close the note"
        className="shrink-0 -my-1 -mr-1 min-h-[48px] min-w-[48px] inline-flex items-center justify-center rounded-md hover:bg-emerald-100 touch-manipulation">
        <X className="w-4 h-4" />
      </button>
    </div>
  )
}

function HistoryRow({ row, open, unsaved, previewing, previewErr, result, onCloseResult, onPreview, onShare, onStart, onCancel, onDone }) {
  const [all, setAll] = useState(false)
  const changes = row.changes || []
  const shown = all ? changes : changes.slice(0, 5)
  const restored = restoredFrom(row)
  return (
    <li className="px-3 py-3 space-y-2" data-testid="publish-history-row" data-live={row.is_live ? 'true' : 'false'}>
      {/* The words take the row's width and the buttons go under them: beside
          four buttons the words were squeezed to a word or two a line. */}
      <div className="min-w-0 space-y-0.5">
        <p className="text-sm font-medium flex flex-wrap items-center gap-2">
          {row.is_live && (
            <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700" data-testid="publish-live-badge">Live</span>
          )}
          {whenLabel(row.published_at)}
        </p>
        <p className="text-xs text-muted-foreground">{[publishedBy(row), restored].filter(Boolean).join(' · ')}</p>
        {row.how === 'first' ? (
          <p className="text-xs text-muted-foreground">What changed wasn&apos;t recorded before History.</p>
        ) : changes.length ? (
          <>
            <p className="text-xs">{shown.map(c => c.label).join(', ')}</p>
            {/* On its own line: a 48 px button inside the line opened a gap
                between the words wherever the line wrapped. */}
            {changes.length > 5 && (
              <button type="button" onClick={() => setAll(v => !v)} data-testid="history-more-changes"
                className="block text-xs underline text-muted-foreground min-h-[48px] touch-manipulation">
                {all ? 'Show fewer' : 'and ' + (changes.length - 5) + ' more'}
              </button>
            )}
          </>
        ) : (
          <p className="text-xs text-muted-foreground">No changes listed.</p>
        )}
        {row.check_errors > 0 && (
          <p className="text-xs text-amber-700 inline-flex items-center gap-1">
            <AlertTriangle className="w-3.5 h-3.5" /> Published with {plural(row.check_errors, 'check error', 'check errors')}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onPreview} disabled={previewing}
          data-testid="history-preview" title="Open this version in a new tab, on your preview address, for an hour"
          className="min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border text-sm font-medium bg-background hover:bg-accent disabled:opacity-50 touch-manipulation">
          {previewing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Eye className="w-4 h-4" />} Preview
        </button>
        {onShare && (
          <button type="button" onClick={onShare} data-testid="history-share"
            className="min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border text-sm font-medium bg-background hover:bg-accent touch-manipulation">
            <Link2 className="w-4 h-4" /> Share link
          </button>
        )}
        <button type="button" onClick={() => onStart('copy')} aria-expanded={open === 'copy'}
          data-testid="history-copy"
          className={cn('min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border text-sm font-medium bg-background hover:bg-accent touch-manipulation',
            open === 'copy' && 'border-primary text-primary')}>
          <RotateCcw className="w-4 h-4" /> Copy to staging
        </button>
        {!row.is_live && (
          <button type="button" onClick={() => onStart('live')} aria-expanded={open === 'live'}
            data-testid="history-put-live"
            className={cn('min-h-[48px] px-3 inline-flex items-center gap-1.5 rounded-md border border-destructive/40 text-destructive text-sm font-medium bg-background hover:bg-destructive/5 touch-manipulation',
              open === 'live' && 'border-destructive')}>
            <Rocket className="w-4 h-4" /> Put live now
          </button>
        )}
      </div>
      {previewErr && (
        <p className="text-sm text-destructive" data-testid="history-preview-error">{previewErr}</p>
      )}
      {unsaved && (
        <p className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2" data-testid="history-unsaved">
          Save or discard your changes first: the page builder or a page&apos;s details has changes not saved. Nothing was changed.
        </p>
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

/**
 * The confirm under a row, from the version's preview. Copy to staging is
 * one step (this panel is the "Are you sure?"); Put live now asks again.
 */
function VersionConfirm({ row, action, onCancel, onDone }) {
  const api = useApi()
  const live = action === 'live'
  const [brand, setBrand] = useState(false)
  const [cancelScheduled, setCancelScheduled] = useState(false)
  const [accepted, setAccepted] = useState(false)
  const [sure, setSure] = useState(false)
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
  const errors = v?.check?.errors?.length || 0
  const blocked = live && errors > 0 && !accepted
  // The brand tick: Copy to staging writes staging only; Put live now writes
  // both, keeping each one's own brand unless ticked.
  const brandFrom = live
    ? [v?.brand_differs_live && 'your live site\'s', v?.brand_differs && 'staging\'s'].filter(Boolean).join(' and ')
    : v?.brand_differs ? 'staging\'s' : ''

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

  const when = whenLabel(row.published_at)
  // Staging's changes it replaces; a draft's ('draft') is said on its own,
  // as the draft is published again too.
  const lost = (v?.lost || []).filter(c => c.kind !== 'draft')
  const replacedDrafts = (v?.lost || []).filter(c => c.kind === 'draft')
  const drafts = v?.drafts || []
  // Files among what it takes from the version, into staging (and live).
  const missing = v?.missing_files || { count: 0 }
  const busy = run.isPending

  return (
    <div className={cn('rounded-lg border p-3 space-y-3 text-sm', live ? 'border-destructive/40' : 'border-primary/40')}
      data-testid={live ? 'history-confirm-live' : 'history-confirm-copy'}>
      {preview.isLoading ? (
        <p className="text-muted-foreground inline-flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" /> Reading the version…
        </p>
      ) : preview.isError ? (
        <div className="space-y-2">
          <p className="text-destructive">{errText(preview.error)}</p>
          <button type="button" onClick={onCancel} className="min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">Close</button>
        </div>
      ) : (
        <>
          <div className="space-y-1">
            <p className="font-semibold">
              {live
                ? 'Put the version from ' + when + ' live now?'
                : row.is_live
                  ? 'Replace staging with the live version (published ' + when + ')?'
                  : 'Replace staging with the version published ' + when + '?'}
            </p>
            <p>
              {live ? 'It replaces the live site and staging. ' : ''}
              {lost.length
                ? (live ? 'The staging changes since the last publish are lost: ' : 'The ' + plural(lost.length, 'staging change', 'staging changes') + ' since the last publish will be lost: ') +
                  lost.map(c => c.label).join(', ') + '. '
                : replacedDrafts.length ? '' : 'Staging has no changes since the last publish to lose. '}
              {live ? '' : 'Nothing goes live until you publish.'}
            </p>
          </div>

          {replacedDrafts.length > 0 && (
            <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2 space-y-1" data-testid="history-drafts-replaced">
              <p className="font-medium">
                {replacedDrafts.length === 1 ? 'A draft this version replaces' : plural(replacedDrafts.length, 'draft', 'drafts') + ' this version replaces'}:
              </p>
              <ul className="list-disc ml-5 space-y-0.5">
                {replacedDrafts.map((c, i) => (
                  <li key={i}>
                    {c.label}: its unpublished work is replaced by this version&apos;s page, and the page is published again
                    {live ? ', on staging and your live site.' : ' on staging, so it goes live at your next publish.'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {brandFrom && (
            <div className="space-y-1">
              <label className="flex items-center gap-3 min-h-[48px] touch-manipulation cursor-pointer">
                <input type="checkbox" checked={brand} onChange={e => { setBrand(e.target.checked); setSure(false) }}
                  className="w-5 h-5 shrink-0" data-testid="history-brand" />
                Bring back the brand and theme too
              </label>
              <p className={cn('text-xs', brand ? 'text-amber-800' : 'text-muted-foreground')}>
                {brand
                  ? 'This version\'s logo, colours, fonts, template and tagline (and each location\'s own look) come back, and change at once everywhere they are used: ' + BRAND_PLACES + '.'
                  : 'This version\'s brand and theme differ from ' + brandFrom + '. Left unticked, ' +
                    (live ? 'your live site and staging each keep the brand and theme they have now.' : 'staging keeps the brand and theme it has now.')}
              </p>
            </div>
          )}

          {v?.kept?.length > 0 && (
            <div>
              <p className="text-xs font-medium">Kept as they are now:</p>
              <ul className="list-disc ml-5 text-xs text-muted-foreground space-y-0.5">
                {v.kept.map((k, i) => <li key={i}>{k}</li>)}
              </ul>
            </div>
          )}

          {drafts.length > 0 && (
            <div>
              <p className="text-xs font-medium">Pages this version doesn&apos;t have stay in staging as drafts:</p>
              <ul className="list-disc ml-5 text-xs text-muted-foreground space-y-0.5">
                {drafts.map(d => (
                  <li key={d.id}>
                    {draftName(d)}
                    {d.was_live && (live ? ' (comes off the live site)' : ' (comes off the live site at your next publish)')}
                    {draftMove(d) && ' (' + draftMove(d) + ')'}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {missing.count > 0 && (
            <p className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-3 py-2 flex items-start gap-1.5" data-testid="history-missing-files">
              <FileWarning className="w-3.5 h-3.5 shrink-0 mt-0.5" />
              {missing.words} {live ? 'this puts live' : 'this puts into staging'} {missing.count === 1 ? 'is' : 'are'} no longer in your files and will show blank.
            </p>
          )}

          {v?.scheduled_publish_at && (
            <div className="space-y-1 rounded-md border border-primary/20 bg-primary/5 px-3 py-2">
              <p className="text-xs inline-flex items-start gap-1.5">
                <CalendarClock className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                A publish is scheduled for {whenLabel(v.scheduled_publish_at)}. It publishes staging as it is then, so it would publish this version too.
              </p>
              <label className="flex items-center gap-3 min-h-[48px] text-sm touch-manipulation cursor-pointer">
                <input type="checkbox" checked={cancelScheduled} onChange={e => setCancelScheduled(e.target.checked)}
                  className="w-5 h-5 shrink-0" data-testid="history-cancel-scheduled" />
                Cancel the scheduled publish
              </label>
            </div>
          )}

          {live && (v?.check?.checked ? (
            <PublishCheck heading="Check of this version" anyway="Put live anyway"
              query={{ data: v.check, isLoading: false, isError: false, isFetching: preview.isFetching, refetch: preview.refetch }}
              accepted={accepted} onAccept={a => { setAccepted(a); setSure(false) }} />
          ) : (
            <p className="text-xs text-muted-foreground">The check couldn&apos;t run on this version. Put live now still works.</p>
          ))}

          {run.isError && <p className="text-destructive" data-testid="history-error">{errText(run.error)}</p>}

          {live && sure ? (
            <div className="rounded-md bg-destructive/5 border border-destructive/40 p-3 space-y-2">
              <p className="text-destructive font-medium inline-flex items-start gap-1.5">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                Are you sure? Your live site changes as soon as you tap Yes.
              </p>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => run.mutate()} disabled={busy || blocked}
                  data-testid="history-put-live-yes"
                  className="flex-1 min-w-[140px] min-h-[48px] px-4 inline-flex items-center justify-center gap-1.5 rounded-md bg-destructive text-destructive-foreground text-sm font-medium disabled:opacity-50 touch-manipulation">
                  {busy && <Loader2 className="w-4 h-4 animate-spin" />} {busy ? 'Putting it live…' : 'Yes, put it live'}
                </button>
                <button type="button" onClick={() => setSure(false)} disabled={busy}
                  className="flex-1 min-w-[140px] min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">
                  Not yet
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || blocked || preview.isFetching}
                onClick={() => (live ? setSure(true) : run.mutate())}
                data-testid={live ? 'history-put-live-go' : 'history-copy-yes'}
                title={blocked ? 'Fix the problems, or tick Put live anyway' : undefined}
                className={cn('flex-1 min-w-[140px] min-h-[48px] px-4 inline-flex items-center justify-center gap-1.5 rounded-md text-sm font-medium disabled:opacity-50 touch-manipulation',
                  live ? 'bg-destructive text-destructive-foreground' : 'bg-primary text-primary-foreground')}>
                {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                {live ? 'Put live now' : busy ? 'Copying…' : 'Yes, replace staging'}
              </button>
              <button type="button" onClick={onCancel} disabled={busy}
                className="flex-1 min-w-[140px] min-h-[48px] px-4 rounded-md border text-sm hover:bg-accent touch-manipulation">
                Cancel
              </button>
            </div>
          )}
          {blocked && (
            <p className="text-xs text-destructive -mt-1">Tick Put live anyway to put this version live with its problems.</p>
          )}
        </>
      )}
    </div>
  )
}

/** A refusal in words: the API's own, with what to do for the known codes. */
function errText(err) {
  const body = err?.body || {}
  if (err?.status === 404) return 'That version is no longer kept: History keeps the last 10 publishes.'
  if (body.code === 'locked_blocks') return (body.error || 'This version would change a locked block.') + ' Only an owner or an admin can roll back over it.'
  if (body.code === 'publish_check') return 'The check found problems in this version. Look at them below, or tick Put live anyway.'
  if (body.code === 'site_changed') return body.error || 'The website changed while the version was being checked. Try again.'
  return body.error || err?.message || 'That didn\'t work. Try again.'
}
