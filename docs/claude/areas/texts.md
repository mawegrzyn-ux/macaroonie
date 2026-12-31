# Texts

Covers: text messages (SMS) to guests: the group's texting account, sending, limits and the log, the numbers that get none, the booking texts and the guest's Confirm; next, phone orders paid by a texted link (`docs/TEXT_MESSAGES.md`, the design).

Key files and mistakes to avoid for this area: read it before changing code here. What shipped is in `docs/claude/history/texts.md`, what is left in `docs/claude/outstanding/texts.md`. The index of all areas is in `CLAUDE.md`.

## Key files

- `shared/texts.js` (public): the standard words, filling, how many texts one is charged as, what can't be saved. `ukMobile()` is in `shared/phone.js`.
- `api/src/services/textSvc.js` (public): the one way a text leaves: `queueText()` in the caller's transaction, `wake()` after it, `sendText()`, `sweepTexts()`, `readReport()`, the account, `stopTexts()`, `eraseTexts()`, `textsOf()`.
- `api/src/services/bookingTexts.js` (public): `textNewBooking()`, `askToConfirm()`, `stillRight()`, `afterText()`. Called by `afterNewBooking()` (`holdBooking.js`) and the two staff routes in `routes/bookings.js`.
- `api/src/services/textLinks.js` (public): the short link; `loadBookingByToken()` (bookings) reads it.
- `api/src/services/textProviders/`: `twilio.js` behind `providerOf()`. A new provider is one more file with the same four functions.
- `api/src/jobs/text-messages.js`, `api/src/routes/texts.js`, `api/src/venueAccess/texts.js`.
- Bookings' side: `confirmByGuest()` and `canConfirm()` (`guestBookingSvc.js`), `/manage/:token/confirm` and `/no-texts` (`manageBooking.js`), `views/manage/index.eta`, `components/bookings/guestAnswer.jsx` (the two marks).
- Office: `pages/Texts.jsx`, `components/texts/` (`textWords.js` has every reason in words).
- Tests: `api/test/texts-sending.test.mjs` with `support/fake-twilio.mjs`, `api/test/texts-page-words.test.mjs`, `shared/test/texts.test.mjs`.

## Mistakes to avoid

> Append-only: never delete an entry, only correct one that turns out to be wrong. New entries go at the end.

- **A text nobody is sure about is never sent again** (31 Dec 2026): Twilio has no key that makes a second try harmless, so a time-out, a dropped line, a 500 or a process that died after `sending` is `unsure`. Only a 429, a 503 or a connection never made goes back to `queued`.
- **A new kind of text** is a kind in `KINDS` and the migration's CHECK, a file with `stillRight()` and `afterText()` named in `about()` (`textSvc.js`), and a `once_key` that says what makes it the same text. Never call a provider from a route.
- **The link of a text is a key to somebody's booking** (same day): `body` holds `[link]`, the link itself is in `link_secret`, sealed, and gone once the text is. Never log or return a filled text.
- **Opening a link does nothing** (same day): phones and message apps open links to preview them. Confirm, cancel, pay and "no more texts" are forms that are sent.
- **Anyone can type any name and number into the booking widget** (same day): what a guest typed goes into a text only through `nameForText()`, and a text a guest causes is counted with their address (`textNewBooking(..., { ip })`).
- **The day's question has a time that ends** (same day): `askToConfirm()` asks for two hours from the venue's time. Without the end, a job that was down in the morning would text everyone at 17:00.
- **Whether a booking was asked is a column a trigger clears** (same day): `confirm_asked_at` is set when the text has gone, not when it is written, and taken off again when it is reported as not arrived (`afterText()`), so the list never says Asked for a landline or a refused number. Many routes move a booking; the trigger `bookings_new_start` covers them all.
- **`practice_policy()` tables have no unique index over the group** (same day): `once_key` is unique with `venue_id`, or a hidden practice row would refuse a real one. `practice-sweep.test.mjs` checks it.
- **An in-process call has this server's address** (same day, found in review): the chat books through `callApi()`, so `req.ip` was the same "visitor" for every chat of every group, and the sixth booking of an hour got no text. A route that counts a guest reads `visitorOf(req)` (`middleware/auth.js`), and a guest's context names them with `visitor`.
- **"Don't text me again" is about the number the text went to** (same day, found in review): the booking's own number may have been put right since. `text_links` keeps the hash it was sent to; `stopByLink()` uses that.
- **An area switched off on Roles and access is off** (same day, found in review): its page can't be opened any more, so nobody could stop the texts. `settingsOn()` is the one question.
