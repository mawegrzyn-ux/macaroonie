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

**192. The email designer after PR 1: limits and follow-ups** *(noted 12 Dec 2026, Emails PR 1)*
- The owner's mail-app check (the spec's 7.3) is not done: a test send of each booking built-in to Gmail web and app, Outlook for Windows and on the web, Apple Mail and iOS Mail, light and dark (the outer frame dark too, headings in the email's font in Outlook for Windows). One fix round after it, estimated as 1b. The checklist is with the PR. The nine built-ins of PRs 2 to 6 (16 Dec 2026) need the same check and have been seen only in Chromium screenshots: order confirmed, order ready and order cancelled (the order lines table); voucher sent as a gift, voucher to its holder and the buyer's receipt (the voucher card, a `bgcolor` table, and the code with its hosted QR picture); the loyalty sign-in code; the kiosk receipt (the `pre` part, `&nbsp;` lines in a 13px monospace font); the booking change code. They are the first built-ins to use the card, code, lines and pre parts (the booking ones use rows only).
- ~~Only the booking emails are kinds. Online ordering (`jobs/orderEmailWorker.js`, still its own HTML; Docs → Web ordering still says built-in templates), vouchers, loyalty, kiosk receipts and Pepper's booking codes come in PRs 2 to 6 of the spec.~~ — done 16 Dec 2026 (Emails PRs 2 to 6, no migration): every guest email is a kind, each in its area's `shared/emails/<area>.js` with its sender on `buildGuestEmail()` and a plain-text part. Their follow-ups are in the areas' files: ordering 300, vouchers 301, loyalty 302, kiosk 303, pepper 304.
- In dark mode the footer's Privacy policy link takes the primary colour's dark variant (`.e-text a`), not the muted colour. Dividers add nothing to the plain text.
- The sanitiser drops a text node with a mark it doesn't allow, words and all (by design: a forged mark takes its words with it).
- The preview's request isn't aborted when a newer draft comes: one is in flight and stale answers are dropped, because `useApi()` (core) takes no abort signal.
- A pasted `{key}` in rich text stays as words (the designer then says to use Insert field); only a typed one becomes a field. No question on a browser reload or back with unsaved changes (the pickers and tabs ask); the tab isn't kept in the address (only `?kind=` and `?venue=`).
- A test send counts toward 20 an hour per tenant from `email_log` (`%_test`), the Widget test page's too, but `/send-test` itself isn't limited.
- Small words left elsewhere: `api/test/secrets-and-tokens.test.mjs` line 77's comment says "Booking emails"; `api/src/config/modules.js` line 121 holds a typographic apostrophe inside a string (older than PR 1). Pepper's Help keeps a "Booking emails" heading and `venues.jsx` / `ai/tools/site.js` their words on purpose (they mean the booking emails).

**193. Found in the Emails PR 1 review, not built** *(noted 12 Dec 2026, Emails PR 1 review fixes)*
- The Media library's module list lives in four places: `api/src/routes/media.js` and `mediaAltAi.js` and `admin/src/components/media/MediaLibrary.jsx` (website, Guest emails added in the review fixes) and `PICTURE_MODULES` in `shared/imageMakers.js` (pepper, not changed), so Guest emails Manage alone can upload and edit pictures but can't have Pepper make one. One list (rule 12) is not built.
- A block's problems show at the top of its settings and as a mark on its row, not under the box they are about (a button's link, a picture's address): Help says so. Per-box problems are not built.
- Typing in a saved text block and then undoing it leaves Save on: the editor's JSON differs from the stored one in key order and default attributes. Only opening the block no longer turns Save on.
- In dark mode an order's "small" and "discount" total rows take the light text colour, not the muted one (readable; no booking email draws an order, PR 2's do).

**340. Pepper in the email designer: not built, and its limits** *(noted 17 Dec 2026, Emails PR 7b)*
- Pepper's chat can't write an email's words (the owner's question 1 in the Pepper assist spec, answered inline only for now). A `write_email_words` tool would open the designer on the kind with the words loaded as a proposal (a link with a one-use proposal key) and never save: a save behind the designer would land under the person's unsaved draft. Worth building once people ask for it in chat.
- Words only (the owner's question 2): no "suggest a layout" assist that adds, removes or moves blocks.
- No Pepper button on the Subject card, on a heading or on a button's words (the whole-email ask covers them: "only the subject"); none for the look's words, a picture's words (the Media library's alt reader reads the picture itself, `mediaAltAi.js`), other languages, or marking the blocks Pepper changed in the block list.
- Underline is not in the markup: a box Pepper changes comes back without it, with a note to put it back with the U button.
- When `cleanLine()` drops a field from the middle of a one-line box (a field the subject can't hold, a maybe-empty field new to a heading), the words round it stay: a group-only voucher subject came back as "A gift for from {brand}", with the note. The person sees it in the preview and can Undo; keeping the box's old words instead would be the stricter rule.
- The vouchers kind's `value_left` field label holds its own example ("Under the value: left of £60 (once some is spent or added)", `shared/emails/vouchers.js`, the vouchers area's file), so "£60" reaches the model through the label, which `assistData()` sends. The fact check still sends back a new "£60" the model writes (facts come from the email's words and the brief, never labels). A label without the amount is the vouchers area's change.
- `usePepperWords()` (since 17 Dec 2026 Pepper's `usePepperProposal()`) has no automated test outside the browser check (the admin has no DOM test runner): the guards (another email open, Stop waiting, the draft changed), Undo after an edit and the strip's words are checked in the browser only.
- The client sets no timeout of its own (`useApi()` takes none, item 192): Stop waiting is the way out, and the model's answer still counts towards the allowance.

