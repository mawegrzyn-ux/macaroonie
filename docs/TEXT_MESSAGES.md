# Text messages, and phone orders paid by a link

The owner, 31 Dec 2026: a text after a booking and one on the day to confirm it; and an order taken over
the phone at the till, paid through a link sent by text, which the guest can look at and, where the venue
allows it, change. Paid, it goes to the kitchen.

## 1. In short

- A group connects **its own texting account** (Twilio) on the Texts page. SendGrid is Twilio's too, but
  sends email only: another product, another account, other keys.
- **Bookings**: a text when it is made, and one on the day that asks the guest to confirm. Each is switched
  on per venue, in the venue's own words.
- **Phone orders** are **online orders taken at the till** (section 5), not till checks.
- UK mobile numbers only, with limits, so nobody can run up the bill.

| Step | What | State |
|---|---|---|
| 1 | Sending texts: the account, the log, the limits | built 31 Dec 2026, migration 444 |
| 2 | The booking texts and the guest's Confirm | built 31 Dec 2026, migration 444 |
| 3 | Phone orders at the till, with a payment link | built 31 Dec 2026, migration 445 |
| 4 | The guest changes their order from the link | built 1 Jan 2027, migration 446 |

## 2. The provider

Behind one small interface (`api/src/services/textProviders/`): `check(account)`, `send(account, message)`,
`readReport(account, request)`. A stand-in replaces it in tests.

| | About | Notes |
|---|---|---|
| **Twilio** (chosen) | 0.056 US dollars a text, about 4 to 5p | Well documented, says whether each text arrived, one account can later rent a number for replies |
| The SMS Works | from 2.4p plus VAT | UK only, says it gives back what isn't delivered. The cheaper second choice: one more file |
| ClickSend, Vonage | about 3.5 to 4p | No clear advantage |

Prices are from web searches on 31 Dec 2026, as no provider's page could be opened from the build
environment: **look at Twilio's own page before signing up**. Ofcom published rules against scam texts on
15 July 2026 which make providers check business senders. When they start and what Twilio asks for were not
found: expect to be asked who the business is.

**What the build assumes of Twilio, and nobody has seen work yet**: the Messages address with the account's id and its auth
token, `ValidityPeriod`, and the signature on its reports (HMAC-SHA1 over the address and the sorted
fields). First real use: save the account, send one test text to your own phone, and see it turn to Arrived.

## 3. Sending

- A text is a row (`text_messages`) before it is anything else. The request only writes the row; a job sends it.
  Redis down loses nothing: the job looks for waiting rows every minute.
- **Never twice.** `once_key` is unique at a venue (a booking's text for a start time), and a row is claimed
  (`queued` to `sending`) before the provider is called. When the provider's answer never came, the row is
  `unsure` and is not tried again: a guest with no text is better than one with two. Only an answer that says
  "not taken" (429, 503) is tried again, three times.
- **What is asked again as it leaves**: the group's switch, the number on the No texts list, the booking still
  open, ahead, and with that same number and start; and the text not older than two hours.
- **Limits**: the group's own daily limit in texts paid for (100 to begin with), 6 to one number in 24 hours, and for
  bookings guests make themselves 5 an hour and 12 a day from one visitor. The daily limit is counted under a lock.
- **UK mobiles only** (`ukMobile()`, `shared/phone.js`): 071 to 075 and 077 to 079. Not 070 and 076, which cost the
  sender more. Landlines get none.
- **Words** (`shared/texts.js`): 160 plain characters to a text, 70 once a character isn't plain. Curly quotes,
  long dashes and most accents are made plain. Three texts at most. A guest's name is cut to its first word and to
  letters: anyone can type a name into the booking widget, and it must not carry an advert to a stranger.
- **A practice group or practice location** never sends: the row says Practice and costs nothing.
- **Kept**: the number and words for 90 days, then only that a text was sent. A link is kept sealed until the text
  has gone, then not at all: the log shows `[link]`. Erasing a guest clears theirs, and their export has them.
- **No texts**: a guest taps "Don't text me again" on the page the link opens, or staff add the number. Only a keyed
  hash and the last three digits are kept, so it outlives the guest's erasure.

## 4. Bookings

**After booking**, however it was made (website, chat, staff). Not a walk-in, not one that has started.
To everyone, or only to guests with no email address, so that nobody has to be told twice.

**On the day**, at a time the venue sets (10:00 to begin with), on the venue's clock:
"are you still coming? Your table for 4, Fri 2 Jan at 19:00. Please answer here". Not to a booking made or moved that same day (they have
just heard), one within an hour, or one already confirmed by the guest. A text that couldn't go within two hours of
its time doesn't go: a job that was down all morning must not text everyone at 17:00.

**The link** opens the manage page the emails use (`/manage/<token>`), with **Yes, we're coming** at the top. It has 12
letters and digits, from `text_links`; only its hash is kept; it stops two days after the booking. **Opening it does nothing**: phones and message apps
open links to preview them, so confirming and cancelling are buttons that send a form.

**A sender name can't take a reply**, so "text YES" would need a rented number. The link needs none.

**What staff see**: `Guest confirmed` (green) and `Asked to confirm` (amber) on the booking in the list, the
timeline, the phone and the booking itself. Confirming also moves Not confirmed to Confirmed, or to Re-confirmed where
the venue uses that. Nothing is cancelled when a guest doesn't answer. Moving a booking clears both marks.

## 5. Phone orders: an online order, taken at the till

| | A till check | **An online order** (chosen) |
|---|---|---|
| Delivery areas, charge, minimum, address | none on the till | there |
| Paying by link | would be new | the gateways, the read back, refunds, paying twice |
| Reaches the kitchen only when paid | checks fire when sent | that is how it works |
| Orders board, ready, sent out, emails | new | there |
| Sales by channel, tax, reports | in the till's | in online orders' |
| X and Z figures | would hold money the till never took | rightly not there |
| The till's own prices, menus and discounts | yes | no: the online menu and its prices |

Two implementations of delivery and of paying online is what rule 12 is against. The price of this choice: the phone order
uses the **online menu**, so a dish not sold online can't be on it, and it isn't in the till's Z report but in
Online orders, as website orders are.

- `orders.channel = 'phone'`, made by `createOrder()` with who took it. A venue switches phone orders on by
  itself: guests' online ordering may be off or paused, but the online menu, hours and a card gateway must be set up.
- **At the till**: Phone order opens the online menu, then the guest: name, mobile, allergies (asked, never skipped),
  collection or delivery with the postcode check and Find my address, and the time. Then **Text the link**.
  Its own permission. With no internet it says so and keeps what was typed.
- **Waiting for payment** is a list on the till: who, how much, how long is left, with Send again, Change and Cancel. It says when
  one is paid.
- **The link runs out** (30 minutes to begin with, never after the promised time could no longer be met). It
  holds the order's place in its time slot until then. `PENDING_TTL_MINS` becomes the order's own `pay_by`.
- **Paid**: only when the gateway says so, by its webhook or read back, through `applyPaymentResult()`, once.
  A second payment goes back by itself, as today.
- **Paid late**: a payment on an order that ran out or was cancelled is refunded by itself and both sides are told. Today
  it is only noted for staff: that changes for phone orders.
- **As it is paid**, the time is looked at again. For "as soon as possible" the time is worked out afresh. A
  chosen time that has passed moves to the next one, and the page says so. A dish that sold out since: checked before the card
  is charged, and the guest is told to ring or change it.
- **The page** (`/manage/order/<token>`): the order, the time, the total, and the card form. Of the address only its first line and
  postcode; no phone number or email. In the group's Brand & theme. Never cached, never sent on as a referrer.

**As built** (31 Dec 2026): *Change* on the till makes a new order that takes the place of the unpaid one (`replaces_id`), with a
link of its own; the old link says so. It is one step for the server and leaves both orders as they were agreed.
The till asks for the list every 10 seconds. In a practice location no text goes out: the till shows the link.

## 6. The guest changes the order

The venue's setting, all off to begin with: dishes and amounts; notes; the time; the address.

- The server prices it again with the same rules: menu, sold out, minimum, postcode, time.
- Each save makes a new version. What was agreed on the phone stays in the order's history, with who changed what.
- **Two at once**: a change names the version it was made from; if staff changed it meanwhile the guest sees the new one
  and is asked to look again. Starting to pay locks the version: a change then cancels that payment first.
- Allergies: a guest may add to the note, never empty what was said on the phone.

**As built** (1 Jan 2027): the change page is the website's ordering page in a mode of its own (`orderChange`), so the menu, the dish
window, allergens, prices and times are one implementation. Each save is a new order in the old one's place, as when staff change it; the
link and the texts move to it, so the guest keeps one link. The version a change names is the order's id. No more time to pay than they
had, and ten changes at most. Staff's own change does not move the link: they may have corrected the number, and the old one must see nothing.

## 7. Rules for texts in the UK

A text about the guest's own booking or order is a service message, so it needs no marketing consent. It stops being one
the moment it advertises: the Texts page says so beside the box. It says who it is from. The platform's privacy page
names Twilio. The group's own privacy words should say that a number is used for this: the owner's adviser confirms.

## 8. WhatsApp

A separate piece (`docs/WHATSAPP.md`). Shared: `ukMobile()` and the No texts list. Its chats are conversations and stay in their own
tables; a text sent from here is one line in `text_messages`.

## 9. What only the owner can do

1. Open a Twilio account in the restaurant's name, add a card and a top-up, and set Twilio's own limit to the UK only (Messaging, Geo permissions).
2. Copy the Account SID and Auth Token from Twilio's first page to **Texts, Set up**. Never into a chat.
3. Choose the sender name: at most 11 letters or digits, like `OneThaiCafe`. Twilio may ask for papers.
4. Send a test text to your own phone.
