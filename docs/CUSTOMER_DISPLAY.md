# Customer displays

The owner, 30 Dec 2026: "build a customer display hardware module, standalone to tills, but can be linked to the till or
kiosk for that matter, the user defines the display size and layout, the display can be interactive, so designer similar to
till designer. ... customer can enter email address through it, or do hand written signature. customer display can be any
device ... resolution and proportions, orientation can be defined, customer dispay device itself set up like any other device,
android app has this option among other devices, or it can be done via web address (kiosk, pos, customerdisplay)."

Area notes: `docs/claude/areas/display.md`.

## 1. What it is

A device of its own kind (`pos_devices.kind = 'display'`), beside tills, kitchen screens and kiosks. It is linked by the code
it shows, named, moved, replaced and taken off as they are, and can be added before there is one to link. It faces the guest.

| | What it shows |
|---|---|
| **On its own** | Its Welcome page: pictures, words, a clock, a form for the newsletter |
| **Linked to a till or a kiosk** | That device's order as it is made: dishes, discounts, charges, total, what is left to pay, the change, a thank you. Then its Welcome page again |

A till or kiosk may have several displays; a display follows one device.

## 2. The design

A design is the group's, made on **Store tech, Customer display designer**, and picked in a display's settings (none picked:
the group's first). It has a **size in pixels** (240 to 7680 a side), from a list (small till display, tablet, Full HD), by a
proportion (16:9, 4:3, 1:1...) or typed, and an orientation (Turn it swaps the two sides). On a screen of another size the
design is scaled to fit whole, never stretched; bars are in its background colour.

Its colours and fonts come from the group's brand (Brand & theme): a new design starts in them, and Use the brand puts them on
one there is already (`displayFromKit()`, `shared/themeKit.js`). The group's own font files work too.

It has four **pages**, each laid out on the same grid of cells, as a till layout is:

| Page | When |
|---|---|
| Welcome | Nobody is being served, or the display is on its own |
| Order | An order is on the till or kiosk |
| Paying | The till's Pay is open, or the kiosk's pay page |
| Thank you | The order was paid; back to Welcome after the seconds set |

Zones: the order's dishes, its totals, one big amount, pictures (taking turns), words (with `{venue}`, `{order_no}`), a clock,
a QR code, and the ones a guest touches: **an email box** (for the receipt, or for the newsletter) and **a question** with two
to four answers.

The rules of placing are the till layout's (`overlaps()`, `zoneBoxStyle()` in `shared/pos/tillLayout.js`), and dragging on the
grid is one hook both designers use (`admin/src/components/layout/gridDrag.js`). What a zone looks like has one implementation,
`zoneHtml()` in `shared/customerDisplayHtml.js`, drawn by the display and by the designer.

## 3. What the till asks for

On a till with a display, **More, Ask the customer** puts a question on the display, over its page: the email address for the
receipt, a signature, or one of the design's questions. The till shows Waiting until the guest answers or says No thanks, and
can stop asking. A kiosk has a screen of its own for its guest, so it only shows its order; an email box on the Thank you page
works for it too.

## 4. How it travels

- The till (or kiosk) works out what the guest may see, `displayView()` in `shared/customerDisplay.js`, and sends it
  (`POST /pos-api/display/show`) whenever it changes: names, quantities, prices, totals. No staff notes, no guest's name.
  The server keeps the latest per device (`display_now`) and pushes it to the displays linked to it (room `display:<id>`).
  A display that missed a push asks every few seconds.
- What a guest enters goes to the server (`POST /pos-api/display/entries`), which allows it only for the order that the
  linked device is showing now. A signature, an answer and an email for a receipt are put on the check by the event
  **`check.guest_entry`**, through the sequencer and `applyEvent()`; every till hears of it as of any change. The event says
  what kind of entry and its id; **never the email address or the signature**, because events are kept for good.
- A display may send that one event only, and only the server makes it.
- No connection: a display shows its Welcome page within half a minute rather than an old total. The till works as always.

## 5. Personal data

| What | Where | How long | Who sees it |
|---|---|---|---|
| Email for a receipt | Used to send, then forgotten. An order not paid yet keeps it sealed (`pos_receipts.email_to`, as a kiosk's), a day at most. What stays is its first letter and domain | not kept | nobody |
| Email for the newsletter | The Customers list, with when and where they agreed (source `customer_display`), and the words they agreed to on the entry | until they leave or are erased | whoever sees Customers |
| Signature | `display_entries.value`, the strokes of the pen, beside the check | 90 days, then deleted by itself | Till reports (view); Till reports (manage) can delete one sooner |
| An answer to a question | `display_entries.value` | 400 days | Till reports |

- **Consent.** The receipt box asks for the receipt and nothing else. The newsletter is a box of its own, or a tick beside the
  receipt that starts empty, with the group's newsletter sentence. No tick, no newsletter.
- **Erasing a guest** (Customers, Anonymise) also deletes the entries of the checks their loyalty memberships are on, and those
  tied to them by a newsletter sign-up. A signature on a check with no guest named can't be found by a name: it goes after 90
  days, or by hand from the check.
- **Never the last guest's.** What is typed or drawn lives in the page's memory only. It is cleared when it is sent, when No
  thanks is tapped, when the order on the till changes, and after 60 seconds untouched.
- At a practice location nothing is emailed and nobody joins the newsletter.
- **The signature is not a card signature.** It records that a guest signed for something (an account order, a delivery). A
  card machine asks for its own. The till and the Help say so.

## 6. The address

`customerdisplay.<domain>` (customerdisplay.macaroonie.com), and `display.<domain>` forwards to it. The API serves it with the
same build as `pos.`, `kitchen.` and `kiosk.`. The server needs no change: the `*.macaroonie.com` server block and
certificate take it, as they took kiosk. DNS: the `*` record covers it. Only if that record is ever taken away, add an **A record,
name `customerdisplay`, to the server's IP address** (the one `kiosk` answers with).

In Macaroonie Player (the Android app) **Customer display** is one of the choices, from the next version of the app; an older
one opens the address in its browser.

## 7. Steps

1. The device, its address, its page in Store tech, the designer, the live order from tills and kiosks.
2. What a guest enters: email for the receipt, newsletter, signature, questions; Ask the customer on the till.

Both are built together (30 Dec 2026, migration 440). Later (`docs/claude/outstanding/display.md`): a tip and a loyalty number
from the display, working through the venue hub with the internet down, a display in the live restaurant and store designer.

## 8. Decided without asking, easy to change

- Signatures are kept 90 days.
- A design is the group's, not a venue's, as kiosk designs and till layouts are.
- Whoever may change Store tech may change displays; there is no permission of its own.
- Prices on the Order page are those of the till, offers and rewards as lines of their own.
