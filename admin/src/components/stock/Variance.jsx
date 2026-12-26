// src/components/stock/Variance.jsx
//
// The Stock page's Variance tab (inventory phase 6a, docs/INVENTORY.md 8.1):
// a venue's period (the one running since its latest full count, to now, or
// one between two full counts, open or closed). First what it cost: what can't
// be explained against the group's band, food cost actual and by the recipes,
// drink cost the same. Then every item, what is missing most in pounds first,
// flagged by the band: what was used, what sales took by their recipes
// (theoretical), its waste, what can't be explained and what that is worth.
// Tapping an item shows why it may be (explain_variance), its figures and what
// each count found, and lets Stock manage mark it reviewed. By venue: one item
// across the group's venues. Key items: what key-item counts give between each
// pair of counts. Closing and reopening a period are Stock manage (reopening
// needs a note). Every figure is the API's (shared/variance.js); nothing is
// worked out here. A positive unexplained is stock that is missing.
//
//   Variance({ venueId, askedPeriod, canManage, onGo })
//   API GET /api/stock/venues/:id/periods, /variance?period=, /variance/items/:itemId,
//       /variance/key, GET /api/stock/variance/by-venue, POST /api/stock/periods/:id/close,
//       /reopen, /items/:itemId/review

import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, ChevronRight, ClipboardList, Lock, LockOpen, Scale } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { useLeaveQuestion, useUnsavedWork } from '@/components/layout/leaveGuard'
import { Ask, Btn, Chip, Drawer, EmptyPage, ErrorNote, Field, Modal, Pick, Section, Segmented, btnCls, inputCls } from '@/components/kit'
import { HowItWorks, Spinner, StockHead, dayWords, pounds, qty, useStockMeta, when } from '@/components/stock/shared'
import { count, periodName, periodState, varianceSays } from '@/components/stock/stockWords'

const VIEWS = [{ value: 'items', label: 'By item' }, { value: 'venues', label: 'By venue' }, { value: 'key', label: 'Key items' }]
const NOT_KNOWN = 'Not known yet'
const pct = (n, places = 1) => (n == null ? NOT_KNOWN : (Math.round(n * 10 ** places) / 10 ** places).toFixed(places) + '%')
const points = n => (n == null ? NOT_KNOWN : (n > 0 ? '+' : '') + (Math.round(n * 100) / 100).toFixed(2) + ' points')
/** "3 kg missing", "200 g over", "Nothing". */
const missing = (n, unit) => (n == null ? 'Not counted' : !n ? 'Nothing' : qty(Math.abs(n), unit) + (n > 0 ? ' missing' : ' over'))
const signed = (n, unit) => (n == null ? NOT_KNOWN : (n > 0 ? '+' : n < 0 ? '-' : '') + qty(Math.abs(n), unit))

function Flag({ row }) {
  if (!row.flagged) return null
  return <span data-testid="variance-flag"><Chip tone="late">{row.flag_why === 'gain' ? 'Too much over' : 'Too much missing'}</Chip></span>
}

function Reviewed({ row }) {
  return row.reviewed ? <span data-testid="variance-reviewed"><Chip tone="done">Reviewed</Chip></span> : null
}

/** Close a period (asks first), or reopen it with a note. */
function PeriodActions({ data, venueId }) {
  const api = useApi()
  const qc = useQueryClient()
  const [asking, setAsking] = useState(null)
  const [note, setNote] = useState('')
  const id = data.period?.id
  const done = () => { setAsking(null); setNote(''); qc.invalidateQueries({ queryKey: ['stock', venueId] }) }
  const close = useMutation({ mutationFn: () => api.post(`/stock/periods/${id}/close`, {}), onSuccess: done })
  const reopen = useMutation({ mutationFn: () => api.post(`/stock/periods/${id}/reopen`, { note }), onSuccess: done })
  useEffect(() => { setAsking(null); setNote('') }, [id])
  if (!data.can_close && !data.can_reopen) return null
  const ask = what => { close.reset(); reopen.reset(); setAsking(what) }
  return (
    <>
      {asking === 'close' ? (
        <div data-testid="variance-close-ask" className="basis-full">
          <Ask testid="variance-close" danger={false} title="Close this period?" yes="Yes, close it" no="Keep it open"
            text="Its figures stay as they are now, like a Z report. Sales that arrive late count in the next period."
            busy={close.isPending} error={close.error} onYes={() => close.mutate()} onNo={() => setAsking(null)} />
        </div>
      ) : data.can_close ? <Btn onClick={() => ask('close')} data-testid="variance-close"><Lock className="w-4 h-4" />Close the period</Btn>
        : <Btn onClick={() => ask('reopen')} data-testid="variance-reopen"><LockOpen className="w-4 h-4" />Open it again</Btn>}
      {asking === 'reopen' && (
        <Modal title="Open this period again?" onClose={() => setAsking(null)} dirty={!!note.trim()} saving={reopen.isPending} testid="variance-reopen-ask"
          footer={<>
            <Btn kind="main" busy={reopen.isPending} disabled={note.trim().length < 3} onClick={() => reopen.mutate()} data-testid="variance-reopen-yes">Open it again</Btn>
            <Btn onClick={() => setAsking(null)}>Keep it closed</Btn>
          </>}>
          <p className="text-sm">Its days are worked out again from the sales, with the late ones in them, and its figures can change until it is closed again.</p>
          <Field label="Why">
            <textarea className={cn(inputCls, 'h-24 py-2')} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. A delivery was booked in late" data-testid="variance-reopen-note" />
          </Field>
          <ErrorNote error={reopen.error} />
        </Modal>
      )}
    </>
  )
}

function Figure({ label, value, sub, tone, testid }) {
  return (
    <div className="rounded-xl border bg-background px-4 py-3 flex-1 min-w-[10rem]" data-testid={testid}>
      <span className="block text-[13px] text-muted-foreground">{label}</span>
      <span className={cn('block font-extrabold tabular-nums', value === NOT_KNOWN || value === 'No sales' ? 'text-base text-muted-foreground' : 'text-xl', tone)}>{value}</span>
      {sub && <span className="block text-[13px] text-muted-foreground">{sub}</span>}
    </div>
  )
}

function FoodCost({ data }) {
  const fc = data.food_cost
  if (!fc) {
    return <p className="text-sm text-muted-foreground" data-testid="variance-food-cost-hidden">Food cost is a share of sales, so it needs View on Costing and on Till reports.</p>
  }
  // Actual food cost only once every item sales used has an actual: until then it would be a few items against all of them.
  const dc = data.drink_cost
  const band = data.band
  const uncounted = [fc.complete === false && fc.uncounted_used, dc?.complete === false && dc.uncounted_used]
  // With nothing counted at the start and the end the API's share is 0: not known, never "all explained".
  const none = data.totals?.counted === 0
  // A share of no sales is nothing to wait for.
  const share = (n, net) => (net === 0 ? 'No sales' : pct(n))
  return (
    <div className="space-y-3">
      {band?.unexplained_pct != null && (
        <div className="flex flex-wrap gap-2">
          <Figure label="Not explained, as a share of sales" value={none ? NOT_KNOWN : pct(band.unexplained_pct, 2)} tone={band.over && 'text-red-700'} testid="variance-band"
            sub={none ? 'Your limit is ' + band.band_pct + '% of food and drink sales' : (band.over ? 'Over' : 'Inside') + ' your limit of ' + band.band_pct + '% of food and drink sales'} />
          <Figure label="Net food sales" value={fc.net_food_pence == null ? NOT_KNOWN : pounds(fc.net_food_pence / 100)} testid="variance-net"
            sub={data.late_food_pence ? pounds(data.late_food_pence / 100) + ' of food and drink sales came in late' : null} />
        </div>
      )}
      <div className="flex flex-wrap gap-2" data-testid="variance-food-cost">
        <Figure label="Food cost, what was used" value={share(fc.actual_pct, fc.net_food_pence)} sub={fc.actual_value != null ? pounds(fc.actual_value) + ' of food' : null} testid="variance-actual-pct" />
        <Figure label="Food cost by the recipes" value={share(fc.theoretical_pct, fc.net_food_pence)} sub={fc.theoretical_value != null ? pounds(fc.theoretical_value) + ' of food' : null} testid="variance-theoretical-pct" />
        <Figure label="The gap" value={fc.net_food_pence === 0 ? 'No sales' : points(fc.gap_pts)} testid="variance-gap" />
      </div>
      {dc && (
        <div className="flex flex-wrap gap-2" data-testid="variance-drink-cost">
          <Figure label="Drink cost, what was used" value={share(dc.actual_pct, dc.net_drink_pence)} sub={dc.actual_value != null ? pounds(dc.actual_value) + ' of drinks' : null} testid="variance-drink-actual-pct" />
          <Figure label="Drink cost by the recipes" value={share(dc.theoretical_pct, dc.net_drink_pence)} sub={dc.theoretical_value != null ? pounds(dc.theoretical_value) + ' of drinks' : null} />
          <Figure label="The gap" value={dc.net_drink_pence === 0 ? 'No sales' : points(dc.gap_pts)} sub={dc.net_drink_pence == null ? null : pounds(dc.net_drink_pence / 100) + ' net drink sales'} />
        </div>
      )}
      {uncounted[0] !== false && (
        <p className="text-sm text-muted-foreground" data-testid="variance-food-cost-partial">
          What was used in food is known once every item sales took is counted at the start and the end of the period. {count(uncounted[0], 'item isn\'t', 'items aren\'t')} yet.
          {data.period?.current ? ' It shows when the next full count is approved.' : ' Count everything in each full count, so the next period has it.'}
        </p>
      )}
      {uncounted[1] !== false && (
        <p className="text-sm text-muted-foreground" data-testid="variance-drink-cost-partial">What was used in drinks is known once every item drinks took is counted at the start and the end of the period. {count(uncounted[1], 'item isn\'t', 'items aren\'t')} yet.</p>
      )}
    </div>
  )
}

/** The items of a period, what is missing most first. A row opens the item. */
function ItemList({ data, only, onOpen }) {
  const values = data.rows.some(r => 'unexplained_value' in r)
  const rows = only && data.flagged ? data.rows.filter(r => r.flagged) : data.rows
  const th = 'sticky -top-1 z-10 bg-muted px-3 py-2.5 text-[13px] font-semibold text-right align-bottom first:text-left first:pl-4 first:rounded-tl-xl last:rounded-tr-xl'
  const td = 'px-3 py-2.5 text-right tabular-nums whitespace-nowrap'
  return (
    <div data-testid="variance-items">
      {!rows.length ? <p className="text-sm text-muted-foreground">No stock moved in this period.</p> : (
        <div className="rounded-xl border bg-background">
          <table className="w-full text-sm border-separate border-spacing-0">
            <thead>
              <tr><th className={th}>Item</th><th className={th}>Used</th><th className={th}>Sales took</th><th className={th}>Wasted</th><th className={th}>Not explained</th>{values && <th className={th}>Worth</th>}<th className={th}><span className="sr-only">Open</span></th></tr>
            </thead>
            <tbody>
              {rows.map(r => (
                <tr key={r.item_id} onClick={() => onOpen(r)} data-testid="variance-item" data-item={r.name} data-flagged={r.flagged ? 'yes' : 'no'}
                  className="cursor-pointer hover:bg-muted touch-manipulation [&>td]:border-t">
                  <td className="pl-4 pr-3 py-1">
                    {/* kit-ok: the name opens the item, as a tap anywhere on its row does */}
                    <button type="button" className="min-h-[48px] w-full text-left touch-manipulation">
                      <span className="block font-semibold">{r.name}</span>
                      {(r.flagged || r.reviewed || r.late || r.adjusted) ? (
                        <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <Flag row={r} /><Reviewed row={r} />
                          {r.adjusted ? <span className="text-[13px] text-muted-foreground">Adjusted {signed(r.adjusted, r.base_unit)}</span> : null}
                          {r.late ? <span className="text-[13px] text-muted-foreground" data-testid="variance-late">Has late sales in it</span> : null}
                        </span>
                      ) : null}
                    </button>
                  </td>
                  <td className={td}>{r.actual == null ? <span className="text-muted-foreground">Not counted</span> : qty(r.actual, r.base_unit)}</td>
                  <td className={td}>{qty(r.theoretical, r.base_unit)}</td>
                  <td className={td}>{r.waste ? qty(r.waste, r.base_unit) : ''}</td>
                  <td className={cn(td, 'font-semibold', r.unexplained > 0 && r.flagged && 'text-red-700')} data-testid="variance-unexplained">{r.unexplained == null ? '' : missing(r.unexplained, r.base_unit)}</td>
                  {values && <td className={td}>{r.unexplained_value == null ? '' : pounds(Math.abs(r.unexplained_value))}</td>}
                  <td className="pr-3 w-6"><ChevronRight className="w-4 h-4 text-muted-foreground" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

/** One item: what can't be explained, why it may be, its figures, what each count found, the review. */
function ItemDrawer({ venueId, periodId, row, onClose }) {
  const api = useApi()
  const qc = useQueryClient()
  const navigate = useNavigate()
  const leave = useLeaveQuestion()
  const q = periodId ? '?period=' + periodId : '?period=current'
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', venueId, 'variance-item', row.item_id, periodId || 'current'],
    queryFn: () => api.get(`/stock/venues/${venueId}/variance/items/${row.item_id}${q}`),
  })
  const [note, setNote] = useState('')
  // Taking a review back deletes it and its note: asked first (design rule 6).
  const [undoAsk, setUndoAsk] = useState(false)
  const review = useMutation({
    mutationFn: reviewed => api.post(`/stock/periods/${periodId}/items/${row.item_id}/review`, { reviewed, note: note.trim() || null }),
    onSuccess: () => { setUndoAsk(false); setNote(''); qc.invalidateQueries({ queryKey: ['stock', venueId] }) },
  })
  const r = data?.row || row
  const u = r.base_unit
  const reviewed = review.data ? review.data.reviewed : r.reviewed
  const holds = !!note.trim() && !review.isPending
  useUnsavedWork(holds)
  const line = (label, value, testid, strong) => (
    <div className={cn('flex justify-between gap-3 py-2 text-sm', strong && 'font-semibold')} data-testid={testid}><span className={strong ? '' : 'text-muted-foreground'}>{label}</span><span className="tabular-nums text-right">{value}</span></div>
  )
  const money = v => (v == null ? '' : ', ' + pounds(Math.abs(v)))
  // Where each piece is put right: the Stock page at this venue (an item's history when no tab), else the page as it is.
  const link = page => (!page.startsWith('/stock') ? page
    : page + (page.includes('?') ? '&' : '?') + 'venue=' + venueId + (page.includes('tab=') ? '' : '&item=' + row.item_id))
  const known = r.unexplained != null
  return (
    <Drawer title={row.name} subtitle="In this period" onClose={onClose} dirty={holds} wide>
      <ErrorNote error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-2xl font-extrabold tabular-nums" data-testid="variance-item-unexplained">{known ? (r.unexplained ? missing(r.unexplained, u) + money(r.unexplained_value) : 'Everything is explained') : 'Not counted at the start and the end of the period yet'}</p>
        <Flag row={r} />
      </div>
      <Section title="Why it may be">
        {isLoading ? <Spinner /> : (data?.evidence || []).map(e => (
          <div key={e.kind} className="text-sm flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="variance-evidence" data-kind={e.kind}>
            <span className="flex-1 min-w-[14rem]"><span className="block font-semibold">{e.label}</span><span className="block">{e.text}</span><span className="block text-[13px] text-muted-foreground">{e.fix}</span></span>
            {e.page && (
              <Link to={link(e.page)} className={btnCls('plain')} onClick={ev => { if (holds) { ev.preventDefault(); leave(() => navigate(link(e.page))) } }}>
                Open it<ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </div>
        ))}
        {data && !data.evidence.length && <p className="text-sm">Nothing on record points at a cause. Count it again, or watch how its dishes are made.</p>}
      </Section>
      {data?.can_review && (
        <Section title={reviewed ? 'Reviewed' : 'When you have looked into it'}>
          {reviewed ? (
            <>
              <p className="text-sm" data-testid="variance-reviewed-by">Reviewed by {reviewed.by} {when(reviewed.at)}{reviewed.note ? ': ' + reviewed.note : '.'}</p>
              {undoAsk ? (
                <div data-testid="variance-unreview-ask">
                  <Ask testid="variance-unreview" title="Take the review back?" text={(reviewed.note ? 'Its note goes too. ' : '') + 'The item shows as not reviewed again.'} yes="Yes, take it back" no="Keep the review"
                    busy={review.isPending} error={review.error} onYes={() => review.mutate(false)} onNo={() => setUndoAsk(false)} />
                </div>
              ) : <Btn kind="quiet" className="-ml-3" onClick={() => { review.reset(); setUndoAsk(true) }} data-testid="variance-unreview">Not reviewed after all</Btn>}
            </>
          ) : (
            <>
              <Field label="What you found (optional)">
                <input className={inputCls} value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. Portions were too big on Saturday" data-testid="variance-review-note" />
              </Field>
              <Btn kind="main" busy={review.isPending} onClick={() => review.mutate(true)} data-testid="variance-review">Mark as reviewed</Btn>
              <ErrorNote error={review.error} />
            </>
          )}
        </Section>
      )}
      <Section title="The figures" bodyClass="divide-y space-y-0">
        {line('At the start', r.opening == null ? 'Not counted' : qty(r.opening, u), 'variance-opening')}
        {line('Delivered', qty(r.received, u))}
        {r.transfers_in ? line('In from other venues, or from an item merged into it', qty(r.transfers_in, u)) : null}
        {r.transfers_out ? line('Sent to other venues or merged into another item, with what was lost on the way', qty(r.transfers_out, u)) : null}
        {r.returns ? line('Returned to suppliers', qty(r.returns, u), 'variance-returns') : null}
        {r.made ? line('Made here', qty(r.made, u), 'variance-made') : null}
        {r.prepped ? line('Used to make batches', qty(r.prepped, u), 'variance-prepped') : null}
        {line('At the end', r.closing == null ? 'Not counted' : qty(r.closing, u))}
        {line('So this was used', r.actual == null ? NOT_KNOWN : qty(r.actual, u), 'variance-actual', true)}
        {line('Sales took, by their recipes' + (r.late ? ' (late sales ' + qty(r.late, u) + ')' : ''), qty(r.theoretical, u), 'variance-theoretical')}
        {line('Used beyond that (the variance)', r.variance == null ? NOT_KNOWN : signed(r.variance, u) + money(r.variance_value))}
        {line('Wasted', qty(r.waste || 0, u))}
        {r.adjusted ? line('Adjusted', signed(r.adjusted, u)) : null}
        {line('Not explained', known ? missing(r.unexplained, u) + money(r.unexplained_value) : NOT_KNOWN, null, true)}
        {r.share_pct != null ? line('As a share of food and drink sales', Math.abs(r.share_pct) + '%', 'variance-share') : null}
      </Section>
      {data?.intervals?.length > 0 && (
        <Section title="Between its counts" bodyClass="p-0">
          <div className="divide-y" data-testid="variance-intervals">
            {data.intervals.map(i => (
              <div key={i.from} className="flex flex-wrap gap-2 px-4 py-2.5 text-sm">
                <span className="flex-1 min-w-[10rem]">{when(i.from)} to {when(i.to)}</span>
                <span className="tabular-nums font-semibold">{missing(i.unexplained, u)}{money(i.unexplained_value)}</span>
              </div>
            ))}
          </div>
        </Section>
      )}
    </Drawer>
  )
}

/** One item at every venue: its latest period at each, or the one running since its last full count. */
function ByVenue({ items, sees }) {
  const api = useApi()
  const [itemId, setItemId] = useState(items[0]?.item_id || '')
  const [which, setWhich] = useState('latest')
  useEffect(() => { if (!itemId && items[0]) setItemId(items[0].item_id) }, [items])
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', 'variance-by-venue', itemId, which],
    queryFn: () => api.get(`/stock/variance/by-venue?item=${itemId}&which=${which}`),
    enabled: !!itemId,
  })
  const list = useMemo(() => [...items].sort((a, b) => a.name.localeCompare(b.name)), [items])
  return (
    <div className="space-y-3" data-testid="variance-by-venue">
      <div className="flex flex-wrap items-center gap-2">
        <Pick value={itemId} onChange={setItemId} label="Item" data-testid="variance-by-venue-item" className="min-w-[14rem]" options={list.map(i => ({ value: i.item_id, label: i.name }))} />
        <Segmented value={which} onChange={setWhich} label="Which period" options={[{ value: 'latest', label: 'Latest period' }, { value: 'current', label: 'Since the last full count' }]} />
      </div>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : data && (
        <div className="rounded-xl border bg-background divide-y overflow-hidden">
          {data.venues.map(v => (
            <div key={v.venue_id} className="flex flex-wrap items-center gap-3 px-4 py-2.5 min-h-[56px] text-sm" data-testid="variance-venue" data-venue={v.venue}>
              <span className="flex-1 min-w-[10rem]"><span className="block font-semibold">{v.venue}</span><span className="block text-[13px] text-muted-foreground">{v.period ? periodName(v.period, dayWords) : 'No full count yet'}</span></span>
              {v.row && <Flag row={v.row} />}
              <span className="tabular-nums font-semibold text-right">{!v.row ? (v.period ? 'Not used here' : '') : missing(v.row.unexplained, data.item.base_unit)}{v.row && sees && v.row.unexplained_value ? ', ' + pounds(Math.abs(v.row.unexplained_value)) : ''}</span>
            </div>
          ))}
        </div>
      )}
      {!items.length && <p className="text-sm text-muted-foreground">No stock moved in this period, so there is no item to compare.</p>}
    </div>
  )
}

/** Key items between their counts (the last two weeks). */
function KeyItems({ venueId }) {
  const api = useApi()
  const { data, isLoading, error } = useQuery({ queryKey: ['stock', venueId, 'variance-key'], queryFn: () => api.get(`/stock/venues/${venueId}/variance/key`) })
  return (
    <div className="space-y-4" data-testid="variance-key">
      <p className="text-sm text-muted-foreground">What each key-item count found since the one before it, for the last two weeks. Count them every day and these are daily figures.</p>
      <ErrorNote error={error} />
      {isLoading ? <Spinner /> : (data?.items || []).map(i => (
        <Section key={i.item_id} title={i.name} bodyClass="p-0">
          <div className="divide-y">
            {i.intervals.map(x => (
              <div key={x.from} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm" data-testid="variance-key-row">
                <span className="flex-1 min-w-[12rem]"><span className="block">{when(x.from)} to {when(x.to)}</span><span className="block text-[13px] text-muted-foreground">Sales took {qty(x.theoretical, i.base_unit)}</span></span>
                <Flag row={x} />
                <span className="tabular-nums font-semibold">{missing(x.unexplained, i.base_unit)}{x.unexplained_value ? ', ' + pounds(Math.abs(x.unexplained_value)) : ''}</span>
              </div>
            ))}
          </div>
        </Section>
      ))}
      {data && !data.items.length && <p className="text-sm">No key-item count was approved here in the last two weeks.</p>}
    </div>
  )
}

export default function Variance({ venueId, askedPeriod = null, canManage, onGo }) {
  const api = useApi()
  const { data: meta } = useStockMeta(venueId)
  const [periodId, setPeriodId] = useState(askedPeriod || null)
  const [view, setView] = useState('items')
  const [only, setOnly] = useState(false)
  const [open, setOpen] = useState(null)
  useEffect(() => { setPeriodId(askedPeriod || null); setOpen(null) }, [venueId, askedPeriod])
  const periods = useQuery({ queryKey: ['stock', venueId, 'periods'], queryFn: () => api.get(`/stock/venues/${venueId}/periods`) })
  const q = periodId ? '?period=' + periodId : ''
  const { data, isLoading, error } = useQuery({
    queryKey: ['stock', venueId, 'variance', periodId || 'default'],
    queryFn: () => api.get(`/stock/venues/${venueId}/variance${q}`),
    retry: false,
  })
  const choices = useMemo(() => [
    ...(periods.data?.current ? [{ value: '', label: periodName(periods.data.current, dayWords) }] : []),
    ...(periods.data?.periods || []).map(p => ({ value: p.id, label: periodName(p, dayWords) + (p.unreviewed ? ', ' + p.unreviewed + ' to review' : '') })),
  ], [periods.data])
  const none = error?.body?.code === 'no_count'
  const p = data?.period
  const state = p && periodState(p, when)
  return (
    <div className="space-y-4" data-testid="stock-variance">
      <StockHead says={none ? 'What should be on the shelf against what is.' : varianceSays(data)} />
      {!none && <ErrorNote error={error || periods.error} />}
      {none ? (
        <EmptyPage icon={Scale} title="It starts with a full count" testid="variance-none"
          text="Count everything once and the first period runs from there. Your next full count then shows what was used, what sales explain and what is missing.">
          {meta?.can_count && <Btn kind="main" onClick={() => onGo({ tab: 'counts' })}><ClipboardList className="w-4 h-4" />Count stock</Btn>}
        </EmptyPage>
      ) : (
        <>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              {choices.length > 0 && <Pick value={periodId || (p && !p.current ? p.id : '')} onChange={v => { setPeriodId(v || null); setOpen(null) }} label="Period" data-testid="variance-period" options={choices} className="min-w-[18rem]" />}
              {state && <Chip tone={state.tone}>{state.label}</Chip>}
              {data && canManage && <PeriodActions data={data} venueId={venueId} />}
            </div>
            {state && <p className="text-sm text-muted-foreground" data-testid="variance-period-state">{state.text}</p>}
          </div>
          {isLoading ? <Spinner /> : data && (
            <>
              <FoodCost data={data} />
              <div className="flex flex-wrap items-center gap-2">
                <Segmented value={view} onChange={setView} options={VIEWS} label="Shown" testid="variance-view" />
                {view === 'items' && data.flagged > 0 && (
                  <Segmented value={only ? 'flagged' : 'all'} onChange={v => setOnly(v === 'flagged')} label="Which items" className="ml-auto"
                    options={[{ value: 'all', label: 'Every item' }, { value: 'flagged', label: 'Flagged ' + data.flagged, testid: 'variance-only-flagged' }]} />
                )}
              </div>
              {view === 'items' && <ItemList data={data} only={only} onOpen={setOpen} />}
              {view === 'venues' && <ByVenue items={data.rows} sees={data.sees_values} />}
              {view === 'key' && <KeyItems venueId={venueId} />}
              <HowItWorks>
                <p>What was used is the count at the start, plus what came in, less what went out and the count at the end. What sales took is what they should have used by their recipes, also called theoretical.</p>
                <p>Used beyond that is the variance. Waste and adjustments explain their part of it. The rest is not explained: portions that are too big, stock that went missing, a wrong count, a recipe that is out.</p>
                <p>An item is flagged when what isn&apos;t explained is over both your limits: {data.settings?.item_pct}% of what sales took, and {pounds(data.settings?.item_pounds)}. Settings has the limits.</p>
              </HowItWorks>
            </>
          )}
        </>
      )}
      {open && <ItemDrawer key={open.item_id} venueId={venueId} periodId={p?.current ? null : p?.id} row={open} onClose={() => setOpen(null)} />}
    </div>
  )
}
