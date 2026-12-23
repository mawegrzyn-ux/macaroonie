// The Publish window (website S2 and S3, docs/WEBSITE_BUILDER.md), opened
// from Publish on the Website page and in the Page builder. Five tabs:
//   Publish        what waits, what the check found, Publish now or at a time
//   Changes        what guests will see differently, with Show changes per page
//   Check          the check before publishing, Go to, the Publish anyway tick
//   History        the last 10 publishes, put one back (PublishHistory.jsx)
//   Preview links  a link that shows someone one fixed version (PreviewLinks.jsx)
// The check's query and the tick are held here, so the counts show on every
// tab and a tick made on Check lets Publish go on Publish.
// Only Manage on Website sees the button, so View sees none of it.

import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertTriangle, CheckCircle2, ExternalLink, FileText, Loader2, XCircle } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedCheck } from '@/components/website-builder/leaveGuard'
import { PublishCheck, usePublishCheck } from '@/components/website-builder/PublishCheck'
import { publishedBy, whenInWords } from '@/components/website-builder/publishWords'
import { refusalText } from '@/components/website-builder/pages/formParts'
import { Btn, Chip, DateButton, ErrorNote, Field, Modal, Note, Segmented, Tabs, inputCls } from '@/components/kit'
import { usePublishStatus } from './publish'
import { previewUrl, useOpenPreview, usePreviewAccess } from './previewWindow'
import { changeName, dayAndTime, nextHour, scheduleRefusal, scheduleTime, siteHost, waitingCount } from './websiteWords'

// Each loaded only when opened.
const PublishHistory = lazy(() => import('@/components/website-builder/PublishHistory'))
const PreviewLinks = lazy(() => import('@/components/website-builder/PreviewLinks'))
const BlockChanges = lazy(() => import('@/components/website-builder/BlockChanges'))

const count = (n, one) => n + ' ' + one + (n === 1 ? '' : 's')

function Reading({ children }) {
  return <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> {children}</p>
}

const KIND = { added: ['done', 'New'], removed: ['late', 'Gone'], changed: ['due', 'Changed'] }

/**
 * What publishing would change. A changed page (the home page, a page or
 * pop-up, a venue's page: a change with a ref) has Show changes: its blocks
 * added, removed, changed and moved (BlockChanges.jsx).
 */
function PendingChanges({ status, liveUrl, stagingUrl, openStaging }) {
  const [shown, setShown] = useState(() => new Set())
  const toggle = ref => setShown(prev => {
    const next = new Set(prev)
    if (next.has(ref)) next.delete(ref); else next.add(ref)
    return next
  })
  if (status.never_published) {
    return <Note testid="changes-never">Not published yet: the first publish puts everything you have saved in front of guests.</Note>
  }
  if (status.in_sync) {
    return <Note tone="done" testid="changes-none">Guests already see everything you have saved. Nothing waits to be published.</Note>
  }
  return (
    <div className="space-y-3" data-testid="pending-changes">
      <p className="text-sm">
        Guests will see {count(status.changes.length, 'change')}. A page, pop-up or setting counts once, however much of it changed.
        A page still marked Draft isn&apos;t listed: it doesn&apos;t go live.
      </p>
      <ul className="rounded-xl border divide-y">
        {status.changes.map((c, i) => {
          const [tone, word] = KIND[c.kind] || KIND.changed
          return (
            <li key={c.ref || i} data-testid="pending-change" className="px-4 py-1">
              <div className="flex flex-wrap items-center gap-x-3 min-h-[52px]">
                <Chip tone={tone}>{word}</Chip>
                <span className="flex-1 basis-48 min-w-0 text-sm font-medium break-words">{changeName(c.label)}</span>
                {c.ref && (
                  <Btn kind="quiet" onClick={() => toggle(c.ref)} aria-expanded={shown.has(c.ref)} data-testid="show-changes">
                    {shown.has(c.ref) ? 'Hide changes' : 'Show changes'}
                  </Btn>
                )}
              </div>
              {c.ref && shown.has(c.ref) && (
                <div className="mb-3">
                  <Suspense fallback={<Reading>Reading what changed</Reading>}>
                    <BlockChanges change={c} liveUrl={liveUrl} stagingUrl={stagingUrl} openStaging={openStaging} />
                  </Suspense>
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/** One line of the Publish tab: an icon, words, and a button to its tab. */
function Line({ icon: Icon, tone, title, children, action, onAction, busy, testid }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2 min-h-[60px]" data-testid={testid}>
      <Icon className={cn('w-5 h-5 shrink-0', tone)} />
      <div className="flex-1 basis-56 min-w-0">
        <p className="text-sm font-semibold">{title}</p>
        {children && <p className="text-sm text-muted-foreground">{children}</p>}
      </div>
      {action && <Btn onClick={onAction} busy={busy}>{action}</Btn>}
    </div>
  )
}

/** What the check says, for the Publish tab: null when it couldn't run. */
function checkLine(check, { errors, warnings, accepted }, open) {
  const see = { action: 'See the check', onAction: open }
  if (check.isLoading) return { icon: Loader2, tone: 'text-muted-foreground animate-spin', title: 'Checking the website before it goes live' }
  if (check.isError) return { icon: AlertTriangle, tone: 'text-amber-700', title: 'The check before publishing didn\'t run', action: 'Try again', onAction: () => check.refetch(), busy: check.isFetching }
  if (!check.data?.checked) return null
  if (!errors && !warnings) return { icon: CheckCircle2, tone: 'text-emerald-700', title: 'Links work, and nothing looks like a test page', ...see }
  const things = warnings ? count(warnings, 'thing') + ' to look at' : ''
  if (!errors) return { icon: AlertTriangle, tone: 'text-amber-700', title: things, words: 'You can still publish.', ...see }
  return {
    icon: XCircle, tone: 'text-red-700', title: count(errors, 'problem') + ' to fix' + (things ? ', ' + things : ''),
    words: accepted ? 'You ticked Publish anyway.' : 'Publishing waits until you fix ' + (errors === 1 ? 'it' : 'them') + ', or tick Publish anyway in the check.', ...see,
  }
}

const TABS = [
  { key: 'publish', label: 'Publish' }, { key: 'changes', label: 'Changes' }, { key: 'check', label: 'Check' },
  { key: 'history', label: 'History' }, { key: 'links', label: 'Preview links' },
]
const WHEN = [{ value: 'now', label: 'Now' }, { value: 'later', label: 'At a set time' }]

/**
 * onGoTo(issue): a problem's page. onRestored: after an earlier version was
 * brought back or put live (the open part and its page builder start afresh,
 * so their undo history can't put the old blocks back).
 */
export default function PublishWindow({ site, dns, onClose, onGoTo, onRestored }) {
  const api = useApi()
  const qc = useQueryClient()
  const top = useRef(null)
  const [tab, setTab] = useState('publish')
  // History's Share a link: the Preview links tab with that version chosen.
  const [shareFrom, setShareFrom] = useState(null)
  // A preview link just made, shown once: held here so moving between tabs
  // doesn't lose it. Closing the window does, so it asks while the link
  // hasn't been copied or opened.
  const [madeLink, setMadeLink] = useState(null)
  const [linkUsed, setLinkUsed] = useState(false)
  const showTab = key => {
    setTab(key)
    if (top.current) top.current.parentElement.scrollTop = 0
  }
  const goTab = key => { setShareFrom(null); showTab(key) }

  // What waits is read afresh as the window opens: "nothing to publish" from
  // half a minute ago may no longer be true.
  const statusQuery = usePublishStatus()
  useEffect(() => { qc.invalidateQueries({ queryKey: ['publish-status'] }) }, [qc])
  const status = statusQuery.data
  const changes = waitingCount(status) || 0

  // The check before publishing (step S2), read when the window opens. Errors
  // need the Publish anyway tick; a refusal from the API (the site changed
  // since) reads it again and unticks.
  const check = usePublishCheck()
  const [accepted, setAccepted] = useState(false)
  const errors = check.data?.checked ? (check.data.errors?.length || 0) : 0
  const warnings = check.data?.checked ? (check.data.warnings?.length || 0) : 0
  const blocked = errors > 0 && !accepted
  function takeRefusal(err) {
    if (err?.body?.code === 'publish_check') {
      qc.invalidateQueries({ queryKey: ['publish-check'] })
      setAccepted(false)
    }
  }

  const { data: access } = usePreviewAccess()
  const preview = useOpenPreview(access)
  const unsaved = useUnsavedCheck()()

  const keepSite = row => {
    if (row?.id) qc.setQueryData(['tenant-site'], old => (old ? { ...old, scheduled_publish_at: row.scheduled_publish_at } : old))
    qc.invalidateQueries({ queryKey: ['tenant-site'] })
  }
  // -> { publish, identical }: the same content as the live copy adds no
  // History row (identical), and Last published stays as it was.
  const [doneAt, setDoneAt] = useState(0)
  const publishNow = useMutation({
    mutationFn: () => api.post('/website/tenant-site/publish', { accept_errors: accepted }),
    onSuccess: () => {
      setDoneAt(Date.now())
      // The last of them: a publish tidies the copies, and a version past
      // History's 10 goes once no link shows it.
      for (const key of ['tenant-site', 'publish-status', 'publish-check', 'publishes', 'publish-version', 'publish-changes', 'preview-links']) {
        qc.invalidateQueries({ queryKey: [key] })
      }
    },
    onError: takeRefusal,
  })
  const schedule = useMutation({
    mutationFn: at => api.post('/website/tenant-site/schedule-publish', { at: at.toISOString(), accept_errors: accepted }),
    onSuccess: keepSite,
    onError: takeRefusal,
  })
  const cancel = useMutation({
    mutationFn: () => api.delete('/website/tenant-site/schedule-publish'),
    onSuccess: keepSite,
  })
  const busy = publishNow.isPending || schedule.isPending || cancel.isPending

  // Now, or a day and a time: an hour from when the window opened to start from.
  const waitingFor = site.scheduled_publish_at || null
  const [when, setWhen] = useState('now')
  const [choice, setChoice] = useState(() => nextHour())
  const [today] = useState(() => dayAndTime(new Date()).date)
  const at = scheduleTime(choice)
  const refusal = when === 'later' ? scheduleRefusal(choice) : null
  const isSet = !!at && !!waitingFor && at.getTime() === new Date(waitingFor).getTime()
  const change = fn => { publishNow.reset(); schedule.reset(); cancel.reset(); fn() }

  const host = siteHost(site, dns)
  const liveUrl = host ? 'https://' + host : null
  // "Published" until something else waits: another save, in another window.
  const published = publishNow.isSuccess && !(changes > 0 && statusQuery.dataUpdatedAt > doneAt)
  const failed = publishNow.error || schedule.error || cancel.error
  const line = checkLine(check, { errors, warnings, accepted }, () => goTab('check'))
  const counts = { changes, check: errors + warnings }

  const stop = blocked || check.isLoading || busy
  const footer = tab === 'publish' ? (
    <>
      {failed && <div className="basis-full"><ErrorNote error={{ message: refusalText(failed) }} /></div>}
      {when === 'now' ? (
        <Btn key="now" kind={status?.in_sync ? 'plain' : 'main'} busy={publishNow.isPending} disabled={stop} data-testid="publish-now"
          onClick={() => { schedule.reset(); cancel.reset(); publishNow.mutate() }}>
          {publishNow.isPending ? 'Publishing' : 'Publish now'}
        </Btn>
      ) : (
        <Btn key="later" kind="main" busy={schedule.isPending} disabled={stop || !!refusal || isSet} data-testid="publish-later"
          onClick={() => { publishNow.reset(); cancel.reset(); schedule.mutate(at) }}>
          {refusal ? 'Publish at a set time' : isSet ? 'Set to publish ' + whenInWords(at) : 'Publish ' + whenInWords(at)}
        </Btn>
      )}
      <Btn onClick={onClose}>Close</Btn>
    </>
  ) : tab === 'changes' || tab === 'check' ? (
    <Btn kind={blocked ? 'plain' : 'main'} onClick={() => goTab('publish')} data-testid="publish-back">Back to Publish</Btn>
  ) : null

  return (
    <Modal title="Publish the website" wide onClose={onClose} dirty={!!madeLink && !linkUsed} testid="publish-window" footer={footer}>
      <div ref={top} className="sticky -top-4 z-10 bg-background -mx-1 px-1 -mt-4 pt-4 pb-1">
        <Tabs value={tab} onChange={goTab} label="Publish window"
          tabs={TABS.map(t => ({ key: t.key, label: <span data-testid={'publish-tab-' + t.key}>{t.label}</span>, count: counts[t.key] }))} />
      </div>
      {tab === 'history' ? (
        <Suspense fallback={<Reading>Reading History</Reading>}>
          <PublishHistory onRestored={onRestored} onShare={id => { setShareFrom(id); showTab('links') }} />
        </Suspense>
      ) : tab === 'links' ? (
        <Suspense fallback={<Reading>Reading the preview links</Reading>}>
          <PreviewLinks shareFrom={shareFrom} made={madeLink} onUsed={() => setLinkUsed(true)}
            onMade={link => { setMadeLink(link); setLinkUsed(false) }} />
        </Suspense>
      ) : tab === 'check' ? (
        <PublishCheck query={check} accepted={accepted} onAccept={setAccepted} onGoTo={onGoTo} />
      ) : !status ? (
        statusQuery.isError ? (
          <div className="space-y-2">
            <ErrorNote error={{ message: 'Couldn\'t compare what you saved with what guests see: ' + refusalText(statusQuery.error) }} />
            <Btn onClick={() => statusQuery.refetch()} busy={statusQuery.isFetching}>Try again</Btn>
          </div>
        ) : <Reading>Comparing what you saved with what guests see</Reading>
      ) : tab === 'changes' ? (
        <>
          <ErrorNote error={preview.error} />
          <PendingChanges status={status} liveUrl={liveUrl} stagingUrl={previewUrl(site, access)} openStaging={preview.open} />
        </>
      ) : (
        <>
          {unsaved && (
            <Note testid="publish-unsaved">
              What you changed on this page isn&apos;t saved yet, so it won&apos;t go live. Close this window, save it, then publish.
            </Note>
          )}
          {published && (publishNow.data?.identical ? (
            <Note tone="info" testid="publish-identical">Nothing new to publish: guests already had everything you have saved.</Note>
          ) : (
            <Note tone="done" testid="publish-done" className="flex flex-wrap items-center gap-x-3">
              <span className="flex-1 basis-48">{site.is_published ? 'Published. Guests see your changes now.' : 'Published. Guests see it once the website is switched on.'}</span>
              {site.is_published && liveUrl && (
                <a href={liveUrl} target="_blank" rel="noopener" className="font-semibold underline inline-flex items-center gap-1 min-h-[48px] touch-manipulation">
                  See the website <ExternalLink className="w-4 h-4" />
                </a>
              )}
            </Note>
          ))}
          {cancel.isSuccess && !waitingFor && <Note tone="info">It won&apos;t publish by itself any more.</Note>}
          {!site.is_published && !published && (
            <Note testid="publish-switched-off">The website is switched off, so guests can&apos;t open it even after you publish. Switch it on under Web address.</Note>
          )}

          <div className="rounded-xl border divide-y" data-testid="publish-summary">
            {status.never_published ? (
              <Line icon={AlertTriangle} tone="text-amber-700" title="Not published yet" testid="summary-changes">Guests find nothing at your web address until you publish.</Line>
            ) : status.in_sync ? (
              <Line icon={CheckCircle2} tone="text-emerald-700" title="Guests already see everything you have saved" testid="summary-changes" />
            ) : (
              <Line icon={FileText} tone="text-amber-700" title={count(changes, 'change') + ' guests don\'t see yet'} testid="summary-changes"
                action="See the changes" onAction={() => goTab('changes')} />
            )}
            {line && (
              <Line icon={line.icon} tone={line.tone} title={line.title} action={line.action} onAction={line.onAction} busy={line.busy}
                testid={blocked ? 'publish-blocked-note' : 'summary-check'}>{line.words}</Line>
            )}
          </div>

          {waitingFor && (
            <Note tone="info" testid="publish-scheduled" className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="flex-1 basis-56">
                <span className="font-semibold">Set to publish {whenInWords(waitingFor)}.</span> It publishes whatever is saved by then. Publishing now cancels it.
              </span>
              <Btn onClick={() => { publishNow.reset(); schedule.reset(); cancel.mutate() }} busy={cancel.isPending} disabled={busy} className="text-foreground">Don&apos;t publish then</Btn>
            </Note>
          )}

          <Field group label="When">
            <div className="flex flex-wrap items-center gap-3" data-testid="publish-schedule">
              <Segmented value={when} options={WHEN} onChange={v => change(() => setWhen(v))} label="When to publish" />
              {when === 'later' && (
                <>
                  <DateButton value={choice.date} min={today} label="The day to publish" onChange={date => change(() => setChoice(c => ({ ...c, date })))} />
                  <input id="publish-at" type="time" value={choice.time} aria-label="The time to publish" className={cn(inputCls, 'w-32')}
                    onChange={e => { const time = e.target.value; change(() => setChoice(c => ({ ...c, time }))) }} />
                </>
              )}
            </div>
          </Field>
          {refusal && <p className="text-sm text-red-700" role="alert">{refusal}</p>}

          {!status.never_published && (
            <p className="text-sm text-muted-foreground" data-testid="publish-last">
              Last time: {whenInWords(status.published_at)}. {publishedBy(status)}. Every publish is kept in History, where you can put an earlier one back.
            </p>
          )}
        </>
      )}
    </Modal>
  )
}
