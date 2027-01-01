// src/components/stock/Usage.jsx
//
// The Stock page's Usage tab (inventory phase 5, docs/INVENTORY.md 7): what
// sales took off stock at the venue over some days (up to 31). First what to
// look at: the dishes sold without a full recipe (what took nothing off, or
// not all of it) with why and how to fix each. Then the items, or the days,
// with how much came from the till, kiosks, online orders, other tills, GloriaFood and
// remakes; then the dishes the kitchen made again, and what was left out (open items, services). How it is worked out, up to
// when, and working the days out again (Stock manage) are behind a tap at the
// end: the job works the last 14 days out every few minutes.
//
//   Usage({ venueId, canManage })   API GET /api/stock/venues/:id/usage?from=&to=,
//                                   POST /api/stock/venues/:id/usage/recompute

import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Loader2, RefreshCw } from 'lucide-react'
import { useApi } from '@/lib/api'
import { addDay } from '@/components/staff/shared'
import { Ask, Btn, DateButton, ErrorNote, Note, Section, Segmented, btnCls } from '@/components/kit'
import { HowItWorks, Spinner, StockHead, pounds, qty, when } from '@/components/stock/shared'
import { count, dayName, daysWords, usageSays } from '@/components/stock/stockWords'
import { USAGE_CHANNELS } from '@shared/costing.js'

// Inside a sentence: "all from other tills".
const CHANNELS = { ...Object.fromEntries(Object.entries(USAGE_CHANNELS).map(([k, v]) => [k, v.toLowerCase()])), gloriafood: 'GloriaFood' }
const CHANNEL_KEYS = Object.keys(USAGE_CHANNELS)
const LEFT_OUT = { open: 'Typed in on the till, not a dish', service: 'A service, so it needs no recipe', gone: 'No longer on a menu, and no recipe known' }
const FEW = 5

/** Each channel's part of a quantity, in words: "till 4 each, online 1 each". */
function ChannelSplit({ channels, unit }) {
  const parts = Object.entries(channels || {}).filter(([, v]) => Number(v)).sort((a, b) => CHANNEL_KEYS.indexOf(a[0]) - CHANNEL_KEYS.indexOf(b[0]))
  if (!parts.length) return null
  return (
    <span className="block text-[13px] text-muted-foreground" data-testid="usage-channels">
      {parts.length === 1 ? 'all from ' + (CHANNELS[parts[0][0]] || parts[0][0]) : parts.map(([k, v]) => (CHANNELS[k] || k) + ' ' + qty(v, unit)).join(', ')}
    </span>
  )
}

function Used({ r, values, testid, item }) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5 min-h-[52px] text-sm" data-testid={testid} data-item={item}>
      <span className="flex-1 min-w-0"><span className="block font-semibold">{r.name}</span><ChannelSplit channels={r.channels} unit={r.base_unit} /></span>
      <span className="tabular-nums font-semibold text-right">{qty(r.qty_base, r.base_unit)}</span>
      {values && <span className="tabular-nums w-20 text-right">{r.value == null ? '' : pounds(r.value)}</span>}
    </div>
  )
}

export default function Usage({ venueId, canManage }) {
  const api = useApi()
  const qc = useQueryClient()
  const [picked, setPicked] = useState(null)   // { from, to }, or null for the API's own (the last 7 days)
  const [view, setView] = useState('items')
  const [asking, setAsking] = useState(false)
  const [every, setEvery] = useState(false)
  const q = picked ? '?from=' + picked.from + '&to=' + picked.to : ''
  const { data, isLoading, error, isFetching, isPlaceholderData } = useQuery({
    queryKey: ['stock', venueId, 'usage', q],
    queryFn: () => api.get(`/stock/venues/${venueId}/usage${q}`),
    enabled: !!venueId, placeholderData: keepPreviousData,
  })
  const range = picked || (data ? { from: data.from, to: data.to } : null)
  const recompute = useMutation({
    mutationFn: days => api.post(`/stock/venues/${venueId}/usage/recompute`, days),
    onSuccess: () => { setAsking(false); qc.invalidateQueries({ queryKey: ['stock', venueId] }) },
  })
  const span = range ? Math.round((Date.parse(range.to) - Date.parse(range.from)) / 86400000) + 1 : 0
  const tooLong = data && span > data.max_days
  const values = !!data?.sees_values
  const byDay = useMemo(() => {
    const m = new Map()
    for (const r of data?.by_day || []) {
      if (!m.has(r.day)) m.set(r.day, [])
      m.get(r.day).push(r)
    }
    return [...m.entries()].sort((a, b) => b[0].localeCompare(a[0]))
  }, [data])
  const marks = useMemo(() => new Map((data?.days || []).map(d => [d.day, d])), [data])
  const set = changes => { setPicked({ ...range, ...changes }); setAsking(false); recompute.reset() }
  const quick = data && [{ value: 'day', label: 'Today', from: data.today }, { value: 'week', label: 'Last 7 days', from: addDay(data.today, -6) }]
  const uncosted = data?.uncosted || []
  // Other days than the ones in the boxes are never shown as theirs: the last figures stay, greyed, while the new ones come.
  const stale = isPlaceholderData || tooLong
  return (
    <div className="space-y-4" data-testid="stock-usage">
      <StockHead says={isPlaceholderData || error ? '' : usageSays(data)} />
      <div className="flex flex-wrap items-center gap-2">
        <DateButton value={range?.from} max={range?.to || data?.today} onChange={v => set({ from: v })} label="From" dateFormat="EEE d MMM" />
        <span className="text-sm text-muted-foreground">to</span>
        <DateButton value={range?.to} min={range?.from} max={data?.today} onChange={v => set({ to: v })} label="To" dateFormat="EEE d MMM" />
        {quick && <Segmented label="Days" options={quick} value={range?.to === data.today ? quick.find(x => x.from === range.from)?.value : null}
          onChange={v => set({ from: quick.find(x => x.value === v).from, to: data.today })} />}
        {isFetching && !isLoading && <Loader2 className="w-4 h-4 animate-spin text-muted-foreground" />}
      </div>
      {tooLong ? <Note>That is {span} days. Pick {data.max_days} or fewer.</Note> : <ErrorNote error={error} />}
      {data?.last_error && <Note tone="late">Working out what sales took off failed at the last try, so these figures may be behind. It tries again every few minutes.</Note>}
      {data?.dirty_from && <Note tone="info">A recipe or a setting changed. The days from {dayName(data.dirty_from)} are being worked out again, and show here in a few minutes.</Note>}

      {isLoading ? <Spinner /> : data && (
        <div className={stale ? 'space-y-4 opacity-50' : 'space-y-4'}>
          {uncosted.length > 0 ? (
            <Section title={'To fix: ' + count(uncosted.length, 'dish', 'dishes') + ' sold without a full recipe'} hint="What was sold took nothing off stock, or not all of it, so stock looks fuller than it is." bodyClass="p-0">
              <div className="divide-y" data-testid="usage-uncosted">
                {uncosted.slice(0, every ? undefined : FEW).map(u => (
                  <div key={u.dish_id || u.name} className="px-4 py-3 text-sm flex flex-wrap items-center gap-x-3 gap-y-2" data-testid="usage-uncosted-row" data-name={u.name}>
                    <span className="flex-1 min-w-[14rem]">
                      <span className="block font-semibold">{u.name}</span>
                      <span className="block text-[13px] text-muted-foreground">{[u.qty > 0 && (u.uncosted_qty === u.qty ? u.qty + ' sold' : u.uncosted_qty + ' of ' + u.qty + ' sold'), u.remade_qty > 0 && u.remade_qty + ' made again'].filter(Boolean).join(', ')}, {u.channels.filter(c => c !== 'remake' || u.channels.length === 1).map(c => CHANNELS[c] || c).join(', ')}</span>
                      {u.gaps.map(g => <span key={g.text} className="block text-[13px]"><span className="text-amber-800">{g.text}.</span>{g.fix ? ' ' + g.fix : ''}</span>)}
                    </span>
                    {u.dish_id && <Link to={'/recipes?tab=dishes&dish=' + u.dish_id} className={btnCls('plain')}>Open the dish<ArrowRight className="w-4 h-4" /></Link>}
                    {!u.dish_id && u.gaps.some(g => String(g.reason).startsWith('gloriafood') || (g.reason === 'map' && u.channels.includes('gloriafood'))) && <Link to="/integrations/mapping?connection=gloriafood" className={btnCls('plain')}>GloriaFood mapping<ArrowRight className="w-4 h-4" /></Link>}
                    {!u.dish_id && u.channels.includes('delivery') && <Link to="/integrations/mapping?connection=delivery_apps" className={btnCls('plain')}>Delivery apps mapping<ArrowRight className="w-4 h-4" /></Link>}
                    {!u.dish_id && u.channels.includes('imported') && <Link to="/integrations/mapping" className={btnCls('plain')}>Item mapping<ArrowRight className="w-4 h-4" /></Link>}
                  </div>
                ))}
                {uncosted.length > FEW && !every && <div className="p-2"><Btn kind="quiet" onClick={() => setEvery(true)}>Show all {uncosted.length}</Btn></div>}
              </div>
            </Section>
          ) : data.items.length > 0 && <Note tone="done">Every dish sold on these days took its recipe off stock.</Note>}

          <Section title="What sales took off" bodyClass={view === 'items' ? 'p-0' : 'p-4 space-y-4'}
            actions={<Segmented value={view} onChange={setView} label="Shown" options={[{ value: 'items', label: 'By item' }, { value: 'days', label: 'By day' }]} testid="usage-view" />}>
            {view === 'items' ? (
              <div className="divide-y" data-testid="usage-items">
                {data.items.map(i => <Used key={i.item_id} r={i} values={values} testid="usage-item" item={i.name} />)}
                {!data.items.length && <p className="p-4 text-sm text-muted-foreground">{data.days.length ? 'Sales took nothing off stock on these days.' : 'These days haven\'t been worked out yet. Look again in a few minutes.'}</p>}
              </div>
            ) : (
              <div className="space-y-4" data-testid="usage-days">
                {byDay.map(([d, rows]) => (
                  <div key={d}>
                    <h3 className="text-sm font-extrabold mb-1">{dayName(d)}{marks.get(d) && <span className="ml-2 text-[13px] font-normal text-muted-foreground">worked out {when(marks.get(d).computed_at)}</span>}</h3>
                    <div className="divide-y rounded-xl border bg-background">{rows.map(r => <Used key={r.item_id} r={r} values={values} testid="usage-day-item" />)}</div>
                  </div>
                ))}
                {!byDay.length && <p className="text-sm text-muted-foreground">Sales took nothing off stock on these days.</p>}
              </div>
            )}
          </Section>

          {data.remakes?.length > 0 && (
            <Section title="Made again by the kitchen" hint="Remakes from the kitchen screens. What they used is in the figures above. Don't log them as waste as well." bodyClass="p-0">
              <div className="divide-y" data-testid="usage-remakes">
                {data.remakes.map(r => (
                  <div key={r.dish_id || r.name} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="flex-1 min-w-0 font-semibold">{r.name}</span>
                    <span className="tabular-nums">{r.qty} made again</span>
                    {values && <span className="tabular-nums w-20 text-right">{r.cost == null ? '' : pounds(r.cost)}</span>}
                  </div>
                ))}
              </div>
            </Section>
          )}

          {data.left_out.length > 0 && (
            <Section title="Left out" hint="Sold, but not something stock is taken off for." bodyClass="p-0">
              <div className="divide-y" data-testid="usage-left-out">
                {data.left_out.map(l => (
                  <div key={l.reason + l.name} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                    <span className="flex-1 min-w-0"><span className="block font-semibold">{l.name}</span><span className="block text-[13px] text-muted-foreground">{LEFT_OUT[l.reason] || l.reason}</span></span>
                    <span className="tabular-nums">{l.qty} sold</span>
                  </div>
                ))}
              </div>
            </Section>
          )}

          <HowItWorks testid="usage-note">
            <p>Each dish sold takes its recipe off stock, and so does one the kitchen makes again. {count(data.days.reduce((s, d) => s + d.lines, 0), 'line')} sold on these days, {data.days.reduce((s, d) => s + d.uncosted_lines, 0)} of them without a full recipe.</p>
            {data.note && <p>{data.note}</p>}
            {data.last_error && <p className="text-[13px] text-muted-foreground">What the last try said: {data.last_error}</p>}
            {canManage && data.can_recompute && range && !tooLong && (asking ? (
              <div data-testid="usage-recompute-ask">
                <Ask testid="usage-recompute" danger={false} title={'Work out ' + (span === 1 ? dayName(range.from) : daysWords(range.from, range.to)) + ' again?'}
                  text={'It goes by the sales and recipes as they are now, in place of what is kept for ' + (span === 1 ? 'that day.' : 'those ' + span + ' days.')} yes="Yes, work it out again"
                  busy={recompute.isPending} error={recompute.error} onYes={() => recompute.mutate(range)} onNo={() => setAsking(false)} />
              </div>
            ) : (
              <Btn onClick={() => { recompute.reset(); setAsking(true) }} data-testid="usage-recompute"><RefreshCw className="w-4 h-4" />Work these days out again</Btn>
            ))}
            {recompute.data && <Note tone="done" testid="usage-recomputed">Worked out again: {count(recompute.data.days, 'day')}, {count(recompute.data.lines, 'line')} sold.</Note>}
          </HowItWorks>
        </div>
      )}
    </div>
  )
}
