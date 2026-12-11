# Outstanding: bookings

What is not built, known limits and follow-ups in this area (`docs/claude/areas/bookings.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**1. Booking widget — Stripe deposit flow** *(shipped with migration 220; follow-ups in item 36)*

**4. Customer hard delete** *(done 22 Nov 2026)*
`DELETE /api/customers/:id` (owners, Customers Manage) and Delete this customer on the customer's panel, asked twice. The record goes; bookings, online orders and loyalty membership stay without the link (ON DELETE SET NULL) and keep the guest's details written on them, so it is for test and demo data, not erasure (use Anonymise). Nothing deletes the bookings themselves.

**6. Email system loose ends**
- ~~`nodemailer` is not in `api/package.json`~~ — done 22 Nov 2026 (nodemailer 10; `secure` left unset now follows the port: TLS from the start on 465 only). SMTP has still never sent through a real server.
- ~~Guest manage page `POST /modify` lacks slot validation~~ — stale: it checks
  `get_available_slots()` and table allocation (now in `services/guestBookingSvc.js`).
- ~~Stripe webhook confirmation path does not schedule reminder emails~~ — stale: every
  widget, deposit and Pepper booking goes through `afterNewBooking()` (`services/holdBooking.js`),
  which schedules the reminder (migration 220).
- After deploy, clear stale BullMQ jobs in Redis — the `notificationQueue` job name
  changed to `'booking_email'` (with required `venueId` field), so old-format jobs
  enqueued before the change will fail forever.
- Legacy `src/services/notificationSvc.js` is dead code — safe to delete.

**65. Bookings on the phone: what stays in the office** *(25 Nov 2026; built 10 Dec 2026, BK1, migration 344)*
- ~~New booking on the phone books only times free as they are (the slot path): no table of your choice, no time that needs another booking moved (displacement), no walk-in.~~ — done 10 Dec 2026: the phone's New booking has Free times (with "Free if others move", `move_others` on the hold), Choose a table and Walk-in (Manual allocation).
- ~~A staff booking with no email keeps the hold's stand-in address, and its confirmation email goes nowhere. The office New booking sends `guest_email: ''` when the field is blank, which `POST /bookings` refuses.~~ — done 10 Dec 2026 (owner decision: NULL, and no emails): blank is NULL on every staff path, the stand-ins are gone from the code and the rows (migration 344), and the booking shows No email.
- ~~Times on the phone pages are the phone's own clock and time zone, as on the office Timeline.~~ — done 10 Dec 2026: the phone pages, the office Timeline, the drawer and New booking use the venue's clock (`components/bookings/venueTime.js`), and the bookings list's day is the venue's. The Bookings list page is item 173.
- ~~Editing a booking (guest details, time, table, notes) from the phone isn't built.~~ — done 10 Dec 2026: the sheet's Edit row (Guest, Time, Table, Notes), through the drawer's endpoints.
- What is left, cut from the build on purpose and brought to the owner: items 162 to 174.

**135. Booking pages and emails: the rest of the group's name and look** *(noted 6 Dec 2026, business names pull request 3)*
- Booking emails (confirmation, reminder, modification, cancellation) name only the venue: `MERGE_FIELDS` in `services/emailSvc.js` has `{{venue_name}}` and no group name. A field fed by `loadBusinessNames()` (the website name for the booking's venue) would let a template say "One Thai Soho" (`docs/BUSINESS_NAMES.md` section 4, Reports and emails).
- The manage page's logo and colour are the group's draft Brand & theme (`tenant_site.logo_url`, `primary_colour` in `bookingSelect()`), even for a location with its own look, which now gives the page its own name. Its own logo and colour (published, as the website shows them) would match.

**162. The moves engine's faults** *(noted 10 Dec 2026, BK1, cut from the build; done 11 Dec 2026, MV1)*
- ~~What: `occupancySvc.js` (core) can plan a combination at another venue or one switched off, land a moved booking on a seated party or a hold, carry out moves that differ from those planned, and does not leave out the booking being moved.~~ — done 11 Dec 2026 (MV1, the owner said "do162"): only an active combination at the venue is planned; a combination with a party that is in, a locked booking, another venue's booking or a live hold on its tables is never planned or offered; each move applies only while the booking is as planned, and the freed combination and every landing place are checked free again under the table locks, else 409 `moves_changed` and the whole request rolls back. The widget and the phone offer fewer times with moves (accepted). Tests: `api/test/core-moves.test.mjs`.
- Fault (d), not leaving out the booking being moved, did not apply: every caller that moves others makes a new booking (the widget's slots, `/book` and hold, Pepper's guest hold, the staff slots and the phone's `move_others` hold); phone and office edits and `rescheduleBooking()` never reach the engine. So the engine has no booking exclusion; a caller that moves others while changing a booking adds one first (`core.md`).
- ~~Owner question (not blocking): fix the moves engine as a small separate core pull request next?~~ — answered: yes ("do162", 11 Dec 2026). What was found on the way and not fixed is item 176.

**163. Staff past the limits** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: booking past the cutoff, beyond book-ahead or at off-grid times under a "limits" tick; `get_available_slots` with a staff switch (`p_staff`, `p_exclude_booking_id`, migration 346); staff free times for the office and Pepper; the limit lines on a new booking; shared refusal codes and words.
- What stays: staff holds keep the cutoff and the guest's grid. Choose a table and Walk-in (Manual allocation) already ignore limits.

**164. Blocked cap-0 times and combination warnings in the staff paths** *(noted 10 Dec 2026, BK1, cut from the build)*
- What stays: cap-0 times show as today; no combination warnings.

**165. Emails on staff changes** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: a modification email when staff change time, table or guest; a confirmation when an email is added later; moving the reminder when the time moves.
- What stays: staff edits send nothing (as the drawer). The reminder fires at the time first set, to the booking's email at that moment.

**166. Customer matching and linking** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: matching by phone, relinking when staff change the email.
- What stays: a customer is found or made by email at booking time only; edits don't relink.

**167. `manage_token` in staff responses** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: the area note says never expose it: trim the staff list, detail and change responses.
- What stays: staff routes return `b.*` with the token, as today.

**168. Office New booking modal** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: error lines on failed saves, its dead "move others" path (`displace_candidate` never set), offering moves in the office; a server-side wall-time body (`{date, time}`) for admin-override.
- What stays: the office New booking moves no one (its displace path is dead); Manual allocation and Walk-in book on a busy table as an overlap, as today. Errors are silent; `starts_at` is an instant from the browser (now venue time).

**169. Walk-in markers** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: a walk-in flag or source instead of the name "Walk In".
- What stays: walk-ins are status seated, named "Walk In" unless typed.

**170. Venue zone checks and other venue-time places** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: validating `venues.timezone` (migration 345), booking emails' times in the venue zone, the timeline's remembered day starting on the venue's today.
- What stays: zones come from the Venues page's list; emails as today; the timeline remembers the last day picked.

**171. Other existing faults seen on the way** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: `POST /holds` doesn't check a plain `table_id` belongs to `venue_id`; `/notes` doesn't broadcast; `/tables` finds a combination across venues; `/move` checks only the table sent, so a time change on joined tables doesn't check the other tables (drawer and phone).
- What stays: as today; the phone only sends its own venue's ids; a joined booking's time change checks its first table only, as the drawer.

**172. Phone extras from v4** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: change the end time (Ends editor), edit the guest's own notes, a dry run before a table cascade, busy marks from the day before and after, opening the new booking's sheet after booking, the "changed since you opened" banner, the drawer's table picker refactor, an Unallocated choice in the phone's "Choose a table".
- What stays: the duration stays as booked (the drawer can change it); guest notes are read only on the phone; the cascade's result is shown after it runs; "Choose a table" needs a table (an unallocated booking is made from the office's Manual allocation).

**173. The Bookings list page on the venue clock** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: its time column, "Today" heading and Today button.
- What stays: they follow the device's clock, as today (the list itself is the venue's day, from `GET /bookings`); for a venue and device in the same zone nothing differs.

**174. Showing who moves** *(noted 10 Dec 2026, BK1, cut from the build)*
- What: guests' names, covers and from/to tables on the phone's "Free if others move" times, and what moved after the hold.
- What stays: like the widget, the phone moves them without listing who; the moved bookings show on their new tables once the list refreshes (broadcast).

**175. A cancelled booking's reminder is still sent** *(noted 11 Dec 2026, BK1 docs)*
- `processEmailJob()` (`jobs/emailWorker.js`) skips a reminder only when `reminder_sent_at` is set or the booking has no email; it doesn't look at the status, and nothing removes the queued `reminder-{bookingId}` job on a cancel or a no-show. So a booking cancelled before its reminder fires still gets the reminder. Help (Booking Emails, Reminders) says it is skipped. Found while writing BK1's docs; not part of the four stories, so today's behaviour is kept.
- Owner question: skip closed bookings (cancelled, no-show, checked out) in the worker, as Help says, or correct Help? A worker skip is small (a status check beside the `reminder_sent_at` one, and a test); a booking set back to confirmed before the reminder time would still be reminded by the job it kept.

**176. The moves engine: found while fixing it (MV1), not fixed** *(noted 11 Dec 2026, MV1)*
- The hold routes take a named combination that is **already free** without checking it is the venue's, switched on or big enough (the widget's `POST /holds`, and the staff `POST /holds` without `move_others` or when the combination has come free); the widget's `table_id` path doesn't check the table's venue either (item 171 lists the staff one). The engine itself never plans another venue's or a switched-off combination now.
- `admin-override`'s `displace_conflicts` and `/relocate`'s cascade are separate move engines in `routes/bookings.js`. admin-override's moves seated and arrived guests, ignores holds and bookings on a table through a combination, counts checked-out bookings as busy and falls back to Unallocated; no screen sends it today (item 168).
- A moved booking is checked free for its own times only, not its buffer after (`buffer_after_mins`), while a new booking keeps its length plus the buffer.
- ~~New with MV1: a move could deadlock with a hold, confirm or staff move on the same tables, answering 500~~ — fixed in MV1's fix round: the engine takes its table locks before any row and never waits on a landing table (tried for a second, then 409 `moves_changed`). The cost: a landing table another writer holds for over a second refuses the moves instead of waiting. `middleware/error.js` still maps no `40P01` for any other deadlock (a shared file; mapping it is its own change).
- The widget's back button from the details step to the times (`goto(3)` in `reservations_widget.eta`) doesn't reload them, so after a 409 on the hold the same time is still offered and a second try gets a second, different refusal. Seen in the code only; it was so before MV1 for every hold refusal.
- The widget sends a time with no zone (`state.date + 'T' + slot_time + ':00'`) and its hold reads it with `new Date()`, so in the server's zone, not the venue's; the code comment says the server converts it. Seen in the code only, not checked against the server's zone setting.
- Who moves is not checked against what was listed (no list of the bookings expected to move): it needs item 174 (showing who moves) first.
- `planDisplaceCombo()` doesn't check the party fits the named combination (`min_covers` / `max_covers`). The dry run requires the fit and the phone and the widget send only a combination it chose, so only a hand-made request can free a combination too small or too big for the party; with the first point, the two hold paths would be fixed together.
