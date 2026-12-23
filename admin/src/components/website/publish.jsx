// Publishing the website: the Publish button, the Publish window (what changes
// for guests, the check, a time, History, Preview links) and Staging
// (website S2 and S3, docs/WEBSITE_BUILDER.md).

import { useState, useEffect, useRef, lazy, Suspense } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  AlertTriangle, Eye, EyeOff, Check, X, ExternalLink, Loader2, Rocket, CalendarClock, History, Link2, Lock, Unlock,
  ArrowRight, GitCompare, ListChecks, CheckCircle2, XCircle,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useUnsavedCheck } from '@/components/website-builder/leaveGuard'
import { PublishCheck, usePublishCheck } from '@/components/website-builder/PublishCheck'
import { publishedBy } from '@/components/website-builder/publishWords'
import { CopyChip } from './domain'

// The Publish window's History tab (website S3 part 2) and Preview links tab
// (part 3), and a page's Show changes (part 3), each loaded only when opened.
const PublishHistory = lazy(() => import('@/components/website-builder/PublishHistory'))

const PreviewLinks = lazy(() => import('@/components/website-builder/PreviewLinks'))

const BlockChanges = lazy(() => import('@/components/website-builder/BlockChanges'))

// Local wall-clock "YYYY-MM-DDTHH:mm" for <input type="datetime-local">,
// defaulting to one hour from now.
function defaultScheduleValue() {
  const d = new Date(Date.now() + 3600_000)
  d.setSeconds(0, 0)
  const pad = n => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// ── Publish (modal) ───────────────────────────────────────────
//
// Opened from the Publish button at the top of the website menu
// (PublishButton; its Staging button beside it opens StagingModal: the
// staging address, Open staging and the password). Five tabs: Publish (a
// summary: how many changes, the check's problems and warnings, Publish now
// and Schedule), Changes (the change list with Show changes per page), Check
// (the check before publishing, Go to, the Publish anyway tick), History (the last 10 publishes: Preview, Share link, Copy to staging and
// Put live now: PublishHistory.jsx, website S3 part 2) and Preview links
// (links to share: PreviewLinks.jsx, part 3). Only Manage on Website sees the
// button, so View sees none of it. The Domain section keeps the address and
// the Site is live switch.

function publishedLabel(at) {
  return new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** "today", "yesterday", "5 days ago", or the date once it's over a month. */
function agoLabel(at) {
  const day = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x.getTime() }
  const days = Math.round((day(Date.now()) - day(at)) / 86_400_000)
  if (days <= 0) return 'today'
  if (days === 1) return 'yesterday'
  if (days <= 31) return days + ' days ago'
  return 'on ' + new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

/**
 * Whether the live site matches staging (GET /website/tenant-site/publish-status).
 * Refreshes shortly after any save in the app, every 30 s, and on focus.
 */
export function usePublishStatus() {
  const api = useApi()
  const qc = useQueryClient()
  const q = useQuery({
    queryKey: ['publish-status'],
    queryFn: () => api.get('/website/tenant-site/publish-status'),
    refetchInterval: 30_000,
    refetchOnWindowFocus: true,
  })
  useEffect(() => {
    let t
    const unsub = qc.getMutationCache().subscribe(e => {
      if (e?.type === 'updated' && e.action?.type === 'success') {
        clearTimeout(t)
        t = setTimeout(() => qc.invalidateQueries({ queryKey: ['publish-status'] }), 600)
      }
    })
    return () => { clearTimeout(t); unsub() }
  }, [qc])
  return q.data
}

/**
 * Whether staging asks for a password, and its address
 * (GET /website/tenant-site/staging-access). Never the password itself.
 */
function useStagingAccess() {
  const api = useApi()
  return useQuery({
    queryKey: ['staging-access'],
    queryFn: () => api.get('/website/tenant-site/staging-access'),
  }).data
}

/**
 * onClick for a Staging link: (e, path). With a password, opens a 10-minute
 * signed link from the API instead (POST /website/tenant-site/staging-link),
 * so staff go straight in, on `path` when given (Show changes' View staging:
 * the key works on any staging address, which drops it once the cookie is
 * set). The tab is opened during the click so it isn't blocked as a pop-up,
 * then sent to the link once it arrives.
 */
function useOpenStaging(access) {
  const api = useApi()
  return async (e, path) => {
    if (!access?.protected) return
    e.preventDefault()
    const w = window.open('', '_blank')
    try {
      const { url } = await api.post('/website/tenant-site/staging-link', {})
      let to = url
      if (path) {
        const u = new URL(url)
        u.pathname = path
        to = u.toString()
      }
      if (w) { w.opener = null; w.location.href = to }
      else window.open(to, '_blank', 'noopener')
    } catch {
      w?.close()
    }
  }
}

/** The staging password: add, change, remove (explicit Save, confirmed remove). */
function StagingPassword({ access }) {
  const api = useApi()
  const qc  = useQueryClient()
  const [mode, setMode] = useState(null)   // null | 'set' | 'remove'
  const [pw, setPw] = useState('')
  const [show, setShow] = useState(false)
  const [done, setDone] = useState(null)

  const save = useMutation({
    mutationFn: password => api.put('/website/tenant-site/staging-access', { password }),
    onSuccess: (data, password) => {
      qc.setQueryData(['staging-access'], data)
      setDone(password === null
        ? 'Password removed. Anyone with the staging link can see it again. Preview links keep working.'
        : 'Password saved. Anyone who was signed in to staging needs the new one. Preview links keep working.')
      setMode(null); setPw(''); setShow(false)
    },
  })
  const err = save.error
  const errText = !err ? null
    : err.status === 403 ? 'Only owners and admins can change the staging password.'
    : err.body?.issues?.password?.[0] || err.body?.error || err.message
  const tooShort = pw.length < 6 || !pw.trim()
  const open = m => { setMode(m); setDone(null); save.reset() }

  if (!access) return null
  return (
    <div className="border-t pt-4 space-y-3">
      <div className="flex items-start gap-2">
        {access.protected
          ? <Lock className="w-4 h-4 mt-0.5 shrink-0 text-emerald-700" />
          : <Unlock className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />}
        <div className="min-w-0">
          <p className="text-sm font-medium">
            {access.protected ? 'Password on' : 'No password'}
          </p>
          <p className="text-xs text-muted-foreground">
            {access.protected
              ? <>Visitors to staging are asked for it. Open staging here, and View staging in the publish window, open it without typing it.
                  {access.updated_at && <> Set {publishedLabel(access.updated_at)}{access.updated_by ? ` by ${access.updated_by}` : ''}.</>}</>
              : 'Optional. Without one, anyone who has the staging link can see your draft.'}
          </p>
        </div>
      </div>

      {done && <p className="text-xs text-emerald-700 inline-flex items-center gap-1.5"><Check className="w-3.5 h-3.5" /> {done}</p>}

      {mode === 'set' && (
        <form className="space-y-2" onSubmit={e => { e.preventDefault(); if (!tooShort) save.mutate(pw) }}>
          <label className="text-xs font-medium block" htmlFor="staging-pw">
            {access.protected ? 'New password' : 'Password'}
          </label>
          <div className="flex items-stretch gap-2">
            <input id="staging-pw" type={show ? 'text' : 'password'} value={pw} autoComplete="new-password"
              onChange={e => setPw(e.target.value)} maxLength={200}
              className="flex-1 min-w-0 min-h-[48px] border rounded-md px-3 text-sm touch-manipulation" />
            <button type="button" onClick={() => setShow(v => !v)}
              aria-label={show ? 'Hide password' : 'Show password'}
              className="shrink-0 w-12 min-h-[48px] inline-flex items-center justify-center border rounded-md hover:bg-accent touch-manipulation">
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <p className="text-[11px] text-muted-foreground">At least 6 characters. Share it with whoever needs to see the preview.</p>
          <div className="flex gap-2">
            <button type="submit" disabled={tooShort || save.isPending}
              className="flex-1 min-h-[48px] inline-flex items-center justify-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md disabled:opacity-50 touch-manipulation">
              {save.isPending && <Loader2 className="w-4 h-4 animate-spin" />} Save password
            </button>
            <button type="button" onClick={() => { setMode(null); setPw(''); save.reset() }}
              className="flex-1 min-h-[48px] text-sm border rounded-md hover:bg-accent touch-manipulation">
              Cancel
            </button>
          </div>
        </form>
      )}

      {mode === 'remove' && (
        <div className="border border-destructive/40 rounded-lg p-3 space-y-2">
          <p className="text-xs text-destructive">Remove the password? Anyone with the staging link will see your draft again.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => save.mutate(null)} disabled={save.isPending}
              className="flex-1 min-h-[48px] text-sm bg-destructive text-destructive-foreground rounded-lg disabled:opacity-50 touch-manipulation">
              {save.isPending ? 'Removing…' : 'Yes, remove'}
            </button>
            <button type="button" onClick={() => setMode(null)}
              className="flex-1 min-h-[48px] text-sm border rounded-lg hover:bg-accent touch-manipulation">
              Cancel
            </button>
          </div>
        </div>
      )}

      {mode === null && (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => open('set')}
            className="min-h-[48px] inline-flex items-center gap-1.5 border text-sm font-medium rounded-md px-3 hover:bg-accent touch-manipulation">
            <Lock className="w-3.5 h-3.5" /> {access.protected ? 'Change password' : 'Add a password'}
          </button>
          {access.protected && (
            <button type="button" onClick={() => open('remove')}
              className="min-h-[48px] inline-flex items-center gap-1.5 border border-destructive/40 text-destructive text-sm rounded-md px-3 hover:bg-destructive/5 touch-manipulation">
              <Unlock className="w-3.5 h-3.5" /> Remove password
            </button>
          )}
        </div>
      )}

      {errText && <p className="text-xs text-destructive">{errText}</p>}

      <p className="text-[11px] text-muted-foreground" data-testid="staging-password-previews">
        Preview links (a tab of the publish window) don&apos;t use this password: adding, changing or removing it leaves them
        working. Stop a preview link on its own in Preview links.
      </p>
    </div>
  )
}

// Manage on Website only: Website doesn't draw it for View. onStaging opens
// the Staging window (the address, Open staging and the password).
export function PublishButton({ tenantSite, onClick, onStaging }) {
  // When it was last published comes from the live History row
  // (publish-status), never from tenant_site (migration 340).
  const ts = tenantSite || {}
  const st = usePublishStatus()
  const access = useStagingAccess()
  const count = st && !st.never_published && !st.in_sync ? st.changes.length : 0
  const when = st?.published_at ? agoLabel(st.published_at) : null
  let line = null, tone
  if (!st) { line = null }
  else if (st.never_published) { line = 'Not published yet'; tone = 'text-amber-600' }
  else if (st.in_sync) { line = <><Check className="w-3 h-3 inline -mt-0.5" /> Live matches staging · published {when}</>; tone = 'text-emerald-700' }
  // Counts the parts of the site that differ from the live site (each page,
  // pop-up, location or setting once), not edits: saving a page already
  // counted again leaves the number as it was.
  else { line = `${count} part${count === 1 ? '' : 's'} of your site not live yet · last published ${when}`; tone = 'text-amber-700' }
  return (
    <div className="px-2 mb-3">
      <div className="flex gap-2">
        <button type="button" onClick={onClick}
          aria-label={count ? `Publish (${count} part${count === 1 ? '' : 's'} of your site not live yet)` : 'Publish'}
          className="relative flex-1 min-w-0 min-h-[48px] inline-flex items-center justify-center gap-2 rounded-lg bg-primary text-primary-foreground text-sm font-semibold shadow-sm hover:opacity-90 touch-manipulation">
          <Rocket className="w-4 h-4" /> Publish
          {count > 0 && (
            <span className="absolute -top-2 -right-2 min-w-[22px] h-[22px] px-1.5 rounded-full bg-amber-500 text-white text-[11px] font-bold leading-[22px] text-center shadow ring-2 ring-background">
              {count > 99 ? '99+' : count}
            </span>
          )}
        </button>
        <button type="button" onClick={onStaging} data-testid="staging-button"
          title={access?.protected ? 'Staging: its address and password (password on)' : 'Staging: its address and password'}
          aria-label="Staging: its address and password"
          className="relative shrink-0 w-12 min-h-[48px] inline-flex flex-col items-center justify-center gap-0.5 rounded-lg border bg-background text-foreground hover:bg-accent touch-manipulation">
          <Eye className="w-4 h-4" />
          <span className="text-[10px] leading-none font-medium">Staging</span>
          {access?.protected && <Lock className="absolute top-1 right-1 w-2.5 h-2.5 text-muted-foreground" />}
        </button>
      </div>
      {line && (
        <button type="button" onClick={onClick}
          className={cn('mt-1 w-full px-1 text-[11px] leading-tight text-center hover:underline touch-manipulation', tone)}>
          {line}
        </button>
      )}
      {ts.scheduled_publish_at && (
        <p className="px-1 text-[11px] leading-tight text-center text-muted-foreground">
          Scheduled {publishedLabel(ts.scheduled_publish_at)}
        </p>
      )}
    </div>
  )
}

/**
 * What publishing would change, for the Publish window's Changes tab. A
 * changed page (the home page, a page or pop-up, a location page: a change
 * with a ref) has Show changes: its blocks added, removed, changed and
 * moved, with View live and View staging (BlockChanges.jsx, loaded when
 * first opened; website S3 part 3, decision 13). Moved pages ("moved to",
 * "now at") and Page order come in the list from the API (nested pages).
 */
function PendingChanges({ status, liveUrl, stagingUrl, access, openStaging }) {
  const [shown, setShown] = useState(() => new Set())
  const toggle = ref => setShown(prev => {
    const next = new Set(prev)
    if (next.has(ref)) next.delete(ref); else next.add(ref)
    return next
  })
  if (!status) {
    return <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Comparing staging with the live site…</p>
  }
  if (status.never_published) {
    return (
      <p className="text-sm text-amber-700 inline-flex items-start gap-1.5" data-testid="changes-never">
        <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> Not published yet: the first publish puts everything on staging live.
      </p>
    )
  }
  if (status.in_sync) {
    return (
      <p className="text-sm text-emerald-700 inline-flex items-center gap-1.5" data-testid="changes-none">
        <Check className="w-4 h-4" /> Your live site already matches staging. Nothing to publish.
      </p>
    )
  }
  return (
    <div className="space-y-2" data-testid="pending-changes">
      <p className="text-sm font-semibold">
        {status.changes.length} part{status.changes.length === 1 ? ' of your site differs' : 's of your site differ'} on staging from the live site
      </p>
      <p className="text-xs text-muted-foreground">Each page, pop-up, location or setting counts once, however many edits it has. A new page still marked Draft isn&apos;t counted.</p>
      <ul className="rounded-md border divide-y">
        {status.changes.map((c, i) => (
          <li key={c.ref || i} data-testid="pending-change" className="px-3">
            <div className="flex items-center gap-2 min-h-[48px]">
              <span className={cn('w-2 h-2 rounded-full shrink-0',
                c.kind === 'added' ? 'bg-emerald-600' : c.kind === 'removed' ? 'bg-red-600' : 'bg-amber-600')}
                aria-label={c.kind === 'added' ? 'Added' : c.kind === 'removed' ? 'Removed' : 'Changed'} />
              <span className="flex-1 min-w-0 text-sm">{c.label}</span>
              {c.ref && (
                <button type="button" onClick={() => toggle(c.ref)} aria-expanded={shown.has(c.ref)}
                  data-testid="show-changes"
                  className="shrink-0 min-h-[48px] px-2 text-sm text-primary underline underline-offset-2 touch-manipulation">
                  {shown.has(c.ref) ? 'Hide changes' : 'Show changes'}
                </button>
              )}
            </div>
            {c.ref && shown.has(c.ref) && (
              <div className="ml-4 mb-2 text-xs">
                <Suspense fallback={<p className="text-xs inline-flex items-center gap-1.5"><Loader2 className="w-3.5 h-3.5 animate-spin" /> Loading…</p>}>
                  <BlockChanges change={c} liveUrl={liveUrl} stagingUrl={stagingUrl}
                    stagingProtected={!!access?.protected} openStaging={openStaging} />
                </Suspense>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * The frame both windows share: a scrollable panel (85vh) with a sticky
 * header (title, Close, optional tabs), closed by Escape or a tap outside.
 * bodyRef: the scrolling panel, so a tab change can go back to its top.
 */
function SiteWindow({ title, icon: Icon, onClose, tabs, bodyRef, testId, children }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}
      role="dialog" aria-modal="true" aria-label={title} data-testid={testId}>
      <div ref={bodyRef} className="bg-background sm:rounded-xl shadow-2xl w-full sm:max-w-2xl max-h-[85vh] overflow-y-auto"
        onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-background border-b">
          <div className="px-5 h-14 flex items-center justify-between">
            <h2 className="font-semibold text-sm inline-flex items-center gap-2">
              <Icon className="w-4 h-4 text-primary" /> {title}
            </h2>
            <button type="button" onClick={onClose} aria-label="Close"
              className="w-12 h-12 -mr-2 inline-flex items-center justify-center rounded-lg hover:bg-accent touch-manipulation">
              <X className="w-4 h-4" />
            </button>
          </div>
          {tabs}
        </div>
        <div className="p-4 space-y-4">{children}</div>
      </div>
    </div>
  )
}

function stagingUrlOf(tenantSite, access) {
  return tenantSite?.subdomain_slug
    ? (access?.url || `https://staging-${tenantSite.subdomain_slug}.macaroonie.com`)
    : null
}

/**
 * The Staging window, from the Staging button beside Publish: the staging
 * address (copy), Open staging (through the signed link when a password is
 * on), what staging is, and the password (StagingPassword). Manage on
 * Website only, as the button.
 */
export function StagingModal({ tenantSite, onClose }) {
  const access = useStagingAccess()
  const openStaging = useOpenStaging(access)
  const stagingUrl = stagingUrlOf(tenantSite, access)
  return (
    <SiteWindow title="Staging" icon={Eye} onClose={onClose} testId="staging-window">
      <p className="text-sm text-muted-foreground">
        Every edit shows on staging straight away: a private preview of your draft. Nothing reaches your live
        site until you publish.
      </p>
      {stagingUrl ? (
        <div className="space-y-4">
          <div className="space-y-2" data-testid="staging-address">
            <p className="text-xs font-medium">Staging address</p>
            <div className="flex flex-wrap items-stretch gap-2">
              <CopyChip value={stagingUrl} className="min-h-[48px] flex-1 min-w-0 px-3" />
              <a href={stagingUrl} target="_blank" rel="noopener" onClick={openStaging} data-testid="staging-open"
                className="shrink-0 min-h-[48px] inline-flex items-center justify-center gap-1.5 rounded-md bg-primary text-primary-foreground text-sm font-medium px-4 hover:opacity-90 touch-manipulation">
                Open staging <ExternalLink className="w-4 h-4" />
              </a>
            </div>
            <p className="text-xs text-muted-foreground">
              Always shows your current draft. Marked <code className="text-[10px]">noindex</code> so it never appears in
              search results, and never uses your custom domain.
              {access?.protected && ' People you send this link to need the staging password.'}
            </p>
          </div>
          <StagingPassword access={access} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Set a subdomain in Domain to get a staging preview link.</p>
      )}
    </SiteWindow>
  )
}

function CountBadge({ n, tone }) {
  if (!n) return null
  return (
    <span className={cn('min-w-[20px] h-5 px-1.5 rounded-full text-[11px] font-bold leading-5 text-center text-white',
      tone === 'error' ? 'bg-red-600' : 'bg-amber-500')}>
      {n > 99 ? '99+' : n}
    </span>
  )
}

/** One line of the Publish tab's summary: an icon, words, and a button to its tab. */
function SummaryRow({ icon: Icon, tone, children, action, onAction, testId }) {
  return (
    <div className="flex items-center gap-3 px-3 min-h-[56px]" data-testid={testId}>
      <Icon className={cn('w-5 h-5 shrink-0', tone)} />
      <div className="flex-1 min-w-0 text-sm py-2">{children}</div>
      {action && (
        <button type="button" onClick={onAction}
          className="shrink-0 min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1 hover:bg-accent touch-manipulation">
          {action} <ArrowRight className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  )
}

// Manage on Website only, as the button. onRestored: after Copy to staging
// or Put live now (Website starts the open section and its page builder
// afresh, so its undo history can't put the old blocks back).
export function PublishModal({ tenantSite, onClose, onGoTo, onRestored }) {
  const api = useApi()
  const qc  = useQueryClient()
  const bodyRef = useRef(null)
  const [tab, setTab] = useState('publish')
  // History's Share link: the Preview links tab with that version chosen.
  const [shareFrom, setShareFrom] = useState(null)
  // A preview link just made, shown once: held here so moving between tabs
  // doesn't lose it (closing the window does).
  const [madeLink, setMadeLink] = useState(null)
  const showTab = key => {
    setTab(key)
    if (bodyRef.current) bodyRef.current.scrollTop = 0
  }
  const goTab = key => { setShareFrom(null); showTab(key) }
  const [scheduleAt, setScheduleAt] = useState(defaultScheduleValue())
  // The check before publishing (step S2), fetched when the window opens so
  // the summary and the Check tab's count are there at once. Errors need the
  // Publish anyway tick (on the Check tab, held here so it stays across
  // tabs); a refusal from the API (the site changed since) shows its check.
  const check = usePublishCheck()
  const [accepted, setAccepted] = useState(false)
  const errorCount = check.data?.checked ? (check.data.errors?.length || 0) : 0
  const warningCount = check.data?.checked ? (check.data.warnings?.length || 0) : 0
  const blocked = errorCount > 0 && !accepted
  function takeRefusal(err) {
    // Something changed since the window opened: the check again, untick.
    if (err?.body?.code === 'publish_check') {
      qc.invalidateQueries({ queryKey: ['publish-check'] })
      setAccepted(false)
    }
  }

  const status = usePublishStatus()
  const access = useStagingAccess()
  const openStaging = useOpenStaging(access)
  // Changes in the page builder (or a page's details) not saved yet aren't
  // published: say so when the modal opens.
  const unsavedNow = useUnsavedCheck()()
  // -> { publish, identical }: the same content as the live copy adds no
  // History row (identical), and Last published stays as it was.
  const publishNow = useMutation({
    mutationFn: () => api.post('/website/tenant-site/publish', { accept_errors: accepted }),
    onSuccess:  () => {
      qc.invalidateQueries({ queryKey: ['tenant-site'] })
      qc.invalidateQueries({ queryKey: ['publish-status'] })
      qc.invalidateQueries({ queryKey: ['publish-check'] })
      qc.invalidateQueries({ queryKey: ['publishes'] })
      qc.invalidateQueries({ queryKey: ['publish-version'] })
      qc.invalidateQueries({ queryKey: ['publish-changes'] })
      // A publish tidies the copies: a version past History's 10 goes once no link shows it.
      qc.invalidateQueries({ queryKey: ['preview-links'] })
    },
    onError: takeRefusal,
  })

  const schedulePublish = useMutation({
    mutationFn: () => api.post('/website/tenant-site/schedule-publish', {
      at: new Date(scheduleAt).toISOString(),
      accept_errors: accepted,
    }),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
    onError: takeRefusal,
  })

  const cancelSchedule = useMutation({
    mutationFn: () => api.delete('/website/tenant-site/schedule-publish'),
    onSuccess:  () => qc.invalidateQueries({ queryKey: ['tenant-site'] }),
  })

  const liveUrl = tenantSite.custom_domain && tenantSite.custom_domain_verified
    ? `https://${tenantSite.custom_domain}`
    : tenantSite.subdomain_slug ? `https://${tenantSite.subdomain_slug}.macaroonie.com` : null
  const stagingUrl = stagingUrlOf(tenantSite, access)
  const hasPendingSchedule = !!tenantSite.scheduled_publish_at
  const changeCount = status && !status.never_published && !status.in_sync ? status.changes.length : 0
  const tabs = [
    ['publish', 'Publish', Rocket],
    ['changes', 'Changes', GitCompare, <CountBadge key="n" n={changeCount} />],
    ['check', 'Check', ListChecks, <span key="n" className="inline-flex gap-1"><CountBadge n={errorCount} tone="error" /><CountBadge n={warningCount} /></span>],
    ['history', 'History', History],
    ['links', 'Preview links', Link2],
  ]
  const title = 'Publish your website'
  const tabBar = (
    <div className="px-3 flex gap-1 overflow-x-auto" role="tablist" aria-label="Publish window">
      {tabs.map(([key, label, Icon, badge]) => (
        <button key={key} type="button" role="tab" aria-selected={tab === key} data-testid={'publish-tab-' + key}
          onClick={() => goTab(key)}
          className={cn('shrink-0 min-h-[48px] px-3 inline-flex items-center gap-1.5 text-sm font-medium border-b-2 -mb-px whitespace-nowrap touch-manipulation',
            tab === key ? 'border-primary text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>
          <Icon className="w-4 h-4" /> {label} {badge}
        </button>
      ))}
    </div>
  )

  // The summary's check line.
  let checkLine
  if (check.isLoading) checkLine = { icon: Loader2, tone: 'text-muted-foreground animate-spin', words: 'Checking your site before publishing…' }
  else if (check.isError) checkLine = { icon: AlertTriangle, tone: 'text-amber-600', words: "The check before publishing didn't run.", action: 'Try again', onAction: () => check.refetch() }
  else if (!check.data?.checked) checkLine = null
  else if (!errorCount && !warningCount) checkLine = { icon: CheckCircle2, tone: 'text-emerald-600', words: 'No problems found: links work, and nothing looks like a test page.', action: 'See check', onAction: () => goTab('check') }
  else {
    const parts = []
    if (errorCount) parts.push(`${errorCount} problem${errorCount === 1 ? '' : 's'} to fix`)
    if (warningCount) parts.push(`${warningCount} warning${warningCount === 1 ? '' : 's'} to look at`)
    checkLine = {
      icon: errorCount ? XCircle : AlertTriangle,
      tone: errorCount ? 'text-red-600' : 'text-amber-600',
      words: <><span className="font-semibold">Check: {parts.join(', ')}</span>
        {errorCount > 0 && accepted && <span className="block text-xs text-muted-foreground">You ticked Publish anyway in Check.</span>}
        {!errorCount && <span className="block text-xs text-muted-foreground">Publishing still works.</span>}</>,
      action: 'See check', onAction: () => goTab('check'),
    }
  }

  return (
    <SiteWindow title={title} icon={Rocket} onClose={onClose} tabs={tabBar} bodyRef={bodyRef} testId="publish-window">
      {tab === 'history' ? (
        <Suspense fallback={
          <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading History…</p>
        }>
          <PublishHistory onRestored={onRestored}
            onShare={id => { setShareFrom(id); showTab('links') }} />
        </Suspense>
      ) : tab === 'links' ? (
        <Suspense fallback={
          <p className="text-sm text-muted-foreground inline-flex items-center gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Loading preview links…</p>
        }>
          <PreviewLinks shareFrom={shareFrom} made={madeLink} onMade={setMadeLink} />
        </Suspense>
      ) : tab === 'changes' ? (
        <PendingChanges status={status} liveUrl={liveUrl} stagingUrl={stagingUrl} access={access} openStaging={openStaging} />
      ) : tab === 'check' ? (
        <PublishCheck query={check} accepted={accepted} onAccept={setAccepted}
          onGoTo={onGoTo ? (issue) => onGoTo(issue) : undefined} />
      ) : (<>
        {unsavedNow && (
          <p data-testid="publish-unsaved" className="text-sm bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2">
            Your changes on this page aren&apos;t saved yet, so they won&apos;t be published. Close this, save them,
            then publish.
          </p>
        )}
        {publishNow.isSuccess && (publishNow.data?.identical ? (
          <p className="text-sm bg-muted border rounded-lg px-3 py-2 inline-flex items-center gap-1.5 w-full" data-testid="publish-identical">
            <Check className="w-4 h-4 shrink-0" /> Nothing new: your live site already matched staging, so nothing was published.
          </p>
        ) : (
          <div className="text-sm bg-emerald-50 border border-emerald-200 text-emerald-900 rounded-lg px-3 py-2 flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5"><Check className="w-4 h-4" /> Published. Your edits are live.</span>
            {liveUrl && <a href={liveUrl} target="_blank" rel="noopener" className="text-sm underline inline-flex items-center gap-1 min-h-[48px] touch-manipulation">View site <ExternalLink className="w-3 h-3" /></a>}
          </div>
        ))}
        {publishNow.isError && (
          <p className="text-sm text-destructive">{publishNow.error?.body?.error || publishNow.error?.message || 'Could not publish'}</p>
        )}
        {!tenantSite.is_published && (
          <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-lg px-3 py-2 flex items-start gap-1.5">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
            The site is switched off (Domain, Site is live), so visitors see a 404 page even after you publish.
          </div>
        )}

        <div className="rounded-lg border divide-y" data-testid="publish-summary">
          {!status ? (
            <SummaryRow icon={Loader2} tone="text-muted-foreground animate-spin">Comparing staging with the live site…</SummaryRow>
          ) : status.never_published ? (
            <SummaryRow icon={AlertTriangle} tone="text-amber-600" testId="summary-changes">
              <span className="font-semibold">Not published yet.</span>
              <span className="block text-xs text-muted-foreground">Your live address shows a 404 page until you publish.</span>
            </SummaryRow>
          ) : status.in_sync ? (
            <SummaryRow icon={Check} tone="text-emerald-600" testId="summary-changes">
              Your live site already matches staging. Nothing to publish.
            </SummaryRow>
          ) : (
            <SummaryRow icon={GitCompare} tone="text-amber-600" testId="summary-changes"
              action="See changes" onAction={() => goTab('changes')}>
              <span className="font-semibold">You have {changeCount} change{changeCount === 1 ? '' : 's'} to publish</span>
              <span className="block text-xs text-muted-foreground">
                {changeCount === 1 ? 'One part of your site differs' : `${changeCount} parts of your site differ`} on staging from the live site.
              </span>
            </SummaryRow>
          )}
          {checkLine && (
            <SummaryRow icon={checkLine.icon} tone={checkLine.tone} testId="summary-check"
              action={checkLine.action} onAction={checkLine.onAction}>
              {checkLine.words}
            </SummaryRow>
          )}
          {status && !status.never_published && (
            <div className="px-3 py-1 text-xs text-muted-foreground" data-testid="publish-last">
              Last published {publishedLabel(status.published_at)} · {publishedBy(status)}.{' '}
              <button type="button" onClick={() => goTab('history')} className="underline min-h-[48px] touch-manipulation">See History</button>
            </div>
          )}
        </div>

        {blocked && (
          <div className="flex items-center gap-3 rounded-lg border border-red-200 bg-red-50 text-red-950 px-3 py-2" data-testid="publish-blocked-note">
            <XCircle className="w-4 h-4 shrink-0 text-red-600" />
            <p className="flex-1 text-sm">
              Publishing waits until you fix {errorCount === 1 ? 'the problem' : `the ${errorCount} problems`}, or tick Publish anyway in Check.
            </p>
            <button type="button" onClick={() => goTab('check')}
              className="shrink-0 min-h-[48px] px-3 rounded-md border bg-background text-sm font-medium inline-flex items-center gap-1 hover:bg-accent touch-manipulation">
              Go to Check <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {hasPendingSchedule && (
          <div className="flex items-center justify-between gap-3 text-sm bg-primary/5 border border-primary/20 rounded-md px-3" data-testid="publish-scheduled">
            <span className="inline-flex items-center gap-1.5 text-foreground">
              <CalendarClock className="w-4 h-4" />
              Scheduled for {publishedLabel(tenantSite.scheduled_publish_at)}
            </span>
            <button type="button" onClick={() => cancelSchedule.mutate()} disabled={cancelSchedule.isPending}
              className="text-muted-foreground hover:text-foreground underline disabled:opacity-50 min-h-[48px] px-2 touch-manipulation">
              Cancel
            </button>
          </div>
        )}

        <button
          type="button"
          onClick={() => publishNow.mutate()}
          disabled={publishNow.isPending || blocked || check.isLoading}
          title={blocked ? 'Fix the problems in Check, or tick Publish anyway there' : undefined}
          data-testid="publish-now"
          className="w-full min-h-[48px] inline-flex items-center justify-center gap-1.5 bg-primary text-primary-foreground text-sm font-medium rounded-md px-3 py-2 disabled:opacity-50 touch-manipulation"
        >
          {publishNow.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />}
          {publishNow.isPending ? 'Publishing…' : 'Publish now'}
        </button>

        <div className="border rounded-lg p-3 space-y-2" data-testid="publish-schedule">
          <label htmlFor="publish-at" className="text-xs font-medium block">Or schedule the publish for later</label>
          <div className="flex items-stretch gap-2">
            <input
              id="publish-at"
              type="datetime-local"
              value={scheduleAt}
              onChange={e => setScheduleAt(e.target.value)}
              className="flex-1 min-w-0 min-h-[48px] border rounded-md px-3 text-sm touch-manipulation"
            />
            <button
              type="button"
              onClick={() => schedulePublish.mutate()}
              disabled={schedulePublish.isPending || !scheduleAt || blocked || check.isLoading}
              title={blocked ? 'Fix the problems in Check, or tick Publish anyway there' : undefined}
              className="shrink-0 min-h-[48px] inline-flex items-center gap-1.5 border text-sm font-medium rounded-md px-4 disabled:opacity-50 touch-manipulation hover:bg-accent"
            >
              {schedulePublish.isPending ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarClock className="w-4 h-4" />}
              {hasPendingSchedule ? 'Reschedule' : 'Schedule'}
            </button>
          </div>
          {schedulePublish.isError && (
            <p className="text-sm text-destructive">{schedulePublish.error?.body?.error || schedulePublish.error?.message || 'Could not schedule'}</p>
          )}
        </div>

        <p className="text-xs text-muted-foreground border-t pt-3">
          Each publish is kept in History, where you can put an earlier version back or throw away
          staging&apos;s unpublished changes (Copy to staging on the Live version). To show someone what would go
          live before you publish, make a link in Preview links.
        </p>
      </>)}
    </SiteWindow>
  )
}
