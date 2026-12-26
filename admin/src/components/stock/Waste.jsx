// src/components/stock/Waste.jsx
//
// The Stock page's Waste tab (inventory phase 4b, docs/INVENTORY.md 6.3):
// logging waste first (WasteForm, Stock use), then a trading day's waste with
// the till's voids marked wasted among it (read only: the till is their
// record, and they are never entered again), each with how much, its reason
// and WRAP kind, who and when, what it took off stock, its photo and, with
// Costing view, its value; then the last seven days by reason, kind, item or
// person. An entry is undone on its trading day by whoever logged it (or Stock
// manage); after that day Stock manage reverses it, a new entry dated with it
// (each asks first). WasteList is the phone's list too.
//
//   Waste({ venueId, askedDay, picked })   askedDay: a trading day to open on (?date=: a report's
//   row), picked: the entry it picks out (?waste=)
//   API GET /api/stock/venues/:id/waste?day=, /waste/summary, POST /api/stock/waste/:id/undo | /reverse

import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Image as ImageIcon, Undo2 } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { addDay } from '@/components/staff/shared'
import { Ask, Btn, Chip, DateButton, ErrorNote, IconBtn, Note, Section, Segmented, btnCls } from '@/components/kit'
import { HowItWorks, KindBadge, Spinner, StockHead, pounds, qty, useStockMeta, useWasteDay, when } from '@/components/stock/shared'
import { count, dayName, daysWords, names, wasteAmount, wasteSays } from '@/components/stock/stockWords'
import WasteForm from '@/components/stock/WasteForm'

export { useWasteDay }

/** One entry: what, how much, why; what it took off; undo or reverse (asks first) where the person may. */
function WasteRow({ e, values, act, picked }) {
  const [asking, setAsking] = useState(null)
  const ref = useRef(null)
  // The entry a report's row opened: picked out, and scrolled to once.
  useEffect(() => { if (picked) ref.current?.scrollIntoView?.({ block: 'center' }) }, [picked])
  const off = !!e.undone_at
  return (
    <div className={cn('px-4 py-3 text-sm space-y-1.5', picked && 'bg-amber-50')} data-testid="waste-row" data-kind={e.kind} data-name={e.name} data-picked={picked ? 'yes' : undefined} ref={ref}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={cn('flex-1 min-w-[10rem]', off && 'text-muted-foreground line-through')}><span className="font-semibold">{e.name}</span>, {wasteAmount(e)}</span>
        {e.kind === 'till_void' && <Chip testid="waste-till-void">Voided on the till{e.check_number ? ', check ' + e.check_number : ''}</Chip>}
        {e.reverses_id && <Chip>Reversal</Chip>}
        {e.reversed && <Chip>Reversed</Chip>}
        {off && <Chip testid="waste-undone">Undone</Chip>}
        <KindBadge kind={e.reason_kind} />
        {values && <span className="tabular-nums font-semibold w-16 text-right">{e.value == null ? '' : pounds(e.value)}</span>}
      </div>
      <p className="text-[13px] text-muted-foreground">
        {e.reason}{e.note ? ': ' + e.note : ''}. {when(e.at)}{e.by ? ' by ' + e.by : ''}{off ? ', undone' + (e.undone_by ? ' by ' + e.undone_by : '') : ''}.
      </p>
      {e.items.length > 0 && e.what !== 'item' && (
        <p className="text-[13px] text-muted-foreground" data-testid="waste-items">Took off {names(e.items.map(i => qty(Math.abs(i.qty_base), i.base_unit) + ' of ' + i.name), 20)}.</p>
      )}
      {e.gaps.map(g => <p key={g} className="text-[13px] text-amber-800" data-testid="waste-row-gap">{g}</p>)}
      {values && !off && e.unvalued > 0 && (
        <p className="text-[13px] text-muted-foreground" data-testid="waste-row-partial">
          {e.value == null ? 'No value: nothing in it has a price paid at this venue yet.' : 'The value leaves out ' + (e.unvalued === 1 ? 'an item' : e.unvalued + ' items') + ' with no price paid at this venue yet.'}
        </p>
      )}
      {(e.photo_url || ((e.can_undo || e.can_reverse) && !asking)) && (
        <div className="flex flex-wrap items-center gap-1 -ml-3">
          {(e.can_undo || e.can_reverse) && !asking && (
            <Btn kind="quiet" onClick={() => { act.reset(); setAsking(e.can_undo ? 'undo' : 'reverse') }} data-testid={e.can_undo ? 'waste-undo' : 'waste-reverse'}>
              <Undo2 className="w-4 h-4" />{e.can_undo ? 'Undo' : 'Reverse'}
            </Btn>
          )}
          {e.photo_url && <a href={e.photo_url} target="_blank" rel="noreferrer" className={btnCls('quiet')} data-testid="waste-row-photo"><ImageIcon className="w-4 h-4" />Photo</a>}
        </div>
      )}
      {asking && (
        <Ask title={asking === 'undo' ? 'Undo this waste?' : 'Reverse this waste?'}
          text={asking === 'undo' ? 'It goes back on stock, and the entry stays in the list as undone.' : 'Its day is over, so a second entry on the same day puts it back on stock. Both stay in the list.'}
          yes={<span data-testid="waste-confirm">{asking === 'undo' ? 'Yes, undo it' : 'Yes, reverse it'}</span>} no="Keep it"
          busy={act.isPending} error={act.error} onNo={() => setAsking(null)} onYes={() => act.mutate({ id: e.id, what: asking }, { onSuccess: () => setAsking(null) })} />
      )}
    </div>
  )
}

/** A day's entries, newest first, with undo and reverse. */
export function WasteList({ venueId, data, phone = false, picked = null }) {
  const api = useApi()
  const qc = useQueryClient()
  const act = useMutation({
    mutationFn: ({ id, what }) => api.post(`/stock/waste/${id}/${what}`, {}),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['stock', venueId] }),
  })
  const entries = data?.entries || []
  return (
    <div className="divide-y" data-testid="waste-rows">
      {entries.map(e => <WasteRow key={e.kind + e.id} e={e} values={!!data?.sees_values} act={act} picked={picked === e.id} />)}
      {!entries.length && <p className="p-4 text-sm text-muted-foreground">{phone ? 'Nothing wasted here today so far.' : 'Nothing wasted on this day.'}</p>}
    </div>
  )
}

const BY = [
  { value: 'reason', label: 'By reason' }, { value: 'kind', label: 'By kind' }, { value: 'item', label: 'By item' }, { value: 'person', label: 'By person' },
]

/** The last seven days added up. */
function WeekSummary({ venueId, to }) {
  const api = useApi()
  const [by, setBy] = useState('reason')
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', venueId, 'waste-summary', by, to || ''],
    queryFn: () => api.get(`/stock/venues/${venueId}/waste/summary?by=${by}` + (to ? '&to=' + to : '')),
    enabled: !!venueId,
  })
  const values = data?.value != null
  return (
    <Section title={data ? 'Seven days, ' + daysWords(data.from, data.to) : 'Seven days'}
      hint={data && (data.entries ? count(data.entries, 'entry', 'entries') + (data.till_voids ? ', ' + data.till_voids + ' of them voided on the till' : '') + (data.value ? ', worth ' + pounds(data.value) : '') + '.' : 'Nothing wasted in these days.')}>
      <div className="space-y-3" data-testid="waste-summary">
        <Segmented value={by} onChange={setBy} options={BY} label="Added up by" testid="waste-summary-by" />
        <ErrorNote error={error} />
        {isLoading ? <Spinner /> : data?.rows.length > 0 && (
          <div className="divide-y rounded-xl border bg-background">
            {data.rows.map(r => (
              <div key={r.key} className="flex items-center gap-3 px-4 py-2 text-sm min-h-[48px]" data-testid="waste-summary-row">
                <span className="flex-1 min-w-0">{by === 'kind' ? <KindBadge kind={r.key} /> : <span className="font-semibold">{r.label}</span>}</span>
                <span className="text-[13px] text-muted-foreground text-right">{r.qty != null && by === 'item' ? qty(r.qty, r.unit) + ', ' : ''}{r.entries === 1 ? 'once' : r.entries + ' times'}</span>
                {values && <span className="tabular-nums font-semibold w-16 text-right">{r.value == null ? '' : pounds(r.value)}</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    </Section>
  )
}

const aDay = d => (/^\d{4}-\d{2}-\d{2}$/.test(d || '') ? d : null)

export default function Waste({ venueId, askedDay = null, picked = null }) {
  const meta = useStockMeta(venueId)
  const [day, setDay] = useState(aDay(askedDay))
  useEffect(() => { if (aDay(askedDay)) setDay(askedDay) }, [askedDay])
  const { data, isLoading, error } = useWasteDay(venueId, day)
  const shown = day || data?.today
  const last = !shown || shown >= data?.today
  return (
    <div className="space-y-4" data-testid="stock-waste">
      <StockHead says={wasteSays(data)} />
      {/* A shared device logs waste only at its own venue (the API's venue_problem). */}
      {data?.venue_problem ? <Note testid="waste-venue-problem">{data.venue_problem}</Note>
        : meta.data?.can_count && <Section title="Log waste"><div className="max-w-2xl"><WasteForm venueId={venueId} /></div></Section>}
      <Section title={!shown || shown === data?.today ? 'Wasted today' : 'Wasted on ' + dayName(shown)} bodyClass="p-0" actions={(
        <span className="flex items-center gap-1">
          <IconBtn icon={ChevronLeft} label="The day before" onClick={() => shown && setDay(addDay(shown, -1))} />
          <DateButton value={shown} max={data?.today} onChange={setDay} label="Trading day" dateFormat="EEE d MMM" />
          <IconBtn icon={ChevronRight} label="The day after" disabled={last} onClick={() => !last && setDay(addDay(shown, 1))} />
        </span>
      )}>
        {error && <div className="p-4"><ErrorNote error={error} /></div>}
        {isLoading ? <div className="px-4"><Spinner /></div> : data && (
          <>
            {data.by_kind.length > 1 && (
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 border-b" data-testid="waste-by-kind">
                {data.by_kind.map(k => (
                  <span key={k.key} className="inline-flex items-center gap-1.5 text-sm"><KindBadge kind={k.key} />{k.value ? pounds(k.value) : k.entries === 1 ? 'once' : k.entries + ' times'}</span>
                ))}
              </div>
            )}
            <WasteList venueId={venueId} data={data} picked={picked} />
          </>
        )}
      </Section>
      <WeekSummary venueId={venueId} to={shown} />
      <HowItWorks label="What counts as waste">
        <p>Dishes voided on the till and marked wasted are listed by themselves. They are already taken off stock, so never log them again.</p>
        <p>A prep batch or a dish is taken off as its items, by its recipe. The value is what this venue paid for them.</p>
        <p>Whoever logged an entry can undo it the same trading day. After that, someone with Manage on Stock can reverse it.</p>
      </HowItWorks>
    </div>
  )
}
