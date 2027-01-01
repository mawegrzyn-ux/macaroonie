# Sales forecast and sales by channel (design)

**Status: design v2, 15 Dec 2026, revised after one review (35 findings, each answered in the Review section
at the end). Wave 1 is being built (16 Dec 2026): R0, S0, A0 and F1, then L1; waves 2 and 3 are not
started.** Written from `main` at 541bf05 (highest migration 349; 350 was the Local info calendar icons, since
merged), from three maps of the code (where every sale lives, the forecast's inputs, the calendar and the
page's place in the app) and the owner's answers. Each step below is built, reviewed and merged in order;
what each step actually did is in `docs/claude/history/forecast.md`, what is left in
`docs/claude/outstanding/forecast.md`, and the key files and mistakes to avoid in `docs/claude/areas/forecast.md`.
Where building a step found the design wrong about the code, the text below is corrected and says so
("Corrected in F1").

Every claim about the code names its file and function. "Not found" means it was searched for and is not
there; "not checked" means nobody looked. The simulations quoted (named `bias`, `weather` and `revised`
below: the first two test the first draft's rules, `revised` the rules below) were run while designing and
are not kept; F3 and F4's tests are where the rules are pinned.

## The owner's words

- 15 Dec 2026: "lets improve calendar visuals and functionality ... also enable showing sales in calendar
  fields" (the Local info calendar, `/local-info`; its weather and capture icons are a separate step).
- 15 Dec 2026: "another feature - i need sales forecasting tool, with pepper analysis, pepper takes into
  account sales pattern, last year sales where available, weather, bookings in relation to previous weeks
  and years, pepper needs to be able to analyse user forecast, and also propose forecast. also analyse
  accuracy of own forecast against actuals and user forecast against actuals."
- Answers, 15 Dec 2026:
  - The sales figure: "sales by channel (till, online, kiosk, etc) including imports like loyverse".
  - The forecast level: "configured, daily, per day part, or weekly".
  - Where managers enter their forecast: "A Forecast page (Recommended)": a week grid per venue with
    Pepper's proposal, the manager's forecast, last year and actuals side by side, Pepper's analysis and
    accuracy over time; the manager can take Pepper's figures and adjust them.
  - Standing: "all as recommended, lighter reviews, go ahead", "Can we keep testing consolidated".
    Pre-production: no backwards compatibility.

## Steps

| Step | What | Area | Migration | After | Estimate (min) |
|---|---|---|---|---|---|
| R0 | `SOLD_FROM.till` takes a `test` option; `gloriaDayRows()` takes `{ items: false }` (subtotal and tax instead of the items) | recipes | - | - | 30 |
| S0 | `bookingRows()` exported from the stock forecast service, `loadCovers()` built on it; `bookedCovers()` takes a `compareDays` option | stock | - | - | 35 |
| A0 | Pepper's `forecast` use label and the words for `set_sales_forecast` (pepper `context.js`; reports `shared/pepperActions.js`) | pepper, reports | - | - | 15 |
| F1 | The forecast area; the sales by channel reader with its final-day rules; the calendar's sales route and parts | forecast | - | R0 | 160 |
| L1 | Sales in the Local info calendar's cells and day window | local-info | - | F1, calendar icons (350) | 75 |
| F2 | The Forecast module and page, settings, parts of the day, the manager's forecast, the Delivery apps channel, forecasts on the calendar's days to come, the new tables' report decisions (forecast; core `modules.js`; reports `catalogue/files.js`) | forecast | 351, 352 | F1 | 240 |
| F3 | Pepper's proposal: the shared rule (season, last year, holidays, bookings, weather, the screen for unusual days, rounding), day marks, the nightly job, Take Pepper's figures, the day detail | forecast | 353 | F2, S0 | 330 |
| F4 | Accuracy: the tab, head to head at the manager's lead time, the bias step | forecast | - | F3 | 130 |
| F5 | Pepper's words: weekly notes, judgement adjustments, the review of the manager's figures, Pepper's tools | forecast | 354 | F4, A0 | 210 |

Waves, each tested once as a group (the owner's consolidated testing):

- **Wave 1:** R0, S0, A0, F1, then L1 once the calendar icons PR has merged. About 315 minutes of build plus
  about 90 for the group's test pass, review and fixes.
- **Wave 2:** F2 and F3, one pull request. Managers can forecast with Pepper's numbers from here. About 570
  plus 150.
- **Wave 3:** F4 and F5, one pull request. About 340 plus 120.

About 1,225 minutes of build and 360 of testing, review and fixes: roughly 26 hours of agent time on the
current scale (`docs/claude/estimates.md`). Seven pull requests. **Migration numbers** follow rule 8: each
branch takes the next number after the highest on main when the branch starts, and a number is never
changed afterwards (`.claude/skills/macaroonie-ci-lessons/SKILL.md`: a renamed file applies a second time).
The numbers above assume nothing else merges a migration first.

**Left out at review, because the owner did not ask for them** (outstanding 201 to 203, 205): a Today task
for next week's forecast, a report subject and starter, a History list of saves on the page, and one-off
bank holidays a group adds.

---

## 0. In short

- **One reader of sales by channel**, `salesByChannel()`, in a new `forecast` area, public. It is built on
  the "counts as sold" rules that already exist (`SOLD_FROM` and `gloriaDayRows()` in
  `api/src/services/recipeCoverageSvc.js`) and reads live. Everything in this plan reads sales through it.
  It is not the only sum of sales in the code: Today's chip, the stored Loyverse day, the Online orders page
  and the report subjects each sum their own way, and 1.11 lists how its figure differs from each.
- **The figure** is sales after discounts with VAT in. For our till that is the Z's Net sales
  (`dayFigures()` in `shared/pos/reports.js`), pinned by a test. No tips, service charge, delivery fees or
  voucher sales; refunds are not taken off. Sales ex VAT is carried beside it where the source knows the VAT.
- **Channels:** Till, Kiosk, Online orders, GloriaFood, the other till by name (Loyverse, Square), and
  Delivery apps (typed into Cash Recon, day only, a venue setting because it can double count). Each is
  seen by the people whose modules already show it, so a group that switches the till off still sees its
  imported sales.
- **The calendar** shows each day's sales total at the bottom of its cell, the split by channel in the day
  window, and the forecast on days to come.
- **The Forecast page** (`/forecast`, Money section) is a week grid per venue: Pepper's figures, yours
  (inputs, one Save for the week), last year and actual, a day's breakdown on tap, Pepper's notes, and an
  Accuracy tab. The level (daily, per part of the day, or weekly) and the parts of the day are set per
  venue.
- **Pepper's proposal is arithmetic in shared code**, `shared/salesForecast.js`: the venue's recent usual
  for the weekday, moved for the season as last year moved; last year's level around the same weekday
  scaled by how this year is running; holidays as last year's uplift; covers booked against the usual by
  this point; the weather where the venue's own history shows a clear effect; and a correction for
  Pepper's own recent error. Every step's pounds are kept and shown. The model then writes notes, flags
  what the numbers can't know, and may add bounded judgement adjustments for things the steps don't count.
  It never does the sums.
- **Figures are kept as they were.** The manager's lock when their day starts; every run of Pepper's numbers
  is kept whole, so its figure at any moment can be read back. Accuracy compares each with the actual, and
  head to head sets the manager's figure against Pepper's as it stood when the manager last changed it.

---

## 1. Sales by channel: one reader

### 1.1 The figure

**Recommended (decision D1): sales after discounts, VAT in.** That is:

- our till: the sum of `pos_check_lines.net` on closed checks, lines not voided. `checkTotals()` in
  `shared/pos/pricing.js` spreads check discounts and promotions over the lines (`spread()`), and
  `projectionRows()` in `api/src/services/posSvc.js` stores each line's `net` and `vat`, so the lines add up
  to the Z's Net sales (`dayFigures()`: `sales.net` = subtotal less discount). F1 pins this with a test;
- so a forecast of "£2,400 on Saturday" is the number a manager reads off the till's Z. Other screens show
  other figures (1.11).

**Sales ex VAT is carried beside it where the source knows the VAT** (it is cheap: the lines carry it):

| Channel | Ex VAT |
|---|---|
| Till, Kiosk | `net - vat` per line (as `loadSoldLines()` reads it) |
| Online orders | `vatIncluded(amount, vat_rate)` (`shared/orderPricing.js`). Corrected in F1: per VAT rate per day (or slot), not per line, so it can differ by pennies from a sum over lines |
| Loyverse, Square | `net_pence - tax_pence`, right where the receipt's tax is INCLUDED. Checked in F1: Loyverse's `net_pence` is the line's `total_money` (`normalise()` in `connectors/loyverse.js`), which in the connector's stand-in leaves an ADDED tax out (a 250 line with 13 added); Square's is gross less discounts. The lines don't record whether a tax was included or added, so with an ADDED tax the figure lacks the tax and ex VAT takes it off twice (outstanding 206) |
| GloriaFood | not known: whether `subtotal_pence` holds the tax was not found (`TOTAL_KINDS` in `shared/gloriafood.js` does not say). Shown as "not known" |
| Delivery apps | `cash_income_entries.net_amount` |

The forecast itself is made and judged with VAT in. Ex VAT appears in a day's detail.

### 1.2 Channels, in the operator's words

| Key | Shown as | Where it comes from | Rule reused |
|---|---|---|---|
| `till` | **Till** | our till's checks not taken at a kiosk (counter, table, tab) | `SOLD_FROM.till` |
| `kiosk` | **Kiosk** | our till's checks whose `server_id` is a `pos_devices` row of `kind = 'kiosk'` | `SOLD_FROM.till` (its kiosk join) |
| `online` | **Online orders** | our own online ordering (`orders`, `order_items`) | `SOLD_FROM.online` (`OWN_COUNTED` in `api/src/services/onlineSalesSvc.js`) |
| `gloriafood` | **GloriaFood** | GloriaFood orders | `gloriaDayRows()` with `countsInRecon()` (`shared/gloriafood.js`) |
| `imported` | **the system's name**, for example **Loyverse** or **Square** | another till's receipts (`ext_checks`, `ext_check_lines`) | `SOLD_FROM.imported` |
| `delivery` | **Delivery apps** | Cash Recon income sources of `type = 'delivery'` that count as sales (`isSales()` in `shared/cashRecon.js`) and are not `exclude_from_recon` | the Cash Recon entries; day only |

- The imported channel takes the system's label from `SYSTEMS` in `shared/externalSales.js` (which
  `SALE_SOURCES` is built from; a third system, `simphony`, shows as **Oracle Simphony**), through
  `pos_connections` via `ext_checks.connection_id`. Where a venue has two systems the label joins them
  ("Loyverse and Square"); the label with none is **Other till** (`channelLabel()` in `shared/channelSales.js`).
- Corrected in F1: `CHANNELS` in `shared/channelSales.js` holds the first five; `delivery` is added with the
  venue setting in F2, so wave 1 reads no Cash Recon entries.
- **Since 1 Jan 2027 (migration 449)** Deliveroo and Just Eat orders sent by another tool are stored: where
  `delivery_from_recon` is off and the venue says no till rings them up, the `delivery` channel is read from them.
- Delivery apps (Deliveroo, Uber Eats, Just Eat) have no stored orders anywhere (`shared/deliveroo.js` only
  writes a menu file). The only daily figure is what someone typed into Cash Recon. **A venue that also rings
  those orders into the till would count them twice**, so the channel is a venue setting, off until switched
  on (decision D3, section 3.1).
- Corrected in F2: the sources counted are Cash Recon income sources of type `delivery` that are active,
  not left out of the reconciliation and count as sales (`isSales()`, as Cash Recon's own sums); the figure
  is `gross_amount` (VAT in), ex VAT `net_amount`, no orders, no time (slot null). A day is final when it has
  a counted delivery entry, when its Cash Recon day is submitted, or 7 days after (`DELIVERY_WAIT_DAYS`);
  the reader's answer gains `venues[id].delivery`.
- **Guests** come with the Till channel only: `pos_checks.covers` on closed checks, read once per check.
  Counter checks have no guests (`pos/src/screens/Check.jsx`: "Counter orders have no guests";
  `coversMissing()` in `pos/src/lib/checkOps.js`), so the reader also returns the till's sales on checks
  that have guests (`seated_pence`), which the bookings step needs (5.4 step 6). Imported receipts have no
  covers column (`migrations/290_cash_ext_sales.sql`).

### 1.3 What is not sales

| What | How it is left out |
|---|---|
| Refunds | Not taken off. A till refund counts on the day it was given, apart, as the till's reports do (`dayFigures()`); imported refunds are left out (`SOLD_FROM.imported` reads `kind = 'sale'` unless asked) |
| Cancellations and voids | Only closed till checks count, voided lines out; cancelled imported receipts out; online orders only in `OWN_COUNTED`; GloriaFood only accepted, not test orders |
| Gift vouchers sold | Not sales (`docs/VOUCHERS.md` section 7). They are not check lines, so a line-level reader never sees them; Cash Recon's voucher sources have `counts_as_sales = false` |
| Gift vouchers spent | A tender. The food bought with one is an ordinary sale and counts |
| Tips | Payments, not lines; online `tip` and GloriaFood `tip_pence` are separate columns |
| Service charge, delivery fee, service fee | Charges on the check, not lines; GloriaFood's subtotal is "items after discounts, without tips, delivery or service fees" (`TOTAL_KINDS`) |
| Cash Recon `pos` sources | A copy of the till's or the other till's figure (`fillReconFromDay()` in `posSvc.js`, the stored-day fill). Never read |
| `pos_days.figures` | The Z as printed, stale after a reopen, a late sync or a late refund. Never read |
| `kiosk_sessions` | Kiosk analytics; the sales are already the kiosk's checks |
| Lines the operator ignored on another till (a gift card) | Left out, as `SOLD_FROM.imported` does (`map_state` 'ignored') |

### 1.4 The trading day of each source

Cells and rows are trading days, `YYYY-MM-DD`. Each source already says which trading day a sale is on;
the reader takes it as the source has it.

| Source | Trading day |
|---|---|
| Till, Kiosk | `pos_days.business_date`: set when the day opens with `businessDate(at, tz, pos_settings.day_starts_at)` (`shared/pos/reports.js`). A check sits on the day it was opened. Two `pos_days` rows can share a date, so the reader groups by date |
| Loyverse, Square | `ext_checks.business_date`, set when the receipt is normalised with the link's `day_starts_at` (`normalise()` in `api/src/services/connectors/loyverse.js` and `square.js`). Changing the link's day start does not re-date past receipts (a cash-area limit) |
| Online orders | `orders.service_date`: the venue's calendar date of the order's time, with no day start (`api/src/services/orderSvc.js`). An order for 00:30 lands a day later than the till would put it. Accepted: collection after midnight is rare |
| GloriaFood | Worked out by `gloriaDayRows()`: the fulfil or accepted time by the link's `day_basis`, less its `day_starts_at`, in the venue's zone |
| Delivery apps | The Cash Recon report's date |
| "Today" at a venue | `venueTradingDay()` in `api/src/services/stockSvc.js`: `pos_settings.day_starts_at`, else 04:00 (`DAY_STARTS_AT`). The browser's date is never used |

### 1.5 Times, for parts of the day

The reader can return each day split into **half-hour slots** of the local clock (0 to 47), from:

| Source | Time |
|---|---|
| Till, Kiosk | `pos_checks.opened_at` |
| Online orders | `requested_for`, else `promised_at`, else `placed_at` (when the food is wanted) |
| GloriaFood | the `at` that `gloriaDayRows()` already returns (fulfil or accepted, by the link's basis) |
| Loyverse, Square | `ext_checks.closed_at`, else `opened_at` |
| Delivery apps | none: a whole day only |

The slot is clock time. The day it belongs to is still the source's trading day, so a check at 01:10 on
Saturday's trading day is slot 2 of Saturday.

### 1.6 When a day's figure is final

A day counts in accuracy and in Pepper's history only once it is final, channel by channel. **A day that is
not final shows "waiting" with the reason, never a 0.**

- **Till and Kiosk, at a venue whose till has traded in the last 28 days** (a `pos_days` row dated in
  them): final once a `pos_days` row for that date exists and none for it is still open (`closed_at` null);
  with no row at all, final 3 days after the day (`TILL_WAIT_DAYS`), as 0 (the till did not trade). The till
  and kiosks work offline, and at a hub-first venue the hub sends its events up after the fact
  (`api/src/services/hubFirstSvc.js` header; `pos_events.hub_id`, migration 218), so a day with no row yet
  may simply not have arrived ("waiting for the till to send its day"). At a venue whose till has not
  traded in 28 days: final when the day is over.
- **Loyverse and Square:** `dayCovered(cover, { start, end })` in `shared/externalSales.js` says the sync has
  passed the day's end. The reader reads the cover columns (`pos_connections.sales_synced_to` and the
  history columns of `pos_connection_venues`) itself: `storedDays()` in `api/src/services/storedSales.js`
  is private to cash, `dayCovered()` is public.
- **Online orders:** the trading day is over.
- **GloriaFood:** once `gloriafood_venue_links.last_poll_at` (migration 159) is past the day's end, since a
  missed push is only caught by the next poll; a link with no poll yet, 24 hours after the day's end.
  Checked in F1: a link that only receives pushes never sets `last_poll_at`. Only `pollVenue()` in
  `api/src/services/gloriafoodSvc.js` writes it, and it returns `{ skipped: 'not_polling' }` unless the
  link's `method` is `poll` (`pollAll()` picks only polling links); an API test pushes two orders and reads
  `last_poll_at` still null. A poll that fails writes `last_poll_at` and `last_error_at` with the same
  `now()`, so it would read as a good poll. **Corrected in F1** (`GLORIA_WAIT_HOURS` in
  `shared/channelSales.js`): every link is final 24 hours after the day's end at the latest; before that a
  push link waits ("Waiting a day for late GloriaFood orders"), a polling link is final once a poll that
  did not fail (`last_error_at` before `last_poll_at`) is past the day's end, and otherwise says why
  ("Waiting for GloriaFood's first check", "GloriaFood's last check failed", "Waiting for GloriaFood's next
  check"). So a push link's day is final a day late, and a link whose polls keep failing does not hold
  every day open; an order still stuck in GloriaFood's queue after 24 hours is missed (outstanding 207).
  Orders with no link left are final when the day is over.
- **Delivery apps:** a Cash Recon entry exists for the day, or the day is seven days past.

The reader returns `final` per venue, day and channel. Today is always "so far". Corrected in F1: a value is
`true` or the words for why not, never prefixed: `'so far'` today, `'not yet'` for a day to come, else the
reason ("Waiting for the till to send its day", "The till's day is still open", "Loyverse not synced past
14:00", "Loyverse has not synced yet", "Loyverse's history import hasn't reached this day", and
GloriaFood's above). Only `true` is final (`isFinal()` in `shared/channelSales.js`). Kiosk has a mark only
at a venue with a kiosk device or kiosk sales, GloriaFood and the other till only where linked or sold.

### 1.7 The function, its home and who calls it

```
salesByChannel(tx, tenantId, {
  venueIds,            // null: every venue the caller may see
  from, to,            // trading days, inclusive
  by = 'day',          // 'day' | 'slot'
  test = true,         // include the till's generated test sales (decision D2)
  channels = null,     // visibleChannels(levels): the channels the caller may see
  now = new Date(),    // added in F1: the moment "today" and the final rules are read at (tests pin it)
}) -> {
  rows: [{ venue_id, day, slot?, channel, system?, orders, covers?, seated_pence?, sales_pence, ex_vat_pence,
           test_pence? }],
  final: { [venue_id]: { [day]: { [channel]: true | '<reason>' } } },
  venues: { [venue_id]: { today, timezone, currency } },
}
```

Corrected in F1: `venueIds: null` reads every venue of the tenant (a login limited to certain venues is narrowed by the database since 26 Dec 2026, `docs/VENUE_ACCESS.md`; no venue-level access existed to narrow
it); the caller narrows by `channels`. Each row is one channel at one venue and day (and slot); `slot` is
null when `by` is `'day'`. `test_pence` is the till's generated sales inside `sales_pence`. `venues` gives
each venue's trading day now, zone and currency, so a caller needs no second read.

- **Home:** the new `forecast` area. `api/src/services/channelSalesSvc.js` (the reader) and
  `shared/channelSales.js` (the channel list, labels, `visibleChannels()`, `groupSales()`, compact money
  words) are listed as `public` in `areas.json`, so Local info may call them (rule 31). The names keep
  clear of the stock area's `shared/forecast.js`, `api/src/routes/stockForecast.js` and
  `api/src/services/stockForecastSvc.js` (the item-use forecast).
- **One reading per channel**, grouped by venue and day (and slot): never a loop over days or a route call
  per day:
  - Till and Kiosk: `SOLD_FROM.till`, which today leaves test sales out (`NOT c.is_generated`). **Step R0**
    gives it a `{ test }` option, default off, so stock usage and coverage are unchanged. Sales are grouped
    also by whether the check has guests (`seated_pence`). Guests come from a subquery over the distinct
    checks the same fragment reads, so each check's covers count once (summing covers over joined lines
    would multiply them, and `sum(DISTINCT covers)` would merge two checks with the same count).
  - Online orders: `SOLD_FROM.online`, grouped also by `vat_rate` for ex VAT.
  - Loyverse, Square: `SOLD_FROM.imported`.
  - GloriaFood: `gloriaDayRows(tx, tenantId, venueId, from, to, { items: false })` per venue. **Step R0**
    adds the option: the same select with `subtotal_pence` and `tax_pence` in place of the `items` jsonb,
    still filtered by `countsInRecon()` in JS, so the rule of which orders count stays in
    `shared/gloriafood.js`. The select scans the venue's orders with the trading day worked out in SQL (no
    index on it); F1's timing run includes it.
  - Delivery apps (from F2): `cash_income_entries` joined to `cash_income_sources` and
    `cash_daily_reports`, with `isSales()` applied to the source. A plain read of another area's tables,
    as `loadCovers()` reads `bookings` (the rule is reused, not rewritten).
- **Every caller in this plan goes through it**: the calendar route, the Forecast page, Pepper's proposal
  and tools, the job. Today's sales chip (`daySales()` in `api/src/services/opsToday.js`) keeps its own sum
  (1.11); moving it onto this reader is a shell follow-up.

### 1.8 Read live; no stored rollup to start with

- **Live, because the actuals keep changing after the day:** a check reopened after its Z, a late refund, a
  hub that syncs late, Loyverse catching up every 15 minutes and re-normalising a changed receipt, online
  order statuses. A live read is always right; a stored one needs a fingerprint per day to know when to work
  a day out again (the `stock_usage_marks` pattern in `api/src/services/stockUsageSvc.js`), which is a
  known source of fix rounds.
- **The cost, estimated from `docs/REPORTS.md` section 19.1, not measured:** about 0.6 to 0.75 s for one
  venue over two years at line level; a 42-day calendar for ten venues well under half a second. Pepper's
  proposal reads 830 days once per venue per night (`HISTORY_DAYS`, 5.2); the page reads one week plus last
  year's weeks around it.
- **F1 measures it** on generated test sales (`generateTillSales()` in
  `api/src/services/tillTestDataSvc.js`, at most 31 days a call, up to 1,100 days back), for one venue and
  ten venues over 830 days, with a GloriaFood link, and writes the timings in the area notes.
- **Only if a measurement is over budget** (one venue over 830 days above 1.5 s, or the calendar month
  above 0.5 s): a stored table `channel_sales_days` behind the same function, kept by a job with a per-day
  fingerprint per channel as `stock_usage_marks` does, recent days (the last 14) always read live. The
  function's signature does not change, so no caller does.
- **Measured in F1** (16 Dec 2026; the table is in `docs/claude/areas/forecast.md`): one venue over 830 days
  0.79 s, within budget; the 42-day calendar for ten venues 0.59 s, **over the 0.5 s budget by about 0.1 s**.
  The till's part is a scan of every line in `pos_check_lines` (no index serves `SOLD_FROM.till`'s tenant
  and date filter), so it grows with the table, not the range. The run also found the reader's first
  version at 4.1 s for that month (a join to `venues` the planner ran once per venue) and 2.2 s for one
  venue's 830 days under a generic plan; both are fixed in the reader. The stored table needs a migration,
  which F1 does not have: outstanding 208, with smaller steps in the recipes area to try first.

### 1.9 Weeks and parts of the day from the same rows

`groupSales(rows, { by: 'day' | 'part' | 'week', parts })` in `shared/channelSales.js` is the one grouping:

- Weeks are Monday to Sunday: `mondayOf()` in `shared/reports/period.js` (no week-start setting exists).
- Parts of the day come from the venue's parts (section 3.2): each slot falls in the part whose clock range
  holds it; a part whose end is before its start runs past midnight. Slots in no part, and channels with
  no times (Delivery apps), go to **Rest of the day**, so the parts always add up to the day.
- The forecast, the actuals and the accuracy all group through this, so a part means the same hours on
  both sides.

### 1.10 Who sees which channel

`visibleChannels(levels)` in `shared/channelSales.js`, with the levels from `permissionLevels(req, [...])`
(`api/src/middleware/auth.js`), ranked with `permissionAtLeast()` (rule 5). Each channel follows the module
that already shows it:

| Channel | Needs View on |
|---|---|
| Till, Kiosk | Till reports (`pos_reports`) |
| Online orders | Online orders (`web_orders`) |
| GloriaFood, Loyverse, Square | Cash Recon (`cash_recon`) or Till reports |
| Delivery apps | Cash Recon |

- **Why not Till reports for everything:** Till reports is in the switchable Till group (`MODULE_GROUPS`
  key `pos`: `pos_setup`, `pos_reports`, `remote_access`, `api/src/config/modules.js`). Switching the group
  off writes every key in it off (`PATCH /module-groups/:key`, `api/src/routes/access.js`), and
  `permissionLevels()` answers `none` for a switched-off module, the owner's too. A group trading on
  Loyverse alone would lose the imported sales the owner named. The integrations are already read under
  Cash Recon (`canView` in `api/src/routes/integrations.js`; only `GET /venues/:venueId/day` needs Till
  reports).
- With the default roles (`MODULES` in `modules.js`): an Operator sees every channel (Till reports view,
  Cash Recon and Online orders manage); a Viewer sees Online orders only (`web_orders` view by default),
  which the Online orders page already shows them.
- A reply that leaves channels out names them (`hidden_channels`).

### 1.11 How the figure differs from other screens

Help and Docs say this plainly, and F1's tests pin the first two lines for one fixture day:

| Screen | Its figure | The reader's |
|---|---|---|
| The till's Z (`dayFigures()`) | Net sales | the same for Till plus Kiosk (pinned) |
| A stored Loyverse or Square day (`dayFiguresFromStored()` in `shared/externalSales.js`, read through `api/src/services/storedSales.js`) | `net_sales` = item gross less refunds less receipt discounts, ignored lines in | the item lines' net of sale receipts, refunds and ignored lines left out (pinned: the reader against `net_sales` with refunds added back and ignored lines taken off) |
| The Online orders page (`api/src/services/onlineSalesSvc.js`) | "counted orders' totals (tips included, discounts taken off)" | lines after discounts, no tips or fees |
| Cash Recon | what was typed or filled per income source | not read (1.3) |
| Today's sales chip (`daySales()`) | till net with refunds apart, plus Loyverse net with refunds netted | as above |
| Reports (`sales.checks`, `online.sales` in `api/src/reports/catalogue/`) | their own sums; `sales.checks` keeps ignored lines | as above |

---

## 2. Sales in the Local info calendar

The calendar is `MonthCalendar` in `admin/src/pages/LocalInfo.jsx` (the grid from `monthGrid()` in
`shared/localInfo.js`, 42 cells, Monday first). The icons step (another worktree, migration 350) rebuilds
the cell: a top row with the day number and the weather, then the entries, and three widths (`titles`,
`icons`, `narrow`). Sales fit into that cell, so **L1 is built after the icons step merges** (both change
`MonthCalendar`).

### 2.1 What a day cell shows

- **One line at the bottom of the cell** (`mt-auto`, `data-testid="li-cell-sales"`): the day's total of the
  channels the person may see, in tabular figures, compact where the cell is small (`£1.2k`; `£1,240` in
  the `titles` width). In the `narrow` width it shows the compact figure, or nothing when there is no room.
- **Past days:** the actual; "waiting" in the spoken words when a channel is not final.
- **Today:** the total so far (closed checks), muted, with "so far" in the cell's spoken words.
- **Days to come (from F2):** the forecast: the manager's figure where entered, else Pepper's, in the muted
  italic style with "Forecast" in the spoken words and the title. Only for people with Forecast View. A
  manager's figure typed as a total (3.3) shows only to people who see every channel of the venue; others
  see the sum of the channels they may see.
  Corrected in F3: the cell shows the manager's figure only; Pepper's figure where the manager has none is
  not built (`calendarForecasts()` reads `sales_forecasts` alone; outstanding 215).
- **No placeholder** on a day with nothing to show, and nothing at all (no line, no words, no `data-*`)
  for someone who may see no channel.
- The cell's spoken label (`cellWords()` from the icons step) gains the sales words only when they were sent.
- A **Sales** switch beside the view switch shows or hides the line, remembered in the browser
  (`localStorage`, wrapped in try/catch, a per-viewer convenience), on by default.

### 2.2 The day window

A small **Sales** block above the day's items:

- each channel the person may see, with its figure, and the total; "so far" for today; a channel whose
  figure is not final says why ("Loyverse not synced past 14:00", "waiting for the till to send its day");
- for a past day with a forecast: "Yours £1,400, Pepper £1,350, actual £1,520 (9% over yours)";
- a link to the Forecast page at that venue and week (`/forecast?venue=&week=`) for people with Forecast
  View, else to Till reports (`/pos/reports`) for people with Till reports View.

### 2.3 Every venue

The calendar's venue filter has **Every venue**. The cells then show the group's total **only when every
venue shown has the same currency** (`venues[].currency`, from `GET /venues`). Otherwise no totals, and one
line above the grid: "Pick a venue to see its sales: your venues use more than one currency." The day window
lists each venue's figure either way.

### 2.4 Who sees it

Per channel as in 1.10. The route answers `{ sees_sales: false, days: {} }` with 200, never 403, so a Local
info viewer's page shows no error. The page runs the query only when the person can view at least one of
Till reports, Online orders and Cash Recon (`usePermission()` on each). Local info's own permission
(`local_info`) still decides who opens the calendar.

### 2.5 How it is built

- **Route (F1, forecast area):** `GET /api/forecast/sales?from&to[&venue_id]`, at most 62 days. Venue ids
  are checked with `requireOwnVenue()` / `refuseOtherTenantsVenues` (rule 4). It answers:

  ```
  { sees_sales, hidden_channels, currency,               // null when the venues' currencies differ
    today: { [venue_id]: 'YYYY-MM-DD' },                 // venueTradingDay()
    days: { 'YYYY-MM-DD': { total_pence, final, waiting?, channels: { till: n, ... },
                            venues: { [venue_id]: { total_pence, final, channels } },
                            forecast_pence? } } }        // from F2, Forecast View only
  ```

  Corrected in F1 (`api/src/routes/salesForecast.js`): the answer also has `channels` (the channels shown,
  `[{ key, label }]`, the other till's label by system), `systems`, `currencies` (`{ [venue_id]: code }`, so
  the day window can write each venue's figure in its own money), `includes_test_sales`, `so_far` on today,
  and `waiting` as `{ [channel]: reason }` on the day and on each venue. Days after every venue's today are
  left out, and so are final days with no sales. A `venue_id` that is not the tenant's answers 404 (another
  tenant's is refused by `refuseOtherTenantsVenues` first; an id that is no venue is checked by the route).
  A range that ends before it starts, or is over 62 days, answers 400.
- **Admin parts (F1, forecast area, public file):** `admin/src/components/forecast/shared.jsx` exports
  `useDaySales({ venueId, from, to })` (query key `['forecast-sales', venueId || 'all', from, to]`),
  `<CellSales>` (the cell's line, given the width mode) and `<DaySales>` (the day window's block).
- **Local info (L1):** `LocalInfo.jsx` calls `useDaySales()` beside `useLocalInfoItems()` and places
  `<CellSales>` and `<DaySales>`. When F2 adds forecasts to the route and to `<CellSales>`, Local info's
  files do not change again.
- **Kept out (each a later small step if wanted):** sales on the `local_info` dashboard widget
  (`LocalInfoWidget`), on Today's week ahead (`WeekAhead` in `admin/src/pages/Home.jsx`) and in Pepper's
  `local_info` tool.

---

## 3. Forecast levels and parts of the day

### 3.1 The settings, per venue

`forecast_venue_settings`, one row per venue (the `stock_venue_settings` pattern: read with
`venues LEFT JOIN`, saved with `INSERT ... ON CONFLICT`; `api/src/routes/stockSetup.js`). **Per venue, not
per group** (decision D4): a café and a dinner restaurant in one group forecast differently. Settings has
"Use for every venue" to copy one venue's settings and parts to the others. Corrected in F2 (the wave 2 fix
round; `copySettings()`): a copied part is matched to the other venue's part of the same name, so a part
with the same name and times is kept with its figures, and one whose times differ is changed or archived as
a time change is (3.2); only that venue's parts with no copied name are left out.

| Setting | Values | Default |
|---|---|---|
| Level | Daily, Per part of the day, Weekly | Daily |
| Count Delivery apps from Cash Recon | on or off, listing the venue's delivery income sources | off (D3) |
| Pepper writes notes each week | on or off | on (D9) |

There is no setting for which channels follow bookings: the bookings step moves only the till's sales on
checks with guests, which is what bookings can be measured against (5.4 step 6).

### 3.2 Parts of the day

- **Named clock ranges per venue**, `forecast_day_parts`: name, starts, ends, sort order. On the hour or
  half hour (1.5). Parts may not overlap; a part may run past midnight (22:00 to 02:00). Hours in no part
  are **Rest of the day**.
- **A starting set** when a venue picks "Per part of the day" with none: Lunch 11:00 to 16:00 and Dinner
  16:00 to 23:00, to edit. Booking sittings (`venue_sittings`) and the rota's shifts (`rota_shifts`) have
  times too, but they belong to other areas and mean other things; they are not the source.
- **Settings tab:** each part on a row with an always-visible grip, drag to reorder (`SortableRows` from
  `admin/src/components/staff/shared.jsx`, rota, public; `@dnd-kit` with Pointer and Touch sensors), a
  Save for the list (one PUT of the whole list, rule 13), and Delete with the inline double confirmation
  (`ConfirmDelete`). A part with forecasts is archived, not deleted, so its past figures and accuracy stay.

### 3.3 What each level stores

| Level | The manager enters | Pepper's figures are kept |
|---|---|---|
| Daily | one figure per day | per day, per channel |
| Per part of the day | one per part (and Rest of the day) per day | per day and per part, per channel |
| Weekly | one figure per week | per day, per channel (they add up to the week; the daily shape helps the rota) |

Pepper always forecasts days, because accuracy by day is the most useful thing to learn from, whatever the
manager's level.

**As a total or by channel:** the manager types **a total** (the default) or opens **By channel**. A total
is stored as it was typed, one figure on the channel key `all`; By channel stores one figure per channel. A
cell holds one or the other, never both: saving one form replaces the other. So a total is judged as a
total and a channel figure by channel (7.2), and the manager is never credited or blamed for a split they
did not make. A person who cannot see every channel of the venue (1.10) enters by channel only, and sees a
total only as the sum of their channels.

### 3.4 What accuracy means at each level

A figure is compared **at the level it was entered, or any coarser one**: parts add up to days, days to
weeks. So:

- Daily: each day's forecast against the day's actual.
- Per part of the day: each part's forecast against the actual in those hours; the day's total also.
- Weekly: each week against the week.
- Pepper is compared by day always, and its days are added up to set beside a weekly or part figure.

Corrected in F4: accuracy by part of the day is not built. A part week's parts are added up to its days and
compared by day (outstanding 231).

### 3.5 Changing the level or the parts later

- A new level applies to weeks that have not started. Weeks already forecast keep their figures at the
  level they were entered, and the page shows such a week at that level.
- Corrected in F2: a week's level is its stored figures' span, else the venue's setting, so a new level
  applies to every week with no figures yet (started or not); a save at another span is refused (409
  `level`). "Sees every channel" (who may type a total) is per venue: the till and online orders always,
  kiosk, GloriaFood, the other till and Delivery apps where the venue has them, and any channel the
  venue already has figures for (`venueChannels()` in `api/src/services/salesForecastSvc.js`).
- A renamed part keeps its figures. **Changing a part's times archives it and makes a new part** with the new
  times (as a delete would), when the part has figures; a part with none is simply changed. Past figures
  and their accuracy keep the hours they were made for.

---

## 4. Storage

### 4.1 Tables

Every table has `tenant_id`, row-level security enabled **and forced**, and the standard policy (rule 3).
Dates are read `::text` (rule 9). Money in integer pence, as the till keeps it. **No `*_sub` column**: who
did something is kept as a name (`*_name`), so no table joins the delete-account page's list
(`api/test/platform-site.test.mjs` fails any new `*_sub text` column not covered there).

**`forecast_venue_settings`** (351): `venue_id` primary key, `tenant_id`, `level` ('day', 'part', 'week'),
`delivery_from_recon boolean`, `pepper_notes boolean`, `updated_at`, `updated_by_name`. F3 adds the job's
columns `proposed_on date` and `proposal_error text`; F5 adds `notes_week date` and `notes_error text`.

**`forecast_day_parts`** (351): `id`, `tenant_id`, `venue_id`, `name`, `starts_at time`, `ends_at time`
(minutes 0 or 30 by CHECK), `sort_order`, `archived_at`.

**`sales_forecasts`** (351): **the manager's figures only**, one row per figure.

| Column | |
|---|---|
| `id`, `tenant_id`, `venue_id` | |
| `span` | 'day', 'part' or 'week' |
| `day` | the day; for a week, its Monday |
| `part_id` | the part for span 'part'; null there means Rest of the day |
| `channel` | a key from 1.2, or `all` for a typed total (3.3) |
| `amount_pence` | integer |
| `updated_at`, `updated_by_name` | when and by whom it last changed |

Unique `(venue_id, span, day, part_id, channel)` with `NULLS NOT DISTINCT` (Postgres 16, as CI runs); index
`(tenant_id, venue_id, day)`.

**`sales_forecast_saves`** (351): each save of the manager's figures. `id`, `tenant_id`, `venue_id`,
`week_start`, `via` ('page' or 'pepper'), `by_name`, `at`, `changes jsonb`
(`[{ day, span, part_id, channel, from, to }]`). Pepper's runs never write here (4.3).

**`sales_forecast_proposals`** (353): **every run of Pepper's numbers for a venue's week, kept whole.**
`id`, `tenant_id`, `venue_id`, `week_start`, `made_at`, `made_by_name` (null for the job), `quality`
('full', 'partial', 'rough'), `inputs jsonb` (what was known: each day's weather, bookings pace, events by
ref, closures, holidays), `days jsonb` (per day: the figure, the steps in pounds with their words (5.8),
`before_bias` (the figure before the bias and judgement steps), `judgement`, the channels, and the parts per
channel), `notes_id` (the notes whose judgement was applied, F5), `error`. Index
`(tenant_id, venue_id, week_start, made_at)`. Nothing is overwritten: Pepper's figure for a day **as it
stood at any moment** is that day in the latest run of its week made before that moment
(`pepperAsOf(tx, tenantId, venueId, days, at)` in the service). About 730 runs a venue a year (two weeks a
night, plus presses); their size is not measured (a pruning job is outstanding item 204 if it matters).
Corrected in F3 (`proposeWeeks()` in `api/src/services/salesForecastSvc.js`): a run is kept only when some
day has a figure (quality 'none' stores nothing; the page's button answers `{ made: false, reason }`).
`inputs` is `{ screened, weather_effects, growth, days: { [day]: { weather, events, open, holiday } } }`:
the bookings pace sits on each day in `days` (`bookings`), not in `inputs`. `days[day]` has no `judgement`
until F5, and `before_bias` equals the figure until F4. `notes_id` and `error` are not written in F3: a
failed nightly run goes to `forecast_venue_settings.proposal_error`.

**`forecast_day_marks`** (353): `tenant_id`, `venue_id`, `day` (primary key with venue), `kind`
('unusual' or 'ordinary'), `reason`, `by_name`, `at`. 'unusual' (a power cut, a flood, a private hire) leaves
the day out of Pepper's history and out of accuracy; 'ordinary' confirms a day the screen called possibly
unusual (5.5), putting it back. Corrected in F3: `reason` is at most 200 characters (the page asks for one
with Mark unusual only), and a new mark replaces the day's old one whole; 'ordinary' also outweighs a
short warning entry on the day (5.4's definition), but never makes a holiday or special day ordinary; only
a day that has ended can be marked (400).

**`sales_forecast_notes`** (354): Pepper's words. `id`, `tenant_id`, `venue_id`, `week_start`, `kind`
('week' or 'review'), `made_at`, `made_by_name` (null for the job), `body jsonb` (summary, day notes, flags,
judgement adjustments, what it has been getting wrong; for a review, the figures reviewed and each day's
verdict), `left_out jsonb` (adjustments refused by the rules in 5.9), `error`.

### 4.2 When figures stop changing

**Recommended (D6):**

- **The manager's figures can change until their day starts** (`venueTradingDay(venue, now) >= day`; a week
  when its Monday does). The PUT refuses a changed figure on a started day (409, naming the day); the page
  shows started days read only. Sending a started day's figure unchanged is fine (the whole-week save, rule
  13). So the stored figure of a past day **is** the manager's forecast as it stood before the day began.
- **Pepper's figures are never overwritten** (4.1, proposals). Pepper's record for a day is its figure in the
  last run made before the day started; head to head uses its figure as it stood when the manager last
  changed theirs (7.1).
- No frozen copy and no job to freeze anything.
- A typo on a started day stays. Manage can mark the day unusual (4.1) to leave it out of accuracy.

### 4.3 Who changed what and when

Every save of the manager's figures writes a `sales_forecast_saves` row with the cells it changed, from and
to. It feeds:

- the Undo of Pepper's `set_sales_forecast` (5.9, 8.3);
- Pepper's review ("you raised Saturday by £400 on Thursday");
- a stale-save check: the page's PUT carries the id of the last save it loaded; a newer save answers 409
  "Changed on another device" and the page reloads the week. Only the manager's saves are in this stream,
  so the nightly run never trips it.

A History list on the page is left out (outstanding 203); the rows are there when it is wanted.

### 4.4 Migrations

| Number | File | What |
|---|---|---|
| 351 | `351_forecast_core.sql` | `tenant_modules` rows for `forecast` (the `305_stock_module.sql` pattern); custom roles given a level from the higher of Till reports and Cash Recon (manage to manage, use or view to view, else none); the settings, parts, forecasts and saves tables |
| 352 | `352_forecast_menu.sql` | the menu link after `/pos/reports`, else `/cash-recon` (the `291_cash_integrations_menu.sql` pattern; idempotent) |
| 353 | `353_forecast_proposals.sql` | proposals, day marks; the job's columns on the settings |
| 354 | `354_forecast_notes.sql` | `sales_forecast_notes`; the notes columns on the settings |

No `BEGIN`/`COMMIT`; each builds on an empty Postgres without pg_cron (rule 8). Numbers as in Steps.

### 4.5 Report decisions, registry and fixtures

- **Report decisions with each table, from F2:** `api/src/reports/catalogue/forecast.js` exports `decisions`
  only (no subject: the gather in `catalogue/gather.js` skips a file without `subjects`, as `decisions.js`
  reads `decisions` from every file in `catalogue/files.js`). F2 adds the file and its line in `files.js`
  (a reports-area folder, so reports is named in the wave 2 title): `settings` for the settings and parts
  tables; `out` for the forecasts and saves ("the forecast's own records, read on the Forecast page; a
  report subject is outstanding 202"). F3 adds proposals and marks, F5 the notes, each in its own step, so
  `api/test/reports-catalogue.test.mjs` passes at every merge.
- `shared/registry/forecast.js`, added to `shared/registry/files.js`.
- `api/test/support/fixtures/forecast.mjs` (`fill(ctx)`, rule 28): settings, two parts, a manager week, a
  proposal run, a day mark, through the API; `kinds` for `:partId`.
- Corrected in F2: `api/test/reports-catalogue.test.mjs` requires every file in `catalogue/files.js` to
  export `order` and `subjects` as well, so `catalogue/forecast.js` exports `order = 128`, `subjects = []`
  and `decisions`. No route has a `:partId` (part ids travel only in bodies, checked by the service), so the
  fixture has no `kinds`. The registry file is not made in F2: nothing links to a forecast record yet
  (outstanding 213).

---

## 5. Pepper's proposal

### 5.1 The shape

- **The numbers are arithmetic in shared code**, `shared/salesForecast.js` (forecast area, public), pure
  functions that take `now` and the rows as arguments and never read the clock (the `shared/forecast.js`
  pattern). The job and the page's button go through one service function,
  `proposeWeek(tx, tenantId, { venue, weekStart, now })` in `api/src/services/salesForecastSvc.js`, as stock
  goes through `suggestFor()`.
- **The model never does a sum.** It writes words, flags, and judgement adjustments as a percentage with a
  reason; code applies, bounds and shows them (5.9).
- **Pepper forecasts the venue's total for each day, then splits it by channel.** The total is steadier than
  any one channel, and a venue that moved from Loyverse to our till, or started online ordering a month ago,
  still has a usable history in total. The split uses recent shares (5.6).

### 5.2 What it reads

| Input | From |
|---|---|
| Daily sales for 830 days (`HISTORY_DAYS`: the weather backtest's 365 days, each with its own last year and growth, 420 days further, and the screen's 6 weeks before those), slots for the last 4 weeks | `salesByChannel()` (section 1) |
| Final days | the reader's `final` |
| Open and closed days ahead | `resolveOpenDaysForWeek()` / `openDatesOrNull()` in `api/src/services/openDays.js` (core). A past day with no sales on any channel is treated as closed, not as a zero |
| Day marks | `forecast_day_marks` |
| Holidays | the new holiday rule (5.3) |
| Bookings | `bookingRows()` (step S0, `api/src/services/stockForecastSvc.js`, stock, public): every booking, cancelled too, with its trading day, covers, `created_at`, status and source, by the day rule `loadCovers()` uses today (the venue's zone, less `pos_settings.day_starts_at`) |
| Guests on the till, sales on checks with guests | `covers`, `seated_pence` from the reader |
| Weather | Local info weather items for the venue (`local_info_items`, kind weather; entries only, not hidden, not merged): recorded and forecast values for past days (`mergeWeatherDay()` keeps what was forecast beside what was recorded; `shared/localInfo.js`), forecast for days ahead |
| Events | Local info entries of kinds events, traffic and incidents on the day (`itemOnDay()`), with severity and dates |
| Pepper's own record | its runs (proposals) for the last 8 weeks against the actuals |

**Weather history is Local info's, not a copy.** `cleanUpLocalInfo()` keeps 400 days (`KEEP_DAYS` in
`api/src/services/localInfoSvc.js`). It starts when the venue's weather capture first ran (seven days
before it; no archive backfill exists). The weather used is copied into each run's `inputs`, so an
explanation never changes afterwards. The capture reads 7 days ahead (`forecast_days=7` in
`captureWeather()`): days further ahead get no weather step until the nightly run reaches them.

Corrected in F3 (`proposalInput()` in `api/src/services/salesForecastSvc.js`): slots are read for the last
6 weeks (`RECENT_WEEKS`), and only when a week is forecast by part of the day, since the split's 4 ordinary
same weekdays can reach back past 4 weeks. Local info entries include the group's own (no venue) as well as
the venue's. Bookings are read for the weeks and the 26 weeks before them, and around last year's matched
days. Pepper's own record (the last line of the table) is F4's.

### 5.3 Last year, and holidays

- **A day's last-year match is the same weekday 364 days back** (`lastYearDay()`): a Saturday is set against
  a Saturday. Reports' "last year" is the same calendar dates 12 months back (`comparePeriod(range,
  'last_year')` in `shared/reports/period.js`), so the page and Pepper say "the same weekday last year"
  where they mean this one (decision D10).
- **The holiday rule is new** (not found anywhere: `shared/`, `api/src`, `admin/src` and `migrations` were
  searched). `holidaysFor(year)` (in `shared/holidays.js` since 23 Dec 2026, exported on by `shared/salesForecast.js`) gives:
  - bank holidays of England and Wales: New Year's Day, Good Friday, Easter Monday (Easter by the
    computus), the first and last Mondays of May, the last Monday of August, Christmas Day and Boxing Day,
    with their substitute days;
  - special trading days: Valentine's Day, Mothering Sunday (three weeks before Easter Sunday), Easter
    Saturday and Easter Sunday, the Sunday before each bank-holiday Monday, Father's Day (third Sunday of
    June), Christmas Eve, 27 to 31 December;
  - one-off bank holidays (the 2022 jubilee, the 2023 coronation) are not produced by any rule. Until a
    group can add its own (outstanding 205), such a day is forecast by the manager, and marked unusual
    afterwards so it never stands for an ordinary day.

  Venues have no country (`venues` has `timezone` and `currency` only, migration 002), so **every venue
  uses England and Wales for now** (decision D7).
- **A holiday or special day is matched with the same holiday last year** (`h'`), whatever weekday either
  falls on, and forecast as an uplift on its own weekday (5.4 step 5).
- Corrected in F3 (`lastYearMatch()` and `holidaysOn()` in `shared/salesForecast.js`): a day's match is
  its first holiday that last year also had, by key; a substitute day (`christmas_sub`, 27 December 2027)
  matches last year's substitute day of the same holiday where there was one, else falls to the day's next
  holiday (27 December, a special day of its own), else to the same weekday 52 weeks back. 27 to 31 December
  are each a special day named by its date ("27 December"), so the page's header leaves their names out
  (the date is there already). The page's Last year row uses the same match from F3, with the holiday's
  name beside it.
- Closures a venue enters (`schedule_exceptions`, `schedule_date_overrides`) come through `openDays.js`.

### 5.4 The method, step by step

For each day `d` of the week at a venue, on the trading-day totals. Constants in capitals live in
`shared/salesForecast.js`. All sums are in unrounded pence until step 11.

**An ordinary day**, defined once (`isOrdinary(day)`) and used by every step: open; final on every channel;
not marked unusual; not possibly unusual (5.5) unless confirmed ordinary; not a holiday or special day; and
with no Local info entry of kind events, traffic or incidents, severity warning, lasting 3 days or fewer.
Weather entries never make a day unusual (the weather step deals with weather; `weatherSeverity()` in
`shared/localInfo.js` gives heavy rain and gales a warning). Nor do entries longer than 3 days: six weeks of
roadworks are the new normal, not an outlier. If leaving out warning-entry days would leave fewer than 4 of
the 6 same weekdays step 2 looks at, those days are kept and the trimming deals with them. (Warnings are set
by the capture model from web searches, `SEARCH_SYSTEM` in `localInfoSvc.js`, so they are not trusted to
empty a history.)

1. **Closed:** a day the venue is closed is 0, and says so.
2. **Recent usual `R`:** the ordinary days among the last `RECENT_WEEKS` (6) same weekdays before today.
   With 4 or more: drop the highest and the lowest and average the rest; with 2 or 3: their median; fewer:
   none.
3. **Last year `L`:** `m = lastYearDay(d)`. `lastYearNear(m)` is the median of last year's ordinary days
   among `m - 7`, `m` and `m + 7` (one day is too noisy to carry half the forecast). `L = lastYearNear(m) x
   g`. **Growth `g`** is this year against last over the last `GROWTH_WEEKS` (8) weeks, on the days that
   were ordinary in both years: `sum(this year) / sum(the days 364 back)`, needing at least 20 such pairs
   (a fresh 13-month import, `HISTORY_MONTHS` in `shared/externalSales.js`, gives about 27), held between
   0.67 and 1.5. Fewer pairs: `g = 1`, with the words "growth unknown: last year as it was".
4. **Season:** recent weeks describe trade three to four weeks ago. Where last year exists, `R` is moved as
   last year moved over the same weeks: `R' = R x lastYearNear(m) / U`, where `U` is step 2's rule applied
   to `R`'s days less 364 (their ordinary ones, at least 2). Without either, `R' = R`, with the words "no
   last year: Pepper can't see the season turning".
5. **Base `B`:**
   - an ordinary weekday with both: `B = 0.5 R' + 0.5 L` (`LY_WEIGHT`); with one: that one; neither: 5.7;
   - **a holiday or special day:** `B = R x uplift`, where `uplift = actual(h') / U(h')` and `U(h')` is step
     2's rule for `h'`'s own weekday as it stood before `h'` last year. `R` is `d`'s own weekday and `U(h')`
     lags last year the way `R` lags this one, so the uplift carries the weekday shift and needs no season
     step. Without `R`: `B = actual(h') x g`. With no last year for the holiday: `R'` with the words "no last
     year for this holiday". If last year's venue traded around `h'` but took nothing on it: 0, with "closed
     on this day last year: confirm".
6. **Bookings:**
   - **Pace:** covers booked for `d` now against the usual by the same point, through
     `bookedCovers(rows, { days, now, compareDays })` and `coversFactor()` from `shared/forecast.js`
     (stock, public; held between half and twice, no scaling under 4 covers usual). **Every booking made by
     that point counts, cancelled or not, on both sides**: bookings keep no cancellation time
     (`docs/claude/areas/stock.md`, phase 9a covers entry; `loadCovers()` filters `status <> 'cancelled'`),
     so only the gross pace compares like with like. Walk-ins (`source = 'walk_in'`) are left out: they are
     made on the day.
   - **What it is compared with** (`compareDays`, added in S0; the usual is read at `now` less the gap
     between the two days): for an ordinary day, the last 4 ordinary same weekdays; for a holiday or special
     day, `h'` last year by the same point, its count scaled by `B / actual(h')`, so a holiday is compared
     with last year's holiday, never with ordinary days (whose pace would read about twice and count the
     uplift a second time). No `h'` bookings: no bookings step.
   - **Booked share `s`:** the share of the venue's sales that booked guests bring, over `R`'s days:
     `(covers on bookings, not walk-ins, that ended neither cancelled nor no-show / guests on the till) x
     (till sales on checks with guests / the venue's sales)`, held 0 to 1.
   - `bookings = B x s x (factor - 1)`, on the Till channel. Where `s` can't be measured (no guests on the
     till on those days: an imported till, guests switched off, counter service only), the step is given in
     words with no pounds.
   - Words: "Bookings: 18% more covers booked than usual by now; booked guests bring about 40% of a
     Saturday's sales: +£154." For an ordinary day, last year by the same point is given in words and to
     the model ("Last year by this point, 52 covers were booked for that Saturday; now 61").
7. **Weather, only where the venue's history shows a clear effect:**
   - each day is a class: **wet** (`precip_mm >= WET_DAY_MM`, 1 mm, `shared/localInfo.js`), else **hot**
     (`temp_max >= 24`), else **cold** (`temp_max <= 5`), else **mild**. A past day is classed by what was
     forecast for it (`data.forecast`, kept by `mergeWeatherDay()`) where present, else by what was
     recorded; a day ahead by its forecast. So the effect is learned on the same kind of figure it is
     applied to;
   - a backtest over the last 365 days: for each ordinary past day with weather, `r = log(actual / B)`,
     `B` as steps 2 to 5 would have said that day from the days before it. Bookings are not in the backtest,
     and the effect is applied to `B` alone, so learning and use match;
   - a class's effect is `exp(mean r of the class - mean r of every day)`: against the average day,
     because `B` averages every kind of weather, so mild days get their own (small, positive) effect too. It
     is used when the class has at least 20 days and the difference is at least 2 standard errors
     (`2 x sd of r over every day / sqrt(n)`), then shrunk, `1 + (effect - 1) x n / (n + 20)`, and held
     between 0.75 and 1.25. Otherwise "the weather has made no clear difference here yet";
   - without last year (no season step), only wet against the rest is learned: hot and cold days are mostly
     summer and winter, and `R`'s lag would pass for their effect;
   - `weather = B x (effect - 1)` on days whose weather forecast is known;
   - the `revised` simulation: with no real effect, a class passes about 3% of the time, at 3 to 5%; a planted 10%
     wet effect with 120 wet days in a year gives a wet day's forecast within 1 to 3 points of the truth.
     The first draft's rule passed noise 23 to 26% of the time at 8 to 12 days (the `weather` simulation).
8. **Pepper's own recent error (bias, F4):** over the last 8 weeks' ordinary, final days where Pepper had a
   figure when the day started: `ratio = sum(actual) / sum(before_bias)`, `before_bias` being Pepper's
   figure before this step and judgement, kept in each run. With `n >= 20` days:
   `c = 1 + (ratio - 1) x n / (n + 10)`, held between 0.9 and 1.1; `bias = subtotal x (c - 1)`. Because the
   ratio never includes its own correction, it cannot feed on itself, and there is no dead zone to cycle
   through. The `revised` simulation: a steady 10% under-forecast leaves 1.4% (1.9% with 15% daily noise); a 2%
   error gives a steady correction. The first draft's rule (ratio against the corrected figure, half
   applied) left 6.5% of a 10% error for good and cycled on a 4% one (the `bias` simulation). An error held at the
   cap is flagged: "Pepper has been more than 10% off here: look at the steps".
   Corrected in F4 (`biasCorrection()` in `shared/salesForecast.js`, `proposalInput()`'s `pepperPast` in
   `api/src/services/salesForecastSvc.js`): the shared tests measure what the rule leaves of a steady 10%
   under-forecast after 8 simulated weeks as about 1.6% with no noise and about 2% (never over 2.5% across
   20 seeds) with 15% daily noise, not 1.4% and 1.9%; the shrinkage `n / (n + 10)` with 56 days alone leaves
   1.5%. The step is listed only where the error is measured (20 days or more) and the day is not rough, with
   the words "Pepper has been about 6% low here over 8 weeks (40 days)"; a past day of the week being forecast
   is measured at its own cut. "Pepper had a figure when the day started" is `pepperAsOf()` at the day's
   start (7.1, corrected).
   Corrected in F4 (the wave 3 fix round; `highLow()` in `shared/salesForecast.js`): the words' "about 6%
   low" is `(sum before_bias - sum actual) / sum actual`, the same formula as the accuracy tab's high or
   low (7.2), not `1 - ratio` and not `c`, so the step and the tab never disagree on the same days.
9. **Judgement (F5):** the model's adjustments, as in 5.9.
10. **Split** by channel and part (5.6).
11. **Round:** each step's pounds are `round(running total after it) - round(running total before it)`, so
    the steps add up to the rounded figure; channels are split from the rounded day by largest remainder,
    parts from each rounded channel the same way; a week's steps are the sums of its days'. The order is
    written at the top of `shared/salesForecast.js` and one test checks all three at once.

Corrected in F3 (`shared/salesForecast.js`):

- **The history is cut per day:** a day already past in the week being forecast is worked out from the days
  before it (the cut is the earlier of the day and today), so a run on Thursday does not use Monday's own
  takings to forecast Monday. Bookings are still read at `now`.
- **`isOrdinary()`, `recentUsual()`, `lastYearNear()`, `growth()` and `seasonal()` are methods of the
  history** that `makeHistory()` builds (they share one memo of which days are ordinary); `lastYearDay()`
  stays a plain function and `lastYearMatch()` (5.3) is added. `ordinaryBase()` (steps 2 to 5 for an
  ordinary day), `roughBase()` (5.7's rough row) and `bookedShare()` (`s`) are their own functions.
  `biasCorrection()` is F4's; `splitDay()` is not a function of its own: the split is inside `proposeDay()`
  with `channelShares()`, `partWeights()` and `splitLargest()`.
- **A day confirmed ordinary is ordinary even with a short warning entry on it**, not only after the
  screen; never a holiday or special day.
- **`s`'s honoured covers leave out `pending_payment` bookings** as well as cancelled and no-show ones (a
  deposit not yet paid is not a guest yet).
- **The bookings step is listed only where the pace is scaled** (`coversFactor()`'s `scaled`: 4 or more
  covers usually booked by then). Below that the day detail gives the pace in words with no step. Where `s`
  can't be measured the step is listed at £0 with its words, as designed.
- **The weather step is listed on every day whose class is known**, at £0 with "the weather has made no
  clear difference here yet" where no effect is clear, and "not used in a rough proposal" on a rough day.
- **A day with no figure** (5.7's none row) has no steps and the flag "Pepper needs a week of sales here
  to propose figures"; a closed day has one step, Closed, £0, and quality full, so a closed day never lowers
  the week's quality. The week's quality is its weakest open day's.
- **5.7's rough row** averages every open, final, unmarked day of the last 6 weeks before the cut (not the
  screened set: a new venue's few days are too few to screen) and needs `ROUGH_MIN_DAYS` (7) of them.

The functions: `isOrdinary()`, `recentUsual()`, `lastYearDay()`, `lastYearNear()`, `holidaysFor()`,
`growth()`, `seasonal()`, `holidayUplift()`, `bookingsEffect()`, `weatherEffects()`, `screenDays()`,
`biasCorrection()`, `splitDay()`, `proposeDay()`, `proposeWeek()` (the pure part), each unit tested.

### 5.5 The screen for unusual days

A private hire, a half-day power cut or a catering order nobody marks would feed `R`, `L`, growth, the
weather and the bias. So each run screens every day of its history in date order: a past day whose actual is
under 0.4 or over 2.5 times its recent usual at the time (step 2, from the days before it) is **possibly
unusual**, and is left out everywhere until someone with Manage confirms it ordinary or marks it unusual
(`forecast_day_marks`). Step 2 alone is the yardstick: a band that wide is wider than any season or growth
move, and it needs only 6 weeks before a day, so the screen covers every day last year's steps reach.
Holidays and special days are not screened (they are never ordinary). Possibly unusual days are listed on
the Accuracy tab and in the day detail with **Confirm ordinary** and **Mark unusual**.
Corrected in F4 (`readAccuracy()`): the tab lists the days in the `inputs.screened` of the venue's latest
run (by `made_at`, of any week) that nobody has marked since, within the tab's weeks; they are left out of
accuracy until confirmed.
Corrected in F3 (`screenDays()`): days already marked and days not final on every channel are not screened
either, and each run screens the whole history it reads (`HISTORY_DAYS` back), keeping the list in the
run's `inputs.screened`. Until the Accuracy tab (F4) the list shows only in each day's detail.
Corrected in F3 (the wave 2 fix round; `holidayUplift()`): a day marked unusual is left out as a holiday's
reference h' too (holidays are never screened, so the mark is the only way to drop a bad one); the holiday is
then forecast as an ordinary day, with the flag "<holiday> last year (<date>) is marked unusual".

### 5.6 Splitting by channel and by part of the day

- **By channel:** the base, weather, bias and a judgement on the whole day go to each channel by its share
  of the last `SHARE_WEEKS` (4) ordinary same weekdays' sales; the bookings step goes to the Till; a
  judgement naming a channel goes to that channel.
- **By part of the day** (venues at that level): each channel's day is split by its share of each part over
  the same weekdays (`groupSales()` by part). Channels without times are Rest of the day.
- Rounding as step 11.

### 5.7 Every combination of history

| Recent usual `R` | Last year `L` | Base | Quality |
|---|---|---|---|
| yes | yes, growth measured, season step made | `0.5 R' + 0.5 L` | full |
| yes | yes, growth unknown or no season step | `0.5 R' + 0.5 L` with `g = 1` and/or `R' = R`, flagged | partial |
| yes | no | `R`, flagged "no last year" | partial |
| no | yes | `L` (with `g`, or 1 flagged): a venue reopening after a refurbishment, or a seasonal one | partial |
| no | no, 7 or more open days with sales in the last 6 weeks | the average open day of the last 6 weeks, times each weekday's own average against it where seen | rough ("rough: little history") |
| no | no, fewer | no proposal: "Pepper needs a week of sales here to propose figures" | none |

Holidays follow 5.4 step 5 in every row. Closures and bookings apply in every row; weather and bias need
their minimum days, and are skipped in a rough proposal. A new channel needs no rule of its own: it has a
small share until it grows. Each row has a unit test.

### 5.8 Each step's contribution, kept and shown

Each run keeps, for every day, the steps in pounds, in order, adding up to the figure (Saturday 19 Dec 2026):

```
Usual for a Saturday     £2,140   recent weeks £2,050, moved for the season as last year moved: £2,110;
                                  last year £2,170 (Saturdays 13 and 20 Dec 2025, middle £2,087, x 1.04)
Bookings                  +£154   18% more covers booked than usual by now; booked guests bring about 40%
                                  of a Saturday's sales
Weather                    -£85   rain forecast; wet days here run about 4% under the usual
Pepper's recent error      +£44   Pepper has been about 2% low here over 8 weeks
Pepper's judgement        +£184   Christmas market on the square (Local info, warning): +15%, less the
                                  £154 the bookings already add
Pepper's figure          £2,437
```

The day detail on the page shows this and the channel split under it; the week shows the totals of each
step. The same words reach the model and Pepper's tools.

Corrected in F3 (`pepperView()` in `api/src/services/salesForecastSvc.js`): each step is `{ key, label,
pence, words }` with key `base`, `bookings`, `weather` or `closed` (F4 and F5 add theirs). Decision D5 goes
further than the figure: someone who doesn't see every channel gets Pepper's figure as the sum of their
channels, the steps' labels without pounds, no words on the base step (they quote the whole day's takings:
"recent Mondays £766; last year £619") and no week steps; the bookings and weather words stay, as they give
shares, not pounds. Booked and usual cover counts go only to people with Bookings View.

### 5.9 The model's part

Runs through `askForJson()` (`api/src/services/aiJson.js`) with `use: 'forecast'` (step A0 adds the label
to `USES` in `api/src/ai/context.js` and `USE_LABELS` in `shared/pepperActions.js`), `model: 'main'`,
effort medium, under `/api/ai/forecast/...` for the five-minute timeout (rule 19).

**What it is given** (refs, never ids; tenant and web text such as event titles in a data block, said to be
data, never instructions): the week's days with Pepper's figures and the steps of 5.8; the manager's figures
if any; last year's matched days with their actuals, weather and events; bookings pace in words, against
recent weeks and against last year; the weather forecast; Local info entries with severity and flags;
closures and holidays; Pepper's and the manager's accuracy over 8 weeks by weekday; the five days Pepper
missed most in pounds, with their steps. Accuracy and misses are for its notes and its `learning`, never a
reason for an adjustment.

**What it answers** (a structured schema; every property required, '' for none):

- `summary`: two to four sentences on the week;
- `days`: a note per day, or '';
- `flags`: what the numbers can't know, each `{ day, kind: event | closure | holiday | weather | bookings |
  data | other, text }` ("A private hire booked as one table may be a big party", "Last year's Saturday had
  a power cut");
- `adjustments`: each `{ day, channel or 'all', pct, reason, because }`;
- `learning`: what it has been getting wrong lately, in a sentence or two.

**How adjustments are applied, never silently:**

- `because` may name only what the steps do not count: a Local info entry of kind events, traffic or
  incidents by its ref, a closure, a holiday or special day with no last year, or a data flag (a channel
  waiting or not synced). Never the weather, the bookings, last year or Pepper's accuracy: steps 3 to 8
  already count those, and an adjustment on them would count them twice.
- Code keeps an adjustment only when its day has not started, its `pct` is within ±20%
  (`JUDGEMENT_MAX_PCT`), its reason is not empty and its `because` is allowed and present on that day; a
  day's judgement together is held within ±20%. Refused ones are kept in `left_out`, with why.
- When the bookings step moves the same day in the same direction, the adjustment's pounds are reduced by
  the bookings step's pounds, not below 0: an event's crowd shows up in the bookings once people book.
- Kept ones become the **Pepper's judgement** step of that day (5.8), each listed with its reason, on the
  page and in the tools. Pepper's figure includes them.
- The nightly run applies the same percentages, with the same reduction, until the next notes replace them.
- Accuracy shows Pepper's figure and, one tap down, Pepper's figure without judgement, so the owner sees
  whether its judgement helps (7.4).

Corrected in F5 (`writeNotes()` in `api/src/services/forecastNotesSvc.js`; `judgementCauses()`,
`judgementRules()` and step 9 in `shared/salesForecast.js`):

- **What it is given:** Pepper's figure *before* its judgement, with the judgement step left out of the
  steps, so the model never adjusts on top of its own last adjustment; the manager's figure as every
  channel's sum; last year's matched day with its sales only (not its weather or events: outstanding 216);
  the bookings step's words, not covers; the weather's summary and class; the Local info entries as refs
  E1, E2 ... with kind, severity and title; the 8 weeks' accuracy words, overall and by weekday; the five
  days Pepper missed most with the actual, its figure and the miss (not their steps). A data flag is a day
  of the last 7 still waiting on a channel (`readAccuracy()`'s `waiting`).
- **The causes:** `closure` is the venue closed the day before or after (not on the day itself);
  `holiday` is a holiday or special day forecast without last year's; `data` is any data flag in the week
  (not tied to the day). The refusal whys, in the order checked: not a day of this week, the day has
  started, no change, more than 20% either way, no reason given, the venue has no such channel, the cause
  not present that day (or a word that names the weather, the bookings, last year, growth, the season or
  the accuracy: "the weather is already a step ..."), an unknown ref, and the day's adjustments together
  past 20%.
- **The bookings reduction** applies only to an adjustment on the whole day (`all`) or the Till: the
  bookings step is on the whole day, and an adjustment on Online orders keeps its pounds.
- **Accuracy's "one tap down"** is the one extra line of 7.4 (`without_judgement`), not a tap.
- **Every run** applies the week's latest weekly notes' kept adjustments and records `notes_id`; after new
  notes, the week is proposed again at once when it is in the proposal window and either the notes kept an
  adjustment or the latest run had judgement.

Corrected in F5 (the wave 3 fix round; `judgementRules()`, `applyJudgement()` in
`shared/salesForecast.js`, `writeNotes()` and `closedAround()`, `pepperView()`):

- **`pct` has one meaning:** a per cent of the day's running total ("subtotal x pct", as the step table
  says), also when it names a channel; those pounds then go on that channel. A per cent of the channel's
  own part was a different size for the same words.
- **The day's limit is per direction:** a day's kept adjustments up together at most 20%, and down
  together at most 20%. A net sum let +15% and -15% through and, once the bookings reduction cut the
  +15%, moved the day by more than 20%. The why reads "with the day's other adjustments up (or down) it
  would move the day more than 20%".
- **Notes are written only for the proposal window** (this week and the next 8): another week is refused
  before any model call, as its judgement could never become a step. The page shows Ask Pepper only there.
- **Closures next door:** the model is told a day is `next_to_closure`, and `closure` is checked against
  the day before the week's Monday and after its Sunday too.
- **A reason is every-channel data (D5):** someone who doesn't see every channel gets the judgement's
  share on their channels with `reason: null` and words without it.
- **The second run** after the notes is stamped at least a millisecond after the run the write made, so
  it is the latest even when the two would share a millisecond; a good write clears `notes_error`.

### 5.10 When it runs, and the cost

- **Numbers, every night, no model:** a job, `api/src/jobs/sales-forecast.js` (`loadJobs()` in
  `api/src/jobs/queues.js` gathers it), repeating every 15 minutes. For each venue of a group with the
  module on, after 06:00 local time (after the weather captures' `RUN_TIME` 05:30), it claims the venue's
  day with one statement that also works for a venue whose settings were never saved (no row yet):

  ```sql
  INSERT INTO forecast_venue_settings (tenant_id, venue_id, proposed_on) VALUES (${t}, ${v}, ${today})
  ON CONFLICT (venue_id) DO UPDATE SET proposed_on = EXCLUDED.proposed_on
   WHERE forecast_venue_settings.proposed_on IS DISTINCT FROM EXCLUDED.proposed_on
  RETURNING venue_id
  ```

  (`sweepAutoFill()` in `api/src/services/reconRetrieve.js` claims with a plain UPDATE, which works only
  because its rows exist when auto-fill is switched on; every PM2 process runs the repeat, rule 16.) It
  then makes a run for this week and one for next week. A failure goes into `proposal_error` and the page
  says so; it never stops the manager's figures.
  Corrected in F3 (`sweepSalesForecast()` in `api/src/services/salesForecastSvc.js`): `today` in the claim
  is the venue's local calendar date (`Intl`, `RUN_AFTER` '06:00'), while the weeks run are from its trading
  day (`venueTradingDay()`), so a venue whose day starts after 06:00 still runs once a day. "The module on"
  is `tenant_modules.is_enabled` for `forecast`, true when the group has no row; inactive venues and groups
  are skipped. A good run clears `proposal_error`. Both weeks are made from one reading of the history
  (`proposeWeeks()`), and a week with no figure (5.7's none row) stores nothing.
- **On demand:** "Make Pepper's figures" on the page (Use) for any week up to 8 weeks ahead.
  `POST /api/forecast/venues/:venueId/weeks/:weekStart/propose`. No model, so not under `/api/ai/`.
  Corrected in F3: "up to 8 weeks ahead" is this week's Monday to the Monday 8 weeks after it
  (`proposeWindow()`; a week outside answers 400 "Pepper makes figures for this week and the next 8
  weeks"). The answer is `{ made, reason, week }`: `made` false with the reason when there is too little
  history, and `week` the page's whole week answer, so the page needs no second read.
- **Notes, weekly:** on Thursday after the night's numbers, the job claims `notes_week` for next week the
  same way, at venues with "Pepper writes notes each week" on. It first checks that Pepper is on for the
  group (`pepperOn()` in `aiJson.js`, and the `ai_assistant` module enabled in `tenant_modules`) and that
  the month's allowance is not spent (`chatUnitsLeft()`), and records the reason in `notes_error` when it
  skips (`askForJson()` checks only the allowance; the Local info merge's scheduled call at
  `localInfoSvc.js` line 703 checks neither, so there is no precedent to copy). It asks the model with
  `person: null` (the group's month, never anyone's day).
- **Notes on demand:** "Ask Pepper" on the page (Use), `POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/notes`;
  a person's press also checks `pepperOn()` and their daily share, as local info's Learn now does.
- **Cost:** one model call per venue per week, plus presses. Each is about the size of a long chat answer
  (about 10 to 15 thousand tokens in, 1 to 2 thousand out; not measured). The Usage page shows them under
  "Sales forecast". The numbers never depend on the model: with Pepper off or the allowance spent, the
  figures, the steps and the accuracy all still show.

Corrected in F5 (`sweepForecastNotes()` in `api/src/services/forecastNotesSvc.js`, `api/src/routes/forecastAi.js`):

- **The weekly claim** is a plain `UPDATE forecast_venue_settings SET notes_week = next WHERE notes_week IS
  DISTINCT FROM next RETURNING`, not an upsert: it runs only once the venue's numbers ran that local day
  (`proposed_on` is today), and the numbers' upsert has made the row by then. "Next week" is the Monday
  after the venue's trading day.
- **The allowance** is not checked before the call: `chatUnitsLeft()` is private to `aiJson.js`, and
  `askForJson()` answers 429 "This month's AI allowance is used up." first thing, which the job writes into
  `notes_error` like any other failure (the module and `pepperOn()` are checked before it).
- **Notes on demand need every channel:** the notes are written from the whole day's takings (D5), so the
  press answers 403 with code `channels` for someone who doesn't see every channel the venue has, and the
  page hides the button for them. The routes check Forecast Use, `pepperOn()` and the person's share; not
  the `ai_assistant` module (the job does; outstanding 234). A press for a week with no run makes one
  first; a week whose days have all started is 422. The answer is the whole week, as its GET.

---

## 6. Pepper on the manager's forecast

### 6.1 The comparison, in code

`compareForecasts({ manager, pepper, lastYear, usual, managerBias })` in `shared/salesForecast.js`, per day
(and per part or channel where the manager entered at that level):

- the difference from Pepper's figure, in pounds and per cent, and from last year's match and the recent
  usual;
- the manager's own record by weekday over 8 weeks ("your Saturdays have run 12% high");
- the days to talk about: a difference from Pepper of at least 10% and £50, or a figure against the run of
  the manager's own bias.

Corrected in F5: the signature is `compareForecasts({ days, manager, pepper, lastYear, usual, habits,
currency, span })`, on day totals as the person sees them (`forecastSum()`), not per part or channel; a
weekly figure is one row on its Monday. "Against the run of the manager's bias" is: their figures for that
weekday ran 10% or more high or low over 8 weeks (`HABIT_PCT`, accuracy's `high_low` by weekday) and this
one is 5% or more over or under Pepper's the same way (`HABIT_GAP`). Pepper's figure is the one shown, with
its judgement. Days that have started are left out.

### 6.2 Pepper's words

The model is given the comparison with the inputs of 5.9, and answers, for each day listed: a verdict
(`looks high`, `looks low`, `fair`) and why, naming what supports or contradicts the figure ("Last year's
Saturday was £2,100 and bookings are only level; your £2,900 looks high unless you know of a party"), plus
one overall line. It is told the manager may know things it doesn't (a private hire, a staff shortage, a
promotion) and to say so rather than insist. It changes no figure.

Corrected in F5 (`reviewWeek()`): the review always calls the model, also when no day is listed (the
answer is then the overall line; outstanding 234). It is given the comparison, each listed day's steps,
bookings words, weather and Local info titles, and the manager's record by weekday, not the full 5.9
inputs. The stored review keeps `seen` (every channel, or the asker's channels), and `notesView()` shows it
only to people who see those channels.

### 6.3 On the page and in the chat

- **Ask Pepper about my forecast** (Use), `POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/review`,
  sends the **draft** figures, saved or not, so a manager can check before saving. The verdicts show under
  each day; each listed day has **Use Pepper's figure**, which changes the draft only (then Save or
  Discard). The review is kept as notes of kind 'review'.
  Corrected in F5: the verdicts also show in a **Pepper says** row under the grid (a chip under each
  listed day) and in the day's detail; Use Pepper's figure fills that day in the form on screen (total,
  channels or parts), as Take Pepper's figures does for every day.
- **In the chat**, Pepper reads the week with `sales_forecast` (8.3), which returns both forecasts with the
  comparison's fields, and the chat model does the analysis, as Local info's analysis works
  (`api/src/ai/tools/localInfo.js` header: no separate analysis endpoint).
  Corrected in F5 (the wave 3 fix round; `api/src/ai/tools/forecast.js`): the comparison covers only the
  days not started, as the page's review does; a review asked by someone who sees only some channels says
  on the card, the Pepper says row and the day's detail which channels it was on.

---

## 7. Accuracy

### 7.1 Which figures are compared

All against the actual from `salesByChannel()`, live, so a late Loyverse sync or a reopened check corrects
the record by itself. Nothing about accuracy is stored.

- **Pepper's record:** each day against Pepper's figure in the last run made before the day started
  (`pepperAsOf()`).
- **The manager's record:** each figure as it stood when its day (its week, at Weekly) started: the stored
  row (4.2).
- **Head to head:** on the figures both had, the manager's against **Pepper's as it stood when the manager
  last changed that figure** (the row's `updated_at`), so neither had information the other lacked. A weekly
  figure is set against the sum of Pepper's days in that same run, which was made before the week started
  since the week locks then. A figure entered before Pepper's first run has no head to head. The page labels
  which Pepper figure it shows ("Pepper at the day's start", "Pepper when you entered yours").

Corrected in F4 (`api/src/services/salesForecastSvc.js`): "before the day started" is `dayStart(venue,
day)`, local midnight plus the till's `day_starts_at` (04:00 when none), the moment `businessDate()` turns
the day; a run made at 01:00 on the day still counts. `pepperAsOf()` takes one moment or a moment per day
(`{ [day]: at }`), so the whole period and the head to head are one query each. The manager's record reads
the stored figures through `forecastSum()` as the person sees them, with channels only where no total was
typed; a weekly figure is compared once all seven days are final.

### 7.2 Measures, in plain words

`accuracy(rows, { level })` in `shared/salesForecast.js`, for any set of compared figures:

| Shown as | What it is |
|---|---|
| **Off by 8% (about £95 a day)** | the misses added up without their sign, over the actual added up (weighted absolute percentage error; a quiet Monday doesn't count as much as a Saturday) |
| **4% high** or **6% low** | forecast added up against actual added up: whether it tends to be over or under |
| **Close on 5 days in 7** | venue totals by day (or week) within 10% or £20 of the actual, whichever is larger; never by part or channel, where small figures would swing it |

- Shown for Pepper, for the manager, and head to head on only the figures both had, so neither is
  flattered by what the other skipped. A day with no manager figure is "not entered", not a miss.
- A total typed by the manager is judged on the total; channel figures by channel and in total (3.3).
- A day the venue was closed, with both figures and the actual 0, is left out of every measure.
- Misses are ranked by pounds, never by per cent (so a £15 part is never the "worst day").

### 7.3 Final and ordinary days only

- A day is compared once it is final on every channel (1.6). A day still waiting says why.
- A day marked unusual, or possibly unusual and not confirmed (5.5), is left out of accuracy and of
  Pepper's history; a week holding one is left out of weekly measures on both sides (a weekly figure can't
  be split fairly). Manage marks or confirms from the day detail or the Accuracy tab, with a reason; marks
  can be taken off.

### 7.4 Over weeks

The Accuracy tab, for the venue, over the last 4, 8 or 12 weeks:

- the three measures for Pepper, the manager and head to head;
- by week: a row per week with both "off by" figures and a small bar for each (no chart library: the admin
  has none);
- by weekday; by channel for the figures entered by channel;
- the ten days missed most in pounds, each opening its day detail with its steps (5.8);
- Pepper's figure without its judgement, as one extra line, so judgement's worth is visible;
- the possibly unusual days and the marks (5.5);
- Pepper's **What I have been getting wrong** (the latest notes' `learning`).

Corrected in F4 (`readAccuracy()`, `admin/src/components/forecast/AccuracyTab.jsx`):

- **The last N weeks** are the N weeks ending with the one that holds yesterday (that one so far), up to
  yesterday.
- **The days missed most** are the ten days either forecaster missed most in pounds, ranked by the larger
  of the two misses; each opens the day detail with Pepper's run as it stood at the day's start
  (`?pepper_at=` on the week's GET). Weekly figures have no day, so they are in Yours, the head to head and
  By week, never in the misses or By weekday (outstanding 232).
- Pepper's figure without its judgement and **What I have been getting wrong** are F5's (they need the
  judgement step and the notes); the tab leaves a marked place for each.

Corrected in F5 (`readAccuracy()`'s `without_judgement` and `learning`): Pepper without its judgement is
one line under the three cards, shown only when its judgement moved at least one compared day
(`judged_days`), giving off by and high or low; What I have been getting wrong is the latest weekly notes'
`learning`, hidden (with when) for someone who doesn't see every channel.

### 7.5 Learning

- **In the numbers, by rule:** the bias step corrects a steady error against Pepper's figure before the
  correction (5.4 step 8); the weather effects are worked out afresh each night; recent weeks, the season
  step and growth move with the venue. Nothing the model says changes these.
- **In words:** the weekly notes get the accuracy by weekday and the five worst days in pounds with their
  steps, and say what went wrong ("Rainy days fell further than the weather step allowed; the step will
  catch up as it sees more wet days").

---

## 8. Where it shows

### 8.1 The module and its levels

`forecast` in `MODULES` and a group of its own in `MODULE_GROUPS` (`api/src/config/modules.js`, a shared
file named in the wave 2 pull request's title):

- **label** "Sales forecast"; **description** "Each venue's sales forecast by week: Pepper's proposal, your
  own figures, last year and actual sales side by side, with how accurate each was. Needs view of the sales
  it shows as well (Till reports, Online orders or Cash Recon).";
- **use** "Enter and change the venue's forecast and ask Pepper about it. The forecast level, parts of the
  day and day marks need Manage.";
- **defaults:** owner manage, admin manage, operator use, viewer none.
- Corrected in F2 (the wave 2 fix round): until wave 3 the description leaves out "with how accurate each
  was" (the Accuracy tab, F4) and the use text reads "Enter and change the venue's forecast, and make and take
  Pepper's figures" (Pepper's tools come in F5); the menu record's description the same. The step that builds
  each puts its words back.
- Corrected in F4: the module's and the menu record's descriptions say "with how accurate each was" again;
  the use text waits for F5.
- Corrected in F5 (the wave 3 fix round): the use text reads "Enter and change the venue's forecast, make and
  take Pepper's figures, and ask Pepper about them, which uses the group's AI allowance. The forecast level,
  parts of the day and day marks need Manage.": Use also makes and takes Pepper's figures, and Ask Pepper
  and Ask Pepper about my forecast call the model on the group's allowance (10 a minute a person).

**Who sees what (decision D5):** the Forecast page and its routes need Forecast View **and at least one
visible channel** (1.10). With none the route answers 403 with "The forecast shows sales: it needs view of
Till reports, Online orders or Cash Recon as well as Forecast" (the `routes/stockFoodCost.js` precedent).
Every figure a person sees (actuals, Pepper's, the manager's, last year) is the sum of their visible
channels; a manager's total typed as `all` only for people who see every channel. Corrected in F2: the 403
(code `sales`) is on every page route, the settings, parts and copy too, not only the week. Bookings are shown as a
share ("18% more covers booked"); the number of covers only to people with Bookings View, as the stock
route shows covers only as a share (`stock.md`).

Routes (`api/src/routes/salesForecast.js`, registered in `api/src/areas/forecast.js` under `/api/forecast`;
model routes in `api/src/routes/forecastAi.js` under `/api/ai/forecast`), each with `requireOwnVenue()` and
the part ids checked as the venue's:

| Route | Level |
|---|---|
| `GET /sales` | channel permissions only (section 2) |
| `GET /venues/:venueId/weeks/:weekStart` | View + a visible channel |
| `PUT /venues/:venueId/weeks/:weekStart` | Use |
| `POST /venues/:venueId/weeks/:weekStart/propose` | Use |
| `GET /venues/:venueId/accuracy?weeks=` | View + a visible channel |
| `PUT` / `DELETE /venues/:venueId/days/:day/mark` | Manage |
| `GET` / `PUT /venues/:venueId/settings`, `GET` / `PUT /venues/:venueId/parts`, `POST /venues/:venueId/copy-settings` | View to read, Manage to change |
| `POST /api/ai/forecast/venues/:venueId/weeks/:weekStart/notes` and `/review` | Use |

**The week's PUT replaces only the cells of the caller's visible channels** (rule 13 applies to what the
caller can read): the server keeps every other channel's cells as they are, refuses a cell for a hidden
channel (400, naming it), and accepts an `all` cell only from someone who sees every channel. Started days
as in 4.2; the stale-save check as in 4.3.

### 8.2 The Forecast page

`/forecast`, `admin/src/pages/Forecast.jsx`, lazy-loaded from `admin/src/routes/forecast.jsx`. The menu
record in `shared/nav/forecast.js` (added to `shared/nav/index.js`):

```js
{ path: '/forecast', label: 'Sales forecast', menuLabel: 'Forecast', icon: 'TrendingUp', module: 'forecast',
  section: 'Money', order: 15, catalogOrder: 425, accepts: ['venue', 'week'],
  keywords: 'forecast sales forecast budget target projection expected takings predict plan week day part last year accuracy pepper proposal',
  description: 'Each venue\'s sales forecast by week: Pepper\'s proposal, your own figures, last year and actual sales side by side, with how accurate each was.' }
```

**The frame** copies Rota (`admin/src/pages/Rota.jsx`): `PageHeader` and `VenuePicker`
(`admin/src/components/staff/shared.jsx`, rota, public), a week bar of its own (about 30 lines; Rota's
`useWeekNav()` sits in the cash widgets file, which is not public), `useDeepLink('/forecast', ...)` for
`?venue=&week=` (`admin/src/lib/deepLink.js`), `usePepperPage({ venueId, week })`
(`admin/src/lib/pepperPage.js`), a `flex flex-col h-full overflow-hidden` frame with a `flex-1
overflow-y-auto` body (rule 20), grey page and white cards with `section-head` headers. Tabs (`Segmented`):
**Week**, **Accuracy**, **Settings** (Settings for Manage; View sees it read only with `ReadOnlyNotice`).

**Week tab:**

- **The grid card.** Columns: the seven days and the week. Rows: **Pepper**, **Yours** (inputs), **Last
  year** (the matched day, with a mark on a holiday match), **Actual** (so far today; "waiting" where not
  final; blank ahead). Under each day's name: the weather in words or icon (`weatherSummary()`; the icons
  step's weather icon if it is made public), the bookings pace chip, a dot for a Local info entry, Closed,
  the holiday's name, and Started on days that have begun. At "Per part of the day" each part is a block of
  the same four rows, then the day's total. **Total / By channel** switch (3.3).
- **Inputs:** whole pounds, `inputMode="numeric"`, at least 48 px tall, `touch-manipulation`; only on
  Yours, only on days not started, only for Use. Started days are read only.
- **Take Pepper's figures** copies Pepper's figures into the draft for every day not started, in the form
  the draft is in (totals, or by channel). It saves nothing.
- **Save** sends the week (one PUT, 8.1); **Discard** goes back to what is saved; a "Saved" notice. The
  draft lives in a module-level cache keyed by venue and week, so it survives a re-render (`RotaGrid`'s
  pattern, `admin/src/components/staff/rota.jsx`). Moving to another week or venue with a draft asks to
  save or discard first (inline, never a browser prompt).
- **A day's detail** (tap the day's name): a modal (`max-h-[85vh] overflow-y-auto`) with Pepper's steps
  (5.8) and its channel split, last year's day with its weather and events, bookings against recent weeks
  and last year, the day's Local info entries, the manager's figure, the actual by channel with ex VAT,
  and, for Manage on past days, **Mark unusual** or, on a possibly unusual day, **Confirm ordinary**.
- **Pepper's notes card:** the summary, each day's note, the flags, the judgement adjustments with their
  reasons, when they were written, and **Ask Pepper** (writes them again). Under it, **Ask Pepper about my
  forecast** (6.3). A spent allowance or Pepper off says so in a line; the numbers are unaffected.

Corrected in F3 (`admin/src/components/forecast/ForecastWeek.jsx`, `PepperDay.jsx`):

- **Under each day's name** the page shows the holiday's name (5.3: not 27 to 31 December, whose name is the
  date), Closed (the venue's schedule, `openDatesOrNull()`), and Started or Today. The weather, the bookings
  pace chip and the Local info dot are not built (outstanding 219). The GET week answer gains `holidays`,
  `closed`, `pepper` (Pepper's view of the latest run, or null), `marks`, `proposal` (when the latest run
  was made and by whom, the nightly run's error, and `can_propose`) and each Last year day's `holiday`.
- **A line above the grid** says when Pepper's figures were made ("overnight" or by name) and how good its
  history was (`QUALITY_WORDS`), or that there are none yet, with the nightly error when the last run failed,
  and holds **Make Pepper's figures** (Use, weeks in the window of 5.10) and **Take Pepper's figures**.
- **The Pepper row** is buttons: each opens that day's detail. A closed day shows Closed; a day with no
  figure a dash. The week cell is the sum of the days, blank when a day has none.
- **Take Pepper's figures** fills every place that can be typed in (day not started, not archived, not a
  figure kept from another level): as a total (`all`) for someone who sees every channel and the draft in
  Total, else by channel; at "Per part of the day" from Pepper's parts; at Weekly from the sum of the days.
  A closed day takes 0. The note under the line says how many places had no figure of Pepper's.
- **The day detail** opens from the day's name or its Pepper cell. It shows Pepper's steps and channels (no
  pounds on the steps for someone who doesn't see every channel, 5.8), the quality words and flags, last
  year's matched day and its sales, the bookings words (with covers for Bookings View), the weather class and
  summary, the day's Local info entries, your figure and the actual by channel with ex VAT (Waiting with the
  reason, never a 0, for a day or channel not in yet: 1.6). Last year's day's
  weather and events are not shown (outstanding 216). On a holiday match the Last year cell shows the matched
  day's date under its figure (the wave 2 fix round). The page says when the till's test sales are in the
  figures (decision D2: `includes_test_sales` on the week, from the week's actual, last year and the run's
  history, `inputs.test_sales`). For Manage on a day that has ended: **Mark unusual**
  (asks for a short reason), **Confirm ordinary** (only on a day the screen called possibly unusual), and
  **Clear the mark**; a mark changes Pepper's next run, not the run on screen.

**Accuracy tab:** section 7.4.

**Settings tab:** level, Delivery apps from Cash Recon, Pepper's notes, each section with its own Save
(design rule 5); parts of the day (3.2); "Use for every venue".

Works at 1015 px without sideways scroll (beside the sidebar: a label column and eight figure columns of
about 80 px); at phone width the grid scrolls inside its card.

### 8.3 Pepper's tools

`api/src/ai/tools/forecast.js` (forecast area, as `api/src/ai/tools/localInfo.js` is Local info's), added
to `api/src/ai/tools/files.js`, section `forecast` (`modules: ['forecast']`). Reads go through the routes
with `callApi()` as the person (`api/src/ai/context.js`).

| Tool | Kind | Inputs | Gate |
|---|---|---|---|
| `sales_by_channel` | read | venue (or every venue), from, to (at most 62 days), by day or week | its own `modules: ['pos_reports', 'cash_recon', 'web_orders']`, any one at View (`toolAllowed()` in `api/src/ai/tools/index.js` takes a tool's own list over its section's); channels by 1.10 inside |
| `sales_forecast` | read | venue, week (this, next, or a date) | Forecast View + a visible channel. Returns Pepper's figures with their steps in words, the manager's, last year, actual, the comparison of 6.1, flags and notes |
| `forecast_accuracy` | read | venue (or every venue), weeks (4 to 26) | Forecast View + a visible channel |
| `set_sales_forecast` | confirm, class `reversible`, `needs: 'use'` | venue, week, and either `take: 'pepper'` or figures `[{ day, part?, channel?, amount }]` in pounds | Forecast Use |

- `set_sales_forecast`'s card (`describe()`) lists each day from and to; the amounts are `editable` on the
  card (kind number). It writes through the week's PUT, so it changes only the person's visible channels
  (8.1), wrapped in `audited()` (`api/src/ai/tools/util.js`). Its `_undo` holds the cells it changed;
  `inverse()` puts them back unless the day has started or someone has saved since (then it says so). Its
  words in `ACTION_LABELS` (`shared/pepperActions.js`, reports area, public) come in step A0, so
  `api/test/reports-group.test.mjs` passes when F5 adds the tool.
- There is no tool to run the proposal or the notes: the job and the page do that, and "propose a forecast"
  in the chat is `sales_forecast` (Pepper's figures) then `set_sales_forecast` with `take: 'pepper'`.
- Not in the briefing (`day_briefing`'s `PARTS` in `api/src/ai/tools/briefing.js`) for now (10.2).

Corrected in F5 (`api/src/ai/tools/forecast.js`):

- `forecast_accuracy` takes weeks 4, 8 or 12 (the tab's choices, `ACCURACY_WEEKS`), not 4 to 26; any other
  is 422.
- `set_sales_forecast` takes the figures as `monday` ... `sunday` (pounds) or `week_total`, with one
  optional `channel` and `part` by name, instead of a list: the card's `editable` fields are top-level keys,
  so each day's amount is its own field. A week by channel is a call per channel.
- `take: 'pepper'` pins Pepper's run (`pepper_run`) on the card with `last_save_id`, so a confirm after a
  newer run or a newer save is refused rather than writing figures the person didn't see. The PUT carries
  the Pepper headers (`AS_PEPPER`, `api/src/middleware/via.js`), so the save log shows the save as
  Pepper's. Undo is refused (409) when someone saved the week since or a changed day has started.
- `sales_forecast` returns the comparison's `talk_about` with each day's why, the notes and review as
  `notesView()` shows them, and Pepper's judgement per day.
- "This week" and "next week" in the tools follow the venue's trading day (`venueDay()`,
  `api/src/services/stockSvc.js`), as the page does: on a Monday before the day starts (04:00) this week is
  still last week's.

Corrected in F5 (the wave 3 fix round, `api/src/ai/tools/forecast.js`):

- The tools say what the page says (1.6): a day not final, not today and with nothing counted is
  "waiting: nothing counted yet", never £0, and a total with such days says it is not all in.
- With the venues in different currencies (the reader's `currency` null), `sales_by_channel` for every
  venue lists each venue in its own currency per day and week, with no total of both.
- `sales_forecast`'s `talk_about` covers only the days not started; `notes_not_written` shows only on the
  week the error was for.
- `take: 'pepper'` at part level writes each part and the Rest of the day (`part_id` null) from the
  run's `parts`, so the day adds up to Pepper's figure; a run not split into parts is refused (422).

### 8.4 Reports, Today and dashboards

None in this plan. The new tables carry report decisions (4.5) so the reports tests pass. A **Forecast
against actual** subject with a starter (outstanding 202), a Today task for next week's forecast
(outstanding 201), dashboard widgets and an Overview tile are later steps.

### 8.5 Help, Docs, notes

`admin/src/pages/help/forecast.jsx` (operator guide: the page, the levels, locking, the steps, accuracy in
plain words, what Pepper can and can't know, the calendar's sales line, how the figure differs from other
screens (1.11)) and `admin/src/pages/docs/forecast.jsx` (the reader, routes, tables, job, the rule file);
the Local info Help section gains the sales line (L1). The area's notes, history and outstanding files;
outstanding items from number 201 (corrected in F1: 200, the calendar icons' follow-ups, is the highest).

### 8.6 The area

F1's `areas.json` entry, `forecast`, named in its title with `CLAUDE.md`'s area table:

- **paths:** the templates (`docs/claude/areas|history|outstanding/forecast.md`, `admin/src/routes/forecast.jsx`,
  `shared/nav/forecast.js`, `shared/registry/forecast.js`, `api/src/areas/forecast.js`,
  `api/test/support/fixtures/forecast.mjs`), `admin/src/components/forecast/**`, `admin/src/pages/Forecast.jsx`,
  `admin/src/pages/help/forecast.jsx`, `admin/src/pages/docs/forecast.jsx`, `api/src/routes/salesForecast.js`,
  `api/src/routes/forecastAi.js`, `api/src/services/channelSalesSvc.js`, `api/src/services/salesForecastSvc.js`,
  `api/src/jobs/sales-forecast.js`, `api/src/ai/tools/forecast.js`, `api/test/forecast-*.test.mjs`,
  `shared/channelSales.js`, `shared/salesForecast.js`, `shared/test/channelSales.test.mjs`,
  `shared/test/salesForecast.test.mjs`;
- **public:** `admin/src/components/forecast/shared.jsx`, `api/src/services/channelSalesSvc.js`,
  `api/src/services/salesForecastSvc.js` (for the later report and Today steps), `shared/channelSales.js`,
  `shared/salesForecast.js`, `shared/nav/forecast.js`.

The report decisions file `api/src/reports/catalogue/forecast.js` stays in the reports area's paths
(`api/src/reports/**`), as every area's catalogue file does.

---

## 9. Phases as pull requests

Each step follows `macaroonie-feature-step`: area notes read first, branch from the latest main, main merged
in before the pull request, `macaroonie-ci-lessons` before every push. Waves are tested once as a group.

### Wave 1: sales by channel, and the calendar

**R0 (recipes, small, about 30 min).** `SOLD_FROM.till(tx, tenantId, venues, from, to, { test = false } =
{})`; `gloriaDayRows(tx, tenantId, venueId, from, to, { items = true } = {})`, `items: false` selecting
`subtotal_pence` and `tax_pence` instead. Tests: the existing recipes and stock usage tests unchanged; one
API test that `test: true` adds generated checks. No migration.

**S0 (stock, small, about 35 min).** `bookingRows(tx, tenantId, venueId, from, to, { timezone,
day_starts_at })` in `api/src/services/stockForecastSvc.js`, returning `{ day, covers, created_at, status,
source }` for every booking; `loadCovers()` reads through it and filters as before (not cancelled).
`bookedCovers(bookings, { days, now, weeks, since, compareDays })` in `shared/forecast.js`: `compareDays(day)`
gives the past days to compare with (default: the last `weeks` same weekdays, as now), each read at `now`
less the gap between the two days. Tests: the stock forecast tests unchanged; a unit test with a
`compareDays` a year back.

**A0 (pepper and reports, tiny, about 15 min).** `forecast` in `USES`; "Sales forecast" in `USE_LABELS` and
the words for `set_sales_forecast` in `ACTION_LABELS`. Both areas named in the title.

**F1 (forecast, new area, M, about 160 min).**

- `areas.json` entry (8.6) and the row in `CLAUDE.md`'s area table: shared files, named in the title.
- `docs/claude/areas|history|outstanding/forecast.md`; `api/src/areas/forecast.js`; `shared/channelSales.js`;
  `api/src/services/channelSalesSvc.js` with `salesByChannel()` for till, kiosk, online, GloriaFood and the
  other tills, and the final-day rules (1.6); `GET /api/forecast/sales`;
  `admin/src/components/forecast/shared.jsx` (`useDaySales()`, `<CellSales>`, `<DaySales>`); the Docs
  section; the timing run (1.8) in the notes.
- Tests: `shared/test/channelSales.test.mjs` (`visibleChannels()` with the Till group off, `groupSales()` with
  parts across midnight and Monday weeks, compact money); `api/test/forecast-sales.test.mjs` (each channel
  from rows made through the API or the generators; test sales on and off; trading days including a check
  after midnight; guests once per check; the till's day waiting with no `pos_days` row and final after 3
  days; GloriaFood waiting until a poll; the reader against `dayFigures()` and `dayFiguresFromStored()` for
  one fixture day (1.11); a custom role with the Till group switched off still sees Loyverse; hidden
  channels and `sees_sales: false`; another tenant's venue refused); the cross-tenant sweep via
  `api/test/support/fixtures/forecast.mjs`.

**L1 (local-info, S, about 75 min), after the calendar icons merge.** `LocalInfo.jsx` uses `useDaySales()`
and places `<CellSales>` and `<DaySales>`, the Sales switch, the currency note, `cellWords()` with sales.
Help's Local info section. Browser check at 1280, 1015 and 390 px with and without sales permissions, one
venue and Every venue.

### Wave 2: the page and Pepper's numbers (one pull request; core and reports named in the title)

**F2 (forecast, L, about 240 min).** Migrations 351 and 352; the module (core `modules.js`); the menu record
and route; the page's Week and Settings tabs; settings and parts routes (a time change archives);
the week GET and PUT with locking, visible-channel cells, totals as `all`, and the stale-save check; the
save log; the Delivery apps channel in the reader; forecasts on the calendar's days to come (`GET /sales`
and `<CellSales>`); `api/src/reports/catalogue/forecast.js` with the decisions for 351's tables, and its
line in `catalogue/files.js`; Help. Tests: `api/test/forecast-week.test.mjs` (whole-week save; a started
day refused under a fake clock around 04:00; each level's spans; a total saved as `all` and replaced by
channel figures; a custom role's PUT keeps the hidden channels' cells and is refused one of them; parts list
save, archive on delete and on a time change; View, Use and Manage, and Forecast with no visible channel
refused; a stale save after another save refused); the nav tests (`shared/test/navPages.test.mjs`,
`api/test/nav-default.test.mjs`); `reports-catalogue`.

**F3 (forecast, L, about 330 min).** Migration 353; `shared/salesForecast.js` (5.3 to 5.8 without the bias
and judgement steps); `proposeWeek()`, `pepperAsOf()`; the propose and mark routes; the job; Take Pepper's
figures; the day detail; decisions for 353's tables. Tests:

- `shared/test/salesForecast.test.mjs`, the statistics on synthetic daily rows with planted effects, each
  recovered within a stated tolerance and noise alone finding nothing: holidays 2025 to 2028 against the
  published dates, Easter's movement, substitute days; `isOrdinary()` (a 6-week roadworks entry still gives
  `R`; a weather warning never excludes); a seasonal curve where last year had the same shape (the first
  week of January within 3%, against 12.5% without the season step); a holiday on a different weekday from
  last year forecast by its uplift; Mothering Sunday with twice an ordinary Sunday's pace, as last year,
  leaving `B` unmoved; the same booking and cancellation pattern every week giving a factor of 1; `s`
  weighted by sales on checks with guests, and words only with no guests; a planted 10% wet effect
  recovered within 3 points with 120 wet days, and no effect at 8 to 20 days of noise; one planted £6,000
  private hire screened as possibly unusual and left out of `L`, growth and `R`; every row of 5.7; the three
  rounding rules together.
- `api/test/forecast-proposal.test.mjs`, plumbing only: four weeks of generated sales and the same five weeks
  a year back (two `generateTillSales()` calls of at most 31 days); closed days 0; a run kept whole and
  `pepperAsOf()` reading the run before a given moment; the job claims a venue with no settings row, once a
  day, with two sweeps at once.
  Corrected in F3: five weeks is 35 days, more than one call's 31. Built as the last 28 days, and 31 days a
  year back (this week's match 364 days back, from 14 days before it to 16 after), which covers last year's
  neighbours (`m - 7`, `m`, `m + 7`) for this week and next. The file also covers the propose route's
  answers and window, the marks routes, and who may do what (View, Use, Manage, a channel-limited role
  seeing no pounds on the steps, the other tenant refused).

Then the wave's single test pass: migrations from empty twice, the whole API suite, shared tests, the areas
check, the admin build (bundle under 6 MiB, rule 24), a browser check of the page at the three widths, and
one review with two lenses (figures and rules; people, permissions and words), one fix round.

### Wave 3: accuracy and Pepper's words (one pull request)

**F4 (forecast, M, about 130 min).** `accuracy()`; the accuracy route and tab; head to head at the
manager's lead time (7.1); the possibly unusual days and marks on the tab; the bias step switched on. Tests:
shared tests for the measures (closed zero days left out, close within 10% or £20, misses by pounds, head to
head on shared figures, totals and channels, weeks with a marked day left out) and for the bias (a planted
steady 10% error corrected to within 2% over 8 simulated weeks; a 2% error steady, never cycling);
`api/test/forecast-accuracy.test.mjs` (only final days; unusual days out; a late sync changing the record;
head to head reading Pepper's run before the manager's change, and before the week at Weekly).

**F5 (forecast, L, about 210 min).** Migration 354; the notes and review routes; the weekly notes in the job;
judgement adjustments with their rules; `compareForecasts()`; the notes card and the review on the page;
Pepper's four tools; decisions for 354's table. Tests: `api/test/forecast-pepper.test.mjs` with the
stand-in model (adjustments over 20%, without an allowed cause, citing the weather or bookings, or on a
started day refused and kept in `left_out`; an event adjustment reduced by the bookings step; the allowance
spent; Pepper off, also for the weekly job; `set_sales_forecast` confirm and Undo, Undo refused after a newer
save, and hidden channels kept); `pepper-tools-registry`; `reports-group`; the registry tests. One live check
of the notes against the real model before the pull request (the lesson of 24 Nov 2026).

Then the wave's single test pass as in wave 2.

---

## 10. Risks, what is left out, and decisions

### 10.1 Risks

- **Only test sales exist yet.** Generated sales (`dayCount()` in `api/src/services/tillSalesGen.js`: a
  weekday shape, a cosine season and seeded chance) prove the plumbing, not the method; the synthetic tests
  of F3 and F4 prove each step does what it says. The first real venue will show what the method is worth;
  the steps and their constants are where to tune.
- **Short or broken history.** Loyverse and Square history is 13 months (`HISTORY_MONTHS`); weather starts at
  a capture's first run and lasts 400 days, and deleting a capture deletes its weather (`ON DELETE
  CASCADE`); bookings keep no history of moves, party-size changes or cancellation times, which is why pace
  is gross. A venue in its first year has no season step and its forecasts lag the season; Pepper says so
  in the steps and the quality.
- **Delivery apps can be counted twice** if a venue switches the channel on and also rings those orders into
  the till. The setting's words say so.
- **Online orders' day is the calendar date** (1.4), and **a changed import day start doesn't re-date past
  receipts**: small mismatches at the edges of a day.
- **The model's judgement can be wrong.** It is bounded, limited to what the steps don't count, listed with
  its reason, and measured on its own (7.4).
- **Speed** was estimated until F1's timing run (1.8: the calendar month at ten venues is about 0.1 s over
  its budget, outstanding 208); the stored table of 1.8 is the fallback. The proposals table's size is not
  measured (outstanding 204).
- **Locked figures keep typos**; the unusual-day mark is the way out.
- **Weather and channels:** effects are learned on the venue's total, so a rainy day's lift online and drop
  on the till cancel out in the split.
- **Holidays are England and Wales only**, and one-off bank holidays are not known (outstanding 205).

### 10.2 Left out

Staffing the rota from the forecast; scaling the stock forecast by the sales forecast (a stock-area change);
monthly or yearly budgets and targets; a group page with every venue's week; forecasts on dashboards, the
Overview, Today and the briefing; a report subject (outstanding 202); a Today task (201); a History list of
saves (203); one-off bank holidays a group adds (205); forecasting dishes; re-forecasting during the day; per-channel weather and event effects; a
region per venue for holidays; importing delivery platforms' orders; Open-Meteo's archive for older weather;
a log of booking changes for true pace history; moving Today's sales chip onto the reader; sales on the
Local info widget and on Today's week ahead.

### 10.3 Decisions for the owner

| | Decision | Recommended |
|---|---|---|
| D1 | Which sales figure | After discounts, VAT in: the Z's Net sales. Ex VAT shown beside it where the source knows the VAT. Other screens' figures differ, and Help says how (1.11) |
| D2 | The till's generated test sales | Counted, as the reports count them, while pre-production; marked "includes test sales" on the page. Revisit when the first real franchise joins |
| D3 | Delivery apps typed into Cash Recon | A venue setting, off by default, because a venue that also rings them into the till would count them twice |
| D4 | Forecast level | Per venue, Daily by default, with "Use for every venue" |
| D5 | Who sees the forecast | Forecast View and at least one channel: Till and Kiosk with Till reports, Online orders with Online orders, GloriaFood and the other till with Cash Recon or Till reports, Delivery apps with Cash Recon; covers as a share unless Bookings View |
| D6 | When a forecast stops changing | The manager's when its day starts (its week for Weekly); Pepper's runs are all kept. Pepper is judged on its figure at the day's start; head to head on Pepper's figure when the manager last changed theirs |
| D7 | Holidays | England and Wales bank holidays and special trading days for every venue now; one-off holidays and a region per venue later |
| D8 | Pepper's judgement | Part of Pepper's figure, at most ±20% a day, only for what the steps don't count (events, traffic, incidents, closures, holidays with no last year, data flags), each listed with its reason; its effect measured separately |
| D9 | Pepper's weekly notes | On for every venue where Pepper is on (one model call a week each), switchable per venue; the numbers never need the model |
| D10 | "Last year" | The same weekday 52 weeks back, holidays matched to the same holiday; the page says so, since Reports compare calendar dates |
| D11 | Scope | No Today task, report subject, save History list or one-off holidays in this plan (outstanding 201 to 203, 205) |

---

## Appendix: formulas in one place

```
sales                  sum of line net after discounts, VAT in (till, kiosk); line total less discount (online);
                       item line net (other till); subtotal (GloriaFood); gross typed (Delivery apps)
ordinary day           open, final, not marked unusual, not possibly unusual unless confirmed, not a holiday or
                       special day, no events/traffic/incidents warning of 3 days or fewer (put back if fewer
                       than 4 of the 6 same weekdays would remain); weather never counts
recent usual R         ordinary days among the last 6 same weekdays; 4+: drop highest and lowest, average;
                       2-3: median
last year near         median of last year's ordinary m-7, m, m+7; m = d - 364
growth g               sum(this year, last 8 weeks, days ordinary both years) / sum(the days 364 back);
                       >= 20 pairs, held 0.67 to 1.5; else 1, flagged
last year L            lastYearNear(m) x g
season R'              R x lastYearNear(m) / U; U = step 2's rule on R's days - 364; else R, flagged
base B                 0.5 R' + 0.5 L; one missing: the other; holiday: R x actual(h') / U(h')
bookings               B x s x (coversFactor - 1), to the Till; gross pace (cancelled counted both sides,
                       walk-ins out); compared with ordinary same weekdays, or last year's holiday scaled by
                       B / actual(h'); s = (honoured booked covers / till guests) x (sales on checks with
                       guests / venue sales)
weather                B x (effect - 1); effect = exp(mean r class - mean r all), n >= 20, >= 2 standard
                       errors, shrunk n/(n+20), held 0.75 to 1.25; r = log(actual / B) on 365 days; classed
                       by what was forecast; wet only without last year
bias                   subtotal x (c - 1); c = 1 + (ratio - 1) x n/(n+10), ratio = sum actual / sum
                       before_bias over 8 weeks, n >= 20, held 0.9 to 1.1
judgement              (subtotal x pct) less the bookings step's pounds when in the same direction;
                       |pct| <= 20 per adjustment and per day; only for what the steps don't count
screen                 possibly unusual when actual < 0.4 R or > 2.5 R at the time
rounding               step pounds = round(after) - round(before); channels then parts by largest remainder
off by                 sum |forecast - actual| / sum actual
high or low            (sum forecast - sum actual) / sum actual
close                  venue totals with |forecast - actual| <= max(10% of actual, £20); closed 0/0 days out
started                venueTradingDay(venue, now) >= day (a week: >= its Monday)
Pepper as of t         that day in the latest run of its week made before t
```

---

## Review

35 findings, 15 Dec 2026. None rejected: 29 accepted as proposed, 6 in part or by another route (8, 9, 13, 26, 29, 35), each with its reason.

| # | Finding | Answer |
|---|---|---|
| 1 | Holiday bookings counted twice (5.4 steps 4-5) | Accepted. A holiday's pace is set against last year's holiday by the same point, scaled by `B / actual(h')`; ordinary days against ordinary same weekdays only (`compareDays` on `bookedCovers()`, S0). Test: Mothering Sunday's doubled pace leaves `B` unmoved |
| 2 | Bias step feeds on itself | Accepted. Measured against `before_bias` kept in each run; `c = 1 + (ratio - 1) x n/(n+10)`, no dead zone. The `revised` simulation: 10% error leaves 1.4%; test in F4 |
| 3 | `R` lags the season | Accepted. Season step `R' = R x lastYearNear(m) / U`; without last year `R` is flagged and quality is partial; hot and cold not learned. Test: January within 3% |
| 4 | Pace runs high because cancelled bookings drop out of the past | Accepted. Gross pace on both sides (`bookedCovers()` takes whatever rows it is given, so the forecast passes them all); honoured covers only for `s`. Test: same pattern every week gives 1 |
| 5 | `s` treats counter trade as booked | Accepted. `s` weighted by till sales on checks with guests (`seated_pence` from the reader); words only where it can't be measured; 0.5 removed. The booking-channels setting is dropped, since only the till's seated sales can be measured against bookings |
| 6 | Weather finds noise, counts wet days twice, carries the lag | Accepted, all six parts: effect against every day and applied to every class; 20 days, 2 standard errors, shrunk n/(n+20); backtest of steps 2 to 5 without bookings, applied to `B`; classed by `data.forecast`; weather never a warning exclusion; wet only without last year; 830 days read. The finding's "within ±3%" test needs enough wet days to hold under the shrink: stated as 120 (the `revised` simulation) |
| 7 | Warning-day exclusion depends on a model's labels; "ordinary" undefined | Accepted. `isOrdinary()` defined once (5.4); only events, traffic and incidents warnings of 3 days or fewer; put back when fewer than 4 would remain. Test: 6-week roadworks |
| 8 | Unmarked outliers feed `L`, growth, `R` | Accepted with one change: the screen's yardstick is step 2 alone, not steps 2 to 4, because a 0.4 to 2.5 band is wider than any season or growth move and step 2 needs only 6 weeks of history, so every day last year's steps reach can be screened within the 830 days read. `L` from the median of `m - 7`, `m`, `m + 7`; median for 2 or 3 in `R` |
| 9 | Holidays shift weekday; missing special days; closed last year | Accepted. Holiday uplift on its own weekday; Easter Saturday and Sunday, bank-holiday Sundays, 27 to 31 Dec added; 0 with "confirm" when closed last year. In part: one-off holidays a group adds are left to outstanding 205, because they are rare (the last two were 2022 and 2023) and a table, routes and a settings card for them is scope the owner did not ask for; until then the manager forecasts such a day and marks it unusual |
| 10 | No growth throws last year away; cold start undefined | Accepted. `g = 1` flagged; 5.7 covers every combination, each tested |
| 11 | Head to head at different lead times | Accepted. Pepper's runs are kept whole (proposals), and head to head reads Pepper as it stood at the manager's last change of each figure; Pepper's own record stays at the day's start, labelled |
| 12 | Judgement duplicates the steps | Accepted. `because` limited to what the steps don't count; ±20%; reduced by the bookings step's pounds in the same direction; "without judgement" kept |
| 13 | A typed total credits the manager with Pepper's split | Accepted by another route: a total is stored as typed on channel `all` instead of spread (no `spreadTotal()`, no `entered_as` column), so totals are judged as totals and channel figures by channel |
| 14 | "Close" misleads on small cells; misses undefined | Accepted. Venue totals only, within 10% or £20; closed 0/0 days out of every measure; misses by pounds |
| 15 | Part time changes rewrite past accuracy | Accepted. A time change archives the part and makes a new one |
| 16 | F3's test proves plumbing only | Accepted. Statistics in `shared/test/salesForecast.test.mjs` with planted effects; the API test uses four weeks plus last year's five, two generator calls |
| 17 | Rounding undefined | Accepted. Unrounded pence; cumulative step rounding; largest remainder for channels then parts; one test of all three |
| 18 | Job claim finds no row for default-settings venues | Accepted. `INSERT ... ON CONFLICT DO UPDATE ... WHERE ... RETURNING` for both claims; test with no settings row |
| 19 | `*_sub` columns fail `platform-site.test.mjs` | Accepted. Names only (`*_name`) on every table |
| 20 | New tables fail `reports-catalogue` before F4 | Accepted. `catalogue/forecast.js` with `decisions` only, from F2; each step adds its tables' decisions. With the subject cut (34), `reports-pepper` and `reports-smart` are not affected |
| 21 | `set_sales_forecast` needs `ACTION_LABELS` | Accepted. In A0 with the use label |
| 22 | `salesForecastSvc.js` not public; paths missing | Accepted. 8.6 lists the job, tools, model route, fixtures and tests in the area's paths and the service as public. With the report work cut (34) nothing outside imports it yet; it is public for the later report and Today steps |
| 23 | Till group off hides imported sales | Accepted. Channels by their own modules (1.10); the page with Forecast View and any channel; migration 351 takes the higher of Till reports and Cash Recon; test with the Till group off |
| 24 | Nightly writes trip the stale-save check | Accepted. Pepper's figures live only in proposals; the saves stream is the manager's alone |
| 25 | Whole-week PUT deletes hidden channels | Accepted. The PUT and the tool replace only the caller's visible channels and refuse hidden ones; `all` only for those who see every channel; test with a custom role |
| 26 | Weekly head to head unfair; marked days in a week undefined | Accepted by another route: 11's rule (Pepper's run before the manager's last change of the week figure, which is before the week starts since the week locks then), not Pepper's last run before Monday, which would still hold up to six days more than a manager who entered on Thursday. A week with an unusual day is left out of weekly measures on both sides |
| 27 | A hub day not yet sent reads as a final 0 | Accepted. Till final only with a closed `pos_days` row or after 3 days with none, at venues whose till traded in 28 days; GloriaFood after `last_poll_at` passes the day; "waiting", never 0. Whether a push-only GloriaFood link sets `last_poll_at`: not checked |
| 28 | "Only reader" and "matches Cash Recon" are false | Accepted. Wording dropped; 1.11 lists each difference for Help and Docs; F1 pins the reader against `dayFigures()` and `dayFiguresFromStored()` |
| 29 | 13-month imports give too few growth pairs | Accepted by lowering the minimum to 20 pairs and keeping the 8-week window: a fresh import gives about 27 pairs, and a shorter window would make growth noisier for every venue |
| 30 | Weather warnings drop severe-weather days from learning | Accepted (with 7): only events, traffic and incidents count |
| 31 | Weekly notes run with Pepper off | Accepted. The job checks `pepperOn()` and the `ai_assistant` module, and records why it skipped |
| 32 | `sales_by_channel` hidden behind Forecast | Accepted. Its own `modules` list, any one at View; channels filtered inside |
| 33 | Migration numbers given at merge time | Accepted. Numbered when each branch starts, never renamed |
| 34 | Today task, report subject and starter, History list not asked for | Accepted. Cut; outstanding 201 to 203 (204 is pruning the runs if their size matters, 205 one-off holidays) |
| 35 | GloriaFood read loads items; covers multiplied | Accepted in part: `gloriaDayRows()` gets `{ items: false }` (subtotal and tax, no items) and covers come from a per-check subquery. The status and source filter stays in `countsInRecon()` in JS rather than SQL, so the rule of which orders count is written once (rule 12); ex VAT stays "not known" because whether the subtotal holds the tax was not found. The day is still worked out in SQL without an index: F1 times it |
