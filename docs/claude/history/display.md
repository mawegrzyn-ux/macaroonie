# Customer displays: what shipped

Completed work in this area, oldest first. Reference only: for how things work now read `docs/claude/areas/display.md` and the code. A later entry can supersede an earlier one.

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **Customer displays** (30 Dec 2026, migration 440; `docs/CUSTOMER_DISPLAY.md`): the owner's ask. A device of its own that faces the guest, alone or showing a till's or kiosk's order live; designs with a size, proportion and orientation, made in a designer of their own; email for the receipt, newsletter, signature and questions, through the event `check.guest_entry`; Ask the customer on the till; `customerdisplay.<root>`; a choice in the Android app 1.5.0. `shared/customerDisplay.js`, `api/src/services/displaySvc.js`, `pos/src/display/`, `admin/src/pages/DisplayDesigner.jsx`.
- **The brand on customer displays** (30 Dec 2026, no migration): the owner's finding. New designs start in Brand & theme's colours and fonts, Use the brand in the designer and on Brand & theme, Other designs; a heading font; the group's own fonts load on the display. `displayFromKit()` (`shared/themeKit.js`), `brandedTemplate()` (`displaySvc.js`), `pos/src/lib/ownFonts.js`.
