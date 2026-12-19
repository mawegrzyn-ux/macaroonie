// src/services/platformSite/evaluate.js
//
// The For CTOs page (macaroonie.com/evaluate, views/platform/site/evaluate.eta):
// Macaroonie laid out along the owner's five-step evaluation approach, top
// down. The intro and the at-a-glance lines first; then each step with its
// one-line verdict and key points always shown, and its details and what is
// not in place yet in <details>.
//
//   intro        the lead under the heading
//   glance       [{ id, label, text }]: the at-a-glance lines
//   steps        [{ n, id, title (the owner's words), asks (the owner's three
//                checks), summary (the verdict), points [{ id, text }],
//                details [{ id, heading, items [{ id, text }] }],
//                notYet { id, items [{ id, text }] }, links [{ label, href }] }]
//
// The page record (pages.js) dates the check: its `updated` is the day every
// statement was last checked against the repo. Move it on when you check again.
//
// Every statement about Macaroonie must be something the repo shows (code,
// migrations, config, notes), or say plainly that it is not in place. No
// certification, SLA, uptime figure, pen test, insurance, hosting region,
// backup schedule or customer that the repo doesn't show: facts only the
// owner knows are questions for the owner (docs/claude/outstanding/shell.md
// item 432), never statements here. Counts that move with the code are
// worked out from it below; counts of tests, pull requests and the
// simulator's figures are dated. platform-site.test.mjs checks the ids, the
// links, the counts and a few claims against the code.
//
// Plain text only (printed with <%= %>); links are fields, never markup. An
// apostrophe inside a single-quoted string is escaped, or the site fails to
// load. No em or en dashes, typographic quotes or no-break spaces.

import { MODULE_GROUPS, MODULES, BUILTIN_ROLES } from '../../config/modules.js'
import { GALLERY } from './screenshots.js'

const GROUPS = MODULE_GROUPS.length
const MODULE_COUNT = MODULES.length
const USE_MODULES = MODULES.filter(m => m.use).length
const GROUP_NAMES = MODULE_GROUPS.map(g => g.label).join(', ')
const ROLE_NAMES = BUILTIN_ROLES.map(r => r.label.toLowerCase())
const ROLES = ROLE_NAMES.slice(0, -1).join(', ') + ' and ' + ROLE_NAMES[ROLE_NAMES.length - 1]

export const EVALUATE = {
  intro: 'For a CTO or technical lead deciding whether Macaroonie fits their group, in the five steps of a software evaluation. Each step gives a one-line verdict and its key points; open any part for the detail, and each step says what is not in place yet.',

  glance: [
    { id: 'g-1', label: 'Status', text: 'Pre-production. No paying customers yet; the first join by written agreement. Uptime is watched internally, but there is no published uptime record, case study or measured result.' },
    { id: 'g-2', label: 'Scope', text: GROUPS + ' module groups, from bookings, the till and kitchen screens to stock, rota and food safety, each switched on or off by the owner. A venue can keep its current till: Loyverse and Square sales come in; Simphony is planned, not built.' },
    { id: 'g-3', label: 'Upkeep', text: 'Macaroonie hosts, deploys and migrates. Merges to main deploy automatically, about 30 a week since early November 2026 (9 to 55). Device web apps update at their next quiet moment; Android app updates are published by hand.' },
    { id: 'g-4', label: 'Isolation', text: 'One PostgreSQL database. Row-level security is enabled and forced on every tenant table (the feature request board is shared on purpose), and every pull request runs a cross-tenant test of the signed-in routes.' },
    { id: 'g-5', label: 'Offline', text: 'An optional venue hub (a mini PC) keeps tills, kitchen screens and printers trading on the local network when the internet drops, for devices in the Android app (1.3 or later). Card payments fall back to a standalone machine and loyalty waits for the cloud. Not yet proven on a real venue network.' },
    { id: 'g-6', label: 'Hosting', text: 'One AWS Lightsail server runs the API, PostgreSQL and Redis; sign-in, email, payments and AI are outside services. No failover, SLA or public status page; health is watched internally with alerts. No backup schedule, restore test, RPO or RTO is published.' },
    { id: 'g-7', label: 'Compliance', text: 'The Terms include a UK GDPR Article 28 processing schedule and the Privacy policy lists the service providers (the optional image services are not listed yet). Customer data does not train AI models. No SOC 2, ISO 27001 or Cyber Essentials certification and no independent penetration test.' },
  ],

  steps: [
    {
      n: 1, id: 'step-1',
      title: 'Frame the Problem & Build-vs-Buy Thesis',
      asks: ['Clarify the why', 'Challenge buy first', 'Set baseline metrics'],
      summary: 'Macaroonie can replace a stack of separate restaurant tools with one platform you configure rather than build, and Macaroonie carries the upkeep. It is pre-production, so there are no measured results yet to set a baseline against.',
      points: [
        { id: 's1-1', text: 'Covers reservations, the website, online ordering, loyalty, gift vouchers, the till, kitchen screens, kiosks, menu boards, cash-up, rota, purchasing, recipe costing, stock, food safety and reporting. Vouchers are sold online and managed in the office; spending them at the till, kiosk and online checkout is in progress. Device integrations are built but not yet trialled on real hardware.' },
        { id: 's1-2', text: 'Adopt it in parts: the owner switches each of the ' + GROUPS + ' module groups on or off. A venue can keep its current till and import its sales (Loyverse and Square; Simphony planned).' },
        { id: 's1-3', text: 'Configured, not coded: designers for screens, print, emails and web pages, custom fields, and rules written as sentences.' },
        { id: 's1-4', text: 'Macaroonie carries hosting, deploys and database migrations. Web apps update automatically, the hub updates itself once installed, and the Android app is updated from a new APK the platform team publishes.' },
        { id: 's1-5', text: 'The product can measure cycle time, errors, rework, labour and adoption, but none of these has been measured on a live venue yet.' },
      ],
      details: [
        {
          id: 'step-1-replaces', heading: 'What it replaces',
          items: [
            { id: 's1-6', text: 'The ' + GROUPS + ' module groups: ' + GROUP_NAMES + '.' },
            { id: 's1-7', text: 'Venue apps in the same codebase: the till, kitchen screen, self-order kiosk, menu screen player, the Android player app, the venue hub for a mini PC, the staff phone app and Windows remote access.' },
            { id: 's1-8', text: 'Each role has none, view or manage on each of the ' + MODULE_COUNT + ' modules, and ' + USE_MODULES + ' of them add a use level for everyday work. A group can make its own roles. Roles apply across all of a group\'s venues.' },
            { id: 's1-9', text: 'Macaroonie sets up each new group; there is no self-serve sign-up. Venues are added from the Venues page or with Pepper\'s new-venue wizard.' },
            { id: 's1-10', text: 'Admin it fills in: the cash-up day from the till\'s Z report, Loyverse or GloriaFood; wages from the rota; invoices read from photos; supplier orders suggested from sales and bookings.' },
          ],
        },
        {
          id: 'step-1-configure', heading: 'Configure, not build',
          items: [
            { id: 's1-11', text: 'Designers for kiosks, kitchen screens, kitchen flows, till layouts, order flows, receipts and tickets, printed menus, menu boards, voucher cards, guest emails, website pages and navigation.' },
            { id: 's1-12', text: 'A report builder and dashboards.' },
            { id: 's1-13', text: 'Custom fields, up to 20 each, on customers, staff, suppliers and purchasing items (migration 285).' },
            { id: 's1-14', text: 'Rules written as a sentence run automatically (migration 286). They are limited to reversible actions and never touch money, pay, prices, allergens, deletions or people.' },
          ],
        },
        {
          id: 'step-1-upkeep', heading: 'Upkeep: what Macaroonie carries and what sits at the venue',
          items: [
            { id: 's1-15', text: 'A merge to main deploys automatically. Pending migrations run before the API restarts, and a failed migration stops the deploy.' },
            { id: 's1-16', text: 'Each deploy rebuilds the office and venue web apps, so venue devices get new code without an install, at their next quiet moment.' },
            { id: 's1-17', text: 'Every pull request builds the database from empty (then checks a second run applies nothing), runs the API tests in 4 shards plus the cross-tenant sweep, and the shared, hub and simulator unit tests. Device app builds run when their code changes; a short simulator run happens nightly.' },
            { id: 's1-18', text: 'The venue hub updates itself: it checks the download\'s sha256, runs a self-test, and goes back to the previous version if the new one keeps stopping.' },
            { id: 's1-19', text: 'The Android player app is updated by hand: the platform team publishes a new APK and the devices download it.' },
            { id: 's1-20', text: 'At the venue: devices with a browser or the Android player app, printers, a card machine account (Dojo, Stripe Terminal or SumUp) and an optional hub mini PC.' },
          ],
        },
        {
          id: 'step-1-kpis', heading: 'KPIs you can baseline in the product',
          items: [
            { id: 's1-21', text: 'Cycle time: kitchen ticket time and on-time rate, time at each station per dish, online orders from placed to accepted and accepted to ready, supplier orders sent late, Today tasks done on time, time to resolve issues, and days to finish H&S actions.' },
            { id: 's1-22', text: 'Errors and rework: cash-up variance and days short or over, till voids and their value, kitchen remakes and recalled tickets, actual against theoretical food cost %, waste, failed guest emails, delivery checks passed and temperature readings in range.' },
            { id: 's1-23', text: 'Revenue and labour: no-show and cancellation rates, spend per guest, kiosk visits that ordered, rota pay as a share of till net sales, and net sales per hour worked.' },
            { id: 's1-24', text: 'Adoption and support: page opens (kept 90 days), the share of Pepper\'s changes that went through, and an issue log with P1 to P4 priority.' },
            { id: 's1-25', text: 'About 170 report subjects across 19 areas and 122 starter reports (December 2026). Summary reports compare with an earlier period; reports export to CSV, Excel and PDF, go out on a schedule, and feed Google Sheets, Power BI or Looker Studio through data links.' },
            { id: 's1-26', text: 'Forecast accuracy per venue over 4, 8 or 12 weeks, for both the manager\'s figures and Pepper\'s, on the Forecast page and in Pepper.' },
          ],
        },
      ],
      notYet: {
        id: 'step-1-not-yet',
        items: [
          { id: 's1-27', text: 'No live venues, case studies or before-and-after figures.' },
          { id: 's1-28', text: 'No general KPI or goal tracker. Targets are set for kitchen times, dish cost %, the stock variance band, temperature limits, pars and forecasts, and scheduled reports can alert when a figure crosses a line.' },
          { id: 's1-29', text: 'Forecast accuracy and gift vouchers are not in the report builder yet. The labour against sales starter report reads Macaroonie\'s own till only.' },
          { id: 's1-30', text: 'No published pricing and no self-serve trial.' },
          { id: 's1-31', text: 'No accounting (Xero, QuickBooks, Sage), payroll or delivery marketplace (Deliveroo, Uber Eats, Just Eat) order integration. The Deliveroo menu file can be filled and downloaded.' },
          { id: 's1-32', text: 'Built for the UK: SFBB food safety, UK VAT, pounds and England and Wales bank holidays.' },
        ],
      },
      links: [
        { label: 'Features', href: '/features' },
        { label: 'One platform', href: '/features/one-platform' },
        { label: 'Back office', href: '/features/back-office' },
        { label: 'How it works', href: '/architecture' },
      ],
    },

    {
      n: 2, id: 'step-2',
      title: 'Map Reality & Gather Requirements',
      asks: ['Shadow actual work', 'Separate tiers before demos', 'Weight the scorecard'],
      summary: 'The capabilities cover front of house, the kitchen, guest channels, managers and finance. The likely dealbreakers to test are offline needs, GBP and UK VAT only, staff apps in English only, and venue hardware not yet trialled.',
      points: [
        { id: 's2-1', text: 'Capabilities are listed below by user group (front of house, kitchen, guests, managers, finance, head office and phone): use them as the rows of your weighted scorecard.' },
        { id: 's2-2', text: 'Offline: without a hub, each till trades on its own. With the optional hub, tills, kitchen screens and printers keep trading together on the local network, for devices in the Android app. Card payments fall back to a standalone machine; loyalty waits for the cloud.' },
        { id: 's2-3', text: 'Access: office modules have view and manage, and ' + USE_MODULES + ' of them also use. The till has 13 permissions plus a discount limit, and each venue chooses which of 5 actions need a manager\'s approval.' },
        { id: 's2-4', text: 'Likely dealbreakers to test: GBP and UK VAT only, staff apps in English only, online ordering for collection only, and roles that apply to every venue.' },
        { id: 's2-5', text: 'No device has been run on real venue hardware or against a live card account yet.' },
      ],
      details: [
        {
          id: 'step-2-users', heading: 'Capabilities by user group',
          items: [
            { id: 's2-6', text: 'Front of house: the bookings timeline with walk-ins, an embeddable booking widget, deposits, and customer profiles with GDPR anonymise and export. The till works for table service or counter, with seats, courses and combined tables.' },
            { id: 's2-7', text: 'Kitchen: kitchen screens run by designed kitchen flows (Splitter, Sleeper, Setter and printer boxes), a packing check at the pass, dish and prep times, order ready boards and kitchen ticket printers.' },
            { id: 's2-8', text: 'Guests: self-order kiosks, online ordering for collection (Stripe or pay at the venue), loyalty with points, stamp cards and wallet cards, and a website per group. Gift vouchers are sold on the website; redeeming them at the till, kiosk and online checkout is in development.' },
            { id: 's2-9', text: 'Managers: rota with pay and tip pots; food safety logs for fridges, hot and cold holds, cooking and deliveries; checklists; the H&S action log; purchasing with approvals, deliveries and invoice reading; stock counts, waste, transfers and variance; recipes and costing; reports; the sales forecast.' },
            { id: 's2-10', text: 'Finance: Cash Recon covers the daily cash declaration, the weekly grid, variance, petty cash, wages and service charge. It fills from the Macaroonie till, Loyverse or GloriaFood.' },
            { id: 's2-11', text: 'Head office: many venues in one portal, with venue pickers, stock transfers between venues and a new-location wizard. On signed-in routes, a venue id from another group is refused.' },
            { id: 's2-12', text: 'Phone: staff pages for the timeline, guest list, cash-up, expenses, wages, rota, stock counts and waste, purchasing, H&S, orders, reports and Pepper. The Macaroonie Office Android app adds native sign-in, push notices, voice and a barcode scanner.' },
          ],
        },
        {
          id: 'step-2-spreadsheets', heading: 'Spreadsheets and manual steps it replaces',
          items: [
            { id: 's2-13', text: 'The H&S action log was moved over from the ActionLog tab of a legacy spreadsheet.' },
            { id: 's2-14', text: 'Cash Recon keeps a spreadsheet-style week grid; one shared rule works out the variance.' },
            { id: 's2-15', text: 'Supplier price lists come in from CSV or Excel, with a dry run. Orders go out by email with a PDF or Excel copy.' },
            { id: 's2-16', text: 'The cash-up day fills from the till\'s Z report, Loyverse or GloriaFood. Wages fill from the rota.' },
            { id: 's2-17', text: 'Supplier invoices are read from photos or PDFs.' },
          ],
        },
        {
          id: 'step-2-offline', heading: 'Offline and the venue network',
          items: [
            { id: 's2-18', text: 'Without a hub: the till keeps its checks and unsent events in an on-device outbox and keeps trading. Tills see each other\'s changes only when the connection returns, and any clashes go to a manager.' },
            { id: 's2-19', text: 'Without a hub: the kitchen screen keeps its tickets but gets nothing new until the till\'s sends get through. The kiosk pauses ordering.' },
            { id: 's2-20', text: 'Hub first (on by default): an optional mini PC runs the same sequencer on the venue network, so tills, kiosks, kitchen screens and order ready boards keep trading and printing. Traffic on the venue network is not encrypted. Not yet proven on a real venue network.' },
            { id: 's2-21', text: 'The cloud log stays the one record and decides every event again. A change that no longer fits goes to a manager as a conflict and is never merged silently.' },
            { id: 's2-22', text: 'Offline, integrated card payments and loyalty rewards are refused. The till records card payments taken on a standalone machine instead.' },
            { id: 's2-23', text: 'Only devices inside the Android player app, or on a page served over http, can use the hub. A browser on https stays on the cloud.' },
            { id: 's2-24', text: 'A second hub waits on standby. It takes over when the first has been unseen for 15 minutes.' },
          ],
        },
        {
          id: 'step-2-devices', heading: 'Devices, permissions, languages and money',
          items: [
            { id: 's2-25', text: 'The till, kitchen screen, kiosk and menu screen are web apps. They run in a browser or in the Macaroonie Player Android app, a direct APK download that also runs on Android TV boxes (not yet trialled on real TV hardware).' },
            { id: 's2-26', text: 'The hub is a Linux or Windows mini PC. Printers are network (TCP 9100) or USB on the hub, in ESC/POS or Star Line Mode. A printer plugged into a till prints through the browser.' },
            { id: 's2-27', text: 'Card machines: Dojo, Stripe Terminal and SumUp adapters. Card details are handled by the provider; Macaroonie stores only the card type and last four digits. Online payments use Stripe only.' },
            { id: 's2-28', text: 'Roles: ' + ROLES + ', plus your own. View and manage on every module, plus use on ' + USE_MODULES + ' for everyday work; module groups are switched on or off.' },
            { id: 's2-29', text: 'Till staff sign in with a PIN. Till permissions are granted one by one: void, refund, comp, typed discount, open drawer, reopen, take over, change prices, move items, mark sold out, see reports, close the day and approve for others.' },
            { id: 's2-30', text: 'A shared office tablet asks for a PIN before any change. It locks after 2 minutes idle and records each change against the named person.' },
            { id: 's2-31', text: 'Languages: the kiosk has 9. A website has one per site, chosen from 11. The office, till and kitchen apps are in English only.' },
            { id: 's2-32', text: 'Money is GBP in practice. Prices include UK VAT. A dish\'s rate comes from the dish, section, menu or group default, with exceptions by order type, location and revenue stream. Receipts show the VAT breakdown.' },
          ],
        },
      ],
      notYet: {
        id: 'step-2-not-yet',
        items: [
          { id: 's2-33', text: 'No reference site to shadow. The demos and screenshots use invented data.' },
          { id: 's2-34', text: 'A person\'s role covers every venue in the group. There is no per-venue access for area managers.' },
          { id: 's2-35', text: 'GBP only (tickets print the pound sign), with VAT-inclusive UK tax only. No tax-exclusive pricing and no rate change set for a future date.' },
          { id: 's2-36', text: 'The office, till and kitchen apps are in English only.' },
          { id: 's2-37', text: 'Online ordering is for collection only. Delivery and table QR ordering have not been started.' },
          { id: 's2-38', text: 'Not yet tried on a real tablet, printer, kiosk, TV box, bump bar, card machine or venue network. The hub has been tested in containers and on GitHub\'s Windows runners.' },
          { id: 's2-39', text: 'The card machine adapters have never run against a sandbox or a live account. Adyen and Zettle are not built.' },
          { id: 's2-40', text: 'No iOS phone app (the phone pages work in an iPhone browser). No Android hub: it is scoped but not built, so the hub needs a PC.' },
          { id: 's2-41', text: 'No till drawer floats or shift cash-up, no time clock and no temperature probes.' },
        ],
      },
      links: [
        { label: 'Service: till and kitchen', href: '/features/service' },
        { label: 'Guests', href: '/features/guests' },
        { label: 'Back office', href: '/features/back-office' },
        { label: 'The venue hub', href: '/architecture#hub' },
        { label: 'Screenshots', href: '/screenshots' },
      ],
    },

    {
      n: 3, id: 'step-3',
      title: 'Shortlist & Run Scripted Evaluations',
      asks: ['Trim early', 'Use a single demo script', 'Check product health'],
      summary: 'There are no reviews or reference customers to shortlist on. Judge Macaroonie on a scripted demo and on the product health the code shows: frequent releases and automated tests on every pull request, but no SLA, support tiers or staging environment yet.',
      points: [
        { id: 's3-1', text: 'No peer reviews, analyst reports or reference customers: the product is pre-production.' },
        { id: 's3-2', text: 'Two demos and ' + GALLERY.length + ' screenshots need no account. A scripted demo on an evaluation group can use generated test data.' },
        { id: 's3-3', text: 'Release cadence: merges to main deploy automatically (the API, the web apps and the hub\'s update), about 30 pull requests a week in November and December 2026. A changelog entry is written for each shipped change.' },
        { id: 's3-4', text: 'Testing: every pull request runs all migrations, about 2,150 API tests, about 1,530 shared rule tests and a cross-tenant sweep (December 2026). A short restaurant simulator run reconciles the figures every night.' },
        { id: 's3-5', text: 'Support is by email plus an in-app issue log. No support tiers, hours or response times are published.' },
      ],
      details: [
        {
          id: 'step-3-script', heading: 'A demo script to run',
          items: [
            { id: 's3-6', text: 'Kitchen: run a guided Friday-night service on the real shared kitchen rules in the browser, with no account (Try it: kitchen flow).' },
            { id: 's3-7', text: 'Kiosk: build a kiosk with the office\'s real kiosk designer and an invented menu (Try it: kiosk).' },
            { id: 's3-8', text: 'Booking to close: book through the widget, seat the guests on the timeline, run a table check on the till, close the day and check the VAT on the Z report.' },
            { id: 's3-9', text: 'Offline: at a venue with a hub, cut the internet, keep trading on the tills, kiosk and kitchen screen, then reconnect and check that any conflict reaches a manager.' },
            { id: 's3-10', text: 'Edge cases: an integrated card payment while offline (expect a refusal and a record of the standalone payment), a void that needs a manager\'s approval, and a shared tablet asking who is making a change.' },
            { id: 's3-11', text: 'Back office: fill a cash-up day from the till and check the variance, read a supplier invoice from a photo, and count stock.' },
            { id: 's3-12', text: 'On an evaluation group, generated test data adds bookings at a target occupancy plus past days of till sales and H&S logs. It can be cleared again.' },
            { id: 's3-13', text: 'Load: the simulator replays a seeded plan of a day\'s trading through the same doors guests and devices use, and reconciles the figures. Runs at 50 venues found a sequencer lock bottleneck (95th percentile over 500 ms; failures at 3 times the arrivals) that is being worked on.' },
          ],
        },
        {
          id: 'step-3-releases', heading: 'Product health: releases and changes',
          items: [
            { id: 's3-14', text: 'The web platform has no version numbers or tags: the deployed version is the git commit. The hub and the Android apps carry version numbers.' },
            { id: 's3-15', text: '206 pull requests were merged between 3 November and 18 December 2026, about 30 a week.' },
            { id: 's3-16', text: 'Changelog: one file per change (200 between 22 November and 18 December 2026). An earlier log of 382 entries goes back to April 2026.' },
            { id: 's3-17', text: 'Over 60 in-app Help sections for operators and over 60 technical Docs sections, updated as part of each feature\'s definition of done.' },
            { id: 's3-18', text: 'An in-app What\'s new page, written by Macaroonie for every group. Each entry is typed as feature, fix, improvement, security, breaking or maintenance.' },
            { id: 's3-19', text: 'Roadmap: an in-app Feature requests board shared by all groups, with upvotes and a status. The detailed list of open items is kept in the repo.' },
            { id: 's3-20', text: 'Change promise (Terms 12.5): no substantial cut to core features during a paid term without reasonable notice. A customer who is materially disadvantaged may end the agreement and get back fees paid in advance.' },
            { id: 's3-21', text: 'Deprecation today: while pre-production there is no backwards compatibility, no feature flags and no data-preserving migrations. This stops when the first franchise goes live.' },
          ],
        },
        {
          id: 'step-3-testing', heading: 'Product health: testing',
          items: [
            { id: 's3-22', text: 'CI runs on every pull request: it builds the whole database from empty with all migrations (over 350 files) and checks a rerun is a no-op, then runs the API tests in four shards and the cross-tenant sweep.' },
            { id: 's3-24', text: 'The cross-tenant sweep runs as its own job. Tenant B calls every signed-in route with tenant A\'s ids and replays A\'s writes, and the test fails if B sees or changes A\'s data. It covers the ids the test fixtures create.' },
            { id: 's3-25', text: 'A CI check fails when code adds a new import into another area\'s private files; 140 older crossings are listed in a baseline that may only shrink.' },
            { id: 's3-26', text: 'The restaurant simulator runs venues through the same doors guests and devices use, then reconciles set-up, bookings, checks, events, the kitchen, the Z with VAT, HTTP errors, and online and kiosk orders.' },
            { id: 's3-27', text: 'The simulator in CI: its unit tests run on every pull request. A one-venue and a three-venue scenario run nightly on main, and a failed nightly run does not block merges.' },
            { id: 's3-28', text: 'Specific statements on the public legal and delete-account pages (browser storage keys, unencrypted hub traffic, tables shared between groups, named providers) are checked against the code by automated tests, and so are this page\'s counts and a few of its claims.' },
          ],
        },
        {
          id: 'step-3-support', heading: 'Support and operations',
          items: [
            { id: 's3-29', text: 'Support is by email to info@macaroonie.com, and as the Order describes, with reasonable efforts to reply promptly (Terms 12.4).' },
            { id: 's3-30', text: 'An in-app Issues log in ITIL style, with P1 to P4 priority worked out from impact and urgency. Macaroonie\'s platform admins set the status. There are no response targets.' },
            { id: 's3-31', text: 'Availability (Terms 12.1 to 12.3): reasonable efforts, with no commitment unless an Order sets one. Maintenance is done at quiet times, with notice of planned interruptions. Venues should keep a fallback for orders and payments.' },
            { id: 's3-32', text: 'An internal Platform status page covers the database, Redis, API processes, jobs, queues, disk, memory, load and the deployed commit. It emails Macaroonie\'s admins when the database has been unreachable for 2 minutes, or when Redis, a job or the disk has been degraded for 30 minutes.' },
            { id: 's3-33', text: 'Staff with Store tech (or menu screens) access see an up, degraded or down light on the Tech board.' },
          ],
        },
      ],
      notYet: {
        id: 'step-3-not-yet',
        items: [
          { id: 's3-34', text: 'No peer reviews, analyst coverage or reference customers.' },
          { id: 's3-35', text: 'No published support tiers, hours, response or resolution targets, or out-of-hours cover.' },
          { id: 's3-36', text: 'No staging environment or hosted demo group. An evaluation group would run on production with generated test data, and the simulator runs only against a local API.' },
          { id: 's3-37', text: 'The web platform has no release versions, release windows or freeze during trading hours. A deploy restarts all API workers at once, with no automatic rollback.' },
          { id: 's3-38', text: 'CI does not run the production builds of the office and till apps and has no UI tests. The deploy does not wait for CI.' },
          { id: 's3-39', text: 'No public roadmap, changelog or status page.' },
          { id: 's3-40', text: 'API routes are not versioned. Only the booking widget publishes an OpenAPI spec.' },
          { id: 's3-41', text: 'Team size, a continuity plan and source-code escrow are not published.' },
        ],
      },
      links: [
        { label: 'Try it', href: '/try' },
        { label: 'Try it: kitchen flow', href: '/try/kitchen-flow' },
        { label: 'Try it: kiosk', href: '/try/kiosk' },
        { label: 'Screenshots', href: '/screenshots' },
        { label: 'Terms: availability', href: '/terms#availability' },
      ],
    },

    {
      n: 4, id: 'step-4',
      title: 'Deep Technical & Architecture Audit',
      asks: ['Integration & data flow', 'Scale, reliability & lock-in', 'Tech debt impact'],
      summary: 'A conventional stack on one shared PostgreSQL database with forced row-level security. Integration is through built connectors, exports and an AI connector rather than a public API, and everything runs on one machine with no failover yet.',
      points: [
        { id: 's4-1', text: 'Stack: Fastify 4 on Node.js 22, PostgreSQL 16 with raw SQL and no ORM, Redis 7 with BullMQ, and React 18.' },
        { id: 's4-2', text: 'Multi-tenancy: one database and one schema. Row-level security is enabled and forced on every tenant table (the feature request board is shared on purpose). Each pull request runs a cross-tenant sweep of the API routes; there is no per-table RLS check.' },
        { id: 's4-3', text: 'Integration: built connectors, report exports, data links, scheduled report pushes (signed JSON to an HTTPS address) and an MCP connector for AI apps. No general public REST API and no event webhooks for bookings, orders and the like.' },
        { id: 's4-4', text: 'Lock-in: the data sits in plain PostgreSQL, defined by numbered SQL migrations. But there is no self-serve export of a whole tenant.' },
        { id: 's4-5', text: 'Hosting: one AWS Lightsail machine runs the app, database, Redis and jobs. There is no standby or replica.' },
      ],
      details: [
        {
          id: 'step-4-stack', heading: 'Stack and hosting',
          items: [
            { id: 's4-6', text: 'API: Fastify 4 on Node.js 22 (ESM), run as a PM2 cluster. Background jobs run on BullMQ and Redis 7.' },
            { id: 's4-7', text: 'Database: PostgreSQL 16 through postgres.js, with raw SQL and no ORM. The whole schema is defined in over 350 numbered SQL migrations in the repo.' },
            { id: 's4-8', text: 'Apps: the office uses React 18 and Vite. The till, kitchen screen and kiosk are one React PWA, and the menu screen player is plain JavaScript.' },
            { id: 's4-9', text: 'Till history is one ordered event log per venue. Checks, lines and payments are derived from it.' },
            { id: 's4-10', text: 'Hosting: one AWS Lightsail Ubuntu 24.04 machine runs nginx, the API, PostgreSQL, Redis, the jobs and the certificates. Its last recorded size (November 2026) was 2 vCPU, about 4 GB RAM and 77 GB disk.' },
            { id: 's4-11', text: 'Uploads are stored on the same machine by default. A driver for S3, Cloudflare R2 or DigitalOcean Spaces is built.' },
            { id: 's4-12', text: 'Deploy: GitHub Actions connects over SSH, resets the code to main, runs migrations, builds the apps on the server, restarts the API and checks its health for 30 s.' },
          ],
        },
        {
          id: 'step-4-identity', heading: 'Identity and tenancy',
          items: [
            { id: 's4-13', text: 'Staff sign in with Auth0, by invitation only. RS256 JWTs are checked against Auth0\'s published keys. Each group has its own Auth0 organisation, with email and password or Google sign-in.' },
            { id: 's4-14', text: 'The group is chosen on each request and checked against the person\'s memberships.' },
            { id: 's4-15', text: 'Row-level security is enabled and forced on every table with a tenant_id (migration 176 onwards). The app\'s database role is not a superuser, and a query outside a tenant context sees no tenant rows; the feature request board is shared between groups on purpose.' },
            { id: 's4-16', text: 'Work that crosses tenants uses a separate 5-connection system pool. A test file runs the main kinds of these paths (public pages, devices, webhooks, MCP, tokens, platform pages, several jobs) as a non-superuser role.' },
            { id: 's4-17', text: 'Every signed-in route refuses another group\'s venue id passed in its query or body. Venue ids in the address are checked by each route\'s own guard.' },
            { id: 's4-18', text: 'Devices never use a staff login. A signed-in person links each device by the code it shows, and the device secret is stored only as a sha256 hash. Pairing requests are rate limited (10 to 30 a minute).' },
          ],
        },
        {
          id: 'step-4-integration', heading: 'Integration and migration paths',
          items: [
            { id: 's4-19', text: 'Incoming webhooks: Stripe (Macaroonie\'s Connect account and a group\'s own account, both signature checked), GloriaFood, Loyverse and Square (a secret token in the address; Square is also signature checked once its key is saved).' },
            { id: 's4-20', text: 'Built connectors: online payments through Stripe or pay at the venue; card machines from Dojo, Stripe Terminal and SumUp; email through SendGrid, Postmark, Mailgun, SES or SMTP; the Deliveroo menu file, in and out.' },
            { id: 's4-21', text: 'Sales from another till: Loyverse and Square sales come in receipt by receipt, with a 15-minute catch-up and up to 13 months of history. They are mapped to dishes and feed reports, stock usage and the forecast.' },
            { id: 's4-22', text: 'GloriaFood orders come in by push or poll, and earlier orders from its export file.' },
            { id: 's4-23', text: 'Data in: menus from a photo or PDF (as drafts); items and price lists from CSV or Excel, with a dry run; recipes from photos, PDF or CSV; customers from CSV (up to 50,000 rows a call); reviews from CSV; invoices from photos or PDFs.' },
            { id: 's4-24', text: 'Create missing dishes builds draft dishes from the items another till sells, priced as that till sells them. Mappings can be copied from one venue to another.' },
            { id: 's4-25', text: 'Data out: reports as CSV, Excel or PDF (page reports as PDF), by scheduled email or as a signed post to a web address. Data links give a keyed GET with JSON (cursor paged) or CSV, with an hourly rate limit per link.' },
            { id: 's4-26', text: 'An MCP connector for AI apps such as Claude and ChatGPT, with over 200 tools. It signs in with OAuth (PKCE) or personal tokens, which are hashed, last 30 to 365 days and can be read-only. Every tool checks the person\'s permission again.' },
          ],
        },
        {
          id: 'step-4-scale', heading: 'Scale, reliability and operating burden',
          items: [
            { id: 's4-27', text: 'Rate limits: about 200 requests a minute per address in each API process (some device sync routes allow more), with tighter limits on card payments (60), pairing (10 to 30) and OAuth registration (20), plus nginx limits.' },
            { id: 's4-28', text: 'Reports run on their own pool in read-only, repeatable-read transactions, with a 20 s limit on screen and 120 s for exports. A load test on 13 November 2026 put a year of till sales at 10 venues at about 1.8 GB; on a 4-core, 16 GB build machine (not production) the heaviest on-screen reports took about 3 to 4 s and a large CSV export about 6 s.' },
            { id: 's4-29', text: 'A simulator study (16 December 2026) ran 50 venues through a Friday evening compressed into 10 to 20 minutes, on a 4-core, 16 GB machine with 3 API processes and no PM2, larger than production. At normal arrivals there were no errors, but the 95th-percentile time for till events was 562 ms against a 500 ms threshold.' },
            { id: 's4-30', text: 'In the same study, at twice the arrivals every API process passed PM2\'s 512 MB restart mark. At three times, 24 of the 50 venues failed. Both are open items.' },
            { id: 's4-31', text: 'PM2 restarts a worker that reaches 512 MB, and restarts crashed workers with backoff. The API closes gracefully on shutdown, but a restart drops that worker\'s open connections. Devices reconnect, and live updates are relayed between workers through Redis.' },
            { id: 's4-32', text: 'Monitoring is built into the product: a Platform status page, email alerts sent by the API itself, and /api/health.' },
            { id: 's4-33', text: 'On site: devices, printers and the optional hub. The hub updates itself at a quiet moment and rolls back after three quick failures. The Tech board shows device health, and remote access reaches venue Android tablets and Windows PCs, with each session logged (who, when, which device).' },
          ],
        },
      ],
      notYet: {
        id: 'step-4-not-yet',
        items: [
          { id: 's4-34', text: 'No high availability: one machine, with no standby, replica, load balancer or second region.' },
          { id: 's4-35', text: 'Backups and recovery: no backup schedule, retention, off-site copy, restore test, RPO or RTO is documented.' },
          { id: 's4-36', text: 'No general public REST API and no event webhooks. Scheduled reports can be posted as signed JSON to a web address. Only the booking widget has an OpenAPI spec.' },
          { id: 's4-37', text: 'No self-serve export of a whole tenant. The copy the Terms offer on request in the 30 days after the agreement ends is made by hand.' },
          { id: 's4-38', text: 'No enterprise SSO (SAML or OIDC with your own identity provider), no SCIM, and no MFA enforced in code.' },
          { id: 's4-39', text: 'No external uptime monitor or error tracker. Alerts come from the same machine, so a machine outage sends none.' },
          { id: 's4-40', text: 'The capacity limits above are still open, and no load test has been run on a production-sized machine.' },
          { id: 's4-41', text: 'No staging environment. The apps are built on the production server.' },
          { id: 's4-42', text: 'No automated check that a new tenant table forces row-level security, though every one added since migration 176 does.' },
        ],
      },
      links: [
        { label: 'How it works', href: '/architecture' },
        { label: 'The database', href: '/architecture#database' },
        { label: 'Your own AI apps', href: '/architecture#connectors' },
        { label: 'Other tills', href: '/architecture#other-tills' },
        { label: 'Releases', href: '/architecture#release' },
        { label: 'Terms: data on exit', href: '/terms#data-on-exit' },
      ],
    },

    {
      n: 5, id: 'step-5',
      title: 'Security, Privacy & Compliance Review',
      asks: ['Data & access controls', 'Regulatory alignment', 'AI/data boundaries'],
      summary: 'In place: tenant isolation, UK GDPR processing terms, a list of service providers and a commitment that customer data does not train AI models. Not in place: independent assurance, encryption at rest beyond a few sealed fields, a general audit log, enforced MFA and a stated hosting region.',
      points: [
        { id: 's5-1', text: 'Tenant data is kept apart by forced row-level security (the feature request board is shared on purpose), and every pull request runs a cross-tenant sweep of the API routes.' },
        { id: 's5-2', text: 'Role-based access per module, shared tablets that need a PIN, and till PINs. Integration keys and some personal fields are stored sealed.' },
        { id: 's5-3', text: 'The Terms include a UK GDPR Article 28 data processing schedule. The Privacy policy lists the service providers (most act as processors) and the transfer mechanisms; it is being completed.' },
        { id: 's5-4', text: 'AI: Pepper uses Anthropic\'s API (and, for pictures, an image service a group connects on its own key). It works within the person\'s permissions, and customer data does not train AI models (Terms 9.6).' },
        { id: 's5-5', text: 'Not in place: SOC 2, ISO 27001, Cyber Essentials, an independent pen test, a stated hosting region and a general audit log.' },
      ],
      details: [
        {
          id: 'step-5-access', heading: 'Data and access controls',
          items: [
            { id: 's5-6', text: 'Transport: Macaroonie\'s addresses use HTTPS with Let\'s Encrypt certificates, with HTTP redirected. A group\'s own domain switches to HTTPS once its certificate is issued. The API sends HSTS (180 days) and standard security headers.' },
            { id: 's5-7', text: 'Venue network: traffic between the hub and the tills, kiosks, kitchen screens and printers is not encrypted. Each device proves itself with its own key, and the legal pages say so.' },
            { id: 's5-8', text: 'Sealed with AES-256-GCM under a master key: integration keys, voucher codes, voucher buyer and recipient emails, receipt emails waiting to be sent, and push tokens. In production, the API will not start without the key.' },
            { id: 's5-9', text: 'Role-based access: ' + BUILTIN_ROLES.length + ' built-in roles plus custom roles. Each of ' + MODULE_COUNT + ' modules is set to none, view, use (where offered) or manage, module groups are switched on or off, and the API enforces this on module routes. Team management is limited by role.' },
            { id: 's5-10', text: 'Shared tablets: a PIN is needed before any change. The switch to a person ends after 120 s idle or 30 min at most. 5 wrong PINs lock that person out for 5 min, and 15 lock the device.' },
            { id: 's5-11', text: 'Till PINs are stored as PBKDF2-SHA256 hashes (60,000 iterations, a salt per venue). Paired tills hold the hashes so staff can sign in offline, which means anyone who takes a till\'s storage could guess a 4 to 6 digit PIN.' },
            { id: 's5-12', text: 'Platform admins (Macaroonie\'s own staff) can open any group with owner rights, for support and security (Terms 5.4).' },
            { id: 's5-13', text: 'Abuse controls: the firewall is open only for SSH, HTTP and HTTPS; fail2ban; rate limits in nginx and the API; lockouts after wrong PINs and voucher codes; signature checks on Stripe webhooks (and on Square once its key is saved), other incoming webhooks using a secret token in the address; and in production, CORS limited to macaroonie.com addresses.' },
          ],
        },
        {
          id: 'step-5-audit', heading: 'Audit trails, retention and erasure',
          items: [
            { id: 's5-14', text: 'What is recorded: till events, online order events, voucher history, Pepper actions, changes made on shared devices, guest emails sent (bookings, orders, receipts, vouchers), rota rule changes, supplier price history and pages opened in the office.' },
            { id: 's5-15', text: 'Auth0 keeps sign-in logs for 6 months.' },
            { id: 's5-16', text: 'An hourly job removes: Pepper chats after the group\'s chosen 30, 90, 180 or 365 days (default 90); Pepper action inputs after 365 days; the office usage record and till tap counts after 90; sent notices after 30; per-person AI usage after 400; unsent uploads after 1.' },
            { id: 's5-17', text: 'GDPR tools for guests: anonymise (this also covers loyalty, voucher details and matching Pepper chats), export as JSON, and unsubscribe from marketing.' },
            { id: 's5-18', text: 'Staff can ask for their account to be deleted at macaroonie.com/delete-account. The request is carried out by hand.' },
          ],
        },
        {
          id: 'step-5-regulatory', heading: 'Regulatory alignment',
          items: [
            { id: 's5-19', text: 'The Terms\' data processing schedule (UK GDPR Article 28(3)) gives general authorisation for sub-processors, with 30 days\' notice and a right to object. Audits are allowed once a year on 30 days\' notice, and more often when a regulator requires it or after a breach.' },
            { id: 's5-20', text: 'Breach notice: to the customer without undue delay (no fixed number of hours). To the ICO, where Macaroonie is the controller, without undue delay and where possible within 72 hours, unless the breach is unlikely to put anyone at risk.' },
            { id: 's5-21', text: 'At exit: a copy of your data if you ask in the 30 days after the agreement ends, deletion within a further 30 days, and removal from any backups within 90 days of the end.' },
            { id: 's5-22', text: 'Service providers (Privacy section 7): AWS Lightsail, Auth0 (Okta), Twilio SendGrid (or a group\'s own Postmark, Mailgun, SES or SMTP), Anthropic, Expo, FCM, APNs and browser push, Google and Apple Wallet, Stripe, Dojo, SumUp or Stripe Terminal, Google Fonts and Apify. Most act as processors; Stripe, the card machine companies, Google Fonts and browser push work under their own terms.' },
            { id: 's5-23', text: 'Transfers (Privacy section 8): some providers are outside the UK, mainly in the US, and are covered by the UK Extension to the Data Privacy Framework, the IDTA or the UK Addendum.' },
            { id: 's5-24', text: 'Full card numbers and security codes never reach Macaroonie. Online payments go from the browser to Stripe, and card machines (Dojo, SumUp, Stripe Terminal) return only the card type and last four digits.' },
            { id: 's5-25', text: 'Sector rules: SFBB food safety logs and UK VAT receipts are built in.' },
          ],
        },
        {
          id: 'step-5-ai', heading: 'AI and data boundaries',
          items: [
            { id: 's5-26', text: 'Pepper calls Anthropic\'s API directly through the official SDK, using one platform key that is sealed or set in the environment.' },
            { id: 's5-27', text: 'Terms 9.6 and Privacy section 11: Macaroonie does not use customer data to train AI models.' },
            { id: 's5-28', text: 'Pepper sees and does only what the person can. Changes go through the same API routes as the person, and reads run under the same group\'s row-level security with a check of the person\'s module permission.' },
            { id: 's5-29', text: 'In the in-app chat, changes wait for the person to confirm them, apart from a few that only make drafts or hold a table. Over the MCP connector, the person\'s own AI app calls the tools directly, and read-only tokens get reading tools only.' },
            { id: 's5-30', text: 'Pepper\'s actions are recorded with their channel, actor, tool, input and result; inputs and results are kept for a year.' },
            { id: 's5-31', text: 'Text from a group that goes into a prompt is marked as data and clipped, and the model is told never to follow instructions in it.' },
            { id: 's5-32', text: 'Caps: a monthly AI allowance per group (default 2,000,000 units) and a daily share per person (default 25%). Web search and the guest website chat are off by default. MCP calls are counted but not capped.' },
          ],
        },
      ],
      notYet: {
        id: 'step-5-not-yet',
        items: [
          { id: 's5-33', text: 'No SOC 2, ISO 27001 or Cyber Essentials. In place instead: the audit right in the Terms and their list of security measures.' },
          { id: 's5-34', text: 'No independent penetration test. In place instead: automated CI checks (the cross-tenant sweep, sealed-secret and token tests, and PIN and sign-in tests).' },
          { id: 's5-35', text: 'No vulnerability disclosure policy or security.txt. The Terms forbid security testing without written agreement.' },
          { id: 's5-36', text: 'Encryption at rest covers the sealed fields only. Other personal data is stored unsealed, disk or database encryption is not documented, and the master key sits on the same server (no KMS).' },
          { id: 's5-37', text: 'No general audit log of office edits (roles, permissions, team, menus). A platform admin\'s access to a group is not logged where the group can see it.' },
          { id: 's5-38', text: 'No hosting region is stated. All groups share one database, so data residency cannot be set per group.' },
          { id: 's5-39', text: 'MFA is not enforced in code, and there is no SSO with your own identity provider.' },
          { id: 's5-40', text: 'No Content-Security-Policy on the office, websites or API. Sign-in tokens, including refresh tokens, are kept in the browser\'s localStorage.' },
          { id: 's5-41', text: 'No dependency or vulnerability scanning in CI.' },
          { id: 's5-42', text: 'Gaps in erasure: an anonymised guest\'s email address stays in the email and notification logs. Export and deletion of a whole group are done by hand.' },
          { id: 's5-43', text: 'The Terms and Privacy policy are published but have not yet had a solicitor\'s review, which is planned before the first customer. No ICO registration number or DPO is named.' },
          { id: 's5-44', text: 'The legal pages do not yet cover how long Anthropic keeps API data, or the image services a group can connect on its own key (OpenAI, Google Gemini, xAI).' },
        ],
      },
      links: [
        { label: 'Privacy: security', href: '/privacy#security' },
        { label: 'Privacy: who we share with', href: '/privacy#sharing' },
        { label: 'Privacy: transfers', href: '/privacy#transfers' },
        { label: 'Privacy: retention', href: '/privacy#retention' },
        { label: 'Terms: data processing schedule', href: '/terms#dps' },
        { label: 'Terms: AI', href: '/terms#ai' },
      ],
    },
  ],
}
