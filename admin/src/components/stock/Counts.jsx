// src/components/stock/Counts.jsx
//
// The Stock page's Counts tab (inventory phase 4a): the count being taken and
// those waiting for approval first, then starting one (a full count, or key
// items from a list; Stock use), then the last 30. A count opened is the page:
// CountSheet while it is counted, CountReview after. The opened count is in
// the address (?count=), so Today's cards open it. StartCount is the phone's
// count page's too (pages/mobile/MobileStockCount.jsx).
//
//   Counts({ venueId, countId, onOpenCount })
//   API GET/POST /api/stock/venues/:venueId/counts, GET /api/stock/key-lists

import { lazy, Suspense, useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react'
import { useApi } from '@/lib/api'
import { useLeaveQuestion } from '@/components/layout/leaveGuard'
import { Btn, EmptyPage, ErrorNote, Field, Pick, Section, Segmented } from '@/components/kit'
import { CountStatus, COUNT_KINDS, Spinner, StockHead, useCounts, useStockMeta, when } from '@/components/stock/shared'
import { COUNT_WHAT, count, countName, countsSays } from '@/components/stock/stockWords'

const CountSheet = lazy(() => import('@/components/stock/CountSheet'))

export { useCounts }

/** Start a count: full, or key items from one of the group's lists. */
export function StartCount({ venueId, onStarted }) {
  const api = useApi()
  const qc = useQueryClient()
  const [kind, setKind] = useState('full')
  const [listId, setListId] = useState('')
  const lists = useQuery({ queryKey: ['stock', 'key-lists', venueId], queryFn: () => api.get('/stock/key-lists?venue=' + venueId) })
  const list = lists.data?.find(l => l.id === listId) || lists.data?.[0]
  const start = useMutation({
    mutationFn: () => api.post(`/stock/venues/${venueId}/counts`, kind === 'key' ? { kind, key_list_id: list?.id } : { kind }),
    onSuccess: c => { qc.invalidateQueries({ queryKey: ['stock', venueId, 'counts'] }); onStarted(c.id) },
    // Someone started one a moment ago: there is one sheet at a time, so carry on with theirs.
    onError: err => { if (err.body?.code === 'open_count' && err.body.count_id) onStarted(err.body.count_id) },
  })
  const noLists = kind === 'key' && lists.data && !lists.data.length
  return (
    <Section title="Start a count">
      <div className="space-y-4" data-testid="stock-start">
        <div className="space-y-2">
          <Segmented value={kind} onChange={setKind} testid="stock-start-kind" label="What to count"
            options={[{ value: 'full', label: COUNT_KINDS.full.label }, { value: 'key', label: COUNT_KINDS.key.label }]} />
          <p className="text-sm text-muted-foreground">{COUNT_WHAT[kind]}</p>
        </div>
        {kind === 'key' && (noLists ? <p className="text-sm">There are no key-item lists yet. Someone with Manage on Stock makes them on the Stock page, Settings.</p> : (
          <Field label="Which list">
            <Pick value={list?.id || ''} onChange={setListId} label="Which list" data-testid="stock-start-list" className="w-full max-w-sm"
              options={(lists.data || []).map(l => ({ value: l.id, label: l.name + ', ' + count(l.items.length, 'item') }))} />
          </Field>
        ))}
        <Btn kind="main" busy={start.isPending} disabled={kind === 'key' && !list} onClick={() => start.mutate()} data-testid="stock-start-go">
          <ClipboardList className="w-4 h-4" />Start counting
        </Btn>
        {start.error?.body?.code !== 'open_count' && <ErrorNote error={start.error || (kind === 'key' ? lists.error : null)} />}
      </div>
    </Section>
  )
}

/** A count in a list; the whole row opens it. `action` is what tapping it does next, in words. */
export function CountRow({ c, onOpen, action }) {
  const who = c.approved_by ? 'approved by ' + c.approved_by : c.submitted_by ? 'sent in by ' + c.submitted_by : c.started_by ? 'started by ' + c.started_by : ''
  return (
    // kit-ok: a whole row that opens a count
    <button type="button" onClick={onOpen} data-testid="stock-count-row" data-status={c.status}
      className="w-full flex items-center gap-3 px-4 py-2 min-h-[64px] text-left hover:bg-muted touch-manipulation">
      <span className="flex-1 min-w-0">
        <span className="block text-sm font-semibold">{countName(c)}</span>
        <span className="block text-[13px] text-muted-foreground">{[when(c.counted_at), count(c.items, 'item'), who].filter(Boolean).join(', ')}</span>
      </span>
      <CountStatus status={c.status} />
      {action && <span className="text-sm font-semibold hidden sm:inline">{action}</span>}
      <ChevronRight className="w-4 h-4 text-muted-foreground shrink-0" />
    </button>
  )
}

export default function Counts({ venueId, countId, onOpenCount }) {
  const qc = useQueryClient()
  // A count's lines save one by one while it is open: back from it, the list and To do first ask again how far it is.
  useEffect(() => {
    if (!countId) return undefined
    return () => { qc.invalidateQueries({ queryKey: ['stock', venueId, 'counts'] }) }
  }, [qc, countId, venueId])
  const { data: meta } = useStockMeta(venueId)
  const { data, isLoading, error } = useCounts(venueId)
  // Lines that didn't get to the server are still on the sheet: going back asks first.
  const leave = useLeaveQuestion()
  if (countId) {
    return (
      <Suspense fallback={<Spinner />}>
        <CountSheet key={countId} countId={countId} venueId={venueId} onClose={() => onOpenCount(null)}
          back={<Btn onClick={() => leave(() => onOpenCount(null))} data-testid="stock-count-back"><ChevronLeft className="w-4 h-4" />All counts</Btn>} />
      </Suspense>
    )
  }
  const counts = data || []
  const draft = counts.find(c => c.status === 'draft')
  const open = counts.filter(c => c.status === 'draft' || c.status === 'submitted')
  const past = counts.filter(c => !open.includes(c))
  const can = !!meta?.can_count
  return (
    <div className="space-y-4" data-testid="stock-counts">
      <StockHead says={countsSays(data, when)}>
        {draft && <Btn kind="main" onClick={() => onOpenCount(draft.id)} data-testid="stock-count-carry-on"><ClipboardList className="w-4 h-4" />{can ? 'Carry on counting' : 'Look at the count'}</Btn>}
      </StockHead>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : (
        <div className="space-y-4" data-testid="stock-count-list">
          {open.length > 0 && (
            <Section title="Not finished" bodyClass="p-0">
              <div className="divide-y">
                {open.map(c => <CountRow key={c.id} c={c} onOpen={() => onOpenCount(c.id)} action={c.status === 'draft' ? (can ? 'Carry on' : 'Look') : 'Review'} />)}
              </div>
            </Section>
          )}
          {can && data && !draft && <StartCount venueId={venueId} onStarted={onOpenCount} />}
          {past.length > 0 ? (
            <Section title="Past counts" bodyClass="p-0">
              <div className="divide-y">{past.map(c => <CountRow key={c.id} c={c} onOpen={() => onOpenCount(c.id)} />)}</div>
            </Section>
          ) : data && !open.length && !can && <EmptyPage icon={ClipboardList} title="No counts here yet" text="Someone with Use on Stock can take one. On hand starts from an item's first count." />}
        </div>
      )}
    </div>
  )
}
