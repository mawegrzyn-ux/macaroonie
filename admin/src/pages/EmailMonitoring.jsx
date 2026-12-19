// src/pages/EmailMonitoring.jsx
//
// SendGrid + local email_log monitoring.
//
// Two columns: "What went out" (sends + delivery stats) and "What's in"
// (bounces / blocks / spam reports / invalid emails — the things SendGrid
// blocks at the gateway).
//
// One venue (the first until another is picked) or Every venue. A venue's
// send log and totals are its own emails: a row's venue is its booking's,
// else its online order's (GET /api/email-monitoring/log). Every venue is
// the whole group, test emails included, with no SendGrid part: SendGrid
// is asked only with a venue's own key, never the platform's, and its
// figures and lists are that key's whole SendGrid account (a key shared by
// several venues shows the same at each). The log reads a page at a time
// (Show more asks for the rows before the last one shown).
//
// RBAC: admin/owner can view; only owner can remove suppressions.

import { useState, useMemo } from 'react'
import { useQuery, useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import {
  Activity, Mail, AlertTriangle, ShieldAlert, MailX, Ban,
  Loader2, RefreshCw, Send, CheckCircle2, XCircle, Trash2,
} from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'

const SUPPRESSION_META = {
  bounces:        { label: 'Bounces',         icon: MailX,        color: 'text-amber-700 bg-amber-50',  description: 'Recipient mailbox rejected the message.' },
  blocks:         { label: 'Blocks',          icon: Ban,          color: 'text-rose-700 bg-rose-50',    description: 'ISP blocked our IP or content.' },
  spam_reports:   { label: 'Spam reports',    icon: ShieldAlert,  color: 'text-purple-700 bg-purple-50', description: 'Recipient marked the email as spam.' },
  invalid_emails: { label: 'Invalid emails',  icon: XCircle,      color: 'text-gray-700 bg-gray-100',   description: 'Address malformed at SendGrid validation.' },
}

const STATUS_DOT = {
  sent:    'bg-emerald-500',
  failed:  'bg-rose-500',
  bounced: 'bg-amber-500',
  retry:   'bg-amber-400',
}

// Rows of the send log asked for at a time (Show more asks for the next).
const LOG_PAGE = 100

export default function EmailMonitoring() {
  const api = useApi()
  const qc  = useQueryClient()
  // null: not picked yet (the first venue); '': Every venue; else a venue's id.
  const [picked, setPicked] = useState(null)
  const [days,    setDays]    = useState(30)

  const { data: venues = [], isFetched: venuesFetched } = useQuery({
    queryKey: ['venues'],
    queryFn:  () => api.get('/venues'),
  })

  const venueId = picked ?? (venues[0]?.id || '')
  // Wait for the venues before the first venue is known, so the group's
  // figures aren't asked for on the way.
  const ready   = picked !== null || venuesFetched
  const venueQs = venueId ? `venue_id=${venueId}&` : ''
  // Removing a suppression: owner with Emails manage (the API's rule).
  const emailPerm = usePermission('email_templates')
  const canRemove = emailPerm.canManage && emailPerm.isOwner

  const { data: summary, isLoading: summaryLoading, isFetching: summaryFetching, refetch: refetchSummary } = useQuery({
    queryKey: ['email-monitoring', 'summary', venueId, days],
    queryFn:  () => api.get(`/email-monitoring/summary?${venueQs}days=${days}`),
    enabled:  ready,
    staleTime: 30_000,
  })

  const logQuery = useInfiniteQuery({
    queryKey: ['email-monitoring', 'log', venueId],
    queryFn:  ({ pageParam }) => api.get(`/email-monitoring/log?${venueQs}limit=${LOG_PAGE}` + (pageParam ? `&before=${pageParam}` : '')),
    initialPageParam: null,
    // A full page may have more behind it: the next starts after its last row.
    getNextPageParam: last => (last.length === LOG_PAGE ? last[last.length - 1].id : undefined),
    enabled:  ready,
    staleTime: 30_000,
  })
  const log = useMemo(() => logQuery.data?.pages.flat() ?? [], [logQuery.data])
  // Every venue: the group's figures, which have no SendGrid part.
  const isGroup = !!summary && !summary.venue_id

  const removeSuppression = useMutation({
    mutationFn: ({ type, email }) => api.delete(`/email-monitoring/suppressions/${type}/${encodeURIComponent(email)}?venue_id=${venueId}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['email-monitoring', 'summary'] }),
  })

  const sg = summary?.sendgrid
  const totals = sg?.totals
  const local  = summary?.local || {}
  const supp   = summary?.suppressions

  const totalSent  = (local.sent ?? 0) + (local.retry ?? 0)
  const totalFail  = (local.failed ?? 0)
  const deliveryRate = totals && totals.requests > 0
    ? ((totals.delivered / totals.requests) * 100).toFixed(1)
    : null
  const openRate = totals && totals.delivered > 0
    ? ((totals.unique_opens / totals.delivered) * 100).toFixed(1)
    : null
  const bounceRate = totals && totals.requests > 0
    ? ((totals.bounces / totals.requests) * 100).toFixed(1)
    : null

  return (
    <div className="flex flex-col h-full overflow-hidden">
      <div className="flex items-center justify-between gap-3 px-6 max-lg:notouch:pl-14 h-14 border-b shrink-0 bg-background">
        <div>
          <h1 className="font-semibold flex items-center gap-2">
            <Activity className="w-4 h-4" /> Email monitoring
          </h1>
          <p className="text-xs text-muted-foreground">
            The send log of a venue or every venue, and a venue&apos;s SendGrid stats and suppressions.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select value={venueId} onChange={e => setPicked(e.target.value)} aria-label="Venue" data-testid="em-venue"
            className="text-sm border rounded-md px-3 py-2 bg-background min-h-[48px] touch-manipulation">
            <option value="">Every venue</option>
            {venues.map(v => <option key={v.id} value={v.id}>{v.name}</option>)}
          </select>
          <select value={days} onChange={e => setDays(Number(e.target.value))} aria-label="Days"
            className="text-sm border rounded-md px-3 py-2 bg-background min-h-[48px] touch-manipulation">
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </select>
          <button onClick={() => { refetchSummary(); logQuery.refetch() }}
            className="p-2 rounded-md border hover:bg-accent touch-manipulation min-h-[48px] min-w-[48px] inline-flex items-center justify-center"
            title="Refresh" aria-label="Refresh">
            <RefreshCw className={cn('w-4 h-4', (summaryFetching || (logQuery.isFetching && !logQuery.isFetchingNextPage)) && 'animate-spin')} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-6xl mx-auto p-6 space-y-6">

          {summaryLoading && (
            <div className="flex justify-center py-12">
              <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" />
            </div>
          )}

          {isGroup && (
            <Banner type="info">
              <strong>Every venue</strong>: the whole group&apos;s send log, with test emails and any
              email that belongs to no venue. SendGrid&apos;s figures and suppressions are read
              with a venue&apos;s own SendGrid key: pick a venue to see them.
            </Banner>
          )}

          {summary && !isGroup && summary.provider !== 'sendgrid' && (
            <Banner type="info">
              This venue is using <strong>{summary.provider}</strong>, not SendGrid. Monitoring
              currently supports SendGrid only — switch the provider in Email Templates →
              Settings to see delivery data here.
            </Banner>
          )}

          {summary && !isGroup && summary.provider === 'sendgrid' && !summary.configured && (
            <Banner type="warn">
              This venue has no SendGrid API key of its own (or the key is invalid), so there
              are no SendGrid figures or suppressions here. Its emails still go out, through
              Macaroonie&apos;s own account, which isn&apos;t shown. Add the venue&apos;s key in{' '}
              <strong>Email Templates → Settings</strong>. The local send log is still shown below.
            </Banner>
          )}

          {summary && (
            <>
              {/* ── What went out ─────────────────────────── */}
              <Section icon={Send} title="What went out">
                {!isGroup && (
                  <>
                    <p className="text-xs text-muted-foreground mb-2" data-testid="em-sendgrid-scope">
                      SendGrid account (this venue&apos;s key): Requested, Delivered, Opened, Clicked,
                      Bounces, Spam reports and the daily breakdown are everything sent with that key.
                      A key entered at several venues shows the same figures at each, and they include
                      test emails, which the send log lists only under Every venue.
                    </p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
                      <Stat label="Requested" value={totals?.requests ?? '—'} sub="SendGrid account" />
                      <Stat label="Delivered" value={totals?.delivered ?? '—'}
                            sub={deliveryRate ? `${deliveryRate}% rate` : 'SendGrid account'}
                            valueClass="text-emerald-700" />
                      <Stat label="Opened (unique)" value={totals?.unique_opens ?? '—'}
                            sub={openRate ? `${openRate}% of delivered` : 'SendGrid account'} />
                      <Stat label="Clicked (unique)" value={totals?.unique_clicks ?? '—'} sub="SendGrid account" />
                    </div>
                  </>
                )}

                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  <Stat label="Sent (local log)" value={totalSent} sub={isGroup ? 'our DB, every venue' : 'our DB, this venue'} />
                  <Stat label="Failed (local log)" value={totalFail} sub={isGroup ? 'our DB, every venue' : 'our DB, this venue'}
                        valueClass={totalFail > 0 ? 'text-rose-700' : ''} />
                  {!isGroup && (
                    <>
                      <Stat label="Bounces" value={totals?.bounces ?? '—'}
                            sub={bounceRate ? `${bounceRate}% rate` : 'SendGrid account'}
                            valueClass={(totals?.bounces ?? 0) > 0 ? 'text-amber-700' : ''} />
                      <Stat label="Spam reports" value={totals?.spam_reports ?? '—'} sub="SendGrid account"
                            valueClass={(totals?.spam_reports ?? 0) > 0 ? 'text-rose-700' : ''} />
                    </>
                  )}
                </div>

                {/* Daily breakdown table */}
                {sg?.series?.length > 0 && (
                  <div className="mt-4 border rounded-xl overflow-hidden bg-background">
                    <div className="px-4 py-2 section-head text-xs font-semibold">
                      Daily breakdown, SendGrid account (this venue&apos;s key)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-muted/20">
                          <tr className="text-left text-muted-foreground">
                            <th className="px-3 py-2">Date</th>
                            <th className="px-3 py-2 text-right">Requested</th>
                            <th className="px-3 py-2 text-right">Delivered</th>
                            <th className="px-3 py-2 text-right">Opens</th>
                            <th className="px-3 py-2 text-right">Clicks</th>
                            <th className="px-3 py-2 text-right">Bounces</th>
                            <th className="px-3 py-2 text-right">Spam</th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...sg.series].reverse().map(d => (
                            <tr key={d.date} className="border-t">
                              <td className="px-3 py-1.5 font-mono">{d.date}</td>
                              <td className="px-3 py-1.5 text-right">{d.requests || 0}</td>
                              <td className="px-3 py-1.5 text-right text-emerald-700">{d.delivered || 0}</td>
                              <td className="px-3 py-1.5 text-right">{d.unique_opens || 0}</td>
                              <td className="px-3 py-1.5 text-right">{d.unique_clicks || 0}</td>
                              <td className="px-3 py-1.5 text-right text-amber-700">{d.bounces || 0}</td>
                              <td className="px-3 py-1.5 text-right text-rose-700">{d.spam_reports || 0}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Local email_log, a page at a time */}
                <div className="mt-4 border rounded-xl overflow-hidden bg-background" data-testid="email-log">
                  <div className="px-4 py-2 section-head text-xs font-semibold flex items-center justify-between gap-3">
                    <span>Recent sends (local log)</span>
                    <span className="text-muted-foreground font-normal" data-testid="email-log-count">
                      {log.length} shown, newest first
                    </span>
                  </div>
                  <p className="px-4 pt-2 text-[11px] text-muted-foreground">
                    {isGroup
                      ? 'Every email the group sent, with the venue it belongs to: its booking\'s, or its online order\'s. Test emails belong to no venue.'
                      : 'This venue\'s emails: those for its bookings and its online orders. Test emails belong to no venue, so they are only under Every venue.'}
                  </p>
                  <div className="max-h-96 overflow-y-auto">
                    {log.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-6">
                        {logQuery.isLoading ? 'Loading…' : isGroup ? 'No sends yet.' : 'No sends for this venue yet.'}
                      </p>
                    ) : (
                      <table className="w-full text-xs">
                        <thead className="bg-muted/20 sticky top-0">
                          <tr className="text-left text-muted-foreground">
                            <th className="px-3 py-2">Status</th>
                            <th className="px-3 py-2">When</th>
                            {isGroup && <th className="px-3 py-2">Venue</th>}
                            <th className="px-3 py-2">Type</th>
                            <th className="px-3 py-2">Recipient</th>
                            <th className="px-3 py-2">Subject</th>
                            <th className="px-3 py-2">Provider</th>
                          </tr>
                        </thead>
                        <tbody>
                          {log.map(row => (
                            <tr key={row.id} className="border-t hover:bg-accent/30">
                              <td className="px-3 py-1.5">
                                <span className={cn('inline-block w-2 h-2 rounded-full mr-1', STATUS_DOT[row.status] || 'bg-gray-400')} />
                                {row.status}
                              </td>
                              <td className="px-3 py-1.5 text-muted-foreground">
                                {new Date(row.created_at).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                              </td>
                              {isGroup && (
                                <td className="px-3 py-1.5 truncate max-w-[10rem]">
                                  {row.venue_name || <span className="italic text-muted-foreground">No venue</span>}
                                </td>
                              )}
                              <td className="px-3 py-1.5 font-mono text-[11px]">{row.template_type}</td>
                              <td className="px-3 py-1.5 truncate max-w-xs">{row.recipient}</td>
                              <td className="px-3 py-1.5 truncate max-w-xs text-muted-foreground">{row.subject}</td>
                              <td className="px-3 py-1.5 text-[11px]">{row.provider}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                  {logQuery.hasNextPage && (
                    <button onClick={() => logQuery.fetchNextPage()} disabled={logQuery.isFetchingNextPage} data-testid="email-log-more"
                      className="w-full min-h-[48px] border-t text-sm font-medium hover:bg-accent touch-manipulation inline-flex items-center justify-center gap-2 disabled:opacity-60">
                      {logQuery.isFetchingNextPage && <Loader2 className="w-4 h-4 animate-spin" />}
                      Show more
                    </button>
                  )}
                  {logQuery.isError && (
                    <p className="px-4 py-2 border-t text-xs text-rose-700">
                      The send log could not be read: {logQuery.error?.message || 'try Refresh'}.
                    </p>
                  )}
                </div>
              </Section>

              {/* ── What's in (suppressions) ──────────────── */}
              {!isGroup && (
              <Section icon={AlertTriangle} title="What's in (suppressions)">
                <p className="text-xs text-muted-foreground mb-3">
                  Addresses the SendGrid account of this venue&apos;s key is currently NOT delivering
                  to. The lists are the whole account&apos;s: every venue that uses the same key shows
                  them, and removing an entry lets mail through from each. Click an entry to copy the
                  email; owners can remove individual entries to retry sending.
                </p>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {Object.entries(SUPPRESSION_META).map(([type, meta]) => (
                    <SuppressionCard key={type}
                      type={type}
                      meta={meta}
                      items={supp?.[type] ?? []}
                      onRemove={canRemove ? (email) => removeSuppression.mutate({ type, email }) : null}
                      pending={removeSuppression.isPending && removeSuppression.variables?.email}
                    />
                  ))}
                </div>
              </Section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  )
}

// ──────────────────────────────────────────────────────────

function Section({ icon: Icon, title, children }) {
  return (
    <section>
      <h2 className="text-sm font-semibold mb-3 flex items-center gap-2">
        <Icon className="w-4 h-4" /> {title}
      </h2>
      {children}
    </section>
  )
}

function Stat({ label, value, sub, valueClass }) {
  return (
    <div className="border rounded-xl p-4 bg-background">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className={cn('text-2xl font-bold mt-1', valueClass)}>{value}</p>
      {sub && <p className="text-[11px] text-muted-foreground mt-0.5">{sub}</p>}
    </div>
  )
}

function Banner({ type, children }) {
  const colour = type === 'warn' ? 'border-amber-300 bg-amber-50 text-amber-900'
              : type === 'error' ? 'border-rose-300 bg-rose-50 text-rose-900'
              :                    'border-blue-300 bg-blue-50 text-blue-900'
  return (
    <div className={cn('border rounded-xl px-5 py-3 text-sm', colour)}>
      {children}
    </div>
  )
}

function SuppressionCard({ type, meta, items, onRemove, pending }) {
  const Icon = meta.icon
  const [expanded, setExpanded] = useState(false)
  const visible = expanded ? items : items.slice(0, 5)

  return (
    <div className="border rounded-xl bg-background overflow-hidden">
      <div className={cn('px-4 py-2 border-b flex items-center justify-between', meta.color)}>
        <div className="flex items-center gap-2 text-sm font-semibold">
          <Icon className="w-4 h-4" /> {meta.label}
        </div>
        <span className="text-2xl font-bold tabular-nums">{items.length}</span>
      </div>
      <p className="text-[11px] text-muted-foreground px-4 pt-2">{meta.description}</p>
      <div className="p-2 space-y-1 max-h-72 overflow-y-auto">
        {items.length === 0
          ? <p className="text-xs text-muted-foreground text-center py-3 italic">none</p>
          : (
            <>
              {visible.map(s => (
                <div key={s.email} className="flex items-start gap-2 px-2 py-1.5 rounded hover:bg-accent/40 group">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-mono truncate">{s.email}</p>
                    {s.reason && <p className="text-[10px] text-muted-foreground truncate">{s.reason}</p>}
                  </div>
                  {onRemove && (
                    <button onClick={() => onRemove(s.email)}
                      disabled={pending === s.email}
                      title="Remove suppression"
                      className="p-1 rounded text-muted-foreground hover:text-destructive touch-manipulation disabled:opacity-50">
                      {pending === s.email ? <Loader2 className="w-3 h-3 animate-spin" /> : <Trash2 className="w-3 h-3" />}
                    </button>
                  )}
                </div>
              ))}
              {items.length > 5 && (
                <button onClick={() => setExpanded(x => !x)}
                  className="w-full text-[11px] text-muted-foreground hover:text-foreground py-1.5">
                  {expanded ? 'Show less' : `Show ${items.length - 5} more…`}
                </button>
              )}
            </>
          )
        }
      </div>
    </div>
  )
}
