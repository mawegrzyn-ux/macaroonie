# Outstanding: forecast

What is not built, known limits and follow-ups in this area (`docs/claude/areas/forecast.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The plan itself (waves 2 and 3: the Forecast page, Pepper's proposal, accuracy, Pepper's words) is `docs/FORECAST.md` section 9, not repeated here.

**201. A Today task for next week's forecast** *(left out at review, decision D11)*
- Today could remind a venue's manager when next week has no forecast of theirs yet. Not asked for by the owner; the design leaves it out. Needs the Forecast page and tables (wave 2) first.

**202. A Forecast against actual report subject with a starter** *(left out at review, decision D11)*
- The forecast tables get report decisions only (`api/src/reports/catalogue/forecast.js` from F2: `settings` and `out`, "the forecast's own records, read on the Forecast page; a report subject is outstanding 202"). A subject comparing the manager's and Pepper's figures with the actuals, and a starter report on it, are a later reports step.

**203. A History list of saves on the Forecast page** *(left out at review, decision D11)*
- Every save of the manager's figures writes a `sales_forecast_saves` row from F2 (for Undo, Pepper's review and the stale-save check); a list of them on the page is not built. The rows are there when it is wanted.

**204. Trimming Pepper's stored runs** *(the size is not measured)*
- From F3 every run of Pepper's proposal is kept whole, so its figure at any moment can be read back. The proposals table's size is not measured; if it matters, prune old runs while keeping the ones accuracy reads (the figure at each day's start and at the manager's last change).

**205. One-off bank holidays a group adds** *(left out at review, decision D11)*
- The holiday rules cover England and Wales bank holidays and special trading days for every venue. One-off bank holidays (the 2022 jubilee, the 2023 coronation) are produced by no rule; until a group can add its own (a table, routes and a settings card), such a day is forecast by the manager and marked unusual afterwards. A region per venue is also not built.

**206. Sales on another till with an ADDED tax** *(found in F1, 16 Dec 2026)*
- The reader takes Loyverse's and Square's sales as the item lines' `net_pence` and ex VAT as `net_pence - tax_pence`. Loyverse's `net_pence` is the line's `total_money` (`normalise()` in `api/src/services/connectors/loyverse.js`); in the connector's stand-in a line with an ADDED tax has the tax outside it (250 with 13 added), and Square's is gross less discounts. The lines don't record whether a tax was included or added, so where a tax is ADDED the sales figure lacks the tax (not "VAT in") and ex VAT takes it off a second time. UK menus include VAT, so this bites only outside the UK. A fix needs the connector to record the tax's type per line (cash area), then the reader adds an ADDED tax to the figure and leaves ex VAT as net. Not checked against a live Loyverse or Square account.

**207. Sales by channel: other limits from F1** *(16 Dec 2026)*
- GloriaFood: every link's day is final 24 hours after its end (`GLORIA_WAIT_HOURS`), so a push link (which never polls) is a day late, and an order still sitting in GloriaFood's queue after that (a link whose polls kept failing) is missed by the final figure. A polling link's poll that refused another restaurant's orders also writes `last_error_at` with its `last_poll_at`, so it reads as a failed check until the next good one.
- Online orders' ex VAT is worked out per VAT rate on each day's (or slot's) sales, not per line, so it can differ by pennies from a sum of the lines' VAT.
- Online orders' trading day is `orders.service_date`, the calendar date with no day start: an order for 00:30 is on the next day, where the till would put it on the day before (accepted in the design, 1.4).
- Guests come from our till's checks only: imported receipts, online orders and GloriaFood orders have none.
- The route takes no `now`: it reads the real clock for each venue's today. The API tests pin the reader's `now` and build their days from the venue's trading day found at the start, so a route check run across the venue's day start (04:00) could see a different today.
- Today's sales chip (`daySales()` in `api/src/services/opsToday.js`) keeps its own sum; moving it onto the reader is a shell follow-up (design 1.7).

**208. Sales by channel: the calendar month at ten venues is over its speed budget** *(F1 timing run, 16 Dec 2026)*
- Measured (`docs/claude/areas/forecast.md`, the F1 timing run): one venue over 830 days 0.79 s, within the 1.5 s budget; the 42-day calendar for ten venues 0.59 s, over the 0.5 s budget (`docs/FORECAST.md` 1.8). The till's part (0.37 s) is a scan of every line in `pos_check_lines`, so it grows with the whole table (every tenant's history), not the range read: `SOLD_FROM.till` (recipes area) filters lines by `l.tenant_id` and the date through the join to `pos_days`, and no index serves that.
- The forecast follow-up (16 Dec 2026) adds the calendar's forecasts to the same route: 33.7 ms over the 42-day month at ten venues (45.5 ms for the owner against 11.8 ms for a role without Forecast View, in the follow-up's timing run in `docs/claude/areas/forecast.md`), of which `pepperAsOfMany()` is 5.4 ms in Postgres. The reader stays the cost that matters.
- The design's answer is the stored table `channel_sales_days` behind the same function, kept by a job with a fingerprint per day and channel, the last 14 days read live (1.8). It needs a migration, so it was not built in F1. Smaller steps to try first, each in the recipes area: drive `SOLD_FROM.till` from the range's `pos_days` (`l.day_id = ANY(...)` or a join that starts from `pos_days`), or an index on the lines by tenant and day; and a time bound on `gloriaDayRows()` so it reads only the range's orders through `gloriafood_orders_venue_fulfill` / `_accepted` (one venue's month: 20 ms to 12 ms).

**219. The Week grid's day headers: weather, bookings pace, Local info** *(left out of F2, 16 Dec 2026; narrowed in F3; done 16 Dec 2026, the forecast follow-up)*
- ~~`docs/FORECAST.md` 8.2 puts under each day's name the weather (`weatherSummary()`), the bookings pace chip, a dot for a Local info entry, Closed and the holiday's name. F2 showed the day, the date and Started (or Today); F3 adds the holiday's name and Closed. The weather, the pace chip and the Local info dot are left: the data is in Pepper's run (`inputs.days[day]` and each day's `bookings`), so it is a small page step, but the header must stay readable at 1015 px.~~ — done 16 Dec 2026: each day's head on the Week grid shows the weather (icon and high, from Local info), a Local info mark (a triangle for a warning, a filled dot for worth knowing, a ring for the rest) and the bookings pace chip, with a legend, in `admin/src/components/forecast/dayHead.jsx`; the day detail shows Local info now beside what Pepper read. What is left is item 324.

**212. The forecast on the calendar: past days and weekly figures** *(left out of F2, 16 Dec 2026; narrowed 16 Dec 2026, the forecast follow-up)*
- ~~The Local info calendar shows the manager's figure on days to come only. A past day's "Yours against actual" line in the day window (design 2.2) is not built, and a weekly figure has no day, so a venue forecasting weekly shows nothing on the calendar. Pepper's daily figures on those days were planned (design 2.1) but F3 did not build them: outstanding 215.~~ — done 16 Dec 2026: a past day shows Yours and Pepper at the day's start against the actual, with the Accuracy tab's off words, and a Weekly venue's week shows as a block in the day window (`calendarForecasts()`, `CellSales`, `DaySales`).
- ~~With Every venue a day to come adds up the venues that have a figure for it; a venue with none is left out silently, not marked.~~ — done 16 Dec 2026: the venues with no figure are marked "+" on the cell and listed in the day window (`forecast_missing`).
- Left: the calendar knows a venue is closed only from Pepper's run for the week (each day's `closed`). Beyond the weeks Pepper has figures for, a closed day to come never says Closed, and with no figure of the manager's it is counted among the venues with none ("+"). A group's accuracy across venues is 232's.

**213. The forecast's registry file** *(left out of F2, 16 Dec 2026)*
- `docs/FORECAST.md` 4.5 mentions `shared/registry/forecast.js`. Nothing links to a forecast record yet (no Pepper tool, no Today card, no report subject), so F2 makes none; add it with the first of those (F3's Pepper tools, outstanding 201 or 202).

**214. Forecast page: limits from F2** *(16 Dec 2026)*
- The draft lives in the browser tab (a module-level map): a reload or a closed tab loses figures not saved, with no prompt (the leave prompt covers moving week or venue on the page only).
- The week and venue in the address are taken out once read (`useDeepLink()`), so a reload opens this week at the remembered venue, as Rota does.
- On the grid a day's Actual reads Waiting with the reason in a title, which a touch screen can't show; the day's detail (tap the day's name) and the Local info calendar's day window have the reason.
- The tab switch and Total / By channel use the rota's `Segmented` (44 px high), under the 48 px touch rule; changing the shared part is a rota-area step.
- Delivery apps are final when the day has a counted delivery entry, when its Cash Recon day is submitted (beyond the design's rule) or after 7 days; a venue that types delivery income weekly into one day shows the other days as final 0s once a week has passed.

**215. Pepper's figures on the calendar's days to come** *(left out of F3, 16 Dec 2026; done 16 Dec 2026, the forecast follow-up)*
- ~~`docs/FORECAST.md` 2.1 shows on a day to come the manager's figure where entered, else Pepper's. `calendarForecasts()` in `api/src/services/salesForecastSvc.js` reads `sales_forecasts` only, so the calendar shows nothing on a day the manager has no figure for, and nothing at all for a venue forecasting weekly. Adding Pepper means reading the latest run of each week the range covers (`latestRun()`, or `pepperAsOf()` at now) and summing each day's channels the person may see, as `pepperView()` does; `<CellSales>` would need to say whose figure it is.~~ — done 16 Dec 2026: `calendarForecasts()` reads each venue's Pepper for the days to come through `pepperAsOfMany()` (the run standing now) and shows each day's figure at the channels the person sees (`pepperDayFigure()`); the day says whose (`forecast_whose`: yours, pepper or mixed), the cell marks Pepper's with its sparkle, and a Weekly venue shows Pepper's days.

**216. The day detail: last year's day's weather and events** *(left out of F3, 16 Dec 2026)*
- `docs/FORECAST.md` 8.2 shows in a day's detail last year's matched day "with its weather and events". The detail (`admin/src/components/forecast/PepperDay.jsx`) shows the matched day, why it was matched and its sales, not its weather or Local info entries. Local info keeps weather 400 days (`KEEP_DAYS`), so the run would have to read them for `m` (and copy them into `inputs`, so the explanation never changes) before the page can show them; they are also what the model is given in F5 (5.9), so this may fit best there.

**217. Pepper's proposal: limits from F3** *(16 Dec 2026)*
- Someone who doesn't see every channel gets the steps' labels without pounds and no words on the base step, whose words quote the whole day's takings ("recent Mondays £766; last year £619"). Words for them in shares or without figures ("recent Mondays, moved for the season, and last year") are not written.
- Take Pepper's figures by channel writes the channels the page shows. A channel Pepper split into from the last 4 weeks' sales that the venue no longer has (a Loyverse link taken off) is left out of the draft, while Take as a total includes it.
- Confirm ordinary shows on the days in the latest run's `inputs.screened`; a day the screen would call possibly unusual only since that run shows the button after the next run. Marks keep no history: a new mark replaces the old one, and who took a mark off is not kept.
- The nightly run reads each venue's 830 days of sales (`salesByChannel()`, one venue 0.79 s in the F1 timing run) and six weeks by half hour where the venue forecasts per part of the day, one venue after another in one process's sweep. Its time at many venues is not measured; a group of 30 venues would take tens of seconds every morning in the first sweep after 06:00.
- `pepperAsOf()` is read by the Accuracy tab and the bias step from F4. The runs before the latest are kept but not listed anywhere on the page.

**231. Accuracy by part of the day** *(left out of F4, 16 Dec 2026)*
- `docs/FORECAST.md` 3.4 compares a figure entered per part of the day against the actual in those hours as well as the day's total. `readAccuracy()` in `api/src/services/salesForecastSvc.js` adds a part week's parts up to the day and compares days only. Parts need `salesByChannel(..., { by: 'slot' })` for the period and `groupSales(..., { by: 'part', parts })` with the parts each week used (archived ones too), and Pepper's `parts` from each run; the tab would need a By part card. The close count stays on venue totals by day, as designed.

**232. Accuracy: what the tab does not show yet** *(16 Dec 2026, F4)*
- Weekly figures are compared by week only: they are in Yours and the head to head and in By week, never in the days missed most or By weekday (a weekly figure has no day). A list of the weeks missed most is not built.
- `readAccuracy()` reads a fresh `salesByChannel()` over up to 12 weeks, and each run's days through `pepperAsOf()` (one LATERAL query per call) on every open of the tab and every change of weeks. Not timed at a venue with years of runs; a cache, or a stored roll-up of Pepper's figure at each day start, could come later if it is slow.
- The bias step is measured over the whole day (all channels), as the base is. A channel Pepper keeps getting wrong while the total is right (online up, till down) is not corrected by channel.
- The tab is for one venue. A group's accuracy across venues (the Local info calendar's "every venue" view, or a report subject) is not built; the report decisions in `api/src/reports/catalogue/forecast.js` keep the runs out.
- Someone who sees only some channels sees Yours only where figures were typed by channel; totals typed by someone who sees every channel count as not entered for them, and the words do not say why.

**233. Pepper's notes and review against the real model** *(F5, 16 Dec 2026)*
- Built and tested only against the stand-in model (`api/test/support/fake-claude.mjs`, and a stand-in for the browser check): there was no AI key, and every real call costs money. Neither prompt in `api/src/services/forecastNotesSvc.js` (`NOTES_SYSTEM`, `REVIEW_SYSTEM`) has been answered by the real model.
- To check the notes: `cd api && node scripts/forecast-notes-check.js --tenant <slug> --venue <name> [--week YYYY-MM-DD]` on a group with a year of sales (Test data > Generate past till sales) and a Local info event in the week. One real call, counted to the group; it keeps the notes and remakes the week's figures as Ask Pepper does. Read whether adjustments are only for real causes, the left-out whys, the summary's length and the learning line. There is no script for the review: press Ask Pepper about my forecast on the page with a figure 20% over Pepper's.

**234. Pepper's words: limits from F5** *(16 Dec 2026)*
- The adjustments the rules refused are kept (`left_out`, each with why) and in the week's answer, but the page doesn't show them; only the Docs and the tests read them.
- The notes and review routes check Forecast Use and `pepperOn()` (the key and Pepper > Settings), not the `ai_assistant` module; the weekly job checks the module too.
- The review always calls the model, even when `compareForecasts()` lists no day (the answer is then the overall line). Answering without a call when nothing is listed would save calls.
- The weekly notes are claimed only on the venue's Thursday, after the numbers ran that day. A Thursday the job never reached (the API down all day, or the numbers failing) leaves next week without notes until someone taps Ask Pepper; there is no catch-up on Friday.
- Notes and reviews are kept for good, one row per Ask; nothing prunes them.
- The model is given last year's matched day and its sales, not its weather or Local info entries (216 is still open).
- `set_sales_forecast` takes one figure per weekday for one channel or part per call; a week by channel is a call per channel. No tool writes notes or asks for a review: the chat model reviews from `sales_forecast`'s `talk_about`.
- Someone who doesn't see every channel never gets the weekly notes (D5): they see when they were written, and can still ask for a review of their own channels.


**235. The review card on a week past the window points to a button that isn't there** *(wave 3 fix round, 16 Dec 2026; done 16 Dec 2026, the forecast follow-up)*
- ~~On a week more than 8 weeks ahead, Pepper has no figures and the page offers no Make Pepper's figures (`proposal.can_propose` is false), yet **Pepper on your forecast** says "Pepper needs its own figures for this week first: Make Pepper's figures above" (`PepperReview` in `admin/src/components/forecast/PepperNotes.jsx`). Seen in the fix round's browser check (`w3fix-notes-window-1280.png`); the notes card above it already says notes are written only for this week and the next 8. Left as found: the words should say Pepper makes figures for this week and the next 8 weeks only.~~ — done 16 Dec 2026: the review card, the Pepper row and Ask Pepper say why the week has no figures of Pepper's from the week's answer (`missingWords()` in `admin/src/components/forecast/dayHead.jsx`; the proposal's `nightly`, `offered_from`, `nightly_from`, `past` and `weeks_ahead`): made overnight, made from a date, past the window, or a past week; the button's words only for Use. The routes and the take tool say the same (`windowWords()`).

**320. The weather's icons and words are copied into the Forecast page** *(the forecast follow-up, 16 Dec 2026)*
- `WEATHER_ICON` and `weatherWords()` in `admin/src/components/forecast/dayHead.jsx` are copies of the Local info page's `WEATHER_SEV` and `weatherWords()` (`admin/src/pages/LocalInfo.jsx`), which are private to that page. A change to one is not in the other. The fix is a Local info step: export them from `admin/src/components/localInfo/shared.jsx` (already public in `areas.json`) and import them in `dayHead.jsx`.

**321. Pepper's figure for a past day differs between the Week grid and the calendar** *(the forecast follow-up, 16 Dec 2026)*
- The Week grid's Pepper row is the latest run; the Local info calendar's past days and the Accuracy tab are Pepper at the day's start (`pepperAsOf()`). A run made during a day (Make Pepper's figures, or the nightly run after a change) changes the first and not the others. Chosen on purpose and said in Help; the alternative is the grid reading Pepper at each past day's start too (one `pepperAsOfMany()` call for the week's past days).

**322. Local info entry names reach people without Local info View** *(the forecast follow-up, 16 Dec 2026)*
- The week's answer drops `inputs.events` without Local info View, but Pepper's other words still name entries: the judgement step's words name the entry ("+15% (Christmas market (Local info))") for everyone who sees the step, and the weekly notes go to everyone who sees every channel whatever their Local info level. Pepper's review is asked with the asker's Local info level (`reviewWeek()` takes `seesLocalInfo`, from the review fixes), but the stored review is read by anyone who sees its channels (`seen`), so one asked by someone with Local info View can name an entry to someone without it. The weather stays for everyone (the weather step names it anyway). Closing this means words without the entry's name in `pepperView()` and `notesView()` for someone without Local info View; `forecast-pepper.test.mjs` asserts today's words.

**323. Take Pepper's figures at part level needs parts Pepper knew** *(the forecast follow-up, 16 Dec 2026)*
- `proposalInput()` keys a run's day parts only when the venue has active parts when the run is made. A venue that adds parts after the week's run has no parts in it: Take at part level then refuses (it says to make Pepper's figures again, or to add parts on Settings where there are none). The run is made again overnight for this week and next; a week further ahead needs Make Pepper's figures. Splitting a part-less run by the parts' share of the last weeks' sales (the other way the design allowed) is not built.

**324. The Week grid's day heads: what is left of 219** *(the forecast follow-up, 16 Dec 2026)*
- The head's weather is Local info's latest capture for the day (a forecast before it, what was recorded after), while the day detail also shows the weather Pepper read when it made its figures. They can differ; the detail labels both ("Local info now" and "When Pepper made its figures"), the head does not.
- The weather and the Local info mark need Local info View (they are read through Local info's own route); without it the head shows the pace chip only, and the legend leaves the rest out. The pace chip shows on today and days to come only, and not on a day where few covers are usually booked.
- At narrow widths the calendar's cell drops Pepper's sparkle (the day window still says whose figure it is).
