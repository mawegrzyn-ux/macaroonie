// src/components/texts/SentTexts.jsx: every text at the venue in the bar, newest
// first: whether it arrived, and why not. A number and its words are kept for 90 days.

import { useInfiniteQuery } from '@tanstack/react-query'
import { Loader2, MessageSquareText } from 'lucide-react'
import { useApi } from '@/lib/api'
import { Btn, Chip, EmptyPage, ErrorNote } from '@/components/kit'
import { KINDS } from '@shared/texts.js'
import { STATUS, textsText, why } from './textWords'

const when = at => new Date(at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

export function SentTexts({ venueId }) {
  const api = useApi()
  const q = useInfiniteQuery({
    queryKey: ['texts-log', venueId], initialPageParam: null, refetchInterval: 30_000,
    queryFn: ({ pageParam }) => api.get('/texts/log?venue_id=' + venueId + (pageParam ? '&before=' + pageParam : '')),
    getNextPageParam: last => (last.length === 100 ? last[99].id : undefined),
  })
  const rows = q.data?.pages.flat() || []
  return (
    <div className="space-y-3">
      <ErrorNote error={q.error} />
      {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      {q.data && !rows.length && <EmptyPage icon={MessageSquareText} title="Nothing sent yet" text="Texts show here as they go out, with whether each one arrived." />}
      {rows.length > 0 && (
        <ul className="divide-y rounded-xl border bg-background overflow-hidden" data-testid="texts-log">
          {rows.map(r => (
            <li key={r.id} className="px-4 py-3 flex flex-wrap items-start gap-x-4 gap-y-1" data-status={r.status}>
              <span className="w-28 shrink-0 pt-0.5"><Chip tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Chip></span>
              <span className="flex-1 min-w-[14rem]">
                <span className="block text-sm"><strong>{KINDS[r.kind]?.label || r.kind}</strong>{r.to_phone ? ' to ' + r.to_phone : ', number no longer kept'}</span>
                {why(r) && <span className="block text-sm">{why(r)}</span>}
                {r.body && <span className="block text-sm text-muted-foreground break-words">{r.body}</span>}
              </span>
              <span className="text-sm text-muted-foreground text-right shrink-0 tabular-nums">{when(r.sent_at || r.created_at)}{r.parts > 1 && <span className="block">{textsText(r.parts)}</span>}</span>
            </li>
          ))}
        </ul>
      )}
      {q.hasNextPage && <Btn busy={q.isFetchingNextPage} onClick={() => q.fetchNextPage()}>Show more</Btn>}
    </div>
  )
}
