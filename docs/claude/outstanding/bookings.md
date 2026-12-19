# Outstanding: bookings

What is not built, known limits and follow-ups in this area (`docs/claude/areas/bookings.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**1. Booking widget — Stripe deposit flow** *(shipped with migration 220; follow-ups in item 36)*

**4. Customer hard delete** *(done 22 Nov 2026)*
`DELETE /api/customers/:id` (owners, Customers Manage) and Delete this customer on the customer's panel, asked twice. The record goes; bookings, online orders and loyalty membership stay without the link (ON DELETE SET NULL) and keep the guest's details written on them, so it is for test and demo data, not erasure (use Anonymise). Nothing deletes the bookings themselves.

**65. Bookings on the phone: what stays in the office** *(25 Nov 2026; built 10 Dec 2026, BK1, migration 344)*
- ~~New booking on the phone books only times free as they are (the slot path): no table of your choice, no time that needs another booking moved (displacement), no walk-in.~~ — done 10 Dec 2026: the phone's New booking has Free times (with "Free if others move", `move_others` on the hold), Choose a table and Walk-in (Manual allocation).
- ~~A staff booking with no email keeps the hold's stand-in address, and its confirmation email goes nowhere. The office New booking sends `guest_email: ''` when the field is blank, which `POST /bookings` refuses.~~ — done 10 Dec 2026 (owner decision: NULL, and no emails): blank is NULL on every staff path, the stand-ins are gone from the code and the rows (migration 344), and the booking shows No email.
- ~~Times on the phone pages are the phone's own clock and time zone, as on the office Timeline.~~ — done 10 Dec 2026: the phone pages, the office Timeline, the drawer and New booking use the venue's clock (`components/bookings/venueTime.js`), and the bookings list's day is the venue's. The Bookings list page is item 173 (done 12 Dec 2026, BK2 B).
- ~~Editing a booking (guest details, time, table, notes) from the phone isn't built.~~ — done 10 Dec 2026: the sheet's Edit row (Guest, Time, Table, Notes), through the drawer's endpoints.
- What is left, cut from the build on purpose and brought to the owner: items 162 to 174. 162 done (MV1); 163 to 167, 170 and 171 done 11 Dec 2026 (BK2 A, migrations 345 and 346) with what is left noted on each; 168, 169, 172, 173 and 174 done 12 Dec 2026 (BK2 B, no migration), with what is left noted on each and item 190.

**135. Booking pages and emails: the rest of the group's name and look** *(noted 6 Dec 2026, business names pull request 3)*
- ~~Booking emails (confirmation, reminder, modification, cancellation) name only the venue: `MERGE_FIELDS` in `services/emailSvc.js` has `{{venue_name}}` and no group name. A field fed by `loadBusinessNames()` (the website name for the booking's venue) would let a template say "One Thai Soho" (`docs/BUSINESS_NAMES.md` section 4, Reports and emails).~~ — done 12 Dec 2026 (Emails PR 1, migration 347): every guest email has the common fields `{brand}` and `{legal_name}` (and `{site_link}`, `{privacy_link}`, `{year}`), read by `emailContext()` (`services/guestEmails.js`) through `loadBusinessNames()` for the booking's venue, and the built-in look's footer carries the legal lines. `MERGE_FIELDS` is gone: the booking fields are `shared/emails/bookings.js`'s.
- The manage page's logo and colour are the group's draft Brand & theme (`tenant_site.logo_url`, `primary_colour` in `bookingSelect()`), even for a location with its own look, which now gives the page its own name. Its own logo and colour (published, as the website shows them) would match.

**162. The moves engine's faults** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, MV1)*
- ~~What: `occupancySvc.js` (core) can plan a combination at another venue or one switched off, land a moved booking on a seated party or a hold, carry out moves that differ from those planned, and does not leave out the booking being moved.~~ — done 11 Dec 2026 (MV1, the owner said "do162"): only an active combination at the venue is planned; a combination with a party that is in, a locked booking, another venue's booking or a live hold on its tables is never planned or offered; each move applies only while the booking is as planned, and the freed combination and every landing place are checked free again under the table locks, else 409 `moves_changed` and the whole request rolls back. The widget and the phone offer fewer times with moves (accepted). Tests: `api/test/core-moves.test.mjs`.
- Fault (d), not leaving out the booking being moved, did not apply: every caller that moves others makes a new booking (the widget's slots, `/book` and hold, Pepper's guest hold, the staff slots and the phone's `move_others` hold); phone and office edits and `rescheduleBooking()` never reach the engine. So the engine has no booking exclusion; a caller that moves others while changing a booking adds one first (`core.md`).
- ~~Owner question (not blocking): fix the moves engine as a small separate core pull request next?~~ — answered: yes ("do162", 11 Dec 2026). What was found on the way and not fixed is item 176.

**163. Staff past the limits** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A, migration 346; the office New booking's staff grid done 12 Dec 2026, BK2 B)*
- ~~What: booking past the cutoff, beyond book-ahead or at off-grid times under a "limits" tick; `get_available_slots` with a staff switch (`p_staff`, `p_exclude_booking_id`, migration 346); staff free times for the office and Pepper; the limit lines on a new booking; shared refusal codes and words.~~ — done 11 Dec 2026 (BK2 A; the owner: "staff should be able to book outside the limits"): no staff route checks a guest limit; every staff save names the limits it goes past in an amber box (`bookingLimits()`, `GET /api/bookings/limits`, `LimitsBox.jsx`) and its button reads Save, Book or Walk In past the limits (no tick); the staff grid (`GET /api/bookings/slots`, `p_staff`) gives every time of an open day with its lines; Pepper reads the same lines and books past any of them once the staff member agrees. A table in use is never taken. Tests: `api/test/bookings-staff-limits.test.mjs`.
- ~~Left: the office New booking's slot step still lists the guest grid's times (the box names the limits of a time typed or picked in Manual allocation); its staff grid is BK2 B.~~ — done 12 Dec 2026 (BK2 B): the slot step reads the staff grid (item 168).
- Left: nothing.

**164. Blocked cap-0 times and combination warnings in the staff paths** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A)*
- ~~What stays: cap-0 times show as today; no combination warnings.~~ — done 11 Dec 2026: a cap-0 time is always in the staff grid as `unavailable` (grey on the Timeline whatever `zero_cap_display` says) and bookable by staff with the line "12:30 is blocked in the schedule"; tables picked that aren't one of the venue's combinations say so ("it is added to them", `pickerLines.js`) and are joined through `comboForTables()` at the booking's venue; a party outside the place's seats is named.
- Left: nothing in A. Auto-made combinations' one-below minimum shows in the seats line for a reused join (item 183).

**165. Emails on staff changes** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A)*
- ~~What: a modification email when staff change time, table or guest; a confirmation when an email is added later; moving the reminder when the time moves.~~ — done 11 Dec 2026: each staff editor (drawer, phone) has "Email the guest the new details" (on for a time change, off for guest and table), sent as `notify`; a new email has "Send the booking confirmation to the new address" (on), sent as `send_confirmation`; Pepper's `change_booking` emails as before and `update_guest_details` sends the confirmation to a new email. Every move of the start moves the reminder (`rescheduleReminder()`, job ids per start, the worker's `moved` skip); a booking made after its time began gets none. Merge fields read the booking first and the venue's zone.
- Left: items 179, 181, 182 and 185 (choices for the owner).

**166. Customer matching and linking** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A)*
- ~~What: matching by phone, relinking when staff change the email.~~ — done 11 Dec 2026: `linkCustomer()` (`routes/customers.js`) on the three staff paths: a staff booking with a phone and no email links the one customer with that phone key (none is made); a new email in `PATCH /:id/guest` relinks to that email's customer unchanged, or makes one; a booking without a phone no longer blanks the customer's phone. Guest bookings stay on `upsertCustomer()`.
- Left: item 180 (an email typed wrong relinks to another person).

**167. `manage_token` in staff responses** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A)*
- ~~What: the area note says never expose it: trim the staff list, detail and change responses.~~ — done 11 Dec 2026: the bookings plugin's `preSerialization` hook takes it off every `/api/bookings/*` answer, one level down too (`withoutToken()`).
- Left: item 181 (the link survives an email change).

**168. Office New booking modal** *(noted 10 Dec 2026, BK1, cut from the build; the server body done 11 Dec 2026, BK2 A; the screen is BK2 B)*
- Done in A: admin-override takes `{ date, time }` on the venue's clock (`starts_at` and `displace_conflicts` gone), and every caller sends it (Manual allocation, Walk In, the phone, Pepper).
- ~~What: error lines on failed saves, its dead "move others" path (`displace_candidate` never set), offering moves in the office; a server-side wall-time body (`{date, time}`) for admin-override.~~ — done 12 Dec 2026 (BK2 B): the slot step reads `GET /bookings/slots` (free times, Past the usual limits in amber, Free if others move naming who moves), any party 1 to 99, the box from the time's own limits; Continue holds with `move_others` for a moves time and the guest step names who moved; a refused hold, confirm or admin-override shows in red under the buttons and a 409 reloads the times; every Walk In sends `walk_in`; `displaceAlloc`, `confirmDisplaceMutation` and the public slots read are gone.
- Left: Manual allocation keeps its own table list and its overlap behaviour (Booked from the day's list only); the office Walk In has no name field (the drawer renames it). Item 190.

**169. Walk-in markers** *(noted 10 Dec 2026, BK1, cut from the build)*
- ~~What: a walk-in flag or source instead of the name "Walk In".~~ — done 12 Dec 2026 (BK2 B): `walk_in: true` on `POST /admin-override` and `POST /` stores `source = 'walk_in'` (named Walk In only when no name is sent); every walk-in button sends it; `WalkInChip` (`walkIn.jsx`) on the Timeline tile, the Bookings list, the drawer header and the phone's list, timeline and sheet; Reports' Booked through reads Walked in. No migration.
- Left: walk-ins made before 12 Dec 2026 are not marked (pre-production); `docs/admin-portal.jsx` still describes Walk In by its name (item 186).

**170. Venue zone checks and other venue-time places** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A, migration 345)*
- ~~What: validating `venues.timezone` (migration 345), booking emails' times in the venue zone, the timeline's remembered day starting on the venue's today.~~ — done 11 Dec 2026: `venueZone()` stores a zone as Postgres names it and refuses an unknown one (422 Unknown time zone) on the venue routes and Pepper's store openings; migration 345 rewrote stored zones the same way (unknown to UTC); the email merge fields are in the venue's zone; the Timeline and Bookings pages open on the venue's today (the context no longer saves the day).
- Left: `routes/testData.js` still builds times in the server's zone (item 178).

**171. Other existing faults seen on the way** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, BK2 A)*
- ~~What: `POST /holds` doesn't check a plain `table_id` belongs to `venue_id`; `/notes` doesn't broadcast; `/tables` finds a combination across venues; `/move` checks only the table sent, so a time change on joined tables doesn't check the other tables (drawer and phone).~~ — done 11 Dec 2026: the staff hold refuses a table not at the venue (422); `/notes` answers the whole row and broadcasts it; `/tables` joins through `comboForTables()` at the booking's venue and checks its single-table and named-combination paths too; `/move` on a joined booking's own table checks the whole combination and keeps the join.
- Left: the hold's combination checks (venue, switched on, size) stay in item 176's first point.

**172. Phone extras from v4** *(noted 10 Dec 2026, BK1, cut from the build)*
- ~~What: change the end time (Ends editor), edit the guest's own notes, a dry run before a table cascade, busy marks from the day before and after, opening the new booking's sheet after booking, the "changed since you opened" banner, the drawer's table picker refactor, an Unallocated choice in the phone's "Choose a table".~~ — done 12 Dec 2026 (BK2 B): `EndsEditor` (`PATCH /duration`, the next day when the end is at or before the start); `guest_notes` on `PATCH /guest` and in the Guest editor; `/relocate` `dry_run` and the Table editor's box before Save; `useNearbyBookings()` over three days; the pages open the new booking's sheet; Changed on another device with Load the latest; `TablePicker.jsx` for the phone and the drawer; Unallocated in Choose a table (`table_ids: []`).
- Left: the drawer's table edit runs no dry run before Save; an end more than a day after the start can't be typed on the phone; holds are not busy marks. Item 190.

**173. The Bookings list page on the venue clock** *(noted 10 Dec 2026, BK1, cut from the build)*
- ~~What: its time column, "Today" heading and Today button.~~ — done 12 Dec 2026 (BK2 B): `Bookings.jsx` takes `tz` from the selected venue: Today heading and button (`venueToday(tz)`), the time column and groups, the sittings summary and the CSV (`venueTime()`).
- Left: nothing.

**174. Showing who moves** *(noted 10 Dec 2026, BK1, cut from the build)*
- ~~What: guests' names, covers and from/to tables on the phone's "Free if others move" times, and what moved after the hold.~~ — done 12 Dec 2026 (BK2 B): the grid's `moves` is `{ combination_id, bookings: [{ guest_name, covers, from, to }] }` (`planDisplaceCombo()` for the combination chosen, `placeNames()`), the `move_others` hold answers `moved: [{ booking_id, guest_name, covers, to }]`; the phone and the office name them (`movesText()`, `movedText()` in `staffGrid.js`).
- Left: nothing checks the moves made against the ones listed (item 176); the widget names no one (guests' names stay off the guest path).

**175. A cancelled booking's reminder is still sent** *(noted 11 Dec 2026, BK1 docs)* ✅ *fixed 11 Dec 2026 (BK1, owner: "we can't send notifications for cancelled bookings")*
- `processEmailJob()` (`jobs/emailWorker.js`) now skips every type but `cancellation` for a closed booking (`CLOSED` in `guestBookingSvc.js`: cancelled, no-show, checked out), as `skipped / booking_closed`, judged at send time. The queued job is not removed, so a booking set back to confirmed before the reminder time is still reminded. Test: `bookings-staff-anywhere` S1 5b.

**176. The moves engine: found while fixing it (MV1), not fixed** *(noted 11 Dec 2026, MV1)*
- The hold routes take a named combination that is **already free** without checking it is the venue's, switched on or big enough (the widget's `POST /holds`, and the staff `POST /holds` without `move_others` or when the combination has come free); the widget's `table_id` path doesn't check the table's venue either (item 171 lists the staff one). The engine itself never plans another venue's or a switched-off combination now.
- `admin-override`'s `displace_conflicts` and `/relocate`'s cascade are separate move engines in `routes/bookings.js`. admin-override's moves seated and arrived guests, ignores holds and bookings on a table through a combination, counts checked-out bookings as busy and falls back to Unallocated; no screen sends it today (item 168). (11 Dec 2026, BK2 A: admin-override's `displace_conflicts` is gone; `/relocate`'s cascade is still its own engine.)
- A moved booking is checked free for its own times only, not its buffer after (`buffer_after_mins`), while a new booking keeps its length plus the buffer.
- ~~New with MV1: a move could deadlock with a hold, confirm or staff move on the same tables, answering 500~~ — fixed in MV1's fix round: the engine takes its table locks before any row and never waits on a landing table (tried for a second, then 409 `moves_changed`). The cost: a landing table another writer holds for over a second refuses the moves instead of waiting. `middleware/error.js` still maps no `40P01` for any other deadlock (a shared file; mapping it is its own change).
- The widget's back button from the details step to the times (`goto(3)` in `reservations_widget.eta`) doesn't reload them, so after a 409 on the hold the same time is still offered and a second try gets a second, different refusal. Seen in the code only; it was so before MV1 for every hold refusal.
- The widget sends a time with no zone (`state.date + 'T' + slot_time + ':00'`) and its hold reads it with `new Date()`, so in the server's zone, not the venue's; the code comment says the server converts it. Seen in the code only, not checked against the server's zone setting.
- Who moves is not checked against what was listed (no list of the bookings expected to move): it needs item 174 (showing who moves) first.
- `planDisplaceCombo()` doesn't check the party fits the named combination (`min_covers` / `max_covers`). The dry run requires the fit and the phone and the widget send only a combination it chose, so only a hand-made request can free a combination too small or too big for the party; with the first point, the two hold paths would be fixed together.

**177. The phone shows a deposit a hundred times too small** *(noted 11 Dec 2026, BK2 A)*
- `phone.jsx` writes `payment_amount / 100`, but `payments.amount` is `numeric(10,2)` in pounds (the drawer reads it as pounds). A one-line fix, not in BK2.

**178. The test-data page builds times in the server's zone** *(noted 11 Dec 2026, BK2 A)*
- `routes/testData.js` makes its bookings' starts the way admin-override used to (server-local time); since BK2 A admin-override takes the venue's wall time, so this is the last place that does. Pre-prod tooling only.

**179. A reminder for a booking made inside the reminder window goes right behind the confirmation** *(noted 11 Dec 2026, BK2 A)*
- `scheduleReminder()` sends it 5 seconds after booking when the reminder moment has passed, so the guest gets two emails at once. Skipping it then is a choice for the owner.

**180. A booking's email changed to another customer's address relinks it** *(noted 11 Dec 2026, BK2 A)*
- By design (`linkCustomer()` with `relink`), but a wrong address typed by staff merges two people's histories until it is edited back. No undo beyond that.

**181. The manage link survives an email change** *(noted 11 Dec 2026, BK2 A)*
- When staff replace or clear a booking's email, `manage_token` stays, so the old address keeps a working link to change or cancel the booking. Rotating the token in `PATCH /:id/guest` on a replaced or cleared email is small (and Pepper's `update_guest_details` would then always send the new address its confirmation); it is new behaviour, so it waits for the owner.

**182. A confirmation for a booking entered after it began** *(noted 11 Dec 2026, BK2 A)*
- Staff can book a time that has started (the hold and `POST /`, as Manual allocation could); the guest's confirmation is still queued (no reminder is). Skipping it when the start has passed is a choice for the owner.

**183. Auto-made combinations have `min_covers` one below their seats** *(noted 11 Dec 2026, BK2 A)*
- `comboForTables()` (and `/tables` and admin-override before it) make them that way, so the pickers' seats line reads, for a joined pair reused later, "4 people at T4 + T6, which seats 7 to 8" for an ordinary party: noise from the stored minimum, not a limit.

**184. The Bookings list keeps one drawer mounted while the selected row changes** *(noted 11 Dec 2026, BK2 A)*
- `Bookings.jsx`'s inline panel has no `key`, and `BookingDrawer` seeds its fields once, on mount, so after tapping another row the edit fields can still hold the first booking's values and a Save sends them to the second. Seen in the code, not in a browser. A one-attribute fix (`key={selected.id}`); worth doing first.

**185. Modification emails for a booking that has started or is seated** *(noted 11 Dec 2026, BK2 A)*
- The worker stops only closed bookings' emails; the staff ticks hide once a booking has started, but Pepper's `change_booking` and a hand-made `notify` still send one.

**186. Docs pages outside the bookings area still describe the old admin-override and Walk In** *(noted 11 Dec 2026, BK2 A)*
- `admin/src/pages/docs/api.jsx` (the admin-override row: no `{ date, time }`) and `admin/src/pages/docs/admin-portal.jsx` (Walk In described by its name) belong to other areas; their owners update them.
- Added 12 Dec 2026 (BK2 B review): `admin/src/pages/docs/ai-assistant.jsx` (pepper) still says `bookings.source` is "Which AI channel made the booking (NULL = not AI)"; since BK2 B a walk-in stores `walk_in`, so a non-null source is not always AI (reports read `COALESCE(source, 'direct')` and are right). Pepper's staff tool answers `made_by: 'walk in'` for a walk-in (`api/src/ai/tools/staff.js`, `b.source.replace('_', ' ')`), which reads plainly but is no AI channel. Pepper's owner corrects the row and decides on `made_by`.

**187. The drawer's day-and-end save can half apply** *(noted 11 Dec 2026, BK2 A; done 12 Dec 2026, BK2 A fix round)*
- ~~The drawer's date and time editor saves `/move`, then `/duration`. When `/duration` refuses (a 422 for an end it judges wrong after the move), the move has already gone through and stays; the drawer shows it with the refusal. Seen in the code; it was so before BK2.~~ — done 12 Dec 2026 (the review found it failing every time on a change of day with a new end, the end built on the old day, and the ticked email lost): `PATCH /:id/move` takes `ends_at`, and the drawer sends the new start and end in one request, the end on the new start's day. `/duration` is for a new end alone.

**189. Found in BK2 A's fix round, not built** *(noted 12 Dec 2026, BK2 A)*
- `GET /api/bookings?date=` (`ListQuery`) still takes a date that only matches the pattern (30 February), the same kind as the fix round's finding 3. Use the `Day` schema there too.
- Several `booking_rules` reads have no `tenant_id` filter of their own: `/slots`, POST `/`, admin-override and `/relocate` in `routes/bookings.js`, `rescheduleBooking()` in `guestBookingSvc.js` and `holdBooking.js`. They run inside `withTenant()`, so RLS holds, but rule 1 asks for the filter. `venueSlots()`' combination subquery has none either (older than BK2).
- The phone's Time editor saves with `/move` then `/guest` when the covers change too. If `/guest` fails, the move stays and its email is not sent: the same shape as 187, on the phone. `/move` could take the covers the way it now takes `ends_at`.

**190. Found in BK2 B, not built** *(noted 12 Dec 2026, BK2 B)*
- The drawer's table edit shows who would move only after Save (the phone's Table editor runs `/relocate` with `dry_run` on each pick). The same query and box would fit under the drawer's tiles.
- Manual allocation keeps its own table list (checkboxes, Booked from the one day's list, no names) rather than `TablePicker.jsx`; a booking from the night before that runs past midnight is not marked there.
- The office's Walk In has no name field (the phone's Walk-in has one); the drawer renames it after.
- An end more than a day after the start can't be set from the phone's Ends editor (the end is read as the same or the next day).
- `GET /bookings/slots` plans each moves time twice: `canWidgetDisplace()` (core) chooses the combination, then the route runs `planDisplaceCombo()` again for its names. Returning the plan from `canWidgetDisplace()` would halve it (a core change).
- Each pick of one table in the phone's Table editor runs the real cascade with its row locks inside a rolled-back transaction; on a busy evening many quick picks take the same locks briefly. A plan-only read (no locks) would be lighter.
- On a short Timeline tile the Walk-in chip takes room from the name (a 90-minute walk-in at 1280 px reads "2 W... Walk-in"); a smaller mark on tiles, or the chip giving way first, would keep the name.

**437. Slots fail on an alternative schedule's open day** *(noted 19 Dec 2026, the holiday-days test fix; done 19 Dec 2026, migration 368)*
- ~~`get_available_slots()` (`migrations/346_bookings_staff_slots.sql`) reads `v_override.id` in its sittings query while the record is unassigned when the date falls in a schedule exception with an open day template (`v_use_exception` true). PL/pgSQL raises `record "v_override" is not assigned yet`, so widget and staff slots answer 500 for every such day (the test fixture's New Year exception on a Friday showed it). Migration 015 fixed the same mistake for `v_exc_template`. Fix: a `v_override_id uuid` that stays NULL unless an override is found, used in the query.~~ — done 19 Dec 2026 (migration 368): `migrations/368_bookings_slots_exception_days.sql` is 346's body with the override's id in the uuid `v_override_id` (NULL unless an override is found), so an exception's open day gives its own sittings. Tests: `api/test/bookings-exception-days.test.mjs`. The bookings fixture's `CLOSED` (`api/test/support/fixtures/bookings.mjs`) no longer skips 1 Jan 2027, the New Year exception's Friday.
- Left: nothing.

**438. The widget's one-shot `/book` doesn't check the schedule** *(noted 19 Dec 2026, the holiday-days test fix)*
- `POST /widget-api/venues/:venueId/book` (`api/src/routes/widgetApi.js`, the AI agents' one-shot booking) checks the booking rules and assigns a table but never asks `get_available_slots()`, so under a fake clock it booked 13:00 on 25 Dec, a closed day. If that isn't meant (for example for a staff-side agent), it should refuse a time that isn't a free slot, as the hold route does.
