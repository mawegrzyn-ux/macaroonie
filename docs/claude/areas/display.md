# Customer displays

Covers: the customer display as a device, its designs and the designer, the live order from a till or kiosk, what a guest enters (email, signature, answers) and the till's Ask the customer.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/display.md`, the design in `docs/CUSTOMER_DISPLAY.md`; the index of all areas is in `CLAUDE.md`.

## Key files

- **Rules**: `shared/customerDisplay.js` (sizes, pages, zones, `normaliseDisplay()`, `displayProblems()`, templates, `displayView()`, `pageOf()`, signatures, `ENTRY_KEEP_DAYS`) and `shared/customerDisplayHtml.js` (`zoneHtml()`, the one drawing). Tests: `shared/test/customerDisplay.test.mjs`, `guestDisplay.test.mjs`.
- **API**: `services/displaySvc.js`; `routes/displays.js` (`/api/customer-displays`, the office); `routes/displayApi.js` (`/pos-api/display`, the devices); `areas/display.js`; `venueAccess/display.js`. The device itself (pairing, moving, replacing, settings) is the till area's `routes/posSetup.js` and `shared/pos/deviceRules.js`. Tables `display_designs`, `display_now`, `display_entries` (migration 440); their report decisions are in `reports/catalogue/till.js`.
- **Event**: `check.guest_entry` in `shared/pos/checks.js`, with `displayStaff()`.
- **The display app**: `pos/src/display/` (`DisplayApp.jsx`, `Sheets.jsx` the email, signature and question sheets, `store.js`). **The till's side**: `pos/src/components/AskCustomer.jsx` (`useGuestDisplay()` in `screens/Check.jsx`), `pos/src/lib/guestDisplay.js` (sends the latest view only). **The kiosk's side**: `pos/src/kiosk/guestDisplay.js`.
- **Office**: `components/pos/DisplaysSection.jsx` (Customer displays), `pages/DisplayDesigner.jsx`, `components/pos/DisplayStage.jsx`, `displayWords.js`, `GuestEntries.jsx` (the check in Till reports). Dragging: `components/layout/gridDrag.js`, shared with the till layout designer.
- **The address**: `customerdisplay.<root>` in `services/platformHost.js` and `routes/posSite.js`; `display.<root>` forwards.

## Mistakes to avoid

> Append-only: never delete an entry, only correct one that turns out to be wrong. New entries go at the end.

- **An email address or a signature never goes in an event**: events are kept for good and are copied to every till. `check.guest_entry` carries the entry's id and kind (and a question's words). The signature is in `display_entries`, which is cleaned up; a receipt's address is only ever in `pos_receipts.email_to`, sealed.
- **An entry is taken only for the order the linked device shows now**: `takeEntry()` locks the `display_now` row and compares the check, so a slow guest's signature can't land on the next guest's order. Don't let a display name any check it likes.
- **What a display may see is `displayView()`**: never send it the check. The guest's name, staff notes and who serves are left out there.
- **A sheet with something typed lives in component state only** (never IndexedDB, never the store), and goes when the check changes, on No thanks, on sending and after `ENTRY_IDLE_MS`. The Thank you after sending keeps its own copy of what was asked: the till's question ends before the reply comes back.
- **A zone is drawn in `zoneHtml()` only**, for the display and the designer, as a string: every typed word goes through its escaping, every address through `webLink()` or `pictureUrl()`.
- **A design's size is the design's, not the screen's**: positions are cells, texts are pixels of the design, and `fitDisplay()` scales the whole. Never lay a zone out from the window's size.
- **A new device kind has many lists**: the checks on `pos_devices.kind` and `pos_pairings.app`, `deviceRules.js`, `techBoard.js`, `techHex.js`, the installer, `platformHost.js`, `posSite.js`, `storeSetup.js`, `android-app/roles.js`, the WebSocket rooms. Search for `'kiosk'` when adding one.
- **A paid order's view ends by itself, on both sides** (`THANKS_KEPT_MS`, `viewOver()`): the till sends idle after four minutes and never says a Thank you again, and the server stops showing it and taking entries for it. Said again like an open order, a display that reconnected an hour later offered the last guest's receipt to the next one.
- **A guest's entry opens no trading day**: `check.guest_entry` is left out where the sequencer opens one, or an email typed after the Z would start the next day under yesterday's date.
- **Erase entries before the memberships, with the same emails** (`eraseEntriesOfCustomer()` then `eraseMembersOfCustomer()`): once a member is erased nothing ties a signature to the guest.
- **A push beats a reply that was on its way** (`pushes` in `pos/src/display/store.js`), and a till whose clock was put back is told the count to go on from (`behind`).
- **A design's colours and fonts come from the brand, never a palette of our own** (30 Dec 2026, the owner's finding): `displayFromKit()` in `shared/themeKit.js` for a new design and Use the brand; `DISPLAY_INK` is only the mark the built-in designs hold where the brand's colour goes. A font is any font's name: the lists' come from Google (`screenFontsUrl()`), the group's own as `fonts` in the config. A new device or designer that guests see starts from Brand & theme.
