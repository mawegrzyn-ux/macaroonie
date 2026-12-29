// src/pages/Orders.jsx
//
// Online orders (/orders, web_orders module): the live orders board for a
// venue and day, pause / sold out, a sales report, and Transactions (every
// online sale, GloriaFood included, with its tender:
// components/orders/TransactionsReport.jsx). The board and its pieces live in
// components/orders/shared.jsx (also used by the mobile module); what the
// page says about the day is components/orders/orderWords.js.
//
// ?order=<id> opens that order (a report's row links here: lib/linked.js),
// on its venue and day.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight, Settings2, Ban, Loader2, BadgePercent, ShoppingBag } from 'lucide-react'
import { useApi } from '@/lib/api'
import { OrderBoard, OrderDetailModal, AvailabilityModal, PauseButton, HoursButton, HoursNotice, useOrders, money, todayIn } from '@/components/orders/shared'
import { boardSentence, methodWords, shortDay, waiting } from '@/components/orders/orderWords'
import { Btn, DateButton, EmptyPage, ErrorNote, IconBtn, Note, PageHeader, Section, Segmented, Tabs, ViewOnly, btnCls } from '@/components/kit'
import { inRole } from '@/components/InRole'
import { usePermission } from '@/hooks/usePermission'
import { usePepperPage } from '@/lib/pepperPage'
import { useDeepLink } from '@/lib/deepLink'
import { TransactionsReport } from '@/components/orders/TransactionsReport'
import { useLinked } from '@/lib/linked'
import { retryUnlessRefused } from '@/components/reports/shared'
import { usePageVenue } from '@/components/layout/venue'

function addDays(date, n) {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10)
}

function Orders() {
  const api = useApi()
  const [tab, setTab] = useState('board')
  const [soldOut, setSoldOut] = useState(false)
  const perm = usePermission('web_orders')
  const setup = usePermission('web_ordering_setup')
  const offers = usePermission('promotions')
  const { data: venues = [], isSuccess: venuesLoaded } = useQuery({ queryKey: ['venues'], queryFn: () => api.get('/venues') })
  const [venueId, setVenueId] = usePageVenue(venues)

  const venue = venues.find(v => v.id === venueId)
  const today = todayIn(venue?.timezone)
  const [date, setDate] = useState(today)
  usePepperPage({ venueId, date })
  useEffect(() => { setDate(todayIn(venue?.timezone)) }, [venue?.timezone])

  // ?venue=&date=&tab= from a link (Pepper's open_page, lib/deepLink.js): set
  // once, a venue only when it is one of the tenant's. The day waits for the
  // venue to be on screen: a venue in another time zone resets the day above.
  const linkDay = useRef(null)
  useDeepLink('/orders', {
    ready: venuesLoaded,
    apply: l => {
      const v = l.venue && venues.some(x => x.id === l.venue) ? l.venue : null
      if (v) setVenueId(v)
      if (l.tab) setTab(l.tab)
      if (l.date) linkDay.current = { date: l.date, venue: v }
    },
  })
  useEffect(() => {
    const p = linkDay.current
    if (!p || !venue || (p.venue && venueId !== p.venue)) return
    linkDay.current = null
    setDate(p.date)
  })

  // An order a link asks for: its venue, then its day on the board, then the order open.
  const linked = useLinked('order')
  const linkQ = useQuery({
    queryKey: ['order', linked.order], queryFn: () => api.get('/orders/' + linked.order),
    enabled: !!linked.order, retry: retryUnlessRefused,
  })
  const linkedOrder = linked.order ? linkQ.data : null
  const placed = useRef(null)
  useEffect(() => {
    const o = linkedOrder
    if (!o || placed.current === o.id || !venues.some(v => v.id === o.venue_id)) return
    if (venueId !== o.venue_id) { setVenueId(o.venue_id); return }
    if (!venue) return
    placed.current = o.id
    if (o.service_date) setDate(o.service_date)
    setTab('board')
  }) // after the time zone's reset above, so the order's day wins

  const board = useOrders(venueId, date)
  // Today's orders whatever day is on the board: a new one is said on every tab and day.
  const live = useOrders(venueId, today)
  const ordering = board.data?.ordering
  const now = Date.now()
  const fresh = live.data ? waiting(live.data.orders, now).fresh : 0
  const shown = tab === 'board' ? board.data : live.data
  const says = shown ? boardSentence(shown, today, now, date === today ? 0 : fresh) : ' '

  return (
    <div className="h-full flex flex-col overflow-hidden">
      <PageHeader title="Online orders" says={says}>
        <ViewOnly perm={perm} />
        {tab === 'board' && venueId && (
          <>
            {perm.canManage && <Btn onClick={() => setSoldOut(true)}><Ban className="w-4 h-4" /> Sold out</Btn>}
            <HoursButton venueId={venueId} ordering={ordering} />
            <PauseButton venueId={venueId} ordering={ordering} />
          </>
        )}
      </PageHeader>
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 pt-1 pb-10">
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Tabs value={tab} onChange={setTab} label="Online orders"
              tabs={[{ key: 'board', label: 'Orders', count: fresh }, { key: 'report', label: 'Report' }, { key: 'transactions', label: 'Transactions' }]} />
            {tab === 'board' && (
              <div className="flex flex-wrap items-center gap-1">
                {date !== today && <Btn onClick={() => setDate(today)} className="mr-1">Back to today</Btn>}
                <IconBtn icon={ChevronLeft} label="The day before" onClick={() => setDate(d => addDays(d, -1))} />
                <span data-testid="orders-day" data-date={date}><DateButton value={date} onChange={setDate} label="Choose a day" text={date === today ? 'Today' : undefined} /></span>
                <IconBtn icon={ChevronRight} label="The day after" onClick={() => setDate(d => addDays(d, 1))} />
              </div>
            )}
          </div>

          {linked.order && linkQ.error && (
            <Note testid="link-not-found">
              <span className="flex flex-wrap items-center gap-3">
                <span className="flex-1 min-w-[12rem]">That order couldn&apos;t be opened: {linkQ.error.message}</span>
                <Btn onClick={linked.clear} className="text-foreground">OK</Btn>
              </span>
            </Note>
          )}

          {ordering && !ordering.is_enabled && (board.data?.gloriafood?.show_on_board ? (
            <Note tone="info">
              This venue&apos;s GloriaFood orders show here. Macaroonie&apos;s own online ordering is off (<Link to="/orders/settings" className="underline">Online ordering setup</Link>).
            </Note>
          ) : (
            <Note>
              Online ordering is switched off for this venue. Turn it on in <Link to="/orders/settings" className="underline">Online ordering setup</Link>.
            </Note>
          ))}
          {tab === 'board' && ordering?.is_paused && (
            <Note testid="orders-paused">
              <strong>Ordering is paused.</strong> Guests can see the menu but can&apos;t order.{ordering.pause_message ? ` They read: "${ordering.pause_message}"` : ''}
            </Note>
          )}
          {tab === 'board' && <HoursNotice ordering={ordering} />}

          {!venueId ? (venuesLoaded && !venues.length && <EmptyPage icon={ShoppingBag} title="Add a venue first" text="Each venue takes its own online orders." />)
            : tab === 'board' ? <OrderBoard venueId={venueId} date={date} onDay={setDate} />
            : tab === 'report' ? <OrdersReport venueId={venueId} today={today} />
            : <TransactionsReport key={venueId} venueId={venueId} venue={venue} today={today} />}

          {(setup.canView || offers.canView) && (
            <div className="flex flex-wrap gap-2 border-t pt-4">
              {setup.canView && <Link to="/orders/settings" className={btnCls('quiet')}><Settings2 className="w-4 h-4" /> Online ordering setup</Link>}
              {offers.canView && <Link to="/promotions" className={btnCls('quiet')}><BadgePercent className="w-4 h-4" /> Promotions</Link>}
            </div>
          )}
        </div>
      </div>

      {soldOut && <AvailabilityModal venueId={venueId} onClose={() => setSoldOut(false)} />}
      {linkedOrder && (
        <OrderDetailModal order={linkedOrder} venue={venues.find(v => v.id === linkedOrder.venue_id)} venueId={linkedOrder.venue_id}
          onClose={linked.clear} />
      )}
    </div>
  )
}

export default inRole('web_orders', 'Online orders', Orders)

// ── Report ───────────────────────────────────────────────────

const RANGES = [{ value: 1, label: 'Today' }, { value: 7, label: '7 days' }, { value: 30, label: '30 days' }, { value: 90, label: '90 days' }]

/** Lines of a name and a figure. */
function Lines({ rows, empty }) {
  if (!rows.length) return <p className="text-sm text-muted-foreground">{empty}</p>
  return (
    <div className="divide-y text-sm">
      {rows.map(([key, name, more, figure]) => (
        <div key={key} className="flex justify-between gap-3 py-2">
          <span>{name}{more && <span className="text-muted-foreground"> {more}</span>}</span>
          <span className="tabular-nums font-medium">{figure}</span>
        </div>
      ))}
    </div>
  )
}

function OrdersReport({ venueId, today }) {
  const api = useApi()
  const [range, setRange] = useState(7)
  const from = addDays(today, -(range - 1))
  const q = useQuery({
    queryKey: ['orders-report', venueId, from, today],
    queryFn: () => api.get(`/orders/report?venue_id=${venueId}&from=${from}&to=${today}`),
  })
  const r = q.data
  const max = useMemo(() => Math.max(1, ...(r?.days || []).map(d => d.total_pence)), [r])
  const orders = n => '(' + n + (n === 1 ? ' order)' : ' orders)')

  return (
    <div className="space-y-4 max-w-5xl">
      <Segmented label="Days" value={range} onChange={setRange} options={RANGES} />
      {q.isLoading && <Loader2 className="w-5 h-5 animate-spin text-muted-foreground" aria-label="Loading" />}
      <ErrorNote error={q.error} />
      {r && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              ['Orders', r.totals.orders],
              ['Sales', money(r.totals.total_pence)],
              ['Average order', money(r.totals.average_pence)],
              ['Tips', money(r.totals.tip_pence)],
              ...(r.totals.discount_pence ? [['Discounts', money(r.totals.discount_pence)]] : []),
              ['Refunded', money(r.totals.refunded_pence)],
              ...(r.totals.platform_fee_pence ? [['Platform fee', money(r.totals.platform_fee_pence)]] : []),
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-muted px-4 py-3">
                <div className="text-sm text-muted-foreground">{l}</div>
                <div className="text-xl font-extrabold tabular-nums">{v}</div>
              </div>
            ))}
          </div>
          <p className="text-sm text-muted-foreground">Sales count placed, accepted, ready and collected orders, with tips in and discounts taken off. Rejected and cancelled orders are left out, and so are orders still waiting for an online payment. VAT included in sales: {money(r.totals.vat_pence)}.</p>

          <div className="grid md:grid-cols-2 gap-4 items-start">
            <Section title="By day">
              {!r.days.length && <p className="text-sm text-muted-foreground">No orders on these days.</p>}
              <div>
                {r.days.map(d => (
                  <div key={d.date} className="flex items-center gap-3 text-sm py-1.5">
                    <span className="w-24 shrink-0">{shortDay(d.date)}</span>
                    <div className="flex-1 h-3 bg-foreground/10 rounded"><div className="h-3 bg-foreground/70 rounded" style={{ width: `${(d.total_pence / max) * 100}%` }} /></div>
                    <span className="w-20 text-right tabular-nums font-medium">{money(d.total_pence)}</span>
                    <span className="w-20 text-right tabular-nums text-muted-foreground">{d.orders} {d.orders === 1 ? 'order' : 'orders'}</span>
                  </div>
                ))}
              </div>
            </Section>
            <Section title="How it was paid" hint="Money taken, less refunds. An order paid at the counter shows once staff mark it paid.">
              <Lines empty="No payments on these days." rows={r.by_method.map(m => [m.method, methodWords(m.method), orders(m.orders), money(m.paid_pence - m.refunded_pence)])} />
            </Section>
            <Section title="Top dishes">
              <Lines empty="No dishes sold on these days." rows={r.top_items.map(i => [i.name, i.qty + ' x ' + i.name, null, money(i.total_pence)])} />
            </Section>
            {r.promotions?.length > 0 && (
              <Section title="Promotions" hint="What each one took off.">
                <Lines rows={r.promotions.map(p => [p.name, p.name, orders(p.orders), '-' + money(p.discount_pence)])} />
              </Section>
            )}
          </div>
        </>
      )}
    </div>
  )
}
