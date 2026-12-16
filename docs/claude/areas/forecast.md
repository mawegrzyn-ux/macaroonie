# Sales forecast

Covers: sales by channel (the one reader `salesByChannel()`, `shared/channelSales.js`, `GET /api/forecast/sales`, the calendar's parts); from wave 2 the Forecast page, its settings and tables, Pepper's proposal and accuracy. The plan is `docs/FORECAST.md`.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/forecast.md`, what is left in `docs/claude/outstanding/forecast.md`; the index of all areas is in `CLAUDE.md`.

## Key files

Under **API**, `src/...` means `api/src/...`; under **Admin portal**, `src/...` means `admin/src/...`. Other paths are from the repo root.

### API

- Sales by channel (F1, 16 Dec 2026, no migration; Docs → Sales forecast): `src/services/channelSalesSvc.js` (public): `salesByChannel(tx, tenantId, { venueIds, from, to, by: 'day' | 'slot', test = true, channels, now })` → `{ rows, final, venues }`; the header comment has the answer's shape and the final-day rules. One query per channel, grouped in SQL by venue and day (and half hour): the till and kiosks and online orders and the other till through the recipes area's `SOLD_FROM` fragments, GloriaFood through `gloriaDayRows(..., { items: false })` per venue (`src/services/recipeCoverageSvc.js`, public). Today per venue from `venueTradingDay()` (`src/services/stockSvc.js`), day spans from `tradingDay()` (`src/services/loyverseSvc.js`), the other till's sync from `dayCovered()` (`shared/externalSales.js`). `daysBetween()` lists the days of a range.
- `src/routes/salesForecast.js`: `GET /api/forecast/sales?from&to[&venue_id]` (at most `MAX_RANGE_DAYS`, 62) and `daySalesAnswer()`, which folds the reader's answer into days for the calendar (`channels`, `systems`, `currency` / `currencies`, `today`, `includes_test_sales`, `days[day].venues`). No module of its own: the channels are the gate (`permissionLevels(req, SALES_MODULES)` with `visibleChannels()`); someone who may see none gets `{ sees_sales: false, days: {} }` with 200.
- `src/areas/forecast.js`: mounts the routes at `/api/forecast`.
- Tests: `api/test/forecast-sales.test.mjs`; the cross-tenant sweep's row is `api/test/support/fixtures/forecast.mjs` (order 230).
- The manager's forecast (F2, migrations 351 and 352; Docs → Sales forecast): `src/services/salesForecastSvc.js` (public): `venueSettings()` / `saveSettings()` (a partial patch; Per part of the day with no parts gets `STARTING_PARTS`), `deliverySources()`, `activeParts()` / `saveParts()` (the whole list; a part with figures that is left out or changes its times is archived), `copySettings()`, `venueChannels()` (the venue's channels for "sees every channel"), `readWeek()`, `saveWeek()` (advisory lock, then stale, cell, total and started checks, then the writes and a `sales_forecast_saves` row), `calendarForecasts()` (days to come for `GET /sales`). The routes are in `src/routes/salesForecast.js` under `/venues/:venueId/...`, each with `requirePermission('forecast', level)`, `requireOwnVenue('venueId')` and `mustSeeSales` (403 `sales`).
- The Delivery apps channel (F2) is in the reader: `deliveryRows()` in `channelSalesSvc.js`, only for venues whose `forecast_venue_settings.delivery_from_recon` is on (`venues[id].delivery` in the answer).
- Module `forecast` in `src/config/modules.js` (core); report decisions in `src/reports/catalogue/forecast.js` (reports area). Tests: `api/test/forecast-week.test.mjs`.

### Shared

- `shared/channelSales.js` (public): `CHANNELS` (till, kiosk, online, gloriafood, imported; `delivery` joins in F2), `CHANNEL_LABELS`, `CHANNEL_MODULES` / `SALES_MODULES`, `visibleChannels(levels, atLeast)`, `channelLabel(key, systems)`, `isFinal()`, `slotOf()` / `slotTime()`, `REST_PART` / `partOfSlot()`, `groupSales(rows, { by: 'day' | 'part' | 'week', parts, byVenue })`, `moneyWords(pence, currency, { compact })`, and the constants `TILL_WAIT_DAYS` (3), `TILL_TRADED_DAYS` (28), `GLORIA_WAIT_HOURS` (24), `MAX_RANGE_DAYS` (62). From F2: `delivery` in `CHANNELS` (Cash Recon), `DELIVERY_WAIT_DAYS` (7), `FORECAST_LEVELS`, `STARTING_PARTS`, `partsProblem()`, `partKey()` / `placeKey()` / `cellKey()` (where a figure sits; part null is the Rest of the day) and `forecastSum()` (figures as one person sees them, null when none are theirs). Tests: `shared/test/channelSales.test.mjs`.
- `shared/nav/forecast.js`: the Forecast page's menu record (Money, order 15, accepts venue and week).

### Admin portal

- `src/components/forecast/shared.jsx` (public, for Local info's calendar in L1): `useSeesSales()`, `useDaySales({ venueId, from, to })` (query key `['forecast-sales', venueId || 'all', from, to]`), `salesWords()`, `<CellSales>` (`data-testid="li-cell-sales"`) and `<DaySales>` (`data-testid="day-sales"`).
- From F2 `shared.jsx` also shows the manager's forecast on days to come (`to_come`, `forecast_pence`): `CellSales` muted italic with `data-forecast="1"`, `DaySales` a Forecast block with a link to the page.
- The Forecast page (F2): `src/pages/Forecast.jsx` (lazy, `src/routes/forecast.jsx`; frame as Rota, week bar of its own, leave prompt), `src/components/forecast/ForecastWeek.jsx` (the grid, the draft cache `hasDraft()` / `dropDraft()`, the Total / By channel choice) and `src/components/forecast/ForecastSettings.jsx` (level, parts, Delivery apps, Pepper's notes, Use for every venue).
- `src/pages/docs/forecast.jsx`: Docs → Sales forecast (order 365). `src/pages/help/forecast.jsx`: Help → Sales forecast (order 162, from F2).

### The F1 timing run (16 Dec 2026)

Generated till sales (`generateTillSales()` through the API, 60 checks a day, seed `tm`) for 830 days at the fixtures' venue: 50,121 checks and 124,106 lines, with 12 GloriaFood orders a day (9,960) on its push link. Then the same rows copied in SQL to nine more venues, each with its own push link: 501,210 checks, 1,241,060 lines and 99,600 orders in the tenant. Local Postgres 16, 4 cores, the reader called in `withTenant()`; median of eight runs on one connection. The script is a scratch file, not kept.

| Read | Before the fixes | After |
|---|---|---|
| One venue (alone in the tenant), 830 days, by day | 0.82 s | - |
| One venue, 830 days, by day, with ten venues' rows in the tenant | 2.2 s once Postgres keeps a generic plan | 0.79 s (till 0.59 s, GloriaFood 0.06 s) |
| One venue, 830 days, by slot | - | 0.95 s |
| One venue, 42 days | 0.09 s (alone) | 0.41 s (ten venues' rows) |
| Ten venues, 42 days (the calendar month) | 4.1 s; the route 2.3 to 4.2 s | 0.59 s (till 0.37 s, GloriaFood 0.13 s, the rest 0.02 s) |
| Ten venues, 830 days, by day | 4.7 s | 2.8 s |

- **One venue over 830 days is within the 1.5 s budget** (0.79 s). **The calendar month at ten venues is over the 0.5 s budget by about 0.1 s** (0.59 s), and it grows with the tenant's whole history, not the range: `SOLD_FROM.till` filters lines by `l.tenant_id` and the day's date through the join, and Postgres scans every line of `pos_check_lines` (no index on the tenant; `pos_check_lines_day` exists but scanning is cheaper for it). In production the table holds every tenant's lines. The design's fallback (`channel_sales_days`, a stored table kept by a job, 1.8) needs a migration, which F1 has none of: outstanding 208.
- Three fixes in the reader came out of the run: the per-check subqueries are no longer joined to `venues` (the planner took the venues for one row and worked the whole subquery out once per venue: 4.3 s to 0.4 s for the till's month; the zones go in as one jsonb value instead); `plan_cache_mode` is `force_custom_plan` for the reader's own queries (postgres.js prepares every query, and after five runs Postgres may keep a generic plan that doesn't know how many days a range holds); and GloriaFood's final marks skip days far enough back and work out each day's span once (`tradingDay()` builds date formats: 420 calls took 130 ms).

### GloriaFood: does a push link set `last_poll_at`?

No. Only `pollVenue()` in `src/services/gloriafoodSvc.js` writes `last_poll_at`, and it returns `{ skipped: 'not_polling' }` unless the link's `method` is `poll`; `pollAll()` picks only polling links. The API test pushes two orders through the webhook and reads `last_poll_at` still null. A poll that fails writes `last_poll_at` and `last_error_at` with the same `now()`, and so does a poll that refused another restaurant's orders (`ingestWithTx()` in the same transaction). The final rule therefore: every link's day is final 24 hours after its end (`GLORIA_WAIT_HOURS`); before that a push link waits ("Waiting a day for late GloriaFood orders"), and a polling link is final once `last_poll_at` is past the day's end with `last_error_at` before it ("Waiting for GloriaFood's first check", "GloriaFood's last check failed", "Waiting for GloriaFood's next check").

## Mistakes to avoid

> Append-only: never delete an entry, only correct one that turns out to be wrong. New entries go at the end.

- **A final mark is `true` or words, and words are truthy.** `final[venue][day][channel]` is `true`, `'so far'`, `'not yet'` or the reason a day isn't final. Test it with `isFinal()` (`=== true`), never `if (mark)`.
- **Read sales through `salesByChannel()`**, never sum a channel again in a page, a report, Pepper's tools or a job (rule 12). What counts as sold stays in the recipes area's `SOLD_FROM` and `gloriaDayRows()`: change it there, with its own tests.
- **`SOLD_FROM.till`'s `test` option defaults to off** for stock usage and coverage; only this reader passes `test: true` (decision D2). Don't flip the default.
- **Guests once per check**: the till's covers come from a subquery with one row per check (`max(c.covers)`). Summing covers over joined lines multiplies them, and `sum(DISTINCT covers)` merges two checks with the same count.
- **Don't join the reader's per-check subqueries to `venues`** (or another small table) to get the zone or a name: the planner took `venues` for one row and ran the whole subquery once per venue (ten venues: ten times the time). Pass what is needed as a value (`slotSql()` takes the zones as one jsonb) or look it up in JS afterwards, as the other till's system is.
- **A value used in both SELECT and GROUP BY must be one expression**: a helper that adds a parameter (`tx.json()`) twice makes `$1` and `$5`, which Postgres treats as different expressions ("must appear in the GROUP BY clause"). Work it out in an inner select and group by its name, as `onlineRows()` does with `slot`.
- **The cross-tenant sweep only probes routes with `:params` in the path.** A route that takes a venue in the query (`?venue_id=`) is replayed as tenant B only if its fixture pushes the call into `ctx.writes`, as `fixtures/forecast.mjs` does with its GET.
- **A GloriaFood link that only takes pushes never sets `last_poll_at`**, and a failed poll sets `last_poll_at` and `last_error_at` together: a check is good only when `last_error_at` is before `last_poll_at`.
- **Pin the reader's `now` in tests** (`now: at(today, '12:00')`) and build the days from the venue's trading day found at the start (`venueTradingDay()`), never from the computer's date.
- **The reader's queries plan per range** (`plan_cache_mode` set to `force_custom_plan` for the transaction and put back at the end). Keep new queries inside that window; a query after it in the caller's transaction gets the caller's setting back.
- **A day that is not final shows "Waiting", never a 0** (design 1.6). The route keeps a past day that waits with nothing counted (`total_pence` 0, `final` false), so every part that prints a figure checks for it first: `waitingOnly()` in `admin/src/components/forecast/shared.jsx` for the cell, its spoken words, the day window's total, a channel and a venue. Today's 0 is a figure (so far). And `<DaySales>` lists the venues whenever the answer covers more than one (`currencies` has more than one key), not when the day has more than one: with two currencies the venue lines are the only figures.
- **A save of the week sends every figure the person can see** (rule 13 over what they can read), the started days' figures unchanged included: a figure left out is deleted, and on a started day that is a 409. The server keeps the channels the person can't see; the page never sends `all` for someone who doesn't see every channel (`sees_every`).
- **A typed total is stored on channel `all`, never spread over the channels**, and a place (span, day, part) holds a total or channel figures, never both (`placeKey()`). Add figures up with `forecastSum()`, which leaves out `all` for someone who doesn't see every channel; never add `all` to the channel figures.
- **"Sees every channel" is per venue** (`venueChannels()`): the till and online orders always, kiosk, GloriaFood, the other till and Delivery apps only where the venue has them, and any channel it already has figures for. Comparing with `CHANNELS` would make nobody see every channel.
- **A week's level is its figures' span, else the venue's setting.** Read it from `readWeek()` (`level`, `venue_level`), never from the settings alone: a level change applies only to weeks with no figures, and a PUT at another span is 409 `level`.
- **Part ids travel only in bodies**, so the sweep has no `:partId` to probe: the service checks each part is the venue's (404), and an archived part takes only its existing cells.
- **Pin `now` or use the fake-clock scripts for anything about a started day**: a day starts at the venue's day start (04:00 by default), so a test that types a figure for "tomorrow" built from the computer's date breaks between midnight and 04:00. `forecast-week.test.mjs` finds the venue's `today` from the API first; run it with `fake-clock-run.sh` at 03:30 and 04:30 on a Monday after changing it.
