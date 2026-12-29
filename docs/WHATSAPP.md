# WhatsApp for restaurant guests (plan)

**Status: plan, 28 Dec 2026, its eight decisions accepted by the owner the same day (section 11). Steps 1a and 1b were built on 29 Dec
2026 (migration 434) against stand-ins. No account is opened and nothing was sent to Meta or any provider.** Written from `main` at 1b20a9e (highest migration 432). Area: pepper. The research,
with every source and how it was read, is `docs/whatsapp-research/README.md`. Open items are in
`docs/claude/outstanding/pepper.md`, 804 to 807. **This is not legal advice**: section 7.4 lists what
a lawyer or Meta must confirm.

How a claim about the outside world is known is marked beside it:

| Mark | Means |
|---|---|
| **[read]** | The official page was opened and read on 28 Dec 2026 |
| **[index]** | The official page could not be opened from here. A web search limited to that official site described it. Probably right, but wording can be lost |
| **[report]** | Only other companies' articles say so |

Meta's, WhatsApp's and the ICO's sites are all closed to this environment, so nothing of theirs is better
than [index]. GOV.UK and legislation.gov.uk opened.

## 1. In short

1. **It can be done, and most of it exists.** The website chat already books, changes and cancels
   tables and answers menu and allergy questions. WhatsApp is a new way in to the same tools, plus
   three things the website has no need of: a line to Meta, a way for staff to step in, and knowing a
   guest by their number.
2. **It is allowed.** Meta's ban is on companies offering a general AI assistant as their product. A
   restaurant's own booking assistant isn't that. Since 14 December 2026 the UK's competition
   authority has also ordered Meta not to apply that ban for UK numbers [read].
3. **Start with a new number for One Thai Cafe, straight with Meta, in One Thai Cafe's own Meta
   account.** That needs no partner and no review of our app by Meta [index]. The number it uses
   today stays as it is.
4. **Its present number can join later and still work in the WhatsApp Business app**, but only through
   a company Meta has approved: Macaroonie once it is a Tech Provider, or a paid provider [index].
5. **Meta's charge is small at a restaurant's volume**: nothing for about 160 chats a month, about
   13 pounds for 300, about 80 pounds for 1,000, before VAT (section 9).
6. **The first thing real guests can try** is two builds: questions and new bookings on the new
   number, with a Confirm button, the chats readable in the office, and the restaurant's phone number
   as the way to a person. Staff answering in the chat itself is the next build.

What the owner was told before this plan, checked:

| Told | Now |
|---|---|
| Replies cost about 1.6p in the UK since 1 October 2026, first 1,000 a month free | Holds. 1.59p, excluding VAT [report]. The 1,000 are per phone number per month [index] |
| No approval needed for replies within 24 hours; approval for messages the restaurant sends first | Holds [index]. But those approved messages are now charged inside the 24 hours too, with no free allowance found for them |
| Meta bans general assistants and is reported to allow a business's own bot | Holds. The UK order of 14 December is new |
| Pepper, who answers on the website, answers on WhatsApp | The tools are Pepper's, the name isn't: by an earlier decision guests meet an unnamed booking assistant (`shared/assistant.js`). Decision 3 |

## 2. What a guest can do

### 2.1 Day one

| A guest can | How it works today (`api/src/ai/tools/guest.js`) | What changes on WhatsApp |
|---|---|---|
| Ask about the menu, diets and allergies | `find_dishes`: the menus guests are served, with sold out dishes and allergens | Section 6 |
| Ask the address and opening times | `get_restaurant` | Must also give one-off closed days, which it leaves out today (item 806) |
| Book a table | `check_availability`, `hold_table`, then a Confirm card | The card is a message with **Confirm booking** and **No thanks** buttons. The phone number is filled in by the code, not asked for |
| Change or cancel a booking | Reference and email, then a 6-digit code by email | The same on day one; easier in step 3 (section 4) |
| Order food, buy a voucher | Not in the chat | A link to the restaurant's own page, only where that is switched on |
| Ask for a person | Not in the chat | Day one: the phone number. Step 2: a person in the chat |

### 2.2 Left out, and why

- **Paying in the chat.** A venue that takes a deposit is answered with its booking page's link, as now.
- **Ordering in the chat.** Options, allergens and payment belong on the ordering page.
- **Loyalty points and voucher balances.** They need more certainty about who is asking.
- **Offers and newsletters.** Marketing: a different law and a higher price (section 7.3).
- **Voice notes and pictures.** Section 2.3. **Groups and calls.** Not planned.
- **Staff using Pepper by WhatsApp.** Possible later, as its own plan. Staff tools change money, pay
  and stock and show guests' details, so a phone number alone is not enough of a sign-in: it would need
  each number tied to a login, a second check for changes, and nothing personal on a lock screen.
  The Macaroonie Office app does this job today.

### 2.3 What is different from the website

| | Website chat | WhatsApp |
|---|---|---|
| Confirming | A window over the page | Up to 3 buttons, 20 characters each; the text above them up to 1,024 characters [index]. "Confirm booking" is 15 |
| Choices, such as free times | Text | A list of up to 10 rows, 24 characters a row [index], or plain text |
| Text | Streams as it is written | Whole messages. The "typing" sign shows for up to 25 seconds [index] |
| Length | Any | Kept short by instruction: a phone screen, plain text, no tables. Each message costs, so one good message beats three |
| How guests write | One message at a time | "hi", "table for 4", "tomorrow?" in three messages. Today a second message during a reply is refused as busy; here messages are gathered (3.4) |
| How long a chat lasts | One visit | For ever, with days between messages. A new conversation starts for Pepper after 12 quiet hours, and every message carries today's date (item 806) |
| The table hold | 5 minutes unless the venue changed it | People answer WhatsApp later. If Confirm is pressed after the hold ran out, the same table time is tried again: booked if still free, otherwise the nearest times are offered and nothing is booked |
| Voice notes | None | Day one: "I can't listen to voice notes yet, please type it." The AI reads no sound, so this needs a transcription service, another company to approve (step 6) |
| Pictures and files | None | Day one: "I can't open pictures here." Not downloaded, not kept |
| Languages | Answers in the guest's language, by nature of the AI; never tested | The same. Dish names stay as on the menu. The fixed lines (6.2) exist only in languages a person has checked; English otherwise |

A typed "yes" doesn't confirm on day one. As on the website the button is what books, so a
misread sentence never can. The answer to a typed "yes" is "Please tap Confirm booking above."

## 3. How a message travels

```
guest -> WhatsApp -> Meta -> POST /webhooks/whatsapp/<token> -> stored in Postgres -> "200" to Meta
                                                                      |
guest <- WhatsApp <- Meta <- sender <- fixed line, staff or Pepper <- worker (one per chat)
```

### 3.1 The door

`/webhooks/` already reaches the API (nginx), and Square's and Stripe's webhooks set the pattern: an address
with a random token per connected account, and a signature check.

1. **Setting up**: Meta calls the address once with a word we chose; it is answered only if the word matches.
2. **Really from Meta**: each message carries `X-Hub-Signature-256`, a signature over the exact bytes sent,
   made with the Meta app's secret [index]. It is checked on the raw body in constant time, before
   anything is parsed. No match: 401, nothing stored.
3. **Whose it is**: the token finds the account in system mode, and the phone number id inside the
   message must be one of that account's. Both must agree, so one group's correctly signed
   message can't name another group's number. From there on everything runs in `withTenant()`.
4. **Which venue**: the number has a venue, or is the group's. For a group's number Pepper asks which
   restaurant, unless there is only one.
5. **Its own rate limit.** The API's 200 a minute per address would block Meta, which sends for everyone
   from a few addresses. Messages also come in batches of up to 1,000 [index], so the body size
   allowed here is set on its own (nginx's too; the figure is to be confirmed at the build).

### 3.2 Repeats and order

- Meta sends again for up to 7 days until it gets a 200, and says repeats are ours to catch [index].
  Each message has Meta's id, unique in our table: a repeat stores nothing and starts nothing.
- Nothing found promises order. Messages are read by Meta's own time, then by arrival.
- **Old messages after an outage**: Pepper is told how old one is. Older than 24 hours can't be answered
  for free or without a template, so it goes on the staff list instead.

### 3.3 Quick answer, work after

The webhook only stores and answers, then nudges a queue without waiting for it (CLAUDE.md rule 17:
Redis may be down). A sweep in the API itself, needing no Redis, picks up anything stored and
unanswered after 30 seconds. Nothing is lost if a process stops.

### 3.4 One reply at a time

The worker waits until the guest has been quiet for 3 seconds (10 at most), then takes everything
unanswered as one message. `ai_conversations.running_until` already keeps two turns apart
across processes. If the guest writes while Pepper is working, it answers again afterwards.

### 3.5 Sending

A row is written before the call to Meta and holds Meta's id after. Meta then reports sent,
delivered, read or failed through the same webhook. If we can't tell whether a message went out,
it is not sent again by itself: it is marked for staff. A booking's message is the
exception to silence: the booking exists, so the guest gets it on their next message, and by email.
`isPractice()` is asked before every send: this is a new way out (`docs/PRACTICE_LOCATION.md` 3).

### 3.6 Limits

| Limit | To begin with | Past it |
|---|---|---|
| One guest | 20 messages in 10 minutes, 60 a day | One fixed line with the phone number, then silence until it passes. Also stops two robots talking to each other |
| A message | 2,000 characters | "Please send that in shorter parts" |
| Pepper for guests, a group a month | An allowance of its own, apart from the staff's (9.3) | A fixed line with the phone number and booking link; managers told at 80% and at the end |
| Messages out, a group a month | 2,000 in the trial | The same |

### 3.7 When something is down

| What | What happens |
|---|---|
| The AI is busy or down | Two more tries within 2 minutes, then one fixed line: "Sorry, I can't answer just now. Call us on ... or book at ...". Staff see the chat as waiting |
| Meta is down | Replies wait and are tried again for an hour, then marked as not sent. Bookings by the website, phone and email don't depend on it |
| Macaroonie is down | Meta keeps trying for up to 7 days; 3.2 handles what is old |
| The restaurant's Meta key is refused, or its payment card fails | Managers are told, and the settings page says so in red. After the free 1,000 Meta stops delivering for an account with no payment method [index] |

### 3.8 Data, and the house rules

| Table | Holds | Venue class |
|---|---|---|
| `whatsapp_numbers` | The number, its Meta ids, its venue or none, on or off, limits. The access key and app secret are sealed (`SEALED`) and no route returns them | `shared` |
| `whatsapp_chats` | One per guest and number: WhatsApp's id for them, phone if given, venue, who is answering, the last message in (the 24 hours), the customer, Pepper's current conversation | `venue`; no venue means "not known", so hidden from someone limited to certain venues |
| `whatsapp_messages` | Every message both ways: Meta's id (unique), who wrote it (guest, Pepper, a named member of staff, a fixed line), text, state, price category | `parent` |

All three enable and force row-level security, with `venue_policy()` and, for the last two, `practice_policy()`. A
practice location has no number. Pepper's own history stays in `ai_conversations` on a new channel,
`guest_whatsapp`.

**The one dangerous spot in the present code.** The guest tools limit themselves to one
restaurant group by asking `ctx.channel === 'guest_chat'` and otherwise act as the public connector,
which serves *every* group (`guestVenue()`, `bookingForKey()`, `find_restaurants`, both code tools in
`guest.js`). A new channel that isn't added there would let one restaurant's WhatsApp see and book other groups'
restaurants. The first commit turns that test into one function ("a guest of one group") that
defaults to the narrow side, with a cross-tenant test. The same word is also compared in `chat.js`,
`settings.js` (what counts in the allowance) and the report catalogue's booking sources and usage.

## 4. Who the guest is

WhatsApp checked that the person holds the number. It didn't check that they made the booking.

**A number may be missing.** Since 2026 people can use a username, and then Meta may leave out the phone
number and send only its own id for that person and business [index]. So the id is the
key and the phone an extra. A guest without one is asked for a number when booking.

| What we have | What they may do (from step 3) |
|---|---|
| **A booking made in this same WhatsApp chat** by the same id | See, change and cancel it, with the button. No code |
| **An upcoming booking whose number is the same**, made elsewhere | Pepper asks for the name and date of the booking and says nothing until they match. Then as above |
| **Neither** | The emailed code, as now |

- **Nothing is offered that wasn't asked about.** Pepper never opens with "I see you have a booking on Friday",
  and a wrong guess gets the same answer as no booking, so it can't be used to look people up. Five wrong tries and it is the emailed code only.
- **Upcoming bookings only.** Never past visits, notes, spend or another person's details.
- **The whole number is compared**, with its country code. `phoneKey()` (the last ten digits) is right for
  staff finding a customer but not as proof.
- **A number that changed hands**: the new owner has a different id. When a known number arrives with a new
  id, the chat starts empty and is not linked, and bookings under the old id stay out of reach. When a guest
  changes their own number Meta sends a notice [index]; it is recorded, and the next change asks for name and date.
- **The customer record**: found by number as staff bookings do (`linkCustomer()`), never merged
  by the chat, and a name on a WhatsApp profile never replaces the name on file.

**Erasing a customer.** `eraseFromAi()` replaces details "as written", and WhatsApp writes `447700900111`
where the record has `07700 900111`: it would miss them. So the customer's chats are found by link,
by WhatsApp id and by number, and **deleted whole**, with Pepper's side of them, in the same action. The export includes
them. What stays outside our reach, to be said on the page: the guest's own phone, Meta's copy (at
most 30 days [index]) and, if the present number joins later, the restaurant's app.

## 5. A person taking over

Meta requires a quick, clear way to a person wherever replies are automatic [index]. A phone number is reported to
be one of the accepted ways, with handing over in the chat, email, a web form or a visit [report].

### 5.1 Where staff see it

A page **Guest chats**, in the office and on the phone app, with its own permission (View to read,
Use to answer, Manage to set up). Waiting ones first, each with the venue, the guest, the last line
and how long they have waited; the chat itself; the guest's upcoming booking if linked. Day one has the list,
read only, and one switch that stops Pepper on the number. Step 2 adds answering.

### 5.2 How it goes

1. **It starts** when the guest asks for a person (in any words, or the button), when Pepper can't help twice
   running, for a complaint, an accident or illness, a refund, a data request, or when staff press **Take over**.
2. **Pepper goes quiet at once**: the chat has one answerer, and the worker checks it again just
   before sending, so a reply already being written is dropped.
3. **Staff are told**: a push notice to people with Use at that venue, within their own notice settings
   (`tellPeople()`), and a task on Today. The notice says "A guest is waiting on WhatsApp", without the name or
   words: it shows on lock screens.
4. **The guest is told** by a fixed line: "I've asked the team. Someone will reply here, or call us on ...".
5. **Staff write** as the restaurant. After 24 hours from the guest's last message they can't write freely;
   the page shows the time left and says to phone instead.
6. **It ends** with **Give back to Pepper**, or by itself when the venue closes. Pepper then reads what staff wrote, as
   notes, so it doesn't promise something else.

### 5.3 When nobody answers

- **Open, 5 minutes**: the notice goes again, to managers too.
- **Open, 15 minutes**: the guest gets, once, "Sorry, nobody has been free to reply yet. The quickest way is to call
  ... I can help with bookings and the menu meanwhile." Pepper answers again; the chat stays on the waiting list.
- **Closed**: said straight away: "We're closed now and open again at 12:00 tomorrow. The team will see this then."
- **Never** a promise of a time, or that a person has read it.

## 6. Allergies

### 6.1 What carries over unchanged

`find_dishes` and its rules are used as they are: allergens only from the menu's tags, a dish with
nothing recorded is "no allergen information online: ask the restaurant" and never counted as free from anything, words that match
no tag stop the search and are said, a bare "nuts" covers peanuts too. So do these two texts, **word for word**:

> From the allergen information on the restaurant's menu. Recipes and kitchens change: anyone with an allergy should
> tell the staff about it when they book and again when they order. Never say a dish is safe for an allergy.
> (`ALLERGY_NOTE`, to the AI with every answer)

> Allergens come only from the menu's allergen tags: say "may contain" as it is, and a dish with no allergen
> information is not free from anything. Whenever allergies come up, add that the guest should tell the staff about
> any allergy when they book and again when they order. (`guestInstructions()`)

### 6.2 What is stricter here

On the website the AI is *told* to add the warning. On WhatsApp **the code adds it**, to the end of the same
message, whenever the search avoided an allergen or the reply names one:

> This comes from the allergen information on our menu. Recipes and kitchens change, so please tell our staff
> about any allergy when you book and again when you order.

- **Someone is ill now** ("my throat is closing"): a fixed line first, "If someone is having an allergic reaction, call 999
  now", then the restaurant's number, and staff are told. The website chat has nothing for this (item 806).
- **An allergy on a booking** goes in its notes and is shown on the Confirm message, so the guest sees what the kitchen will. The
  message doesn't say the kitchen can cater for it.
- **"Can you make it without?"** is answered from the menu's "can be made without" or passed to staff. Never a promise.
- **Before real guests**: a set of allergy questions, several languages included, run against the real AI and read
  by the owner. The allergens on One Thai Cafe's menus must be complete first: the answers are only as good as they are.

The FSA's guidance is that allergen information for food ordered at a distance is given before the order is complete and again
on delivery, in writing or by phone [read, updated 23 Nov 2026]. The chat takes no orders, so the ordering page still carries that duty.

## 7. Rules

### 7.1 Meta's

| Rule | Known how |
|---|---|
| Companies whose main product is an AI may not offer it on WhatsApp (terms, paragraph 4.7, since 15 Jan 2026). AI that is "incidental or ancillary" to the business is outside that | [index]; the UK order [read] confirms that paragraph 4.7 is the "AI Providers" rule |
| In the UK Meta must not enforce it: CMA directions of 14 Dec 2026, in force until the case ends, at most three years. The investigation is open. No appeal was mentioned on the pages read | [read] |
| WhatsApp messages may not be used to train AI, except one for the business's own use. We don't train anything | [index] |
| Replies in any words for 24 hours after the guest's last message; after that only templates Meta approved | [index] |
| Automatic replies need "prompt, clear, and direct escalation paths" to a person | [index] |
| Permission before writing first, naming the business; an easy way to stop | [index] |
| No asking for health information where local law asks for more protection than WhatsApp gives. Whether an allergy note falls here: question for Meta and the lawyer | [index] |

### 7.2 What guests are told

The CMA says a business is responsible for what its AI says "in the same way you are responsible for what an
employee does", and that customers should be told where knowing it is an AI "might affect people's
decisions" [read, updated 30 Oct 2026]. It isn't an outright duty, and the plan tells everyone. The first message of
every new chat, written by the code:

> Hi, you've reached One Thai Cafe. I'm an AI assistant, not a person. I can help with bookings, the menu and
> opening times. For a person, say so at any time or call 01... How we use your messages: [link]

The WhatsApp profile's description says the same.

### 7.3 Messages the restaurant sends first

| | A booking reminder | An offer |
|---|---|---|
| UK law | A service message, not marketing, as long as nothing in it promotes anything [index: ICO]. One line of promotion makes all of it marketing | Marketing by "electronic mail", which in law is any stored text, voice, sound or image message [read: PECR reg 2], and the ICO names WhatsApp [index]. Needs consent, or an existing customer told at the time and given a way out each time [read: reg 22] |
| Meta | A utility template it approved; the guest agreed to hear by WhatsApp | A marketing template |
| Price | 1.59p [report] | 4.58p [report] |
| Plan | Step 4: a question at booking, "Send my confirmation and reminder on WhatsApp?" | Not planned. The newsletter tick was given for email and is not used for WhatsApp |

### 7.4 Data protection, and what must be confirmed

The restaurant is the controller and Macaroonie its processor, as for the website chat. What a guest
says about an allergy should be treated as health data: the ICO classes even dietary
requirements for its own events that way [index]. Chats are kept for the group's own time, 90 days after the last
message unless it chose 30, 180 or 365; a booking keeps its notes as it does today.

**A lawyer or data protection adviser should confirm, before it goes past a small trial:**
1. The ground for keeping allergy notes given in a chat, and whether the guest must agree in so many words.
2. The assessment (a DPIA). New technology with health data is on the ICO's list of signs that one is needed [index]. We can draft it.
3. The words of 7.2, and One Thai Cafe's own privacy notice: WhatsApp, Meta, the AI, 90 days.
4. Macaroonie's Privacy policy and Terms, which today name the website chat only.
5. Meta's and our own contract terms for sending guests' messages outside the UK.

**Meta should confirm** (its support, or its pages read by a person): the UK rate card and the free 1,000; that a booking
assistant is outside paragraph 4.7; allergy notes; and which of its companies a UK business has its contract with, where two pages disagree [index].

## 8. Straight to Meta, or through a provider

| | Straight to Meta, the restaurant's own app | A provider (Twilio, 360dialog) | Macaroonie as a Tech Provider |
|---|---|---|---|
| For | One Thai Cafe now | The present number now, without waiting | Many groups later |
| Extra cost | None | Twilio about 0.4p on every message in and out; 360dialog 49 euros a number a month [report] | None to Meta that was found |
| To get going | Meta account and number. No app review for a business's own number [index]. Days, mostly the owner's | As the first, plus the provider's contract | Meta verifies the business behind Macaroonie, then reviews our app with two videos [index]. Allow weeks; no official time found |
| Who owns the number | The restaurant | The restaurant, moved with some steps on leaving | The restaurant; it owns everything and Meta gives it full access [index] |
| Who pays Meta | The restaurant's card | The provider, who bills on | The restaurant's card, always [index] |
| Another company sees the chats | No | Yes | No |
| Connecting | The owner copies ids and keys into a settings page, once | A few clicks | A few clicks (Embedded Signup) |

**Recommended**: straight to Meta for One Thai Cafe; Tech Provider when a second group asks, or sooner if the present number is
wanted. The code is the same: only how an account is connected differs. No provider, unless the present number can't wait.

**The present number.** Yes, it can stay in the WhatsApp Business app and be answered by Pepper too
("coexistence"; the UK was added on 23 Oct 2025), but **only connected through an approved company** [index]. What changes then [index unless marked]:
- Chats show in both places. What staff write in the app is free, reaches us as a copy, and would make Pepper go quiet in that chat.
- Broadcast lists, disappearing and view-once messages and live location stop. Linked computers must be linked again.
- Groups stay in the app only [report]. The app must be opened about every two weeks or the link drops [report].
- A new phone, or registering the app again, cuts the link until it reconnects.
- Every existing chat, suppliers and friends of the house included, reaches Pepper unless kept out. A new number avoids this.

The other way, moving the number to Pepper outright, takes it out of the app. Not advised.

## 9. Cost

### 9.1 Assumptions

- A chat is 6 messages from us (first line, a question, times, the Confirm message, booked, goodbye). Guests' messages are free.
- 1.59p for each after the first 1,000 a month per number, no VAT [report]. Staff's replies from our page count too. Volume brings no discount [index].
- 6 chats in 10 end in a booking; with step 4 each gets one reminder at 1.59p.
- AI: 10 calls a chat, 9,000 tokens read and 350 written each, nothing saved by caching, at the prices in our own code
  (`api/src/ai/context.js`) and 1.30 dollars to the pound. **An estimate, not measured.** That is about 0.8p a chat on the everyday
  model and 33p on the main one. The table takes 1 chat in 20 on the main model: 2.4p on average.

### 9.2 One restaurant a month, before VAT

| Chats | Messages out | Meta, replies | Meta, reminders (step 4) | AI | Together | AI if all on the main model |
|---|---|---|---|---|---|---|
| 100 | 600 | 0 | 0.95 | 2.40 | about 3 pounds | 33 |
| 300 | 1,800 | 12.72 | 2.86 | 7.30 | about 23 pounds | 99 |
| 1,000 | 6,000 | 79.50 | 9.54 | 24.40 | about 113 pounds | 331 |
| 3,000 | 18,000 | 270.30 | 28.62 | 73.20 | about 372 pounds | 993 |

Shorter chats save the most: 4 messages in place of 6 makes 300 chats 3 pounds at Meta in place of 13.

### 9.3 Who pays, and the limit

- **Meta: the group**, on its own card. That is how Meta works for Tech Providers' customers too, so nothing changes later.
- **AI: the platform**, up to an allowance, as the website chat. Price it into a plan once real figures exist.
- **The allowance has to be apart from the staff's.** Today guests and staff share 2,000,000 units (about 8 dollars) a
  month. By the estimate above some 740 guest chats would use all of it, or 18 on the main model, and staff would lose Pepper for the rest of the month.
- **WhatsApp chats stay on the everyday model** unless it refuses. For the trial: 2,000 messages out (at most 16 pounds to Meta) and 1,000,000 units for guests.

## 10. Steps

Estimates are the assistant's own building time by the scale in `docs/claude/estimates/README.md`, tests, Help and notes included. Add 20 to
35 minutes to merge each. They leave out the owner's jobs and Meta's waiting time, which will be longer than the building.

| Step | What a guest sees | What staff see | Needs from the owner | Estimate |
|---|---|---|---|---|
| **1a. The line** | Nothing yet | Settings: the number, on or off, limits, whether it works. Guest chats, read only | Nothing to build it (a stand-in for Meta, as with the AI). The Meta account and number to switch it on | 50 to 70 min |
| **1b. The assistant on it: the trial** | The new number answers questions and takes bookings with a Confirm button; changes by the emailed code; the phone number for a person | Bookings arrive marked WhatsApp. A switch that stops it at once | Answers to section 11; complete allergens; the allergy questions read | 50 to 70 min |
| **2. A person takes over** | "I've asked the team", then a person | Notices, Take over, answering, Give back; office and phone app | Who should be told | 50 to 85 min |
| **3. Known by their number** | Changes and cancels without a code; no email needed to book | The chat linked to the customer and booking | Yes to section 4 | 25 to 40 min |
| **4. Confirmations and reminders** | Agrees at booking, on the website too; reminder with Change and Cancel | Templates and whether Meta approved them; what was sent | The words; submitting them to Meta | 35 to 50 min |
| **5. Other groups, and present numbers** | Their usual number | Connect with a few clicks; what staff write in the app shows | The business behind Macaroonie verified by Meta; the review videos | 50 to 85 min, then Meta |
| **6. Voice notes and pictures** | Speaks instead of typing | The words as understood, marked as such | A transcription company chosen, and added to the privacy policy | 25 to 40 min |

**1a and 1b together are the smallest thing real guests can try.** Give the number to a few regulars for two weeks, then a link
on the website and a QR code in the restaurant. Read every chat in the first fortnight: the CMA's advice is a person "actively checking" [read].

It goes on to step 2 if, in those two weeks: no wrong allergy answer, no wrong booking, no reply seen by the wrong person,
and at least half of the chats end without a phone call. **Any of the first three stops it**, with the switch.

Step 1 also has to have: item 806's date and closed-days faults put right for this channel; the erasure of section 4; tests for a bad signature, a
repeat, wrong order, two groups, a late Confirm, the AI down and Redis down; and evaluation tasks for the guest tools.

## 11. Decisions for the owner

**Answered 28 Dec 2026: "Accept all eight".** Each recommendation below is the decision.

| | Question | Recommended |
|---|---|---|
| 1 | A new number for the trial, or the present one? | New. The present one needs step 5 or a paid provider, and brings every existing chat with it |
| 2 | Straight to Meta in One Thai Cafe's own account, or a provider? | Straight to Meta |
| 3 | What do guests meet: "Pepper", or One Thai Cafe's AI assistant with no name? | No name, as on the website |
| 4 | Bookings from the first day, or questions only? | Bookings too: nothing is booked without the button |
| 5 | May a guest known by their number change a booking after giving its name and date, without an emailed code? | Yes, from step 3 |
| 6 | Who pays, and up to what? | One Thai Cafe pays Meta, the platform pays the AI; 2,000 messages a month in the trial, at most 16 pounds |
| 7 | Who is told when a guest wants a person, and is 15 minutes the right wait? | Everyone who may work with bookings at that venue; yes |
| 8 | An adviser on data protection before the trial, or after it? | Before it is on the website; a handful of regulars can start once the first message and privacy notice are in place. This is the owner's risk to accept |

## 12. Jobs only the owner can do

1. **A number** for One Thai Cafe that isn't on WhatsApp and can take a call or text for the code. Say whether there is one number or one per restaurant.
2. **A Meta business account** in One Thai Cafe's legal name, with a second person as an administrator.
3. **Verification papers** for that business (registration, address, phone or web address as Meta asks). Without it the restaurant can write
   first to 250 people a day [index], which is plenty for a trial.
4. **A payment card** at Meta. Not needed for the free 1,000, but without it messages stop there.
5. **The keys**, typed into Macaroonie's settings page by the owner once 1a is live. Never in a chat.
6. **The allergens** on every dish checked, and the privacy notice changed.
7. For step 5: the same verification for the business behind Macaroonie.

## 13. Risks

| Risk | What the plan does |
|---|---|
| A wrong allergy answer | Tags only, a warning the code adds, questions tried on the real AI, the stop switch |
| One group's guest reaching another group | The channel test in 3.8 first, signature and number both checked, the cross-tenant sweep |
| Meta changes its price or rules: it did both in 2026 | Limits per group; bookings never depend on WhatsApp; the connection is one replaceable part |
| Meta blocks the number | It is a second number, and only answers people who wrote first until step 4 |
| Nobody answers a guest who asked for a person | 5.3, and the count of unanswered chats on the page |
| The bill runs away | Limits per guest and group, notices at 80% |
| The research is second hand for Meta | 7.4: someone reads the pages before an account is opened |
