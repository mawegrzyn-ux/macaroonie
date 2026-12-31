// src/components/recipes/SoldMargins.jsx
//
// Menu margins' Sold tab (inventory phase 5, docs/INVENTORY.md 7 and 8.2):
// what was really sold at a venue (or every venue) over some days, from
// usage from sales (dish_cost_days: each sale costed by the recipe its venue,
// revenue stream and order type used, with its options and a meal deal's
// picks), by section and dish: units, net of VAT, theoretical cost, GP and
// cost %, against the targets only where every unit was costed; the same by
// order type and by revenue stream. GP and cost % are over the sales that
// were costed, and the page says how much of the sales that is. Worked out by
// soldMargins() in shared/costing.js on the server. Net, GP, cost % and the
// bands are sales, so they need till reports view too: the server leaves them
// out without it (sees_sales false) and so do the tables. The days start as
// the server's own (the last 7 up to yesterday).
//
//   SoldMargins({ venues, venueId, onVenue, tell })   the venue is the page's;
//   tell(words) puts the tab's sentence in the page's header.
//   API GET /api/menu-margins/sold?venue_id=&from=&to=

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { Receipt } from 'lucide-react'
import { useApi } from '@/lib/api'
import { cn } from '@/lib/utils'
import { EmptyPage, ErrorNote, Field, Note, Pick, Segmented } from '@/components/kit'
import { Fold, Waiting, penceText, pctText } from '@/components/recipes/shared'
import { CostPct, DayRange, FigureTable, Figures, GroupRow, cellCls, useTell } from './marginParts'
import { moneyWords, qtyWords, soldLine, soldSays } from './marginWords'

const BY = [{ value: 'dish', label: 'By dish' }, { value: 'section', label: 'By section' }, { value: 'order_type', label: 'By order type' }, { value: 'stream', label: 'By revenue stream' }]
const FIRST = { dish: 'Dish', section: 'Section', order_type: 'Order type', stream: 'Revenue stream' }

export default function SoldMargins({ venues = [], venueId = '', onVenue, tell }) {
  const api = useApi()
  const [range, setRange] = useState(null)   // the days picked; none: the last 7, the server's
  const [by, setBy] = useState('dish')
  const q = new URLSearchParams({ ...(venueId ? { venue_id: venueId } : {}), ...(range || {}) }).toString()
  const { data, isLoading, error, isPlaceholderData } = useQuery({
    queryKey: ['menu-margins', 'sold', q], queryFn: () => api.get('/menu-margins/sold' + (q ? '?' + q : '')), placeholderData: prev => prev,
  })
  useTell(tell, data && !isPlaceholderData ? soldSays(data, venues.find(v => v.id === venueId)?.name) : ' ')
  const days = range || (data ? { from: data.from, to: data.to } : null)
  const bySection = useMemo(() => {
    const m = new Map()
    for (const d of data?.dishes || []) {
      const k = d.section_id || 'none'
      if (!m.has(k)) m.set(k, [])
      m.get(k).push(d)
    }
    return (data?.sections || []).map(s => ({ ...s, dishes: m.get(s.section_id || 'none') || [] }))
  }, [data])
  const t = data?.total
  const sales = !!data?.sees_sales
  const rows = !data ? [] : by === 'order_type' ? data.order_types.map(s => ({ ...s, key: s.id || 'none', name: s.name || 'No order type' }))
    : by === 'stream' ? data.streams.map(s => ({ ...s, key: s.id || 'none', name: s.name || 'No revenue stream' }))
      : data.sections.map(s => ({ ...s, key: s.section_id || 'none', name: s.section || 'No section' }))
  const head = [{ label: FIRST[by] }, { label: 'Sold', right: true }, ...(sales ? [{ label: 'Before VAT', right: true }] : []), { label: 'Cost', right: true },
    ...(sales ? [{ label: 'Gross profit', right: true }, { label: 'Cost %', right: true }] : [])]
  return (
    <div className="space-y-4" data-testid="margins-sold">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Venue"><Pick value={venueId} label="Venue" className="max-w-[15rem]" onChange={onVenue} data-testid="sold-venue"
          options={[{ value: '', label: 'Every venue' }, ...venues.map(v => ({ value: v.id, label: v.name }))]} /></Field>
        <Field label="Days" group>
          <DayRange days={days} onChange={setRange} picked={range ? 'own' : 'last-7'} testid="sold-days" quick={[{ key: 'last-7', label: 'Last 7 days', days: null }]} />
        </Field>
      </div>
      <ErrorNote error={error} />
      {data?.training_note && <Note tone="info" testid="training-note">{data.training_note}.</Note>}
      {isLoading && <Waiting />}
      {data && !data.dishes.length && (
        <EmptyPage icon={Receipt} title="Nothing sold on these days" text="Sales from the till, the kiosk and online ordering show here a few minutes after they are taken. Try other days." />
      )}
      {data && data.dishes.length > 0 && (
        <div className={cn('space-y-4', isPlaceholderData && 'opacity-60')}>
          <Figures testid="sold-total" items={[
            { key: 'qty', value: qtyWords(t.qty), label: 'sold' },
            sales && { key: 'net', value: moneyWords(t.net_pence), label: 'taken before VAT' },
            { key: 'cost', value: t.cost_pence == null ? 'Not known' : moneyWords(t.cost_pence), label: 'of ingredients, by the recipes' },
            sales && { key: 'gp', value: t.gp_pence == null ? 'Not known' : moneyWords(t.gp_pence), label: 'gross profit' },
            sales && { key: 'pct', value: t.cost_pct == null ? 'Not known' : pctText(t.cost_pct), label: 'cost %' },
          ].filter(Boolean)} />
          {t.uncosted_qty > 0 && (
            <Note testid="sold-covers">
              {qtyWords(t.uncosted_qty)} of the {qtyWords(t.qty)} sold couldn&apos;t be costed.
              {sales && t.costed_share_pct != null && ' Gross profit and cost % cover ' + moneyWords(t.costed_net_pence) + ' of the ' + moneyWords(t.net_pence) + ' taken (' + pctText(t.costed_share_pct) + ').'}
              {' '}Give those dishes a recipe: they say &quot;not costed&quot; below.
            </Note>
          )}
          <Segmented value={by} onChange={setBy} options={BY} label="Show it" testid="sold-by" />
          <FigureTable head={head} testid="sold-table">
            {by === 'dish' ? bySection.map(s => (
              <tbody key={s.section_id || 'none'}>
                <GroupRow cols={head.length} title={s.section || 'No section'} says={qtyWords(s.qty) + ' sold'} />
                {s.dishes.map(d => <SoldRow key={d.dish_id || d.name} r={d} sales={sales} />)}
              </tbody>
            )) : <tbody>{rows.map(r => <SoldRow key={r.key} r={r} sales={sales} />)}</tbody>}
          </FigureTable>
        </div>
      )}
      <Fold id="sold-how" title="How this is worked out" says={data?.worked_out_at ? 'From what the till sold, worked out ' + new Date(data.worked_out_at).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + '.' : 'From what the till sold.'}>
        <p className="text-sm">
          Each dish sold is costed by the recipe its venue, revenue stream and order type used, with its options and a meal deal&apos;s picks, at what
          was paid for its items then. It is worked out every few minutes.
        </p>
        <p className="text-sm">
          {sales
            ? 'What was taken is after discounts, with the VAT out. Gross profit and cost % are over the sales that could be costed. A dish says whether it is on target only once every one sold is costed.'
            : 'Sales, gross profit and cost % are the till\'s figures. They need the till reports in your role as well, so only what sold and what it cost show here.'}
        </p>
      </Fold>
    </div>
  )
}

function SoldRow({ r, sales }) {
  const left = soldLine(r)
  return (
    <tr className="border-b" data-testid="sold-row" data-name={r.name} data-band={r.band || 'none'}>
      <td className="py-1 pr-2 align-top">
        {r.dish_id
          ? <Link to={'/recipes?tab=dishes&dish=' + r.dish_id} className="font-semibold hover:underline min-h-[48px] inline-flex items-center touch-manipulation">{r.name}</Link>
          : <span className={cn('block font-semibold pt-2.5', !left && 'pb-2.5')}>{r.name}</span>}
        {left && <span className="block text-amber-900 pb-1">{left}</span>}
      </td>
      <td className={cn(cellCls, 'pt-3.5')}>{qtyWords(r.qty)}</td>
      {sales && <td className={cn(cellCls, 'pt-3.5')}>{penceText(r.net_pence)}</td>}
      <td className={cn(cellCls, 'pt-3.5', !sales && 'pr-0')}>{r.cost_pence == null ? 'Not known' : penceText(r.cost_pence)}</td>
      {sales && <td className={cn(cellCls, 'pt-3.5')}>{r.gp_pence == null ? 'Not known' : penceText(r.gp_pence)}</td>}
      {sales && <td className={cn(cellCls, 'pt-3.5 pr-0')}><CostPct pct={r.cost_pct} band={r.band} /></td>}
    </tr>
  )
}
