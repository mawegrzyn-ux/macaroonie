---
name: macaroonie-guest-design
description: The design guide for everything a restaurant's guest sees in Macaroonie - a screen, page, board, message, card, email or print, of a kind there is or a new one (customer display, kiosk, signage, website, booking and ordering pages, pay pages, emails, vouchers, loyalty, printed menus, the next one). It says how to start from the group's Brand & theme (colours, fonts, logo), what stands in when a group has set none, what keeps words readable on any brand, and how to check a design with two brands. Read it before drawing, building, reviewing or writing a brief for anything a guest looks at or touches, and when scripts/check-brand.mjs or guest-brand.test.mjs fails. Not for screens only staff use.
---

# Design what a guest sees

**The rule (CLAUDE.md, 33): it starts from the group's Brand & theme.** The restaurant's colours,
fonts and logo, not ours. Not "can be changed to the brand": it is there when the design is new,
before anyone touches it. Ours stand in only for what a group hasn't set.

Who sees it decides, not which app draws it. A display beside the till is a guest's, though the till
is staff's. When both look at it, it is a guest's.

For the craft (type scale, layout, one bold idea, the words) use `frontend-design` as well. For
staff screens this guide doesn't apply: the office is `docs/OFFICE_UI.md`.

## 1. Where the brand is

A **kit** is the brand as every designer takes it: nine colours that are already made readable on
each other, fonts, corners and capitals (`shared/themeKit.js`, the top of the file).

| Where you are | Take it from |
|---|---|
| A function in `shared/` that makes a new design | A `look` it is given: `startBoard(key, { look })` in `screenBoards.js` is the model. It reads no database and no page, so the test can call it. |
| An office page | `useBrandKit()` (`admin/src/components/themes/ThemeMaker.jsx`), then the designer's mapper: `boardFromKit()`, `kioskBrandFromKit()`, `printFromKit()`, `voucherLookFromKit()`. A new kind of design gets a mapper of its own beside them. It is null until the brand is read and when a group has set no colour or font: keep New waiting for the first, and let the design's own standard look stand in for the second. |
| The API | `brandKit(await brandSite(tx, tenantId, venueId))` (`shared/themeKit.js`, `services/themeColours.js`) for a kit, null when none is set; `brandedDesign()` in `kioskSvc.js` is the model. `brandColours(tx, tenantId, venueId)` for the colours alone. |
| A script the guest's browser loads as it is (`loyaltyCard.js`, `voucherLayout.js`) | `shared/colour.js` for the colour rules: it imports nothing. Never `themeKit.js`, and serve every file a new import adds. |
| A page guests open that belongs with the website (manage a booking, pay its deposit) | `guestPageLook(tx, tenantId, venueId)` (`services/guestBookingSvc.js`): the look that is **published**, not the draft. |
| A website template or block | The theme's CSS variables (`head.eta`); a block's colour is a role's name (`primary`), never a code. |
| An email | A colour token (`primary`, `outer`: `tokenColours()` in `shared/emailDesign.js`), never a code. |
| Fonts | The kit's names, with `fontStack()` and `googleFontsUrl()` (`shared/fonts.js`). A group's own font files: `loadBrandFonts()` and `fontFaceCss()`; in the office `useBrandFonts()`. |
| The logo | `tenant_site.logo_url`, and the location's own when it has one. With no logo, the group's name in its heading font. |

**A location can have a brand of its own** (`use_brand_override`). Pass the venue wherever the design
belongs to one; `brandColours()` and `guestPageLook()` then answer with that location's.

## 2. When a fixed colour is right

- **Nothing set:** take the defaults from the functions above. Don't write another
  `|| '#630812'`.
- **A colour that means something:** red for an error, green for paid. Say so on its line or the
  line above, with why: `brand-ok: an error is red on every brand`.
- **Pure black on pure white:** paper, a QR code (it has to scan), a signature.
- **Ready-made themes** a group picks from: in `shared/brandLook.js`.

Greys are not neutral on a coloured page. Mix them from the brand's own text and background
(`mix()` in `themeKit.js`, or CSS `color-mix(in srgb, currentColor 30%, transparent)`).

## 3. Readable on any brand

A group's main colour may be pale yellow or near black, and its page may be dark.
- Words on a colour you didn't choose: `inkOn(colour)`, or `readableOn(ink, paper, 4.5)`, both in
  `shared/colour.js`. On paper a dark brand's ink is its page colour: near-white words made darker
  turn into a bright violet (`printFromKit()`). Never white because the button is "the main colour". Don't write a brightness rule
  of your own.
- 4.5 to 1 for words, 3 to 1 for big words and the edges of things to touch (`contrast()`).
- What is read across a room (boards, order numbers) aims at 7 to 1, as `boardFromKit()` does.

## 4. A new kind of guest screen, step by step

1. Write its start as a plain shared function that takes the look (section 1). Zones that stand out
   take the kit's `primary` with `primary_text`, not a colour in the template.
2. New design: made with the brand already on it.
3. The designer: colours through `ColourPicker`, which offers the brand's first, and
   `ThemeMakerButton` for Use the brand. Its swatches are the brand's, never a list of ours.
4. A design is a copy: it doesn't follow a brand changed later. Add its kind to
   `admin/src/components/brand/ApplyBrand.jsx`, so that Brand & theme can put the new look on it.
5. Everything around the design counts too: the keyboard, the message when something went wrong, the
   first screen before a design is picked, the loading screen.
6. Name it in `GUEST` in `shared/test/guest-brand.test.mjs` with its `start` and the pairs of
   colours that must be readable. The test fails for a designer page, a folder in `pos/src/`, a kind
   of device or a table of designs that it doesn't know.
7. Read the area's notes: what a kiosk, a board, an email or paper can do is there (`kiosk.md`,
   `screens.md`, `display.md`, `emails.md`, `vouchers.md`, `loyalty.md`, `website.md`, `hub.md`).
   Things to touch are at least 48 px.

## 5. Check it with two brands

```bash
node scripts/check-brand.mjs                       # no more fixed colours than before, per file
node --test shared/test/guest-brand.test.mjs       # a new design isn't the same for two brands
```

Then look at it, as in `macaroonie-browser-check`: set Brand & theme to a calm light brand, then to a
loud one on a dark page (the two in the test will do), and take a screenshot of the **new, untouched**
design with each. Side by side they should look like two restaurants. If they look like one app with
another button colour, the fonts, the page colour or the logo are missing.

Send the owner both pictures, not one.

## 6. In a brief for another session

Say it, because a skill is only read when it seems to fit the job: "A guest sees this. Read
`macaroonie-guest-design` first. It starts from Brand & theme, and I want to see it in two brands."

## When the check fails

- **A count rose:** take the colour from section 1. If it means something, `brand-ok:` with why. If
  only staff see the file, add it to `STAFF` in `scripts/check-brand.mjs` with why.
- **A name isn't known:** put it in `GUEST` or `NOT_GUEST` in the test. Unsure is `GUEST`.
- **"Starts from the brand now":** good. Take `later` off, and its line off the item in
  `docs/claude/outstanding/`.
- Never raise a number in `scripts/brand-baseline.json`. `--lower` writes only falls.
