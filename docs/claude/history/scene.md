# The live restaurant: what shipped

Completed work in this area, oldest first, as written at the time. Reference only: for how things work now read `docs/claude/areas/scene.md` and the code. The design is `docs/RESTAURANT_SCENE.md`.

New entries: a few lines each (what shipped, the migration number, the date, where the code is). No test tallies.

- **The small prototype** (25 Dec 2026, no migration): the owner's ask (24 Dec 2026), an isometric pixel art restaurant hooked up to Macaroonie, after a 3D one in another of their apps. `/live-restaurant` draws a counter and a kitchen (`shared/scene/`), with the venue's real menu boards and kitchen screens on the walls, and a guest for each counter order from the till to collection. It watches only. `/api/scene` (`api/src/routes/scene.js`), and `&watch=1` in the kitchen's live view. A floor plan can be opened from a file and stays in that browser.
