# Website builder: what to fix and what to add (design)

The analysis of the page builder and the plan of work. Written 4 Dec 2026 from a hands-on review the
owner ran in another session (a test page built on the Wingvibes staging site, then the block controls and
the design options tried one by one) and three readings of the code that checked each finding against
the source. Area: website (`docs/claude/areas/website.md`).

## The owner's words

- 4 Dec 2026: "analyse open page web builder, identify gaps and nice to have features. feel free to use
  builder to create test page", then "How about block controls", then "How about design features for
  each block, would be good to have standard controls, for example colour, bg colour, font, bg image
  controls, etc".
- 4 Dec 2026, to this session: "put together recommendation, do analysis on how to improve the builder.
  and plan work."

## In short

The builder works, but it has three structural weaknesses that cause most of what the review found:

1. **The builder draws each block with its own React copy of the site's template**
   (`canvas/*.jsx` against `api/src/views/site/blocks/*.eta`). The two drift: the hero's background,
   the opening hours, the fonts, the "full screen" height and the mobile layout all differ between the
   builder and the live site today. Only the Heading block shares one implementation
   (`shared/headingBlock.js`), and the live-data blocks now render the real partial in a frame
   (`LiveBlockFrame`).
2. **Styling is per block and inconsistent.** Every block gets the same small Layout section (width,
   inset, anchor). Anything else (background, colours, fonts) is a different control in each editor,
   stored three different ways (theme role names, fixed keywords such as `dark`, or colour codes), and
   applied three different ways (inline styles, a scoped `<style>`, or CSS variables). Seven blocks have
   no design options at all. 21 block templates override the theme's section spacing with their own
   padding.
3. **Editing has no safety net.** There is no undo, Delete is instant, a save elsewhere silently wipes
   unsaved edits, and leaving the page drops them without a word.

The recommendation, in order:

- **First, fix what is broken** (steps B1 and B2): the builder-versus-site differences, empty blocks on
  the live site, prices and currency, broken links and anchors, the SEO bugs, and the picker and toolbar
  problems. About two hours of agent work.
- **Then make editing safe** (E1): undo and redo, an Undo after delete, a warning before leaving, no
  silent loss of edits. Do this before adding more controls.
- **Then the Design tab** (L1, D1, D2): one shared style model for every block, turned into CSS variables
  by one function used by both the site and the builder, so a new control is built once. Stage 1:
  scheme, background, spacing and visibility. Stage 2: colours and fonts per element, borders, size.
- **Then content and publishing** (S1 to S7): SEO and alt text per page, a check before publishing,
  publish history with rollback, venue-aware blocks, seasonal content, saved sections and templates.
- **Nice-to-haves last** (N1 to N4), each needing its own design first: Pepper in the builder, page
  analytics, new blocks, page translations.

## What was found, checked against the code

Each finding from the review, whether the code confirms it, the cause, and the step below that fixes it.
Paths: `builder/` is `admin/src/components/website-builder/`, `blocks/` is
`api/src/views/site/blocks/`.

### Builder versus the live site

| Finding | Verdict | Cause | Step |
|---|---|---|---|
| Hero shows a red-to-green gradient in the builder, plain dark on staging | Confirmed | The hero's default is `bg_style: 'image'` with no image (`builder/blockRegistry.js` hero defaults). The builder falls back to a primary-to-accent gradient (`builder/canvas/blockCanvas.jsx` ~57); `blocks/hero.eta` has no fallback, so the page colour shows through. | B1 |
| Opening hours: "add hours" in the builder, every day "Closed" on the site | Confirmed | The site loads hours only for a tenant with one venue (`siteDataSvc.js` ~342-355); with none, `blocks/opening_hours.eta` still loops seven days and prints Closed. | B1, S4 |
| Find us with no address shows an empty card on the site | Confirmed | `blocks/find_us.eta` always draws its section. Contact (heading and an empty row), opening hours and the reviews band ("No reviews to display yet." to the public) do the same. Menu PDFs, allergens, gallery, menu, FAQ, tabs and the promo, voucher and loyalty blocks already hide when empty. | B1 |
| Milan menu prices in £, not € | Confirmed | `£` is hard-coded in `blocks/menu_inline.eta` (`fmtPrice`) and the builder's copy. Venues have a `currency` (`migrations/002_venues.sql`), already in the site data and used by online ordering, not by the menu block. Loyalty texts also hard-code £ (`shared/loyalty.js`: the loyalty area's, a step of its own). | B1 |
| Included options show £0.00; dishes priced by size show no price | Confirmed, with detail | `menu_inline.eta` blanks £0 only when the menu's "hide zero-priced" switch is on, and ignores the option group's price mode; a dish with options never shows a headline price. `shared/orderPricing.js` already has `optionPriceText()` (no £0, "+£" for extras) and `comboMenuPrice()` / `fromPrice()` ("from £X"), and the template already receives them. | B1 |
| Hero button links to `#booking`, which doesn't exist | Confirmed | Default link `#booking` (`blockRegistry.js`); no block ever has that id (the automatic anchors are `reservations`, `hours`, `find-us`, `blocks/renderer.eta`). The link picker only says "No anchors on this page yet". No broken-link check exists anywhere. | B2, S2 |
| Columns don't stack in the mobile preview | Confirmed | The mobile preview is a 390 px wide div (`PageBuilder.jsx` ~616), and stacking uses `@media (max-width: 700px)` on both sides, which follows the browser window, not the box. | L1 |
| One Thai text on Wingvibes ("Your Local Thai", "A small Thai cafe", "Baldock Street") | Partly | These are grey placeholder hints in the hero and Find us editors, not saved data. They become real text only through the "Onethai" page template, which carries One Thai's address and dishes and is offered to every tenant. | B1 |
| Hero accent text bold after a reload, not the script font | Confirmed | The site loads Caveat for heroes (`shared/head.eta`); the builder loads only the heading and body fonts (`canvas/themeResolver.js`), so Caveat shows only after a font picker happened to load it. `themeResolver.js` also asks for weights 300 to 800 for every font, which Google rejects for some fonts. On the site, `head.eta` checks only home and location blocks, so a hero on a `/p/` page may get no Caveat either. | B1 |
| Header and footer missing from the canvas | Confirmed | With "Site default" the canvas draws only the page's blocks; the site's own header and footer settings are never drawn. | S7 |
| Other drift noticed | - | Hero "full screen" is 600 px in the builder, 100vh on the site. The Classic, Modern and Minimal templates set `cta_text` / `cta_link`, which no renderer reads, so their heroes publish with no button. Find us builds its directions link differently. Opening hours and the inline menu differ in width, padding and sitting labels. | B1 |

### Builder UI and block controls

| Finding | Verdict | Cause | Step |
|---|---|---|---|
| Block search keeps the last query | Confirmed | The query is state on each picker and is never cleared on close or pick (`canvas/BlockInserter.jsx`, copied in `canvas/BlockShell.jsx`). | B2 |
| Enter doesn't add the top result | Confirmed | The search box has no key handler. | B2 |
| "columns" lists Footer before Columns | Confirmed | No ranking: a substring match on label or description, grouped by category, and Footer's description mentions columns. | B2 |
| Picker opens below the fold | Confirmed | Always placed below, up to 480 px tall, never scrolled into view. | B2 |
| Hero button row overflows the panel | Confirmed | The link picker has no `min-w-0`, so its label sets its width (`LinkPicker.jsx`). | B2 |
| Hero has two "Layout" sections | Confirmed | The shared one plus the hero editor's own (height, alignment). | B2 |
| "Order online" twice in the link picker | Confirmed | A fixed row plus the built-in page from the pages list. | B2 |
| "5 changes" didn't change after saving | Not a bug | The status does refresh after a save. It counts pages and areas that differ from the published site, not edits, so saving a page already counted leaves the number. Unpublished pages are never counted. | B2 (wording) |
| Templates only on Home | Partly | Offered on Home and location pages, not on extra pages or pop-ups. The templates are whole-site layouts (header, footer, style pack) and save at once. | S6 |
| Delete is instant, no undo | Confirmed | `remove()` changes state directly; there is no history and no Ctrl+Z anywhere. Only Reset (back to the last save). | E1 |
| Can't move a block into or out of columns except by dragging | Confirmed | Move up and down only swap inside one list and stop at its ends (`blockTree.js` `moveWithinParent`). | E2 |
| No way to select the parent | Partly | No button; clicking the container's own gap works. `findBlock()` already knows the parent. | E2 |
| Drag handles hard to tell apart | Confirmed | Every handle sits at the same offset, nested ones in the column gap; a descendant CSS selector shows every nested handle at once on hover (`canvas/ThemeFrame.jsx`). | B2, E3 |
| No keyboard support | Confirmed | No keyboard sensor (other screens have one), no Delete key, Escape only closes the panel. | E2 |
| Duplicate keeps the original selected | Confirmed | And the copy keeps the original's anchor id, so the page gets two elements with one id. | B2 |
| Toolbar buttons have only tooltips | Partly | Screen readers fall back to the title, so they are named; the close buttons have no name at all and the toolbar has no role. | B2 |
| Hero heading and button text can't be edited in place | Confirmed | Once the heading has HTML (any edit in settings, or the Onethai template) the canvas shows it read-only; hero buttons and the eyebrow are never editable in place. | E2 |

Found while checking, not in the review:

- **Unsaved edits can be wiped without warning.** Whenever the page's record is fetched again (after its
  own save, or after another save on the same record such as Brand & theme on Home), an effect resets the
  blocks and the selection (`PageBuilder.jsx` ~192). Neither the builder nor `Website.jsx` warns before
  leaving. (E1)
- **Saving deselects the block and closes the settings panel** (the same effect). (E1)
- **Templates skip Save and any undo:** applying one saves at once. (E1)
- **"Add block after" on a block inside columns offers Columns and Tabs, then does nothing.** (B2)
- **Every extra page's canonical link points at the home page** (`head.eta` ~178), and extra pages have
  no title of their own: `/p/:slug` pages share the home page's `<title>`, description and og tags. (B1
  for the canonical and title, S1 for page SEO fields)
- **The contact block hard-codes `id="contact"`**, so two on a page clash. (B1)
- `docs/claude/areas/website.md` says venue hours are a MIN/MAX per day; `loadHoursFromSchedule()`
  returns one row per sitting. (Corrected in the notes with this document.)
- `canvas/dataBlocks.jsx` (the data blocks' canvases) is claimed by the loyalty area in `areas.json`;
  it is the website builder's file. Move it to website before working on it (rule 30).

### Corrections to the review

- **A gift voucher block already exists**: the voucher shop and balance blocks (vouchers step W2, W3).
- **Scheduled publishing exists** for the whole site (the Publish window's Schedule); what is missing is
  scheduling single pages and blocks.
- **The Publish window already lists what changed** by area and page (`PendingChanges`); what is missing
  is the change itself (a before and after).
- **The Image block has an alt text field.** The Gallery block and the media library don't.
- **The test page `/p/test-page` from the review is saved with Published ticked**: it goes live with the
  next Publish unless it is unticked or deleted first.

## The design

### The style model (steps D1 to D3)

Every block keeps its own content fields in `data`, and gains one optional `data.style` object, the same
shape for every block. Anything not set means "as the theme". For example:

```json
"style": {
  "scheme": "dark",
  "bg": { "type": "image", "image_url": "/uploads/...", "focal": [0.5, 0.3],
          "overlay": { "colour": "#000000", "opacity": 0.45 } },
  "colours": { "heading": "accent", "text": null, "button": { "bg": "primary", "fg": null } },
  "type": { "heading": { "font": "theme.heading", "size": "xl", "align": "center" } },
  "space": { "top": 4, "bottom": 4, "mobile": { "top": 2, "bottom": 2 } },
  "border": { "radius": "theme", "width": 0 },
  "visibility": { "devices": ["desktop", "mobile"] }
}
```

- **One implementation:** `shared/blockStyle.js` has `normaliseStyle()` (the shape, limits, theme role
  names or colour codes only) and `styleVars(style, theme)` (the CSS custom properties). The site's
  `blocks/renderer.eta` wraps every block (nested ones too) in an element carrying those variables;
  the builder's `BlockShell` applies the same variables from the same function. This is the
  `shared/headingBlock.js` pattern, extended to every block's outer style.
- **Partials read variables, not settings:** `--blk-bg`, `--blk-heading`, `--blk-text`, `--blk-pad-top`,
  and so on, each falling back to the theme's own variable. A block that doesn't use one ignores it, so
  blocks can move over one at a time.
- **Colours** are theme role names (primary, accent, background, surface, text, muted, border) or a
  colour code, as `ThemeColourPicker` already stores. The role-to-variable mapping, today copied into
  nine partials, lives once in `shared/blockStyle.js`.
- **Schemes** (Light, Dark, Brand, Accent) are defined once in Brand & theme, as sets of roles; a block
  picks a scheme and only staff who need more open Custom.
- **Spacing** uses the theme's existing step scale (the boxed inset's 1 to 5 steps), so blocks stay in
  rhythm. The 21 partials that set their own section padding move onto the variables.
- **Mobile values** use container queries on the block's wrapper (L1), so the builder's mobile preview
  shows them correctly.
- **The old per-block background options** (`bg_style`, `background`, the `dark` / `light` keywords)
  are converted into `style` by a migration that rewrites stored blocks, including published snapshots
  (as migration 163 did for the Guestplan block), and are then removed. Pre-production: no fallback
  paths.
- **The settings panel** gets three tabs: Content (today's editor), Design (the style model, each
  control starting at "Theme", a dot and a reset on anything changed, a desktop / mobile switch where a
  value can differ), Advanced (anchor id, moved from Layout; hide; lock).
- **Contrast** is checked next to the colour pickers with `contrast()` from `shared/themeKit.js`.

**As built in D1 (4 Dec 2026, migration 333).** Where it differs from the above:
- The object is `data.design`, not `data.style` (four blocks already use `data.style`); the functions are
  `normaliseDesign()` and `blockStyle(design, colours)`, with `blockBaseCss()` for the page-wide rules.
- Schemes are worked out from the theme's colours with `contrast()`, not defined in Brand & theme yet.
- Mobile values follow the window on the site and the preview box in the builder (two variables per
  value, picked by a media rule or `[data-preview="mobile"]`), not container queries.
- The header and footer have no wrapper (the sticky header must stay a child of the page).
- The anchor id moved to Advanced; hide and lock are E3's. Outstanding item 126 has the rest.

### Editing safety (E1 to E3)

- **History:** a `useHistory()` hook (past, present, future) around the page's blocks and the
  header / footer switches. Every change in `PageBuilder.jsx` already goes through `setBlocks()`, so one
  wrapper covers them all; typing in place is merged into one step. Undo and Redo buttons, Ctrl+Z and
  Ctrl+Shift+Z, and a "Block deleted, Undo" message.
- **No silent loss:** the reset on refetch only follows the page's own save; any other change to the
  record while there are unsaved edits shows "This page changed elsewhere: Load it / Keep mine". A leave
  guard (browser leave, and switching sections in `Website.jsx`) asks before dropping unsaved edits, as
  the voucher and report designers do. Templates go through the same history instead of saving at once.
- **Outline panel:** the page as a tree (blocks, columns, tabs), to select, reorder and move blocks in and
  out of containers; built on `flattenBlocks()`, `findBlock()` and `parentKey()` in `blockTree.js`. The
  Tabs block's open tab moves up into the builder so the outline can open it.

### Publishing (S2, S3)

- **Pre-publish check:** one rule set run over the staging bundle: links to anchors or pages that don't
  exist, data blocks that will show nothing, pictures without alt text, pages without a title or
  description, two elements with one id, block colours that fail contrast, test pages about to go live.
  Shown in the Publish window, each with Go to block.
- **History:** the last 10 publishes keep their snapshots (who, when), each viewable on a preview link
  and restorable into staging to publish again (decision 5).

**S3 is built in three parts.** Part 1 (6 Dec 2026, migration 339): the emergency banner is a live
setting, not content. It is read from the live `tenant_site` row (`siteBanner()` and
`SITE_BANNER_FIELDS` in `shared/siteConfig.js`), so it shows on the live site and staging as soon as it
is saved and goes as soon as it is switched off; no publish list holds it, it is never waiting to
publish, a roll back never brings it back, and migration 339 took it out of every saved published
copy. Also in part 1: GA4 and the Meta pixel never run on staging (one decision, `analyticsOn` in
`head.eta`); the cookie banner stays there. Part 2 (6 Dec 2026, migration 340) is the publish history
and roll back: every publish is a `website_publishes` row (who, how, when, what changed, the check's
error count) and the live site serves the one `tenant_site.live_publish_id` names; the Publish window's
History tab lists the last 10, with Copy to staging (into staging, nothing live; on the Live row it
puts staging's content back to the live copy, but for what a roll back keeps; Override staging is gone)
and Put live now (checked first, double confirmed). A roll back keeps setup and facts (each location's
address, phone, email and hours source, analytics and widget settings, the domain, the banner, the
names) and the brand unless ticked (the tick shows when the version's brand differs from staging's, or
for Put live now from the live site's); pages made since stay as drafts, and only those on the live
copy are said to come off the live site; a draft of a page the version has is replaced by the version's
page and published again, and the confirm names each draft with work of its own that it replaces (a live
page only hidden on staging since is listed as hidden, as the roll back shows it again). The confirm's
lost changes are worked out on the restore's own writes (`overwrittenWork()`): a setting or page is
listed only where the roll back writes over a change staging made since the last publish, so a change
staging already shares with the version is never listed, and on the Live row every unpublished change
it writes over is. Pictures gone from storage are counted among what it writes, a location's own look only while it
shows. Part 3 (6 Dec 2026, migration 341) is the preview links and the change page by page: a link
anyone can open, with no password or sign-in, shows one History version or a frozen copy of what Publish
would put live, laid over the live copy, on the site's own preview address `preview-{slug}`
(`services/sitePreviewSvc.js`, `previewGate()` and `PREVIEW_ROUTES` in `routes/siteRenderer.js`). The
link is shown once (only its hash is kept), lasts 1, 7 or 30 days (7 by default; one's own Preview from
History 1 hour), can be stopped, and stops when the site's address changes; the staging password leaves
it alone. A band says it is a preview; ordering, booking, loyalty, voucher and chat blocks show switched
off; menus, hours and prices are today's; search engines are told not to list it. `tidyCopies()` is the
one place copies go (a version a link shows is kept past History's 10). In the Publish tab each changed
page has Show changes: its blocks added, removed, changed or moved, by name, with View live and View
staging (`publishChanges()`, `shared/blockChanges.js`). Parts 2 and 3 shipped together.

## Steps

Estimates are build plus merge, in minutes, on the fourth revision of the scale
(`docs/claude/estimates.md`), first steps in an area at the full scale. Migration numbers are given at
merge time (one more than the highest on main).

| Step | What | Areas | Migration | After | Estimate (min) |
|---|---|---|---|---|---|
| B0 | Move `canvas/dataBlocks.jsx` from the loyalty area to website in `areas.json` | website | - | - | 10 |
| B1 | The live site shows what the builder shows: hero background fallback and height, empty data blocks hidden on the site (with a "won't show" note in the builder), currency from the venue, "from" prices and option prices from `orderPricing.js`, the accent font in the builder and on `/p/` pages, neutral placeholders, the Onethai template made generic (a "Thai cafe", decision 7), template heroes with their buttons, canonical and title per page, contact's fixed id | website | - | B0 | 80 to 110 |
| B2 | Builder UI fixes: the block picker (fresh query, Enter, ranking, placement), the link picker (width, Order online twice, warning on a missing anchor), hero default link to `#reservations`, one Layout heading, nested drag handles, Duplicate selects the copy and clears its anchor, no containers in a nested picker, the changes count's wording, names on buttons and a toolbar role | website | - | - | 50 to 70 |
| E1 | Undo and redo, Undo after delete, no silent loss of edits, leave guard, templates through history | website | - | B2 | 60 to 80 |
| L1 | Columns: ratios (1/2, 1/3 and 2/3, 2/3 and 1/3, 1/4 and 3/4), stacking by container queries on the site and in the builder (the mobile preview works), mobile order, no container width inside a column | website | - | B1 | 45 to 65 |
| D1 | The style model and the Design tab, stage 1: `shared/blockStyle.js`, the wrapper on the site and in the builder, scheme, background (colour, gradient, image with focal point and overlay), spacing top and bottom with a mobile value, visibility by device; the 21 partials onto the spacing variables; old background options converted and removed (decision 8) | website | a block JSON rewrite (like 163) | E1, L1 | 150 to 200 |
| E2 | Moving and keyboard: Move up and down step out of and into containers, Move to, Select parent, Add block before, shortcuts (Delete, Ctrl+D, Alt+arrows, Esc), keyboard drag, in-place editing for the hero's heading, eyebrow and buttons | website | - | E1 | 50 to 80 |
| S1 | SEO per page and alt text: page title, description, social picture and no-index per page; alt text on media library items, used by Gallery, Hero and Image; FAQPage schema; FAQ answers with links, and drag to reorder questions; the site's language (`lang`, `og:locale`) | website | page SEO columns, media alt | B1 | 70 to 100 |
| S2 | Pre-publish check in the Publish window: warnings, with broken links and test pages as errors that need a tick to publish anyway (decision 4) | website | - | S1, D1 | 60 to 90 |
| D2 | Design tab, stage 2: colours per element (heading, text, links, button, cards), fonts and type, border, radius, shadow, height and width, contrast warnings, reset per setting, a CSS class name in Advanced (no custom CSS, decision 3); every partial reads them | website | - | D1 | 150 to 200 |
| E3 | Outline panel, block names, hide a block, lock a block (owners and admins unlock, decision 2) | website | - | E2, D1 | 60 to 90 |
| S3 | Publish history (the last 10) and rollback, preview links to share for sign-off (chosen expiry, revocable), the change itself per page in the Publish window | website | publish history table | S2 | 90 to 120 |
| S4 | Venue-aware blocks: opening hours, Find us, contact, PDF menus and allergens pick a venue (or follow the page's) | website | - | B1 | 60 to 90 |
| S5 | Seasonal content: show a block only between dates; publish and unpublish dates on a page | website | page dates | S1 | 40 to 60 |
| D3 | Style time-savers: copy and paste a style, apply to every block of a type, style presets in Brand & theme, shape dividers, entrance animation | website | - | D2 | 60 to 90 |
| S6 | Reuse: page and pop-up templates (no header or footer), saved sections, copy and paste blocks between pages | website | saved sections table | E3 | 70 to 100 |
| S7 | The site's header and footer drawn (read only) in the builder when "Site default"; then header and footer as blocks (outstanding item 3) | website | - | D1 | 40 to 60, then item 3 |
| N1 | Pepper in the builder (its own design first): a page from a prompt, alt text from pictures, a page translated, FAQs from the booking rules and Local info | website, pepper | - | S1, E1 | design |
| N2 | Page analytics: views, and clicks on the booking and ordering buttons, per page (its own design first: cookieless counts) | website, reports | yes | S1 | design |
| N3 | New blocks: events (from Local info), newsletter sign-up into Customers with consent, careers and applications; an Instagram feed needs a Meta app and review | website and others | per block | D1 | design |
| N4 | Pages in more than one language (menus already have translations for the kiosk) | website | yes | S1 | design |

B0 to S7: about 1,150 to 1,600 minutes of agent work in 17 steps (B0 can go in with B1), about 19
to 27 hours, before the four nice-to-haves.

The suggested order: B0, B1 and B2 first (the fixes; B1 and B2 can run side by side), then E1 before
any new controls, then L1 and D1 together, then S1 and S2, then D2, E2, E3 and the rest of S. Every
step adds its Help and Docs sections (`admin/src/pages/help/website.jsx`, `docs/website-cms.jsx`), a
`changes/` file, a browser check at 1280, 1015 and 390 px, and screenshots of seeded pages before and
after (D1 and D2 change how live sites look).

## Decisions (the owner, 4 Dec 2026)

The owner agreed every recommendation except the length of the publish history ("agree all - but 5.
keep last 10 please"). What was decided:

1. **How the builder draws blocks:** keep the React previews, stop the drift with the shared style
   module (every new design control built once) and the B1 fixes, and keep moving live-data blocks
   into frames. (Not chosen: drawing the whole page from the site's own templates in a frame with an
   editing layer on top, a rewrite of the canvas.)
2. **Who may change design:** a lock on brand-managed sections that only owners and admins can open
   (E3); otherwise everyone with Website Manage, as today.
3. **Custom CSS per block:** not now. A CSS class name only, in Advanced.
4. **The pre-publish check (S2):** warnings, with broken links and test pages as errors that need a
   tick to publish anyway.
5. **Publish history (S3):** the last 10 publishes per site.
6. **The site's language:** one language per site now (sets `lang` and `og:locale`; the Milan site in
   Italian), page translations later (N4). In S1.
7. **The Onethai template:** made generic ("Thai cafe"), without One Thai's address and dishes. In B1.
8. **Old background options:** converted into the new style and removed. In D1.

## Risks

- **D1 and D2 change how every live site looks** (spacing moves onto the theme's scale, backgrounds
  move into the style model). Mitigation: screenshots of seeded pages in every template before and
  after, and the block JSON rewrite covering published snapshots so production matches staging.
- **History and the refetch reset interact:** E1 must make the reset follow only the page's own save, or
  undo will jump.
- **Two implementations remain for block content** (canvas and partial) until decision 1 changes; each
  step that touches a block changes both, and B1's fixes need a browser check of the builder and
  staging side by side.
- **dataBlocks.jsx belongs to the loyalty area today:** B0 first, or every step touching data blocks
  crosses areas.

## Pepper in the page editor (22 Dec 2026)

The owner asked (22 Dec 2026): "I need Pepper tools to help build a page. Is it possible for Pepper to
actually do it visually in the page editor: add blocks, style blocks, content, etc.?" The design shown
that day was agreed ("Go with both"), with the owner's answers to its questions:

1. Pepper may make pictures, but only after a confirm, beside uploading one or picking one from the
   Media library.
2. Pepper builds new pages too.
3. Pepper's chat doesn't change pages for now: it points to the page editor, with a link.

How it works:

- **Where:** a Build with Pepper button in the page builder's toolbar opens a strip under it: the ask (the
  whole page, or the block picked), the quick words, then what Pepper did with Undo, its own short
  words and its notes. A new page made with a brief (Pages, New page, Build it with Pepper) asks once
  the builder opens.
- **What Pepper may do:** add a block (any type the builder offers here, except the header, footer,
  online ordering, a promo, a Guestplan widget, order options and typed dishes), move it (also into a
  Columns or Tabs block), take it out, write its fields (words, rich text, choices, buttons, FAQ items,
  a menu by its ref, a picture) and set its look (the Design tab's settings, by name).
- **The answer is a proposal:** the API sends the page back, the builder puts it in its draft as one
  step of its history. Save keeps it (design rule 5), Undo or Ctrl+Z takes it out. The canvas is read
  only while Pepper works.
- **Code decides, never the model** (`shared/pageAssist.js`): locked blocks, the block picked, the facts
  and claims checks of the designers' assists, links only to the site's own pages, anchors and pop-ups
  or addresses already known, pictures only from the Media library by ref or as a suggestion, style
  through `normaliseDesign()`, fonts only known ones.
- **Pictures:** a picture Pepper wants that the library doesn't have is a suggestion under the strip,
  with Make it with Pepper (the description shown to change, made only on Make the picture, into the
  Media library), Upload and Pick from the library.
- **Cost:** each ask is one model call counted as `website_designer`; a made picture counts as the
  image maker's.

Not built (outstanding, website): Pepper doing this from the chat; the gallery's pictures and the
inline menu's sections and dishes by name; the header and footer.
