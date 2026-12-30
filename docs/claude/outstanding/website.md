# Outstanding: website

What is not built, known limits and follow-ups in this area (`docs/claude/areas/website.md`). Item numbers are the old CLAUDE.md numbering, kept so earlier references still work; a new item takes the next number after the highest in any file of this folder. Check the live code before calling anything here pending.

**3. Header & Footer as page-builder blocks**
The site header and footer are currently template-baked (`templates/{key}/partials/header.eta` + `footer.eta`) and read auto-derived data: tenant_site logo + nav from venues/menus/pages, social_links, address, etc. Operators want them editable AS BLOCKS in the page builder so they can add/remove nav links, swap CTA copy, restructure footer columns, surface custom social handles. Required:
- Two new block types: `header` and `footer`. Each has rich data shape (header: `{ logo_url, brand_text, nav_items: [{label,url}], cta: {text, url} }`; footer: `{ columns: [{title, items: [{label,url}]}], copyright, show_social, show_powered_by }`).
- React canvas components for both, with editor controls (add/remove link, drag-reorder).
- Eta block partials per template (`templates/{key}/blocks/header.eta`, `footer.eta`) so each template renders its own signature chrome.
- Rendering shift: `index.eta` and `location.eta` STOP including `partials/header.eta` / `partials/footer.eta`. Instead, the home_blocks/page_blocks array renders, and we auto-prepend a `header` block + auto-append a `footer` block when missing (so the user always gets working chrome out of the box).
- Page builder UX: header block should be locked at index 0, footer at the last position (no drag). New "+" inserter sits between them.
- Picking a page template seeds blocks with header + footer at the expected positions.

**5. Website builder — deployment pieces** *(feature shipped code-side, not yet deployed)*
- Nginx: wildcard server block for `*.macaroonie.com` (proxy_pass → Fastify API).
- DNS: wildcard A record `* → <Lightsail-IP>` on Lightsail DNS. Wildcard does NOT
  shadow more-specific records (regular `api`, `app`, etc. take precedence as expected).
- SSL: wildcard cert via Certbot DNS-01. **DNS lives on AWS Lightsail** (NOT Route53,
  NOT Cloudflare), so there's no off-the-shelf Certbot plugin. Use AWS CLI hook
  scripts with `certbot --manual --preferred-challenges dns-01` — see the runbook in
  the "Lightsail wildcard cert setup" gotcha below for the full path including IAM
  policy, hook scripts, and the renewal cron entry.
- Custom domains: switched on by the domain sync (`scripts/custom-domains-sync.sh`, installed
  by the deploy) within a minute of Verify DNS. Still to do: verification only checks that the
  domain points at us, not that the tenant owns it (a TXT token would), so a domain someone
  pointed here and nobody claimed could be claimed by any tenant and get a certificate; the
  sync only adds a twin it finds (www / bare), not other names; not yet run on the real server
  with a real certbot and systemd (tested with certbot stubbed).
- Migrations 025 + 026 + 027 + 035 + 036 + 037 + 038 + 039 + 040 + 041 + 042 are applied automatically by the migrate runner
  (or auto-baselined on first run via `AUTO_BASELINE_UP_TO=024`).
- Optional: set `STORAGE_DRIVER=s3` + `S3_*` env vars to use S3 / DO Spaces / R2
  instead of local disk for uploads.

**118. Live blocks in the page builder — follow-ups** *(built 7 Nov 2026, merged 3 Dec 2026)*
- What is done in a frame is real: an order placed there, a loyalty sign-in or join (a real email and member) and a chat (Pepper's allowance) aren't marked as coming from the builder. Only the loyalty card has a sample.
- The frame shows the draft site's theme as saved; a theme change made on another page needs Reload.
- Other data blocks (gallery, hours, find us, contact, PDF menus, allergens, Menu (inline), promo, loyalty CTA, reservations widget, the voucher shop) keep their React canvases (inline heading editing); they could move to frames later if they drift.
- The loyalty card's builder chips are Signed out and Signed in (sample); the sample gift voucher shows on the card's own Vouchers tab inside the frame (there is no third chip that opens that tab, as the hand-drawn canvas had).
- Links in the frame open the site in a new tab. After placing an order the ordering app opens its order status page in the same frame; in production that page (like every site page) can't be framed by the admin, so the frame would show a refusal there (not tried).
- Not tried in production behind nginx or with a real Guestplan key; links need the website's address (Website, Domain) and a site whose host reaches the API (the wildcard block does).

**120. Website builder: fixes, safe editing, the Design tab, publishing** *(planned 4 Dec 2026)*
- The analysis and the plan are in `docs/WEBSITE_BUILDER.md`: verified findings with their causes, the style model, steps B0 to S7 with estimates, nice-to-haves N1 to N4, and the owner's eight decisions (4 Dec 2026).
- B0, B1 and B2 are built (4 Dec 2026): the live site matches the builder, and the builder fixes. E1, L1 and D1 followed the same day (item 126 has what D1 left), S1 on 5 Dec 2026 (item 128), then S2, D2, E2 and E3 the same day (item 129). S3 part 1 on 6 Dec 2026 (the emergency banner live without a publish, no analytics on staging; migration 339, item 142). S3 part 2 the same day (publish history and roll back: Copy to staging and Put live now; migration 340, item 143), and S3 part 3 with it (preview links to share and Show changes page by page; migration 341, item 144). Next is S4 (venue-aware blocks).
- Left by B1 and B2: the link picker's missing-anchor warning doesn't judge `#x` links in the header and footer (they sit on every page), links to the built-in pages, or to another location's pages. On a group with several locations the home page's opening hours, find us and contact show nothing until S4 lets them pick a location. A group menu (no location) on the home page is priced in the first location's currency. The builder's mobile preview still doesn't stack columns (L1).

**121. Website builder: small things the B0 to B2 review found, older than it** *(noted 4 Dec 2026)*
- `formatPence()` (`shared/orderPricing.js`) knows the symbols for GBP, EUR and USD only; a location in another currency shows a bare number with no symbol on the menu block. Not the website's file: a change there goes to the ordering area.
- ~~The block picker's search box takes focus as it opens, which raises the on-screen keyboard on a tablet and hides half the list.~~ Done 23 Dec 2026 (Counter step 10): only where there is a mouse.
- ~~The block toolbar's buttons are 26 px and a block's drag handle 28 px, under the 48 px rule; they sit over the block and grow into it if made bigger, so they need a design of their own (D1 is the place).~~ Done 23 Dec 2026 (Counter step 10): keys of 64 by 54 px in the margin beside the block (`canvas/BlockShell.jsx`).
- ~~Pages & modals shows a LIVE badge on a page marked Draft when the site is live.~~ Gone with nested pages (22 Dec 2026): All pages, All modals and the builder's menu show Draft on a page not published, and no LIVE tag.
- At 1015 px the sidebar's menu button sits over the Publish button's corner in the builder's side panel.
- In a very short panel the link picker's list keeps a 200 px floor and can run past the bottom of the screen.

**122. Website blocks: what the CTA strip review found that is older than it** *(noted 4 Dec 2026)*
- ~~Button and menu links on the site are written as typed~~ Done 4 Dec 2026: `siteLink()` in `shared/links.js` (item 123 has what is left).
- White text and icons on the accent band: the default accents (`#f4a7b9` in `head.eta`, `#e8a87c` in the theme kit) give about 2:1. The theme kit has `accent_text`, but the site and the builder (`head.eta`, `ThemeFrame.jsx`) set no variable for it; with one (`--c-on-accent` from `inkOn()`), the CTA strip's accent band in `shared/ctaBlock.js` would use it. The same holds for any block that writes white on the accent.
- `var(--btn-radius)` is not a theme variable (the theme sets `--btn-r`), so these buttons ignore the theme's corners: `find_us.eta`, `promo_cta.eta` and `canvas/dataBlocks.jsx` (website), `allergens.eta` (menus), `loyalty_cta.eta` (loyalty).
- ~~Other block editors still have their own `Check` (`PromoCtaEditor.jsx`, `OnlineOrderingEditor.jsx`) and inputs under 48 px or without `touch-manipulation` (`HeroEditor.jsx`); move them to `Pills` / `Check` in `website-builder/shared.jsx`. The colour swatches in `ThemeColourPicker.jsx` (the Heading block's colours and others) are under 48 px too.~~ Done 23 Dec 2026 (Counter step 10): every block editor is drawn with `editors/parts.jsx` on the office kit.
- One small speck of the old crop is left beside the small chilli icon (`icon-chilli-small.png`), visible only at the large size.

**123. Website: what the link check left** *(noted 4 Dec 2026)*
- Other pages write JSON into a script with their own `<` escape or none: `voucherPage.js`, `ordering.eta`, `loyalty_card.eta`, `voucher_balance.eta` (their own areas) could call `scriptJson()` from `shared/links.js`; `manage/index.eta` writes ids only.
- Rich text on the site (text blocks, story, directions, the widget's saved confirmation text) is the tenant's own HTML, drawn as written. A tenant's staff with Website manage can put script in it; an HTML allowlist for the rich text fields would close that.
- A Reservations widget block's own confirmation text travels in the iframe's address, so it keeps plain formatting only (`confirmHtmlFromAddress()`). For the full HTML, the widget would read the block from the page on the server (a page and block id in the address instead of the text).
- The `loyalty_cta.eta` link is built by the server and not drawn through `siteLink()`.
- The booking widget's fonts are checked against its own list (`_FONT_WEIGHTS` in `reservations_widget.eta`), a copy of the font list in `shared/fonts.js`; a font added there isn't taken by the widget until it is added here too.
- A link typed as a bare name with a dot, such as `menu.pdf`, is read as a web address (`https://menu.pdf`); a file on the site wants `/uploads/...` or the media picker.
- Reservations widget (shell): a confirmation button's address has no check in the form; a refused one shows only as the save's error.
- `menu_pdfs.eta`, `allergens.eta` and the templates' `menu.eta` draw a stored `file_url` / `document_url` as stored, not through `siteLink()`; new values are checked on the way in, values saved before 4 Dec 2026 are not.

**124. Website builder: what E1 left** *(noted 4 Dec 2026)*
- The leave guard covers the Website page's own links and switches and the browser tab; since 23 Dec 2026 the app's sidebar and search ask as well while the page builder holds changes (shell item 753). The browser's Back leaves without asking (no router blocker in the app, as the voucher and report designers).
- The history lives as long as the builder: leaving the page (or switching location or extra page) starts a new one.
- After a template is saved, undoing back past it brings the old blocks with the new look (the look is saved; only the blocks are in the history).
- Pages & modals' delete button deletes a page at once, with no confirmation (design rule 6).
- The "ask before closing the tab" code (beforeunload) is written again in each designer: PageBuilder.jsx, VoucherDesigner.jsx, Vouchers.jsx, ReportBuilder.jsx, ReportPageEditor.jsx. One hook would serve them all: `useUnsavedWork()` (`components/layout/leaveGuard.jsx`, 23 Dec 2026), which the menu editor, the rota and the role editor use.
- A page saved elsewhere and loaded while nothing is unsaved here starts a new history (no Undo past it).
- The keyboard undo stands aside while any dialog is open (`aria-modal`, `role="dialog"`); a dialog that has neither (some older pickers) still lets Ctrl+Z through to the page.

**125. Website builder: what L1 left** *(noted 4 Dec 2026)*
- ~~At 1015 px with the block settings open, the canvas is about 300 px wide: columns side by side are squeezed (Full screen gives the page more room). The desktop preview never stacks, by design.~~ Done 23 Dec 2026 (Counter step 10): the settings lie over the page there, so it keeps its width.
- Other blocks still switch at a window width (`@media`): Tabs' accordion on phones, the menu, dish list, reviews band and story partials. The mobile preview doesn't show those; D1's wrapper is the place to move them onto container queries.
- Four columns have equal widths only; three-column widths are the wide middle, left or right.
- A block moved into a column keeps its saved Container width (the row is hidden in its settings, and inside a column every width draws the same), except the eight `CAPPED_WIDTH_BLOCKS` (FAQ, Allergens, PDF menus, Loyalty, AI chat, Contact, Opening hours, Guestplan): their partials cap their own width by it, so they keep the row inside a column. D1's style model should drop those caps.
- A pop-up is at most 720 px wide, so "Phones and tablets" always stacks there; the builder edits a pop-up's blocks at the canvas's full width and doesn't show it (the Stack on hint and Help say so).
- A column is `minmax(0, Nfr)`: a child wider than its column (a wide table, a long unbroken word) spills out of it rather than widening it.
- `columns.eta` still works out its own outer box (container width, boxed step) instead of using `blockInner()` / the canvas's `innerContainerStyle`: a rule-12 duplicate from before L1, for D1's wrapper to absorb.

**126. Website builder: what D1 left** *(noted 4 Dec 2026)*
- Schemes are worked out from the theme's colours (`schemeColours()` in `shared/blockStyle.js`); Brand & theme can't show or change them yet (the plan had them defined there).
- The Heading block keeps its own Space above and below beside the Design tab's Spacing (the Design tab's wins when set); one should go.
- The template partials (`templates/*/partials`) don't space themselves by the variables yet. Divider, Online ordering and sections with no padding of their own do (review fixes).
- Mobile values follow the window on the site (`@media (max-width: 700px)`) and the preview box in the builder, not container queries on the wrapper as the plan said: a block in a narrow pop-up on a desktop keeps its desktop spacing. The other window-width rules item 125 lists (Tabs' accordion, menu, dish list, reviews band, story) are not moved either.
- The contrast warning skips pictures (it can't know the picture's colours); a picture with no shade and white words can be hard to read. Since D2 (5 Dec 2026) headings, links and buttons are checked too, when their colours are set.
- Onethai's alternating cream bands come from its own stylesheet, so the builder (which draws no template stylesheet) doesn't show them.
- The block toolbar's 26 px buttons and the drag handle (item 121) are as they were; `CAPPED_WIDTH_BLOCKS` and `columns.eta`'s own outer box (item 125) are not yet folded into the wrapper.
- A block hidden on phones still loads its pictures and scripts on a phone (it is `display: none`, not left out of the page).
- From the review: the Design tab's Spacing uses the Boxed inset steps (side margins in Brand & theme), so changing a step there moves every block's space too; step 5 (96 px by default) is less than the own space of the story (110), order options and dish list (100) and reviews band (90), so on those Spacing can only take space away. The steps switch to their phone values at 600 px; the Design tab's phone values start at 700 px. A spacing scale of its own in Brand & theme (D2) would settle all three.
- A block hidden on one device still claims its anchor: a desktop-only and a phone-only Reservations widget leave the phone's `#reservations` link pointing at the hidden one.
- The theme's `hero` settings (`overlay_opacity`, `min_height_px`; `--hero-overlay` in `head.eta` and `ThemeFrame.jsx`) have no control and no reader; the Hero block's shade is its Design tab. Help no longer mentions them; they can be dropped.
- Voucher and loyalty blocks take a scheme's button ink only on the primary colour (`var(--c-on-primary, ...)` in `voucher_shop.eta`, `voucher_balance.eta`, `loyalty_card.eta`); a block colour of Accent under a scheme keeps the ink worked out from the theme's accent.

**127. Website builder: what the fonts step left** *(noted 4 Dec 2026)*
- `admin/src/components/website-builder/shared.jsx` is claimed by the reports area in `areas.json`, though only the website builder uses it. Move it to the website area (and its baseline crossings) in a small change of its own.
- ~~The page builder's undo merges changes to one block within a second into one step, even separate taps~~ Done 5 Dec 2026: `editKey()` in `shared/editHistory.js` merges only changes to the same fields.
- Only the hero has a font for its words in italics. The story, the dish list and the order options draw their accent words in the theme's accent font with no choice of their own.
- The accent font loads on a page only when a block in `ACCENT_BLOCKS` (`head.eta`) or a block naming `@script` is on it; a block added later that uses `var(--f-script)` must be added to that list.
- ~~Italics are drawn by the browser, not the font's own italic~~ Done 5 Dec 2026: `googleFontsUrl(names, { italic: true })` on the site and in the builder.
- ~~On the live Onethai site, `section.block h2, h3 { font-family: 'Fraunces' !important }` overrides the Heading block's and the dish list's own fonts~~ Done 5 Dec 2026: the rule sets no font (`onethai/partials/styles.eta`, `ThemeFrame.jsx`).
- ~~The Reservations widget block's three font pickers offer no Accent~~ Done 5 Dec 2026 (`themeFontName()` for the widget's frame). `siteDataSvc.js` still keeps its own `FONT_WEIGHTS` copy and `buildGoogleFontsUrl()` for rich text fonts: item 128.
- A theme kit made from a kiosk design brings the kiosk's script font, or Caveat when it has none, so Use this on Brand & theme replaces the accent font as it does the heading and body fonts.
- The block preview's font collection (`collectBlockFonts` in `head.eta`) doesn't walk `it.block`; no live-frame block uses the accent font today.
- Onethai heroes made before the fonts step take the theme's heading weight (they were held at 400 on the live site); new ones start at 400.

**128. Website builder: what S1 and the fonts tidy-up left** *(noted 5 Dec 2026)*
- `voucher_app.eta`, `loyalty.eta`, `not-found.eta` and `reservations_widget.eta` still write `<html lang="en">`; only the pages through `head.eta` take the site's language (`siteLanguage()` in `shared/siteConfig.js`).
- The home page and location pages have no search title, description or picture of their own: they use the site's (SEO & Analytics, with a location's own settings laid over it), a location page with its name in the title. Only extra pages have the fields (`website_pages`).
- Alt text is matched by the picture's address (`loadMediaAltForBlocks()`): two library items with the same address take the newest one's, and a block holding an address that isn't in the library (pasted, or the file was replaced under a new address) has none. The Image block's own alt text wins.
- Alt text isn't published: it shows on the live site as soon as it is saved, like the media library itself.
- A FAQ answer's links are typed syntax (`[words](address)`), with Add a link to write it (brackets in the address stored as `%28` / `%29`); there is no rich text in answers, and an address typed by hand can't hold a `)`.
- ~~The page form's title hint names the tenant site's name (`site_name`, else the tenant's); a location page whose location has a name of its own is titled with that on the site.~~ Done 6 Dec 2026 by business names pull request 2: the hint (`PageSeoFields` in `Website.jsx`) ends with the names rule's website name (`useWebsiteNames()`), on a location's pages that location's own name while it uses its own look, as `head.eta` titles them; `tenant_site.site_name` went with migration 338.
- `siteDataSvc.js` keeps its own `FONT_WEIGHTS` table and `buildGoogleFontsUrl()` for fonts named in rich text, apart from `shared/fonts.js`; it asks for no italics.
- Hiding a page from search engines leaves it in the site's menus and its links; a page hidden this way is still reachable by its address.

---
**129. Website builder: what S2, D2, E2 and E3 left** *(noted 5 Dec 2026)*
- A scheduled publish isn't checked when it fires: the check runs in the Publish window and on the publish route only (`publishCheckSvc.js`).
- The check reads the header's and footer's own links (their config, not blocks) only for a moved page's old address (the `moved_link` warning, since nested pages, 22 Dec 2026, migration 378): a broken link there (a page deleted or renamed, a mistyped address) isn't looked for, so it goes live with no word. It also doesn't know whether `/loyalty` or `/vouchers` are switched on: a link to either is taken as good.
- `emptyBlock()` (`shared/publishCheck.js`) restates five partials' one-line "nothing to draw" conditions (`image.eta`, `opening_hours.eta`, `gallery.eta`, `reviews_band.eta`, `menu_inline.eta`; find us, contact and the CTA strip already call shared rules). Move each into a shared helper the partial calls too if any grows past a one-liner.
- `publishCheckSvc.js` loads the staging bundle with `loadTenantBundle({ slug })`, a system-mode slug lookup, though the tenant is known (it checks the bundle is the caller's). A tenant-scoped loader would be tidier.
- Locks: the API checks every save of blocks in `routes/website.js` and the roll back from History (`refuseLocked()` in `publishSvc.js`, on the pages it replaces; Override staging is gone since S3 part 2). `storeSetup.website()`'s copy mode copies a location's blocks (locks included) into a new location without the check; a page's own fields (PATCH `/pages/:id` `is_published`, `kind`, `slug`, and `parent_id` since nested pages) can take a page holding locked blocks off the site, and moving a page (or renaming or moving the page it sits inside) changes the address of its locked blocks, as a slug change does; the checks read the current blocks without `FOR UPDATE`, so a save at the same moment as a lock can overwrite it.
- The builder offers Lock by the account's role (`usePermission().isOwnerOrAdmin`, from `/me`), not the PIN person's on a shared office device: an admin account with an operator signed in by PIN sees Lock, and the API refuses the save (403 `locked_blocks`). `/me` doesn't report the PIN person's role for any page yet.
- Move up and down step over a Tabs block (into a Columns block's column, not into a tab); Move to lists the tabs.
- The outline shows every tab's blocks, but the canvas still shows the open tab only: selecting a block in a closed tab from the outline doesn't open its tab.
- ~~At 1015 px the builder's toolbar still wraps onto two rows while Back to saved shows. The Outline button shows its word only from 1536 px (an icon with a label below that), to keep the toolbar on one row.~~ Since 23 Dec 2026 the bar has two rows on purpose while the builder is narrow, every tool with its word.
- ~~The block toolbar's own buttons are still about 26 px (item 121); More holds the rarer actions as 48 px rows in words.~~ Done 23 Dec 2026, item 121.
- The Type part of the Design tab isn't offered on blocks with fonts of their own (hero, heading, CTA strip, scrolling text): they keep their own font settings. A heading font of Theme body with a text font of Theme heading on one block draws both from `--blk-hf` / `--blk-tf` only: the partials' own `var(--f-heading)` and `var(--f-body)` keep the theme's there.
- The CSS class name is written on the block's wrapper only; there is no custom CSS (decision 3), so a class is only useful to a template's own stylesheet or a script.
- Backspace deletes the selected block as Delete does (a Mac's delete key is Backspace); Undo brings it back, there is no confirmation.

**130. Website: what the gallery's words and buttons and Pepper's alt text left** *(noted 5 Dec 2026)*
- No alt text for many pictures at once: Write it with Pepper works on one picture at a time in the Media library. A bulk "write alt text for every picture without it" (one model call each, a progress list, nothing saved until confirmed) would help a library of hundreds.
- The Image block's own Alt text field and the hero's picture fields have no Pepper button; only the Media library does (the Image block falls back to the library's alt text).
- The lightbox shows the picture alone: a picture's words and button aren't drawn in it.
- `data.overlays` keeps the entry of a picture that leaves a category gallery (the editor drops it only for an items gallery, where the picture is unticked). It does no harm (not drawn, not checked) and comes back if the picture returns to the category; nothing clears it.
- The builder canvas works out a gallery's columns from its preview box, the site from the screen (media queries). With the settings panel or the outline open, the preview box is narrower than the window, so the canvas can show fewer columns than the site would in the same window.
- The words editor lists the gallery's pictures from `GET /media/items`, which gives the newest 200: in a larger library, an older hand-picked picture can't be given words there (the canvas and the picture picker had the same limit before).
- The band's look and size are one setting for the whole gallery, not per picture; the button's colours follow the band (no colour of its own).

**133. One name for the group: pull requests 2 to 12** *(noted 6 Dec 2026, after pull request 1, migration 337; plan in `docs/BUSINESS_NAMES.md`)*
Done 6 Dec 2026: all twelve shipped, pull request 12 (migration 338) last. What they left is in item 134 and in each area's own file. The list stays as the record of what each step covered.
Pull request 1 made the rule (`shared/businessNames.js`), the loader (`loadBusinessNames()`), the data and Settings → Your business. Nothing guests see reads them yet: until each step below ships, its readers keep their own order of names (the header still reads `brand_text || site_name || brand_name || tenants.name`, though 337 cleared `brand_text` and made `brand_name` equal `site_name`).
- **2. The website on the rule** (website; core, shell, dashboards, pepper, kitchen named in the title): header and footer from the merged config (a location's own name read live), the footer's © fill, tab titles, search data, the AI crawler file, page titles, the staging page, both booking widgets, the theme maker, the builder canvas, the office boxes with "Using" lines, the Platform "Account name" label; names out of the publish lists and the compare; legal pages with placeholders and "Make fresh copies"; the publish check warns about misspelt placeholders; the location look and the wizard stop copying the name; Header → Brand text and Website name and sharing → Site name come off the screens.
- **3. Bookings**: the widget look-up, the venue widget and the manage-booking page on the rule.
- **4. Gift vouchers**: "What buyers agree to" (`DEFAULT_VOUCHER_CONSENT`, `VOUCHER_CONSENT_MAX`, checked in words under its box), the group newsletter sentence, the privacy link, the wording fingerprint and "tick again", voucher emails, pages and print on the rule; the voucher settings cleaner stops cutting long text.
- **5. Loyalty**: all three Joining boxes take `{brand}` and `{legal_name}` (`accountTerms()` takes only `{brand}` so far), with checks and "Guests see" lines; the newsletter box falls back to the group sentence; the privacy link on the join form; `normaliseProgramme()` stops cutting long text silently.
- **6. Online orders**: the consent default, the group newsletter sentence, the Legal business name, the fingerprint check.
- **7. Pepper**: guest search and chat, staff chat, the new location planner's company.
- **8. Reports**: report emails and printed reports.
- **9. Printed menus**: the print menu's name and its designer preview.
- **10. Supplier documents**: purchase orders and returns name the Legal business name.
- **11. Kiosk preview links**: the share page's company name.
- ~~**12. Remove the group Site name** (migration 338, after 2 to 11): a search for every remaining reader, the column dropped, names taken out of every saved published copy, "Override staging with prod" writing only columns that exist, the admin and API field gone.~~ Done 6 Dec 2026: `migrations/338_website_drop_site_name.sql`, which also took the header's `brand_text` out of every saved header.
- ~~The company number and registered office are saved but shown nowhere until step 2 (Privacy and Terms pages, the footer).~~ Done 6 Dec 2026 by step 2: the footer's company line and the legal pages.

**134. One name for the group, pull request 2 (the website on the rule): what it left** *(noted 6 Dec 2026, no migration)*
- The legal pages' contact email, company number and registered office are written into their HTML when the pages are made: a change in Settings > Your business reaches them only through Make fresh copies (which also clears their blocks). The names (`{brand}`, `{legal_name}`) are filled live. A `{privacy_email}` placeholder would end that.
- The page builder's canvas shows a legal page's block text as typed (`{brand}`), while the site fills it in: the canvas has no fill for legal pages.
- Settings > Your business (`components/settings/BusinessDetails.jsx`, shell) doesn't invalidate `['website-names']` after a save, so the Using lines, the footer's Using line and the canvas show the old legal name or details for up to 30 s (the query's stale time). A one-line shell change.
- The generated Terms, Privacy and Cookies wording (gift vouchers, loyalty, the AI provider and Macaroonie named among the processors, the right to complain) is a starting point: it needs a legal review before the first real franchise.
- ~~Header blocks and `header_config` copies saved before this change may still hold `brand_text` in their data; nothing reads it. Pull request 12 can drop it with the column.~~ Done 6 Dec 2026: migration 338 took it out of every saved header, in the draft and the published copy.
- ~~The group Site name field still shows and saves on Website > Look & layout (with a hint that the website no longer uses it) until pull request 12 removes it.~~ Done 6 Dec 2026: the field and its hint are gone, the API drops a `site_name` sent for the group, and migration 338 dropped the column.
- A location's own SEO Meta title (Website, a location's SEO) has no Using line, only the group's has: a location page's tab title goes through several fallbacks in `head.eta` (the page's own, the location's, the group's meta title, the website name), so the line needs that rule written once in `shared/` first.
- ~~The manage-booking page and the widget API's `site_name` (bookings) are pull request 3; the voucher shop block's canvas is pull request 4.~~ Done 6 Dec 2026: pull requests 3 and 4 shipped.

**141. Website: the Sharing picture is edited in two places** *(noted 6 Dec 2026, business names pull request 12, migration 338)*
- With the group Site name gone, Website > Look & layout's Whole website pill has a card holding one field, the Sharing picture (`tenant_site.og_image_url`, `IDENTITY_PARTS.site` in `Website.jsx`), which Website > SEO (`TenantSeoSection`) edits too. Each saves only its own fields, so nothing is lost, but a picture changed in one shows in the other only after a reload. One place (SEO) would do: take the card off Look & layout, or point it at SEO.

**142. Website: what S3 part 1 (the banner live, no analytics on staging) left** *(noted 6 Dec 2026, migration 339)*
- The stand-alone pages show no emergency banner: the voucher app (`voucher_app.eta`), the loyalty web app (`loyalty.eta`), the reservations widget, the staging password page and the not-found page don't draw the shared head's banner. A closure banner on the site doesn't reach a guest who opens the widget or the loyalty app directly. Each would read `siteBanner()` of the live row (the bundle's `banner`).
- A location's own analytics IDs are never used: `website_config.ga4_measurement_id` and `fb_pixel_id` (migration 027) aren't merged by `mergeLocationConfig()`, aren't in the location form, and the old per-location Analytics section is no longer drawn, yet a publish still copies them (`WEBSITE_CONFIG_CONTENT_FIELDS`). Drop the columns and the list entries, or offer per-location IDs on purpose.
- Analytics don't wait for the cookie choice: on the live site GA4 and the pixel load on the first page view, whatever the guest picks in the cookie banner (`mc_cookies`), while the default Cookies page (the legal page text in `routes/website.js`) says "If you accept analytics cookies, we use Google Analytics". Either load them only after Accept (and say so in Help), or change the policy text.
- The banner's link is text inside the strip, 17 px tall: on a phone it is a small target. A taller link (or the whole strip as the link) would be easier to tap.

**143. Website: what S3 part 2 (publish history and roll back) left** *(noted 6 Dec 2026, migration 340)*
- A version's pictures and PDFs can be deleted from the Media library while History still names them: the media delete (`DELETE /api/media/items/:id`) has no in-use check against the draft or any kept version. The roll back's confirm counts the files that are gone (`storage.exists()`), but can't bring them back: they show blank.
- The Publish tab's check doesn't look for missing files on staging: only a version's preview passes `missing` to `checkBundle()`. A picture deleted from the Media library while staging still uses it isn't warned about before Publish now.
- A scheduled publish's History row has `check_errors` null: the check doesn't run when the job fires (item 129), so History can't say whether it went out with problems.
- The unsaved-changes refusal covers this browser only: someone with the page builder open on another device keeps the old blocks after a roll back, and their next Save writes them back over the restored page (the lock check still applies). A version stamp on the page saves would catch it.
- After a roll back the open Website section starts afresh (`<main key>`): a page's details panel or a half-typed search in that section closes, though the section, location and page in the address stay.
- History keeps the last 10 publishes with no way to keep one longer (a "good" version to go back to after many publishes). A version a preview link shows is kept past the 10 while the link is kept (part 3, `tidyCopies()`), but isn't listed in History.
- Preview and share links of a History version (look before Put live now) shipped with part 3 (item 144).
- A location whose `website_config` row is missing is skipped by a roll back without a word in the confirm (`planRestore()` checks `st.configs`).
- `GET /api/website/tenant-site` has no module guard (`requirePermission('website', 'view')`), only `requireAuth`: any signed-in member of the group can read the site row. Not new with part 2; Pepper's `website_status` and the Publish button read it.
- Rolling back is in the admin only: Pepper's `website_status` lists the last three publishes but has no tool to put one back.
- The confirm lists what a roll back keeps by kind, not which kept fields staging has changed since the last publish: Copy to staging on the Live row leaves such a change (a new analytics ID, a location's phone) waiting to publish, and only the brand and theme have a tick to throw it away (second review fixes, 6 Dec 2026: Help, the Publish tab and Docs now say so).
- The check of a version files a location's own pictures that are gone under Home, as the site's look: its own-look logo, favicon and sharing picture while it uses its own look after the roll back (`takenFiles()` leaves them out otherwise, last review fixes, 6 Dec 2026), and its hero and about pictures. They belong on that location's page: `checkBundle()`'s location unit would need its config's pictures for `checkSite()` to name them there. The confirm's count is right; only where the warning is filed is not.

**144. Website: what S3 part 3 (preview links and the change page by page) left** *(noted 6 Dec 2026, migration 341)*
- History and Preview links are for Manage on Website only, as the Publish button was before them (the plan: View sees nothing new). Someone with View can't see who published what, or look at an older version. A View-level History (the list without its buttons) and own preview (no list row, shorter, not shareable) would cover it, once the owner wants View to see it.
- `previewGate()` reads the link from the database on every request to a preview address (`readPreviewLink()`, then `loadPreviewCopy()` with two more queries, then the bundle): fine for a handful of reviewers, not for a link posted publicly. A short cache keyed by the token hash, cleared on stop, would cut it.
- A version kept past History's 10 only for a link can't be opened on History's routes: `GET /publishes/:publishId`, Copy to staging and Put live now (`loadVersion()`) and a new link (`inHistory()`) all read `historyIds()`, so the list's row says it is no longer in History (`in_history` false). Intended, but nothing in the list says how to bring it back (it can't).
- 50 running links per site (own ones too, `LINKS_RUNNING_MAX`): the 51st is refused with a message, with no screen to stop several at once.
- Migration 341's `tenant_site_slug_not_preview_prefix` CHECK is checked on every row: a site already called `preview-...` on the server stops the deploy until its address is changed by hand. Check the server before merging (`SELECT tenant_id, subdomain_slug FROM tenant_site WHERE subdomain_slug LIKE 'preview-%'`, in system mode).
- A site whose address is longer than 55 characters (allowed before migration 341) keeps it and saves its other Domain settings (the address is sent only when it changes), but has no preview links (the Preview links tab says why). Nothing flags such a site.
- The Domain section's address check (55 characters, no `preview-` or `staging-`, the format) is a copy of the API's `SlugSchema` in `Website.jsx`: a shared rule in `shared/` would make them one (rule 12).
- Show changes names the blocks that changed, not which setting changed inside one, and has no side by side compare. Changes outside one page's blocks (Brand & theme, a location's details, Site settings) have no Show changes: their line is all there is.
- A preview's band and the ended page are in English only, like the staging page; neither follows the site's language (S1's `lang`).
- A link removed a day after it ended or was stopped (`tidyCopies()`) can't be told from a token cut short: its page (`preview_ended.eta` with `gone`, 404) says the link has ended or isn't the whole link, without the site's name. Keeping the ended wording for good would need the token's fingerprint kept past the tidy (decision 14 removes it).
- The preview address needs the wildcard certificate and nginx block that already serve `staging-{slug}`: not tried on the server yet. A custom domain never has preview links (decision 15).
- No browser check of the admin screens or a preview page yet (the consolidated test pass covers part 3: the Preview links tab, History's Preview and Share link, Show changes, the address and password notes, a preview page with its band, blocks off and the ended page).

**211. Website: what the guest chat's Confirm window left** *(noted 16 Dec 2026, no migration)*
- No countdown in the window: the card the chat gets (`actionView()` in pepper's `api/src/ai/chat.js`) carries no expiry (`cardFor()` keeps the hold's `expiresAt` out of the stored card, and `ai_pending_actions.expires_at` isn't sent), so the window can't show how long the table is held. Once the card carries `expires_at` (pepper), the window can show "Held for 1:42", read the conversation again at zero and close if it expired. Today an expired card is found when the guest presses Confirm (410, shown in the window, then the conversation is read again and the window closes) or on the next reload.
- The decline's words are chosen in the window from `destructive` (review fix, 16 Dec 2026): "No, keep my booking" on a destructive card, "No, thanks" on the rest. Right for today's guest cards (the only destructive one is the booking cancel); a new destructive guest card that isn't a booking cancel would need the card to carry its own decline word (pepper's guest tools).
- A declined card's outcome in the chat reads "Cancelled, nothing changed" (`STATUS.cancelled`; an expired hold is also `cancelled`, with the error `expired`). On the "Cancel this booking?" card that can read as if the booking was cancelled; "Not done, nothing changed" or similar would be plainer, with the expired case kept apart.
- The operator Help for the website chat is pepper's (`admin/src/pages/help/ai-assistant.jsx`, "The chat on your website": "presses Confirm on the card in the chat"): a sentence on the window belongs there.
- The window opening only after a reply has finished was checked in the browser with the reply arriving in one piece (routed by Playwright); a reply streaming slowly with a card in the middle was checked by reading the code (`offerChoice()` returns while busy, and the line's button is off while busy).

**497. Website: what Pepper in the page builder left** *(noted 22 Dec 2026)*
- The chat doesn't change pages: it gives the page builder's link (the owner's call, "later"). `open_page` links only to the bare `/website/builder`, not to the page or block (`shared/nav/website.js` declares no deep-link parameters; the Website page reads `?section&venue&page&block` itself).
- Not written by Pepper: the gallery's pictures (a category or picked items by media id), the inline menu's sections and dishes (only the menu by its ref), order options' cards, typed dishes (`dish_list`), the header and footer, the booking widget's own settings, block names, anchors and hiding.
- Pepper never sees the page drawn: it reads the blocks' data, so it judges the look from the settings only. The contrast note covers the words a scheme or colour change leaves hard to read, not pictures behind them.
- Rich text with underlining, quotes, pictures, tables or its own styles (`richFixed()`) isn't rewritten; italics in rich text Pepper rewrites are lost (it writes bold and links only).
- The picture suggestions live in the builder until dealt with: a reload, another page or Load the saved page drops them (the block keeps no picture).
- The blocks the builder doesn't offer on a page (`hidden`: PDF menus off, vouchers off) are sent by the builder; the API trusts that list to narrow what Pepper may add (a block it adds anyway shows nothing on the site, as one added by hand would).
- A fact check covers addresses, phone numbers, emails, web addresses, amounts and a story stamp's number; other numbers (years in a heading, a count of dishes) aren't checked, as in the designers' assists.
- One answer is one Undo: there is no taking out one of Pepper's changes and keeping the rest (Ctrl+Z steps back the whole answer).
- A new page's brief is cleared once the page is made: if that first ask fails (Pepper off, a time-out), the Build with Pepper box opens empty and the person types the brief again. `AskRow` (pepper's, every designer's) takes no starting words; the review of 22 Dec 2026 left it as a nit.
- A list (buttons, questions and answers, scrolling words) changes as a whole: one item Pepper can't write (a new diet word, a link to nowhere, too long) keeps every item as it was, so its other changes to that list are lost too, with the note saying why.

**498. Website: what brand fonts left** *(noted 22 Dec 2026)*
- S3 storage: a font's address is the bucket's, another origin, and browsers refuse a font without `Access-Control-Allow-Origin`. The rule to set on the bucket, which kiosks need too, is written down in `docs/claude/areas/kiosk.md` (The storage's CORS setting). Nothing in the repo sets the bucket's CORS; local storage (the server today) serves `/uploads` same-origin on every host.
- The live site reads `brand_fonts` as it is, not from the published copy: removing a font changes the live site at once, and a font uploaded but not picked changes nothing until a change that picks it is published.
- Nothing stops removing a font that designs use; their words fall back to the system or default font. A "used by" list beside each font would help.
- Pepper's slide decks draw no web fonts at all (`font-src 'none'`), Google's or the group's; the theme maker's model can't propose a group's own font (its schema lists Google's); Pepper's page assist names only fonts that exist.
- No subsetting or conversion: a TTF or OTF is served as uploaded (larger than WOFF2). No variable-font axes: a variable file is one weight as far as the list goes.
- Emails: only some email apps load web fonts (Apple Mail, iPhone, some others); Gmail, Outlook on Windows and most others show Arial. The look's choice is all or nothing for the group's emails.
- Rich text fonts named inline in the inline menu's line (`siteDataSvc.js` `extractRichTextFonts()`) still load only Google ones; a group's own works there only because the page carries every face anyway.
- A file is taken as a font by its first four bytes only (`fontFormat()`): a text file starting "true" passes as a TTF. It is stored and served as `font/ttf`, so a browser only fails to draw it (no script runs); checking the table directory or the WOFF length field would refuse it. The review of 22 Dec 2026 left it as a nit.
- The kiosk's and themes' Google lists (`KIOSK_EXTRA_FONTS`, `DISPLAY_FONT_WEIGHTS`, `SCREEN_FONT_WEIGHTS`) are three near-copies older than this branch; the upload route passes the theme's and the screens' to `familyProblem()`. One list of display fonts in `shared/fonts.js` would let the admin's own check see them too.
- The font chips on the Your fonts card still show the file type (WOFF2 48 KB).
- The admin's own name check (`familyProblem()` in `BrandFonts.jsx`) has no kiosk or screen display fonts (`listed`), as passing them would put `shared/screenLayout.js` in the main bundle: "Bebas Neue" is refused only after the file is sent.

**504. Website: a group with one location can't reach that location's own pages in the Page builder** *(noted 22 Dec 2026, older than nested pages)*
With one location the builder's menu shows the group's pages only (`railTenant` in `Website.jsx`: the site's mode, or a sole location), as `BUILD_SINGLE_NAV` did before nested pages. Pages that belong to the location itself (`website_pages.venue_id` set: made while the group had several locations, or copied by the new location wizard) still go live at `/locations/<slug>/p/...` and are checked before a publish, but can't be opened, reordered or deleted from the menu or All pages. Showing them under the location's name, or moving them to the group's pages, would close it.

**505. Website: no nesting by drag** *(noted 22 Dec 2026, migration 378)*
A page goes inside another only through Inside in its details (Edit details, or New page inside). All pages drags a page only among the pages beside it: each parent's pages are their own drag list, so a drop on another page can't happen. Why: the owner asked for drag to reorder among siblings; dragging into a page needs a drop target per page and the depth rule (`nestingProblem()`, 3 levels) shown while dragging.

**506. Website: links aren't changed when a page moves** *(noted 22 Dec 2026, migration 378)*
Moving a page, or renaming or moving the page it sits inside, changes its address; links to the old one in blocks and in the header and footer stay as they were. The site forwards the old address (302, by the page's last slug), the publish check warns about each (`moved_link`), and the link picker offers Use the new address on a link it opens, but nothing changes them all at once. A "change the links" action from the check would have to write every page's blocks (locked blocks too) and the header and footer.

**507. Website: a renamed page's own old address goes nowhere** *(noted 22 Dec 2026, migration 378)*
The site forwards an address by the page's last slug (`findPageAt()` in `shared/pageTree.js`), so after a rename only the pages inside the renamed page forward (their slugs are unchanged); the renamed page's old address shows Page not found, as any rename did before nesting. The check lists links to it as broken (`broken_link`) and the editor's note says so, but outside links (search results, printed QR codes) go nowhere. Keeping a page's old slugs (a list of old addresses per page) would let a rename forward too.

**508. Website: a published page can go live inside a page that isn't published** *(noted 22 Dec 2026, migration 378)*
Nothing in the tree's rules looks at Published: a page can be published inside a draft, and Put live now can leave a version's page inside a page the roll back keeps as a draft. The live site then serves the page at its path while the parent's own address shows Page not found. The check warns (`parent_draft`, in the Publish window and Put live now's confirm) but doesn't stop it. Whether to refuse it, or publish the parent with it, is the owner's call.

**509. Website: the link picker has no filter box** *(noted 22 Dec 2026, migration 378)*
The picker lists the site's pages, then the location's, as a tree with their anchors. A group with many pages, or deep trees, scrolls a long list in the narrow side panel (item 121 has its 200 px floor). A filter box (title or address) would find a page quickly; it should take focus only when tapped, as item 121 asks of the block picker's search.

**510. Website: the Page builder's address doesn't keep the open page** *(noted 22 Dec 2026, migration 378)*
`?section=&venue=&page=&block=` are read once and taken off the address (`Website.jsx`), and opening a page from the menu doesn't write them back, so a reload, or an address copied from the browser, opens Home and not the page that was open. Writing the open section to the address (replacing, not adding a history step) would keep it.

**511. Website: full screen doesn't name the page** *(noted 22 Dec 2026, migration 378)*
The page builder's Full screen covers the menus and the page editor's title; its toolbar says Page builder and the template, not which page or modal is open, so someone moving between pages can't tell which one they are changing. `PageEditor.jsx` already passes the page's title to `PageBuilder` (`currentLabel`, used by the link picker); the toolbar could show it.

**512. Website: All pages' drag grip is 44 px, and placed by reaching into rota's markup** *(noted 22 Dec 2026, migration 378)*
The grip is rota's `SortableRow` (`admin/src/components/staff/shared.jsx`, `w-11 h-11`), under the 48 px rule (design rule 1), and it is centred on the whole row, which for a parent is the parent and every page inside it. `PageLists.jsx` moves it to the row's top with arbitrary selectors over that markup (`GRIP_AT_TOP`), which stops working without a word if rota's markup changes. A size and an alignment option on `SortableRows` (rota's public file, its own small pull request) would do both properly.

**513. Website: POST /pages ignores `is_legal`** *(noted 22 Dec 2026, older than nested pages)*
`PageBody` takes `is_legal`, but the INSERT in `POST /website/pages` doesn't write it (only `PATCH /pages/:id` does), so a page made with `is_legal: true` isn't a legal page (its names filled in, the footer's legal links) until a PATCH sets it. The admin's new page form doesn't send it, and `POST /legal-pages` makes the legal pages; the nested pages test sets it with a PATCH. Write it in the INSERT, or take it out of the POST's schema.

**610. Website: the Publish and Staging windows weren't checked at phone width** *(noted 23 Dec 2026, publish window tidy-up)*
The browser check ran at 1280 and 1015 px. Below about 640 px the publish window's five tabs scroll sideways (`overflow-x-auto` on the tab bar) rather than wrap; it works but hides Preview links off the edge on a phone. Check at 390 px if the builder is ever used on a phone.

**762. Website: settings of a venue's website that no block reads** *(noted 23 Dec 2026, Counter step 10)*
The blocks took over from these long ago, so filling them in changed nothing guests see, and the Website page no longer offers them: `website_config.show_find_us`, `show_contact`, `show_booking_widget`, `show_ordering`, `show_delivery`, `widget_venue_id`, `online_ordering_links`, `delivery_links`, `gallery_style`, `gallery_size`, `show_gallery`, and the table `website_gallery_images` with its routes (`/website/gallery`). Pictures are the Gallery block's own, picked from Media; ordering and delivery links are a button, the Ways to order block or the Online ordering block. The API, the stored data and the publish lists (`api/src/services/publishSvc.js`, `shared/siteConfig.js`) are as they were. They can be dropped with a migration once the owner agrees. Also with nowhere to set them: `cuisine` and `price_range`, which `head.eta` gives to search engines.

**763. A picture replaced in Media leaves its old file behind, and nothing says where a picture is used** *(noted 23 Dec 2026)*
- `POST /media/items/:id/replace` used to delete the old file, and every page, menu, screen and the published website holding its address showed a broken picture. It stays now, so files nobody uses pile up in storage: a clean-up needs a search of everything that holds an address (page blocks, published versions, menus, designs).
- After Replace original and then Delete, the first file, before it was cropped, is still at its old address for anyone who has it: the clean-up has to take it too.
- A printed gift voucher finds the logo in Media by its address (`mediaRowsFor()`, `api/src/services/voucherPrint.js`), so after Replace original it prints without the logo, with no warning, until the logo is picked again on Brand. Help says so. Find it by its item, or read a file that is still in storage by its address.
- Before a delete, Media asks but can't say what uses the picture: that needs the same search, as a route.
- The sharing picture can be set under On Google and under Look and layout: one of the two should go.

**788. Pepper and the brand: what it can't do yet** *(28 Dec 2026)*
- The owner chose Brand & theme and Look and layout for `tools/brand.js`. Pages and their blocks aren't changed from the chat: Pepper does that inside the Page builder (page assist).
- Button padding and weight, and the logo's height, are parts of the theme that neither the tools nor `lookLines()` name.
- A font file can't be added from the chat: it needs the licence tick on Brand & theme, Your own fonts.
- A picture attached in the chat stays in the Media library after Undo.

**789. The space above and below each section has no box on Look and layout** *(28 Dec 2026)*
- `spacing.section_y_px` and `section_y_mobile_px` are in the theme and the templates read them, but only Pepper's `change_look` sets them. A page that shows them would belong beside How wide your pages are.

**840. Guest screens that don't start from the brand yet** *(30 Dec 2026, found while building the check; the owner decides which to change)*
- **A new kiosk design** is our green (`DESIGN_COLORS` in `shared/kiosk.js`): Store tech's New design saves `settings: {}`. Website colours and Use the brand are in the designer, to tap.
- **A new gift voucher card** is our plum with Fraunces and Inter (`defaultVoucherLayout()`); Use the brand is in the designer, to tap.
- **The customer display**: reworked on its own branch by the session that built it (`displayFromKit()`). When that is merged, its line goes from here and `later` from `shared/test/guest-brand.test.mjs`.
- **The page where a guest pays a booking's deposit** (`api/src/views/bookings/pay.eta`) is our plum for every group, with no logo. `guestPageLook()` gives the manage page's look and would do.
- **A new printed menu** takes the brand's main colour but our fonts, until Use the brand is tapped (`normalizeLayout()`).
- The check's own limits: it doesn't see a colour by its CSS name (navy), or tell whether a fixed colour is a stand-in behind the brand's or the only one. 748 were there when it began.

**841. White words on a bright brand colour** *(30 Dec 2026)*
- The loyalty card (`readableOn()` in `shared/loyalty.js`), its page and the vouchers' page (`onPrimary` in `loyaltyPage.js` and `voucherPage.js`) turn to dark words only on very light colours (a brightness over 0.45). On an orange (#ff6a13) that gives white words at 2.9 to 1, and on an amber (#f59e0b) 2.2 to 1, where 4.5 is wanted. `inkOn()` in `shared/themeKit.js` picks the one that reads better; using it in the three places changes how some groups' cards look, so it is the owner's to say.
- What stands in for a brand not set is written in several places (`BRAND_DEFAULTS`, `DEFAULT_KIT_COLORS`, `siteColours()`, `tokenColours()`), and the accent isn't the same in all of them.
