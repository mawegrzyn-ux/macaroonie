# Outstanding: emails

What is not built, known limits and follow-ups in this area (`docs/claude/areas/emails.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work (item 6 moved here from `bookings.md` when the area was made, 12 Dec 2026); a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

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

**191. Found in Emails PR 0, not built** *(noted 12 Dec 2026, Emails PR 0)*
- Infra's notes (`docs/claude/areas/infra.md`, the `api/test/` key file and "A new area's fixture file needs an `order`") and Docs → Deployment → Testing (`admin/src/pages/docs/deployment.jsx`) still give booking emails as an example of a late fixture step ("booking emails after purchasing"; the Docs also say "three" areas have one, which was five and is now four). The email template and settings steps are now the emails fixture's own `fill` at `order` 130. Infra's files, so left as they are.
- From the email designer's spec, section 9 (the area's edges): the email queue's worker (`jobs/notifications.js`) and Pepper's `email_log` tool (`ai/tools/site.js`) stay in bookings and pepper; `shared/nav/index.js` is claimed by ordering, a misfiling (it gathers every area's menu records).
