# The live restaurant: a venue in 3D, with its real screens in it

The owner's ask (24 Dec 2026), after a restaurant built in 3D in another of their apps: an isometric
pixel art restaurant that Macaroonie is really hooked up to. Every till, kiosk, menu screen and kitchen
screen in the picture is one of the venue's devices, the venue's menu is loaded, and the menu
screens show what the real ones show. Then simulate the staff and the customers, and let a person
take over a role or play a customer. Each station has its equipment, and the roles are defined.

**Built (25 Dec 2026): the small prototype**, one counter and one kitchen, watching only, and
**step 1** of section 7: the plan saved in Macaroonie with each device linked to its place. Sections
1 to 4 describe them. Sections 5 to 7 are the design of the rest.

## 1. Two uses, kept apart

- **Watch**: any venue. The picture follows what happens there. Nothing at the venue can change
  from it, whoever is looking.
- **Practice**: a practice venue only. Simulated staff and customers use its devices the way real
  ones do, and a person can take over any of them. Never a venue that trades.

The rule that holds both together: the scene only ever shows what Macaroonie holds. A guest in the
picture is a real check in the venue's kitchen, in Practice too. There is no second set of rules
about how a restaurant works.

## 2. The prototype

`/live-restaurant` in the office, under Store tech in the menu. It needs Store tech at View; the menu screens
need Screens at View as well.

| In the picture | What it is |
|---|---|
| Menu screens and the order number screen | The venue's own boards, drawn by the renderer the screens themselves run (`shared/screenLayout.js`), playlists and hours included |
| Kitchen screens | The kitchen app itself in a frame, on a link that can only watch |
| A guest | One counter order in the kitchen. They come in, stand at a till, get their number, wait, collect when the kitchen finishes it, and leave |
| Cooks | Move round their stations while there is something to cook. They stand for nobody in particular |
| Tills and kiosks | Drawn, with their name and whether they are on. Their own screens are not shown (section 6) |

Tap a screen, on the wall or in the list under the picture, and it opens large and live. Whole
floor, Counter and Kitchen bring the picture closer.

Not shown: table orders and online orders (their guests aren't in the queue), and anybody's name.

## 3. How it is drawn

In 3D since 25 Dec 2026: the owner liked the pixel art and then asked for a look like Baldur's Gate's,
a lit 3D room seen from above at an angle, and chose it from a trial picture.

- **From the same plan.** A plan is in millimetres with heights, so each thing on it is built as a
  solid of that size. The arithmetic is in `shared/scene/frame.js`, with no 3D library, and is tested
  as plain functions. The drawing is three.js, in `admin/src/components/scene/three/`, loaded with this
  page only.
- **Real screens show through it.** The pages (HTML and frames) lie behind the canvas, each placed by a
  CSS `matrix3d` worked out from the camera, and the canvas has a hole at each screen. Whatever stands
  in front of a screen is painted over the hole, from any side.
- **Any side.** Drag sideways or use the buttons. A wall is left out while the camera is behind it.
- **Surfaces are painted in code** (tiles, planks, plaster, steel): no picture or model files.
- **Cost**: about 200 draws and 120,000 triangles a frame with eight people and shadows, at most 30
  times a second, and nothing while nothing moves. A device that can't keep up loses sharpness, then
  shadows. A browser with no 3D says so and keeps the list of screens.

## 4. The plan

A plan is JSON in millimetres: x to the right, y down the sheet, z up (`checkPlan()`,
`shared/scene/plan.js`; the example is `shared/scene/plans/sample.js`).

| Key | Holds |
|---|---|
| `format`, `name` | 1, and the plan's name |
| `view`, `high` | The piece of floor to draw, up to 40 m each way, and the height of the room in metres |
| `accent` | The colour of the counter, caps and aprons |
| `rooms` | Outlines with a floor finish, and zones of another finish in them |
| `walls` | A line, its heights and its finish |
| `items` | Each thing: `id`, `kind` (the builders in `admin/src/components/scene/three/kinds.js`; one without a builder is a plain steel box), where it is (`at`, or `spot` and `size` and `turn`, or `outline`), `z`, and which way it `faces` |
| `spots` | Where people stand: the door, the tills' staff side, the wait, the collection point, the cooks |
| `looks` | The places the page can bring closer |

A venue's plan is saved in `scene_plans`, so everyone who may open the page sees it. Store tech at
Manage opens the file, looks at it and saves it. The repository is public on GitHub, so
a real restaurant's plan goes in it only with the owner's yes for that plan. It holds a made-up sample,
shown until a venue has a plan, and the Arena plan (allowed 25 Dec 2026), which the page offers ready made.

`scene_links` says which device is at which place (`placesOf()`, `shared/scene/places.js`). A place
with no link takes the next device of its kind, so a venue works at once. A device switched off or
moved to another venue leaves its place and has it again if it comes back; a new plan drops only
the links it has no fitting place for.

## 5. Stations, equipment and roles

What the full build defines. A station is a place on the plan with its equipment; a role works one
or more stations. In Practice each role is simulated until a person takes it.

| Role | Stations | Equipment | Screen it uses | Its work, as Macaroonie sees it |
|---|---|---|---|---|
| Till | Counter | Till, card machine, drinks machine | Till | Opens the check, adds dishes, sends, takes payment |
| Fryer cook | Fryers | Fryers, extractor hood, landing bench | Its prep station | Starts and finishes each dish; the cook time is the dish's own prep time |
| Sauce and grill | Sauce table | Sauce table, drawer bench, warmers | Its prep station | Finishes the dishes that go there after frying |
| Fries | Fry bin | Fryer, fry bin, scoop | Its prep station | Finishes sides |
| Pass | Heated shelf | Heated shelf, bags | The pass screen | Checks the order is complete and bumps it, which calls the number |
| Manager | Anywhere | Fridges, waste, the office | The phone app | Temperature logs, sold out dishes, voids and refunds, checklists |
| Customer | Door, till or kiosk, wait, collection | None | Kiosk, or the till's staff | Orders from the live menu, pays, waits, collects, sometimes gives up |

Macaroonie already has the kitchen stations (`kds_stations`), the flow between them, till roles
(`pos_roles`) and rota roles. The plan links to those and defines no roles of its own. Equipment is
the plan's: a fridge can link to its temperature log's unit, and a fryer to the kitchen station it
serves, so a fryer is seen working while that station has something on.

## 6. Taking over a role

- **Till, kiosk and kitchen screens** open as the real app for that practice device, large, beside
  the picture. The simulated person at that station steps away, and what they were doing waits for
  whoever took over. Give it back and they carry on.
- **As a customer** a person walks in, uses the kiosk themselves, or tells the till's simulated
  staff what they want from the live menu.
- **What stops this today**: two tills in one browser share one store (`macaroonie-till` in
  IndexedDB) and one pairing, so a framed till would be the wrong till. Each needs a store named
  after its device, and a signed way to open a practice device in a frame, as the kitchen's live
  view has.

## 7. Building the rest

Each step is useful on its own, and each is a pull request.

1. **The plan in Macaroonie.** *Built 25 Dec 2026, but for the importer (outstanding 779).* A table for a venue's plan and which device is which thing on it,
   a page to open a plan and link the devices, the menu link, and an importer for the 3D app's
   plans. Watching is then finished for a real venue.
2. **More of the venue.** Kiosk and till screens to look at, table and online orders (a guest at
   their table, a driver at the door), equipment that works when its station does, fridges with
   their last temperature.
3. **A practice venue.** A flag on the venue that keeps it out of reports, the forecast, cash,
   stock, loyalty and every email, with the test card machine as its only one. **The riskiest
   step**: it touches every area that adds venues up, and anything it misses puts pretend sales in
   real figures (`docs/claude/outstanding/sim.md` 223 is the same need).
4. **Simulated staff and customers.** The simulator's plan of who comes when and what they order
   (`sim/lib/plan.mjs`), moved to `shared/`, driven at a chosen speed through the practice devices.
5. **Taking over a role, and playing a customer** (section 6).

**Decided for step 1:** plans are kept in Macaroonie's database, and a tenant's staff see the page
with Store tech at View (Manage to change it), until the owner says otherwise. **For the owner before
step 3:** whether an existing test venue
becomes the practice venue or each group gets one of its own.
