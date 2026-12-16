// src/pages/docs/forecast.jsx
// The Docs page's "Sales forecast" section (the forecast area,
// docs/FORECAST.md). Docs.jsx gathers every file in this folder (except
// parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, Code, DataTable, InfoBox } from './parts.jsx'

export const id = 'forecast'
export const label = 'Sales forecast'
export const order = 365

const READER = `salesByChannel(tx, tenantId, {
  venueIds = null,   // null: every venue of the tenant
  from, to,          // trading days, YYYY-MM-DD, inclusive
  by = 'day',        // 'day' | 'slot' (half hours of the local clock, 0 to 47)
  test = true,       // count the till's generated test sales
  channels = null,   // visibleChannels(levels): the channels the person may see
  now = new Date(),  // the moment today and the final rules are read at
}) -> {
  rows:   [{ venue_id, day, slot, channel, system?, orders, covers?, seated_pence?,
             sales_pence, ex_vat_pence, test_pence? }],
  final:  { [venue_id]: { [day]: { [channel]: true | '<why not>' } } },
  venues: { [venue_id]: { today, timezone, currency } },
}`

const ANSWER = `GET /api/forecast/sales?from=&to=[&venue_id=]     (at most 62 days)
{ sees_sales, hidden_channels, channels: [{ key, label }], systems,
  currency,                        // null when the venues' currencies differ
  currencies: { [venue_id]: code }, today: { [venue_id]: day }, includes_test_sales,
  days: { [day]: { total_pence, final, so_far?, waiting?: { [channel]: reason },
                   channels: { [channel]: pence },
                   venues: { [venue_id]: { total_pence, final, channels, waiting? } } } } }`

export function Section() {
  return (
    <section id="forecast" data-doc="">
      <H2>Sales forecast</H2>
      <P>
        The forecast area (<Mono>docs/FORECAST.md</Mono>). Wave 1 has the one reader of sales by channel, its
        route for the Local info calendar and the admin parts that show it. The Forecast page, its settings and
        tables, Pepper&apos;s proposal and accuracy come with waves 2 and 3. No migration and no table of its
        own yet: sales are read live from the tables each channel already writes.
      </P>

      <H3>The reader</H3>
      <P>
        <Mono>salesByChannel()</Mono> in <Mono>api/src/services/channelSalesSvc.js</Mono> (public to other
        areas). One query per channel, grouped in SQL by venue and day (and half hour), never a loop over days.
        What counts as sold is the recipes area&apos;s <Mono>SOLD_FROM</Mono> and <Mono>gloriaDayRows()</Mono>{' '}
        (<Mono>api/src/services/recipeCoverageSvc.js</Mono>), reused, never written again.
      </P>
      <Code>{READER}</Code>
      <P>
        The figure is sales after discounts with VAT in: for our till the lines&apos; <Mono>net</Mono> on closed
        checks with voided lines left out, which adds up to the Z&apos;s Net sales (<Mono>dayFigures()</Mono> in{' '}
        <Mono>shared/pos/reports.js</Mono>; an API test pins it). No tips, service charge, delivery or service
        fees, or voucher sales; refunds are not taken off. <Mono>ex_vat_pence</Mono> is null where the source
        doesn&apos;t know the VAT (GloriaFood).
      </P>
      <DataTable
        head={['Channel', 'Shown as', 'Read from', 'Day, and time for the slot', 'Seen with View on']}
        rows={[
          ['till', 'Till', 'SOLD_FROM.till, checks not taken at a kiosk; guests once per check, seated_pence for checks with guests', 'pos_days.business_date; opened_at', 'Till reports'],
          ['kiosk', 'Kiosk', 'SOLD_FROM.till, checks whose server is a kiosk device', 'as the till', 'Till reports'],
          ['online', 'Online orders', 'SOLD_FROM.online, line total less discount; ex VAT per VAT rate', 'service_date; requested_for, else promised_at, else placed_at', 'Online orders'],
          ['gloriafood', 'GloriaFood', "gloriaDayRows(..., { items: false }), the orders' subtotal", "the link's day basis and day start; its at", 'Cash Recon or Till reports'],
          ['imported', 'the system: Loyverse, Square, Oracle Simphony', 'SOLD_FROM.imported, item lines of sale receipts, ignored lines out', 'ext_checks.business_date; closed_at, else opened_at', 'Cash Recon or Till reports'],
        ]}
      />
      <P>
        The channel list, labels, modules and the shared rules are in <Mono>shared/channelSales.js</Mono>{' '}
        (public): <Mono>CHANNELS</Mono>, <Mono>CHANNEL_LABELS</Mono>, <Mono>CHANNEL_MODULES</Mono>,{' '}
        <Mono>visibleChannels(levels, atLeast)</Mono>, <Mono>channelLabel(key, systems)</Mono>,{' '}
        <Mono>isFinal()</Mono>, <Mono>slotOf()</Mono> and <Mono>partOfSlot()</Mono> (a part whose end is before its
        start runs past midnight), <Mono>groupSales(rows, {'{ by: day | part | week, parts, byVenue }'})</Mono>{' '}
        (weeks Monday to Sunday by <Mono>mondayOf()</Mono>; slots in no part go to Rest of the day, so the parts add
        up to the day) and <Mono>moneyWords()</Mono> (compact: £840, £1.2k, £12k). Delivery apps typed into Cash
        Recon are not a channel yet: they come with the venue setting in wave 2.
      </P>

      <H3>When a day is final</H3>
      <P>
        <Mono>final</Mono> has a mark per venue, day and channel: <Mono>true</Mono>, or the words for why not.
        Today is <Mono>so far</Mono> and a day to come <Mono>not yet</Mono>; only <Mono>true</Mono> is final.
        Kiosk has a mark only where the venue has a kiosk or kiosk sales, GloriaFood and the other till only where
        linked or sold.
      </P>
      <DataTable
        head={['Channel', 'Final when', 'Otherwise']}
        rows={[
          ['till, kiosk', "At a venue whose till opened a day in the last 28 days: the date's day rows are all closed; with no row, 3 days after (TILL_WAIT_DAYS: the till did not trade). Elsewhere when the day is over", "Waiting for the till to send its day; The till's day is still open"],
          ['online', 'The day is over', ''],
          ['gloriafood', "24 hours after the day's end (GLORIA_WAIT_HOURS), for every link; before that, a polling link once a poll that did not fail is past the day's end", "Waiting a day for late GloriaFood orders (a push link); Waiting for GloriaFood's first check; GloriaFood's last check failed; Waiting for GloriaFood's next check"],
          ['imported', "dayCovered() (shared/externalSales.js) on the link's sync and history import", "Loyverse has not synced yet; Loyverse not synced past 14:00; Loyverse's history import hasn't reached this day"],
        ]}
      />
      <InfoBox type="info">
        A push-only GloriaFood link never sets <Mono>last_poll_at</Mono>: only <Mono>pollVenue()</Mono> writes it,
        and it skips links not set to poll. A failed poll writes <Mono>last_poll_at</Mono> and{' '}
        <Mono>last_error_at</Mono> together, so a poll reads as good only when <Mono>last_error_at</Mono> is
        before it.
      </InfoBox>

      <H3>Speed</H3>
      <P>
        Read live, no stored rollup. Measured on generated sales (60 checks a day, 830 days, ten venues): one
        venue over 830 days 0.8 s, the 42-day calendar for ten venues 0.6 s, of which the till is 0.4 s, a scan
        of every line in <Mono>pos_check_lines</Mono> that grows with the table, not the range (outstanding 208).
        The reader sets <Mono>plan_cache_mode</Mono> to <Mono>force_custom_plan</Mono> for its own queries and
        puts it back after: postgres.js prepares every query, and a generic plan for a date range was three times
        slower. Its per-check subqueries are never joined to <Mono>venues</Mono> (the zones go in as one jsonb
        value): joined, the planner ran them once per venue.
      </P>

      <H3>The route</H3>
      <P>
        <Mono>api/src/routes/salesForecast.js</Mono>, mounted at <Mono>/api/forecast</Mono> by{' '}
        <Mono>api/src/areas/forecast.js</Mono>. No module of its own: the channels are the gate. The levels come
        from <Mono>permissionLevels(req, SALES_MODULES)</Mono> ranked with <Mono>permissionAtLeast()</Mono>, so a
        group that switches the Till group off still sees GloriaFood and its other till under Cash Recon. Someone
        who may see no channel gets <Mono>{'{ sees_sales: false, days: {} }'}</Mono> with 200. Another
        tenant&apos;s <Mono>venue_id</Mono> is refused by <Mono>refuseOtherTenantsVenues</Mono>; an id that is no
        venue of the tenant answers 404. A range that ends before it starts, or is over 62 days, answers 400.
        Days after every venue&apos;s today are left out, and so are final days with no sales.
      </P>
      <Code>{ANSWER}</Code>

      <H3>Admin parts</H3>
      <P>
        <Mono>admin/src/components/forecast/shared.jsx</Mono> (public, for Local info&apos;s calendar):{' '}
        <Mono>useSeesSales()</Mono> (View on Till reports, Online orders or Cash Recon),{' '}
        <Mono>useDaySales({'{ venueId, from, to }'})</Mono> (query key{' '}
        <Mono>{"['forecast-sales', venueId || 'all', from, to]"}</Mono>, run only for someone who sees a
        channel), <Mono>CellSales</Mono> (a cell&apos;s line: <Mono>data-testid=&quot;li-cell-sales&quot;</Mono>,
        compact unless the width is <Mono>titles</Mono>, muted when not final or so far) and{' '}
        <Mono>DaySales</Mono> (the day window&apos;s block: each channel, why one is waiting, each venue in its own
        currency whenever the answer covers more than one venue, a note when the person can&apos;t see every
        channel, a link to Till reports). A past day, channel or venue that is not final with nothing counted
        yet reads <strong>Waiting</strong> with the reason, never 0 (design 1.6). The calendar places them in
        step L1.
      </P>

      <H3>How the figure differs from other screens</H3>
      <DataTable
        head={['Screen', 'Its figure', "The reader's"]}
        rows={[
          ["The till's Z (dayFigures())", 'Net sales', 'the same for Till plus Kiosk (pinned by a test)'],
          ['A stored Loyverse or Square day (dayFiguresFromStored())', 'net_sales: item gross less refunds and receipt discounts, ignored lines in', 'item lines of sale receipts, refunds and ignored lines out (pinned: net_sales plus the refunds less the ignored lines)'],
          ['The Online orders page', "counted orders' totals, tips in, discounts off", 'lines after discounts, no tips or fees'],
          ["Today's sales chip (daySales())", 'till net with refunds apart, plus Loyverse net with refunds netted', 'as above'],
          ['Cash Recon and the reports', 'their own sums', 'not read'],
        ]}
      />
      <InfoBox type="warn">
        An ADDED tax on Loyverse or Square: the lines don&apos;t say whether a tax was included or added, so where
        it was added the figure lacks the tax and ex VAT takes it off twice (outstanding 206). UK menus include
        VAT, so this is for venues outside the UK.
      </InfoBox>
    </section>
  )
}
