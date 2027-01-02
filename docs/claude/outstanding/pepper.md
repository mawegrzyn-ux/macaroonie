# Outstanding: pepper

What is not built, known limits and follow-ups in this area (`docs/claude/areas/pepper.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

## What to do next, in order (5 Dec 2026)

The Pepper-first plan is built, steps 0 to 8 (`docs/PEPPER_FIRST.md` section 13), and so are pictures, the chat's cards, and chat names and export. What is left is below, ranked. The numbered items under it hold the detail. Check the live code before starting any of these.

**1. Try it against the real models.** Almost everything since step 3 has run only against the stand-in model. This needs `ANTHROPIC_API_KEY`, and a key per image maker, on the live site or a test group. Nothing to build; anything that fails becomes a fix.
- Run the evaluation set live with `--trials 3` (item 51). The last live run was 23 Nov 2026 (27 of 27, one trial each), and its result files stayed on the owner's computer. The tasks added after it (rules on 24 Nov, recipes on 27 Nov) haven't run live. Pictures and the table, chart and diagram cards have no task.
- Then add the missing tasks: reports and schedules, new locations, purchase orders, tips and pay, `open_form` with values, and a conversation of more than one message (items 51, 53). (Built 23 Dec 2026, pepper.eval-missing-tasks, all but `open_form` with values, which Pepper session B adds: item 681. None has run live yet.)
- On the live site, watch:
  - an answer stream through the real nginx, and a chat moving to the main model (item 15);
  - web search on, off and on again in one chat (item 15);
  - the report tools, and tool search in each area (item 15);
  - the staff connector added in claude.ai and ChatGPT (item 15);
  - a real menu photo, a supplier PDF and an invoice through the readers (items 15, 31);
  - a few awkward rule sentences (item 62);
  - one picture from each maker, with and without pictures to work from (item 131).

**2. Owner decisions.** These need the owner, not code first.
- Whether the Privacy policy and Terms should name the image makers (OpenAI, Google, xAI), and how (item 131).
- The short list of reversible changes a group may let run as "Done, with Undo" without a card. This is decision 4, and it waits on reversal figures from the first customers (item 54).

**3. Small builds, about 15 to 45 minutes each.**
- **Downloads in the Macaroonie Office app.** Its web view has no download handler (checked: `office-app/` has none). So the chat cards' CSV, PNG and SVG downloads and the chat export may do nothing there. This is a shell / Office app task (items 131, 132).
- **Counting Pepper's work.** Give the `pepper.actions` report subject the card's class, whether it was edited, and `undone_at` (checked: it has none). Add a starter for approved, edited and rejected cards and Undo use (item 54). Add the median age of cards waiting For review (item 56).
- **Tool search hit rate** in `ai_requests`: each turn's `tool_search_tool_*` uses against the tools then called (item 51; checked: not counted).
- ~~**Search box in Earlier chats**, over the chats' names (item 132).~~ Built 23 Dec 2026 (Pepper session C; item 660).
- **Before and after on more cards**: `change_prices`, `update_supplier_price`, the rota, booking rules and staff details (item 54).
- ~~**Picture limits as a group setting**, and pictures counted in `addUsage()` (item 131).~~ Built 23 Dec 2026 (migration 396; item 661).

**4. Bigger builds.**
- **Forms that take Pepper's values**: cooking checks, a checklist, the cash-up, wages, sold out and a rota day. The cash-up's counts are measured values, so they need the "only from the person's words" check that temperatures have (item 53).
- ~~**From a chart card to a report or a dashboard**~~ built 23 Dec 2026 (pepper.chart-to-report); its limits are item 680.
- **Pictures**: change part of one (a mask), extend one, and make variations (item 131).
- **The registry behind the Confirm card and the audit entry**, as the strategy planned; only `what_can_i_do` reads it today (item 61).
- **Own fields on more objects** (bookings, dishes, orders), and more rule triggers and actions (item 62).
- **Web search extras**: where the person is, allowed or blocked sites per group, and reading one given page (item 15).
- **Memory across chats.** Left out of the Pepper-first plan (`docs/PEPPER_FIRST.md` section 9). It needs a design first.

**5. Checks never run.**
- **For review and Done by Pepper**: at 1015 px and on the phone (items 54, 56).
- **Filled forms**: in the phone app and on a real touch screen (items 53, 61).
- **Voice**: the venue's words as hints on a real Android and iPhone recogniser, in a noisy kitchen (item 58).

**Pepper work filed in other areas:**
- `outstanding/core.md` 57: shared devices and the person switch.
- `outstanding/shell.md`:
  - 49: deep links;
  - 50: the usage record;
  - 52: Home and the ask bar;
  - 59: the Office app on the iPhone, which needs the owner's Apple account;
  - 60: suggestions and Your sites.
- `outstanding/purchasing.md` 63: product codes and stock on hand.

**15. Pepper (AI assistant) — follow-ups** *(the review of 17 Oct 2026 lists more ideas: memory, streaming, voice, help-button prompts)*
- The report tools (13 Nov 2026) are tested only against a stand-in Claude: first real use, ask a few questions about sales in a fresh chat ("which dishes sold best last week?", "save that as a report", "share it with managers") and check each goes to the right tool, the cards say what will happen, and a starter page's chip reaches the answer.
- Tool search and the new tools are tested only against a stand-in Claude API (exact block shapes from the SDK 0.133.0 types). First real use: ask something in each area in a fresh chat and check the search finds the tool; then check an old conversation still replays after a deploy that changes tools (since migration 242 a chat whose tool list changed sends its earlier replies without their thinking, `thinkingFor()`, so this should hold; that rule too has only run against the stand-in).
- Web search in the chat (migration 242) is tested only against a stand-in Claude (block shapes from the SDK 0.133.0 types and Anthropic's web search documentation). First real use: switch it on for a test group, ask something that needs the web, and check the searches, the sources and the month's Web searches figure; then switch it off, send another message in the same chat (that request goes without the earlier search blocks and citations: the documentation doesn't say whether a history with them is accepted without the tool, so check this is), and on again. Open chats send their earlier replies without thinking once, on their first message after the deploy (no tool list was recorded for them). Not built: where the person is (`user_location`), allowed or blocked sites per group, web fetch (reading one given page), the newer tool versions with dynamic filtering, a cap on searches per person or group other than the allowance, source markers inside the answer (sources are listed under it), web search in the guest website chat (on purpose) or for apps on the staff connector (they have their own). Search results are input tokens for the rest of the chat, so a chat with searches uses more than its searches' 2,500 units each and moves to the main model sooner (`LONG_CHAT_TOKENS`). When Anthropic refuses the tool, each API process finds out by itself (the 10 minutes are per process), and later messages in that time say nothing about web search being unavailable. The words Pepper searches for leave the app; "never search for a person's details" is an instruction to the model, not a filter. Local info search captures use more of the allowance than before (their searches weren't counted).
- Rota tools change one week per call and don't edit shifts, roles, rota setup or tip pot setup; Cash tools don't edit Cash Recon settings, unsubmit a day, upload receipts or edit / delete an expense; order tools don't change ordering setup or promotions' content; venue tools don't change sittings, slot caps, tables or combinations; website tools don't edit pages, blocks or the theme. Those stay on their pages (`open_page` links to them).
- The MCP tool list is filtered by area (migration 179: `SECTION_MODULES` + `toolAllowed()`), not per tool: a person with View on one of an area's modules sees all its reading tools, some of which may still refuse. Access tokens can't be limited to one venue: many tools act on a booking, order or person by id without naming a venue, so a venue scope couldn't be enforced honestly without route-level work.
- OAuth sign-in for the staff connector (migration 181) is tested against the spec's flow (registration, PKCE, the Connect page, the token on the connector) but not yet with claude.ai or ChatGPT themselves. First real use: add the address as a custom connector in claude.ai and check it lands on the Connect page and connects. There are no refresh tokens: when the chosen 30-365 days are up the app asks to connect again. Registered apps (`ai_oauth_clients`) are never deleted. The login-return fix (`appState.returnTo`) was only tried with the harness's stand-in login, not real Auth0.
- Browser-based MCP clients from other origins: the global `@fastify/cors` handles preflight before the MCP routes' own `OPTIONS` handler, and in production only allows `*.{root}` origins. Server-side clients (claude.ai, ChatGPT) are unaffected.
- AI bookings follow the widget's path, so like widget bookings they get no reminder email (`scheduleReminder()` only runs on `POST /api/bookings`; staff AI bookings use that route and do get one).
- Deposit venues can't be booked through AI (same as the public widget): the tools send the guest to the website or phone.
- H&S tools don't edit setup (fridges, check times, sessions, checklist templates), delete readings, add per-task checklist notes, or touch purchasing; those stay on their pages. A temperature reading is replaced only by logging the same check again.
- ~~`override_limits` doesn't cover the booking window, the cutoff, blocked times or a specific table; those stay on the timeline.~~ Every limit since 11 Dec 2026; a table of the person's choice since 1 Jan 2027.
- Menu tools don't change dish photos, meal deal contents, print designs or print options, till fields, the tag list or variant groups themselves, and don't delete menus; those stay on the Menus pages. A menu read from a photo or PDF is only as good as the reading (the card lists every dish to check). Not yet tried against the real Claude API with a real menu photo.
- Purchasing tools don't delete anything (items, prices, suppliers and lists are switched off), don't reorder lists or categories, and don't download PO files. ~~An attached Excel file can't be imported~~ (2 Jan 2027: it can, 931). A price list read from a PDF or photo is only as good as the reading, so the import card's dry run is the check; not yet tried against the real Claude API with a real supplier PDF.
- Attachments: staff chats only (not the website chat; MCP clients send files through their own app). ~~Word / Excel / PowerPoint aren't read~~ (read since 2 Jan 2027, 931). Files are kept in Postgres (`ai_attachments.data`, bytea) for as long as their chat exists (chats idle past the tenant's retention are deleted hourly, migration 174); unsent uploads go after a day. Move to `storageSvc` if chats with files become common. Not yet tried on a real iPhone (HEIC conversion, camera input) or against the real Claude API with a large scanned PDF.
- Fair use and erasure (migration 174): unit weights are hard-coded in `usageUnits()` (`CACHE_READ_WEIGHT`), so an Anthropic price change needs a code change; the website chat has no per-guest cap (only the per-IP rate limit and the monthly allowance). Erasure finds a guest's details only as written on their customer row, bookings and orders (a first name alone, a phone written another way, a typo aren't found), can't reach an MCP client's own history (the person's AI app keeps its copy) and closes every chat it edits. A process that dies mid-turn leaves its chat busy for up to 90 s.
- Help answers search the Help page's words only (no synonyms beyond simple plurals): a question in other words than the guide's may miss; the index ignores the Docs page on purpose. The page note covers six pages (Timeline, Bookings, Rota, Food safety, Online orders, Cash Recon); other pages send only their address. Neither is tried against the live model yet.
- The 5-minute nginx timeout exists only once a deploy has run `ensure-nginx-ai-timeout.sh` (check `sudo nginx -T | grep -n "api/ai"`); a streamed turn doesn't need it (the 15 s heartbeat keeps any proxy's read timeout from firing), a JSON one still does.
- Streaming and routing are tested against a stand-in Claude that streams the API's event shapes, and in Chromium through the Vite proxy, not yet against the live API or through the real nginx. First real use: watch an answer stream on the live site (nginx buffering off), and check a chat that moved to the main model mid-way still answers with its earlier reasoning (the main model is documented to read the everyday model's thinking blocks; not measured here). The `HEAVY_TOOLS` list and `LONG_CHAT_TOKENS` are first guesses; watch the `AI chat moved to the main model` log lines to tune them. Prices in `PRICES` are copied by hand: a price change needs a code change.

**28. New location with Pepper — follow-ups** *(shipped with migration 186)*
- Tested only against a stand-in Claude that returns the answer schema; not yet against the live model. First real use: describe a real opening and check the scope picks a sensible location to copy, asks few questions, and the brief matches the cards.
- Not copied: menus that belong to the template location only (the new one uses the company's menus; a venue-only menu has to be copied on the Menus page), promotions limited to venues (the new location isn't added to them), kiosk designs and menu screen boards (company-wide already), Loyverse and GloriaFood links (follow-ups), staff from the template (only people named in the plan are added), team members' access, past data of any kind.
- A copy is a snapshot: later changes to the template location don't reach the new one.
- Create is one transaction; a very large template (thousands of tables, caps or pars) has not been timed.
- The opening isn't linked to Pepper's chat history: a plan made in the chat and one made on the page are separate openings unless the chat names the opening.

**31. Venue wizard, Brand & theme page, menus from files — follow-ups** *(shipped with migration 196)*
- Menu reading is tested only against a stand-in Claude; not yet with the live model and a real menu (photos of a printed menu, a long PDF, a handwritten board). First real use: read a two-page menu and compare every price. A menu over about 32,000 output tokens is cut off (the reply asks for a few pages at a time); there is no way to read a long menu in parts and join them.
- Migration 196 replaced every group's menu: Navigation designer changes and launcher tiles made before it are gone (pre-prod, accepted by the user).
- The brand reaches the live website only after Publish; the admin's card headers and the designers' Use the brand use the saved draft at once, so for a while the admin can show a brand the guests don't see yet.
- Use the brand on other designs saves designs one after another; a failure leaves the earlier ones changed (each row says which failed). Kiosk designs only change their brand colours and fonts, not their layout pictures.
- The wizard's own-look kit applies to the venue's web page only (not its kiosk designs or boards, which are company-wide).
- The wizard has no undo for settings saved in earlier steps other than changing them again; deleting a draft is the reset.
- (18 Dec 2026) The starting sets for New on Food safety and Checklists (`NEW_STARTERS`) are the same for every group, and the wizard has no editor for food safety, checklists or the team: they are changed on their own pages once the venue is open, or through Pepper's description. A group that wants its own starting set (from its busiest venue, say) would pick Copy.

**51. Measuring Pepper, step 0 follow-ups (Pepper-first, 22 Nov 2026; migration 271)**

Built (0b): `ai_requests`, one row per model call with what it was for, the model, tokens, units, an estimated cost in dollars and the time it took; report subject `pepper.requests` and the starter Pepper's cost by model. Not done:
- No median or percentiles: the report engine has sum, average, smallest, largest and counts, so "median response time" is the average and the longest for now.
- The cost is at the list prices in `PRICES` when the row was written: a price change later doesn't change old rows, and discounts (batch, an Anthropic agreement) aren't known. The time is the model call's only, not the whole chat turn (tools and the database are left out).
- The staff and guest connectors' calls (`addUsage()` with no model) aren't model requests and aren't kept: the model there is the other app's.
- Tool search hit rate: recorded since migration 397 (23 Dec 2026), per reply (`toolSearchCounts()`); see item 621 for its limits. The median time is in `pepper.requests` now (`median_time`).

Built (0c): the evaluation set in `api/eval/` (27 tasks, harness, `npm run eval [-- --live]`), proven in CI against the stand-in model. Not done:
- **Second live run, after step 3's fixes: 23 Nov 2026, 27 of 27 passed, $0.06, 147 s, 73 requests** (`live-2026-11-23T18-54-06-756Z.json`). One trial per task: run `--trials 3` before trusting a pass rate.
- **First run against the live model: 23 Nov 2026, 23 of 27 passed, $0.12, 153 s** (`api/eval/results/live-2026-11-23T15-33-53-425Z.json` on the owner's computer, not committed). How to run it: `eval "$(scripts/test-env.sh eval)"`, then in `api/` `ANTHROPIC_API_KEY=... npm run eval -- --live`. The four failures and what changed (Pepper-first 3f, 23 Nov 2026):
  - `fridge_reading` and `delivery_check`: Pepper opened the form (open_form) and told the person to fill it, instead of logging the stated values with log_temperature / log_delivery (a Confirm card). open_form's description and prompt line, the H&S paragraph and the two logging tools' descriptions now say: stated values of one check go to its logging tool; open_form is for filling the form yourself or many values at once, and with values it is the fallback when no single tool fits.
  - `book_table`: Pepper checked availability, then wrote the booking out and asked "Should I create it?" instead of calling create_booking. The staff prompt (`prompts.js`) now says to call the change tool as soon as the details are complete, and never to ask in text whether to go ahead.
  - `holiday`: Pepper's questions were fair (Jo works at two venues; paid holiday or unpaid time off is a real choice), so the task now names the venue and says "unpaid time off" (`api/eval/tasks/people.mjs`).
  - Not re-run after these changes: the owner re-runs `--live` after the merge. Tasks that fail for the harness (a check too strict about words) rather than for Pepper still need the reply and the cards in the result file read first.
- The tasks were written from the tools and the notes, not from real chats (there are none yet): replace or add tasks from the first real failures once staff use Pepper.
- One message per task in all 27; multi-turn tasks (Pepper asks, the person answers) are supported (`say` returns a list) but none is written. A "nothing" task passes when Pepper asks the right question, but whether it asked is not checked.
- Each trial empties the whole test database, so trials run one after another (no parallel trials).
- No task covers reports (`build_report`, schedules), new locations, purchasing orders, tips or pay: their end states take longer setups; add them next. (Built 23 Dec 2026: item 681.)
- The result files stay on the computer that ran them (`api/eval/results/`, not committed): no history of runs to compare against yet.

**53. Filled forms, step 3 follow-ups (Pepper-first, 23 Nov 2026; migration 275)**

Built: one form list (`shared/forms.js`), Pepper's values checked and marked in the sheet, the saved line with Edit on the chat card, drafts on the server, and the order, corrective action, H&S action and booking forms. Not done:
- ~~**Forms that take no values yet**: cooking checks, a checklist, the cash-up, the wages, sold out, the rota for a day and a booking's details (booking_change: Pepper's `change_booking` does that change with a Confirm card). The cash-up's counts are measured values, so filling them needs the same "only from the person's words" check as temperatures.~~ Closed 23 Dec 2026 (pepper.forms-take-values) for all but booking_change: see item 640.
- **The saved line**: ~~the rota for a day and sold out never report what was saved, so their cards get no line~~ (closed 23 Dec 2026: both report a line). The line is the browser's words of what its form saved (the routes did the saving); the server checks it is one line of the person's own chat, not what it says. A form saved while Pepper is still answering in that chat gets a 409 (busy), and the card says the line wasn't kept in the chat.
- **Measured values**: only digits (and "minus") in the person's message of this turn count; numbers in words ("six") and a reading said in an earlier message are left out, and Pepper says so.
- **The order form**: Pepper's items are matched by name on the list the person opens (exact, then starts with, then contains, one match only), in the browser; the server doesn't check the items exist, and Pepper can't pick the list. Names not on the list are listed above the lines.
- **Drafts**: only the five forms with `drafts: true`. A change typed in the last 800 ms before the tab is closed or the device sleeps may be lost (the draft is kept on the debounce or when the form closes in the app). A form for one record has its values used up after its first Save, so a second delivery or expense in the same sheet starts empty.
- **The step's measures are not recorded**: the strategy's "share of pre-filled fields saved unchanged", time per task through a filled form and changes reversed within 24 hours need a record of what Pepper placed and what was saved (the usage record or `ai_requests` don't hold it).
- **Checked in a browser at 1280 px only** (delivery: values, marks, OK, a change, the draft through a reload, Save, the line, reload, Edit; H&S action, order, corrective actions and a new booking opened with their marks). ~~Not checked: booking_change's window, the phone's Today and the phone app at phone width, a touch screen (the grids' keypad with a Pepper reading).~~ Checked 23 Dec 2026 in the harness at 390 px with touch (item 642); a real touch screen is left to the owner.
- **Not run against the live model**: whether Pepper passes `values` well (and only what was said) is for the next live evaluation; ~~no evaluation task covers `open_form` with values yet~~ seven tasks since 23 Dec 2026 (`api/eval/tasks/forms.mjs`), run against the stand-in only (item 641).

**54. Action registry, Undo and Done by Pepper, step 4 follow-ups (Pepper-first, 23 Nov 2026; migrations 276, 277)**

Built: a class on every tool (101 staff change tools: 24 reversible, 59 consequential, 18 destructive; 97 of them with a Confirm card), preconditions on 9 tools, allergen calls escalated to destructive; cards with before and after on 6 tools, fields changed in place on 6, a typed word for destructive cards and never a spoken yes; one write per card; Undo on 6 reversible tools for 10 minutes; the Done by Pepper page. Not done:
- **"Done, with Undo" without a card** (decision 4): every change still waits for Confirm. Moving a group's short list of reversible tools to run straight away needs the reversal figures from first customers, a per-group setting and the list chosen by the owner. Never money, pay, prices, allergens, deletions or anything about a person.
- **Reversible tools without Undo**: log_temperature, log_hold_check, log_cooking_check, log_delivery, add_corrective_action (a food safety record: deleting a reading needs Manage and leaves a hole in a compliance log; logging the check again replaces it), add_hs_action and complete_hs_action (deleting an action needs Manage; reopening one has no route), run_local_capture and reload_screen (nothing to put back), report_issue and request_feature (a ticket the platform sees at once), build_report, copy_report and export_report (Undo would delete a report or file: decide whether that is wanted), order_form and the three new-location planning tools (drafts with no card). Consequential and destructive tools have no Undo in this step.
- **Undo's limits**: set_sold_out's Undo puts a dish that was sold out "today" back to sold out until the end of the day it is undone on (the same day within 10 minutes, except across midnight). An Undo finds a change made since by someone else only where the route refuses it (a checklist task already unticked: Undo says so); the banner, the pause and a dish's sold-out state are put back as they were before Pepper, over anything changed on the page in between. Undo is offered only in the chat the change was made in and on Done by Pepper, to the person whose chat it is; a manager can't undo someone else's change from there (on purpose).
- **Before and after**: on set_sold_out, pause_online_orders, set_website_banner, switch_promotion, change_booking and update_guest_details, and since 23 Dec 2026 on change_prices, update_supplier_price, set_rota, update_booking_rules, update_staff_member and set_staff_leaving (update_customer and update_dish still say "from → to" in their lines). What is left is item 620.
- **Editable fields**: only create_booking (time, party size, notes), change_booking (time, party size), add_booking_note, add_expense (what, amount), log_temperature (reading, what was done) and add_local_event (title, time). Lists (dishes, order lines, rota changes) are not editable on the card. A changed reading is the person's own, typed on the card.
- **The typed word** is the guest's or customer's surname (update_guest_details, update_customer, anonymise_customer) or CONFIRM. Staff tools use CONFIRM; a staff member's surname would be closer to the spirit of "a named sign-off". The word is a deliberate pause, not a secret: the card shows it.
- **Idempotency covers the chat only**: the card is the key. A staff connector (MCP) call has no card, so an app that retries a call runs it again; a key on the connector needs the MCP client to send one.
- **Done by Pepper**: 200 rows per view; no paging, no search, no filter by person (decision 8 is about ranking; a person filter for multi-site managers is in the strategy's For review and can follow). Rows from before migration 276 have no card, person or venue: they show under a person's own only when their email matches. The "Waiting" tab of For review (unanswered cards, drafts) is step 5. Checked in a browser at 1280 px only, not at 1015 or phone width, and not in the phone app.
- **The step's measures**: the mix of approved, edited and rejected cards is the `pepper.cards` subject and the starter Pepper's cards: approved, changed and turned down (23 Dec 2026); `pepper.actions` reaches each card's class, edited and undone time through its Card link. The share of change tools with a working Undo is still not reported (it is a fact about the tools, `UNDOABLE`, not rows).
- **Not run against the live model**: whether Pepper still calls the change tools well with preconditions added to their descriptions is for the next live evaluation (`npm run eval -- --live`). The evaluation harness types a destructive card's word as the person would.

**56. For review and Pepper's task tools, step 5 follow-ups (Pepper-first, 23 Nov 2026, migration 279)**

Built: unanswered staff cards wait 7 days (not 30 minutes) and are approved later through their own Confirm; the For review page (Waiting: the person's cards, supplier orders to approve or send back, invoices read and not booked in; Done by Pepper); Approve all for reversible cards of one kind; Home's slot; `my_tasks`, `snooze_task` (Undo), `skip_task` (a reason), `assign_task`; the task list in `day_briefing`; two eval tasks. Not done:
- **Drafts the readers make**: a price list read from a file and a menu read from a photo are not kept anywhere (the person checks them on the page while they are read), so they can't wait For review; only invoices read for a delivery are (`purchase_invoices` with no `applied_at`, 14 days). An invoice has no Reject (deleting the reading would leave its files); a reading for a delivery without an order isn't listed until the delivery is saved.
- **Supplier orders are approved on their page**, not in place: approval places purchase orders (money), and the page shows the lines, suppliers and delivery days to check. Send back (with a note) works from For review.
- **Cards waiting long**: a card confirmed days later runs with the input it was made with; its tool checks again (a booking that moved, a dish gone), but the card's before and after are as they were when it was made. A chat deleted (or past its retention) takes its cards with it. A card in a closed chat isn't listed.
- **Approve all** runs one confirm per card, one after another, from the browser; it stops nothing if one fails (each says how it went). Same tool means "same kind"; a manager can't approve another person's cards (cards belong to their chat).
- **Edit** opens the Pepper page at the card's chat (the remembered chat) rather than the drawer.
- **Pepper's task tools** name tasks in words; a task whose title shares no word with what the person said isn't found (Pepper is shown the list). The tools don't offer "done by hand" (MANUAL_DONE_KINDS) or bring back a skip; `my_tasks` doesn't take a list of venues (one venue a call). Not run against the live model: the two eval tasks are proven with the stand-in model only.
- **The step's measure** "median age of items waiting": counted for Pepper's cards (`pepper.cards`, `median_wait`, 23 Dec 2026). Supplier orders, invoices and captures waiting aren't in it.
- Checked in a browser at 1280 px (a waiting card approved, the Done tab, the menu link), and on 23 Dec 2026 For review and Done by Pepper at 1015 and 390 px with touch (no side scroll, nothing spilling out of a card, targets 48 px after Done by Pepper's filters were fixed). The phone app (/mobile) still has no For review or Done page: at 390 these are the office pages in a phone's browser.


**58. Capture to For review and the venue's words, step 6b and 6c follow-ups (Pepper-first, 24 Nov 2026, migration 281)**

Built: a Capture button on the phone's hub and Today (a photo through the chat's upload checks, a voice note's words, a typed line), kept with who, when and the venue; For review lists captures with Open in Pepper (a new chat with it attached) and Dismiss; no model call until opened. `GET /api/ai/venue-words` and `snapToWords()` for dictation, talk mode and the voice note; the Office app's recogniser gets the words as hints.
- **One photo per capture**, images only (no PDF: a capture is a phone photo); the photo is the chat's 5 MB image limit after `prepareFile()` shrinks it.
- **Who sees captures**: the account that made it and Pepper managers. On a shared device every capture belongs to the device's account (`user_sub`) with the person's name, so the person can't find their own capture later from their own phone unless they manage Pepper.
- **The capture button is on the phone pages only** (the office has the chat's own attachments); For review is an office page, so captures are opened at a desk (Open in Pepper from the phone's For review would need a phone page for it).
- **The venue's words**: dishes come from published menus' draft tables (names, not the live release); words are per venue or all the group's, capped at 300 (fridges and hold stations, then suppliers, staff, dishes). Single words under 7 letters only match exactly, so a short staff name misheard isn't put right. The browser's Web Speech API takes no hints. The step's measure "share of voice entries corrected before saving" isn't counted.
- **Not checked on a phone**: the hints on a real Android 13+ or iPhone recogniser, and whether the snap helps in a noisy kitchen (docs/PEPPER_FIRST.md 4.7's trial).

**61. The registry, the catalogue's context and plain forms, step 8A follow-ups (Pepper-first, 24 Nov 2026, no migration)**

Built: the object registry (`shared/registry/`) with `what_can_i_do`; synonyms, instructions and examples on 54 catalogue fields and figures, used by the matchers, with "not covered" for a topic no report holds; the plain renderer and four forms drawn from their route's schema (new supplier, staff member, expense, closure).
- **The registry has no Confirm card or audit use yet**: the strategy's "from that one record come the Confirm card, the audit entry, the tool description and the why-not message"; only the why-not (what_can_i_do) reads it. Idempotency keys per action are not declared (a card is its own key, step 4c).
- **Some objects group several report subjects** (a check holds lines, voids, payments, discounts; a dish its tags and options): a record names one table, the object's own. Objects with no Pepper tool (tables, loyalty members, devices) say so; the page is the way.
- **"Not covered" is decided by words**: a topic none of whose words any subject has. A question that shares a word with a subject but asks for something else ("carbon footprint of deliveries") is passed on with `not_found` for Pepper to judge, which only the live model can (the evaluation set's `not_in_reports` is the all-missing case). The live run of the two new tasks hasn't been done (it needs `ANTHROPIC_API_KEY`).
- **Synonyms cover 54 fields**; the rest of the catalogue has none. Examples are shown on a subject's own figures only (not on linked things), to keep the smart builder's slice short.
- **The plain expense form has no receipt reading**: the photo is attached after the save (`attach`), but Pepper doesn't read it there as the Cash Recon page's Add expense and the phone's Expenses page do; those two keep their own add forms (with the reader), so adding an expense has three forms until the renderer takes a read photo.
- **Plain forms add only**: changing a supplier, staff member, expense or exception stays on the hand-built panels (the Supplier drawer's details, Staff's editor, the expense row editor, the exception card). Staff per-shift rates, supplier delivery days and venue settings are set after adding (`leave`).
- **A pick from the group's list (a role, an expense category) is matched by name in the browser** (exact, then contained): a name that fits none stays empty without a word to Pepper; the card shows Pepper's name.
- **`group: true` forms (a supplier) open at the first venue** when Pepper names none; the venue isn't used, but the card still names it.
- Browser check at 1280 px (Chromium, the harness, the stand-in model): New supplier from Pepper and from the Suppliers page, a closure from Pepper and the Schedule page's New exception, an expense from Pepper above the day's list, the Staff page's Add staff; the three pages' forms at 1015 px for sideways scroll only. Not checked: the phone app, a tablet's touch, the live model choosing open_form for these forms.

**62. A group's own fields and rules made from a sentence, step 8B follow-ups (Pepper-first, 24 Nov 2026, migrations 285, 286)**

Built: custom fields on customers, staff members, suppliers and inventory items (Settings, each one's page, the new supplier and staff forms, reports, Pepper's change tools by name); rules from a sentence (four triggers, two actions, the never-list refused, a daily cap, run as the person who confirmed them).
- **Custom fields on four objects only**, no per-venue fields, no field on bookings, dishes or orders. A field's type can't change once made (values are stored by key; add a new field). Changing a choice list leaves older values as they were: they still show and report as text, and are only checked again when that row's own fields are saved.
- **Required means required where the fields are drawn**: the new supplier and staff forms, a page's own-fields card, the Inventory page's New item (since step 9d) and Pepper's add tools. Rows made elsewhere (a booking's guest, a price list update) start without them. ~~The customer and inventory imports don't take own fields.~~ Closed by step 9d (24 Nov 2026): both imports fill own fields from a column headed with the field's label; a required one is never required on an import (the result counts the new rows without it), so imported rows can still lack one until they are next saved on their page. The inventory import takes them only for inventory items, not for the suppliers it makes; the staff and supplier lists have no import.
- **Reports**: an own field is a field of its subject, not a filter preset or a measure; a number field can't be added up (`adds` isn't set), only listed, grouped or filtered. The smart builder and find_fields see them by label (no synonyms). A report saved with an own field that is later deleted stops running with "no such field".
- ~~**Pepper learns the field names from what_can_i_do or a refusal**~~ Closed by step 9e (24 Nov 2026): the labels, types and choices are in a new chat's system prompt and the staff connector's instructions (per group, by what the person can view, clipped). Left: a field added or renamed mid-chat reaches Pepper from the next chat; past 1500 characters the list is cut and points at what_can_i_do. The live model's use of them is unmeasured.
- **Rules: four triggers and two actions.** A reading out of range comes only from fridge and freezer readings (not hold or cooking checks); an order "placed" is each new purchase order on submit (not a request for approval, and nothing stops the order: "ask the owner to approve" is a notice, not an approval step, see the approval note in `outstanding/purchasing.md`); a task late is judged by the notices sweep (every few minutes, only for groups with a venue); a review is a manual one or one recorded by Pepper or Claude in Chrome (not the CSV import or a scrape). More actions (pause online orders, mark sold out, a report sent) are possible within the reversible list but not offered.
- **A rule's notice reaches only people with the app's notices on** (push devices): nobody else is told, and the run still counts as done (its message says it reached no one). ~~A notice's text may carry an order's total~~ Closed by step 9a (24 Nov 2026): people without View on Purchasing setup get the text with "(amount not shown)" in place of `{total}`. Left: a figure typed into a rule's text by hand (not `{total}`), or a total said in a notice Pepper sends from the chat, isn't caught; a group's own role is judged by its own permissions as anyone's.
- **Runs as the person who confirmed it**: if they lose the permission or leave, the rule fails (recorded) rather than moving to someone else; nobody is told. A rule changed by someone else still runs as its maker. ~~There is no edit~~ Closed by step 9a (24 Nov 2026): Settings' Change panel and `change_rule` change a rule in place (not its trigger or action, which a new rule does), and Undo on `make_rule` takes a new rule away (switched off if it has run). Left: a rule's runs aren't undoable from Done by Pepper (an H&S action is completed or deleted on its page); Undo of `change_rule` doesn't exist (consequential: change it back).
- **The cap counts runs per rule per day at the event's venue** (a day by the venue's clock, a task's by the feed's day); capped events are recorded but not offered later.
- The live model has not read a sentence (the stand-in did, in the tests, the evaluation set's `rule_from_sentence` and the browser check): its reading of awkward sentences ("if a delivery is short", "every Monday") is unmeasured.
- ~~Browser check at 1280 px only~~ Step 9 (24 Nov 2026) checked Settings' Rules list with the edit panel open, the Inventory page's New item with a required own field and the Stock tab at 1280 and 1015 px (Chromium, the harness): no sideways scroll, every control in the panel 48 px. Left: the phone app and a tablet's real touch weren't checked; change_rule, stock_on_hand and count_stock haven't been run by the live model.

**131. Pictures from image makers and the chat's cards, follow-ups (5 Dec 2026, migration 336)**

- **No editing or variations**: Pepper can work from up to 3 pictures (attached in the chat or in the Media library, ChatGPT and Gemini only, since 5 Dec 2026), but can't change part of one with a mask, extend it, or make variations of a picture it made.
- **Pictures to work from, limits** (5 Dec 2026): no Grok (its API draws from words only; a Grok first choice hands a picture with references to ChatGPT or Gemini); no picture from a website page's address, a menu's dish photo by its dish name, or a picture Pepper made earlier in the chat unless it is named from the Media library; an attached picture is the person's own, so an AI app on the staff connector can only name Media library pictures; a Media library picture is found by its file name only (newest 2,000 pictures), not its alt text or category. The references sent are prepared at 1536 px at most, so fine detail in a big logo may be lost.
- **Grok's shape is in the words only**: its images API takes no size, so a wide or tall picture from Grok may come back square.
- ~~**Picture limits are fixed**~~ (23 Dec 2026, migration 396: the group's settings `pictures_per_person` and `pictures_per_day`, and each picture in `addUsage()` under the channel `pictures` with a cost; follow-ups in item 661). Still counted in `ai_images`. Over the staff connector a confirm tool runs without a card (as every confirm tool), so only these counts stop an AI app.
- **The real makers haven't been called from a test**: the shapes were written from each maker's published API and checked against the stand-in (`fake-image-makers.mjs`), the edits form and Gemini's picture parts included. The first real key per maker should be tried on the live site.
- **The Media link says nothing when the picture has gone**: a picture deleted or moved to another category since opens the category with nothing selected. On the phone the link opens the office Media page, which is laid out for 1015 px and up.
- **Tables, charts and diagrams aren't saved anywhere but the chat**: no "save as a report" or "add to a dashboard" from a chart card, and a table's figures are what Pepper passed in, not re-read from a report. (Built 23 Dec 2026 for a table or chart of an ask_data or run_report answer: item 680. A diagram, and figures Pepper worked out, still stay in the chat.)
- **Diagram layout is layered, down or across** (`direction`): no groups, swimlanes or boxes inside boxes; 40 boxes and 60 arrows at most.
- **Markdown tables in answers**: `:---:` is drawn right-aligned, `|-|-|` (single dashes) isn't taken as the rule row, rows past 100 are dropped without a note, more than 12 columns stays as text, and a second table in the same paragraph stays as text. Pepper is told to keep markdown tables to five rows and four columns.
- **Table cells**: a percentage column's decimals are set per cell (4.7% beside 4.75%); a figure written the continental way ("1.234,56") is read as 1.23456.
- **Wide tables on a phone**: the first column scrolls away with the rest, with no hint that the table scrolls sideways.
- ~~**Downloads in the Macaroonie Office app**~~ (23 Dec 2026: the cards save through `saveFile()`, the app's share sheet; needs a new build; shell item 662).
- **A picture's download on S3 without CORS** falls back to opening the picture, which a browser may block after the wait.
- **Two platform admins making different makers first choice at once**: one save fails on the unique index (a retry works).
- **The legal pages don't name the image makers**: the Privacy policy's providers table and Terms 9.1 name only Anthropic for AI. A group's key is its own account with OpenAI, Google or xAI (as the services a customer connects under Terms 10.3), and Pepper sends that maker the instructions it wrote. The owner to decide whether the pages should name them, and how. The delete-account page and Privacy 9 do say how long a picture's instructions and who asked are kept.
- **No cross-tenant sweep rows for `ai_image_keys` / `ai_images`**: making them through the API needs a maker to answer, and no route takes their ids; `pepper-pictures.test.mjs` checks the other group sees and uses none of them.

**132. Chat names and export, follow-ups** *(noted 5 Dec 2026)*

- **Markdown only**: no PDF or Word file, and no export of several chats at once. Pictures are links to the group's address, not inside the file, so a picture deleted from the Media library leaves a broken link.
- **Times in UTC**: the file's "Exported on" line is UTC, not the venue's time zone, and the turns carry no times of their own.
- ~~**Downloads in the Macaroonie Office app**~~ (23 Dec 2026: Export goes through `api.download()` and `saveFile()`; shell item 662).
- **Staff chats only**: the website chat (guest_chat) and the AI apps on the connector have no names or export. ~~Chat names aren't searched~~ (23 Dec 2026: Earlier chats has a search; item 660).

**138. The group's name in Pepper, follow-ups** *(noted 6 Dec 2026, business names pull request 7)*

- **Chats keep the name they started with**: a staff or website chat stores its instructions once (the prompt is never re-rendered, so the cache and earlier thinking hold); after a rename only new chats use the new Brand name. Staff can start a new chat.
- **find_restaurants looks at 200 venues at most before the names rule** (`SEARCH_ROWS` in `ai/tools/guest.js`): SQL matches the raw names (an Account name behind a Brand name, a location's Site name with its own look off) as well as the real ones, ordered by venue name, and the rule then drops those. Only on a platform with more than 200 venues matching a short word, most of them that way, could a real match be missed. If that becomes likely, match the rule's names in SQL from a column the rule keeps up to date, rather than copying its fallback into the query.
- **Guests' AI apps don't search the Legal business name**, a past name, or the Account name once a Brand name is set (decision 10): a group whose guests know it by its company name puts that name in its Brand name or a venue's name.

**197. Backlog tools for platform admins, follow-ups** *(noted 15 Dec 2026, no migration)*

- **Built (15 Dec 2026): adding, moving and editing items** (`add_backlog_item`, `move_backlog_item`, `update_backlog_item`, confirm tools with Undo; history). What is left of it:
  - **Deleting an item is not built**: platform admins delete on the Backlog page. It would be a destructive confirm tool calling `DELETE /api/backlog/:id`, with no Undo (the route can't bring an item back).
  - **A place between two items that share a sort order can't be reached in one move** (`moveOrder()` refuses it and names the nearest places). Items made on the Backlog page and promoted issues and feature requests all start at sort order 0, so a column is often all ties and only its top and bottom are reachable; renumbering the column (0, 1, 2 in board order) before a move would reach every place, but that changes every item in the column and isn't one Undo.
  - **The Backlog page's own quirks, seen while building** (core's page and route, not changed here): a new item from the page goes in at sort order 0 (the top of its ties, the board's order then puts it last among them by when it was made); ~~a drag down within one column lands one place higher than dropped, as the page sends the index of the item dropped over and the route makes room before it~~ (put right 23 Dec 2026, Counter step 8: `movesFor()`); and the move route shifts the column before it finds out the item doesn't exist (a 404 still commits the shift).
  - **Their audit rows belong to no group** (`tenant_id` null), so no group's records show them, and nothing shows them yet: there is no platform view of Pepper's changes to the board. `cleanUpAi()` (`ai/erase.js`) clears a row's input and result after 365 days one tenant at a time, so these rows (titles in their input and result) are never cleared; the platform's own board isn't personal data, but a platform clean-up pass would cover them (and guest rows with no tenant, if any).
  - **The card stays in the platform admin's chat in the group it was made in** (`ai_pending_actions` is per tenant), as the reading tools' answers do; only that person's own chat shows it.
  - **Undo of a move is refused whenever the item's sort order changed**, also when another item was only moved in above it (the move route shifts it), so it never puts an item back over a change it can't see.
  - **A long description shows whole on the change card, but as one paragraph**: the card's Before and After lines (`BeforeAfter` in `ActionCard.jsx`) don't keep line breaks, and both are capped at 20 lines, so a description is one line each. A card that marks what changed inside a long text (or keeps its paragraphs) would be easier to check; not built.
- **A platform admin's tools are in one restaurant group at a time.** The connector and the chat are per tenant, so the Backlog tools sit in whichever group the admin's token or chat is for; the board itself is global, so the answer is the same in each.
- **The list is capped at 50 items** (`MAX_LIST`), with the number left out said; there is no paging, so a long column is read by narrowing (type, priority, label, words).

**199. A role's description and pages suggested to a role, follow-ups** *(noted 15 Dec 2026, no migration)*

- **Not built, by the owner's choice (15 Dec 2026)**: Pepper setting a person's own pins from a role description, setting pins for everyone in a role, and recommending pages in the chat only. Each would be its own tool in `ai/tools/roles.js` (own pins through the person's Home pins route; pins for a role would need a route that writes other people's pins, which doesn't exist).
- **The Access page doesn't see Pepper's save until the role is opened again**: since the fix round (15 Dec 2026, core's role editor) its Save changes sends the description only when the box was changed there, so Pepper's stays; if the owner had typed in the box too, their words are saved over Pepper's (what they see is what Save keeps; core's item 198). The page could refetch the role when Pepper's card is confirmed.
- **Pepper writes paragraphs and lists only**: no bold, italic, underline or headings in what it saves (`descriptionDoc()`); those are for the editor on the Access page. Neither makes links: the editor has no Link extension, though `cleanRichText()` would keep one sent by the API. Two numbered lists with only blank lines between them become one list (`descriptionDoc()` carries a list past blank lines so a pasted job description doesn't number every item 1); a line of words between them parts them.
- **A suggestion carries the page alone**: the route also takes a venue, a tab and signing with the role's name (`sign_as`), which the tool doesn't offer; it always signs with the person's name.
- **Only pages in the suggester's own menu**: the route's rule, so a page the role has but the owner hid from their own menu can't be suggested, by Pepper or on the Navigation page.
- **The limits are copied, not imported**: `NOTE_MAX` (140) and `TEXT_MAX` (6000) in `ai/tools/roles.js` repeat `NOTE_MAX` in `services/suggestions.js` and `ROLE_DESCRIPTION_CHARS` in core's `routes/access.js` (the routes check them again); moving both to `shared/` would keep them as one.
- **Core's item 198, first point** (Pepper's side is the next pull request) is done with this one; core's file is left to core.
- **An office person switched in on a shared device is judged by `ctx.principal.acting`** (fix round, 15 Dec 2026): `ownerFirst()` reads the account's role from `GET /api/me` and the person's from the chat's principal, as `requireRole()` reads `req.acting`; no test covers the shared-device case (the route refuses it at Confirm in any case).

**218. Guest chat menus, follow-ups** *(noted 16 Dec 2026, no migration)*

- **A dish with none of the 14 allergens can't be marked so**: the menu records allergens a dish has, never "checked, none", so such a dish always reads "no allergen information online" to guests and is left out of an avoid search. A per-dish "allergens checked" mark (the menus area's, with the matrix) would let the guests' `find_dishes` say "none of the 14 recorded" for it. The recipes area's allergen check (`allergen_checks`) is a staff check of the declaration against recipes and isn't used for guests.
- **No link to the site's menu page**: the tool gives no menu link (decision 6 left it out unless easy and certain); a site's menu page can be a page, a block on the home page or a location's page.
- **Spicy is read from tag words**: `spicyTags()` takes dietary tags whose code or label says spicy, hot or chilli, or with a chilli glyph; a group that marks heat with a word not in `SPICY_WORDS` ("Heat 3", "Kick", a pepper glyph) gets "no spicy tag" for mild ("Thai hot" and "2 chillies" are read as spicy). A tag kind or flag for heat on Menus → Allergens & dietary would make it certain.
- **A tag that only starts with the guest's word isn't the wish** (review fix, 16 Dec 2026): "Vegan on request" or "Gluten free option" is never read as vegan or gluten free (the word comes back `not_understood` and the model asks); a group whose only vegan tag is worded that way gets no vegan answers until it adds a plain Vegan tag. A vegan wish isn't also checked against milk and eggs: a dish tagged Vegan is taken at its tag.
- **A dish with option-level allergens isn't covered**: allergens are on the dish; a choice that adds one (a prawn choice adding crustaceans) is only as good as the dish's own tags.
- **Prices are in pounds** (`money()`), as the staff menu tools show them; a venue in another currency shows the pound sign.
- **A bare "nut" avoids peanuts too** (integration round, 16 Dec 2026): `readWants()` adds the peanuts tag when the guest's word or the tag is a bare nut ("nut allergy", "no nuts", a Nut free tag), so a peanut dish is never offered for it; "tree nut" stays tree nuts only. A guest who only means tree nuts sees fewer dishes, which is the safe side.
- **Core's item 210, third point** (Pepper's Help on the role editor) and **website's item 211, the Help point** (Pepper's Help on the chat's Confirm window) are done with this one; their files are left to their areas.

**304. The booking change code email on the designer: follow-ups** *(noted 16 Dec 2026, Emails PR 6, no migration)*
- If the email can't be drawn at all (a throw in `designToMjml()` or MJML, not a markup slip, which is logged and sent), `sendCodeEmail()` throws before it sends and no `email_log` row is written (the old inline HTML always logged one); the throw reaches `requestCode()`'s warning only. The same holds for the order emails (PR 2's worker).
- The guest is never told the send failed: `requestCode()` sends fire and forget and the chat gives its one generic reply whatever happened (as before, so a reference and email can't be tested through it). A failed send shows on the Emails page's sent list and in Email monitoring only.
- The Emails page's sent list shows the type as written, `ai_access_code` capitalised ("Ai_access_code"); a readable name there ("Booking change code") is the emails area's (`EmailTemplates.jsx`).
- The kind has no booking date, time, covers or reference field: the words can't say which booking the code is for. Add fields to `shared/emails/pepper.js` (`fieldsFor()` from the booking) if owners ask; the code itself stays in the details only.
- The kind is grouped under the assistant's staff name (Pepper) on the Emails page, while the email's built-in words and the guest chat say "an AI assistant"; a group that changes the words should keep the assistant unnamed to guests.

**390. Ask Pepper now: limits** *(noted 19 Dec 2026, task #269, no migration)*
- **Not tried on a phone or with the live model**: no evaluation task in `api/eval` for a capture asked at once; the browser check ran against the stand-in model only.
- **The chat is the only record**: nothing is kept on For review, so someone who manages Pepper doesn't see a capture asked at once unless they read that person's chat.
- **No offline queue**: without a connection the upload fails and the window says so; Keep for review fails the same way.
- **Closing or leaving while it sends drops the photo**: the upload is deleted and nothing opens; the person takes it again.
- **A first send that gets no answer from the server** puts the line back on the chat's box but not the photo (`ChatView` discards files after an error with no status, as for any message).
- To try on a phone with today's Office build: Ask Pepper now from Photo, From phone and a shared picture; Pepper's Attach with two pictures and a PDF; Pepper's Camera with and without the camera permission (the web view's file chooser, read in react-native-webview 14.0.1's Android source, not tried).

**391. What Pepper can't do from a capture yet** *(noted 19 Dec 2026, task #269)*
- Book a purchase invoice: `purchase_invoices` is written only by the Receive page's `POST /api/ai/invoices/read`; Pepper says what it read and offers Purchasing (`open_page` "purchasing", where Book in delivery on the supplier order reads it; "invoices" alone finds For review).
- Log waste or an H&S action on the day a capture was taken: `log_waste` (no `wasted_at`, though the route takes one up to `COUNT_BACK_DAYS` back) and `add_hs_action` (`logged_date` always today) record today; the Captures paragraph tells Pepper to say so. Deliveries and expenses take the capture's day.
- Put the receipt photo on the expense it adds (`POST /:venueId/cash-recon/expenses/:expenseId/receipt` is the page's).
- Put the photo on an H&S action (`attachment_media_id` is a Media library item).
- Tick a paper checklist from a photo.
- Log a temperature read off a picture (a thermometer, a probe display): the owner question of the design, built as recommended (not now): Pepper is told a measured value and a delivery's checks come only from the person's own words (the H&S note "Never make up a temperature", the Captures paragraph). Revisit after a live try.
- **That rule is the prompt's only, and the card is the one check** (corrected 19 Dec 2026, review SEC-2): `checkValues()` guards `open_form` alone (`ctx.said`). `log_temperature`, `log_hold_check`, `log_cooking_check`, `log_delivery` (`product_temp_c`) and `receive_delivery` (`chilled_temp_c`, `frozen_temp_c`) take a temperature unchecked, and the delivery checks (packaging, damage, quality, temperature, accepted) default to true when left out, so a card can show "Packaging, damage, quality and temperature OK" nobody said; `log_delivery` is a check card a till PIN confirms on a shared device. To enforce it: a said-check on the measured fields of a model-proposed call in `handleToolUse()` (`ai/chat.js`, before `describe()`, so the card's own edits and the connector stay as they are), over the person's messages in the chat rather than this turn only (a reading said one turn before is common, and the capture line's date and time are numbers too), with `pepper-voice` (a card for "log it") and `pepper-eval`'s made-up reading task changed to match; and the delivery checks required, or shown as not checked, instead of defaulting to OK.

**392. Several pictures or a PDF shared to the Office app, straight to Pepper** *(noted 19 Dec 2026, task #269; waits on shell's item 67, a new Office build)*
- Until then Pepper's own Attach takes several pictures and PDFs, and the app's share keeps the first picture for Capture.
- When it is built: the page's bridge posts `args || {}` and `makeHandler()` hands `msg.args` on, so a file call takes `{ index }`, never a bare number (0 would arrive as `{}`); one file per bridge reply (a 5 MB picture is 6.7 MB of base64 in one `injectJavaScript`); five 5 MB files are more than a chat takes (`MAX_CONVERSATION_BYTES`, 20 MB); the hub's `shared-no-capture` says "A picture was shared". `office-app/App.js` is hub's in `areas.json` and `admin/src/lib/officeApp.jsx` shell's.
- Also later: Capture's files mode, `takeShared()` for files, the app's intent filters for PDFs and several files, `expo-file-system` as a direct dependency, `share.file({ index })` (about 60 minutes for the app and 20 for Capture's files mode, plus the owner's build); Keep for review with several files or a PDF (a migration, the route, For review, Open in Pepper); Ask Pepper now also leaving the capture on For review; sharing to the iPhone app.

**395. Slide decks: sharing and finding** *(noted 19 Dec 2026, migration 363, task #270)*
- Share a deck with a colleague, or by a link that needs signing in.
- "Your decks" across chats, with search.
- Keeping a deck longer than its chat (today it goes with the chat: Delete, the clean-up, erasure).
- Managers seeing their staff's decks.
- A "newer version further down" line on an older version's card.
- More decks in one chat: earlier versions' and refused calls' inputs shortened in the replayed history, so the 160 KB budget (`CHAT_DECK_BYTES_MAX`, which counts every make_deck input in the chat's history) can grow.

**396. Slide decks: look and layouts** *(noted 19 Dec 2026, migration 363)*
- Brand fonts embedded as data: `fontsAsData()` is vouchers' private `voucherPrint.js`, so vouchers must first move it to `shared/` or make it public. Today a deck uses the font names with system fallbacks.
- A dark look.
- The group's language in `lang` (always `en` today).
- Speaker notes.
- More layouts (a quote, two columns).
- Swipe between slides on a phone.
- Chart labels sized for a slide through a size option in `drawChart()` (reports' `shared/reports/chart.js`): today a slide's chart is drawn 560 wide so its 12-unit labels scale less, and on a phone card they are still small.
- The Office app turning to landscape for full screen (expo-screen-orientation) instead of the slide turned on its side; a browser check on a real iPhone and iPad of the turn line.

**397. Slide decks: pictures** *(noted 19 Dec 2026, migration 363)*
- Picture slides from the Media library and this chat's attachments, by name: `referencesFor()` takes 3 and isn't exported, so a deck needs its own picker.
- A `find_pictures` tool.
- Dish photos by dish name.
- Built pictures (the logo today) cached instead of resized on every GET.

**398. Slide decks: print and files** *(noted 19 Dec 2026, migration 363)*
- A Print button: a print frame needs `allow-modals`; check `print()` from a frame on an iPhone.
- Save as PDF through `htmlToPdf()` (reports, public; one PDF at a time machine-wide).
- ~~Download~~ and print in the Office app (with 131, 132). Download built 23 Dec 2026 (the share sheet; shell item 662); print isn't.
- A `.pptx` export.
- Emailing or scheduling a deck.

**399. Slide decks: trust and richer pages** *(noted 19 Dec 2026, migration 363)*
- A real-model run and an eval task for decks (the tests use a stand-in model only).
- Decks from the main model, if the everyday model's prove weak.
- Checking slide figures against the chat's tool results (`factTokens()` in `shared/pepperAssist.js`; left out because worked-out figures would be refused).
- Model-written HTML, scripts, links (opened by the app after a confirm) and interactive pages, each only with its own design and security review.

**640. Forms filled from the chat, what pepper.forms-take-values left (23 Dec 2026, no migration)**

Built: cooking checks, a checklist, the cash-up, the wages, sold out and the rota for a day take Pepper's values (`shared/forms.js`, `PLACE` in `ai/tools/forms.js`), the cash-up's amounts and pay measured, saved lines on sold out and the rota. Left:
- **Cooking**: a dish not on the cooking list is logged by the name Pepper gave, so "pad thai special" beside "Pad Thai" becomes a second dish; a session that fits none is left out silently on the card (named to Pepper only). The pop-up opens one of Pepper's checks at a time.
- **Checklist**: a task whose words fit two tasks is left out (said to Pepper); notes go in only when the instance has none.
- **Cash-up**: amounts are 0 or more (a refund line can't be negative); a line is matched among the active ones only; the totals leave Pepper's amounts out until OK, which Help says. Notes go with an amount only when the line has none.
- **Wages**: only a total and cash paid; hours and rates aren't taken (a total makes the row fixed, as typing one does). A row with no amount said is left out (named to Pepper).
- **Sold out**: the online menus' dishes only (the same list the window shows); "back on" isn't offered from the chat form (set_sold_out does it with a card).
- **Rota for a day**: one problem in the changes (a name that fits nobody, a shift not named on a day-parts rota) refuses the whole call, as set_rota does; the day list above the grid shows the saved rota, not Pepper's draft; closing the sheet with Pepper's changes unsaved drops them without asking (the wages sheet asks).
- **booking_change** still takes no values: change_booking does that change with a Confirm card.
- **From the review (23 Dec 2026), not fixed:** the rota sheet's day list reads the saved rota, so beside Pepper's unsaved change it says "Nobody working"; the grid doesn't scroll to the form's day at phone width; on the wages the mark sits on the name, not the Total and Paid boxes; an edit in the rota sheet after Pepper's placing writes the whole draft (Pepper's entries too) into the Rota page's draft cache, and a refetch after someone else saves resets the draft while the marks stay; `saidNumbers()` reads "1.250,50" as 1.25 and 50 (refused, never wrong). Fixed in the review round: a take-off on the rota, OK on the rota box (gone), the checklist's tick (a tap ticks), the cash-up's note on the totals, a second cooking check from OK then close, notes on a checklist that has some, a wages row with no amount, "3 out of 4" as none left, "10,000" also reading as 10, and sold out's 48 px buttons.

**641. The forms' evaluation tasks haven't run live**: the seven tasks in `api/eval/tasks/forms.mjs` (cash-up with amounts and without a guess, cooking, checklist, wages, sold out, the rota for a day) pass against the stand-in model only, which proves the harness and the checks. Whether the live model puts the values in, and only what was said, needs a live run with `--only=` the areas or the whole set (`ANTHROPIC_API_KEY`; the owner's).

**642. Touch: checked in the harness, not on a real screen (pepper.check-forms-touch, 23 Dec 2026)**: Chromium at 390 px with touch (the phone app's Pepper, `/mobile/assistant`): the six forms with Pepper's values, the fridge grid's marked reading and its OK by tap, a booking's details window, the new supplier plain form; Settings at 820 px with touch; the six forms at 1280 and 1015 px. No sideways scroll anywhere. For the owner on a real tablet or phone: (1) the cooking pop-up's keypad on a reading from Pepper, then OK; (2) a fridge cell's keypad with Pepper's reading (the cell opens the keypad on a tap, OK sits beside it); (3) the cash-up's OK under each amount at phone width (it wraps under the box); (4) the rota grid's marked cells while scrolling sideways; (5) the sold out window's OK under a dish; (6) a booking's details window opened from Pepper; (7) the Settings rules panel's edit at tablet width.

**643. count_stock's words check, limits (pepper.count-words-check, 23 Dec 2026)**: digits only, as forms' measured values ("a dozen", "half a case" are refused and Pepper asks); a 0 also passes on "none", "nothing", "zero", "out of", "run out", "ran out", "no more", "all gone" anywhere in the message, not tied to the item; a number said for one item passes for another (the check is that the number was said, not where). Not checked over the staff connector (the other app doesn't send the person's words) or on Confirm.
**620. Now and After, what is left (Pepper session A, 23 Dec 2026)**

- update_staff_member: custom fields' lines ("Label: was to new", from `customPlan()` in `api/src/ai/tools/util.js`, shared by every tool with custom fields) stay plain lines, not Now and After. Changing `customPlan()`'s words to the arrow would move them on every card that uses it; not done in this step.
- copy_rota_week replaces a whole week: its card still says from and onto which week with a count, no per-person Now and After.
- update_customer and update_dish still say "from → to" in their lines; `splitArrows()` would move them too.
- change_prices and set_rota on a long list: Now and After are cut to 20 lines each (`capSides()`, the limit `cardFor()` keeps), the last saying "... and N more". The rest are saved but not shown on the card.

**621. Tool search hit rate, its limits (23 Dec 2026, migration 397)**

- Counted per reply: a search is a hit only when the same reply calls a tool it found. A tool found in one request and called in a later request of the turn (after a pause_turn, say) counts as a miss.
- A search that found the right tool which Pepper then rightly didn't call (it asked a question first) counts as a miss: the rate is a floor, not the share of good searches.
- Only the staff chat's replies are counted (`recordUsage()`); the readers and builders have no tool search.
- No starter shows it yet: add `tool_search_hit_rate` to Pepper's cost by model, or a starter of its own, once there are real chats.

**622. Pepper's cards report, its limits (23 Dec 2026)**

- A chat deleted (or past its retention) takes its cards with it, so older months hold fewer cards than were shown.
- The answer comes from the card's status and `result`: a card cancelled by anything other than Cancel or a late Confirm would read as Turned down (none does today).
- The For review page itself doesn't show the median age; the report does.
- One reviewer read the diff (23 Dec 2026): 3 findings (Now and After cut to 20 lines with no word of it, `splitArrows()` cutting a value holding ": ", a card being confirmed read as Approved but not counted), all fixed in one round.


**680. A chart or table kept as a report, follow-ups** *(23 Dec 2026, pepper.chart-to-report, no migration)*

- **Only a card of the last ask_data or run_report answer**: `answerSource()` takes the chat's latest answer, so a card drawn from an earlier answer after another one, or from two answers put together, can't be kept (the model is told to leave `from_data` out). Whether the card's figures are that answer's is the model's word (the tool description); the saved report re-reads the data either way, so what is saved is right for its plan, but it may not be what the card showed. Not checked against the live model: whether Pepper sets `from_data` when it should is for the next live evaluation.
- **run_report for another period or other venues isn't kept**: a dashboard's report widget shows the report's own period (`settings.report` only), so the card would put something else on the dashboard. Pepper can answer again with ask_data on the report's plan (get_report), and that card can be kept. A report widget with its own period would remove the limit (dashboards).
- **The Dashboards page only**: Add to a dashboard lists the blank dashboards (`/api/custom-dashboards`), not the H&S, Cash or Rota dashboards, which take a report widget too. It adds to an existing dashboard; a venue with none is sent to the Dashboards page. The widget goes in at sort order 0 (first), two columns wide.
- **A private report on a shared dashboard**: the report is the person's own until shared, so others who open the dashboard see the widget's "not shared" state. The card says so; sharing stays on the report's page (or Pepper's share_report).
- **Pepper can't do either by chat**: there is no tool to put a report on a dashboard ("put that on the Soho dashboard"); build_report saves one by chat. A tool would need its own card class and the dashboards' permission in its `modules`.
- **The Office app and a touch screen**: checked in a browser at 1280, 1015 and 390 px (the phone's Pepper page); not in the Office app's web view or on a real touch screen.
- **A second save after the chat was cleared**: the note lives in the chat, so a card in a chat cleared after the group's days is gone with it; the report stays.
**660. Earlier chats search, follow-ups** *(noted 23 Dec 2026, Pepper session C, no migration)*
- Names only: what was said in a chat isn't searched (the messages are content blocks, often with tool results and guest details; a search of them wants its own index and a decision on closed chats).
- 30 matches at most, newest first, with no "more" and no count; no highlight of the words found.
- Every word must be in the name (AND); no partial word ordering, no typo tolerance, and accents count ("cafe" doesn't find "Café").
- The search box shows even when the person has only one chat.

**661. Picture limits and costs, follow-ups** *(noted 23 Dec 2026, Pepper session C, migration 396)*
- The cost is an estimate from list prices written in `shared/imageMakers.js` (`prices`, `notSquare`), for the quality Pepper asks for: they go stale when a maker changes its prices, and a model typed on the Platform page is costed as the maker's default model. The group's own bill at the maker is the real figure.
- Only pictures the maker made are counted (as soon as it answered, a picture that then failed to save included); refused or failed attempts are logged in `ai_images` only, and still count against the limits. So Settings' Pictures (`ai_usage.pictures`) can be above the Platform page's "made this month" (`ai_images` with `ok`) by the pictures that couldn't be saved.
- The month's count and cost only: no picture count per person in Settings' "Who uses it", no cost on the Platform page's picture row, and the report subject has pictures by month only (`pepper.usage`). Picture units never count in a person's daily share or the chat allowance, by design.
- The choices are fixed lists (5 to 50 per person, 25 to 1,000 a day); the API takes any whole number in 1 to 100 and 1 to 1,000.
- The window is the last 24 hours, not the venue's trading day.
- Usage rows written before migration 396 have no pictures (the month of 23 Dec 2026 starts counting then).

**681. Evaluation tasks added 23 Dec 2026, follow-ups** *(pepper.eval-missing-tasks, no migration)*

- **Run only against the stand-in model**: the ten new tasks (save_report, schedule_report, new_location_plan, po_phoned_through, pay_bonus, tips_bonus, chart_from_answer, diagram_steps, picture_for_the_site, book_after_asking) prove their setups and checks in CI; whether the live model passes them is the owner's run (pepper.live-eval-trials), with `--trials 3`.
- **The question is read from Pepper's words**: `askedFirst()` wants a question mark and words matching `about` (`/venue|which|where|Ware|Hertford/` in book_after_asking). A fair question in other words fails it: read the reply in the result file before changing the prompt (as with holiday, item 51).
- **picture_for_the_site checks the choice only**: the test tenant has no image maker, so make_picture is refused before its card; the task checks Pepper called it with the subject in its instructions. Making the picture needs a maker key on a test group.
- **chart_from_answer** passes only with `from_data` (pepper.chart-to-report, item 680); a live model that draws the chart without it fails, which is the point.
- **new_location_plan** grades the draft only: the planner's questions, its answers (answer_location_questions) and create_location aren't covered.
- **Tips and pay**: one tip add for a past fixture week and one pay bonus this week; moving points, deductions and advances, and set_tip_pot_amounts, have no task.
- **Not here**: open_form with values (Pepper session B) and the stock, purchasing and costing tools (inventory.pepper-evals).
**548. Pepper: the evaluation tasks for stock, orders and costing haven't been run on the live model** *(inventory.pepper-evals, 25 Dec 2026)*
- 60 tasks (`api/eval/tasks/stock.mjs`, `costing.mjs`, `purchasing.mjs`, `catalogue.mjs`) pass on their reference calls against the stand-in. The run with the real model is the owner's (`npm run eval -- --live --only=...`), with item 641's.

**790. Pepper doesn't change kiosk, menu screen, till or printed designs from the chat** *(28 Dec 2026)*
- `tools/brand.js` covers the brand and the website's look and layout, the owner's choice of what "layouts" meant. Putting the brand on other designs is the page's own (Brand & theme, Other designs), worked out in the browser in `components/brand/ApplyBrand.jsx`: a tool needs that moved to `shared/` or a route first. Kiosk designs and till layouts have their own assist in their designers, and boards write their words in theirs. (31 Dec 2026: the owner's choice names the till, the kiosk and the signage screens; printed menus, receipts and tickets, kitchen screens and customer displays are gaps until the owner says otherwise.)

**804. WhatsApp for guests: steps 2 to 6** *(28 Dec 2026; 1a and 1b built 29 Dec 2026, migration 434, `docs/WHATSAPP.md`)*
- Left: 2 a person takes over in the chat; 3 a guest known by their number; 4 confirmations and reminders; 5 the present number and other groups (Tech Provider); 6 voice notes and pictures. Section 10 has each with its estimate.
- The trial waits on the owner's jobs (section 12): a number, a Meta business account and app, the keys typed into Guest chats, the allergens checked, the privacy notice.
- Staff using Pepper on WhatsApp is left for later, as a plan of its own.

**805. WhatsApp for guests: what the research could not confirm** *(28 Dec 2026, `docs/whatsapp-research/README.md`)*
- Meta's, WhatsApp's and the ICO's sites don't open from the cloud environment, so what is said of them comes from a search index or from reports. Before an account is opened somebody reads: the UK rate card and the free 1,000, the messaging policy (ways to a person, health information), terms paragraph 4.7 after the CMA's order of 14 Dec 2026, and the coexistence page.
- For a lawyer or data protection adviser: section 7.4 of the plan (allergy notes, the DPIA, the privacy notices, transfers).
- The AI's cost per chat is worked out, not measured: measure it in the trial.

**806. The website chat: what reading it for the WhatsApp plan turned up** *(28 Dec 2026, read in the code, not run)*
- ~~**One-off closed days aren't told**~~ (done 29 Dec 2026: `other_days` in `get_restaurant`; no hours set now reads as not known): `get_restaurant` gives the weekly hours only (`loadOpeningHours()`), so "are you open on New Year's Day?" can be answered with an ordinary day's hours. `check_availability` offers no times then, so nothing is booked wrongly. A venue with no hours set reads as closed every day.
- ~~**"Tomorrow" in a chat carried on another day**~~ (done 29 Dec 2026 with WhatsApp: `nowNote()` goes with guests' messages too): guests' messages carry no date (`contextNote()` is staff only), and the browser keeps the chat. The only date in it is the one `get_restaurant` gave earlier. The Confirm window does show the real date.
- ~~**A guest's phone is wiped from their customer record**~~ (done 29 Dec 2026, #796: no phone keeps the one on file): when they book again on the website or in the chat without giving one: `afterNewBooking()` hands `upsertCustomer()` a null, which it writes (only `undefined` keeps the stored one, as the staff bookings do). The bookings area's (`services/holdBooking.js`, `routes/customers.js`).
- **Guests can use up the staff's Pepper**: both count in one monthly allowance (`monthUsage()`), and there is no limit per guest (see also Fair use, above).
- **Nothing for someone having an allergic reaction now**: no fixed line and no instruction. The general allergy warning is left to the model to add; the code doesn't check that it did.
- **No evaluation tasks for the guest chat at all**: `api/eval` covers the staff assistant only, so what the live model says to a guest about an allergy, or in another language, is measured nowhere.

**807. WhatsApp for guests, steps 1a and 1b: limits and follow-ups** *(29 Dec 2026, migration 434)*
- **Tested only against stand-ins** for Meta and the model. Meta's API version (`WHATSAPP_API_URL`), the send field for a guest with no phone (`recipient`) and the webhook's shapes come from an index of Meta's pages, not from the pages: the first real message, sent by the owner, is the check. The allergy questions of section 6.2 haven't been run on the real model.
- **Nobody is told**: a chat that needs a person shows first on Guest chats, with no push notice, Today task or phone page (step 2). Nor is anyone told at 80% of the month's messages: the page shows the count.
- **A message Meta can't be reached for** is tried 3 times within seconds, then marked Not sent and the chat shown to staff; the plan's hour of retries isn't built.
- **A text goes to the model again after a failed try**, so the conversation holds it twice; the guest gets one answer.
- **The month's limits** go by UTC months, count staff-visible sends whether or not Meta charged them (its free 1,000 included), and the assistant's allowance (`MONTHLY_UNITS`) is a constant: no setting per group.
- **The fixed lines are English**; the assistant answers in the guest's language, so the allergy line may be in another language than the answer. `reactionNow()`, `wantsPerson()` and `saysYes()` read English only; in another language those messages go to the assistant.
- **A reaction told in words the list doesn't have** goes to the assistant like any question (`reactionNow()`); its instructions say nothing of an emergency. The list was widened once by a review: widen it again from the trial's chats.
- **Two booking cards of one answer** both go out, but a late Confirm works only for the newest: the other says it is out of date.
- **A second fault in the first seconds of a reply** (a process stopped between two messages of one answer) leaves the rest marked Sending, then shown to staff: never sent by itself.
- **Report subject**: the chats aren't reported, only counted (`pepper.chats`, `pepper.usage`, a booking's source WhatsApp).

**860. What Pepper can't do yet: the list, and what couldn't be checked** *(31 Dec 2026, no migration; `shared/pepperGaps/`, Docs → What Pepper can't do yet)*
- The gaps themselves are only there, never here: the ones worth closing first and a suggested order are at the top of the Docs section (`shared/pepperGaps/summary.js`). An item built from it changes its line to `pepper: 'yes'` and leaves `FIRST` and `STEPS`.
- **Not checked**: what the real model does with a sentence; what someone limited to certain venues gets from each tool; Pepper on a real phone, shared tablet or till; how often each job is really done (`worth` is a judgement). The runs covered eleven areas' tools on a test database, with no model.
- ~~The four worst faults it found~~ mended 1 Jan 2027 on the owner's yes (no migration): `add_dishes`, a detail dropped without a word (`calledWith()`), a reading or delivery corrected, online orders on a closed day. Thirty-seven more were put right the same day (`api/test/pepper-wrong-answers.test.mjs`, allergy answers in `allergen-lookup.test.mjs`). Seven notes are still marked Looks wrong: `change_report` (two), `add_staff_member`'s pay type, `add_time_off`'s class, `set_rota` after a switch between shifts and hours, `create_location`'s order numbers and `moderate_review` on a Google review.
- ~~A check that notices when the list falls behind~~ built 1 Jan 2027 on the owner's yes: `api/test/pepper-gaps-cover.test.mjs`. It can't see a line that is out of date, only one that is missing or names something gone. A branch whose checks ran before it came can still add a route with no line: the next branch to take `main` in finds it.
- ~~Keys, card accounts, roles and access~~ answered 1 Jan 2027 ("Roles and access - include"; `docs/PEPPER_FIRST.md` 13, decision 12): 19 lines on logins, roles, till roles, approvals and connected apps are gaps now, **not built**. The platform admins' pages, how guests pay (`ordering.pay-methods`) and letting an AI app in (`pepper.connect-allow`) still rest on the brief for the list alone.
- ~~Tables~~ built 1 Jan 2027 (`ai/tools/tables.js`). Left: putting two parties on one table on purpose (the Timeline's Manual), a time free only if others move, a walk-in with no table, Undo for a booking moved by chat, and taking an email or a phone off a booking.
- ~~One order, voucher or member in full; are the devices working~~ built 1 Jan 2027 (`online_order`, `voucher_details`, `loyalty_member`, `devices_status`), reading only.
- ~~Pepper on the phone doesn't know its venue, and its links go home~~ mended 1 Jan 2027. Left: the office's Pepper page (`/ai`) says no venue; a page the phone has no version of still opens the office site; not tried on a real phone, shared tablet or the Office app.
- ~~Messages on the signage screens, what a screen shows, a leaver's login~~ built 1 Jan 2027 (`ai/tools/screens.js`, `ai/tools/logins.js`). Left: a message that starts or ends at a time of day (the page can't either), boards, playlists and walls made by chat, inviting someone, and changing a role or its venues. One change at several venues at once is kept with no venue, so `done_by_pepper` by venue, and someone limited to certain venues, don't have it: the answer says so.
- ~~Loyalty at the counter~~ built 1 Jan 2027 (`ai/tools/loyalty.js`): points, rewards, a member added or changed, the rules read. Left: closing or erasing a membership, a new card code, a reward put back from a till, the programme's own settings, rewards and stamp cards.
- ~~What Pepper did and what waits; the kitchen now, a station closed, lost tickets~~ built 1 Jan 2027 (`ai/tools/done.js`, `ai/tools/kitchenNow.js`). Left: answering a waiting card from another chat (Undo and Confirm are buttons), a test print, a whole printer's settings.
- ~~A recipe changed, and a draft set live~~ built 1 Jan 2027 (`ai/tools/recipeChanges.js`). Left: the order of the lines, a code, notes, dish or prep, a photo, a copy or a variation, and what an option does to a recipe.
- ~~"Remind me at five"~~ built 2 Jan 2027 (`ai/tools/reminders.js`, migration 453), for the person asking. Left: shell 861.
- ~~How a venue takes online orders; every venue ranked~~ built 1 Jan 2027 (`ai/tools/orderingSetup.js`, `venues_ranked` in `ai/tools/done.js`). ~~The postcodes and charges, and a delivery said as one~~ followed the same night (`change_delivery`, `update_online_order`). Left: tips and ways to pay, switching online ordering on, a setting that ends by itself ("collection only tonight"), and a figure for deliveries in `online_orders_report`.

**931. Word, Excel and PowerPoint files in the chat: what isn't there** *(2 Jan 2027, migration 456)*
- Pictures inside these files aren't shown to the model: it is told how many there are and says so. Sending them as image blocks beside the text would close it.
- A long file is cut at 200,000 characters (`MAX_CHARS`), a sheet at 20,000 rows, and Pepper can't ask for the rest. A tool that reads a sheet by its name and rows (`ai_attachments.data` is kept) would close it.
- `.doc`, `.ppt`, `.odt` and `.odp` are refused with what to do. Pages, Numbers and Keynote files too.
- `import_price_list`, `update_prices_by_code` and `import_supplier_basket` take an Excel file's first sheet, up to 3 MB, as the pages do.
- The pages' own readers (recipes, spec sheets) still open a workbook in the API's process, not in the worker; those that read only photos and PDFs (the Menus page, invoices, receipts) still refuse Office files. Captures and the website chat too.
- Tried with files made by python-docx, python-pptx, openpyxl and LibreOffice, and a stand-in model: not with files saved by Microsoft Office, Google or Apple, nor the real model.
