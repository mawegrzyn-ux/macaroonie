# History: texts

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **Sending texts, and the booking texts** (31 Dec 2026, migration 444; `docs/TEXT_MESSAGES.md` steps 1 and 2): the owner's ask. A Texts page where a group connects its own Twilio account, with a daily limit, what was used, a test, the numbers that get none and every text sent; a text when a booking is made and one on the day, in the venue's words; a short link to the booking's page with Yes, we're coming; Asked to confirm and Guest confirmed on the booking. `services/textSvc.js`, `bookingTexts.js`, `textLinks.js`, `textProviders/twilio.js`, `jobs/text-messages.js`, `pages/Texts.jsx`.
