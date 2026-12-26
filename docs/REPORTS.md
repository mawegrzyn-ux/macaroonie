# Report builder: plan

**Status: the plan, with phases 0 to 3 built: the engine, the catalogue for till sales, online orders and bookings and a viewer (migration 243), then the builder, then drill-downs on the page (down a level, and the rows behind a figure), then charts and the print page (migration 244), then opening the record itself from a row, then test till sales on the Test data page (migration 245), then the smart builder: Pepper builds a report from a request or a photo or PDF, with its list of real requests and the script that checks them against the live model, then Pepper's report tools in the chat and the staff connector, reports said as plans with the catalogue's own paths (`POST /api/reports/plan`), and the report pages telling Pepper which report is open (all 13 Nov 2026). Phase 3 went in four parts: 3a (14 Nov 2026) adds the kitchen, self-order kiosks, loyalty, purchasing, and food safety and H&S to the catalogue (61 subjects) with 22 more starter reports (50 in all); 3b (the same day) adds Cash Recon, staff and the rota, each venue's H&S day and orders sent late, worked out for each run (migration 247: 88 subjects, 69 starters); 3c (the same day) puts figures from other subjects beside a report's own (sales against labour, the weather and bookings: 89 subjects, 72 starters); 3d (the same day) adds the rest in three parts (what was left of till sales, online orders and bookings, with Store tech; menus, menu screens, the website and reviews, and local info; Pepper's use and the group: 132 subjects, 88 starters, every table decided but `report_runs`), then the end-of-phase checks (the same day, section 20). Phase 4 comes next.** Written 12 Nov 2026 against the schema at migration 241. The eight decisions in section 22 were answered on 12 Nov 2026: every recommended answer was accepted. What is built, how it differs from this plan and what comes next are in `CLAUDE.md` (Outstanding item 41) and the admin's Docs page (Reports (report builder)); the rest of this file is the plan as written.

The ask (12 Nov 2026): "i need AI and traditional report builder. All data from all modules available to the tool. tradiotional interface with automatic data linked accross tables (relations), ability to build reports with drilldowns, smart builder where user enter in prompt report reqs. Ability to configure report template. Basic charts, printing templates. etc. Scheduling and manual. Export of report as API, CSV, other formats. full pepper toolkit"

Contents

1. [Summary](#1-summary)
2. [What was asked, and where it is covered](#2-what-was-asked-and-where-it-is-covered)
3. [What is there today](#3-what-is-there-today)
4. [The shape: one engine, two builders](#4-the-shape-one-engine-two-builders)
5. [The data catalogue](#5-the-data-catalogue)
6. [The report definition](#6-the-report-definition)
7. [The query engine](#7-the-query-engine)
8. [Drill-downs](#8-drill-downs)
9. [The traditional builder](#9-the-traditional-builder)
10. [The smart builder (AI)](#10-the-smart-builder-ai)
11. [Templates](#11-templates)
12. [Charts](#12-charts)
13. [Printing and PDF](#13-printing-and-pdf)
14. [Running: by hand and on a schedule](#14-running-by-hand-and-on-a-schedule)
15. [Export and the report API](#15-export-and-the-report-api)
16. [Pepper toolkit](#16-pepper-toolkit)
17. [Access, privacy and safety](#17-access-privacy-and-safety)
18. [New tables, routes and files](#18-new-tables-routes-and-files)
19. [Tests](#19-tests)
20. [Phases](#20-phases)
21. [Risks](#21-risks)
22. [Decisions needed](#22-decisions-needed)
- [Appendix A: every table and what happens to it](#appendix-a-every-table-and-what-happens-to-it)
- [Appendix B: starter reports](#appendix-b-starter-reports)

---

## 1. Summary

- **One engine, two ways in.** The traditional builder and the AI builder both produce the same thing: a report definition (a small JSON document). The server checks it and turns it into SQL. Nobody, person or model, ever writes SQL. That is what makes the AI builder safe, and it means a report Pepper made can be opened and changed by hand.
- **A data catalogue sits between reports and the database.** People pick from named subjects (Sales lines, Bookings, Purchase orders) and named fields, not from 226 tables. The catalogue knows how subjects link to each other, so picking a field from a linked subject just works. A test fails when a table has no catalogue decision, so "all data from all modules" stays true as the schema grows.
- **Figures that have rules in code are not worked out again in SQL.** Rota pay and tips, cash variance, H&S status and the till's day figures each have one implementation today. Reports read stored results of those same functions.
- **Reports run as the person looking at them.** Each subject belongs to a permission module; fields can need a further permission (supplier prices, pay, tips, guest contact details). Row-level security stays on for every query.
- **Biggest pieces of work**: the catalogue (curating about 140 subjects from 226 tables), the query engine (joins that can't double-count), and the builder screen. The AI builder is small once those exist.
- **Phases 0 to 6**, each shippable. Phase 1 gives a working builder for till sales, online orders and bookings with tables, charts, drill-downs, CSV and Excel. See [Phases](#20-phases).
- **Eight decisions are needed from you** before building. See [Decisions needed](#22-decisions-needed).

## 2. What was asked, and where it is covered

| Asked for | Where | Phase |
|---|---|---|
| AI and traditional report builder | Sections 9 and 10, on one engine (section 4) | 1 and 2 |
| All data from all modules | The catalogue (section 5), the inventory (Appendix A) | 1 for the core, 3 for the rest |
| Data linked across tables automatically | Relations in the catalogue (5.3), the engine's joins (7.1) | 1 |
| Drill-downs | Section 8 | 1 |
| Smart builder from a prompt | Section 10 | 2 |
| Configure report templates | Section 11 (starting-point templates and layout templates) | 1 and 4 |
| Basic charts | Section 12 | 1 |
| Printing templates | Sections 11 and 13 | 4 |
| Scheduled and manual runs | Section 14 | 1 (manual), 4 (scheduled) |
| Export as API, CSV, other formats | Section 15 | 1 (CSV, Excel), 4 (PDF), 5 (API) |
| Full Pepper toolkit | Section 16 | 2, growing with each phase |

## 3. What is there today

Counted from a database migrated to 241.

| Fact | Number |
|---|---|
| Tables | 226 |
| Tables with a tenant | 215 (the other 11: the table of groups itself, nine platform-wide tables and one child table) |
| Tables with a venue | 110 |
| Declared links between tables (foreign keys) | 541 |
| Links that are not declared (an id column with no foreign key) | 35 |
| Columns | 2,759 |
| JSON columns | 117 |
| Date-and-time columns | 446, plus 32 date columns |
| Permission modules | 44, in 18 groups |

Things the plan has to work with:

- **The most important link in sales reporting is not declared.** A till line points at its dish by `pos_check_lines.item_id` with no foreign key, and so does an online order line (`order_items.menu_item_id`). This is on purpose: saving a menu deletes and re-inserts its dishes. Only 5 foreign keys point at `menu_items`. The catalogue has to carry these links itself, and cope with a dish that is no longer on the menu (the line keeps its own copy of the name).
- **Money is stored three ways.** Whole pence in columns named `*_pence` (orders, loyalty, menus: 39 columns in 17 tables). Whole pence in plain integer columns (the till: `pos_checks.total`, `pos_check_lines.net`, `pos_payments.amount` and 15 more, in 5 tables). Pounds with decimals (cash reconciliation, rota, purchasing, deposits: 32 columns in 21 tables).
- **Dates are stored several ways.** The till has trading days (`pos_days.business_date`). Online orders have `service_date`. Bookings have a moment in time (`starts_at`) that has to be turned into the venue's local day. Cash reconciliation, the rota and food safety each have their own date column. Each venue has its own time zone.
- **Some figures have their rules in code, in one place each.** `computeRotaWeek()` (hours, pay, tips), `reconCalc()` and the `/week` route (cash variance), `dayFigures()` (the till's day), `computeHsStatus()` (checks expected, done, unresolved), `onlineTransactions()` (online sales and their tenders). CLAUDE.md's Common mistakes section is full of bugs caused by a second copy of one of these.
- **The till is event sourced.** `pos_events` is the record; `pos_checks`, `pos_check_lines` and `pos_payments` are kept up to date from it. Report figures come from those three, never from replaying events. The events are offered only as an activity list (who did what, on which till, and who approved it), read a trading day at a time, without their contents.
- **Fixed reports already exist**: Till reports (days, checks, X and Z), the kitchen report, the online orders report and transactions, kiosk analytics, the cash reconciliation week grid, rota pay and tips, the loyalty members CSV. Each has its own route and its own screen.
- **Pieces to build on**: `xlsx` is already a dependency of the API. `sendEmail()` takes attachments. BullMQ runs seven queues, and local info has a claim-and-lease pattern for scheduled work. `askForJson()` gives structured answers from Pepper with the usage checks built in. Pepper's tool registry has sections, permissions per section and confirm cards. Dashboards have a widget catalogue. Brand & theme gives colours and fonts.
- **Pieces that are missing**: the admin has no chart library. The only PDF writer is `pdfDoc.js` (151 lines, Helvetica only, used for purchase orders). There is no way to keep a private file: `storageSvc` on the local driver puts files under `/uploads`, which anyone with the address can read. No server-side headless browser.
- **Limits to respect**: the API runs as a PM2 cluster on one Lightsail machine with Postgres and Redis beside it, each API process restarted at 512 MB and holding up to 20 database connections. The admin's main bundle is 5.18 MB against a 6 MiB limit that fails the deploy when crossed.

## 4. The shape: one engine, two builders

```
 Traditional builder            Smart builder (Pepper)         Pepper tools / MCP
 (pick fields, drag, set)       (describe it in words)         (run, build, schedule)
          \                            |                              /
           \                           v                             /
            +----------------> Report definition (JSON) <-----------+
                                       |
                              checked by one function
                              (shared/reports/spec.js)
                                       |
                                       v
        Catalogue  ------------>  Query engine  ---------->  Postgres
        (subjects, fields,        (definition to SQL,        (as the person's tenant,
         links, measures,          joins that can't           read only, time limit,
         who may see what)         double-count)              row-level security on)
                                       |
                                       v
                                    Result
              +-----------+-----------+-----------+-----------+
              |           |           |           |           |
           On screen    Print      CSV, Excel,  Scheduled   Report API,
           (table,      and PDF    JSON         email       dashboards
            chart,
            drill)
```

Rules that follow from this shape:

1. **The definition is the only way in.** Every screen, tool and schedule goes through `normaliseReport()`, the same function on the server, in the admin and for Pepper's answers. This is the pattern `normaliseDesign()` (kiosks) and `normaliseTillLayout()` (till layouts) already follow.
2. **Names in SQL come only from the catalogue.** Table and column names are never taken from a request. Values are always parameters.
3. **One renderer per output.** Tables, charts and pages are drawn by shared code used on screen, on paper and in emails. The codebase's most repeated bug is two renderers drifting apart (the page builder canvas against the live site).

## 5. The data catalogue

### 5.1 Why not show the tables

- 117 JSON columns, 35 undeclared links and three ways of storing money would land on the person building a report.
- Secrets sit in ordinary columns (sealed keys, token hashes, PIN hashes, manage links).
- Figures such as pay, tips and variance are not in any column.
- A model given 2,759 column names guesses. Given 30 well-named fields with descriptions, it picks.

### 5.2 What the catalogue holds

Code, not database rows: one file per area in `api/src/reports/catalogue/`, reviewed and tested like the rest. A sketch of one subject:

```js
// api/src/reports/catalogue/till.js
export const salesLines = subject({
  key: 'till.lines',
  label: 'Sales lines (till)',
  about: 'One row for each dish on a till check. Use it for what sold, to whom, when and for how much.',
  words: 'sales items dishes sold product mix pmix',
  module: 'pos_reports',                 // who may see it at all
  from: 'pos_check_lines',
  key_column: 'id',
  venue: 'venue_id',
  date: { via: 'day', column: 'business_date', kind: 'local_date' },   // the trading day
  open: null,                            // lines open their check
  fields: {
    name:     text('name', 'Dish (as sold)'),
    qty:      number('qty', 'Quantity', { sum: true }),
    gross:    money('gross', 'Gross', { unit: 'pence' }),
    discount: money('discount', 'Discount', { unit: 'pence' }),
    net:      money('net', 'Net sales', { unit: 'pence' }),
    vat:      money('vat', 'VAT', { unit: 'pence' }),
    vat_rate: percent('vat_rate', 'VAT rate'),
    status:   choice('status', 'Status', { new: 'Not sent', sent: 'Sent', voided: 'Voided' }),
    seat:     number('seat', 'Seat'),
    sent_at:  moment('sent_at', 'Sent to the kitchen'),
    void_reason: text('void_reason', 'Void reason'),
  },
  measures: {
    net_sales: sum('net', { where: "status <> 'voided'", label: 'Net sales' }),
    items_sold: sum('qty', { where: "status <> 'voided'", label: 'Items sold' }),
    voided_value: sum('gross', { where: "status = 'voided'", label: 'Voided value' }),
  },
  links: {
    check:   one('till.checks', 'check_id'),                         // declared
    day:     one('till.days', 'day_id', { soft: true }),             // no foreign key
    dish:    one('menu.dishes', 'item_id', { soft: true, missing: 'No longer on the menu' }),
    section: one('menu.sections', 'section_id', { soft: true }),
    stream:  one('till.streams', 'revenue_stream_id', { soft: true }),
    course:  one('till.courses', 'course_id', { soft: true }),
    added_by:  one('staff.people', 'added_by', { label: 'Added by' }),
    voided_by: one('staff.people', 'voided_by', { label: 'Voided by' }),
  },
})
```

The parts:

| Part | What it is |
|---|---|
| Subject | A kind of row a report can be about: a sales line, a booking, a purchase order line, a fridge reading. Has a label, a plain description, search words, the module that owns it, its venue column and its report date. |
| Field | A named value with a type (text, number, money, percent, date, moment, time, duration, yes/no, choice). Carries how to show it, whether it can be summed, and flags: personal data, or needs a further permission. |
| Measure | A named total with its rule written once: Net sales, Covers, Hours worked. Reports use measures so that "net sales" means the same thing everywhere. |
| Link | How one subject reaches another. `one` is a lookup (a line has one check); `many` is the reverse (a check has many lines). |
| Shared dimension | A subject that many others link to, so different subjects can be laid side by side: Venue, Calendar, Staff, Dish, Section, Customer, Supplier, Order type, Revenue stream. |
| Hierarchy | An order to drill through: Year, Quarter, Month, Week, Day, Hour. Menu, Section, Dish. Supplier, Product. |

### 5.3 Automatic links

This is the "data linked across tables" part of the ask.

- **A generator reads the database.** `node api/scripts/report-catalogue.js` reads `information_schema` and writes a draft: every table, column, type and the 541 foreign keys as links. People then curate: names, descriptions, what to leave out.
- **Undeclared links are written by hand, once.** The 35 id columns with no foreign key (`pos_check_lines.item_id`, `pos_checks.server_id`, `order_items.menu_item_id`, `pos_payments.staff_id` and the rest) get a `soft: true` link. A test lists every `*_id` uuid column that has neither a foreign key nor a catalogue link, so a new one cannot be missed.
- **The builder offers what can be reached.** From Sales lines the field list shows the line's own fields, then "Check", "Dish", "Section", "Venue", "Trading day", "Added by" and so on, each opening to its own fields. Picking `Venue: Name` adds the two hops (line to check to venue) without the person seeing a join.
- **Two ways to the same place are named, not guessed.** A line links to Staff twice (added by, voided by). Each link has its own label, and the definition stores which was picked.
- **Links can need care a foreign key would not show.** Whoever took a till order is a staff member or, for a kiosk order, the kiosk itself. The catalogue's "Taken by" link looks in both, as Till reports do; a plain join to staff would show every kiosk sale as unknown.
- **Hubs.** 114 foreign keys point at `venues` and 10 at `cash_staff` (plus the till's undeclared staff ids). These, with the calendar, are what let sales, labour, bookings and purchasing sit in one report.

### 5.4 Figures with their rules in code

Rota pay cannot be a SQL sum: it depends on shift rates, pay basis, overrides, adjustments, carried amounts and tip pots, all in `computeRotaWeek()`. Writing that again in SQL would be a second copy of the rule.

Instead these become **stored results**: small tables written by the existing functions, read by reports like any other subject.

| Stored result | One row per | Written by | Refreshed |
|---|---|---|---|
| `rpt_rota_staff_week` | venue, week, person | `computeRotaWeek()` | when the week's rota, pay or tips change; nightly check |
| `rpt_rota_staff_day` | venue, day, person | the same run (hours and pay per day) | the same |
| `rpt_cash_day` | venue, day | the cash reconciliation rule, moved to `shared/` first | when the day or the week's wages change |
| `rpt_hs_day` | venue, day, kind of check | `computeHsStatus()` | when a check is logged; nightly for past days |
| `rpt_till_day` | venue, trading day | `dayFigures()`: stored on `pos_days.figures` at the Z, worked out live for the open day | at the Z |

Each row carries when it was worked out. A report that reads one says so ("Pay figures as at 12 Nov 14:02"). When a report asks for a period whose stored result is stale, the engine refreshes it first if that is a handful of weeks, and otherwise runs with what it has and says which periods are being brought up to date.

One piece of groundwork comes out of this: **the cash variance rule lives in the admin today** (`reconCalc()` in `CashRecon.jsx`), mirrored by hand in the `/week` route. It moves to `shared/` so the server, the screens and reports use one copy.

### 5.5 Money, time and trading days

- **Money.** Each money field says how it is stored (`pence` or `pounds`). The engine turns everything into pounds with two decimals in results. A venue has a currency; a report across venues with different currencies shows a total per currency and no grand total.
- **Report date.** Each subject names the date that reports group it by: the trading day for till subjects, `service_date` for online orders, the venue-local day of `starts_at` for bookings, `report_date` for cash, `work_date` for the rota, the delivery day for purchase orders. "Last week" then means the same seven days in every subject.
- **Moments.** A date-and-time field is shown in its row's venue's time zone, whatever the viewer's.
- **Weeks** run Monday to Sunday, as everywhere else in the app.
- **Calendar.** A generated subject (date, weekday, week, month, quarter, year) that every dated subject links to. Local info hangs off it too, so "sales against the weather" is an ordinary two-subject report.

### 5.6 Every table gets a decision

A test compares the database with the catalogue and fails when a table is in neither the catalogue nor the left-out list. Each left-out entry needs a reason. New columns on a known table are listed as "not offered yet" in the test's output without failing it, so adding a column does not block a deploy, and a count shows how many are waiting.

A first pass over all 226 tables (the full list is Appendix A):

| Kind | Tables | What it means |
|---|---|---|
| Things that happen | 64 | Rows with a date: sales, bookings, checks, deliveries. What reports count and sum. |
| Things to group by | 73 | Names, people, places, categories. |
| Settings | 46 | A few named fields offered (a venue's booking rules), the rest left out. |
| Left out | 43 | Secrets, tokens, layout JSON, internal state, platform tables. |

### 5.7 When the catalogue changes

Saved reports name fields by their catalogue key, so the catalogue is a promise.

- A label or description can change freely. A key cannot: renaming one keeps the old key as an alias.
- A field that is taken away is not dropped from saved reports in silence. The report opens with "This report used Tip pot, which no longer exists", and its schedules pause until someone looks.
- A test loads every starter report against the current catalogue.

## 6. The report definition

A report is a JSON document stored in `reports.spec`. An example: net sales by dish, last week, top 20, as a bar chart, with drill-downs.

```json
{
  "version": 1,
  "subject": "till.lines",
  "params": [
    { "key": "period", "type": "period", "default": { "relative": "last_week" } },
    { "key": "venues", "type": "venues", "default": "all" }
  ],
  "rows": [ { "field": "section.name" }, { "field": "name" } ],
  "columns": [],
  "values": [
    { "measure": "items_sold" },
    { "measure": "net_sales" },
    { "calc": "net_sales / total(net_sales)", "label": "Share of sales", "format": "percent" }
  ],
  "filters": [
    { "field": "date", "op": "in_period", "param": "period" },
    { "field": "venue", "op": "in", "param": "venues" }
  ],
  "sort": [ { "by": "net_sales", "dir": "desc" } ],
  "limit": { "top": 20, "rest_as": "Everything else" },
  "totals": { "grand": true, "subtotals": [ "section.name" ] },
  "compare": { "with": "previous_period" },
  "drill": {
    "down": [ "section.name", "name" ],
    "rows": [ "check.number", "check.opened_at", "name", "qty", "net", "added_by.name" ],
    "open": "check"
  },
  "view": { "kind": "bar", "x": "name", "y": [ "net_sales" ], "table_below": true }
}
```

`date` and `venue` in the filters are the subject's own report date and venue, whichever columns hold them (5.5).

What a definition can say:

| Part | Choices |
|---|---|
| Kind of report | List (one row per record), Summary (grouped, with subtotals), Matrix (rows against columns), Chart, Figures (big numbers), Page (several of these in order, for printing) |
| Fields | From the subject and anything reachable through lookups |
| Values | Measures from the catalogue; sums, averages, counts, smallest, largest of a field; calculations |
| Filters | Is, is not, one of, contains, greater or less, between, empty; grouped with all-of or any-of; "has a related row where" (checks that include a given dish) |
| Period | Today, yesterday, this or last week, month, quarter, year; to date; last N days; a chosen range. Kept relative, so a saved report always means "last week" |
| Parameters | Asked when the report is run: venues, period, any filter marked "ask each time" |
| Compare | Previous period, same period last year: adds a change column |
| Calculations | A small formula language: `+ - * /`, `round`, `if`, `total()`, `running()`, `rank()`, `change()`. Parsed and checked, never passed to the database as text |
| Sort and limit | By any value; top or bottom N with the rest rolled into one row |
| Drill | Which levels to drill through, which columns to show for the underlying rows, what a row opens |
| Look | Table settings, chart type and axes, number formats, the print template |

Two or more subjects in one report (sales and labour by week) are written as a list of blocks that share their grouping. See 7.1.

## 7. The query engine

### 7.1 From definition to SQL

1. **Check.** `normaliseReport()` drops anything it does not know. Then every field is looked up in the catalogue as the person. A column they may not see is left out with a note; a filter or grouping on one stops the run, with its name (section 17).
2. **Plan the joins.** Each field's path of links becomes joins. Only lookups (many-to-one) are joined directly.
3. **Never double-count.** The classic report bug: join checks to lines to payments and every figure is multiplied. The engine's rule:
   - Grouping fields and filters come from the subject and its lookups.
   - A figure from a "many" link (lines per check, payments per check) is added up in its own sub-query first, then joined.
   - Two subjects in one report (sales and hours) are each grouped on their shared dimensions (week, venue) in separate queries, then matched on those. They are never joined row to row.
4. **Tenant and venue.** Every table in the query gets `tenant_id = $1` itself, and the whole query runs inside `withTenant()`, so row-level security is a second lock. Tables with no tenant column (`table_combination_members`) are only reachable through their parent.
5. **Dates.** Periods become ranges in each venue's local time. Grouping by hour, day, week, month and weekday is done after converting to the venue's zone.
6. **Calculations.** Row calculations go in before grouping, summary calculations after (as window functions where needed). Division by nothing gives an empty cell, not an error.

### 7.2 Running safely

| Guard | Setting |
|---|---|
| Read only | The transaction is set read only before the query |
| Time limit | 20 seconds on screen, 120 seconds for exports and schedules |
| Rows | 5,000 shown on screen (totals are still over everything); 250,000 in a CSV; 100,000 in Excel |
| Cost check | The database's own estimate is read first; a query far over the line is refused with "narrow the dates, or schedule it" |
| Its own connections | A small separate pool (4), so a heavy report cannot use up the connections the tills and bookings need |
| Its own process | Exports, PDFs and scheduled runs happen in a worker process, not in the API processes that serve tills and bookings |
| Per group | At most 2 runs at once per restaurant group, the rest wait |
| Cache | A result is kept for a minute, keyed by the definition, its parameters and who is asking |

If volumes grow past what one machine reads comfortably, the next steps in order are: indexes on each subject's venue and report date; nightly roll-up tables for the biggest subjects (sales by day and dish) that the engine uses when a report needs no more detail than they hold; a read replica.

## 8. Drill-downs

Three kinds, all from the same definition.

1. **Down a level.** Tap a row or a bar: the report runs again with that value fixed and the next level as its grouping. Sales by section, tap Mains, sales by dish in Mains, tap Pad Thai, sales of Pad Thai by day. A trail at the top (All, Mains, Pad Thai) steps back up. Levels come from the catalogue's hierarchies or from the definition's own `drill.down`.
2. **To the rows behind a figure.** Tap any number, then "Show the rows": the records that make it up, with the same filters. Net sales on Friday at Ware becomes the list of checks; a check becomes its lines. Each subject has a default set of columns for this.
3. **To the record in the app.** A row can open the thing itself: the check in Till reports, the booking in its drawer, the purchase order on its page. Only offered when the person can open that page.

A report can also name another report as its drill target, passing values across (a group summary that opens a venue's detail report).

Drill-downs work in charts (tap a bar) and tables (tap a row or cell), with 48 px targets, and never depend on hover.

**As built (13 Nov 2026).** All three kinds, with three differences. Levels come only from the definition's own `drill.down` (the catalogue has no hierarchies), and no report names another report to open into. Opening the record (3) works from a list's rows and from the rows listed behind a summary's row, never straight from a summary's row or a chart's bar, which open 1 and 2. The pages a row can open are those that exist today: a check or a trading day in Till reports, an online order on Online orders (your own orders, not GloriaFood's), a booking in the Bookings page's panel, a customer on Customers, a menu, a section or a dish in the menu editor; purchase orders come with their subjects in phase 3. The catalogue's `open` names the page and its module (`openTarget()` decides it for the person asking), a definition can pick something the row belongs to instead (`drill.open`, at most two links), and the record's page opens with a bar back to the report as it was left (its choices, the rows opened up, where it was scrolled to). Files and the print page carry no links.

## 9. The traditional builder

Redrawn on 23 Dec 2026 (Counter step 9): New report starts from a question, the report is set up a line at a time on the left (Show these figures, With a row for each, For these days and venues, Counting) with the result beside it, rare settings are folded with a line that says how they stand, and the Data panel below is put away until asked for. What follows is the plan as it was; Help and Docs say how it is now.

Pages: **Reports** (`/reports`: mine, shared with me, starter reports, scheduled, past runs; reports can be starred and tagged), a report's own page (`/reports/:id`), and the builder (`/reports/:id/edit`). Loaded as their own chunks so the admin's main bundle does not grow.

Starting a report offers three ways: **Describe it** (section 10), **Start from a starter report**, **Build it yourself**.

The builder at tablet width:

```
+--------------------------------------------------------------------------------+
| < Reports   Sales by dish                       [Run] [Save] [Save as] [More]  |
+----------------------+------------------------------------+--------------------+
| DATA                 |  Period: Last week   Venues: All   | SET UP             |
| [search fields     ] |                                    |                    |
|                      |  +------------------------------+  | Rows               |
| Sales lines (till)   |  |        chart or table        |  |  Section           |
|   Dish (as sold)     |  |      (real data, live)       |  |  Dish (as sold)    |
|   Quantity           |  |                              |  | Columns            |
|   Net sales          |  +------------------------------+  |  (none)            |
|   ...                |                                    | Values             |
| > Check              |  Section   Dish        Sold   Net  |  Items sold        |
| > Dish               |  Mains     Pad Thai     212  2,544 |  Net sales         |
| > Section            |  Mains     Green curry  171  2,137 |  Share of sales    |
| > Venue              |  ...                               | Filters            |
| > Trading day        |                                    |  Period, Venues    |
| > Added by           |  20 of 143 rows · 0.4 s · just now | Sort · Top 20      |
| + Add another subject|                                    | Chart · Drill · Look|
+----------------------+------------------------------------+--------------------+
```

- **Data panel.** Search across every field the person may see. The subject's fields first, then each linked subject as a folder. Tap a field to add it, or drag it onto a shelf (pointer and touch sensors, as in the other designers).
- **Shelves.** Rows, Columns, Values, Filters. Each entry opens its own settings: label, format, how to total, sort.
- **Preview.** Real data, capped, re-run after each change with a short pause. Shows rows, time taken and how fresh the data is.
- **Linked data, explained.** Each field from a linked subject has a "How this is linked" line in plain words (Sales line, its check, the check's venue). Where two links exist, a choice.
- **Guard rails in the screen.** A field that would double-count is offered as a count or a total instead. Subjects that cannot sit side by side say which shared dimensions they lack.
- **Explicit Save**, Save as, a leave guard, and View-only for people who can run but not build. No autosave.
- **Phone**: a viewer at `/mobile/reports` (run, change the period and venues, drill, share). Building stays on a tablet or desktop.

## 10. The smart builder (AI)

The person types what they need. Pepper answers with a working report, not with advice.

**What the person sees**

1. A box: "Describe the report you need", with examples ("Net sales by dish for last month at Ware, top 20", "Labour cost as a share of sales by week this quarter, per venue", "Fridge checks missed by day last month"). A file can be attached: a photo or PDF of a report they already use, to be rebuilt.
2. Pepper's answer: the report itself with real data; **What this shows** in one sentence; **What I assumed** (net of discounts, voids left out, last month is October); **What I couldn't do** (profit margin: Macaroonie holds no recipe costs); and up to three questions with choices when the request could mean two things.
3. Three buttons: **Save it**, **Change it** (a box for "add quantity", "only weekends", "split by venue"), **Open in the builder**.

**What happens underneath**

1. **Find the relevant slice of the catalogue.** A word index over subjects, fields and their descriptions (the way `helpIndex.js` indexes the Help page), limited to what the person may see. The best 6 to 10 subjects go to the model with their fields, measures and links, each field under a short reference (F1, F2).
2. **One structured call.** `askForJson()` with the report definition as its schema, on the main model. The model answers with references, never names: the server maps them back, and an unknown reference is dropped. This is the pattern invoice reading and the menu search already use.
3. **Names of real things are resolved by the server.** "Ware", "Pad Thai", "Bidfood" in the request come back as text; the server finds the venue, dish or supplier with `pickByName()` and asks when two fit.
4. **Check, compile, try.** The definition goes through the same checks as one built by hand, then runs with a small limit. If it fails, one more call with the error.
5. **Say what was built in words.** The server writes the one-sentence description from the definition itself, so it always matches what will run.

**Rules**

- The model sees the catalogue (names and descriptions), never rows, unless the person asks for a written summary of a result (a later phase; personal data is left out of what it reads).
- It cannot save, schedule, share or send. Those are buttons or Pepper's confirm cards.
- It counts towards the group's monthly allowance and the person's daily share, like every other Pepper call.
- Routes sit under `/api/ai/` for the five-minute proxy timeout.

**Checking it works**: tests against a stand-in Claude for the plumbing, plus a list of about 60 real requests with what a right answer must contain, run by hand against the live model before each release of this part.

## 11. Templates

"Template" can mean two things. Both are in the plan.

**Starter reports** (what to report on)

- A library of ready-made reports per area: about 65 to begin with (Appendix B). They live in code, so they improve with releases.
- "Use this" copies one into the group's own reports, where it can be changed freely.
- A group can mark its own report as a starter for its team. Platform admins can publish one to every group.
- Each starter report has a test that its totals equal the existing screen's figures for the same test data (section 19).

**Layout templates** (how a report looks on paper, in a PDF, in an email)

Settings, not a free canvas, in the first version:

| Part | Settings |
|---|---|
| Page | A4 or Letter, upright or wide, margins |
| Header | Logo, group name, venue, report title, period, when it was run and by whom |
| Footer | Page N of M, a line of the group's own words |
| Style | Colours and fonts from Brand & theme (the `kitFromBrand()` route the designers use), table density, striped rows, how negatives show |
| Front page | Optional: title, period, a paragraph |
| Blocks | For a Page report: the order of its figures, charts, tables, text and page breaks |
| Email | Subject and message with merge fields (report name, period, venue), and whether the report goes in the message, as an attachment, or both |

A group has one default layout and can add more (Board pack, Accountant, Kitchen noticeboard). A report picks one. The layout editor previews with the report's real data.

A drag-and-drop page designer like the menu print designer is possible later on the same block renderer. It is not in the first version: layouts by settings cover headers, footers, branding and block order, which is what printing a report needs.

## 12. Charts

The admin has no chart library. The plan is **one small chart renderer of our own in `shared/`**: data and options in, SVG out. The same function draws on screen, on the print page, in the PDF and (as a picture) in emails, so a chart cannot look different on paper.

| Chart | Notes |
|---|---|
| Bar | Upright or sideways, grouped or stacked |
| Line and area | Several series, gaps for missing days |
| Bar with a line | Sales as bars, labour share as a line, a second scale |
| Pie and ring | Up to 8 slices, the rest as "Everything else" |
| Figures | Big numbers with the change against the comparison and a small trend line |
| Heat table | A table shaded by value: hours down, weekdays across |

On screen: tap for the values, tap to drill, tap the legend to hide a series. Every chart has its table one tap away. Colours come from the brand with a fallback set that stays readable for colour-blind people. `print-color-adjust: exact` on everything coloured, as the menu print pages do.

The alternative, a library such as Recharts in the admin, would still need a second renderer on the server for PDFs and emails, which is the two-renderers problem again, and would add to a bundle that is 1.1 MB from its limit.

**As built (13 Nov 2026): `shared/reports/chart.js`.** A result in, an SVG string out, with where each mark sits; the viewer, the builder's preview and the print page all draw with it. Three things differ from the table above, each on purpose:

- **Pie and ring became "Parts of a whole"**: one bar cut into up to six parts, each with its share written on it. With more parts it is drawn as sideways bars in the report's own order, each with its share; with any part below zero, as bars without shares. A value that doesn't add up (an average, a rate) is refused with the reason. A cut bar is read more exactly than a pie's angles, and it can't be drawn for something that doesn't add up. A pie can still be added as another drawing of the same model if it is wanted.
- **Bars with a line never get a second scale.** When the bars and the line are different kinds of figure (pounds and a percentage) each gets a plot of its own, one above the other, sharing the rows. Two scales on one plot can be made to say anything by choosing where each starts.
- **An area chart of different values is drawn as lines** until the report says to stack them (and they add up): stacked areas of things that aren't parts of one whole read as a total that doesn't exist.

Also: eight series at most (a ninth is added into "Everything else" when the value adds up, else only the eight largest are drawn and a note says so); a scale always starts at zero; one series takes the brand's main colour when it stands out on white; words are never in a series colour. A chart that can't be drawn for the report as it stands says why and the table shows instead. There is no chart for a list, or for a result in more than one currency.

## 13. Printing and PDF

- **Print from the browser.** A print page drawn by the shared block renderer with the layout template: page sizes in viewport units, table headings repeated on every page, rows kept whole, page breaks where the definition says. These are the rules the menu print pages already learnt the hard way. A new browser tab cannot send the admin's login, so the page opens through a short-lived signed link, the way a draft menu's print preview does.
- **PDF made by the server** is needed for scheduled emails and the API. Two ways:

| | Headless Chromium in the worker | Our own PDF writer, extended |
|---|---|---|
| Looks like the print page | Exactly: it is the print page | No: a second layout, plainer |
| Brand fonts, logo, charts | Yes | One built-in font; charts drawn again by hand |
| Cost | About 300 MB of memory while a PDF is being made, about 150 MB on disk, system libraries to install | Almost none |
| Risk | Memory on a machine that also runs Postgres | Two layouts to keep in step, for ever |

  **Recommended: Chromium, in the worker process, one PDF at a time, with a time limit**, after measuring memory on the live machine. If the machine cannot spare it, fall back to plain PDFs from the extended writer (tables only) and keep the branded version for browser printing. This is decision 3 in section 22.

**As built (13 Nov 2026): printing from the browser** (`api/src/reports/export/print.js`, `report_print_links`, migration 244). Print in the viewer makes a link that works for 15 minutes and opens it in a new tab; the page runs the report as the person who pressed Print, with what their role could see then, and prints what their screen showed: the period and other choices, the rows opened up, the chart with the series switched off in its legend left off, the table shown or hidden under it. Not as the first bullet has it: there are no layout templates yet (phase 4), so the page has one layout of its own; the page is sized in millimetres with `@page` naming only the way round (upright, or on its side for a wide table), and a table too wide for a page on its side is printed in parts, each starting with the row's name. **PDFs made by the server are still phase 4.**

## 14. Running: by hand and on a schedule

**By hand.** Run on the report's page with its parameters. Anything over a few seconds moves to the background and the page says when it is ready.

**Schedules**

- **When**: daily, chosen weekdays, monthly (a date, or the first Monday), at a time in the venue's own zone. Later: after an event (when the day's Z is done, when a cash day is submitted).
- **What period**: relative (yesterday, last week, month to date).
- **To whom**: team members, and other addresses if allowed (decision 5).
- **How**: email with the report in the message, attached (PDF, Excel, CSV) or both; saved to the report's past runs; posted to a web address (section 15). Emails go out through the email settings of the report's venue, or for a report across venues the first venue with email set up, as loyalty sign-in codes do.
- **Only when**: always, only if there are rows, or only when a figure crosses a line (variance over £20). The last one is how reports become alerts, and a later step can raise a task on Today.
- **Runs as its owner.** A schedule uses the access of the person who made it, checked at every run. If they leave or lose the access, the schedule pauses and an owner is told. People it is sent to see what is in it, whatever their own access: the schedule window says so.
- **Mechanics**: a job each minute claims due schedules (`FOR UPDATE SKIP LOCKED`, a lease, always moving the next run on), the pattern local info captures use. A run missed while the server was down runs once on recovery if it is under six hours late.

**Past runs.** Every run is recorded: who or which schedule, when, parameters, rows, time taken, the files, any error. Files are kept 30 days (7 if they hold personal data), the record 400 days.

**Private files.** Run files must not go under `/uploads`. A private store is added (a folder the web server does not serve, or private S3 objects) and files are only downloaded through a signed-in route.

## 15. Export and the report API

| Format | Notes |
|---|---|
| CSV | UTF-8, cells made safe against spreadsheet formulas (as the online transactions export does), streamed so size is not held in memory |
| Excel | Real numbers and dates with their formats, column widths, one sheet per block, through `xlsx` (which writes values and formats, little styling) |
| PDF | Section 13 |
| JSON | Columns with types, rows, and what was run |
| Print page | The HTML itself |
| Picture | A chart as PNG or SVG |

**A report as an API.** Any saved report can be given a **data link**: an address that returns its current data as JSON or CSV, for Google Sheets, Power BI, Looker Studio or the accountant's own tools.

- A link has a secret key shown once (only its hash is kept), an end date, a rate limit and a count of uses. It can be switched off at any time.
- Its parameters are fixed when it is made (always "last 30 days, all venues"), or named ones can be set by the caller.
- It carries the access of the person who made it, checked on every call. Personal data is left out unless an owner turns it on for that link.
- `GET /api/report-data/:link` with the key in a header, or in the address for tools that can only fetch an address (Sheets). Results page by cursor; an unchanged result answers "not modified".
- **Push**: a schedule can post its result to a web address, signed so the receiver can check it came from us.

Made and managed by owners and admins only. Every call is counted and the last use shown.

Not planned: a general query API, or a SQL endpoint. The catalogue is the contract.

## 16. Pepper toolkit

A new section, `reports`, in Pepper's tool registry, available in the chat and over the staff connector (MCP), with the same permission and confirm-card rules as the rest.

| Tool | What it does | Changes anything |
|---|---|---|
| `list_reports` | Reports the person can open: theirs, shared, starters. Search by words | No |
| `get_report` | What a report shows, in words, with its parameters and schedule | No |
| `run_report` | Runs a saved report with given venues and period. Returns the top rows, the totals and a link to the page | No |
| `ask_data` | Answers a question with numbers ("net sales last week by venue") by building a one-off definition and running it. Says what it counted | No |
| `find_fields` | What data there is on a topic ("what do we hold about tips?") | No |
| `explain_figure` | How a measure is worked out, from the catalogue | No |
| `report_runs` | Past runs and what is scheduled | No |
| `build_report` | Makes a report from a description; the card shows what it will show before it is saved | Yes |
| `change_report` | Changes a saved report ("add a column for covers") | Yes |
| `copy_report`, `delete_report` | Delete asks twice | Yes |
| `schedule_report`, `change_schedule`, `pause_schedule` | The card names who will receive it | Yes |
| `send_report` | Runs now and emails named people | Yes |
| `export_report` | Makes a file and gives its link | No (a run is recorded) |
| `share_report` | Which roles can open it | Yes |
| `add_report_to_dashboard` | Puts a report on a dashboard as a widget | Yes |
| `make_data_link` | Owners and admins; the key is shown once | Yes |

`run_report` and `ask_data` hand a chat a few hundred rows at most; anything bigger comes back as a file link. Both are limited per person per minute.

`ask_data` is the one that changes what Pepper can do day to day. Today Pepper answers a figures question only when someone has written a tool for it. With the catalogue behind it, one tool covers every area: Pepper fills in a small definition (subject, measures, grouping, filters, period), the engine runs it as the person, and the answer comes back with the rule it used.

Also: the builder page tells Pepper what is on screen (`usePepperPage()`), so "why is Tuesday low?" is asked about the open report. The day briefing can include a pinned report's figures.

Built in phase 2 (13 Nov 2026): `find_fields`, `explain_figure`, `list_reports`, `get_report`, `run_report`, `ask_data`, `build_report`, `change_report`, `copy_report`, `delete_report` and `share_report` (which can also offer a report among the starters), with Pepper's runs limited to 20 a minute per person, and the viewer as well as the builder telling Pepper which report is open. Not as above: Pepper says a report as a plan with the catalogue's own paths, checked and run by `POST /api/reports/plan` (no model call), rather than writing a definition; a chat gets 40 rows in a card and 200 at most, and no file link yet (files and links come with the file store in phase 4); deleting asks once, on its card, like Pepper's other deletes. Still to come: `report_runs`, `export_report`, the schedule and send tools (phase 4), `add_report_to_dashboard` and `make_data_link` (phase 5), and a pinned report in the day briefing.

## 17. Access, privacy and safety

**Who can do what.** A new module group, Reports, with one module and three levels (the Use level added in migration 229):

| Level | Can |
|---|---|
| View | Open and run reports shared with their role; change the period and venues; drill; print |
| Use | Build and save their own reports; export; schedule to themselves |
| Manage | Share with roles; schedule to others; layout templates; starter reports for the group |
| Owner or admin as well | Data links; sending to addresses outside the team; personal data in exports to others |

**What data a person sees**

- A subject is offered only to someone with View on the module that owns it. Sales lines need Till reports; pay needs Rota pay.
- A field can need more: supplier prices need Purchasing setup (the rule the purchasing screens follow), pay and tips their own modules, guest contact details Customers, loyalty members' details Loyalty members.
- A shared report runs as the person opening it. Columns they may not see are left out with a note ("2 columns left out: pay"). If a filter depends on one, the report is refused, since the result would give the hidden value away.
- Someone limited to certain venues (`docs/VENUE_ACCESS.md`, 26 Dec 2026) gets only those venues' rows, totals and files: the database enforces it in the run's own transaction (`withReport()`), whatever the report says. Runs and files made with more venues than theirs stay closed to them.

**Personal data**

- Fields are flagged in the catalogue: guest and member names, emails, phones, addresses, staff personal details.
- They are left out of anything Pepper reads back, out of data links, and out of emails to outside addresses, unless an owner turns them on for that report.
- Reports read live data, so a customer anonymised under GDPR disappears from every report at once. Stored run files that held personal data are kept 7 days.
- Every run and export is recorded with who and what.

**Never in the catalogue**: sealed keys and passwords, token and code hashes, PIN hashes and salts, booking manage links, public order tokens, Pepper's chat messages and attached files, device secrets, platform tables. The coverage test requires each of these to be written down with its reason.

**Cross-tenant safety**

- Every table in every query is filtered by tenant, and the query runs with row-level security on.
- Report, schedule, link and layout rows have a tenant and forced row-level security like every other table.
- The tenant sweep test is extended: every report route called as another group, with the first group's report ids, field names and filter values.

**The engine's own guards**: names only from the catalogue, values only as parameters, a whitelist of functions in calculations, limits on joins, groupings, rows and time, read-only transactions, its own connection pool.

## 18. New tables, routes and files

**Tables** (all with a tenant and forced row-level security)

| Table | Holds |
|---|---|
| `reports` | Name, description, the definition, owner, who it is shared with (private, roles, everyone), its layout, whether it is a starter, when it last ran |
| `report_layouts` | Layout templates and the group's default |
| `report_schedules` | When, parameters, formats, recipients, conditions, next run, lease, last error |
| `report_runs` | Each run: who or which schedule, parameters, rows, time, files, error, when its files expire |
| `report_links` | Data links: key hash, parameters, end date, uses, last used |
| `rpt_*` | The stored results of 5.4 |

Plus a `report` widget type for dashboards and a private file store.

**Routes**

| Route | For |
|---|---|
| `GET /api/reports/catalogue` | The subjects and fields the person may use |
| `POST /api/reports/preview` | Run an unsaved definition (the builder) |
| `/api/reports`, `/api/reports/:id` | List, read, save, copy, delete |
| `POST /api/reports/:id/run`, `GET .../export`, `POST .../print-link` | Run, export, a signed link to the print page |
| `/api/reports/:id/schedules`, `/api/reports/runs` | Schedules and past runs |
| `/api/reports/layouts` | Layout templates |
| `/api/reports/:id/links` | Data links |
| `GET /api/report-data/:link` | The report API (by key, no login) |
| `POST /api/ai/reports/build`, `/refine` | The smart builder |

**Files**

| Where | What |
|---|---|
| `shared/reports/spec.js` | `normaliseReport()`, the one check for a definition |
| `shared/reports/expr.js` | The formula language |
| `shared/reports/format.js` | Numbers, money, dates |
| `shared/reports/chart.js` | The chart renderer |
| `shared/reports/layout.js` | Blocks to HTML, for screen and print |
| `api/src/reports/catalogue/*.js` | One file per area |
| `api/src/reports/compile.js`, `run.js` | Definition to SQL; running with the guards |
| `api/src/reports/computed/*.js` | Writers of the stored results |
| `api/src/reports/export/*.js` | CSV, Excel, PDF, JSON |
| `api/src/reports/schedule.js`, `ai.js`, `starters/*.js` | The schedule sweep, the smart builder, starter reports |
| `api/src/routes/reports.js`, `reportData.js` | Routes |
| `api/src/ai/tools/reports.js` | Pepper's tools |
| `admin/src/pages/Reports.jsx`, `ReportView.jsx`, `ReportBuilder.jsx` | Pages, loaded on demand |
| `admin/src/components/reports/*` | Field tree, shelves, filters, chart panel, drill trail, schedule and export windows, layout editor, smart builder |
| A second PM2 process | The worker for exports, PDFs and schedules |

Menu: a Reports entry with its description and search words (the rules migration 241 brought in), and a migration to add it to existing menus.

## 19. Tests

| Kind | What |
|---|---|
| Shared unit tests | The definition check, the formula language, formatting, the chart renderer's output, period maths across time zones and week edges |
| Engine tests | Definition in, SQL out, for each join shape. Double-counting cases with test data built to catch them. Two subjects side by side. Venue time zones |
| Reconciliation | Each starter report's totals equal the existing screen's API for the same data: sales against `dayFigures()`, online against `onlineTransactions()`, pay against `computeRotaWeek()`, variance against the cash week route. This is the test that matters most |
| Catalogue | Every table decided; every undeclared id column linked or left out; every field's module exists; no left-out column reachable |
| Access | Viewer, operator, a custom role with Use: what each can see, build, run and export. Hidden columns. Schedules after the owner loses access |
| Tenant sweep | Every report route as another group |
| AI | The smart builder and Pepper's tools against a stand-in Claude; the hand-run list of real requests |
| Browser | The builder, viewer, drill-downs, print page and schedule window at 1280, 1015 and 390 px; view only |
| Load | A till sales generator on the Test data page (useful by itself), then timings at a year of trading for ten venues |

### 19.1 Load: a year at ten venues (13 Nov 2026)

Measured on the build machine (4 cores, 16 GB, Postgres 16 beside the API), not the live server. Ten venues of one group, each with the test fixtures' menu (a few dishes, a meal deal, options), one till serving tables, staff and roles; 365 past trading days each, about 120 orders a day on average, made through the Test data page's route in 31-day requests. The sales were made before a fix of the same day in how the generator frees tables (a table could take its next party a minute or two before the last one had paid); the fix changes which orders sit at a table and which on a tab, not how many orders a day holds.

| What | Measured |
|---|---|
| Making the sales | 120 requests, 438,463 orders in 522 s (840 orders a second, 4 to 5 s a request); nothing refused by the till's rules, nothing left out |
| Rows | 3,650 trading days, 438,463 checks (2,213 cancelled), 1,081,912 dish lines, 500,197 payments, 432,792 VAT lines, 21,755 discounts, no charges (these venues' charges are set for Drive thru, and their one till serves tables, so every check is Eat in) |
| Database | 1.8 GB: checks 1.15 GB, dish lines 0.41 GB, payments 0.16 GB; about 4 KB a check with its lines and payments |
| Starter reports, their own period | Every one under 1 s |
| Starter reports, the last 365 days | Till summaries up to 1.5 s; by dish and by section 2.9 to 3.7 s (they read every dish line of the year); lists, online and bookings under 0.3 s |
| Lists of a year | The screen's first 5,000 rows: checks 0.9 s (of 438,463), dish lines 2.0 s (of 1,081,912), payments 0.6 s (of 500,197) |
| Files of a year | Summaries: CSV up to 3.2 s. Lists: CSV of 250,000 rows (the cut-off, said on its last line) 2.9 s for checks, 5.8 s for dish lines, 3.5 s for payments, 16 to 18 MB; Excel 1.3 to 2.6 s, 6 to 7 MB |
| Cost estimates | The heaviest statement 185,187 units (by dish, a year), against the guard's 3,000,000 (10 times that for files). About 10 to 20 microseconds a unit on the heavier statements |
| Refusals | None: no report hit the cost guard or the 20 s limit |

What it says:

- At this size every report is well inside its limits. The heaviest read dish lines: a report by dish over fifty venue-years (a year at fifty venues, or five years at ten) would take about 15 to 20 s on this machine, at the screen's limit.
- The cost guard refuses only reports far past the time limit, as section 7.2 means it to: at 10 to 20 microseconds a unit, 3,000,000 units is 30 to 60 s of work. A report estimated between about 1 and 3 million units runs until the 20 s limit stops it. Leave the guard where it is until it has been measured on the live machine, which is likely slower than this one.
- Moving to infrastructure that grows with the business (the database on its own service with a read replica for reports, several API machines) is in the backlog as a planning exercise (CLAUDE.md, Outstanding 42). The steps in 7.2 (indexes per subject, nightly roll-ups, a read replica) come before it is needed for reports.

## 20. Phases

Each phase ends with something usable. Sizes compare with work already shipped: S is about the menu search, M about order flows on the till, L about loyalty, XL more than loyalty and in several pull requests.

| Phase | What ships | Size | Needs |
|---|---|---|---|
| **0. Groundwork** | Decisions from section 22. The catalogue format and generator. The coverage test with every table decided. Memory check for PDFs on the live machine. The Reports module and menu entry. The private file store | S | Your answers |
| **1. The builder, on the core** | Catalogue for till sales, online orders and bookings with the shared dimensions (venue, calendar, staff, dish, section, order type, revenue stream, customer). The definition and its check. The engine with lookups, measures, filters, periods, comparisons, calculations. The builder and viewer. Tables, summaries, matrices, charts. All three drill-downs. Save and share. CSV and Excel. Browser printing with a default layout. About 25 starter reports. Reconciliation tests | XL | 0 |
| **2. Pepper** | The smart builder with refinement and file attachments. Pepper's reading and building tools, `ask_data` included. The list of real requests | M | 1 |
| **3. Every module** | Catalogue for the rest: cash, rota and pay, purchasing and inventory, food safety and checklists, loyalty, kiosks, kitchen, menus, reviews, local info, emails, Pepper's own usage, devices. The stored results of 5.4, with the cash rule moved to `shared/`. Two subjects in one report. About 40 more starter reports. The coverage test at "everything decided and offered" | L | 1 |
| **4. Paper and post** | Layout templates and their editor. Page reports. The PDF renderer. Schedules, conditions, email delivery, past runs. Pepper's schedule and send tools | L | 1, decision 3 |
| **5. Out of the app** | Data links and the report API. Push to a web address. Reports as dashboard widgets. The phone viewer. Saved reports in the menu search. Alerts that raise a task on Today | M | 4 |
| **6. Later** | Written summaries of a result by Pepper. Schedules set off by events. A drag-and-drop page designer. Roll-up tables if volumes need them. Renaming fields per group | open | as wanted |

Phases 2, 3 and 4 can go in any order once phase 1 is in. The order above gets AI in front of you soonest, on three areas. Every module first gives the AI the whole catalogue from its first day. Paper and post first gets scheduled emails out soonest.

Each phase ships with its Help and Docs sections, a changelog entry and its tests, as every change does. Unit tests, API tests and CI run on every pull request; browser checks per pull request cover the screens it changes; mutation runs and a full browser re-run come once at the end of a phase (or once across phases 2 to 5); small, tightly linked pieces go in one pull request.

**As built (14 Nov 2026): phase 3a.** Phase 3 goes in four pull requests: **3a** the areas whose figures can be read straight from their tables (kitchen, self-order kiosks, loyalty, purchasing, food safety and H&S: 35 subjects, 61 in all, and 22 starters, 50 in all); **3b** the stored results of 5.4 (a Cash Recon day, with the variance rule moved to `shared/` first; rota pay and tips by week and day; H&S status by day; a till trading day); **3c** two subjects in one report (sales against labour, against the weather); **3d** the remaining areas (menus, reviews, local info, emails, Pepper's own usage, devices, and what is left of till sales, online orders and bookings), leaving `PLANNED` empty but for what phase 4 needs. Differences from the plan, so far:

- Kitchen tickets, kiosk visits, loyalty points and a checklist's day follow their pages' rules written once more in the catalogue's SQL (a bump not brought back; `aggregateJourneys()`; the ledger; `periodStartFor()`), not stored results: each is held to its page by a test (`api/test/reports-areas.test.mjs`) that compares the report with the page's own route on the same rows. A rule too long to copy safely waits for 3b instead: the H&S day's status colours (checks done against expected, Appendix B's first food safety line) and orders sent after their deadline (`deadlinePassed()`, Appendix B's "Orders sent late").
- A figure, not only a field or a link, can need a module of its own (purchasing money needs Purchasing setup on every purchasing subject). A value the role can't see is left out with a note, and so is anything worked out from it; a summary sorted by one keeps its own order. Every starter must run for a role with only its subject's module, which the area test checks.
- A plan and the smart builder's answer can say "every day" (`period: { any: true }`): a report about what is so now (open actions, the points members hold) has no period at all, where left out the period is still last week.
- Appendix B's kitchen line became two starters (ticket times by station, and by hour), its food safety readings line three (fridges, holds, cooking).

**As built (14 Nov 2026): phase 3b.** 27 more subjects, 88 in all, and 19 more starters, 69 in all: Cash Recon (`api/src/reports/catalogue/cash.js`, 8 starters), staff and the rota (`catalogue/staff.js`, 7 starters), each venue's H&S day (`safety.days`, 3 starters) and orders sent late (1 starter). Differences from the plan:

- 5.4's stored results (`rpt_*` tables kept up to date when something changes, with an "as at" time on each result) became **rows worked out for each run**: a subject with `from: { work, tables }` reads a temporary table that `fillWorks()` (`api/src/reports/work/`) makes and fills with the pages' own functions inside the run's transaction, before it is made read only, for the venues and days the report asks for only. They are never out of date and nothing has to notice a change; the price is the work on every run (a year of rota weeks works out every week, with its carry from earlier weeks). If volume makes that slow, the stored tables of 5.4 can still be built behind the same subjects.
- No till trading day result: `till.days` already reads the Z report's figures stored on `pos_days.figures` (the trading day open now has none yet).
- Cash Recon: the variance rule moved to `shared/cashRecon.js` (`reconSetup()`, `cashDay()`, `cashWeek()`), now used by the page, its week grid and widgets, the `/week` route and reports (`cash.days`, `cash.weeks`); the entries (income, takings, service charge, expenses, wages) are plain subjects beside them.
- Rota: `api/src/services/rotaWeeks.js` is the one loader of a venue's week, used by the Rota page's pay routes and by reports; pay belongs to the week (`rota.staff_weeks`), hours alone to the day (`rota.days`), each part behind the module the Rota page uses for it.
- The H&S day (`safety.days`) comes from `computeHsStatus()`, which now counts only readings of fridges, hold stations and check times still set up (it counted readings of ones taken out since, so the Overview, Pepper and reports could show a past day done, or more than done).
- Orders sent late are judged once, when an order first goes, and stored (migration 247: `first_sent_at`, `deadline_at`, `sent_late`, by `judgeFirstSend()` with the supplier's settings at that moment; orders sent before were judged at the deploy by `backfillSentLate()`), not worked out per run: the settings when the order went are what count.
- Rows worked out for each run open no record page.

**As built (14 Nov 2026): phase 3c.** A summary shows figures from up to three other subjects beside its own (the definition's `also`, a value's `from`); one more subject, the weather at each venue (`local.weather`, 89 in all); three more starters (72 in all): Sales against the weather; Sales, labour and bookings by venue; Labour against sales by week. Differences from the plan:

- Not "a list of blocks that share their grouping" (section 6): the report keeps its own subject and rows, and up to three other subjects sit beside it (`also`), each with filters of its own and its figures named by `from`; calculations read every subject's values. A list and a table across take no other subjects.
- How rows line up is one set of rules, `shared/reports/also.js` (`matchRow()`, `matchRows()`), used by the engine, the builder and Pepper: by the day, by a thing both subjects lead to through one-row links (two at most: a venue, a dish, a server), or by being the same subject. Rows that can't line up are refused when saving, and left out with a note when a saved report runs.
- No generated calendar subject (5.5's Calendar): each subject's own date lines up day with day; a subject whose rows are weeks says so (`grain: 'week'`) and lines up only by week or longer, weeks Monday to Sunday.
- The weather isn't hung off a calendar: it is a subject of its own reading the Local info weather capture (the forecast read last for each venue's day), so "sales against the weather" is a report about sales with the weather beside it.
- The engine as 7.1 says: each other subject is a grouped statement of its own, never joined row to row, and its figures go beside the report's rows by their keys (`compileParts()`, `summaryShaper()`); a daily subject beside a weekly report reads to the end of the period's last week.
- Appendix B's across-areas line "Sales, labour and bookings by week, per venue" became two starters: Sales, labour and bookings by venue (the period's totals for each venue) and Labour against sales by week.

**As built (14 Nov 2026): phase 3d.** In three parts: what was left of till sales, online orders and bookings (every change made on a till or kiosk, refusals, card machine payments, kiosk receipts, till roles and floor areas; Store tech's devices, card machines, printers and print jobs; an online order's history, what tills are told is sold out, promotions; table combinations and booking emails); menus, menu screens, the website and reviews, and local info (menu releases, option groups and options, tags and each dish's tags, option groups, prices and own options, tax rates; screens, boards, playlists and walls; reviews, website pages and the media library; local info's entries and captures); and Pepper's use and the group (`pepper.usage`, `pepper.people`, `pepper.actions`, `pepper.chats`; `group.team`, `group.roles`, `group.openings`, `group.issues`, `group.requests`). 43 more subjects, 132 in all, in three more areas (Store tech, Website and reviews, Pepper), and 16 more starters, 88 in all. Every table has its decision but `report_runs`, which phase 4's past runs will read (`{ subject: 127, planned: 1, settings: 57, out: 49 }` over 234 tables). Differences from the plan:

- No stored results: every subject reads its own table. Each area is held to the pages that show the same rows by a test comparing a report with the page's own route over the same rows (`api/test/reports-extras.test.mjs`, `reports-content.test.mjs`, `reports-group.test.mjs`). The content test found two yes / no fields that read empty instead of No (a menu screen that never connected, an open H&S action with no due day); a test now reads every subject's own yes / no fields on every row.
- A subject can ask for more than View on its module (`level: 'use' | 'manage'`): Pepper's use by person, its changes and its chats ask for Manage on Pepper, as the Settings and Activity tabs do, and a starter a role can't run says what it needs.
- Pepper's subjects hold counts and dates only: what was asked or answered, a chat's title and a new location's words and plan are never read, held by a guard test in `reports-catalogue.test.mjs`. Its usage is in UTC months and days, as its allowance and daily shares count it, not the venue's day of 5.5.
- `pos_events` is read as Appendix A's activity list, never its contents; each kind of change is named by `EVENT_LABELS`, held to the till's own event lists by the catalogue test.
- The menu tables are the draft: what went live is `menu.releases`, a row per release (not its dishes).
- Roles have no module (the Access page's list) and what a role may do isn't reported: a built-in role reads most of its levels from the modules' defaults, so its stored map would mislead. Feature requests are the group's own, with every group's votes.
- Appendix B's Allergen matrix became Allergens by dish, a list (dish, allergen, level) to sort and filter; its Running the app line gained Pepper's use by month, Pepper's changes and Issues by priority; and the areas with no line there got starters of their own: Card machine payments by machine, Tickets printed by printer, Menu screens offline, Local events and incidents coming up.
- The smart builder's word index counts a linked subject's words once per link and the words of a field's choices once each: with these subjects, counting every repeat pulled guest and booking requests towards the wrong subjects.

**End of phase 3 (14 Nov 2026).** The checks kept for the end of a phase: the full API suite (765 tests in 108 files) and the shared tests (340 and 230), all passing; a mutation run over phase 3's own code (79 faults put in one at a time: the rules for figures from other subjects and their edits in the builder, the definition and drill-downs; the Cash Recon rule; the engine's other subjects, hidden figures and calculations; the works for Cash Recon, the rota and H&S days; orders sent late; the yes / no rules; the new catalogue subjects and who may report on them): 69 caught, 2 change nothing (one put in again with a value it can hold, and caught), and 8 missed because the tests' data had no row of the case the rule is for, each now with a test of its own (a second run caught all 9); and the report pages again in a browser: 1,103 checks, all passing once the checks' own mistakes were put right, finding four places in Help and Docs that phase 3 had made untrue (what was still to come, and "one subject per report"), now fixed.

**As built (15 Nov 2026): phase 4a.** Phase 4 goes in four pull requests: **4a** past runs and kept files (with the private store, Pepper's `report_runs` and `export_report`, and a Report runs subject); **4b** schedules, conditions, email delivery and Pepper's schedule and send tools; **4c** layout templates and Page reports; **4d** PDFs, once decision 3 has the machine's size, which every deploy now writes into its log (cores, memory, disk, the API's processes; read only, never failing the deploy). Differences from the plan, so far:

- Past runs list what `report_runs` has recorded since phase 1 (migration 243); 4a adds the list (`GET /api/reports/runs`, `/reports/runs`) and the files, not a new record. A person sees their own runs; everyone's needs Manage on Reports. Pages go by a cursor of the run's time as Postgres writes it with its id, sent back as text and compared in SQL, so runs made within one millisecond are never skipped or repeated (a parameter cast straight to a timestamptz is written by postgres.js through a JS Date, which keeps milliseconds only: the first version did that and stopped paging at such runs).
- A file is kept by hand before schedules exist (Download → Keep a CSV file / Keep an Excel file in the viewer, or Pepper's `export_report` behind a Confirm card), made exactly as a download is (`prepareFile()` / `makeReportFile()`, shared with `/export`), while the person waits: there is no background queue yet, so 14's "anything over a few seconds moves to the background" waits for 4b.
- The private store is a folder on the server (`PRIVATE_DIR`, outside the app's folder, files 0600, keys made only by `newKey()`), not private S3 objects, which come with the AWS plan (Outstanding 42 in CLAUDE.md).
- Kept 30 days, 7 with people's details, as 14 says; on top of it a group keeps 500 MB of live files, a file is downloaded only by the person who kept it, and only while what their role sees in that report is the same either way (the columns, values and notes it would show are compared with those it was made with). Erasing a customer or a loyalty member takes off every kept file with people's details.
- Pepper never reads a kept file: `export_report` answers with a link to Past runs, and `report_runs` lists runs and files without their rows.
- The Report runs subject (`group.report_runs`, Manage on Reports) reads `report_runs`, so every table now has its decision (`{ subject: 128, planned: 0, settings: 57, out: 50 }` over 235 tables; `report_files` is counted on its run, as Files kept). What a run was about and its area are worked out as text in SQL, never offered as choices, since choice words go into the smart builder's word index and would make this subject the best fit for nearly every request.

**As built (15 Nov 2026): phase 4b.** Schedules and emailed reports (migration 251), as section 14 has them, with these details and differences:

- A schedule runs every day, on chosen weekdays, or once a month (a day, the last day, or a weekday such as the first Monday), at a time on the clock of the first venue in the report's scope (`venueScope()`). Periods must be relative.
- Conditions: every time, only when there are rows, or only when one of the report's figures is over, at least, under, at most or more than an amount either way, in total or on any row.
- Delivery: the figures in the message (the first 100 rows), a CSV or Excel file, or both; the file can be kept in Past runs under 4a's rules. PDFs wait for 4d.
- Who it goes to: yourself with Use, the team with Manage, outside addresses only by an owner or admin, who also decides whether people's details may go to them (held back otherwise). Messages to outside addresses carry no link into the app.
- Not in the plan: a send that fails for a passing reason is tried again 5, 20, 50, 110, 230 and 350 minutes after it was due, while under 6 hours late and before the next regular run; five failures in a row pause the schedule; every pause emails the owner and the group's owners.
- Not in the plan as its own thing: **Email it now**, the report on screen sent once and recorded as an emailed run.
- Nothing goes to Slack, Teams or a web address (push is phase 5).
- Pepper: `schedule_report`, `change_schedule`, `pause_schedule`, `send_report`, each behind a Confirm card made from the route's dry run.
- Tested lean, as the user asked on 15 Nov 2026: unit and API tests in full and one short browser pass; the mutation run and the full browser re-run wait for the very end (after phase 5).

**Decision 3 (PDFs): the facts for 4d**, from the deploy log after 4a. The Lightsail machine has 2 cores, 3,832 MB of memory (about 2,780 MB available), no swap, and a 77 GB disk with 7.8 GB used; the API runs as two PM2 processes of about 205 MB each. A headless Chromium needs about 300 MB while it makes a PDF, so there is room for one at a time, queued, and never two. On Ubuntu 24.04 apt's Chromium is a snap, so how it is installed needs choosing with care. The fallback stays the plain writer (`services/pdfDoc.js`).

**As built (21 Nov 2026): phases 4c and 4d** (migration 253; server on 15 Nov, screens on 21 Nov). Layout templates are settings, not a canvas (`shared/reports/layout.js`): paper, way round, margins, header parts, footer numbers and words, brand colour, density, stripes, negatives, a front page; one per group can be the default, a report picks one (`reports.layout_id`), the editor previews a real report in a frame. Page reports are rows of `reports` with subject `page` (`shared/reports/page.js`): report, text and break blocks that point at reports, each run as the person looking, with the page's own period and venues or each report's own; they print and export as PDF only and can't be run, kept or scheduled yet (differences from the plan). PDFs come from a headless Chrome on the server (`services/pdfBrowser.js`, one at a time on the machine, as decision 3's facts allowed), with no remote fetches; the plain writer is not used for reports.

**As built (21 Nov 2026): phase 5, data links and push** (migration 256). Data links as section 15 has them: a key shown once (`mrd_`, only its hash kept), the maker's access checked at every read (owners and admins with Manage), fixed and open choices, a rate per hour on the row, a last day, people's details only when an owner allows them, JSON pages with a cursor and an ETag, CSV whole, each read a run of kind `link`. Push is a schedule's: an https address on the public internet (checked on every post, the connection made to the address checked), JSON signed with a secret shown once. Differences: a link belongs to one report (no link over a page), and its choices are its maker's from the page they made it on.

**As built (21 Nov 2026): phase 5, the rest** (migration 257). A report is a dashboard widget on every dashboard kind (`report` in `WIDGET_MODULE`, the report in the widget's settings), run as the person looking. The phone has `/mobile/reports` (a list and one report with its period, read only). The menu search lists saved reports and starred starters by name and description (`searchReports()`). A schedule can raise a task on Today (`delivery.today`, `GET /api/reports/alerts`, the feed's `report_alerts`), shown at the report's venues to people who can open it, until the end of the venue's day. Differences: Today alerts come only from schedules (no alert rule of their own), the phone viewer has no drill-downs, filters or files, and the menu search lists starters only when starred.

## 21. Risks

| Risk | Why it matters | What the plan does |
|---|---|---|
| A report disagrees with a screen | Two numbers for "net sales" and nobody trusts either | Measures defined once in the catalogue; stored results for figures with rules in code; a reconciliation test per starter report |
| Double-counting from joins | Wrong totals with no error | The engine's rule in 7.1; test data built to catch it |
| Reports slow the tills | One machine runs everything | Read-only, time limits, cost check, own pool, own process, per-group limit; figures never come from replaying the till's event log, and its activity list is read a trading day at a time |
| Data reaches someone who should not have it | Shared reports, schedules and data links all move data | Runs as the viewer or owner with access checked every time; fields with their own permission; personal data off by default; owners only for links and outside addresses; the sweep test |
| The AI builds something plausible and wrong | A confident chart of the wrong thing | It can only pick catalogue fields; the server says in words what was built; real data in the preview; assumptions listed; nothing saved or sent without a person |
| The catalogue is a lot of careful work | About 140 subjects to name, describe and link | A generator for the draft; one area at a time; the coverage test keeps count |
| The schema keeps changing | Pre-production: tables are renamed and dropped freely | The coverage test turns a schema change into a catalogue change in the same pull request |
| JSON-heavy tables | Kitchen orders, kiosk visits and check state are mostly JSON | Only named, extracted fields are offered; the rest stays out until asked for |
| PDFs need a browser on the server | Memory on a shared machine | Measured first; one at a time in the worker; a plain fallback |
| The admin bundle limit | Crossing it fails the deploy | Report pages and the chart renderer load on demand |
| Sales that have not reached the cloud | A till trading through its venue hub with the internet down sends its sales later | Reports show what the cloud holds and say when tills have sales still to send, as the till's Close the day screen does |
| It grows without end | "All data" and "full toolkit" have no natural edge | Phases that each stand alone; a list of what is not planned (below) |

**Not planned**: free SQL. Reports across restaurant groups. Writing data back from a report. Live-updating reports (a report is run; a dashboard widget re-runs on a timer). Forecasting. Joins on anything but the catalogue's links.

## 22. Decisions needed

| # | Question | Recommended |
|---|---|---|
| 1 | **Who builds reports?** Owners and admins only, or any role given the level | One Reports module with View, Use and Manage, so you decide per role |
| 2 | **Which areas first?** Phase 1 covers till sales, online orders and bookings | Those three. If labour against sales matters most, the rota moves up into phase 1 |
| 3 | **PDFs**: a headless browser on the server (identical to the printed page, about 300 MB while working) or plain PDFs from our own writer | The browser, after a memory check. What size is the Lightsail machine? |
| 4 | **The report API**: data links with a key, for Sheets and Power BI | Yes, owners and admins only, personal data off unless switched on per link |
| 5 | **Scheduled emails to people outside the team** (an accountant, an area manager without a login) | Yes, set by owners and admins, with personal data off by default |
| 6 | **What comes after the builder?** Pepper (phase 2), every module (3) or printing and scheduled emails (4): they can go in any order | Pepper first: it shows early whether the definition can say what people ask for |
| 7 | **The existing fixed reports** (Till reports, online orders report, kitchen report): keep, or rebuild on the engine | Keep them. Rebuild one at a time later, once their starter report matches to the penny |
| 8 | **Your ten must-have reports.** The starter list in Appendix B is a guess | Mark the ones you would open every week, and add what is missing |

Also useful to know, though nothing waits on it: how many venues and roughly how many till checks a day to plan for, and how far back reports should reach.

---

## Appendix A: every table and what happens to it

A first pass, to be settled in phase 0. Counts are tables.

| Area | Happen | Group by | Settings | Left out | All |
|---|---|---|---|---|---|
| Till (POS) | 9 | 12 | 8 | 3 | 32 |
| Kitchen screens | 2 | 2 | 0 | 2 | 6 |
| Kiosks | 1 | 1 | 0 | 0 | 2 |
| Online ordering | 7 | 1 | 5 | 1 | 14 |
| Bookings | 4 | 3 | 14 | 4 | 25 |
| Customers and reviews | 1 | 1 | 0 | 1 | 3 |
| Menus | 1 | 10 | 2 | 4 | 17 |
| Cash reconciliation | 7 | 4 | 2 | 0 | 13 |
| Staff and rota | 8 | 6 | 2 | 0 | 16 |
| Purchasing | 6 | 11 | 1 | 0 | 18 |
| Food safety, checklists, H&S | 7 | 7 | 3 | 0 | 17 |
| Loyalty | 3 | 4 | 0 | 5 | 12 |
| Menu screens | 0 | 4 | 0 | 2 | 6 |
| Website and media | 0 | 3 | 6 | 1 | 10 |
| Local info | 1 | 1 | 0 | 0 | 2 |
| Pepper (AI) | 4 | 0 | 1 | 8 | 13 |
| Venues, team, support | 3 | 3 | 2 | 6 | 14 |
| Platform (not for tenants) | 0 | 0 | 0 | 6 | 6 |
| **All** | **64** | **73** | **46** | **43** | **226** |

**Things that happen** (64)

- Till: `pos_checks`, `pos_check_lines`, `pos_payments`, `pos_days`, `pos_card_payments`, `pos_print_jobs`, `pos_event_rejections`, `pos_events` (an activity list: who did what, when, on which till, and who approved it; never its contents, and never the source of a figure), `pos_receipts` (counts; the address is sealed and left out)
- Kitchen: `kds_log`, `kds_orders`
- Kiosks: `kiosk_sessions` (the summary columns; the recorded touches stay out)
- Online ordering: `orders`, `order_items`, `order_payments`, `order_promotions`, `order_events`, `gloriafood_orders`, `ordering_item_availability`
- Bookings: `bookings`, `payments` (deposits), `email_log`, `notification_log`
- Reviews: `reviews`
- Menus: `menu_releases` (publishing history)
- Cash: `cash_daily_reports`, `cash_income_entries`, `cash_takings_entries`, `cash_sc_entries`, `cash_expenses`, `cash_wage_reports`, `cash_wage_entries`
- Rota: `rota_entries`, `rota_pay_adjustments`, `rota_tip_moves`, `rota_tip_move_lines`, `rota_week_staff`, `rota_week_pot_lines`, `rota_week_pot_manual`, `staff_rota_off`
- Purchasing: `purchase_orders`, `purchase_order_lines`, `purchase_invoices`, `supply_orders`, `supply_order_lines`, `inv_price_history`
- Food safety and H&S: `fs_temp_logs`, `fs_hold_checks`, `fs_cooking_checks`, `fs_delivery_checks`, `checklist_instances`, `checklist_instance_items`, `hs_action_log`
- Loyalty: `loyalty_ledger`, `loyalty_redemptions`, `loyalty_member_rewards`
- Local info: `local_info_items`
- Pepper: `ai_usage`, `ai_usage_people`, `ai_actions`, `ai_conversations` (counts and dates only)
- Other: `store_openings`, `issue_log`, `feature_requests` (the group's own issues and requests)

**Things to group by** (73)

- Till: `pos_devices`, `pos_revenue_streams`, `pos_courses`, `pos_roles`, `pos_discounts`, `pos_charges`, `pos_printers`, `pos_card_readers`, `floor_areas`, `order_types`, `tax_rates`, `tax_rate_values`
- Kitchen and kiosks: `kds_stations`, `kds_flows`, `kiosk_designs`
- Online ordering: `promotions`
- Bookings: `tables`, `venue_sections`, `table_combinations`
- Customers: `customers`
- Menus: `menus`, `menu_sections`, `menu_items`, `menu_variant_groups`, `menu_variant_options`, `menu_dietary_tags`, `menu_item_dietary`, `menu_item_variant_groups`, `menu_item_variant_prices`, `menu_item_variants`
- Cash: `cash_income_sources`, `cash_payment_channels`, `cash_sc_sources`, `cash_expense_categories`
- Staff: `cash_staff`, `staff_roles`, `rota_shifts`, `tip_pots`, `tip_pot_lines`, `staff_shift_rates`
- Purchasing: `suppliers`, `supplier_venues`, `inv_items`, `inv_categories`, `inv_quotes`, `inv_quote_venue_prices`, `inv_preferred`, `order_lists`, `order_list_items`, `order_list_pars`, `order_list_venues`
- Food safety and H&S: `fs_equipment`, `fs_hold_stations`, `fs_cooking_sessions`, `fs_cooking_items`, `checklist_templates`, `checklist_template_items`, `hs_action_categories`
- Loyalty: `loyalty_members`, `loyalty_programmes`, `loyalty_rewards`, `loyalty_stamp_cards`
- Screens: `screens`, `screen_designs`, `screen_playlists`, `screen_walls`
- Website: `website_pages`, `media_items`, `media_categories`
- Local info: `local_info_sources`
- Group: `venues`, `users`, `tenant_roles`

**Settings: a few named fields offered** (46)

`pos_settings`, `pos_charge_rules`, `pos_stream_order_types`, `pos_till_layouts`, `pos_order_flows`, `pos_card_accounts` (name and provider only), `print_designs`, `print_design_uses`, `ordering_settings`, `gloriafood_venue_links`, `deliveroo_settings`, `deliveroo_item_links`, `pos_connection_venues`, `booking_rules`, `deposit_rules`, `venue_schedule_templates`, `venue_sittings`, `sitting_slot_caps`, `schedule_date_overrides`, `override_sittings`, `override_slot_caps`, `schedule_exceptions`, `exception_day_templates`, `exception_sittings`, `exception_sitting_slot_caps`, `disallowed_table_pairs`, `email_templates`, `menu_times`, `menu_translations`, `cash_venue_settings`, `cash_wage_defaults`, `rota_settings`, `rota_week_pot_payees`, `purchasing_settings`, `fs_capture_times`, `fs_hold_capture_times`, `fs_cooking_settings`, `tenant_site`, `website_config`, `website_opening_hours`, `website_menu_documents`, `website_allergen_info`, `website_gallery_images`, `ai_settings`, `tenant_modules`, `tenants` (the group's own name)

**Left out** (43), with the reason

- Secrets and keys: `platform_secrets`, `pos_connections`, `venue_email_settings`, `loyalty_wallet_settings`, `staging_access`
- Tokens, codes and sessions: `pos_pairings`, `screen_pairings`, `menu_preview_links`, `loyalty_codes`, `loyalty_sessions`, `loyalty_wallet_devices`, `ai_access_tokens`, `ai_oauth_clients`, `ai_oauth_grants`, `ai_booking_codes`, `ai_booking_grants`
- Conversations and files: `ai_messages`, `ai_attachments`, `ai_pending_actions`
- Layout and design JSON with nothing to count: `print_design_variations`, `menu_print_designs`, `menu_callouts`, `menu_allergen_notice`, `screen_playlist_items`, `nav_items`, `dashboard_tiles`, `hs_dashboards`, `hs_dashboard_widgets`
- Working state: `pos_venue_state`, `kds_flow_edges`, `kds_balance_turns`, `booking_holds`, `table_occupancy`, `review_scrape_jobs`
- Reached only through their parent: `table_combination_members`, `feature_request_upvotes`
- Shared across groups: `loyalty_identities`
- Platform: `platform_admins`, `platform_interest`, `platform_settings`, `backlog_items`, `schema_migrations`, `changelog_entries` (the app's own What's new list, the same for every group)

## Appendix B: starter reports

A first list, to be corrected by decision 8.

| Area | Reports |
|---|---|
| Till sales | Sales by day. Sales by hour and weekday. Sales by dish. Sales by section. Sales by server. Sales by order type and revenue stream. Payments by tender. Discounts and comps, by whom and why. Voids and cancelled orders, by whom and why. Charges and tips. Average spend per check and per guest. VAT by rate. Trading days: cash declared against expected |
| Online orders | Orders and sales by day and channel. Top dishes online. Promotions used and discount given. Time from placed to accepted to ready. Refunds. GloriaFood beside our own ordering |
| Kiosks | Visits to orders by day. Where guests gave up |
| Bookings | Guests by day and sitting. Bookings by source. No-shows and cancellations. How far ahead people book. Party sizes. Deposits taken and refunded. New and returning guests |
| Labour | Hours and pay by person and week. Labour cost as a share of net sales by week. Time off by kind. Tips by person and pot. Wages due against paid |
| Cash | Variance by day. Takings by channel. Expenses by category, with VAT. Income against takings |
| Purchasing | Spend by supplier and month. Spend by category. Price changes. Deliveries short or damaged. Orders sent late. Invoice price against ordered price. Products out of stock |
| Food safety and H&S | Checks done against expected, by day and venue. Readings out of range and what was done. Checklists completed. Open H&S actions by age. Delivery checks failed |
| Loyalty | Members joined by week. Points given and spent. Rewards used. Stamp cards filled |
| Kitchen | Ticket times by station and hour. Remakes and why |
| Menus | Dishes with no photo, price or allergens. Allergen matrix. Price list. Publishing history |
| Guests | Newsletter sign-ups. Reviews by rating, site and month |
| Across areas | Sales against the weather. Sales, labour and bookings by week, per venue |
| Running the app | Emails sent and failed. Pepper's use by person. Team sign-ins |
