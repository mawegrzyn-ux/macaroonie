# Outstanding: menus

What is not built, known limits and follow-ups in this area (`docs/claude/areas/menus.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**19. Deliveroo menu file — follow-ups** *(shipped with migration 157)*
- Deliveroo's allergen and dietary codes come from their help pages and Menu API guide (the docs host couldn't be reached from the build environment); not yet checked by uploading a file to a live Deliveroo Hub. First real use: upload a small change, check the Hub shows the allergens, VAT and prices as expected.
- Only the item-level file. Modifier groups and options (Deliveroo's other bulk files), categories, item photos and availability aren't filled.
- One price per item: a dish sold with options is sent at its cheapest option's price; Deliveroo modifiers for the dearer options are still set in the Hub.
- The file lives in the browser tab only; nothing records which file was last downloaded or uploaded.
- No connection to Deliveroo's API (menu push, orders into the till or Cash Recon).

**21. Menu publishing — follow-ups** *(shipped with migration 165)*
- Option groups (Variant groups library), tags, the allergen notice, print designs and the online-ordering sold-out list are tenant-wide and change straight away, not on publish. A dish's own option prices are in the release, but the till's nested option groups (`groups` in `tillConfig()`) come from the live library.
- Promotions point at dish / section ids; a promotion on a dish that is only in the draft does nothing until the menu is published (and one on a dish removed from the draft keeps working while the dish is live).
- Releases are never deleted (one row per publish with the whole menu as jsonb); add a clean-up of old past releases if menus are published very often.
- A scheduled publish freezes the draft as it was when scheduled; later saves aren't included unless published again (the card says so). There is no "publish the draft as it is at that time" option.
- Menu screens listen to `menus.live` on the `menus:<tenantId>` room (migration 166).
- Allergen-only publishing (7 Nov 2026) always covers every menu (no "only this menu" choice), has no Pepper tool, and isn't scheduled (it goes live at once; a scheduled publish gets the new tags instead). A dish whose live copy is a different dish id (deleted and re-made in the draft) keeps its live tags: only the same dish id is matched.

**25. Combos — follow-ups** *(shipped with migration 171; `docs/POS.md` 8.2)*
- VAT on a combo is the combo's own Tax setting; a combo mixing standard and zero-rated items (hot food with a cold takeaway drink) isn't split per part.
- Automatic combos are found greedily (biggest saving first); with overlapping combos a different grouping can occasionally be cheaper.
- No combo inside a combo, and no step price that depends on another step's pick.
- The AI menu tools describe combos and warn when a change removes a choice, but don't edit steps (or a choice's options in the deal; `get_menu` only says they are changed).
- A deal's options change the picked dish's own option groups only: an option's nested group (Steak → Cooking) follows the library inside the deal too, and the deal can't add a group the dish doesn't have except by Another group. A swapped group's own min / max apply unless the deal sets How many.
- The Deliveroo file sends a combo as one item at its own price; its choices are Deliveroo modifiers set in the Hub. GloriaFood orders aren't matched to combos.
- Not tried on a real tablet (till steps, the guest wizard on a phone) or with a real bump bar on a combo ticket.

**40. Menu entry descriptions and the designers' own entries — follow-ups** *(shipped with migration 241)*
- The nine new entries use the permission modules of the pages they came out of (`pos_setup`, `screens`, `menus`, `website`): there is no access per designer, so a role that can set up kiosks can open the Kiosk designer. Hiding one from a role is done in the Navigation designer (it hides the link, not the page).
- Still inside other pages (offered to the user as a next step): the Website page's sections (Header & footer, Locations, Site, each location's details), the Emails tabs, the Loyalty tabs, the theme maker (a window in four designers), the allergen notice builder (a card on Allergens & dietary), dashboards' Edit layout, Cash Recon settings. Menu print designer sits under Menus with its sibling pages, so the sidebar shows it once Menus is opened (the search finds it either way).
- Descriptions are English only and one per entry (not per role or venue). The standard ones live in code (`NAV_DESCRIPTIONS`): a group's own description doesn't follow later changes to the standard words, and Reset to defaults clears them. They show in the menu search, as a link's or section's tooltip and in the Navigation designer; not on Launcher tiles, the Overview's shortcuts or the phone hub. Pepper reads them (menu search, `open_page`) but can't write them.
- The search matches the start of whole words plus simple plurals ("desig" and "designers" find designer, "signer" doesn't), with no spelling tolerance and no synonyms beyond each page's search words and description ("poster" finds nothing); "news" also finds New venue (new is its singular); a section's description is never searched through its links.
- Migration 241 put each link after its anchor page in a group's menu (or the fallback anchor); a group that had taken both out got no link (add it in the Navigation designer), and a group that already had the page kept its menu as it was.
- Old addresses redirect inside the app (bookmarks to `/pos/kiosks/designs/:id`, `/pos/printing/designs/:id`, `/menus/:id/design`, `/screens?tab=`, `/website?section=` still open). `/reservations-widget` only ever opened from a link inside the app (nginx sends a load of it to the API) and still does only that.
- Tried in Chromium with a mouse at 1280, 1015 and 390 px against a stand-in login; not on a real tablet or phone, and the Pepper side only against a stand-in Claude.

**48. Menus as catalogues: food, retail goods and services (plan, the user, 22 Nov 2026; parked the same day)**
- Decisions D1 to D4 agreed 22 Nov 2026 (as recommended). **Step 1 built 22 Nov 2026 (migration 267)**: the type on menu, section and dish, `shared/catalogue.js`, the editor's pickers and hiding allergen fields for non-food. **All six steps built 22 Nov 2026** (step 6: Type on dishes and Sells on menus in reports; limits: product codes and barcodes aren't report fields, because linked fields count against the smart builder's DETAIL_BUDGET; the Overview tiles and dashboards don't split sales by type). **Steps 2 to 5 built the same day** (step 5: the word, migration 269; limits: the website's own words and the phone app's Menus tile aren't changed) (allergen surfaces; kitchen; codes and the till scan, migration 268). Step 4 limits: the kiosk and online ordering don't scan; a scan needs a hardware scanner that types and presses Enter (no camera scanning on the till); codes aren't in reports or Pepper's menu tools yet; the till scan wasn't tried with a real scanner. Step 3 limits: there is no per-section switch to send retail or services to the kitchen after all (CATALOGUE.md 4.2's "unless switched on"); GloriaFood orders still send every item (no menu type is matched to them); an online order's kitchen copy reads types from the draft tables, not the live release. Left: steps (kitchen skips non-food), 4 (codes, barcodes, retail variants, scan on the till), 5 (Menu / Catalogue words), 6 (report fields). Pepper's menu tools keep the type (`menuSaveBody()`) but don't show or set it yet.
- The ask: a flag for which menus (catalogues) or categories are food, retail goods or services, so non-food doesn't carry allergen information and a menu can be called a catalogue; research best practice first. Recommendation: `docs/CATALOGUE.md` (an `item_type` set on the menu, section or item and inherited like tax; what each type switches; SKU and barcode; words that follow the type). Nothing is built; decisions D1 to D4 there wait for the user.

**102. Print grid: the automatic menu print keeps its own paper sizes** *(left by gift vouchers step M1, 30 Nov 2026)*
- `api/src/views/menu_print.eta` (the automatic layout, used when a menu has no print design) still has its own `PAPER_MM` table and orientation maths for its page box and `@page` size. They agree with `PAGE_SIZES_MM` in `shared/printGrid.js` today; pass `pageSizeMm(paper, orientation)` from the print route so there is one table.
- The menu designer offers only A4 and A3 and no bleed. `printGrid.js` has A6, DL and card sizes and bleed for the voucher designer; a menu could use them (a table talker on A6, a DL takeaway menu, bleed for a print shop) once Page setup offers them and the `LayoutBody` enum allows them.

**140. Printed menus and the group's name: what pull request 9 left** *(business names, 6 Dec 2026)*
- The menu's own print Settings (Menus page, automatic layout) doesn't say which name the header prints: `GET /api/menus/:id` carries no names, and `GET /api/business-details` needs Settings View, which a Menus user may not have. The designer's header panel and Help say it.
- The key is still `tenant_name` though it holds the Brand name. Renaming it (to `brand_name`) means changing `menu_print.eta`, `menu_print_dietary.eta` and `menu_print_designed.eta`, which `areas.json` gives the hub area (they are menus' print templates), `shared/menuLayout.js` and `MENU_DROP`, and `shared/test/menuLayout.test.mjs`'s digest; best done when the templates move to the menus area.

**350. Pepper in the print designer: what PR 2 left** *(the Pepper in the designers spec, 17 Dec 2026)*
- The browser check of guard rail 16 (Pepper writes, then a switch of design or Discard this design, then no Undo left) and of the lock while Pepper writes was not run in the build lane; the integrator runs it at 1280 and 1015 px.
- Pepper writes words only. The spec's wave 2 (2.1, ranked): place what isn't placed yet (a layout assist on `printGrid.js`'s rules plus a no-overlap rule), Check my design with no model (overlaps, cut-off text, dishes not placed, a missing allergen key, a block across the fold), and a picture for an image block through `make_picture` (which saves to Media at once).
- New words don't resize their block: a text that no longer fits shows the red cut-off line and the person taps Fit height to content. A fit after Pepper writes would change `h`, which the rule keeps as sent.
- The designer has no general Undo: Pepper's Undo is the only one, and it ends at Save, a load, the next answer or Close.

**351. Pepper's words in the print designer: limits of the checks** *(the Pepper in the designers spec, 17 Dec 2026)*
- The fact check covers web and email addresses, phone numbers, amounts and percentages (`factTokens()`, shared/pepperAssist.js). A street address, a date or an opening time Pepper makes up is not caught; the prompt tells it not to, and Help says to read the words before saving.
- The venue's address and phone are never sent, so Pepper can't write them even when asked; a person who wants them on the page asks with the words in the brief (then they are facts it may use), or types them.
- `plainChars()` cleans invisible characters, no-break spaces and odd line breaks; it leaves typographic quotes and dashes in (the spec's guard rail 13 says it removes typographic quotes). They are fine in a design's words, which are data, not code.
- A dish or section name in the design that isn't in this menu is not checked: Pepper is told to name only the menu's, and the dish blocks print from the menu anyway.
- The design's Save still trusts `LayoutBody` alone for what a block's `ref` points at (a section or dish id of another menu draws nothing): not new with Pepper, whose answer never changes a `ref`.

**757. A typed price doesn't count until the box loses the cursor, and Publish before saving reads as done** *(noted 23 Dec 2026, the office UX deep dive; fixed the same day, Counter step 7)*
- Fixed: `PriceInput` counts what is typed, Publish offers Save changes first and says what changes for guests, its badge says how many, and a menu on the list opens from its whole row. As found:
- In the menu editor (`admin/src/pages/Menus.jsx`) a price typed into a dish counts only once the box loses the cursor: until then the top bar still says "Saved" and the row shows the old price, and Enter does nothing. A careful person who sees "Saved" and leaves loses the price.
- Pressing Publish with unsaved changes shows a green "Live, nothing waiting" directly above "You have unsaved changes. Save them first: publishing uses the saved menu.", and the window has no Save button: close, save, open it again.
- The Publish button's state ("Live, nothing waiting", "1 change not live") is a hover tooltip only. The only way into a menu from the list is a 37 by 28 px text link.
- The menu editor's half of item 743 (a dish's bin deleting at one tap, fixed 23 Dec 2026, with what is left) is recorded with it in `docs/claude/outstanding/bookings.md`.

**760. Guests still read "Can be removed" where the office says "Can be left out"** *(noted 23 Dec 2026, Counter step 7)*
- The office, the reports and Pepper say "Can be left out" for an allergen the kitchen can make a dish without. Guests still read "Can be removed" on kiosks (`shared/kioskText.js`, nine languages) and "Can be removed on request" as the standard words of the asterisk note (`REMOVABLE_NOTE`, `shared/menuTags.js`), which every group without words of its own shows. Changing them changes what guests read, so it waits for the owner.
