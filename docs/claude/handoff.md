# Handoff

What the last session left for the next one. Every session reads it first (CLAUDE.md, SOS
checklist), and it is rewritten after each merged wave (`.claude/skills/macaroonie-pr-merge/SKILL.md`,
After the merge, step 7). It is committed and reaches `main` in a small pull request of its own:
a session in a new cloud container starts from a fresh clone and sees only what is on `main`.
Each section is replaced, not added to; git keeps the earlier ones. Check a claim here against the
code before acting on it, as with a compacted summary. Names and where things live only, never a
credential or secret value.

Last written: 2 Jan 2027 at about 13:55Z. Merged since the file before this one, on the owner's word and with every
check green on the merged head:
- The hub's printer test on an address of its own, and the file before this one (#774).
- The live restaurant's view moves freely: walk and fly inside, full screen (#775, no migration).
- Pepper's tools for a brand, a theme, and a page's look and layout (#776, `docs/claude/areas/pepper.md`).
- In the live restaurant of a practice copy a device opens with one tap, no code (#777, no migration).
- A real till, kiosk or kitchen screen of your own opened from the live restaurant at a live venue (#778, migration 429,
  `docs/RESTAURANT_SCENE.md` 8).
- Gas hobs, wok cookers, a hot cupboard, a microwave and a rice cooker in the store designer, and better
  surfaces in the live restaurant (#779, no migration).
- Better graphics and people that look real in the live restaurant (#780, no migration, `docs/RESTAURANT_SCENE.md` 3 and 10;
  the owner's aim is "SiMs level quality"), some of them with glasses, a beard, a coat or a backpack (#782). Not seen on a real tablet yet (`docs/claude/outstanding/scene.md` 792).
- Rooms of any shape and several levels, with stairs, lifts and escalators, in the live restaurant and its store designer
  (#781, migration 430, `docs/RESTAURANT_SCENE.md`).
- Building in the 3D room in the store designer, with the asset library's plan (#783, no migration, `docs/SCENE_ASSETS.md`;
  its step 2, tiles, panels and paint, is in too, #790). Step 3 (the picture list, search, part colours and ten free models) is
  in as #791. It moved on again as #793.
- An approver changes the delivery day and note of an order before ordering it, and **Live practice** on the Venues page
  opens the live restaurant of a venue's practice copy (#784, no migration).
- Estimates: one file for each piece of work (#785), and the Testing page's Estimates tab that shows them against how long
  the work took (migration 431).
- The live restaurant opens again at practice copies made before 28 Dec: migration 430 had not seen their floor plans
  (migration 432; the runner now asks for practice rows, `docs/claude/areas/core.md`).
- The plan for digital food safety manuals such as SFBB (#789, no migration, `docs/FOOD_SAFETY_MANUALS.md`; outstanding hs 795
  and 796). Research and plan only: building it has not been asked for (wave A would be first). The owner's answers are in its
  section 12: the UK first, then France, the Netherlands, Spain and Italy, no US for now; a weekly probe check built in; records
  kept 7 years by default, with a group's own periods. Waiting on the owner: whether a venue trades in the Netherlands before
  1 April 2027, whether any group has a central kitchen, sending the FSA letter (`docs/manuals-research/fsa-letter-draft.md`) and
  an adviser per country.
- The route for a small fix when something live is broken now (#788, notes only, `docs/HOT_PATCH.md`; outstanding infra 797).
- Supplier orders show the quantity and its unit bigger, in two columns side by side, with a total at the end (#792, no migration).
- The store designer's asset library is finished, steps 1 to 7 of `docs/SCENE_ASSETS.md` 9 (#790, #791, #793, #795, #799 and #801,
  no migration): finishes, a list with pictures, real materials, the full kitchen, doors and signs, eight styles. What each left
  is in `docs/claude/outstanding/scene.md` 798 to 801, 808 and 810; none of it has been seen on a real tablet.
- Menu screens are set up in the live restaurant's picture, and a menu on a board with several columns fills all of them
  (#800, no migration, outstanding scene 809).
- A menu screen (#804), then a till, a kitchen screen and a kiosk (#805), can be added before there is one and linked later (no
  migration, outstanding screens 811). A row with no code and no key is therefore an ordinary thing: `addDevice()` and `addScreen()`.
- The website's Publish button shows the number of changes again (#798). The central kitchen's food goes at cost, the owner's
  decision (#803).
- Delivery by postcode, and days with their own times such as New Year's Eve, in online ordering (#794, migration 433,
  `docs/claude/history/ordering.md`, outstanding 803). On 31 Dec the owner decided not to deliver that night (a new source of
  orders is too much for the kitchen on New Year's Eve) and set no day: don't chase it. Before it starts they place one real
  order, and the VAT on the delivery charge is for their accountant.
- Each venue offers collection only, delivery only, or both (#802, migration 435, `docs/claude/history/ordering.md`). A free
  check that a delivery postcode exists, and Find my address (#806, migration 436, outstanding ordering 812): the list stays off
  until a group saves its own Ideal Postcodes key on Online ordering setup, Delivery. Neither has met the real service yet.
- A venue's own menu screens and walls hang in the live restaurant, and a practice copy has them too (#808, outstanding scene
  813; a copy made before it needs **Bring it up to date** on Venues). Menu screens shows which screens are part of a wall
  (#809). No migration in either.
- The live restaurant's camera goes straight up and down, and things in the store designer turn every way (#810, no
  migration, outstanding scene 814).
- The store designer makes things from the owner's own photos, drawings and files (29 Dec, "yes to both, merge when green";
  `docs/RESTAURANT_SCENE.md` 20 to 23): walls and floors from a photo (#812, scene 815), a thing from a photo (#813, migration
  437, scene 816), a floor plan from a drawing (#814, migration 438, scene 818) and a group's own 3D models (#815, migration
  439, scene 819). Pepper's reading of photos and drawings has only met a stand-in model: the owner's first real ones are the test.
- 30 Dec: a food lift, the ready made plan's upper floor and fire exit, a switch that shows every wall, a two sided kiosk that
  opens from the side tapped, several things picked and grouped, cold rooms as fridge or freezer (#817, #818, #819), then light
  that spreads and reflects and neon signs from a picture (#822, with #821). No migration; outstanding scene 820 to 822, 824
  and 835 to 837. None of it seen on a real tablet.
- 30 Dec, the first hot patch: a day that takes bookings up to midnight left a database query without end, which slowed the live
  server for 20 hours and filled its disk (#824, migration 442, outstanding bookings 838). Two releases were cut off meanwhile
  (outstanding infra 839). When the server is slow, ask what it is doing first (`docs/claude/areas/infra.md`, the last entry).
- 30 Dec: menu screens became digital signage (#823, migration 441, outstanding screens 830 to 834), a customer display is a
  device of its own (#820, migration 440, `docs/claude/areas/display.md`, outstanding 825 to 829), and no query of the API
  runs longer than five minutes (#825, `STATEMENT_MS` in `api/src/config/db.js`, no migration).
- 30 Dec: what a guest sees starts from the group's Brand & theme, as a rule (CLAUDE.md 33), a skill
  (`macaroonie-guest-design`: name it in every brief for a guest screen) and two checks in CI (no migration). It came from the
  customer display, first built in fixed colours. The customer display was reworked to it (#828).
- 31 Dec: the practice restaurant is on the Live restaurant page (a Live / Practice switch, Bring up to date, its PIN) and in no
  venue list; an ordinary venue can be marked for training and is then left out of reports unless picked; the store designer
  picks pictures from Media (#827, migration 443, `docs/PRACTICE_LOCATION.md` 8 and 9, outstanding core 843).
- 31 Dec: walls and equipment stop whoever walks inside the live restaurant (#830, `shared/scene/solid.js`, no migration). Not
  tried on a real tablet.
- 31 Dec: new kiosk designs, voucher cards and printed menus, and the page where a guest pays a deposit, start in the group's
  brand, and words on a bright brand colour are dark (`shared/colour.js` `inkOn()`, no migration). Designs made before keep their
  look (outstanding website 840).
- The website chat tells guests the days that are closed or have other hours, and a booking or a loyalty join with no phone
  keeps the number on file (no migration, `docs/claude/history/pepper.md` and `bookings.md`).
- 31 Dec: what Pepper can't do yet, page by page, is a section of Developer notes with its data in `shared/pepperGaps/` (no
  migration, no tool built; outstanding pepper 860). A pull request that adds a tool, a page or a route that changes something
  changes its line there, and since 1 Jan a check fails when it doesn't (`api/test/pepper-gaps-cover.test.mjs`). The owner said on
  1 Jan that logins, roles and access are for Pepper too (`docs/PEPPER_FIRST.md` 13, decision 12): of those only stopping a login
  and letting someone back in is built, for the owner, with a typed word, in Pepper's own chat.
- 1 Jan, into the night: Pepper's gaps closed one group after another, on the owner's "Keep going on further steps without my
  prompt" (no migration in any; outstanding pepper 860 says what each left): allergy answers from the live menu (#845), tables
  during service (#847), one order, voucher or member in full and Pepper on the phone (#849), then (#852) messages and boards on
  the signage screens, a leaver's login, loyalty at the counter, the kitchen as it works with a station closed and lost tickets
  printed again, what Pepper did and what waits, a recipe changed and a draft set live, how a venue takes online orders, and every
  venue ranked; and deliveries said as deliveries with where a venue delivers (#853). No real model has met any of it, nor a real
  phone, printer or signage screen. Erasing a loyalty member reaches Pepper's chats since #852; someone erased before it may still
  be named in one (chats go after 90 days by themselves).
- 31 Dec: the Arena plan has its glass front and toilets (#831, no migration; its staff rooms are in no file here).
- 31 Dec and 1 Jan: a card payment can't be taken twice (#833); texts to guests about a booking with the guest's Confirm, and a
  phone order taken on the till and paid from a texted link (#834, migrations 444 and 445); the guest changes that order before
  paying (#837, migration 446). `docs/TEXT_MESSAGES.md`, all four steps. None of it has met the real Twilio: see Questions waiting.
- 1 Jan: **Ask Pepper** and **Capture** on the phone's home screen, two widgets in the Office app (`office-app/widgets/`, no
  migration, outstanding shell 900). Needs a new build of the app by the owner; not seen on a phone.
- 1 Jan: the owner's five notes from a staff login on an iPad: weekly and monthly checklists have a day they are to be done by
  (migration 447, `shared/checklistDue.js`, outstanding hs 901), the wages list fits a tablet held upright, a page already open
  picks up a new version by itself (`admin/src/lib/newVersion.js`), Pepper's day summary has the weather again, and moving only
  the day a supplier's price is back keeps the note. Tried in a browser at an iPad's size, not on an iPad.
- 1 Jan: Deliveroo and Just Eat. A tool of the owner's sends each day's figures to an address of its own, and the cash-up
  has them (#843, migration 448); their orders are in sales, stock use, reports and Online orders once the venue says in
  Cash-up settings that they aren't rung up on the till (#846, migration 449). Until it says so they count nowhere.
- 1 Jan: How we work, the steps of a recipe, on the page and by Pepper (#836, step 1 of `docs/PROCESS_FLOWS.md`). Pepper's
  answers about allergies come from the live menu (#845, no migration).
- 1 Jan: how long food keeps once thawed, opened or cut, labels with the right dates, and what is ready in the kitchen
  (#848, step 7 of `docs/PROCESS_FLOWS.md`, migration 450, outstanding stock 925 and 926). Nobody has typed a figure yet, and no
  label has come out of a real printer.
- 1 Jan: today's prep and thaw list (step 8 of `docs/PROCESS_FLOWS.md`, migration 451, outstanding stock 927 and 928): how much
  to have ready each day, and what is left to do by station. Empty until the group types amounts (Stock, Settings, How much to
  have ready) and how long things take to thaw (How long food keeps).
- 1 Jan: what sales suggest to have ready, beside the typed amounts (step 9, no migration, outstanding stock 929). It needs
  recipes on the dishes and a size on each tub. The plan's own stop comes after this one: one kitchen, two weeks.
- 2 Jan: a booking keeps when its guests arrived, sat down and left, with a report of it (#858, migration 454), and a venue
  words the phone order text itself (#857, migration 453, outstanding 915).
- 2 Jan: booking in a delivery stopped for everybody from 1 Jan 01:25Z, a function moved and its import lost; hot patch #856, live 06:42Z.
  `scripts/check-names.mjs` (CI, The deploy's builds) finds such a name now: run it after moving a function to another file.
- 2 Jan: reminders, by chat or on Home, for the person who asks and seen by nobody else (#859, migration 453,
  `shared/reminders.js`, outstanding shell 861). They come as a notice to the person's own devices and at the top of every page.
  Signing out now ends a browser's notices until the same person signs in there again. No notice has been seen on a real phone,
  and no real model has met the three tools.
- 2 Jan: in the store designer a balustrade on either side of a stair and on the floor above, a balustrade as a thing of its own,
  holes of any shape and floors raised by a step or two; in the live restaurant people who work with their hands (#863, no
  migration, outstanding scene 823 and 930; live 13:48Z). Not tried on a real tablet: how smoothly it runs is the question.

WhatsApp for guests, steps 1a and 1b, is on `main` (migration 434, the Guest chats page, `docs/WHATSAPP.md`): the owner
accepted the plan's eight recommendations on 28 Dec and said yes to the merge on 29 Dec. It answers nobody until a number is
connected. It waits for the owner's own jobs with Meta (section 12 there) and has met neither the real WhatsApp nor the real
model; steps 2 to 6 are to be started on their word (`docs/claude/outstanding/pepper.md` 804 to 807).

The highest migration on `main` is 455 (two each of 406, 407, 408, 410, 414, 444 and 453; the runner tracks names).
The next outstanding number is 940 (931 is Pepper's Office files, 932 to 934 free, 935 to 939 given to the store designer's walls of any shape; 861 to 879 were given to the Pepper gaps session, with 861 used, 885 to 899 the How we work session's, 915 to 924 the
texts session's, with 915 used, 930 scene's).
The next session starts from this file: ask the owner what to work on (SOS step 4); nothing below is to be started
without them.

## Standing instructions

The owner's instructions that hold beyond one task: how work is merged, what comes next and in
what order, what is not to be touched.

- **Merging.** When the owner says "merge when green" for a piece of work, Claude opens the pull
  request from the session's branch, waits on CI without polling, and merges on the checked head
  (`macaroonie-pr-merge`). One pull request at a time, and the next only once the deploy before it has
  ended: read its result, not only the merge's. Without that go-ahead, hand off as the EOS
  protocol says: the owner commits in GitHub Desktop.
- **A damaging fault goes first** (23 Dec: "fix the damaging faults first"): something live that loses or
  doubles a record is fixed in a small pull request of its own, ahead of the work that found it. The owner is
  told what to avoid until it is live, and when that is over.
- **Hot patches** (28 Dec, `docs/HOT_PATCH.md`): when a real venue is stopped or records are being harmed, a small fix may go
  live on the six quick checks and its own test, from a branch `hotfix/<slug>`, with the owner's yes for that patch. The
  owner gave leave for that branch; it covers nothing else.
- **Merging for a session that is refused** (23 Dec): a session started by another one is often
  refused the push, the pull request or the merge by its permission check, as the owner's go-ahead
  reached it second hand. The owner cleared the starting session (session_01N2DW333qJQDiQd2vhFU15s)
  to merge the Pepper, kiosk, inventory and office pull requests itself in that case, once every check
  is green on the current head. Send it the number and the head; don't look for another way round. If
  that message is refused too (it was for #697), stop: the starting session looks in.
- **Keep testing consolidated**: a group of related steps is built back to back and tested once as
  a group (`macaroonie-feature-step`).
- **No fix spirals, no scope growth.** CLAUDE.md rule 32: one fix round the aim, two the limit,
  then stop and ask the owner. One review round for a step; do what was
  asked and record the rest in `docs/claude/outstanding/`, not in the build. Ask before widening.
- **Real floor plans**: only the Arena plan may be in the code (the owner: 25 Dec, with its cash machine; 30 Dec, its
  guests' floor upstairs and the passage to the fire exit; its toilets are part of that floor). The dry store, cold rooms and staff rooms stay out. Any other
  needs the owner's yes for that plan (`docs/claude/areas/scene.md`).
- **Never** try the live server, macaroonie.com or onethai.com from a session, call the real
  model from a test or check, or let an agent call GitHub's API (the lead uses `gh api` REST).
- **The test platform's decisions** are under Decisions at the top of `docs/TESTING.md`: D1 the test suites, D2
  no copy of live (a separate test box later; wave 3 is out), D3 none, D4 a read-only GitHub key
  only (no route on the Testing page starts a run).
- **How the owner runs sessions**: a high effort level (max, lately xhigh), ultracode on for
  substantive work, and a fresh session per merged wave from this file. The owner sets the effort
  level and turns ultracode on; a session does not assume them.
- **Deny rules** (`.claude/settings.json`, since #657) block git stash, a forced or mirror push, an
  amending commit, running `deploy.sh` and reading the real `.env` files, in every permission mode.
  A denied call is the rule working: do the rest and tell the owner, never route around it.
- **A new signed-in route or tenant table needs its answer for people limited to certain venues** (26 Dec, CLAUDE.md
  rules 3 and 6): `api/src/venueAccess/<area>.js` and `venue_policy()`. CI's venue sweep names what is missing.
- **The guard hook** (`.claude/hooks/guard.mjs`, since #659) refuses bad migration names, numbers
  and edits, added BOM or no-break spaces, model ids in commit or PR text, and `rm` with a
  variable. A refusal is the rule working; a false positive is fixed in the hook and its test
  (`scripts/testing/test/guard-hook.test.mjs`), never routed around. Three were found and fixed
  while building it; more may turn up.
- **The Rules check** (CI, since #663; `scripts/check-rules.mjs`) runs the guard hook's rules on
  every pull request and every push to main, so commits made outside a session are checked too.
  CI has 11 checks, fewer when only notes changed (`wait-ci.sh` counts none). Run `node scripts/check-rules.mjs origin/main`
  after the last commit, before a push. On main its advice is to leave what the deploy ran.
- **The admin's main bundle** is about 5,464,000 bytes (28 Dec), some 827 KB under the 6 MiB precache limit
  (6,291,456). Load the next big page or panel lazily (rule 24).
- **Local test runs share one Postgres** (25 Dec): five or more at once use up its 100 connections, and tests then fail
  at random with "Internal server error" (`ALTER SYSTEM SET max_connections = 300`, then restart it). Never start a
  test on a database another run is using: it empties it, and the sweep then reads as a leak between groups.
- **In a cloud container Postgres and Redis stop now and then.** API tests that fail at once on every file, or
  an empty `DATABASE_URL` after `scripts/test-env.sh`, mean that: start both, then run it again
  (`macaroonie-test-db`). Never pipe the `eval`: its settings are lost in the subshell.
- **The owner works in cloud sessions.** They cannot commit from this container in GitHub
  Desktop: when work is done, ask whether to push a branch or open a pull request.
- **One piece of work may span areas when the owner asks for it whole** (#664: the fonts in every
  designer, 11 areas by the area map). The pull request's title names the areas and the shared
  files (rule 30); otherwise a change another area needs still goes first on its own.
- **Sessions in parallel take their own numbers.** On 22 Dec the owner asked for the open
  Inventory and food cost items and the open Table bookings items to be built in sessions of
  their own, beside the current work. Each was given its own migration and outstanding numbers so
  branches can't collide: inventory outstanding 530 to 559 (inventory migrations were 379 and 380; since then each
  takes the next number above main's highest when its branch starts, checked again before pushing: CI's
  Rules check refuses a number at or below main's highest, so a reserved range doesn't work); bookings
  migrations from 390 and outstanding from 560. Nested pages used migration 378 and outstanding
  504 to 514. Outstanding numbers given out on 23 Dec: Pepper 620 to 699, kiosk 700 to 739, the
  office look 740 to 769 (used up), food safety 770, infra 771 and 772, stock 773, testing 774, sim 775 (24 Dec). A new session checks main and the open branches
  before taking a number.
- **Estimates are one file for each piece of work** since 28 Dec 2026: `docs/claude/estimates/` (its README
  has the lines and the scale). `docs/claude/estimates.md` is closed, and the session guard refuses an edit
  to it: every pull request added a row there, so each merge made the next one clash and run its checks
  again. Never write a merge time or a size: GitHub has them. The Testing page's **Estimates**
  tab shows them, filled from these files after each deploy (migration 431).
- **The office's new look is Counter** (the owner's choice, 23 Dec, from the deep dive page "Office UX
  deep dive"): a rail of labelled keys, one venue bar at the top left, 48 px keys and the Figtree
  typeface. The design is `docs/OFFICE_UI.md`, and CLAUDE.md's design rule 12 follows it. All 13 steps are
  built. CI's Areas job runs `scripts/check-kit.mjs`: a new hand-drawn
  button, box, window or page title in the office fails it; use `@/components/kit`. Its baseline is 320 older ones
  in 57 files.
- **Plainer names in the standard menu** (#705, the owner's yes on 23 Dec, shown the list): Cash recon is
  Cash-up, Team is Logins, Access is Roles and access and twenty more (`docs/OFFICE_UI.md` 8). Use the
  names in `shared/nav/`, not older notes' words. A name a group typed stays. The last two are in #729:
  Purchasing is Supplier orders and Inventory is Items and prices.
- **The roadmap** is the owner's artifact "Macaroonie roadmap" (a Data artifact: its stories,
  waves and status live in its database). Its stories have ids such as `inventory.<slug>` and
  `bookings.<slug>`; a pull request that builds one names the id in its body, so the roadmap can
  be brought up to date from the merged pull requests. Update it only when the owner asks. Its documents are
  under `data/roadmap/` (parts, waves, initiatives, info): a list of `parts` alone comes back empty. It was last brought up to
  date on 31 Dec, up to and with #830.

## Held and why

Work built or planned but held back, and what releases it.

- **Pepper changing pages from the chat**: the owner's answer was "later"; the chat only points to
  the page builder with a link (`docs/claude/outstanding/website.md` item 497).
- **A review of #664's fix round 2**: not run, as two fix rounds is the limit (rule 32); round 2 was
  checked by the tests and the browser. A review, and any fix it calls for, on the owner's say-so.
- **The sequencer queue** (`docs/claude/outstanding/sim.md` item 281, device events waiting past
  500 ms at 50 venues): held until the owner says start.
- **The Cognito switch** (`docs/claude/outstanding/core.md` item 195 and the plan): the owner holds
  the decision while the Auth0 sign-in fixes run.
- **The rest of the Claude Code best-practice review** (20 Dec 2026), not approved yet: splitting
  the area files over 120 KB, and browser checks on production-like origins (uploads
  cross-origin). Done so far: the guard hook, the CLAUDE.md trim and the stop rule (#659); the CI
  rules job and the schedule's `confirm()` (#663).
- **Splitting `docs/claude/areas/website.md`**: it is about 177 KB after nested pages, past the
  120 KB point where CLAUDE.md says to split an area file. Held with the other area-file splits
  above until the owner says start.

## Questions waiting

Questions put to the owner with no answer yet, and the work that stops until they answer.

- **Texts and phone orders** (`docs/claude/outstanding/texts.md` 845, `ordering.md` 850 and 851): the owner opens a Twilio account and
  types its keys on the Texts page's Set up (never in a chat), sends one test text, switches booking texts on per venue, and takes
  one small phone order paid by card and refunded.
- **How long food keeps** (stock 925): the group types its figures on Stock, Settings, and looks at a kitchen label out of a
  real printer. Without figures a label leaves its use-by empty.
- **Deliveroo and Just Eat** (`docs/claude/outstanding/cash.md` 905 to 907): each venue says in Cash-up settings whether those
  orders are rung up on the till, the tool gets its key and address, and the lines are mapped to dishes.
- **The Office app's widgets** (shell 900): a new build on expo.dev (version 1.1.0), then a real phone.
- **The roadmap since 31 December**: it ends at #830. The owner was offered an update with everything live since and hasn't
  answered: ask again once.
- **Pepper and time** (`shared/pepperGaps/summary.js`, the last of the gaps to close first). Reminders for oneself are built. Two
  answers from the owner open the rest: who may leave a note or a to-do for whom (the next shift, a colleague, a role), and what
  may run with nobody there (an end time for what is switched off, a rule that starts by the clock).
- **Reminders by voice** (shell 861): may a spoken yes set one? The group's switch for that says checks only.

- **nginx restarts on every deploy** (`docs/claude/outstanding/infra.md` item 772): a script doesn't know its own
  change again, adds it once more and restarts nginx, which cuts every open connection for a moment. The owner has
  said yes on 24 Dec ("fix pls"), in a small pull request of its own, merged when green. It was begun and not
  finished (a safety filter stopped the reply): nothing of it is on a branch. Ask the owner before starting it again.
- **How we work** (1 and 2 Jan, `docs/claude/outstanding/work.md` items 880 to 885, plan `docs/PROCESS_FLOWS.md`). Steps 1 and 2 are
  built: stations and the steps of each dish, on the page, on the phone and on paper, with pictures, and by Pepper. Step 7 (how long food keeps, and its labels) was built on
  the owner's four hours of 1 Jan, when they told every session to go on with planned work and merge it until 00:48Z on 2 Jan;
  after that a new pull request or merge needs their yes again. Step 2 had the owner's yes in
  that session's chat on 2 Jan. Steps 3 to 5 wait for theirs. Two questions:
  - do the group's recipes have ingredients and a typed method yet? Pepper's first drafts lean on them;
  - which restaurant tries it first?
  Pepper changes the kitchen flow too since 1 Jan, on the owner's yes (`docs/claude/areas/kitchen.md`).
  A dish skips a station switched off since 1 Jan, and its ticket says so, on the owner's yes (item 884 has what is left).
- **Food safety readings marked wrongly before #712** (`docs/claude/outstanding/hs.md` item 770): migration
  406 ran on 23 Dec. It changed none, and left 757 where the wrong mark can't be shown. The owner has been told.
- **Delivery checks on the wrong day, from before #728** (`docs/claude/outstanding/purchasing.md` item 768):
  answered on 24 Dec, "Leave them as they are". No count and no change on the live data.
- **Old deliveries with Not delivered lines, from before #726**, put those goods into stock. The owner has been
  told how to put one right: open it, Correct the delivery, see that the line says Not delivered with 0, save.
- **What counts as a drink** (#711): the menu section (the Drinks card's tick, else its name), never the
  dish; a meal deal goes by its own section. The owner has been told it can be changed.
- **Downloads in the Office app** (`docs/claude/outstanding/shell.md` item 662): the code is on main
  (#685, #700). The owner's own part: a new build of the app, then a download tried on a real phone.
- **People given a role of the group's own before #698** are no longer an owner or admin underneath.
  The owner has been told; where someone should still be one, they pick Owner or Admin on Logins.
- **Pepper, for the owner to try on a real tablet or phone** (`docs/claude/outstanding/pepper.md` item
  642): seven touches of the forms filled from the chat. Item 641: their evaluation tasks need a run
  with the live model.
- **Kiosk, for the owner** (`docs/claude/outstanding/kiosk.md`): a real kiosk for a full day and the
  playback with a screen reader (723), kiosk looks on real devices, which screen a tablet uses, the
  storage bucket's CORS if cloud pictures and videos are to be kept offline (Docs, Kiosks), and
  whether the device API gets a process group of its own (703; not needed for deploys).
- **Connectors in coding sessions**: Atomic, Render, Microsoft 365, Gmail, Calendar and the staff
  connector had no calls in 9 days, and each sends about 260 tool names to every session and agent.
  Turn them off for coding sessions? The owner's call.
- **The read-only GitHub key for the Testing page** (D4): the owner makes it and saves it on the
  Testing page; until then no run is recorded from GitHub.
- **The test platform** (`docs/claude/outstanding/testing.md`): the items marked as questions for the
  owner, among them 473 (an October clock-change moment), 474 (a missed Monday mail), 493 (the parked
  till and hub trials) and 494 ("ordering on 8 real devices").
- **The live restaurant and the practice copies, for the owner to try** (`docs/claude/outstanding/scene.md` items 780 to
  783, core 786): the 3D page, the store designer and staff that run by themselves on a real tablet and phone (speed,
  dragging, pinching), and a practice copy made from a venue's row on Venues. Its menus are the group's real ones.
- **Petty cash receipts, for the owner to try** (`docs/claude/outstanding/cash.md` item 787): a few real receipts read by
  Pepper, as only a stand-in has read one with items.
- **Vouchers**: the owner questions in `docs/claude/outstanding/vouchers.md` (item 455, one rule
  for spending vouchers while they are switched off), and the Connect webhook's dispute events to
  switch on at Stripe (until then Today's dispute card shows only vouchers already put on hold for
  one). P1 and P2 left item 496: the issue and extend forms aren't built (plain forms can't carry
  them); say whether to build a form type that can.
- **Merging from a session**: the session's permission check held the merge call on #661 until the
  owner granted that one command (about 38 minutes); #664's merge call went through at once (auto
  mode). If merges should always go through, the owner's call is how (an allow rule for the merge
  call).
- **Brand fonts** (`docs/claude/outstanding/website.md` item 498): fonts on S3 storage would need
  the bucket's CORS (local storage today serves them on every host); say if a "used by" list beside
  each font, or a check of the whole font file, is wanted.
- **Found by #663**: bookings item 499 (the exception cards' dates) is fixed by #668, which
  recorded item 503 (date overrides send the same shape). Bookings item 501 (`Schedule.jsx`'s v4
  `invalidateQueries([...])`) was fixed by #673. Core item 500 (what the Rules
  check doesn't do): say whether to build any of it.
- **Found on #668's CI**: reports item 602, the sold-out test in `reports-extras` fails when a CI
  run crosses the venue's midnight (it did on #668; the re-run passed). Say whether to fix.
- **Nested pages left** (`docs/claude/outstanding/website.md` 504 to 513, `shell.md` 514): nesting
  by drag, links not rewritten when a page moves, a renamed page's own old address going nowhere,
  a published page under an unpublished one, the link picker's filter, the open page kept on
  reload, the full screen title, the 44 px drag grip, `is_legal` on a new page, a group with one
  location reaching its own pages, and AppShell's floating button over the builder's menu at
  1015 px. Say which to build.
- **Inventory and food cost, waiting on the owner** (the wave plan is in the session that built
  waves 1 to 3; the remaining waves are in In flight):
  - answered on 23 Dec (relayed by the roadmap session, session_01N2DW333qJQDiQd2vhFU15s): of the
    eight "idea" stories build five, each in its wave: `inventory.partial-accept-memory` with
    allergens (wave 3b, built and merged in #688), `matrix-own-venues` and `yield-from-pepper-marked`
    with recipes (wave 4, built in #691), `count-undo` with counts (wave 6), `receipt-split` with
    invoices and expenses (wave 9). The owner confirmed on 23 Dec, relayed by the session that
    started wave 3b: "Keep the ideas, merge #688": the three built stay. The three left for later (`speed-at-scale`, `quick-order-layouts`, `basket-more`) were built on 26 Dec on
    their "start the three put-off pieces, merge when green". A small idea
    that would hold its wave up moves to the next wave, said in the pull request;
  - answered on 23 Dec, and again at 13:32Z ("keep the paid-price alerts"): price creep alerts have a
    group setting for the basis they follow (`inventory.alerts-basis-decision`), list prices the
    default, built in wave 5 (#697);
  - answered on 23 Dec: the waves stay one after another (waves 6 to 9 are not run side by side
    yet);
  - from wave 9 (24 Dec): merging two items needs Recipes Manage too, on the owner's answer of 26 Dec
    (item 541, done). Reading credit notes,
    split receipts and card statements (items 543 and 544) hasn't been tried on real papers;
  - from wave 10 (25 Dec): the 60 evaluation tasks for stock, orders and costing need a run with the live model
    (item 548), started by the owner;
  - from wave 11 (25 Dec): on the Item mapping page, say what each GloriaFood dish is, and at each venue with another
    till whether its GloriaFood orders are rung up there too: until then they take nothing off stock (item 549).
    Print a food label on each kind of printer (none has come out of a real one), and confirm what the law asks of
    a label where they trade: nobody has checked (item 551). Nothing is kept as a prep batch until they pick it (item 550);
  - from wave 12 (26 Dec): nobody is limited to certain venues until an owner does it on Logins (a person, **Only some**).
    What a limited login can't use yet is in core item 552 (gift vouchers, loyalty, allergen checks, some set-up): say
    which to open first. They see every guest's name and contact details if their role has Customers: say if that is wrong.
    Terms 5.1(b) now holds; its words weren't changed;
  - from the central kitchen (26 Dec, stock item 553): food goes to a venue at what it cost the kitchen, with no
    charge between venues: answered on 28 Dec, "Cost is enough". To use it: keep the sauces and bases as stock (Stock, Prep),
    set the kitchen up at its venue (Stock, Settings, Central kitchen), and count there once what it supplies;
  - from recipe packs (26 Dec, recipes item 554): should a franchisor be able to lock a recipe, see who has which version,
    let a master franchisee pass a pack on, or cover several packs with one code? All no today, and the franchisee is told
    so before accepting. To use it: Recipes, Packs, New pack, Publish, Make a code; the other group's owner or admin enters it
    on the same tab. Nobody is sent a message about a new version: tell them;
  - from wave 15 (26 Dec, purchasing item 556): baskets aren't fetched from a supplier's website, and nothing signs in to one. It
    needs the owner to name a supplier with a documented way in, a key in the group's own name and terms that allow it. Forwarding
    order emails to an address of ours needs a mail provider's inbound address and a DNS record. Saved order emails haven't been tried
    on a real supplier's. A stock report over 30 venues takes about a minute, close to nginx's 60 seconds (stock item 557): filter it, or
    schedule it. A stored stock level would be the proper answer, once a real group is slow;
  - the checks and decisions that are the owner's: `inventory.spec-reader-live-check` and
    `invoice-live-check` (real spec sheets and invoices with the live model),
    `purchasing-device-check` (a real tablet and phone), and `calorie-law-confirm` (which labelling
    rules apply). `purchasing-use-scope` was answered on 26 Dec ("Yes, include it"): Use on Supplier orders marks a product
    out of stock too.
- **Table bookings, left for the owner** (`docs/claude/outstanding/bookings.md`):
  - the Stripe test-mode run of the deposits (`bookings.deposit-test-mode`): the 10 steps are in
    #675's description; first add `setup_intent.succeeded` to the platform's Connect webhook;
  - a real SMTP send of the booking emails (`bookings.smtp-real-send`);
  - 581: a dragged booking is placed over its own times, not its buffer after;
  - 601: before a group's first Publish the manage page shows no logo (emails use the draft look);
  - what is left of the deposits in 590 and 591, and items 570, 582 and 600.
- **Server and settings the owner holds**: rotating the Redis password (`setup.sh`, see
  `docs/claude/outstanding/shell.md`, the server), `SUMUP_AFFILIATE_APP_ID` and `SUMUP_AFFILIATE_KEY`
  (`till.md`).

## In flight

Branches, worktrees, pull requests and background runs still open when the session ended.
"Nothing in flight" once the wave is merged.

- **The office look, Counter** (session_01N2DW2yyEtdEk9vJ78ogTr7): done, nothing open. What it left is in
  `docs/claude/outstanding/`, items 740 to 769 by area; among them what 768 lists for orders and deliveries
  (769 and 773, stock saved twice after a lost answer, were fixed on 24 Dec).
- **Pepper reads Word, Excel and PowerPoint files in the chat** (2 Jan, the owner's "give pepper ability to read word, excel and pptx
  files"): built and committed, no pull request yet. Migration 456, outstanding pepper 931. It waits for the owner's yes to a pull
  request and its merge.
- **Walls of any shape in the store designer** (session_01N2DW34KFWzGs5HwskG68eh, `claude/scene-custom-walls`, 2 Jan): being built,
  outstanding scene 935 to 939. Its pull request goes after the one above, or before it: one merge at a time, each after the other's
  deploy has ended.
- **Pepper's gaps** (1 and 2 Jan, #838 to #853 and #859): done, nothing open. Next in the list, if the owner wants more: what is ready in the
  kitchen logged by chat, the rota printed or sent, a count by talking, a delivery booked in at the back door.
- **Pepper and kiosk** (23 Dec): done, nothing open. Their timing rows are complete in
  `docs/claude/estimates.md`.
- **Inventory and food cost** (sessions _01N2DW32chTN2oP1ujTexdSh, waves 1 to 3;
  _01N2DW322hosRtqVcm4M2YPp, waves 3b and 4; _01N2DW2zjvV5FMW2yfJvaYty, wave 5): merged waves 1 to 4 on 23 Dec: #678, #682, #683,
  #688 (wave 3b: meal deal and stock-item allergen checks, allergen reports by venue,
  `inventory.partial-accept-memory`, migration 399; merged 10:15Z as d160e61) and #691 (wave 4,
  recipe editing and reading, with `matrix-own-venues` and `yield-from-pepper-marked`, migration
  400; merged 10:43Z as e8bc8d9), both merged in the owner's name after this session's merge was
  refused by auto mode. Wave 5, margins and prices (#697, migration 402) merged at 13:06Z as
  ca74170d. Wave 6, counts, waste and transfers (session_01N2DW2zS1TbkQE2SpwTffyr, on the owner's "start
  wave 6"): #706 (migration 403; merged 14:32Z as 991b8d85) and #707, `count-undo` (migration 404;
  merged 14:57Z as 14431de9), both merged for that session, which was refused. Estimate rows IF1 to
  IF9; outstanding items 530 to 537. Wave 7, usage, variance and food cost
  (session_01N2DW342bAjkpuoPFv8C6sn, on the owner's "yes, start wave 7, merge when green"): #711
  (migration 405; merged 16:37Z as c1d25484) with `usage-marks-more`, `late-sales-apart`, `drink-cost`,
  `weekly-actual-cost`, `sold-margins-more`, `rule-triggers-items`, `setup-gap-no-price` and
  `dashboard-trading-week`. Wave 8, ordering from suppliers (session_01N2DW33jz2diLFGtpHvLieo, on the
  owner's "start wave 8, merge when green"): #716 (merged 18:13Z as 81ad6126) with `forecast-better`,
  `suggest-on-order-timing`, `suggest-report-placed` and `delivery-calendar`, and #720 (migration 408; merged
  20:03Z as 295a59c1) with `approval-rules`, `split-other-supplier`, `email-po-background`, `po-files-prices`,
  `delivery-details-more`, `purchasing-buttons-48` and `shared-device-order-form`. Rows IF10 and IF11;
  outstanding 538 to 540. Wave 9, catalogue, invoices and returns (session_01N2DW33XD5gyidAYMe7ZFB5, on the
  owner's "start wave 9, merge when green"): #733 (merged 22:07Z as a67963c5) and #734 (merged 22:40Z as
  d5a1cb28). Rows IF12 and IF13; outstanding 541 to 544. Wave 10, Pepper for stock, ordering and costing
  (session_01N2DW2zJfSLA22gc4E5DKk7, on the owner's "Start wave 10"): #737 (merged 01:41Z on 25 Dec as
  b8516eb5). Row IF14; outstanding 545 to 548. Wave 11, production and
  labels (session_01N2DW2zdL6VBftthXFmCD15, on the owner's "Start wave 11"): #745 (merged 21:14Z on 25 Dec as
  02219899) and #749 (merged 23:34Z as 052fe70e, a third fix round of two lines of test data on the owner's "Go
  ahead"). Row IF15; outstanding 549 to 551. Wave 12, venues per person (session_01N2DW33Hu95RdHhWtvGJNPE, on the owner's
  "Whichever u want" of 26 Dec): #754 (merged 07:51Z on 26 Dec as d7e3b9cd) and #756 (merged 08:19Z as d8f6cf48); this session's merges
  were refused at first: the starting session merged the one, the owner allowed the other. Row IF16; outstanding core 552. The central kitchen
  (session_01N2DW33U35qNXtk6TWqs4Gc, on the owner's "Yes" of 26 Dec): #759 (merged 11:11Z as 46ba2b51). Row IF17; outstanding 553.
  Franchisor recipes (session_01N2DW33jayZ7NpP5rk9ia1k, on the owner's "Start franchisor recipes" of 26 Dec): #763 (merged 12:41Z
  as db7a05c0, by the starting session on the owner's "merge #763 when green"). Row IF18; outstanding recipes 554 and 555.
  Merging needs Recipes (session _01N2DW32chTN2oP1ujTexdSh, on the owner's "Require Recipes access"): #766 (merged 14:00Z as 508be8cd).
  Wave 15 (session_01N2DW2zNVsmcn14t4tYtk7m, on the owner's "start the three put-off pieces, merge when green"): #767 (merged 15:54Z as
  e16df49c) and #769 (merged 17:53Z as 43680e55). Rows IF19 and IF20; outstanding purchasing 556 and stock 557.
  **Every story a session can build is built. No inventory work is running.** `purchasing-use-scope` and `shared-device-person` were the last
  (26 Dec, purchasing item 90). What is left is the owner's own checks (Questions waiting). Free outstanding numbers: 558 and 559.
- **The repository goes private, then the API tests move to a PC of the owner's** (26 Dec; `docs/CHECKS_PC.md`,
  `docs/claude/outstanding/infra.md` items 778 and 784). In this order: the owner sets up billing on GitHub and makes the
  repository private; the deploy is run again and its log read to the end, to see that the server can still fetch the code;
  the owner puts Ubuntu 24.04 on the PC, runs `scripts/checks-pc/setup.sh` there and connects it; the repository variable
  `CHECKS_RUNNER` is set to `checks-pc`; the first check on it is timed. Until `gh api repos/mawegrzyn-ux/macaroonie`
  answers `"private": true` and a deploy after that has ended well, look before each merge. The PC is never connected while
  the repository is public.
- **The live restaurant and the practice copies** (session_01N2DW32JW4uXgWpt7KgMwZf): #743, #746 and #747 on 25 Dec; on
  26 Dec #755 (store designer), #758 (staff and customers that run by themselves), #762 (customers at a till a person has)
  and #765 (the practice location); on 27 Dec #771 (a copy of any venue; merged 01:31Z as ab7e38cd) and #773 (better people;
  merged 01:35Z as 3cda65b2). The freer camera is #775. On 28 Dec #777 to #780, from
  `ccr-8a02ce1e-6lipav`. Two sessions started for the owner that day: a plan for a large asset library (`docs/SCENE_ASSETS.md`)
  (session_01N2DW2zPBnrUvDpZHHadRS7, `claude/scene-asset-library-plan`), and unusual floor shapes with several levels
  (session_01N2DW33AVtoxobtinRzfWUh, `claude/scene-levels`): done, #781 merged 15:54Z as b3df8318. The first then built designing in
  3D in the store designer: done, #783 merged 17:14Z as d1d090a2. What is left: scene items 776 to 783 and 791, core 785 and 786.
- **Petty cash receipts** (session_01N2DW32qfKdmArsVtX9WrRv): done, #768 merged 17:15Z as 130c7f74.
- **Table bookings** (session_01N2DW31DF3ULXMWWLv6EoE2): done. All five waves merged on 23 Dec
  (#670, #672 to #675), with their estimate rows complete; its branches and worktrees are removed.
- Nothing else in flight once this file's pull request is merged; it has no estimate row of its own.
  The branch `ccr-8a02ce1e-6lipav` holds Pepper's Office files beside merged work.
