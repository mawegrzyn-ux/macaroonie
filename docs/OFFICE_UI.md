# The office's look and feel: Counter

**Status:** chosen by the owner on 23 Dec 2026 ("build Counter"), after the office UX deep dive of the
same day. Built in steps (section 10); each step says here what it shipped. This document is the
design: when a page and this document disagree, the document is right until someone changes it here.

**Scope:** the office, which is the admin portal under `AppShell` (`admin/`). The phone app (`/mobile`),
the till, the kitchen screens and the kiosk are not changed, but Counter is made of big labelled keys
so that they could follow it later.

**The brief, in the owner's words:** "we need clean look that shouts i am easy to use".

---

## 1. What the deep dive found

Measured on 23 Dec 2026 on a seeded test group, every one of the standard menu's 102 pages at 1280
and 1015 px, as owner, manager and View only, and twelve everyday jobs done in the browser.

| Finding | The figure behind it |
|---|---|
| You can't tell which venue you are in, and it changes back | 67 pages have their own venue list, in 20 positions; 57 open on the first venue A to Z |
| The menu is too long to scan, and search doesn't know the job | 102 links in 12 sections, about seven screens; 39 of 109 everyday phrases don't find their page first |
| The screen rarely answers back | Booking rules shows nothing after Save on four of five buttons; a new booking closes without a word |
| Colour doesn't say what to press | 34 pages have two or more filled buttons, 18 have none; on 40 a selected tab is drawn like a button |
| Every page opens differently | Five ways to open a page; titles in five sizes, four pages with none |
| The words are the system's | "tenant", "slot", "exception", "Manual allocation", raw mail and set-up errors |
| Small type, small targets | 70% of first-load text is 12 px or smaller; 265 of 2,069 controls are under 44 px |
| Long pages have no map, and empty pages don't say what to do | Settings is 6,772 px in one column; the first screen of most pages for a new venue is a blank grid |

What already worked and stays: the inline questions before a delete, the View only notice where it
exists, "Saved." beside a Save, Home's list of what is due, the drag handles, the rota grid's big
cells.

## 2. What Counter is

One sentence: **a rail of big labelled keys on the left, one bar that always says where you are, and
a white tray that holds the page.**

- **The rail** (96 px) replaces the seven-screen menu with at most eight keys and More, each an icon
  with its name under it. A key opens a panel of that section's pages, each with a line saying what
  it is for. The key you are in is filled.
- **The where bar** (74 px) holds the venue you are working in, chosen once for the whole office and
  remembered for each person, and the box that finds a page or asks Pepper.
- **The tray** is the page: white, with one large rounded corner where it meets the rail and the bar,
  on a light ground tinted from the group's colour.
- **Every page opens the same way**: its name large, one sentence under it that says what is going on
  ("3 bookings tonight, 10 guests. Nothing is late."), and its tools on the right, with one filled
  button at most. Work surfaces (the Timeline, grids, designers) use the same opening in one row.
- **Controls are big and plain**: 52 px high, never under 48, labels in words, a tile behind each
  group of things that belong together.

Folded in from the other two directions the owner saw: the opening sentence and settings written as
sentences with blanks ("Each booking lasts [90] minutes") from Plain words; the option of a dark rail.

## 3. Principles, in the order they win when they clash

1. **Where am I.** The venue and the page are always on screen, in the same place.
2. **What do I press.** One filled button a screen: the thing most people came to do. Everything
   else is plain. A selected tab, a menu link you are on and a switch that is on are never drawn
   like that button.
3. **Did it work.** Every save says Saved where the person is looking; every change not saved yet is
   marked; anything that can't be undone asks first, in the page, saying what will happen; leaving
   with changes not saved asks.
4. **In my words.** A host's and a manager's words, sentence case, active voice. A status is said in
   words as well as colour. Errors say what happened and what to do next.
5. **Big enough to hit.** 48 px or more for anything tapped, with space between neighbours; no type
   under 13 px; nothing that only shows on hover.
6. **The group's colours, used on purpose.** The theme colour is the rail and the one filled button.
   The website's accent marks where you are on the rail. Late, due and done have their own fixed
   colours, because a group's colour may itself be red or green.

## 4. What holds (CLAUDE.md, Standard Design Rules 1 to 11)

Unchanged, and Counter is built on them: touch first with 48 px targets; nothing hover-only; drag to
reorder any list with an order; no browser pop-ups; a Save button for each section, no auto-save; a
question before deleting; usable from 1015 px wide with no side scroll; windows that scroll; the date
as a button over the device's own picker; the number keypad on phone fields. A View-only sign-in still
sees everything it could before, with a line saying so and the controls drawn as locked.

Rule 12 (grey page, white cards, accent card headers) is replaced by section 6.

## 5. The shell

### 5.1 The rail

- 96 px wide, the full height, in the group's theme colour. A group can choose the dark rail
  (`#20242a`) in Settings; then the key you are in takes the theme colour.
- At the top the group's mark (its logo or initial). Then up to eight keys, then More, then at the
  foot Help and the person (their name, View only if so, switch group, sign out).
- A key is 82 by 62 px or more: a 24 px icon and a 13 px bold label of one or two short words. The
  key you are in is filled with the website's accent (or a tint of the rail when the two colours are
  too close to tell apart).
- Built 23 Dec 2026 (step 3): `admin/src/components/layout/Rail.jsx`, `railRule.js`.
- Tapping a key opens its panel beside the rail: the section's pages as rows of 56 px, each a name
  and one line saying what it is for (the nav records' `description`). Tapping a page goes there and closes the panel. Tapping outside or Escape closes it.
- More lists the sections that have no key, the same way.
- Which sections have keys: the first of the group's own menu (the Navigation designer), as many as
  fit the height. The standard menu's eight are Home, Service, Money, Health & safety, Stock, People,
  Menus and Brand & web. A section's icon is the group's pick, else the standard one
  (`shared/nav/sections.js`).
- The rail never hides. At 1015 px it is still 96 px; the page gets the rest. There is no floating
  menu button any more (roadmap stories platform.menu-button-headers and
  platform.shell-button-builder, shell item 514).

### 5.2 The where bar

- 74 px, on the ground colour, above the tray.
- Left: the venue. One choice for the whole office, kept in the browser for each group and carried in
  links (`venue.jsx`). A group with one venue sees its name with no arrow. Pages that are about the
  whole group (Team, Access, Settings, Menus) show "Every venue" there, dimmed, so the bar never lies.
- Then the box "Find a page or ask Pepper" (Ctrl K). Matches are best first, and it knows the job's
  words ("new booking", "close a day", "add a user") as well as page names.
- Right: what needs you now, when there is something (late tasks, and the person's own reminders that
  are due, in an amber pill that opens a small panel), and nothing else. Late tasks don't show on Home, which
  opens with them; a reminder does, because its tile is below the tasks.

### 5.3 The tray and the page opening

- The tray is white with a 28 px corner at its top left. It scrolls; the rail and the bar don't.
- The opening: the page's name at 32 px, weight 800; under it one sentence in the quiet colour; on
  the right its tools, the one filled button last. Tabs, when a page has them, sit under the
  opening as a segmented control, never as buttons.
- The one-row opening for work surfaces: name at 22 px, then the tools, in 64 px.
- The opening sentence reports, it doesn't describe. "Tonight: 14 bookings, 46 guests. 2 are late."
  on the Timeline; "Saved 2 minutes ago. 1 change not live." on a menu. A page with nothing to
  report says what the page is for, once, in one line.

### 5.4 Home

Home is the list of what needs doing now, for this venue, in the order it is due, with what is late
at the top in the late colour, and the day's figures beside it. Each task is a tile with its one
button.

## 6. The look (replaces rule 12)

- **White tray, tinted ground, tiles for groups. No bands of colour across a card's top.** Things that
  belong together sit on a tile (the ground colour lightened, 18 to 20 px corners, no border). A
  section's heading is plain bold text above its tile.
- **Type:** Figtree, served by the app as its own files. 16 px for reading and controls, 13 px the
  smallest (labels on keys, hints), 18 px section headings (weight 800), 32 px page names. Figures
  line up (`tabular-nums`).
- **Colour:**
  - ink `#1b2026`, quiet text `#57606a`, lines `#e5e8ec` and `#cfd4da`, paper white;
  - the ground is a light grey with 5% of the theme colour's text-safe shade mixed in;
  - the filled button is the theme colour; its text flips between white and ink by contrast; where
    the theme colour is used as text it is darkened until it reads at 4.5 to 1 on white;
  - late `#b3261e`, due `#7a4d00`, done `#17653a`, each with a soft background, and always with the
    word;
  - the Timeline's booking status colours stay each group's own, with the status in words.
- **Shape:** controls 14 px corners and 52 px high; tiles 18 to 20 px; the tray 28 px; pills for the
  venue and the find box. Fields have a line at 3 to 1 on white and on
  a tile, so they read as places to type.
- **Focus:** a 3 px ring in the theme's text-safe shade, 2 px off the control, on everything that
  takes the keyboard.
- **Fields** are 16 px type, which also stops an iPad zooming into them.
- **Icons:** Lucide, 20 px in controls and 24 px on keys, always beside a word unless the control is
  one of the few everyone knows (close, back, the drag grip), which then has an accessible name.

**In code** (step 1). `AppShell` puts `data-office` on `<html>` while the office is on the page, so
windows drawn straight into `<body>` have the look too, and takes it off as it goes: the phone app,
the installer and the sign-in pages never have it. Everything in this section hangs on it, at the
foot of `admin/src/index.css`:

- Pages keep writing the classes they always did. `admin/tailwind.config.js` reads the type sizes,
  weights, corners, the red, amber, green and emerald families, `text-primary` and the words on a
  filled button from variables that fall back to the old values; only `:root[data-office]` sets them.
  So `text-sm` is 15 px in the office and 14 px on the phone, `text-red-700` is "late", `text-amber-800`
  is "due" and `text-emerald-700` is "done".
- `bg-page` is the page's own canvas (the tray, white). `bg-ground` is what the tray lies on, and what
  a designer shows its preview on.
- A bordered block whose first child has `section-head` is a tile: no line, no band, its heading 18 px
  bold. `section-head` with `text-xs` or `grid` is a row of column titles and stays small.
- `admin/src/lib/officeColours.js` works out every shade from the theme colour;
  `SettingsContext.applyTheme()` writes them (`--office-*`). `api/test/core-office-colours.test.mjs`
  holds the contrast rules, for a group's colours and for late, due and done.

## 7. The kit

One set of parts, `admin/src/components/kit/`, that every office page draws with
(`import { Btn, Field } from '@/components/kit'`). The nine part-made kits there were (staff, till,
purchasing, menus, vouchers, cash reconciliation, venue set-up, website) hand these on under their
old names, so a page written before the kit has its look; new code imports from the kit.

| Part | For | Rules |
|---|---|---|
| `Btn`, `btnCls()` | Every button, and a link drawn as one | `kind`: main (filled, one a screen), plain, next (outlined in ink, for the step after the main one), quiet, danger. `busy` shows a spinner and stops a second tap |
| `IconBtn` | A bin, a cross, back | Always with a `label` |
| `Field` with `inputCls`, `Pick`, `NumberBox`, `DateButton` | A labelled box or list | Label above, `hint` under, `error` under in the late colour. `group` when it holds buttons or an editor |
| `Segmented`, `Tabs` | A few choices; a page's parts | The chosen one is ink on the tile, never the group's colour |
| `Switch`, `Check` | On or off; a tick with its words | A switch never saves by itself: it asks, or waits for the section's Save |
| `PageHeader` | How a page opens (5.3) | `title`, `says` (the sentence), tools as children |
| `Section` | Things that belong together | Heading, `hint`, `actions`; a tile |
| `PageLink`, `EmptyPage` | The way to another page; nothing here yet | An empty page says what it is for and gives the first step as a button |
| `Modal`, `Drawer` | Something to finish before going on | Escape and a tap beside it close it; once something was typed, chosen or added in it, they ask first. A window that knows whether it holds work says so with `dirty` (false for one that saves as it goes). The keyboard stays inside; it scrolls within 85% of the height `saving` while its save is on its way: nothing closes it then, so a refusal is always seen. |
| `SaveRow` | A section's Save | Says Not saved yet, Saved, or Not saved and why, beside the button. Give it `dirty` and leaving the page while something isn't saved asks first. `mine={false}` where sections share one save |
| `Ask`, `ConfirmDelete` | A question before something that can't be undone | In the page; "Yes, ..." names the act. A double tap never answers it |
| `SaveError`, `useSaveKey` | What went wrong with a save that makes something new | The key goes with the save (its route's `save_key`), the same on every try, so one sent again after "No answer" makes nothing twice. `also` and `onAlso` save this as well when an earlier try did get there |
| `Note`, `Chip`, `ErrorNote` | A line to read, a status, what went wrong | `tone`: late, due, done, info. A status always has its word |
| `SortableRows` | A list in an order | The grip, by mouse and by finger |

Control height is `--control-h` (index.css): 48 px in the office for now, so kit and hand-drawn
controls line up; it goes to 52 px once step 4 has moved the rest.

**What the phone app keeps.** It shares these parts. How a part looks in the office is written with
the `office:` variant (`tailwind.config.js`), beside the classes it has everywhere else.

**The check.** `node scripts/check-kit.mjs` (CI, the Areas job) counts what each office file draws by
hand: buttons, boxes, windows, page titles, and a second copy of a part the kit has. A file's count
may fall and never rise, and a new file starts at none (`scripts/kit-baseline.json`). Its message
names the part to use. A control the kit has nothing for (a row that is one tap target, a designer's
handle) says why on the line above: `{/* kit-ok: the whole row is one tap target */}`. After moving
controls onto the kit, `node scripts/check-kit.mjs --lower` writes the lower counts down.

## 8. Words

- Sentence case everywhere. Buttons say what they do: "Send 1 order", "Yes, cancel the booking".
- One name for one thing, the same on the menu, the page and in Help.
- Never shown to a person running a restaurant: tenant, module, key, slot, payload, an error from a
  server. Say what happened and what to do.
- Settings that are rules are written as sentences with the blanks in them: "Each booking lasts
  [90] minutes." "Online booking closes [60] minutes before."

| Today | Plain |
|---|---|
| 3 bk · 10 cov | 3 bookings, 10 guests |
| Schedule exceptions, New exception | Closed days and special hours, Close a day |
| Slot duration (mins) | Each booking lasts ... minutes |
| Hold duration (secs) | Hold a table while the guest pays for ... minutes |
| Cutoff before slot (mins) | Online booking closes ... minutes before |
| Smart allocation | Joining tables |
| Manual allocation | Choose the table yourself |
| Inactive | Show cancelled and finished bookings |
| Past the usual limits, Save past the limits | This breaks a booking rule (and which one), Save anyway |
| tenant | your group |
| Something else, Other items, Other | Order other items |
| Place order, Review & place, Place 1 order | Review the order, then Send 1 order |
| Modules | What is switched on |
| Submit Declaration, Submit week, Submit | Send in, Send in the week |
| Unsubmit | Open it again |
| Draft, Submitted (a cash-up day) | Not sent in, Sent in |
| ON / OFF, PTO, UTO, ABS (the rota) | Working, Paid holiday, Unpaid time off, Absent; blank when not on |
| Refused changes (Till reports) | Not saved |
| Webhook, Sync now, Fetch history | How fast sales arrive, Fetch sales now, Fetch past sales |
| Auth0 invitations not configured... | Invites can't be emailed yet. Ask Macaroonie support. |

**Names in the standard menu** (the owner's yes, 23 Dec 2026; migration 403). A name says what the
page is for, in the words used on the floor, and no two pages sound alike:

| Was | Now |
|---|---|
| Cash recon | Cash-up |
| Cash Recon link | Till to cash-up |
| Integrations | Sales imports |
| Kiosk analytics | Kiosk reports |
| Schedule | Booking hours |
| Ordering setup | Online ordering setup |
| Reservations widget | Booking widget |
| Widget test | Try the booking widget |
| Allergens (under Service) | Allergy check |
| Allergens & dietary | Allergen and diet tags |
| Allergen matrix | Allergens by dish |
| Variant groups | Dish options |
| Monitor (under Emails) | Emails sent |
| Tech board | Device status |
| Printing | What prints where |
| Staff and PINs | Till staff and PINs |
| Roles (under Staff) | Job roles |
| Team | Logins |
| Access | Roles and access |
| Navigation | Side menu |
| Legacy import | Import old records |
| Issues | Report a problem |
| Documentation | Developer notes |
| Purchasing | Supplier orders |
| Inventory | Items and prices |

Page titles, Help, the search and Pepper use the new names; the search finds each page first by its
old name too (its record's `asks`; Roles finds Roles and access, then Job roles). A name a group typed itself in the menu stays. The permissions
follow the pages: Supplier orders, Supplier orders setup, Order approval.

## 9. A group's colours

Two colours: the group's theme colour (Settings, default `#630812`, one for the whole group since
step 3) and its website's accent. Everything Counter draws in colour is worked out from those two,
so any pair works:

- text on a fill is white or ink, whichever reads better on it, and black on the few mid tones where
  neither reaches 4.5 to 1;
- a colour used as text or as the focus ring is darkened until it reads at 4.5 to 1 on white, on a
  tile and on the ground;
- a theme colour under 3 to 1 on a tile (white, yellow, sky blue) gets a line round it in the ink, so
  the main button, the chosen tab and a switch that is on still stand out;
- the key you are in takes the accent, or a tint of the rail when the accent is too close to it
  (contrast under 1.9 to 1);
- the dark rail swaps the rail to `#20242a` and puts the theme colour on the key you are in.

Checked pairs: maroon and pink (the default), green and gold, yellow and navy (a light theme colour,
the hard case), blue and orange.

## 10. How it is built

A pull request per step. After step 1 no page looks left behind, because type, colour and headings
come from one place; after step 3 every page is inside the new shell; from step 2 the check keeps
hand-drawn controls from coming back while other sessions keep building.

| Step | What ships | State |
|---|---|---|
| 0 | The seven single taps that did damage, fixed in the old look; the deep dive's twenty faults recorded (items 740 to 759) | Built 23 Dec 2026 |
| 1 | The look: this document, the colour rules, the typeface, plain section headings, the focus ring, one set of status colours. On for the office only. Rule 12 rewritten | Built 23 Dec 2026 |
| 2 | One kit: the nine part-made kits folded into one, plus a saved message, an empty page, tabs, a window that closes on Escape. The check. (A table part comes with the first page of figures that needs it.) | Built 23 Dec 2026 |
| 3 | The shell: the rail, the where bar with one venue for the whole office, find or ask, Home. The floating menu button goes | Built 23 Dec 2026 |
| 4 | Controls onto the kit. Done with each area's pages below, not as a sweep before them: a page drawn by hand once is read once | With each area |
| 5 | Service: Timeline, Bookings, Customers, Booking hours, Tables, Booking rules | Built 23 Dec 2026 |
| 6 | Money and People: Cash-up, Sales imports, Item mapping, Till reports, Forecast, Kiosk reports, Staff, Job roles, Rota, Rota setup | Built 23 Dec 2026 |
| 7 | Menus and Health & safety: the menus and all their pages, Checklists, the action log, Food safety, H&S settings; with Loyalty, Gift vouchers, Online orders, Promotions, Menu times and the Allergy check | Built 23 Dec 2026 |
| 8 | Venues and Admin: Venues, New venue, Logins, Roles and access, Settings by parts, Emails and Emails sent, the Side menu, Pepper with For review and Done by Pepper, Rules, Online ordering setup, Report a problem, Ask for a feature, What's new, Test data, Import old records and the platform's pages | Built 23 Dec 2026 |
| 9 | Home, the dashboards and Reports with the report builder, Local info, and the plain forms (`FormSheet`) | Built 23 Dec 2026 |
| 10 | Brand & web: the Website page by parts, publishing, the web address, the page builder, Brand & theme, Media, Reviews and the Booking widget | Built 23 Dec 2026 |
| 11 | Store tech: tills and their set-up, devices, printing, the kitchen, order flows, kiosks, menu screens, receipts and the designers | Built 23 Dec 2026 |
| 12 | Recipes, Menu margins and Stock | Built 23 Dec 2026 |
| 13 | Purchasing as Supplier orders and Inventory as Items and prices, with Order lists, Suppliers and the phone's page | Built 23 Dec 2026 |

**Budgets every step keeps:** the admin's main bundle under 6,291,456 bytes (the typeface is served as
files, not bundled; heavy parts load lazily); no side scroll at 1015 px; every page still opens for
View only.

## 11. Not in this design

The phone app, the till, the kitchen screens, the kiosk and guest-facing designs (the
`frontend-design` skill covers those). A dark mode. New pages. What a page does, beyond the faults the
deep dive recorded against it.
