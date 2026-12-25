# The live restaurant (3D scene)

Covers: `/live-restaurant`, a venue in 3D, seen from above, with its real menu boards and kitchen screens on the walls and a guest for each counter order. The floor plan is saved for the venue and each device linked to its place (step 1, 25 Dec 2026). It only watches. The design, and what the rest would be, is `docs/RESTAURANT_SCENE.md`.

Key files and mistakes to avoid for this area: read it before changing code here. What shipped and when is in `docs/claude/history/scene.md`, what is left in `docs/claude/outstanding/scene.md`.

## Key files

- `shared/scene/frame.js`: the arithmetic, in the plan's metres and with no 3D library: `frameOf()`, `footprintOf()`, `slotsOf()` (each real screen's corner, sides and the way it looks, by place), `kioskOf()` (a kiosk's size and screen, for the slots and the drawing; two sided: `options.sides` 2, a second place `<id>:back`), `screenMatrix()` (the CSS `matrix3d` that lays a page on a screen), `fitView()` (how far back the camera stands).
- `admin/src/components/scene/three/` (three.js, only in this page's chunk): `world.js` (`makeWorld()`: camera, light, people, tapping, quality levels), `room.js` (`buildRoom()`: floors, walls, things, joined by material), `kinds.js` (one builder a `kind`, `builderOf()`), `person.js`, `materials.js` (surfaces painted into canvases, no picture files).
- `shared/scene/walk.js` (`makeWalk()`: a 0.2 m grid and the way round things), `shared/scene/people.js` (`makeCast()`: staff, cooks, and a guest per counter order), `shared/scene/plan.js` (`checkPlan()`: everything that could stop the page drawing is refused, as a saved plan is drawn in everyone's browser), `shared/scene/places.js` (`placesOf()`: the places that take a device; `placeDevices()`: who is at each, linked first, then by kind and order; `lostPlaces()`: what a new plan unlinks), `shared/scene/plans/sample.js` (the made-up restaurant).
- Tables `scene_plans` (one a venue) and `scene_links` (a place and a `pos_devices` or `screens` row), migration 412.
- `api/src/routes/scene.js`: `/plan` (GET, PUT, DELETE) and `/links` (PUT, only the places named change); `/api/scene/venues/:venueId` (devices, screens, orders without names or dishes), `/screens/:id` (`screenConfig()`, what the screen itself is told), `/kitchen-link` (a live view link with no bumping, and `&watch=1`).
- `admin/src/pages/LiveRestaurant.jsx`, `admin/src/components/scene/Stage.jsx` (the picture's layers, the loop, fingers and taps), `live.jsx` (`Board`, `KitchenScreen`), `Setup.jsx` (`DraftPlan`, `FloorPlan`, `PlaceLinks`, for Store tech at Manage). The menu record is `shared/nav/scene.js`.
- The kitchen side is `&watch=1` in `pos/src/kitchen/Live.jsx` and `framedPreview()` in `api/src/routes/posSite.js` (the kitchen area's).

## Mistakes to avoid

- **Never commit a real restaurant's floor plan without the owner's own yes for that plan.** The repository is public on GitHub, and what is pushed stays seen after it goes private. A venue's plan is saved in the database from the page. In the code are `plans/sample.js`, a made-up one, and `plans/arena.js`, a real one the owner may publish (25 Dec 2026, with its cash machine; that yes is for this plan only). Name it "Arena" and nothing more: no brand, no town, no drawings.
- **Everything in a frame must carry `watch=1`.** `X-Frame-Options: SAMEORIGIN` and `frame-ancestors` look at every page above, so the kitchen screen inside the watched live view is refused inside the office unless its own address carries it. `watch=1` is also what turns bumping off for good, whatever the link allows: never let one through without the other.
- **A real screen is a hole in the canvas, with the page behind it.** Its face is a material with `NoBlending` and opacity 0; with ordinary blending three.js forces it opaque. Anything drawn over the whole canvas afterwards (post-processing, a background pass) fills the holes.
- **A guest is one counter order.** `cast.orders()` is given the whole list each time. An order first seen finished brings nobody, or everyone who has just left would walk in again after a reload.
- **The picture can be seen from any side.** A wall is drawn only while the camera is on its inside (the right of its line as walked on the sheet), so a plan's wall drawn the wrong way round is missing from the first view.
- To see real framing in a browser check, the admin and the kitchen app must be on `*.macaroonie.com` names: run the API with `PUBLIC_SITE_SCHEME=http`, build `pos/`, and map `app.macaroonie.com:80` and `kitchen.macaroonie.com:80` to the harness's ports with Chrome's `--host-resolver-rules`; Vite needs `allowedHosts` for the first.
- **A link is read only while its device is this venue's and in use.** `linksOf()` joins on the venue and `revoked_at`; a till switched off keeps its row and has its place again when it is linked back. A new plan is checked against every row, those too (`lostPlaces()`), or a waiting link would come back on a thing of another kind.
- **Links are saved by place, never as a whole list.** Someone without Screens access isn't told of the menu screens' links, so a whole-list save from them would remove those.
- **Lock the plan's row before changing its links** (`FOR UPDATE`; the plan's save writes its row first), or a plan saved at the same moment leaves links to places it doesn't have.
- **A new field on the plan that the drawing reads goes in `checkPlan()` too**: a wrong value there stops the page for everyone at the venue, not only for who opened the file.
- In a browser check, two taps on one Save within 0.4 s are one: the kit's `Btn` ignores the second (`answersNow()`). Wait after "Saved".
- **The plan's x, y, z are three.js's x, z, y**, and `slotsOf()`, `project()` and `screenMatrix()` speak the plan's.
- **A page is laid at about the size it is seen** (`place()` in `Stage.jsx`): a 1920 px board squeezed by `matrix3d` alone turns grainy, as the browser shrinks a picture of it.
- **A new kind of thing** gets a builder in `kinds.js`, in its own frame (front along +z). What stands on the floor and never moves goes through the tools there, so it is joined with the rest: a mesh of its own is one more thing to draw each frame. Lamps cost on every spot of the picture: only the 3 strongest are lit (`MAX_LIGHTS`).
- In a headless browser three.js needs `--use-gl=angle --use-angle=swiftshader --enable-unsafe-swiftshader`, and draws about 3 frames a second there: after 20 slow ones the picture drops its shadows. To see it whole, hand `requestAnimationFrame` a clock of 33 ms a frame.
