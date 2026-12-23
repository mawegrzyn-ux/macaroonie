# Kiosk analytics: every visit counted, and played back as the guest saw it

- **Every visit in the days counts.** The overview stopped at the latest 20,000 visits, so a busy location over three months was cut short. It now adds up all of them.
- **A visit plays back with the design and the menu as the guest saw them**: the dishes, their prices and photos, and what was sold out, even when the design was changed or deleted or a dish taken off the menu since. The page says what is still as it is now (offers, bags and charges, ways to pay, how option groups are laid out), and when the design or menu changed while the guest was ordering. Older visits play back as before, with their note.
- **The kiosk's screen, under This visit**: its own pixels, the size the kiosk was laid out at and the zoom, for example 1200 x 1920 pixels, laid out as 1201 x 1922, shown at 67%.
- A kiosk design is kept as it was each time it changes (one copy per change), ready for an undo in the Kiosk designer later. Copies are kept at least as long as the visits that used them can be played back.
- Reports: a kiosk visit's Language is the one the guest ordered in (for new visits). It gave the menu's own language for nearly every guest who had changed it.
- A dish renamed during the days shows its newest name in Dishes.
- Fixed: a visit with half an emoji in it could lose the visits sent with it.
- Migration 400 (`kiosk_design_versions`, `kiosk_designs.updated_by`, `kiosk_sessions.design_version_id`, `release_ids`, `copies_changed`).
