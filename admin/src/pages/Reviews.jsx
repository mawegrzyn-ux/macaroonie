// src/pages/Reviews.jsx
//
// Reviews (/reviews): what guests said, and which of it the website shows.
// New ones wait under To check until someone decides. The Reviews block in
// the page builder shows the ones on the website, the ones put first first.
// The page's words are components/website/reviewsWords.js; adding them (by
// hand, from Google, from a file) is components/website/AddReviews.jsx.

import { useCallback, useEffect, useRef, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, isToday } from 'date-fns'
import { Loader2, MessageSquare, Plus, RefreshCw, Star } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { useOfficeVenue, usePageVenue } from '@/components/layout/venue'
import { answersNow } from '@/components/kit/rules'
import { Ask, Btn, Check, Chip, ConfirmDelete, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Pick, Segmented, ViewOnly, btnCls } from '@/components/kit'
import { AddReviews } from '@/components/website/AddReviews'
import { SITES, fetchLine, filterTabs, putAllQuestion, reviewState, reviewsSentence, siteWords } from '@/components/website/reviewsWords'
import { webLink } from '@shared/links.js'

const NONE = []
const PAGE = 100
const EVERY_KEY = 'maca_reviews_every'
const kept = () => { try { return localStorage.getItem(EVERY_KEY) !== '0' } catch { return true } }
const keep = on => { try { localStorage.setItem(EVERY_KEY, on ? '1' : '0') } catch { /* private mode */ } }
const time = at => (isToday(new Date(at)) ? 'today at ' : format(new Date(at), 'd MMM') + ' at ') + format(new Date(at), 'HH:mm')

/** On the page while it shows one venue: the bar above then offers the choice. */
function AtOneVenue({ venues }) {
  usePageVenue(venues, { keepsWork: true })
  return null
}

function Stars({ n }) {
  if (!n) return <span className="text-sm text-muted-foreground">No stars given</span>
  return (
    <span className="inline-flex gap-0.5" role="img" aria-label={n + (n === 1 ? ' star of 5' : ' stars of 5')}>
      {[1, 2, 3, 4, 5].map(i => <Star key={i} className={cn('w-5 h-5', i <= n ? 'text-amber-500 fill-amber-500' : 'text-muted-foreground/40')} />)}
    </span>
  )
}

function Review({ review: r, withVenue, onPatch, onDelete, canManage, error, busy }) {
  const [open, setOpen] = useState(false)
  const state = reviewState(r)
  const toCheck = !r.checked_at && !r.is_approved
  const page = webLink(r.raw_data?.page_url)   // only a web address is ever a link
  const day = r.review_date ? format(new Date(r.review_date), 'd MMM yyyy') : r.raw_data?.date_text
  const long = (r.review_text || '').length > 320
  const more = long || !!r.reply_text || !!page || !!r.raw_data?.recorded_by || r.source === 'push' || canManage
  return (
    <article className="rounded-xl border bg-background px-4 py-4 space-y-3" data-testid="rv-review" data-state={toCheck ? 'check' : r.is_approved ? 'shown' : 'off'}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Stars n={r.rating} />
        <Chip tone={state.tone}>{state.label}</Chip>
        {r.is_featured && <Chip tone="info">Before the others</Chip>}
      </div>
      {r.review_text && <p className={cn('text-base whitespace-pre-line break-words', long && !open && 'line-clamp-4')}>{r.review_text}</p>}
      <div className="flex items-center gap-3">
        {r.reviewer_photo_url && <img src={r.reviewer_photo_url} alt="" className="w-9 h-9 rounded-full object-cover shrink-0" />}
        <p className="text-sm text-muted-foreground min-w-0 break-words">
          <span className="font-semibold text-foreground">{r.reviewer_name || 'Anonymous'}</span>, {siteWords(r.platform)}{day ? ', ' + day : ''}{withVenue && r.venue_name ? ', about ' + r.venue_name : ''}
        </p>
      </div>
      {open && r.reply_text && (
        <div className="rounded-lg bg-muted px-4 py-3">
          <p className="text-sm font-semibold">Your answer</p>
          <p className="text-sm whitespace-pre-line break-words">{r.reply_text}</p>
        </div>
      )}
      {open && r.source === 'recorded' && (
        <p className="text-sm text-muted-foreground">Read off the review site{r.raw_data?.recorded_by ? ' by ' + r.raw_data.recorded_by : ''}.</p>
      )}
      {r.raw_data?.tags?.length > 0 && <p className="text-sm text-muted-foreground" data-testid="rv-tags">About: {r.raw_data.tags.join(', ')}</p>}
      {open && r.source === 'push' && (
        <p className="text-sm text-muted-foreground" data-testid="rv-sent">
          {[r.raw_data?.order_number && 'Order ' + r.raw_data.order_number, r.raw_data?.customer_type].filter(Boolean).map(t => t + '. ')}
          It came with the daily delivery apps report. Check that {SITES.find(s => s.value === r.platform)?.label || 'the app'} lets you show its reviews before you put it on the website.
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {canManage && !r.is_approved && <Btn kind="next" disabled={busy} onClick={() => onPatch({ is_approved: true })} data-testid="rv-show">Show on the website</Btn>}
        {canManage && toCheck && <Btn disabled={busy} onClick={() => onPatch({ checked: true })} data-testid="rv-keep-off">Keep it off</Btn>}
        {canManage && r.is_approved && <Btn disabled={busy} onClick={() => onPatch({ is_approved: false })} data-testid="rv-take-off">Take it off the website</Btn>}
        {open && canManage && (
          <Btn disabled={busy} onClick={() => onPatch({ is_featured: !r.is_featured })}>{r.is_featured ? 'Back in its place' : 'Put it before the others'}</Btn>
        )}
        {open && page && <a href={page} target="_blank" rel="noopener noreferrer" data-testid="review-page-link" className={btnCls('quiet')}>See it on the site</a>}
        {open && canManage && <ConfirmDelete label="Delete this review" confirmLabel="Yes, delete it" disabled={busy} onConfirm={onDelete} />}
        {more && (
          <Btn kind="quiet" aria-expanded={open} onClick={() => setOpen(o => !o)} data-testid="rv-expand">{open ? 'Less' : long ? 'Read it all' : 'More'}</Btn>
        )}
      </div>
      <ErrorNote error={error} />
    </article>
  )
}

function Reviews() {
  const api = useApi()
  const qc = useQueryClient()
  const perm = usePermission('website')   // reviews are the website's (the Reviews block)
  const { canManage } = perm

  const { data: venues = NONE } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const here = useOfficeVenue()?.venueId || venues[0]?.id || ''
  const [everyOn, setEveryOn] = useState(kept)
  const every = venues.length !== 1 && everyOn
  const venueId = every ? '' : here
  const venue = venues.find(v => v.id === venueId)
  // A review can belong to no venue (the old page typed and imported them so) and guests see it all the
  // same: with one venue the list is the group's, so it can be taken down here.
  const askedFor = venues.length === 1 ? '' : venueId
  const [platform, setPlatform] = useState('')
  const [filter, setFilter] = useState('all')   // all | check | shown | off
  const [adding, setAdding] = useState(false)
  const [asking, setAsking] = useState(null)    // putAllQuestion()'s answer

  const params = new URLSearchParams()
  if (askedFor) params.set('venue_id', askedFor)
  if (platform) params.set('platform', platform)
  if (filter === 'shown') params.set('is_approved', 'true')
  if (filter === 'off') params.set('is_approved', 'false')
  if (filter === 'check') params.set('to_check', '1')
  params.set('limit', String(PAGE))
  const { data: reviews = NONE, isLoading, isFetching, error, refetch } = useQuery({
    queryKey: ['reviews', askedFor, platform, filter],
    queryFn: () => api.get('/reviews?' + params),
    staleTime: 30_000,
  })
  const { data: stats } = useQuery({
    queryKey: ['reviews-stats', askedFor],
    queryFn: () => api.get('/reviews/stats' + (askedFor ? '?venue_id=' + askedFor : '')),
    staleTime: 30_000,
  })
  const { data: jobs = NONE } = useQuery({
    queryKey: ['review-scrape-jobs', venueId],
    queryFn: () => api.get('/reviews/scrape-jobs' + (venueId ? '?venue_id=' + venueId : '')),
    staleTime: 15_000,
    // TanStack Query v5 passes the query, not its data.
    refetchInterval: q => (Array.isArray(q.state.data) && q.state.data.some(j => j.status === 'running' || j.status === 'pending') ? 10_000 : false),
  })

  const refresh = useCallback(() => {
    qc.invalidateQueries({ queryKey: ['reviews'] })
    qc.invalidateQueries({ queryKey: ['reviews-stats'] })
    qc.invalidateQueries({ queryKey: ['review-scrape-jobs'] })
  }, [qc])
  // A fetch from Google that finishes while the page is open brings its reviews up.
  const fetching = jobs.some(j => j.status === 'running' || j.status === 'pending')
  const wasFetching = useRef(false)
  useEffect(() => {
    if (wasFetching.current && !fetching) refresh()
    wasFetching.current = fetching
  }, [fetching, refresh])

  // A decision redraws the list: the next review slides up, or the button
  // turns into its opposite, under a finger that may tap twice.
  const drawnAt = useRef(0)
  useEffect(() => { drawnAt.current = Date.now() }, [reviews])
  const act = useMutation({ mutationFn: ({ run }) => run(), onSuccess: refresh })
  const decide = (id, run) => { if (!act.isPending && answersNow(drawnAt.current, Date.now())) act.mutate({ id, run }) }
  const putAll = useMutation({
    mutationFn: ids => api.post('/reviews/bulk-approve', { ids, is_approved: true }),
    onSuccess: () => { setAsking(null); refresh() },
  })

  const nothing = !!stats && !Number(stats.total)
  const all = canManage ? putAllQuestion(reviews) : null
  const google = fetchLine(jobs[0], time)
  const filtered = filter !== 'all' || !!platform
  const change = fn => v => { setAsking(null); act.reset(); fn(v) }
  const pickEvery = change(on => { setEveryOn(on); keep(on) })

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {!every && <AtOneVenue venues={venues} />}
      <PageHeader title="Reviews" says={reviewsSentence(stats, venues.length > 1 ? venue?.name : null)}>
        <ViewOnly perm={perm} />
        <IconBtn icon={RefreshCw} label="Look for new reviews" disabled={isFetching} onClick={() => { refetch(); refresh() }} />
        {canManage && !nothing && <Btn kind="main" onClick={() => setAdding(true)}><Plus className="w-4 h-4" /> Add reviews</Btn>}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="max-w-4xl space-y-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <Segmented value={filter} options={filterTabs(stats).map(t => (t.value === 'check' ? { ...t, testid: 'rv-filter-check' } : t))} onChange={change(setFilter)} label="Which reviews" />
            <Pick value={platform} onChange={change(setPlatform)} options={[{ value: '', label: 'From everywhere' }, ...SITES]} label="Where they were left" />
            {venues.length > 1 && <Check checked={every} onChange={pickEvery} label="Every venue" testid="rv-every" className="items-center" />}
          </div>
          {google && (
            <Note tone={google.tone} className="flex items-center gap-2" testid="rv-google">
              {google.busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}<span>{google.text}</span>
            </Note>
          )}
          <ErrorNote error={error} />
          {asking ? (
            <Ask title={asking.title} text={asking.text} yes="Yes, put them on" no="Cancel" danger={false} busy={putAll.isPending} error={putAll.error}
              onYes={() => putAll.mutate(asking.ids)} onNo={() => setAsking(null)} testid="rv-put-all" />
          ) : all && all.ids.length > 1 && (
            <Btn onClick={() => { putAll.reset(); setAsking(all) }}>{all.button}</Btn>
          )}
          {isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
          {!isLoading && !error && reviews.length === 0 && (filtered ? (
            <p className="text-sm text-muted-foreground">{filter === 'check' && !platform ? 'Nothing to check.' : 'No reviews like that.'}</p>
          ) : (
            <EmptyPage icon={MessageSquare} title="No reviews yet" text="Fetch them from Google, bring a file, or type in what a guest told you. Then pick the ones your website shows.">
              {canManage && <Btn kind="main" onClick={() => setAdding(true)}>Add reviews</Btn>}
            </EmptyPage>
          ))}
          <div className="space-y-3">
            {reviews.map(r => (
              <Review key={r.id} review={r} withVenue={every} canManage={canManage}
                busy={act.isPending} error={act.variables?.id === r.id ? act.error : null}
                onPatch={patch => decide(r.id, () => api.patch('/reviews/' + r.id, patch))}
                onDelete={() => decide(r.id, () => api.delete('/reviews/' + r.id))} />
            ))}
          </div>
          {reviews.length === PAGE && <p className="text-sm text-muted-foreground">These are the newest {PAGE}. Narrow the list to see others.</p>}
        </div>
      </div>
      {canManage && adding && <AddReviews venues={venues} venueId={venueId} onClose={() => setAdding(false)} onChanged={refresh} />}
    </div>
  )
}

export default inRole('website', 'Reviews', Reviews)
