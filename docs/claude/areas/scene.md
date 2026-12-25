# The live restaurant (pixel art scene)

Covers: `/live-restaurant`, a venue drawn as isometric pixel art with its real menu boards and kitchen screens on the walls and a guest for each counter order. A prototype that only watches (25 Dec 2026). The design, and what the rest would be, is `docs/RESTAURANT_SCENE.md`.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/scene.md`, what is left in `docs/claude/outstanding/scene.md`.

## Key files

- `shared/scene/iso.js`: the view (`makeView()`, `at()`, `near()`), the pixel canvas with a depth and an owner for each pixel (`makeCanvas()`: `quad`, `level`, `prism`, `shadow`, `edges`), `screenMatrix()` (the CSS matrix that lays a page on a drawn screen).
- `shared/scene/build.js`: `buildScene(plan, { a })` → `{ view, canvas, owners, screens }`; one builder per `kind`; `itemAt()` (what a tap hit); `coverOf()` (the picture's pixels in front of the real screens).
- `shared/scene/walk.js` (`makeWalk()`: a 0.2 m grid and the way round things), `shared/scene/people.js` (`makeCast()`: staff, cooks, and a guest per counter order; `drawPeople()`), `shared/scene/plan.js` (`checkPlan()`), `shared/scene/plans/sample.js` (the made-up restaurant).
- `api/src/routes/scene.js`: `/api/scene/venues/:venueId` (devices, screens, orders without names or dishes), `/screens/:id` (`screenConfig()`, what the screen itself is told), `/kitchen-link` (a live view link with no bumping, and `&watch=1`).
- `admin/src/pages/LiveRestaurant.jsx`, `admin/src/components/scene/Stage.jsx` (the picture's layers, the tap, the zoom), `live.jsx` (`Board`, `KitchenScreen`).
- The kitchen side is `&watch=1` in `pos/src/kitchen/Live.jsx` and `framedPreview()` in `api/src/routes/posSite.js` (the kitchen area's).

## Mistakes to avoid

- **Never commit a real restaurant's floor plan.** The repository is public on GitHub. The page opens a plan's file and keeps it in that browser (`maca_scene_plan_<venue id>`); only `plans/sample.js`, a made-up one, is in the code. Test pictures of a real plan stay out too.
- **Everything in a frame must carry `watch=1`.** `X-Frame-Options: SAMEORIGIN` and `frame-ancestors` look at every page above, so the kitchen screen inside the watched live view is refused inside the office unless its own address carries it. `watch=1` is also what turns bumping off for good, whatever the link allows: never let one through without the other.
- **One real screen never covers another.** `coverOf()` leaves out every shown screen's own pixels. Without that, a menu screen's edge is painted over the live board beside it.
- **A guest is one counter order.** `cast.orders()` is given the whole list each time. An order first seen finished brings nobody, or everyone who has just left would walk in again after a reload.
- **Seen from one corner only**: low x and high y is near. Faces to the west and south are drawn, so a screen that `faces` north or east shows its back.
- To see real framing in a browser check, the admin and the kitchen app must be on `*.macaroonie.com` names: run the API with `PUBLIC_SITE_SCHEME=http`, build `pos/`, and map `app.macaroonie.com:80` and `kitchen.macaroonie.com:80` to the harness's ports with Chrome's `--host-resolver-rules`; Vite needs `allowedHosts` for the first.
