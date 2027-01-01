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
                   venues: { [venue_id]: { total_pence, final, channels, waiting? } } } },
  weeks? }
With Forecast View (calendarForecasts()), every figure as the person sees it:
  a day to come:     to_come: true, forecast_pence (the venues' shown figures added up),
                     forecast_whose: yours | pepper | mixed; the venues with no figure in it ("+"):
                     forecast_missing?: [venue_id] (active, no forecast at all that day),
                     forecast_hidden?: [venue_id] (the manager's total of every channel, not all seen,
                     and no figure of Pepper's), forecast_week?: [venue_id] (a Weekly week's day with
                     only the week's figure); kept with no forecast_pence when no venue has a figure
    venues[id]:      forecast_pence, forecast_whose, yours_pence?, yours_hidden?, pepper_pence?,
                     closed? (Pepper's run has the venue closed)
  a day up to today, venues[id]: yours_pence?, yours_hidden? (a total typed for every channel),
                     pepper_pence? (Pepper at the day's start), closed?, left_out?: unusual | possibly_unusual,
                     vs?: { yours, pepper } ("9% high", once final and not left out)
  weeks: { [monday]: { [venue_id]: { yours_pence, yours_hidden, pepper_pence (its 7 days added up),
           actual_pence (all 7 days in the range and up to today, else null), final, vs?,
           left_out?: 'unusual' } } }      only weeks at Weekly; left out of the answer when none`

const ACCURACY = `accuracy(rows, { level, unusual, top = MISSES_SHOWN })        shared/salesForecast.js, pure
  rows: [{ day, span?: day | week, forecast | null, actual, closed?, channels?: { [ch]: { forecast, actual } } }]
  -> { span: day | week | mixed, compared, not_entered, closed, unusual, forecast, actual,
       off_by (sum |miss| / sum actual), off_by_pence (per figure), high_low ((sum f - sum a) / sum a),
       close: { within (|miss| <= max(10% of actual, £20)), of }, channels: { [ch]: measures },
       misses: [{ day, span, forecast, actual, miss }] }   // largest |miss| in pence first
highLow(forecast, actual) -> (forecast - actual) / actual | null    // the one high-or-low formula (accuracy, the bias words)
headToHead(rows) -> { pepper, yours }: accuracy() of each on only the rows both had
accuracyWords(acc, currency) -> { off_by: 'Off by 14% (about £74 a day)', high_low: '4% low', close: 'Close on 18 days in 48' }

GET /venues/:venueId/accuracy?weeks= -> readAccuracy(tx, tenantId, venueId, { weeks, channels, now })
{ venue, weeks, from, to, today, channels: [{ key, label }], sees_every,
  pepper, yours, head_to_head: { pepper, yours },        // each accuracy()'s measures + words
  by_week: [{ week_start, so_far, level, pepper, yours }], by_weekday: [{ weekday, label, pepper, yours }],
  by_channel: [{ key, label, pepper, yours }],
  misses: [{ day, week_start, actual, pepper: { forecast, miss } | null, yours | null, pepper_at }],
  waiting: [{ day, reasons: [{ channel, label, why }] }],
  possibly_unusual: [{ day, actual }], marks: [{ day, kind, reason, by_name, at, actual, final }],
  includes_test_sales }`

const PAGE_ROUTES = `Each under /api/forecast; :venueId checked by requireOwnVenue(), part ids by the service.
GET  /venues/:venueId/weeks/:weekStart[?pepper_at=ISO]   the week (a Monday); pepper_at (F4):
     Pepper's run as it stood then (latestRun(..., at)), answered as pepper_at                View
     { venue, week_start, days, today, level, venue_level, parts, channels: [{ key, label }],
       venue_channels, sees_every, started: { [day]: bool }, week_started, cells, totals_kept,
       hidden_kept, actual: { [day]: { total_pence, ex_vat_pence, channels, final, so_far?, waiting?, parts? } },
       last_year: { [day]: { day, holiday, total_pence, ... } }, last_save,
       holidays: { [day]: name | null }, closed: { [day]: bool },             (F3)
       pepper: the latest run as the person sees it | null, marks: { [day]: { kind, reason, by_name, at } },
         (pepper.days[d].inputs.events only with Local info View; bookings.scaled: covers were compared)
       proposal: { proposed_on, error, can_propose,
         nightly (the nightly run makes this week), offered_from (the day Make takes it from),
         nightly_from (the Monday the nightly run first makes it; null at an inactive venue),
         past, weeks_ahead (PROPOSE_WEEKS_AHEAD) },                                        (follow-up)
       notes, review: the week's latest weekly notes and review as notesView() shows them | null  (F5)
       notes_state: { on (pepper_notes), error, error_week }, ai: { on, why? } (Pepper on for the group) (F5)
       includes_test_sales: the till's test sales in the actual, last year or the run's history }
PUT  /venues/:venueId/weeks/:weekStart   { last_save_id, cells: [{ span, day, part_id, channel, amount_pence }] }
     -> the week as GET answers it; 409 code stale | level | total | started                 Use
GET  /venues/:venueId/settings           { settings, parts, delivery_sources }               View
PUT  /venues/:venueId/settings           { level?, delivery_from_recon?, pepper_notes? }      Manage
GET  /venues/:venueId/parts              { parts }                                           View
PUT  /venues/:venueId/parts              { parts: [{ id?, name, starts_at, ends_at }] } -> { parts, archived }  Manage
POST /venues/:venueId/copy-settings      { venue_ids? } (default every venue) -> { venues }  Manage
POST /venues/:venueId/weeks/:weekStart/propose   (F3) this week to 8 weeks ahead, else 400
     -> { made, reason (null, or why no run was kept), week (as GET) }                       Use
PUT  /venues/:venueId/days/:day/mark     (F3) { kind: unusual | ordinary, reason? (200) }
     -> { mark }; 400 for a day not ended (today or later)                                  Manage
DELETE /venues/:venueId/days/:day/mark   (F3) -> { removed }                                Manage
GET  /venues/:venueId/accuracy?weeks=4|8|12   (F4, default 8; any other 400) -> below       View`

const AI_ROUTES = `Under /api/ai/forecast (the five-minute proxy timeout, rule 19); src/routes/forecastAi.js. Both: Forecast Use,
requireOwnVenue('venueId'), mustSeeSales (403 sales), pepperOn() (503 no key, 403 off), 10 a minute; the model call checks the
month's allowance and the person's daily share (429 with the words).
POST /venues/:venueId/weeks/:weekStart/notes    Ask Pepper: writeNotes(), then { week } as the week's GET
     403 code channels unless the person sees every channel the venue has (D5); 422 every day started
POST /venues/:venueId/weeks/:weekStart/review   { cells: [{ span, day, part_id, channel, amount_pence }] } (the draft)
     -> { review } (notesView()); 400 "Type your figures first"; 422 no Pepper figures or every day started`

const NOTES_BODY = `kind 'week': body = { summary, days: [{ day, note }], flags: [{ day, kind, text }],
  adjustments: [{ day, channel, pct, reason, cause: { kind: entry | closure | holiday | data, ref?, title? } }],
  learning, seen: 'every' }; left_out = [{ day, channel, pct, reason, because, why }]
kind 'review': body = { overall, span: day | week, figures: { [day]: pence },
  days: [{ day, yours, pepper, last_year, vs_pepper, verdict: looks high | looks low | fair | null, why, listed: [words] }],
  seen: 'every' | [the asker's channels] }`

const PEPPER_DAY = `days[day] = {
  figure,            // pence, whole pounds; 0 when closed; null: none (not enough history)
  quality,           // full | partial | rough | none
  closed, holiday: { key, name, kind } | null, last_year: { day, holiday },
  steps: [{ key: base | bookings | weather | bias | judgement | closed, label, pence, words }],  // pence add up to figure
  before_bias,       // the figure before the bias step (F4); what the step measures itself against
  before_judgement,  // (F5) the figure before Pepper's judgement: what the model and accuracy's extra line read
  judgement: [{ channel, pct, reason (every channel only), cause, pence (every channel only) }] | null,   // (F5) the kept adjustments
  usual,             // (F5) the recent usual, step 2's figure; every channel only (it is the whole day's takings)
  bias: { c, n, ratio, held, words } | null,                     // (F4) null: not measured or rough; words from high_low
  channels: { [channel]: pence },   // add up to figure (largest remainder)
  parts: { [channel]: { [part id | 'rest']: pence } } | null,
  flags: [words], bookings: { pct, factor, scaled, share, booked, usual, last_year, words } | null,
  weather: { class, summary, effect, words } | null }
inputs = { screened: [days], weather_effects: { n, effects: { wet, hot, cold } }, growth,
           bias: biasCorrection() at today (F4),
           days: { [day]: { weather, events: [Local info entries], open, holiday } } }`

export function Section() {
  return (
    <section id="forecast" data-doc="">
      <H2>Sales forecast</H2>
      <P>
        The forecast area (<Mono>docs/FORECAST.md</Mono>). Wave 1 has the one reader of sales by channel, its
        route for the Local info calendar and the admin parts that show it. Step F2 (migrations 351 and 352)
        adds the <Mono>forecast</Mono> module, the Forecast page with the manager&apos;s figures and each
        venue&apos;s settings, the Delivery apps channel and the forecast on the calendar&apos;s days to come.
        Step F3 (migration 353) adds Pepper&apos;s proposal: the shared rule, the runs it keeps, day marks, the
        nightly job, Take Pepper&apos;s figures and each day&apos;s detail. Accuracy, the bias and judgement
        steps and Pepper&apos;s words come in wave 3. The follow-up (outstanding 215, 212, 219 and 235, no
        migration) puts Pepper&apos;s figures and the past days&apos; forecasts on the Local info calendar,
        Local info and the bookings pace under the Week grid&apos;s day names, and words for a week Pepper
        doesn&apos;t make. Sales are read live from the tables each channel already
        writes; the forecast&apos;s own tables hold the settings, parts, figures, Pepper&apos;s runs and the
        marks.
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
          ['gloriafood', 'GloriaFood', "gloriaDayRows(..., { items: false }), the orders' subtotal", "the link's day basis and day start; its at", 'Cash-up or Till reports'],
          ['imported', 'the system: Loyverse, Square, Oracle Simphony', 'SOLD_FROM.imported, item lines of sale receipts, ignored lines out', 'ext_checks.business_date; closed_at, else opened_at', 'Cash-up or Till reports'],
          ['delivery (orders)', 'Delivery apps', 'appSales() (services/deliveryAppsSvc.js): Deliveroo and Just Eat orders, food after discounts, where delivery_from_recon is off and delivery_app_links.rung_up_on_till is false', "the order's placed time and the link's day start; appFinal() for the final mark", 'Cash-up'],
          ['delivery (F2)', 'Delivery apps', "cash_income_entries of the day's cash_daily_reports, sources of type delivery that are active, not left out of the reconciliation and count as sales (isSales()); gross_amount, ex VAT net_amount; no orders. Only at venues whose forecast settings switch it on", 'report_date; no time (slot null)', 'Cash-up'],
        ]}
      />
      <P>
        The channel list, labels, modules and the shared rules are in <Mono>shared/channelSales.js</Mono>{' '}
        (public): <Mono>CHANNELS</Mono>, <Mono>CHANNEL_LABELS</Mono>, <Mono>CHANNEL_MODULES</Mono>,{' '}
        <Mono>visibleChannels(levels, atLeast)</Mono>, <Mono>channelLabel(key, systems)</Mono>,{' '}
        <Mono>isFinal()</Mono>, <Mono>slotOf()</Mono> and <Mono>partOfSlot()</Mono> (a part whose end is before its
        start runs past midnight), <Mono>groupSales(rows, {'{ by: day | part | week, parts, byVenue }'})</Mono>{' '}
        (weeks Monday to Sunday by <Mono>mondayOf()</Mono>; slots in no part go to Rest of the day, so the parts add
        up to the day) and <Mono>moneyWords()</Mono> (compact: £840, £1.2k, £12k). From F2 the forecast&apos;s rules
        are there too: <Mono>FORECAST_LEVELS</Mono>, <Mono>STARTING_PARTS</Mono>, <Mono>partsProblem()</Mono>,{' '}
        <Mono>partKey()</Mono>, <Mono>placeKey()</Mono>, <Mono>cellKey()</Mono> and <Mono>forecastSum()</Mono>.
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
          ['delivery', "The day has a counted delivery entry, or its cash-up day is submitted, or 7 days have passed (DELIVERY_WAIT_DAYS)", 'Waiting for the delivery apps in Cash-up'],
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
        group that switches the Till group off still sees GloriaFood and its other till under Cash-up. Someone
        who may see no channel gets <Mono>{'{ sees_sales: false, days: {} }'}</Mono> with 200. Another
        tenant&apos;s <Mono>venue_id</Mono> is refused by <Mono>refuseOtherTenantsVenues</Mono>; an id that is no
        venue of the tenant answers 404. A range that ends before it starts, or is over 62 days, answers 400.
        Days after every venue&apos;s today are left out, and so are final days with no sales, except, for
        people with Forecast View, a day to come with a forecast and a final day with no sales that a
        forecast put above 0 (kept as 0, so the miss shows): below, Forecasts on the calendar.
      </P>
      <Code>{ANSWER}</Code>

      <H3>Admin parts</H3>
      <P>
        <Mono>admin/src/components/forecast/shared.jsx</Mono> (public, for Local info&apos;s calendar):{' '}
        <Mono>useSeesSales()</Mono> (View on Till reports, Online orders or Cash-up),{' '}
        <Mono>useDaySales({'{ venueId, from, to }'})</Mono> (query key{' '}
        <Mono>{"['forecast-sales', venueId || 'all', from, to]"}</Mono>, run only for someone who sees a
        channel), <Mono>CellSales</Mono> (a cell&apos;s line: <Mono>data-testid=&quot;li-cell-sales&quot;</Mono>,
        compact unless the width is <Mono>titles</Mono>, muted when not final or so far) and{' '}
        <Mono>DaySales</Mono> (the day window&apos;s block: each channel, why one is waiting, each venue in its own
        currency whenever the answer covers more than one venue, a note when the person can&apos;t see every
        channel, a link to Till reports). A past day, channel or venue that is not final with nothing counted
        yet reads <strong>Waiting</strong> with the reason, never 0 (design 1.6). The calendar places them in
        step L1. From the follow-up they also show the forecasts (Forecasts on the calendar, below):{' '}
        <Mono>CellSales</Mono> puts Pepper&apos;s sparkle (<Mono>li-cell-sales-pepper</Mono>, not in the narrow
        width) before a figure that is not all the manager&apos;s and &quot;+&quot; after it when a venue has
        no figure in it (missing, hidden or week only), with <Mono>data-whose</Mono> and <Mono>data-missing</Mono>
        (how many); <Mono>salesWords()</Mono> says whose and &quot;at least&quot; with each reason; on a day to
        come <Mono>DaySales</Mono> lists each venue without a figure with why (<Mono>day-sales-venue</Mono>,{' '}
        <Mono>data-missing</Mono> missing, hidden or week; <Mono>day-sales-at-least</Mono>,{' '}
        <Mono>day-sales-hidden</Mono>, <Mono>day-sales-by-week</Mono>); <Mono>DaySales</Mono> on a past day has the Forecast group
        (<Mono>day-sales-forecast</Mono>, <Mono>day-sales-yours</Mono>, <Mono>day-sales-pepper</Mono>, the why
        line <Mono>day-sales-forecast-why</Mono>) with one venue and a line per venue
        (<Mono>day-sales-venue-forecast</Mono>) with Every venue, and the week block{' '}
        (<Mono>day-sales-week</Mono>) for a Weekly week on any of its days: the route keeps a Weekly
        week&apos;s days to come (<Mono>forecast_week</Mono>) even when Pepper has no figure for them. The
        possibly-unusual line says &quot;Confirm or mark it on the Accuracy tab&quot; to Manage and who can to others.
      </P>
      <P>
        <Mono>admin/src/components/forecast/dayHead.jsx</Mono> (the forecast area&apos;s, used by{' '}
        <Mono>ForecastWeek.jsx</Mono>, <Mono>PepperDay.jsx</Mono> and <Mono>PepperNotes.jsx</Mono>):{' '}
        <Mono>useWeekLocal(venueId, week)</Mono> reads the week&apos;s Local info through Local info&apos;s
        public <Mono>useLocalInfoItems()</Mono> (<Mono>components/localInfo/shared.jsx</Mono>: its own route,{' '}
        <Mono>GET /api/local-info/items</Mono>, its own permission and query cache), only with Local info View
        (<Mono>usePermission(&apos;local_info&apos;)</Mono>), and answers{' '}
        <Mono>{'{ sees, days: { [day]: { weather, entries } } }'}</Mono> by the calendar&apos;s rules in{' '}
        <Mono>shared/localInfo.js</Mono> (<Mono>itemOnDay()</Mono>, <Mono>sortDayItems()</Mono>,{' '}
        <Mono>isWeatherDay()</Mono>: the day&apos;s first captured weather day, the rest as entries). The
        head&apos;s parts are <Mono>HeadWeather</Mono> (<Mono>fc-head-weather</Mono>, the icon and high in the
        severity&apos;s colour), <Mono>LocalMark</Mono> (<Mono>fc-head-local</Mono>, by the loudest of the
        entries and the weather, so a weather warning or notice has a shape and not only a colour: a
        triangle for a warning, a filled dot for a notice, a ring for other entries; <Mono>data-weather</Mono>{' '}
        when the weather counts) and <Mono>PaceChip</Mono>{' '}
        (<Mono>fc-head-pace</Mono>, from <Mono>paceOf()</Mono>: a run&apos;s day&apos;s{' '}
        <Mono>bookings.pct</Mono> where <Mono>bookings.scaled</Mono>, on today and the days to come);{' '}
        <Mono>headWords()</Mono> gives the head button&apos;s label, and the grid&apos;s legend
        (<Mono>fc-head-legend</Mono>) names only what the person can see: the weather&apos;s colours, the
        mark&apos;s shapes, and the pace only when a head shows a chip (the paces are worked out once for the
        heads and the legend). <Mono>weatherWords()</Mono> and{' '}
        <Mono>WEATHER_ICON</Mono> are copied from <Mono>pages/LocalInfo.jsx</Mono> (outstanding 320).{' '}
        <Mono>missingWords(data, canUse)</Mono> words a week with no figures of Pepper&apos;s from the
        week&apos;s <Mono>proposal</Mono> (past, nightly, in the window with <Mono>nightly_from</Mono>, or
        beyond it with <Mono>offered_from</Mono>; never a date worked out in the browser), with the Make
        button&apos;s words for Use, who can press it without, or neither (<Mono>null</Mono>, the day&apos;s
        detail): the Pepper line (<Mono>fc-pepper-missing</Mono>), the day&apos;s detail
        (<Mono>fc-detail-missing</Mono>) and the review card (<Mono>fc-review-missing</Mono>). The day&apos;s
        detail lists the live entries (<Mono>fc-detail-event</Mono>, an event, traffic or incident entry not in
        the run&apos;s <Mono>inputs.events</Mono> marked <Mono>fc-detail-event-after</Mono>), the weather now
        and as the run read it (<Mono>fc-detail-weather-now</Mono>, <Mono>fc-detail-weather-run</Mono>) and
        when the bookings were read (<Mono>fc-detail-bookings-at</Mono>).
      </P>

      <H3>The module and tables (F2)</H3>
      <P>
        Module <Mono>forecast</Mono> (Sales forecast, its own group in <Mono>api/src/config/modules.js</Mono>):
        View reads the page, Use saves the week, Manage the settings and parts; owner and admin Manage, operator
        Use, viewer none. Migration 351 adds it to every tenant and gives custom roles Manage where they manage
        Till reports or Cash-up, View where they see either, else none. Migration 352 puts Forecast after Till
        reports (else Cash-up) in existing menus. Every page route also needs a channel the person may see
        (<Mono>visibleChannels()</Mono>): without one, 403 with code <Mono>sales</Mono>.
      </P>
      <DataTable
        head={['Table (351)', 'Holds', 'Report decision']}
        rows={[
          ['forecast_venue_settings', 'one row per venue: level (day, part, week; default day), delivery_from_recon (false), pepper_notes (true), updated_by_name', 'settings'],
          ['forecast_day_parts', 'a venue\'s parts of the day: name, starts_at, ends_at (on the half hour, may pass midnight), sort_order, archived_at', 'settings'],
          ['sales_forecasts', "the manager's figures: span (day, part, week), day (a week's Monday for week), part_id (null: Rest of the day), channel ('all' for a typed total, or a channel), amount_pence; unique per venue, span, day, part and channel (nulls not distinct)", 'out (outstanding 202)'],
          ['sales_forecast_saves', 'one row per save that changed something: venue, week_start, via (page; pepper for Pepper\'s tools, wave 3), by_name, at, changes [{ day, span, part_id, channel, from, to }]', 'out (outstanding 202)'],
        ]}
      />
      <P>
        All four have <Mono>tenant_id</Mono> with RLS forced. The decisions are in{' '}
        <Mono>api/src/reports/catalogue/forecast.js</Mono>; the fixture <Mono>api/test/support/fixtures/forecast.mjs</Mono>{' '}
        makes settings, parts, a copy to the second venue and a part-level week saved twice.
      </P>

      <H3>The page's routes (F2)</H3>
      <Code>{PAGE_ROUTES}</Code>
      <P>
        The work is in <Mono>api/src/services/salesForecastSvc.js</Mono> (public). <Mono>readWeek()</Mono>{' '}
        answers the week; its level is the stored figures&apos; span, else the venue&apos;s setting, so a level
        change applies to weeks with no figures. <Mono>saveWeek()</Mono> takes an advisory lock per venue and
        week, then in order: a <Mono>last_save_id</Mono> that is not the latest save answers 409{' '}
        <Mono>stale</Mono>; each cell is checked (the level, 409 <Mono>level</Mono>; a day of the week; a part of
        the venue, an archived one only for its existing cells; <Mono>all</Mono> only from someone who sees
        every channel of the venue (<Mono>venueChannels()</Mono>: till and online always, kiosk, GloriaFood,
        the other till and Delivery apps where the venue has them, and any channel it already has figures for);
        a visible channel; no cell twice; no total beside channel figures for one place); a channel figure where
        the caller can&apos;t see the total typed there is 409 <Mono>total</Mono>; the caller&apos;s cells are
        replaced and the others kept; a change on a started day (<Mono>venueTradingDay()</Mono> has reached it,
        a week&apos;s Monday for a weekly figure) is 409 <Mono>started</Mono> naming the day. A save that changes
        nothing writes no log. <Mono>saveParts()</Mono> saves the whole list (rule 13): a part left out, or whose
        times change, is archived when it has figures and deleted or changed otherwise.{' '}
        <Mono>copySettings()</Mono> sends each other venue the copied parts with the ids of its own parts of the
        same name, so a part with the same name and times is kept, figures and all, and copying twice changes
        nothing. A run keeps <Mono>inputs.test_sales</Mono> (its history had the till&apos;s test sales), which{' '}
        <Mono>readWeek()</Mono> folds into <Mono>includes_test_sales</Mono> with the week&apos;s actual and last
        year; the page says so under the grid and in a day&apos;s detail.
      </P>

      <H3>The page (F2)</H3>
      <P>
        <Mono>admin/src/pages/Forecast.jsx</Mono>, lazy from <Mono>admin/src/routes/forecast.jsx</Mono>, menu
        record <Mono>shared/nav/forecast.js</Mono> (Money, accepts venue and week). Week tab:{' '}
        <Mono>admin/src/components/forecast/ForecastWeek.jsx</Mono> (query key{' '}
        <Mono>{"['forecast-week', venueId, week]"}</Mono>; the draft in a module-level map keyed by venue and
        week, <Mono>hasDraft()</Mono> and <Mono>dropDraft()</Mono> for the page&apos;s leave prompt; the
        Total / By channel choice in another map, kept after a save). A save sends every cell the person can
        see; a place is sent in the form on screen where something was typed, else in the form it has, so a
        total stays a total until a channel figure is typed for it. Unchanged text sends the stored pence. A 409{' '}
        <Mono>stale</Mono> or <Mono>level</Mono> drops the draft and reloads. Settings tab:{' '}
        <Mono>admin/src/components/forecast/ForecastSettings.jsx</Mono> (query key{' '}
        <Mono>{"['forecast-settings', venueId]"}</Mono>), each section with its own Save, the parts in{' '}
        <Mono>SortableRows</Mono>, <Mono>partsProblem()</Mono> before a save, <Mono>ReadOnlyFieldset</Mono> below
        Manage.
      </P>

      <H3>Forecasts on the calendar</H3>
      <P>
        <Mono>GET /api/forecast/sales</Mono> adds the forecasts for people with Forecast View (the fields are
        in the answer above), from <Mono>calendarForecasts(tx, tenantId, venues, from, to, {'{ channels, now }'})</Mono>{' '}
        in <Mono>salesForecastSvc.js</Mono>, folded into days and weeks by <Mono>daySalesAnswer()</Mono>. It
        reads the manager&apos;s figures for the whole weeks the range touches (from{' '}
        <Mono>mondayOf(from)</Mono> to the Sunday of <Mono>to</Mono>&apos;s week, so a week&apos;s level, its
        figures&apos; span by <Mono>weekLevel()</Mono>, is known for a week the range cuts), each as the person
        sees it (<Mono>forecastSum()</Mono>: a day&apos;s own figure, else its parts added up; null with{' '}
        <Mono>yours_hidden</Mono> where a total for every channel was typed and the person doesn&apos;t see
        them all; null and not hidden where the figures are by channel and they see none of them). Pepper&apos;s figure is{' '}
        <Mono>pepperDayFigure()</Mono> (<Mono>shared/salesForecast.js</Mono>), the one rule for a run&apos;s day
        as one person sees it, also used by <Mono>pepperView()</Mono> and <Mono>readAccuracy()</Mono>, each
        passing the same <Mono>visible</Mono>, the venue&apos;s channels the person may see (<Mono>readWeek()</Mono>&apos;s{' '}
        <Mono>shown</Mono>), never the person&apos;s channels alone: the
        day&apos;s own figure only for someone who sees every channel the venue has and when the run split it
        into no channel they can&apos;t see (a run made while Delivery apps were on still holds delivery), else
        their channels added up.
      </P>
      <P>
        The day-start rule: on a day to come Pepper&apos;s is the week&apos;s latest run made by now, and the
        day shows the manager&apos;s figure where there is one, else Pepper&apos;s (<Mono>forecast_whose</Mono>;
        a venue at Weekly shows Pepper&apos;s days). On a day up to the venue&apos;s today both are given, with
        Pepper&apos;s as the latest run made before <Mono>dayStart(venue, day)</Mono>, as the Accuracy tab
        reads it, so the calendar&apos;s past days and the tab agree (the Week grid&apos;s Pepper row is the
        latest run and can differ on a day that has started). A final day not left out gets{' '}
        <Mono>vs</Mono> from <Mono>offWords(forecast, actual, {'{ span, day, leftOut }'})</Mono>, the Accuracy
        tab&apos;s &quot;9% high&quot; through <Mono>accuracy()</Mono> and <Mono>accuracyWords()</Mono>; a day
        left out has <Mono>left_out</Mono> from <Mono>unusualDays(tx, tenantId, venueIds, from, to)</Mono>, the
        reader <Mono>readAccuracy()</Mono> uses too: marked unusual, or in the venue&apos;s latest run&apos;s{' '}
        <Mono>inputs.screened</Mono> and marked neither way (three queries: the marks, the latest run&apos;s id
        per venue with no jsonb read, its screened days). A Weekly week&apos;s Pepper per cent is{' '}
        <Mono>accuracy()</Mono> over its seven day rows, By week&apos;s rule; the manager&apos;s is the week
        against the week and none when a day of it is left out. On a day to come with nothing to show, a
        venue is in <Mono>forecast_hidden</Mono> when the manager&apos;s total is one the person doesn&apos;t
        all see, in <Mono>forecast_week</Mono> when its Weekly week has the manager&apos;s week figure
        (<Mono>week_only</Mono> in <Mono>calendarForecasts()</Mono>), and else, when active and not closed, in{' '}
        <Mono>forecast_missing</Mono>; <Mono>sales_by_channel</Mono> says the same (<Mono>no_forecast</Mono>,{' '}
        <Mono>forecast_not_seen</Mono>, <Mono>forecast_by_week</Mono>).
      </P>
      <P>
        Pepper&apos;s figures for every venue and day come in one query, <Mono>pepperAsOfMany(tx, tenantId,
        probes)</Mono> (<Mono>[{'{ venue_id, day, at }'}]</Mono>, answered in the probes&apos; order): the
        LATERAL picks each probe&apos;s run by id only (<Mono>made_at DESC, id DESC</Mono>; <Mono>id</Mono> is
        not in <Mono>sales_forecast_proposals_week</Mono>, so Postgres sorts, and every jsonb it projects is
        read and decompressed first), then the run&apos;s <Mono>days</Mono> is read once, joined back by id: one
        detoast a probe, not one for every run of the week. <Mono>pepperAsOf()</Mono> is now a thin wrapper on
        it. <Mono>dayStart()</Mono> builds date formats (about 0.3 ms a call), so the calendar caches it by
        time zone, day start and day. The reader&apos;s venues carry <Mono>day_starts_at</Mono>,{' '}
        <Mono>active</Mono> and <Mono>level</Mono> for it, from its existing venue query.
      </P>
      <P>
        Measured (16 Dec 2026, ten venues, 15 runs a week a venue over 26 weeks: 3,900 runs; the month view
        of 42 days, 17 past and 25 to come; medians of 9): <Mono>pepperAsOfMany()</Mono> for 420 probes runs in
        5.4 ms in Postgres (3,159 shared buffers hit; a backward index scan, an incremental sort and limit 1 a
        probe, Memoize on the join back) and 13.8 ms from JS; <Mono>calendarForecasts()</Mono> 34.9 ms (past
        days 20.3, days to come 10.2). The route for the 42 days took 45.5 ms for the owner against 11.8 ms for
        a role without Forecast View: the forecasts add 33.7 ms (past days 21.9, days to come 12.4), within the
        50 ms target, and the past days under the 40 ms line at which their Pepper figure would have been cut.
        The reader itself is outstanding 208.
      </P>
      <P>
        <Mono>CellSales</Mono> shows a day to come muted and italic (<Mono>data-forecast</Mono>), with
        Pepper&apos;s sparkle and &quot;+&quot;; <Mono>DaySales</Mono> a Forecast block saying whose the figure
        is, each venue as the manager&apos;s or Pepper&apos;s, Closed, and the venues with none (&quot;Forecast
        for the whole week: below&quot; for a Weekly week), with a link to the page; on a past day the Forecast
        group and on any day of a Weekly week the week block (Admin parts, above).{' '}
        <Mono>sales_by_channel</Mono> carries the same: <Mono>forecast_from</Mono> (whose; the{' '}
        <Mono>sales_forecast</Mono> tool&apos;s <Mono>forecast_by</Mono> is the level), <Mono>no_forecast</Mono>{' '}
        (the venues with none), <Mono>closed</Mono>, and with one venue the past days&apos; manager&apos;s and
        Pepper&apos;s figures with how far each was off and a Weekly week once as <Mono>week_forecast</Mono>.
      </P>

      <H3>Pepper&apos;s proposal (F3)</H3>
      <P>
        The numbers are one pure rule, <Mono>shared/salesForecast.js</Mono> (public; no database, no clock but
        the <Mono>today</Mono> and <Mono>now</Mono> it is given), design 5.3 to 5.8 without the bias and
        judgement steps. <Mono>makeHistory()</Mono> takes daily sales (with a final flag), marks and Local info
        events; <Mono>screenDays()</Mono> leaves out a day under 0.4 or over 2.5 times the middle of its weekday
        over the 6 weeks around it (holidays, days not final and marked days are not screened). The base for an
        ordinary day: R, the middle of the same weekday&apos;s ordinary days over the last 6 weeks, moved for
        the season as last year moved; L, last year&apos;s same weekday (364 days back, the middle of m - 7, m and
        m + 7) times growth (this year against last over 8 weeks, at least 20 day pairs, held to 0.67 to 1.5);
        the base is half and half, or whichever there is. A holiday (<Mono>holidaysFor()</Mono>: England and
        Wales bank holidays with substitute days, and special days: Valentine&apos;s, Mothering Sunday, Easter
        Saturday and Sunday, Father&apos;s Day, Christmas Eve, 27 to 31 December, the Sunday before a Monday
        bank holiday) takes last year&apos;s same holiday, as a multiple of a usual day then, times the usual
        now (<Mono>lastYearMatch()</Mono>); with no last year, or last year&apos;s day marked unusual, it is
        forecast as an ordinary day. With no recent usual and no last year, but at least 7 open days with sales
        in the last 6 weeks (<Mono>ROUGH_MIN_DAYS</Mono>), the base is rough (<Mono>roughBase()</Mono>: the
        average open day times the weekday&apos;s own average against it); with fewer the day has no figure.
      </P>
      <P>
        Then bookings, on the Till only: covers booked by now against the usual by now on the same weekdays
        (<Mono>coversFactor()</Mono> from the stock forecast, held to 0.5 to 2, nothing when fewer than 4 covers
        are usual), times the share of the day&apos;s sales booked guests bring (seated sales over sales, 4
        weeks; pending payment, cancelled and no-show bookings out). Then weather, where the venue&apos;s last
        365 days show a clear effect for the day&apos;s class (wet, hot over 24 C, cold under 5 C, mild): at
        least 20 such days, an effect more than 2 standard errors from 1, shrunk toward 1 by 20 days, held to
        0.75 to 1.25, never in a rough proposal. Rounding: each step is the change in the running total rounded
        to whole pounds, so the steps add up to the figure; the channels split the rounded day by largest
        remainder (shares from the last 4 weeks), parts each channel by its share over the 6 weeks. A day the
        venue&apos;s schedule closes (<Mono>openDatesOrNull()</Mono>) is 0 with one step. The week&apos;s quality is
        its weakest open day with a figure; a week with no figure on any day is not kept.
      </P>
      <Code>{PEPPER_DAY}</Code>

      <H3>Runs, marks and the job (F3)</H3>
      <DataTable
        head={['Table (353)', 'Holds', 'Report decision']}
        rows={[
          ['sales_forecast_proposals', "one row per run of a venue's week, never changed: week_start (a Monday), made_at, made_by_name (null: the nightly job), quality, inputs, days (above); notes_id (F5: the weekly notes whose judgement the run applied); error unused", 'out'],
          ['forecast_day_marks', "a venue's day marked unusual or confirmed ordinary: kind, reason, by_name, at; one per venue and day", 'settings'],
          ['forecast_venue_settings (columns)', 'proposed_on (the local date the job last claimed), proposal_error (the last nightly run\'s failure, null after a good one)', 'settings'],
        ]}
      />
      <P>
        In <Mono>salesForecastSvc.js</Mono>: <Mono>proposeWeeks()</Mono> reads everything once (830 days of
        sales, slots for part weeks, marks, Local info events and weather, the open days, bookings over the 26
        weeks before and last year&apos;s matched days) and inserts one run per week with figures;{' '}
        <Mono>proposeWeek()</Mono> is one week, with the 8 weeks ahead check for the page;{' '}
        <Mono>pepperAsOf(tx, tenantId, venueId, days, at)</Mono> reads each day from the latest run of its week
        made by <Mono>at</Mono> (one moment, or from F4 a moment per day, <Mono>{'{ [day]: at }'}</Mono>, in one
        LATERAL query; from the follow-up a wrapper on <Mono>pepperAsOfMany()</Mono>, which picks runs by id
        and reads each run&apos;s days once); <Mono>pepperView()</Mono> shows a run as one
        person may see it (decision D5): the sum of the venue&apos;s channels they may see
        (<Mono>pepperDayFigure()</Mono> with <Mono>readWeek()</Mono>&apos;s <Mono>shown</Mono>, as the calendar
        and the Accuracy tab pass it, so the three give one figure), the
        steps&apos; pounds and the base step&apos;s words (which name the whole day&apos;s takings) only for
        someone who sees every channel and when the run split the day into no channel they can&apos;t see,
        cover counts only with Bookings View, and the Local info entries the run read (each day&apos;s{' '}
        <Mono>inputs.events</Mono>) only with Local info View (<Mono>seesLocalInfo</Mono>, which{' '}
        <Mono>mustSeeSales</Mono> sets from <Mono>permissionAtLeast(levels.local_info, &apos;view&apos;)</Mono>;
        the weather stays, as the weather step names it anyway).
      </P>
      <P>
        The job <Mono>api/src/jobs/sales-forecast.js</Mono> runs <Mono>sweepSalesForecast()</Mono> every 15
        minutes in every API process. System mode lists the active venues of active groups with the module on;
        a venue past 06:00 local claims its local date with one statement,{' '}
        <Mono>INSERT INTO forecast_venue_settings ... ON CONFLICT (venue_id) DO UPDATE SET proposed_on = ...
        WHERE proposed_on IS DISTINCT FROM ... RETURNING</Mono>, so a venue with no settings row is claimed too
        and two sweeps at once run it once. It then makes <Mono>nightlyWeeks(today)</Mono>, this week and next
        (from the venue&apos;s trading day), and writes a failure into <Mono>proposal_error</Mono>; it never
        touches the manager&apos;s figures. The week&apos;s <Mono>proposal</Mono> carries that window in dates
        (<Mono>nightly</Mono>, <Mono>offered_from</Mono>, <Mono>nightly_from</Mono>, <Mono>past</Mono>,{' '}
        <Mono>weeks_ahead</Mono>), so the page never works one out, and <Mono>windowWords(proposal)</Mono>{' '}
        gives the server&apos;s words for a week outside it (&quot;Pepper makes figures for the current week and the
        next 8 weeks only: it can make this week&apos;s from Monday 25 January.&quot;, or &quot;Pepper made no
        figures for this week.&quot;), used by <Mono>set_sales_forecast</Mono>&apos;s take <Mono>pepper</Mono>{' '}
        and <Mono>reviewWeek()</Mono>&apos;s 422 (before its model call).
      </P>
      <P>
        The page: a Pepper row above Yours (each part block and the day&apos;s total at Per part of the day;
        its Week cell is the days&apos; sum, blank when a day has none, as Take at Weekly), a
        line with when and by whom, the quality and a failed run, <Mono>Make Pepper&apos;s figures</Mono> and{' '}
        <Mono>Take Pepper&apos;s figures</Mono> (into the draft for every place not started, in the form on
        screen; saves nothing), the holiday and Closed under each day&apos;s name (from the follow-up also the
        weather, the Local info mark and the bookings pace: <Mono>dayHead.jsx</Mono>, Admin parts above), last
        year&apos;s matched date
        under its figure on a holiday match, and the day&apos;s detail,{' '}
        <Mono>admin/src/components/forecast/PepperDay.jsx</Mono>, with the marks for Manage on a day that has
        ended. The detail&apos;s Actual follows the grid: a day or channel still waiting with nothing counted
        reads Waiting with its reason, never a 0.
      </P>

      <H3>Accuracy and the bias step (F4)</H3>
      <Code>{ACCURACY}</Code>
      <P>
        Nothing about accuracy is stored: <Mono>readAccuracy()</Mono> in <Mono>salesForecastSvc.js</Mono> reads
        the actual live through <Mono>salesByChannel()</Mono> for the person&apos;s channels, so a late sync
        changes the record by itself. The period is the <Mono>weeks</Mono> weeks ending with the one that holds
        yesterday (that one so far), up to yesterday. A day is compared only when it is final on every channel
        the person sees; the rest are in <Mono>waiting</Mono> with each channel&apos;s reason. Days marked
        unusual and the latest run&apos;s <Mono>inputs.screened</Mono> days nobody has marked since are left out
        (accuracy()&apos;s <Mono>unusual</Mono>; <Mono>unusualDays()</Mono>, shared with the calendar), with a
        weekly figure&apos;s whole week. Pepper&apos;s record: each day&apos;s{' '}
        <Mono>pepperDayFigure()</Mono> against <Mono>pepperAsOf()</Mono> at <Mono>dayStart(venue, day)</Mono> (local midnight plus the
        till&apos;s <Mono>day_starts_at</Mono>, <Mono>DAY_STARTS_AT</Mono> when none: the same moment{' '}
        <Mono>businessDate()</Mono> turns the day on clock-change days too). The manager&apos;s record: each
        figure as stored (it can&apos;t change once its day starts) through <Mono>forecastSum()</Mono>, with
        channels only when there is no <Mono>all</Mono> cell; a weekly figure against its whole week once all
        seven days are final. Head to head: each figure against <Mono>pepperAsOf()</Mono> at the latest{' '}
        <Mono>updated_at</Mono> of its cells, a weekly figure against the sum of that run&apos;s seven days.
        The misses are the <Mono>MISSES_SHOWN</Mono> (10) days missed most in pounds by either; each carries{' '}
        <Mono>pepper_at</Mono> so the tab opens the week with <Mono>?pepper_at</Mono> and shows the run Pepper
        had then.
      </P>
      <P>
        The bias step, <Mono>biasCorrection(H, past, cut)</Mono> in <Mono>shared/salesForecast.js</Mono>:{' '}
        <Mono>past</Mono> is <Mono>proposalInput()</Mono>&apos;s <Mono>pepperPast</Mono>, each day&apos;s{' '}
        <Mono>before_bias</Mono> from <Mono>pepperAsOf()</Mono> at its day start, from 56 days before the
        earlier of the week&apos;s first day and today, to yesterday. Over the <Mono>BIAS_WEEKS</Mono> (8) weeks
        before the cut, on the ordinary days with a figure: ratio = sum actual / sum before_bias; with at least{' '}
        <Mono>BIAS_MIN_DAYS</Mono> (20), c = 1 + (ratio - 1) x n / (n + <Mono>BIAS_SHRINK</Mono> 10), held to
        0.9 to 1.1; the step is the running total (base, bookings, weather) x (c - 1), split by channel with the
        base. It is listed only when measured and not in a rough proposal; held at the cap, it adds the flag
        &quot;Pepper has been more than 10% off here: look at the steps&quot;. Its words (&quot;about 6% low&quot;)
        come from <Mono>highLow(sum before_bias, sum actual)</Mono>, the same formula as the tab&apos;s high or
        low, not from c. A marked day&apos;s <Mono>final</Mono> lets the tab show Waiting for a mark whose sales
        aren&apos;t all in. A steady 10% under-forecast
        leaves about 1.6% (about 2% with 15% daily noise) in the shared tests.
      </P>
      <P>
        The tab is <Mono>admin/src/components/forecast/AccuracyTab.jsx</Mono> (query key{' '}
        <Mono>{"['forecast-accuracy', venueId, weeks]"}</Mono>; bars as plain divs, no chart library); the
        marks are <Mono>DayMark.jsx</Mono>, shared with <Mono>PepperDay.jsx</Mono>, which invalidates the week
        and the accuracy. The fixture reads the accuracy and a week at a day start; the tests are{' '}
        <Mono>shared/test/salesForecast.test.mjs</Mono> and <Mono>api/test/forecast-accuracy.test.mjs</Mono>.
      </P>

      <H3>Pepper&apos;s words (F5)</H3>
      <DataTable
        head={['Table (354)', 'Holds', 'Report decision']}
        rows={[
          ['sales_forecast_notes', "what the model wrote about a venue's week, kept whole: week_start (a Monday), kind (week | review), made_at, made_by_name (null: the job), body, left_out (the refused adjustments with why), error", 'out'],
          ['forecast_venue_settings (columns)', "notes_week (the Monday the job last claimed notes for), notes_error (why the last weekly notes weren't written, null after a good write)", 'settings'],
        ]}
      />
      <Code>{NOTES_BODY}</Code>
      <Code>{AI_ROUTES}</Code>
      <P>
        <Mono>api/src/services/forecastNotesSvc.js</Mono>: <Mono>writeNotes()</Mono> reads the week as
        someone who sees every channel (D5), makes a run first if the week has none, and gives the model
        (<Mono>askForJson()</Mono>, use <Mono>forecast</Mono>, outside any transaction) each day&apos;s figure{' '}
        <em>before</em> judgement with its steps (the judgement step left out), last year, bookings words,
        weather, the Local info entries by ref (E1, E2 ..., never ids), 8 weeks&apos; accuracy, the worst days
        and the data flags (days of the last week waiting on a channel); a day next to a closed one carries{' '}
        <Mono>next_to_closure</Mono> (<Mono>closedAround()</Mono> reads the day before the week and the day
        after it too). The week goes in a block said to be data. Only this week and the next{' '}
        <Mono>PROPOSE_WEEKS_AHEAD</Mono> (8), the weeks Pepper makes figures for, are written: any other week
        is a 400 before any model call. The kept adjustments go in <Mono>body.adjustments</Mono>; if the week
        has kept adjustments (or its latest run had some), the week is proposed again so they become the
        judgement step, stamped at least a millisecond after the run made before the call, so it is the
        latest run even when the two would tie. A good write clears a <Mono>notes_error</Mono> for that
        week. <Mono>proposeWeeks()</Mono> always applies the week&apos;s latest notes&apos;
        adjustments and records <Mono>notes_id</Mono>.
      </P>
      <P>
        The rules are <Mono>judgementRules()</Mono> in <Mono>shared/salesForecast.js</Mono>, in order, the first
        that fails giving the <Mono>why</Mono>: a day of the week; not started (after today&apos;s trading
        day); pct not 0; at most <Mono>JUDGEMENT_MAX_PCT</Mono> (20) either way; a reason; channel{' '}
        <Mono>all</Mono> or one the venue has; <Mono>because</Mono> an entry ref of kind events, traffic or
        incidents on that day, or <Mono>closure</Mono> (closed the day before or after, not that day),{' '}
        <Mono>holiday</Mono> (a holiday or special day forecast without last year&apos;s) or{' '}
        <Mono>data</Mono> (a data flag this week), present on the day (<Mono>judgementCauses()</Mono>);
        anything else is refused, naming the weather, bookings, last year / growth / season or accuracy when it
        says one of them (<Mono>COUNTED</Mono>), or an unknown ref; and the day&apos;s kept pcts up together
        within 20%, and down together within 20% (per direction, so the bookings reduction below can only
        shrink a direction&apos;s total). Step 9, <Mono>applyJudgement()</Mono>: each adjustment is pct of the
        day&apos;s running total, also one naming a channel, whose pounds then go on that channel; one on{' '}
        <Mono>all</Mono> or the Till moving the day the
        same way as the bookings step is reduced by what is left of the bookings step&apos;s pounds, never below
        0. The step&apos;s words carry pounds only for someone who sees every channel, and the reasons too:{' '}
        <Mono>pepperView()</Mono> gives anyone else <Mono>reason: null</Mono> (the model wrote it from every
        channel&apos;s sales, D5). The bias step measures <Mono>before_bias</Mono>, which is before judgement.
      </P>
      <P>
        <Mono>reviewWeek()</Mono>: the draft&apos;s figures as the person sees them (<Mono>forecastSum()</Mono>)
        for the days not started (a weekly figure as one row on its Monday), Pepper&apos;s figure with
        judgement, last year, the recent usual and the person&apos;s habit by weekday go through{' '}
        <Mono>compareForecasts()</Mono> (talk about a day that differs by <Mono>REVIEW_PCT</Mono> 10% and{' '}
        <Mono>REVIEW_MIN_PENCE</Mono> £50, or repeats a habit: <Mono>HABIT_PCT</Mono> 10% over 8 weeks the same
        way and <Mono>HABIT_GAP</Mono> 5% from Pepper&apos;s); the model gives each listed day a verdict and an
        overall line. It always calls the model, even with nothing listed, and stores a review row with{' '}
        <Mono>seen</Mono>. The week is read with the asker&apos;s <Mono>seesLocalInfo</Mono> (the route passes{' '}
        <Mono>req.seesLocalInfo</Mono>; the service&apos;s default is false), so without Local info View the
        model is given no <Mono>local_info</Mono> entry titles. <Mono>notesView()</Mono> in <Mono>salesForecastSvc.js</Mono>: notes seen by{' '}
        <Mono>every</Mono> are for someone who sees every channel; a review for them or anyone who sees all of
        its channels; anyone else gets <Mono>{'{ id, kind, made_at, made_by_name, hidden: true }'}</Mono>.
      </P>
      <P>
        The weekly notes: <Mono>sweepForecastNotes()</Mono> runs in the same job after{' '}
        <Mono>sweepSalesForecast()</Mono>. A venue with <Mono>pepper_notes</Mono> on (and a settings row, which
        the numbers&apos; claim makes), on its local Thursday past <Mono>RUN_AFTER</Mono> (06:00) and once{' '}
        <Mono>proposed_on</Mono> is today, claims next Monday with{' '}
        <Mono>UPDATE ... SET notes_week = next WHERE notes_week IS DISTINCT FROM next RETURNING</Mono>; then the{' '}
        <Mono>ai_assistant</Mono> module and <Mono>pepperOn()</Mono>, then <Mono>writeNotes()</Mono> with person
        null (the group&apos;s month only). Any failure goes in <Mono>notes_error</Mono>, shown on the page with
        the week it was for; a good write clears it. The figures never wait on the notes.
      </P>
      <P>
        Pepper&apos;s tools, <Mono>api/src/ai/tools/forecast.js</Mono> (order 105, section forecast), all
        through the routes with <Mono>callApi()</Mono>: <Mono>sales_by_channel</Mono> (Till reports, Cash-up
        or Online orders View; at most 62 days), <Mono>sales_forecast</Mono> (Forecast View: the week with
        steps, judgement, notes, review and <Mono>compareForecasts()</Mono>&apos;s <Mono>talk_about</Mono>),{' '}
        <Mono>forecast_accuracy</Mono> (Forecast View; weeks 4, 8 or 12, else 422) and{' '}
        <Mono>set_sales_forecast</Mono> (Forecast Use, confirm, reversible: monday..sunday or week_total in
        pounds, channel and part optional, or take <Mono>pepper</Mono>; the card pins the venue, week,{' '}
        <Mono>last_save_id</Mono> and Pepper&apos;s run; the PUT carries the Pepper headers so the save is
        logged as Pepper&apos;s; Undo puts the week back unless someone saved since (409) or a changed day has
        started). Registry: <Mono>shared/registry/forecast.js</Mono>. Analysing a manager&apos;s forecast is the
        chat model reading <Mono>sales_forecast</Mono>; no tool makes Pepper&apos;s figures or notes. The
        tools print what the page shows: <Mono>salesText()</Mono> gives a day not final, not today and with
        nothing counted as waiting, never a 0, and a total with such days as not all in; with the venues in
        different currencies (<Mono>currency</Mono> null) <Mono>sales_by_channel</Mono> lists each venue in its
        own currency with no total; <Mono>talk_about</Mono> covers only days not started;{' '}
        <Mono>notes_not_written</Mono> only on the week the error was for; and take <Mono>pepper</Mono> at part
        level writes each part and the Rest of the day (<Mono>part_id</Mono> null) from the run&apos;s{' '}
        <Mono>parts</Mono>, refusing a run not split into parts (422: make them again, or, at a venue with no
        active parts, add them on Settings, since its runs have none). A week with no run outside the window
        gets <Mono>windowWords()</Mono>. <Mono>sales_by_channel</Mono> carries the calendar&apos;s forecasts
        (Forecasts on the calendar, above).
      </P>
      <P>
        The page: <Mono>admin/src/components/forecast/PepperNotes.jsx</Mono> (<Mono>PepperNotes</Mono>, the
        notes card with Ask Pepper; <Mono>PepperReview</Mono>, Ask Pepper about my forecast with the verdicts and
        Use Pepper&apos;s figure, which fills the draft only; <Mono>verdictsByDay()</Mono>;{' '}
        <Mono>reviewChannels()</Mono>, the channels a review was on when its <Mono>seen</Mono> is a list, which
        the card, the Pepper says row and the day&apos;s verdict name; Ask Pepper shows only while the week is in
        the proposal window, <Mono>proposal.can_propose</Mono>), the Pepper says row
        in <Mono>ForecastWeek.jsx</Mono>, the notes and verdict in <Mono>PepperDay.jsx</Mono>, and in{' '}
        <Mono>AccuracyTab.jsx</Mono> the without-judgement line (<Mono>without_judgement</Mono>, when{' '}
        <Mono>judged_days</Mono> &gt; 0) and What I have been getting wrong (<Mono>learning</Mono>). Tests:{' '}
        <Mono>shared/test/salesForecast.test.mjs</Mono> and <Mono>api/test/forecast-pepper.test.mjs</Mono> (the
        stand-in model); the fixture keeps a notes and a review row.
      </P>

      <H3>How the figure differs from other screens</H3>
      <DataTable
        head={['Screen', 'Its figure', "The reader's"]}
        rows={[
          ["The till's Z (dayFigures())", 'Net sales', 'the same for Till plus Kiosk (pinned by a test)'],
          ['A stored Loyverse or Square day (dayFiguresFromStored())', 'net_sales: item gross less refunds and receipt discounts, ignored lines in', 'item lines of sale receipts, refunds and ignored lines out (pinned: net_sales plus the refunds less the ignored lines)'],
          ['The Online orders page', "counted orders' totals, tips in, discounts off", 'lines after discounts, no tips or fees'],
          ["Today's sales chip (daySales())", 'till net with refunds apart, plus Loyverse net with refunds netted', 'as above'],
          ['Cash-up and the reports', 'their own sums', 'not read'],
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
