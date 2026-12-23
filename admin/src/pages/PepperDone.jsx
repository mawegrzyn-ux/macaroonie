// src/pages/PepperDone.jsx
//
// Done by Pepper (/pepper/done, Pepper-first step 4e; reports/AI first back
// office strategy.md "For review"): the changes Pepper made, from its audit
// (GET /api/ai/done). Each row says what it was, when, who for, what the card
// showed (before and after where the tool could say), how it went, and Undo
// while it is still open on the person's own changes (POST
// /api/ai/actions/:id/undo, the chat card's own Undo). Filtered by venue and
// day; the person's own by default, everyone's for a manager of Pepper.
// Listed by time only: Pepper doesn't rank or count people
// (docs/PEPPER_FIRST.md 13, decision 8). Loaded on demand (rule 24):
// admin/src/routes/pepper.jsx. Also For review's second tab (pages/Review.jsx,
// step 5c) with `embedded`: no page header and no scroll container of its own.
// The words are components/ai/pepperWords.js.
import { useEffect, useState } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { format, parseISO } from 'date-fns'
import { ListChecks, ChevronLeft, ChevronRight, Loader2, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { usePermission } from '@/hooks/usePermission'
import { inRole } from '@/components/InRole'
import { ASSISTANT_NAME } from '@shared/assistant.js'
import { BeforeAfter } from '@/components/ai/ActionCard'
import { clock, doneSentence, doneState, doneWho } from '@/components/ai/pepperWords'
import { Btn, Chip, DateButton, EmptyPage, ErrorNote, IconBtn, PageHeader, Pick, Segmented } from '@/components/kit'

const todayIso = () => format(new Date(), 'yyyy-MM-dd')
const shiftDay = (d, n) => { const x = parseISO(d); x.setDate(x.getDate() + n); return format(x, 'yyyy-MM-dd') }

function PepperDone({ embedded = false }) {
  const api = useApi()
  const qc = useQueryClient()
  const { canManage } = usePermission('ai_assistant')
  const [venueId, setVenueId] = useState('')
  const [day, setDay] = useState(todayIso)
  const [who, setWho] = useState('mine')
  const [now, setNow] = useState(() => Date.now())
  // Undo buttons go when their time is up.
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t) }, [])

  const { data: venues = [] } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const params = new URLSearchParams({ who, ...(venueId ? { venue_id: venueId } : {}), ...(day ? { day } : {}) })
  const { data, isLoading, error } = useQuery({
    queryKey: ['pepper-done', who, venueId, day],
    queryFn: () => api.get('/ai/done?' + params.toString()),
  })
  const undo = useMutation({
    // An Undo that couldn't put it back comes back as the card with why, not as an error.
    mutationFn: async ({ card }) => {
      const r = await api.post(`/ai/actions/${card}/undo`, {})
      const why = r?.items?.find(i => i.type === 'action' && i.id === card)?.undo_error
      if (why) throw new Error('Not undone, so the change stays. ' + why)
      return r
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['pepper-done'] })
      qc.invalidateQueries({ queryKey: ['ai-conversation'] })
    },
  })
  const rows = data?.rows ?? []
  const everyone = who === 'all'
  const today = todayIso()
  const says = data ? doneSentence(rows, { everyone, day, today, venue: venues.find(v => v.id === venueId)?.name }) : null

  const body = (
    <div className="max-w-4xl space-y-4">
      <div className="flex flex-wrap items-center gap-2" data-testid="done-filters">
        <div className="flex items-center gap-1">
          <IconBtn icon={ChevronLeft} label="The day before" onClick={() => setDay(d => shiftDay(d || today, -1))} />
          <DateButton label="Day" value={day} max={today} onChange={setDay} placeholder="Every day" text={day === today ? 'Today' : undefined} testid="done-day" />
          <IconBtn icon={ChevronRight} label="The day after" disabled={!day || day >= today} onClick={() => setDay(d => shiftDay(d, 1))} />
        </div>
        {day ? <Btn kind="quiet" onClick={() => setDay('')}>Every day</Btn> : <Btn kind="quiet" onClick={() => setDay(today)}>Today</Btn>}
        {venues.length > 1 && (
          <Pick label="Venue" value={venueId} onChange={setVenueId} data-testid="done-venue"
            options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} />
        )}
        {canManage && (
          <Segmented label="Whose changes" value={who} onChange={setWho}
            options={[{ value: 'mine', label: 'Mine', testid: 'done-who-mine' }, { value: 'all', label: 'Everyone\'s', testid: 'done-who-all' }]} />
        )}
      </div>
      {embedded && says && rows.length > 0 && <p className="text-sm">{says}</p>}

      {isLoading ? <Loader2 className="w-5 h-5 animate-spin text-muted-foreground my-8" aria-label="Loading" />
        : error ? <ErrorNote error={error} />
        : !rows.length ? (
          <EmptyPage icon={ListChecks} title={says.replace(/\.$/, '')} testid="done-empty"
            text="What it changes, once you say yes to it, shows here.">
            {day && <Btn onClick={() => setDay('')}>See every day</Btn>}
          </EmptyPage>
        ) : (
          <>
            <ul className="rounded-xl border bg-background divide-y overflow-hidden" data-testid="done-list">
              {rows.map(r => <DoneRow key={r.id} row={r} day={day} now={now} undo={undo} />)}
            </ul>
            <p className="text-sm text-muted-foreground">
              Undo shows for 10 minutes, on your own changes that have one. After that, change it back on its page or ask {ASSISTANT_NAME} to.
              {rows.length >= 200 && ' These are the last 200: pick a day to see older ones.'}
            </p>
          </>
        )}
    </div>
  )
  if (embedded) return body
  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title={'Done by ' + ASSISTANT_NAME} says={says} />
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">{body}</div>
    </div>
  )
}

function DoneRow({ row, day, now, undo }) {
  const state = doneState(row)
  const open = row.card_id && row.undo_until && new Date(row.undo_until).getTime() > now
  const mine = undo.variables?.row === row.id
  return (
    <li className="px-4 py-3 space-y-2" data-testid="done-row" data-tool={row.tool}>
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="flex-1 min-w-[14rem]">
          <p className="text-sm font-semibold">{row.label}</p>
          <p className="text-sm text-muted-foreground">{doneWho(row, { day })}</p>
        </div>
        <Chip tone={state.tone}>{state.label}</Chip>
      </div>
      {(row.title || row.lines?.length > 0) && (
        <div className="text-sm">
          {row.title && <p>{row.title}</p>}
          {row.lines?.slice(0, 6).map((l, i) => <p key={i} className="break-words text-muted-foreground">{l}</p>)}
        </div>
      )}
      <BeforeAfter before={row.before} after={row.after} done />
      {row.message && <p className={cn('text-sm', !row.ok && 'text-red-700')}>{row.message}</p>}
      {open && (
        <Btn busy={undo.isPending && mine} disabled={undo.isPending} onClick={() => undo.mutate({ card: row.card_id, row: row.id })} data-testid="done-undo">
          <Undo2 className="w-4 h-4" /> Undo <span className="font-normal text-muted-foreground">until {clock(row.undo_until)}</span>
        </Btn>
      )}
      {mine && undo.error && <ErrorNote error={undo.error} />}
    </li>
  )
}

export default inRole('ai_assistant', 'Done by ' + ASSISTANT_NAME, PepperDone)
