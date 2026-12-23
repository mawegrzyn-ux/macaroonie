// src/pages/FeatureRequests.jsx
//
// Feature requests (/feature-requests, module feature_requests): one list for
// every restaurant group. Anyone with Manage asks for something and votes
// (one vote a person, taken back with the same button); a platform admin says
// where each one stands and puts it on the Backlog. The words are
// components/platform/feedbackWords.js.

import { useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { Check, ChevronRight, Lightbulb, Loader2, Plus, ThumbsUp } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { dayWords, REQUEST_STATUS, requestsIn, requestsSentence, voteWords } from '@/components/platform/feedbackWords'
import {
  Btn, Chip, Drawer, EmptyPage, ErrorNote, Field, Modal, Note, PageHeader, Pick, SaveRow, Segmented, Tabs, ViewOnly, inputCls,
} from '@/components/kit'

const change = (qc, row) => qc.setQueriesData({ queryKey: ['feature-requests'] },
  list => (Array.isArray(list) ? list.map(r => (r.id === row.id ? { ...r, ...row } : r)) : list))

function AskFor({ onClose, onSent }) {
  const api = useApi()
  const qc = useQueryClient()
  const [title, setTitle] = useState('')
  const [desc, setDesc] = useState('')
  const send = useMutation({
    mutationFn: () => api.post('/feature-requests', { title: title.trim(), description: desc.trim() || null }),
    onSuccess: row => { qc.invalidateQueries({ queryKey: ['feature-requests'] }); onSent(row) },
  })
  return (
    <Modal title="Ask for something new" onClose={onClose} dirty={!!(title.trim() || desc.trim())}
      footer={<>
        <Btn kind="main" type="submit" form="ask-for" busy={send.isPending} disabled={!title.trim()}>Send the request</Btn>
        <Btn onClick={onClose}>Cancel</Btn>
      </>}>
      <form id="ask-for" className="space-y-4" onSubmit={e => { e.preventDefault(); if (title.trim() && !send.isPending) send.mutate() }}>
        <Field label="What would you like?">
          <input value={title} onChange={e => setTitle(e.target.value)} maxLength={300} className={inputCls} placeholder="e.g. Print the prep list for tomorrow" />
        </Field>
        <Field label="What would it help you do? (optional)">
          <textarea value={desc} onChange={e => setDesc(e.target.value)} rows={4} className={cn(inputCls, 'h-auto py-2')} />
        </Field>
        <Note tone="info">Every restaurant group on Macaroonie sees this with your group&apos;s name, so they can vote for it. Leave out anything private.</Note>
        <ErrorNote error={send.error} />
      </form>
    </Modal>
  )
}

/** What a platform admin answers, with its own Save. */
function Answer({ request, onDirty }) {
  const api = useApi()
  const qc = useQueryClient()
  const [status, setStatus] = useState(request.status)
  const [notes, setNotes] = useState(request.admin_notes ?? '')
  const dirty = status !== request.status || (notes || null) !== (request.admin_notes || null)
  useEffect(() => { onDirty(dirty) }, [dirty, onDirty])
  const refresh = () => qc.invalidateQueries({ queryKey: ['feature-requests'] })
  const save = useMutation({
    mutationFn: () => api.patch('/feature-requests/' + request.id, { status, admin_notes: notes || null }),
    onSuccess: row => change(qc, row),
    onSettled: refresh,
  })
  const promote = useMutation({
    mutationFn: () => api.post('/feature-requests/' + request.id + '/promote'),
    onSuccess: r => { change(qc, r.request); qc.invalidateQueries({ queryKey: ['backlog'] }) },
    onSettled: refresh,
  })
  return (
    <div className="rounded-xl bg-accent p-4 space-y-4">
      <h3 className="text-base font-bold">Your answer</h3>
      <Field label="Where it stands">
        <Pick value={status} onChange={setStatus} options={Object.entries(REQUEST_STATUS).map(([value, s]) => ({ value, label: s.label }))} className="w-full" />
      </Field>
      <Field label="What we say about it" hint="Every restaurant group reads this.">
        <textarea value={notes} onChange={e => setNotes(e.target.value)} rows={4} className={cn(inputCls, 'h-auto py-2')} />
      </Field>
      <SaveRow dirty={dirty} mutation={save} mine={!(save.isSuccess && dirty)} onSave={() => save.mutate()} label="Save changes" />
      <div className="border-t pt-4 space-y-2">
        {request.promoted_to_backlog_id
          ? <p className="text-sm">It is on the Backlog.</p>
          : <Btn busy={promote.isPending} onClick={() => promote.mutate()}>Put it on the Backlog</Btn>}
        <ErrorNote error={promote.error} />
      </div>
    </div>
  )
}

function Request({ request, onClose, isPlatformAdmin, vote }) {
  const [dirty, setDirty] = useState(false)
  const status = REQUEST_STATUS[request.status]
  return (
    <Drawer title={request.title} onClose={onClose} dirty={dirty}>
      <div className="flex flex-wrap items-center gap-3">
        <Chip tone={status?.tone}>{status?.label ?? request.status}</Chip>
        <span className="flex-1 text-sm text-muted-foreground">
          Asked {dayWords(request.created_at)}{request.tenant_name ? ' by ' + request.tenant_name : ''}
        </span>
        {vote}
      </div>
      {request.description && <p className="text-base whitespace-pre-wrap break-words">{request.description}</p>}
      {request.admin_notes && !isPlatformAdmin && (
        <div className="rounded-xl bg-accent p-4 space-y-1">
          <h3 className="text-base font-bold">What we say about it</h3>
          <p className="text-sm whitespace-pre-wrap break-words">{request.admin_notes}</p>
        </div>
      )}
      {request.promoted_to_backlog_id && !isPlatformAdmin && <p className="text-sm text-muted-foreground">It is on our list of work.</p>}
      {isPlatformAdmin && <Answer request={request} onDirty={setDirty} />}
    </Drawer>
  )
}

function FeatureRequests() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('feature_requests')
  const { data: me } = useQuery({ queryKey: ['me'], queryFn: () => api.get('/me'), staleTime: 120_000 })
  const isPlatformAdmin = me?.is_platform_admin ?? false
  const [view, setView] = useState('open')
  const [sort, setSort] = useState('votes')
  const [adding, setAdding] = useState(false)
  const [sent, setSent] = useState(null)
  const [openId, setOpenId] = useState(null)

  const { data: requests, isLoading, error } = useQuery({
    queryKey: ['feature-requests', 'all', sort],
    queryFn: () => api.get('/feature-requests?sort=' + sort),
    enabled: !!me,
    placeholderData: old => old,
  })
  const votedAt = useRef({})
  const upvote = useMutation({
    mutationFn: id => api.post('/feature-requests/' + id + '/upvote'),
    onSuccess: (r, id) => change(qc, { id, has_upvoted: r.upvoted, upvotes: r.upvotes }),
    onSettled: () => qc.invalidateQueries({ queryKey: ['feature-requests'] }),
  })
  // The second tap of a double tap would take the vote straight back.
  const voteFor = id => {
    if (Date.now() - (votedAt.current[id] || 0) < 700) return
    votedAt.current[id] = Date.now()
    upvote.mutate(id)
  }
  const voteButton = r => (
    <Btn onClick={() => voteFor(r.id)} disabled={!perm.canManage || upvote.isPending} aria-pressed={!!r.has_upvoted} data-testid="request-vote"
      aria-label={(r.has_upvoted ? 'Take back your vote for ' : 'Vote for ') + r.title + ', ' + voteWords(r.upvotes)}
      className={cn('min-w-[7.5rem] tabular-nums', r.has_upvoted && 'bg-foreground text-background hover:bg-foreground/90 office:hover:bg-foreground/90')}>
      {r.has_upvoted ? <Check className="w-4 h-4" /> : <ThumbsUp className="w-4 h-4" />} {r.has_upvoted ? 'Voted' : 'Vote'} {r.upvotes}
    </Btn>
  )

  const shown = requestsIn(requests || [], view)
  const open = requests?.find(r => r.id === openId)
  const add = <Btn kind="main" onClick={() => { setSent(null); setAdding(true) }}><Plus className="w-4 h-4" /> Ask for something new</Btn>
  const none = { open: 'No open ideas.', shipped: 'Nothing built from a request yet.', declined: 'Nothing has been turned down.' }

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Feature requests" says={requests ? requestsSentence(requests) : ' '}>
        <ViewOnly perm={perm} />
        {perm.canManage && requests?.length > 0 && add}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          {sent && <Note tone="done" testid="request-sent">Sent. &quot;{sent.title}&quot; is in the list below, and this page says what becomes of it.</Note>}
          <ErrorNote error={error} />
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {requests && !requests.length && (
            <EmptyPage icon={Lightbulb} title="No requests yet" text="Is there something Macaroonie should do and doesn't? Ask for it here. The ideas with the most votes stand at the top.">
              {perm.canManage && add}
            </EmptyPage>
          )}
          {requests?.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Tabs value={view} onChange={v => { setSent(null); setView(v) }} label="Requests" testid="request-tabs"
                  tabs={[{ key: 'open', label: 'Open', count: requestsIn(requests, 'open').length }, { key: 'shipped', label: 'Built' }, { key: 'declined', label: 'Not going ahead' }, { key: 'all', label: 'All' }]} />
                <Segmented value={sort} onChange={setSort} label="In which order" options={[{ value: 'votes', label: 'Most votes' }, { value: 'newest', label: 'Newest' }]} />
              </div>
              <ErrorNote error={upvote.error} />
              {!shown.length && <p className="text-sm text-muted-foreground">{none[view]}</p>}
              {shown.length > 0 && (
                <div className="rounded-xl border divide-y overflow-hidden" data-testid="request-list">
                  {shown.map(r => (
                    <div key={r.id} className="flex items-center gap-3 pl-4 bg-background" data-testid="request-row">
                      {voteButton(r)}
                      {/* kit-ok: the rest of the row opens the request */}
                      <button type="button" onClick={() => setOpenId(r.id)}
                        className="flex-1 min-w-0 min-h-[72px] py-3 pr-4 flex items-center gap-3 text-left hover:bg-accent touch-manipulation">
                        <span className="flex-1 min-w-0">
                          <span className="block text-base font-semibold break-words">{r.title}</span>
                          <span className="block text-sm text-muted-foreground line-clamp-2">{r.description || 'Asked ' + dayWords(r.created_at) + (r.tenant_name ? ' by ' + r.tenant_name : '')}</span>
                        </span>
                        <Chip tone={REQUEST_STATUS[r.status]?.tone}>{REQUEST_STATUS[r.status]?.label ?? r.status}</Chip>
                        <ChevronRight className="w-5 h-5 shrink-0 text-muted-foreground" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      </div>
      {adding && <AskFor onClose={() => setAdding(false)} onSent={row => { setAdding(false); setView('open'); setSent(row) }} />}
      {open && <Request key={open.id} request={open} onClose={() => setOpenId(null)} isPlatformAdmin={isPlatformAdmin} vote={voteButton(open)} />}
    </div>
  )
}

export default inRole('feature_requests', 'Feature requests', FeatureRequests)
