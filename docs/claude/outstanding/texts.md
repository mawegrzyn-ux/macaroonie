# Outstanding: texts

What is not built, known limits and follow-ups in this area (`docs/claude/areas/texts.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending.

**845. Never met the real Twilio** *(31 Dec 2026)*
- Built against a stand-in, from what is known of its API: its pages couldn't be opened from the build environment. First real use: connect the account, send a test to your own phone, and see it turn to Arrived (that proves the signed report too). Then one booking on the website, and one asked to confirm.
- The price, what Twilio wants for a sender's name in the UK, and when Ofcom's rules of July 2026 start are to be read on their pages.
- A reason Twilio gives that isn't in `twilio.js` reads "Twilio couldn't send it."

**846. The guest's changes to a phone order** *(31 Dec 2026)*
- Step 4 of `docs/TEXT_MESSAGES.md` (section 6) is designed, not built: today they ring and staff tap Change. Step 3, phone orders, is built (item 850).

**847. Booking texts: what is left out** *(31 Dec 2026)*
- No text when a booking is moved or cancelled: the email says it, and a guest with no email is told by staff.
- Nothing sends the day's question again, and staff can't send either text by hand from a booking.
- A guest whose number isn't a UK mobile isn't in the Sent list at all, so nothing says "this guest wasn't asked".
- No filter on the Bookings page for guests who haven't answered.
- Replies: a text from a name can't be answered. Reading replies needs a rented number and a door for them.

**848. Texts elsewhere in Macaroonie** *(31 Dec 2026)*
- Pepper can't say what was sent, nor switch a text on. No report subject for texts. Today has no card for an account that stopped working: only the Texts page says it.
- A location opened like another one doesn't get its booking texts, and nor does a practice group's copy.
- The words of a group's own privacy page (Make legal pages) don't mention texts yet. The platform's privacy page names Twilio.

**849. Limits of the limits** *(31 Dec 2026)*
- A booking made through the public AI connector isn't counted by visitor: nobody knows who asks. The number's limit and the day's hold.
- The visitor's limit is by address: guests behind one office network share it. With Redis down a guest's own booking gets no text.
- Numbers of the Channel Islands and the Isle of Man that look like UK mobiles may cost more. Twilio's own country switch is the guard.
