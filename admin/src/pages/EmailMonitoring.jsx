// src/pages/EmailMonitoring.jsx (emails)
//
// Emails sent (/email-monitoring): did they arrive, and which didn't and why.
//   Didn't arrive   what failed in the days picked, once for each email,
//                   with why in words (sentWords.js) and what the service said
//   Every email     the log, newest first, a page at a time (Show more asks
//                   for the rows before the last one shown)
//   What SendGrid says, Addresses that get nothing   a venue with its own
//                   SendGrid key: its account's figures and blocked addresses
//
// One venue (the bar's) or every venue. A venue's log and totals are its own
// emails: a row's venue is its booking's, else its online order's (GET
// /api/email-monitoring/log). Every venue is the whole group, test emails
// included, with no SendGrid part: SendGrid is asked only with a venue's own
// key, never the platform's, and its figures and lists are that key's whole
// SendGrid account (a key shared by several venues shows the same at each).
//
// Guest emails View reads; only an owner with Manage unblocks an address.

import { useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, Loader2, RefreshCw, Send } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'
import { Btn, Chip, ConfirmDelete, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Pick, Section, Segmented, ViewOnly } from '@/components/kit'
import { SentRows, whenWords } from '@/components/emails/SentRows'
import { BLOCKED, PROVIDER_NAMES, failures, pct, sentSentence, theySaid, typeWords, whyFailed } from '@/components/emails/sentWords'

// Rows of the log asked for at a time (Show more asks for the next).
const LOG_PAGE = 100
const DAYS = [7, 30, 90].map(n => ({ value: n, label: 'Last ' + n + ' days' }))

// While the page is about one venue the bar offers the choice; for every venue it says so.
function FollowsVenue({ venues }) {
  usePageVenue(venues)
  return null
}

function EmailMonitoring() {
  const api = useApi()
  const qc = useQueryClient()
  const office = useOfficeVenue()
  const perm = usePermission('email_templates')
  const [params] = useSearchParams()
  const [every, setEvery] = useState(params.get('venue') === 'every')   // the Emails page counts the whole group's failures
  const [days, setDays] = useState(30)

  const { data: venues = [], isFetched: venuesFetched, error: venuesError } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const venue = every ? null : venues.find(v => v.id === office?.venueId) || venues[0] || null
  const venueId = venue?.id || ''
  // Wait for the venues before the first venue is known, so the group's
  // figures aren't asked for on the way.
  const ready = every || venuesFetched
  const venueQs = venueId ? `venue_id=${venueId}&` : ''
  // Unblocking an address: owner with Emails manage (the API's rule).
  const canUnblock = perm.canManage && perm.isOwner

  const { data: summary, error, isLoading, isFetching, refetch } = useQuery({
    queryKey: ['email-monitoring', 'summary', venueId, days],
    queryFn: () => api.get(`/email-monitoring/summary?${venueQs}days=${days}`),
    enabled: ready,
    staleTime: 30_000,
  })
  const logQuery = useInfiniteQuery({
    queryKey: ['email-monitoring', 'log', venueId],
    queryFn: ({ pageParam }) => api.get(`/email-monitoring/log?${venueQs}limit=${LOG_PAGE}` + (pageParam ? `&before=${pageParam}` : '')),
    initialPageParam: null,
    // A full page may have more behind it: the next starts after its last row.
    getNextPageParam: last => (last.length === LOG_PAGE ? last[last.length - 1].id : undefined),
    enabled: ready,
    staleTime: 30_000,
  })
  const log = useMemo(() => logQuery.data?.pages.flat() ?? [], [logQuery.data])
  const since = useMemo(() => Date.now() - days * 24 * 60 * 60 * 1000, [days, logQuery.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const bad = useMemo(() => failures(log, since), [log, since])

  const local = summary?.local || {}
  // The rows read so far may not reach back as far as the days picked.
  const badRows = (local.failed ?? 0) + (local.bounced ?? 0)
  const seen = bad.reduce((n, b) => n + b.tries, 0)
  const further = badRows > seen && logQuery.hasNextPage

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {!every && <FollowsVenue venues={venues} />}
      <PageHeader title="Emails sent" says={summary ? sentSentence({ local, days, venue: venue?.name }) : ' '}>
        <ViewOnly perm={perm} />
        {venues.length > 0 && (
          <Segmented value={every ? 'every' : 'one'} onChange={v => setEvery(v === 'every')} label="Venue" testid="em-venue"
            options={[{ value: 'one', label: <span className="truncate max-w-[12rem]">{venue?.name || office?.venue?.name || venues[0].name}</span> }, { value: 'every', label: 'Every venue' }]} />
        )}
        <Pick value={days} label="Days" onChange={v => setDays(Number(v))} options={DAYS} data-testid="em-days" />
        <IconBtn icon={RefreshCw} label="Look again" onClick={() => { refetch(); logQuery.refetch() }}
          className={cn('border', (isFetching || (logQuery.isFetching && !logQuery.isFetchingNextPage)) && '[&>svg]:animate-spin')} />
      </PageHeader>

      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <ErrorNote error={venuesError || error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}

          {summary && <Figures local={local} />}

          {summary && (bad.length > 0 || badRows > 0) && (
            <Section title="Didn't arrive" testid="email-failed" bodyClass="p-2 space-y-2">
              {bad.length > 0 && (
                <ul className="divide-y rounded-lg border bg-background">
                  {bad.map(b => <Failed key={b.row.id} b={b} everyVenue={every} />)}
                </ul>
              )}
              {further && (
                <div className="flex flex-wrap items-center gap-3 px-2 py-1">
                  <span className="text-sm flex-1 min-w-[14rem]">{bad.length ? 'There are more, further back.' : 'They are further back than the emails read so far.'}</span>
                  <Btn busy={logQuery.isFetchingNextPage} onClick={() => logQuery.fetchNextPage()} data-testid="email-failed-more">Look further back</Btn>
                </div>
              )}
            </Section>
          )}

          <Section title="Every email" testid="email-log" bodyClass="p-2 space-y-2"
            hint={every ? 'The whole group, test emails included. Newest first.' : "This venue's bookings and online orders, newest first. Test emails are under Every venue."}
            actions={<span className="text-sm text-muted-foreground tabular-nums" data-testid="email-log-count">{log.length ? log.length + ' shown' : ''}</span>}>
            <ErrorNote error={logQuery.error} />
            {logQuery.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground m-2" aria-label="Loading" />}
            {logQuery.isSuccess && !log.length && <EmptyPage icon={Send} title="Nothing sent yet" text="Emails show here as they go out: a booking confirmed, an order ready." />}
            {log.length > 0 && <SentRows rows={log} everyVenue={every} />}
            {logQuery.hasNextPage && <Btn busy={logQuery.isFetchingNextPage} onClick={() => logQuery.fetchNextPage()} data-testid="email-log-more" className="w-full">Show more</Btn>}
          </Section>

          {summary && venue && <FromSendGrid summary={summary} venue={venue} canUnblock={canUnblock} qc={qc} />}
          {summary && every && (
            <p className="text-sm text-muted-foreground">Whether guests opened them, and the addresses a service has blocked, are kept for each venue. Pick one above to see them.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function Figure({ label, value, about, tone, testid }) {
  return (
    <div className="rounded-xl bg-muted px-4 py-3 min-w-0" data-testid={testid}>
      <p className={cn('text-[1.75rem] leading-tight font-extrabold tabular-nums', tone)}>{value}</p>
      <p className="text-sm font-semibold">{label}</p>
      {about && <p className="text-xs text-muted-foreground">{about}</p>}
    </div>
  )
}

/** The log's own counts for the days picked. */
function Figures({ local }) {
  const failed = local.failed ?? 0, bounced = local.bounced ?? 0
  const rest = [
    bounced > 0 && { key: 'bounced', label: 'Bounced', value: bounced, tone: 'text-red-700', about: 'The mailbox sent them back' },
    (local.queued ?? 0) > 0 && { key: 'queued', label: 'Waiting', value: local.queued, about: 'Not gone yet' },
    (local.skipped ?? 0) > 0 && { key: 'skipped', label: 'Not sent', value: local.skipped, about: 'No longer needed: the booking had started' },
  ].filter(Boolean)
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="email-figures">
      <Figure label="Sent" value={(local.sent ?? 0) + (local.retry ?? 0)} testid="email-sent" />
      <Figure label="Failed" value={failed} tone={failed > 0 ? 'text-red-700' : undefined} about={failed > 0 ? 'Every try counts' : undefined} testid="email-failed-count" />
      {rest.map(({ key, ...r }) => <Figure key={key} {...r} />)}
    </div>
  )
}

function Failed({ b, everyVenue }) {
  const { row, tries, sentAfter } = b
  const said = theySaid(row)
  return (
    <li className="px-4 py-3 space-y-1" data-testid="email-failed-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-base font-semibold flex-1 min-w-[14rem]">{typeWords(row.template_type)} to <span className="break-all">{row.guest_name ? row.guest_name + ', ' + row.recipient : row.recipient}</span></span>
        {sentAfter ? <Chip tone="done">Sent on a later try</Chip> : <Chip tone="late">{row.status === 'bounced' ? 'Bounced' : 'Failed'}</Chip>}
        <span className="text-sm text-muted-foreground tabular-nums">{whenWords(row.created_at)}</span>
      </div>
      <p className="text-sm">{whyFailed(row)}</p>
      <p className="text-xs text-muted-foreground break-words">
        {[everyVenue && (row.venue_name || 'No venue') + '.', tries > 1 && 'Tried ' + tries + ' times.', said && (PROVIDER_NAMES[row.provider] && row.provider !== 'smtp' ? PROVIDER_NAMES[row.provider] : 'The mail server') + ' said: ' + said].filter(Boolean).join(' ')}
      </p>
    </li>
  )
}

/** A venue's own SendGrid account: its figures, day by day behind a button, and the addresses it blocks. */
function FromSendGrid({ summary, venue, canUnblock, qc }) {
  const api = useApi()
  const [byDay, setByDay] = useState(false)
  const unblock = useMutation({
    mutationFn: ({ type, email }) => api.delete(`/email-monitoring/suppressions/${type}/${encodeURIComponent(email)}?venue_id=${venue.id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['email-monitoring', 'summary'] }),
  })
  const settings = <Link to="/email-templates?tab=settings" className="underline font-semibold">Emails, Settings</Link>

  if (summary.provider !== 'sendgrid') {
    return <Note tone="info" testid="email-other-service">{venue.name} sends through {PROVIDER_NAMES[summary.provider] || summary.provider}. Whether guests opened an email, and any address it blocks, are in {summary.provider === 'smtp' ? 'its own records' : 'your account there'}.</Note>
  }
  if (!summary.sendgrid) {
    return <Note tone="info" testid="email-no-key">{venue.name}&apos;s emails go out through Macaroonie&apos;s account, so whether guests opened them isn&apos;t shown here. With a SendGrid key of your own, added in {settings}, it is.</Note>
  }
  if (!summary.configured) {
    return <Note tone="late" testid="email-bad-key">SendGrid didn&apos;t accept {venue.name}&apos;s key, so its figures can&apos;t be shown and its emails may not go out. Put the key right in {settings}.</Note>
  }

  const t = summary.sendgrid.totals
  const series = summary.sendgrid.series || []
  const blocked = BLOCKED.map(b => ({ ...b, items: summary.suppressions?.[b.type] || [] }))
  const how = blocked.reduce((n, b) => n + b.items.length, 0)
  return (
    <>
      <Section title="What SendGrid says" testid="email-sendgrid"
        hint={<span data-testid="em-sendgrid-scope">Everything sent with {venue.name}&apos;s SendGrid key, test emails too. Venues that share a key show the same figures.</span>}
        actions={series.length > 0 && <Btn onClick={() => setByDay(o => !o)} aria-expanded={byDay}>{byDay ? 'Hide the days' : 'Day by day'}</Btn>}>
        {summary.sendgrid.statsError && <ErrorNote error={'SendGrid gave no figures just now. It said: ' + summary.sendgrid.statsError} />}
        {t && (
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-3">
            {[
              ['Asked to send', t.requests],
              ['Arrived', t.delivered, pct(t.delivered, t.requests), 'text-emerald-700'],
              ['Opened', t.unique_opens, pct(t.unique_opens, t.delivered)],
              ['Tapped a link', t.unique_clicks],
              ['Bounced', t.bounces, pct(t.bounces, t.requests), t.bounces > 0 && 'text-red-700'],
              ['Marked as spam', t.spam_reports, null, t.spam_reports > 0 && 'text-red-700'],
            ].map(([label, value, share, tone]) => (
              <div key={label}>
                <p className={cn('text-xl font-extrabold tabular-nums', tone)}>{value ?? 0}{share && <span className="text-sm font-medium text-muted-foreground"> {share}</span>}</p>
                <p className="text-sm">{label}</p>
              </div>
            ))}
          </div>
        )}
        {byDay && (
          <div className="overflow-x-auto rounded-lg bg-background">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-right">
                  <th className="px-3 py-2 text-left font-semibold">Day</th>
                  {['Asked to send', 'Arrived', 'Opened', 'Tapped', 'Bounced', 'Spam'].map(h => <th key={h} className="px-3 py-2 font-semibold">{h}</th>)}
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {[...series].reverse().map(d => (
                  <tr key={d.date} className="border-b last:border-0 text-right">
                    <td className="px-3 py-2 text-left whitespace-nowrap">{new Date(d.date + 'T12:00:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                    {[d.requests, d.delivered, d.unique_opens, d.unique_clicks, d.bounces, d.spam_reports].map((v, i) => <td key={i} className="px-3 py-2">{v || 0}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Section>

      <Section title="Addresses that get nothing" testid="email-blocked" bodyClass="p-2 space-y-2"
        hint="SendGrid stops sending to an address after an email to it goes wrong. Venues that share a key share this list.">
        {unblock.error && <ErrorNote error={unblock.variables?.email + ' is still blocked. ' + unblockWords(unblock.error)} />}
        {how === 0
          ? <p className="flex items-center gap-2 px-2 py-1 text-sm"><CheckCircle2 className="w-5 h-5 text-emerald-700" />None. Every address gets its emails.</p>
          : blocked.filter(b => b.items.length).map(b => (
            <BlockedList key={b.type} b={b} busy={unblock.isPending ? unblock.variables?.email : null}
              onUnblock={canUnblock ? email => unblock.mutate({ type: b.type, email }) : null} />
          ))}
        {how > 0 && !canUnblock && <p className="px-2 text-sm text-muted-foreground">An owner can unblock an address.</p>}
      </Section>
    </>
  )
}

// The API passes on SendGrid's own answer: "SendGrid DELETE /suppression/... failed: <what it said>".
const unblockWords = e => {
  const said = String(e?.body?.error || e?.message || '').split(' failed: ')
  return said.length > 1 ? 'SendGrid said: ' + said.slice(1).join(' failed: ') : said[0] || 'Try again.'
}

function BlockedList({ b, onUnblock, busy }) {
  const [all, setAll] = useState(false)
  const shown = all ? b.items : b.items.slice(0, 5)
  return (
    <div className="rounded-lg border bg-background" data-testid={'email-blocked-' + b.type}>
      <p className="px-4 pt-3 text-base font-semibold">{b.label}, {b.items.length}</p>
      <p className="px-4 pb-2 text-sm text-muted-foreground">{b.about}</p>
      <ul className="divide-y border-t">
        {shown.map(s => (
          <li key={s.email} className="px-4 py-1.5 min-h-[52px] flex flex-wrap items-center gap-3">
            <span className="flex-1 min-w-[14rem]">
              <span className="block text-sm font-semibold break-all">{s.email}</span>
              {s.reason && <span className="block text-xs text-muted-foreground break-words">{s.reason}</span>}
            </span>
            {onUnblock && <ConfirmDelete text="Unblock" label={'Unblock ' + s.email} confirmLabel="Yes, send to it again" disabled={busy === s.email} onConfirm={() => onUnblock(s.email)} />}
          </li>
        ))}
      </ul>
      {b.items.length > 5 && <Btn kind="quiet" className="m-1" onClick={() => setAll(x => !x)}>{all ? 'Show fewer' : 'Show ' + (b.items.length - 5) + ' more'}</Btn>}
    </div>
  )
}

export default inRole('email_templates', 'Emails sent', EmailMonitoring)
