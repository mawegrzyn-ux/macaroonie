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
- **Surfaces are painted in code** (tiles, planks, plaster, steel, each with its own bumps and wear, laid at their true size):
  the only picture and model files are the people's (section 10).
- **Shade where things meet** (28 Dec 2026, `three/lens.js`): everything solid is drawn once more, small, for how far off it is
  and which way it faces, and from that corners, the floor under a table and the gap behind a fryer are darkened. It is laid
  over the picture as a mesh that only makes colours darker and never changes how see-through a spot is, so the holes stay holes.
- **Steam, flames, bubbles, sparks, dust and glow** (`three/air.js`): one draw for all of them, and one more for the light lamps
  throw on what is under them. A builder in `kinds.js` or `cooking.js` says where: `t.steam`, `t.air`, `t.glow`, `t.beam`, `t.pool`.
- **Light that bounces** (30 Dec 2026, the owner's ask; `shared/scene/bounce.js`, `three/light.js`, `three/lightWorker.js`): worked
  out once for a plan, in plain numbers, by a worker beside the page. The room as it is built becomes a grid of cubes of 14 cm, each
  with its colour and the light it gives. From points 40 cm apart 96 lines go out to what they meet; three times over, what meets
  light gives some back. The result is three small 3D textures (red, green, blue: how much, and from where) that every material
  looks up instead of an even light from all round. It is worked out again when the plan, the levels shown or the screens that are
  on change; until then the picture keeps the light it had, and it comes up in 0.7 s the first time. The light of the last 6 rooms is kept.
- **The room in what reflects** (`three/light.js`, `three/shine.js`): a picture all round from the middle of the room, taken when its
  light is there, is what steel and glass give back, met where a line from them would meet the room's sides. Walking about and from
  low down the floor is a mirror too, half as sharp as the picture and as clear as the floor is polished; from steeply above
  (`FLAT`, `STEEP` in `world.js`) and with several levels shown it isn't drawn, as it would hardly show.
- **Glow** (`three/shine.js`): what gives light (lamps and screens, in the layer `GLOW`) is drawn once more, blurred at two sizes and
  added over the picture. It adds light and never changes how see-through a spot is, so real screens stay as they are.
- **Cost**: at most 30 frames a second, 20 while nobody walks, and nothing at all two minutes after the last thing moved.
  Shadows are drawn again only when something that throws one moved. A frame takes about 1.7 times as long as before the
  shade and the people of 28 Dec 2026, and about one and a half times that again with the light, the mirror and the glow of 30 Dec
  (both measured without a graphics card). A device that can't keep up loses the mirror and the glow, then sharpness, then
  the shade, then shadows and steam (`LEVELS` in `world.js`); the last of these costs about what the full picture did before.
  A browser with no 3D says so and keeps the list of screens.

## 4. The plan

A plan is JSON in millimetres: x to the right, y down the sheet, z up (`checkPlan()`,
`shared/scene/plan.js`; the example is `shared/scene/plans/sample.js`).

| Key | Holds |
|---|---|
| `format`, `name` | 2, and the plan's name |
| `view` | The piece of floor to draw, up to 40 m each way, the same for every level |
| `levels` | The levels from the bottom up (section 12): everything below says which it is on |
| `accent` | The colour of the counter, caps and aprons |
| `rooms` | Outlines with a floor finish, and zones of another finish in them |
| `walls` | A line, its heights and its finish |
| `items` | Each thing: `id`, `kind` (the builders in `admin/src/components/scene/three/kinds.js` and `cooking.js`; one without a builder is a plain steel box), where it is (`at`, or `spot` and `size`, or `outline`), `z`, which way it `faces`, and how it leans (`lean`, `tip`; section 13) |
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
4. **Simulated staff and customers.** *Built 26 Dec 2026 (migration 419, `api/src/services/practiceCrew.js`), without the simulator's plan: customers
   come at random at a chosen pace, at the tills and kiosks nobody has switched on (outstanding 783).* The simulator's plan of who comes when and what they order
   (`sim/lib/plan.mjs`), moved to `shared/`, driven at a chosen speed through the practice devices.
5. **Taking over a role, and playing a customer** (section 6). *Built for tills, kiosks and kitchen screens by switching one on (section 8), with customers who line up at a till you have (26 Dec 2026, migration 421,
   `shared/scene/asking.js`); telling a till's simulated staff what you want is not.*

**Since then:** switching devices on in the picture is scoped in section 8, and recommends a practice
*group* in place of step 3's practice venue; the store designer is section 9.

**Decided for step 1:** plans are kept in Macaroonie's database, and a tenant's staff see the page
with Store tech at View (Manage to change it), until the owner says otherwise. **For the owner before
step 3:** whether an existing test venue
becomes the practice venue or each group gets one of its own.

## 8. Switching devices on in the picture

The owner's ask (25 Dec 2026): pick a device in the picture, say what it is, have it load its screen
with a code as a real one does, and type that code into the office to link it.

**Built 25 Dec 2026** (migration 414), for tills, kiosks and kitchen screens, in a practice group: the owner's
"Go live, then devices". A venue is copied into a practice group from the Platform page (26 Dec 2026,
`api/src/services/practiceCopy.js`), its devices too. Its menu screens with their boards, playlists and walls came on 29 Dec 2026. One thing differs from the scope below: the code is typed in beside the device, in the picture, as
leaving the page for Store tech would switch the device off.

**Since 28 Dec 2026 a place that has its device needs none of steps 1 to 3**: tapped, it opens as that
device, with no button and no code (the owner: "i need to click switch it on here in practise location? I
am already mapping tills and other device to devices on the plan"). The steps below are for a place with
no device yet.

**How it goes for the person**

1. Tap a till, kiosk or kitchen screen that is not set up, then **Set one up here**. A two sided kiosk is
   switched on side by side, as two kiosks.
2. It opens large beside the picture and starts as the real app does: its code, waiting.
3. The code is typed in where a real device's is (Store tech, or the installer), with its name and
   settings. Nothing about linking is new or pretend.
4. The device starts, takes the place it was switched on at by itself (`scene_links`), and its own
   screen shows in the picture. Tapped again it can be used: section 6.
5. Switched off here, it is as a real device unplugged. It starts linked the next time.

**What is new**

- **A seat for each device in one browser.** The till app keeps its pairing, checks and unsent events in
  one store an address (`macaroonie-till`, `pos/src/lib/idb.js`, and `localStorage` in `store.js`,
  `taps.js`, `journey.js`, `numbers.js`, `appHost.js`). Opened with a seat, every one of those is kept
  under the seat's name. This is the till and kiosk areas' work and goes first, on its own.
- **A signed way to frame it.** `framedPreview()` lets previews and watching be framed. A seat needs a
  short-lived token from the office for that venue and place, or any page could frame a real till.
- **Menu screens** the same way, on the player (`screen/`), which has a code and a store of its own.

**The one danger: these are real devices.** A till switched on in the picture can sell, and its sales
count. So it is only offered where that does no harm. Two ways:

- *A practice venue* in the real group (section 7, step 3): every area that adds venues up must leave it
  out, and what one misses puts pretend sales in real figures.
- *A practice group* (recommended): a group of its own, with a copy of the real one's menus, devices'
  settings and floor plan. Groups are already kept apart in every table and checked on every change by
  the cross-tenant sweep, so nothing it sells can reach the real figures. New: a mark on the group set by
  a platform admin (`docs/claude/outstanding/sim.md` 223) that stops its emails, notices and real card
  payments, and copying the menus and plan across, again when they change.

The API offers the device that stands at a place only for practice, whatever the page shows.

**At a live venue since 28 Dec 2026** (migration 429; the owner: "i wouldnt mind ability to switch on a
device in that links to live store in virtual worlds"). The danger is answered another way there: what
opens is a device of its own, never one of the restaurant's. It takes Manage on Store tech and its code,
nothing opens by itself, it says **Real till** while it is open, it starts with no card machine or receipt
printer, and it has its own name in the figures (`docs/claude/areas/scene.md`).

**Menu screens since 29 Dec 2026** (the owner: "right now there is no way to do it without actually setting
up one in a browser using links") are not switched on but set up: the picture already draws a board without
the player, so what was missing was only a screen with no device. A free place is tapped, what it shows is
picked, and it is one of the venue's menu screens, waiting for a TV. Nothing it does can sell or bump, so it
is the same at a live venue and a practice copy (`ScreenHere.jsx`, outstanding 809).

**The venue's own screens, the same day** (the owner: "i need to link these to menu screens with actual menu
screens set up in config"). A tapped place, empty or not, takes one of the venue's menu screens or a whole
wall; the one that hung there changes places with it. The rest are saved where they are seen, or filling the
free places by itself would move them (`hang()`). A practice copy has the real venue's screens at the real places.

**In steps**, each a pull request: (a) the practice group's mark, what it stops, and copying a group's
menus and floor plan into it; (b) a seat for each device in the till, kitchen and kiosk apps; (c)
switching on in the picture, the token, and the place linked by itself; (d) menu screens. Simulated staff
and customers (section 7, step 4) then use the same seats.

## 9. The store designer

**First version built 26 Dec 2026** (migration 417): `/live-restaurant/designer`. Rooms, walls, doors and levels came on 28 Dec (section 12); what is left of the second version, and Later, are outstanding 781.

The designer makes and changes a floor plan on the page, for Store tech at Manage. It edits the same plan (section 4) and saves through the
same route, so everything that reads plans stays as it is.

**The screen.** The floor from straight above on a grid, the 3D room to build in (section 13), or both. A list of things to add on the left, what is chosen on the right.

**First version: the things in the room**

- Start from the venue's saved plan, a ready made one, or an empty room of a typed size.
- Add from a list grouped as people speak (now with pictures and a search: section 15): Counter and tills, Kiosks, Screens, Kitchen, Fridges, Seating,
  Doors and signs. Each comes at its usual size.
- Drag to move (it sticks to walls, neighbours and a 5 cm grid), turn by 15 degrees or a typed angle, lean and tip (section 13),
  type a size, name it, copy it, remove it. Undo and redo.
- What a thing offers: a till's stand (low or tall), a kiosk's sides (one or two), how many menu screens
  in the row, which way a screen looks.
- It says what is wrong as it goes: outside the room, on top of something else, a till nobody can stand at.
- Save, or leave without: nothing changes for others until Save. Devices keep their places.

**Second version: the room itself**

- *Built 28 Dec 2026 (section 12), but for zones:* rooms by their corners, floors and zones; walls with height and finish; doors and windows (new kinds).
- Where people stand: the door, the wait, the collection point, each cook's round, and the named views.
- A drawing or photo laid under the grid and scaled by one known length, to trace over.

**Later**: the till's table plan (`/pos/floor`) drawn from the same tables, and reading a
drawing with Pepper.

**Kept in mind**: the last ten plans that were replaced are kept, to go back to. A plan has at most 400 things. On a tablet a finger must do everything a mouse does.

## 10. The people

The owner, 27 Dec 2026: "can we improve quality of characters and animations, and a bit of collision logic?" How they move was
built that day. The owner, 28 Dec 2026: "can make people more realistic more, my goal is SiMs level quality": the drawn figures
made way for modelled ones.

- **Who they are** (`admin/src/components/scene/people/`): 12 guests and 4 staff, women and men of several ages and
  backgrounds, each with a face, hair, clothes and a height of their own. They are nobody: each is mixed from MakeHuman's
  shapes, which are free for any use (CC0). `make/make.py` makes them on a developer's computer and writes `people.bin`
  (3.6 MB), three pictures (0.9 MB) and `layers.json`; `make/README.md` says where the shapes come from and how to run it.
- **How they are told apart** (`lookOf()` in `shared/scene/people.js`, `three/body.js`): `woman` and `figure` pick the shape and
  one of the colours that person's hair may have; top, legs and shoes are dyed. Always the same for the same order. One mesh
  a person, 11,000 to 17,000 triangles, one draw: every picture is a layer of one texture.
- **What only some wear** (the owner, 28 Dec 2026: "bring back the glasses, beards, coats and backpacks"): each shape holds a pair of
  glasses, a long coat and a backpack made to fit that person, and the men a beard. About one in five has glasses, a coat or a
  bag, two men in five a beard; nobody has a bag over a coat. Staff can have glasses and a beard. The page draws only the faces of what
  someone wears (`groups` in `people.bin`, `wearing()` in `body.js`), and leaves out what a coat hides so it can't come through.
- **Fetched only when there is somebody to draw** (`people/folk.js`): the room is there first, the store designer never asks,
  and if they can't be fetched the page works without them.
- **How they move** (`three/person.js`): 27 bones, with eyelids that blink, lips that move while ordering and fingers that close round what is held. Hands and feet are given places and the limbs bend to reach them, so a foot on the
  floor stays put while the body passes over it. `doing` says what: ordering, tapping a kiosk, paying, taking the food, on
  the phone, looking round, at the till. Each pose is eased into. What cooks do with their hands is section 32.
- **Not into each other** (`shared/scene/crowd.js`): everyone has their own pace, starts and stops gently, keeps right of who
  comes towards them, slows down behind who walks ahead and stands at least 0.46 m from the next. Guests wait in line at a
  till, a kiosk and the collection point, and come through the door one at a time. Cooks never take the same station.
- Someone who gets nowhere looks for another way after 1.2 seconds and slips past after 4, so an order's guest is never stuck.
- With nobody walking the picture goes on at about 20 frames a second for two minutes, for those who stand and breathe, then
  rests. Not on a device that was slow.

## 11. Moving the view

The owner, 27 Dec 2026: "can you give more freedom to camera pls, need zoom, fly rotate, etc." Built the same day.

- `shared/scene/camera.js` (`makeCamera()`) is where the picture is seen from: **from above**, round a spot on the floor (turn,
  tilt from 7 to 88 degrees, up to 16 times closer, slid along), and **inside**, from the height of eyes with a wider lens,
  walking or flying at 0.25 to 14 m. It glides from one to the other. The view never leaves the floor behind.
- Closer keeps what is pointed at where it is, and what is held goes with the finger.
- `View.jsx` is the hand: fingers, mouse, wheel, keys, the buttons and the stick. The wheel scrolls the page until the picture
  is clicked, and on a touch page one finger up and down is still the page's.
- Full screen takes the picture with its card, not the page. Where a browser has none (an iPhone) it fills the window.
- **Walls and things stop you on foot** (31 Dec 2026, the owner's ask): `shared/scene/solid.js` (`makeSolid()`), the solids the people
  walk round too (`solidsAt()`). You slide along what you walk into, come in by the doors, and climb stairs from their foot, not
  through their side; a floor upstairs isn't walked off. With the eyes lifted above 1.8 m you pass over what is lower than
  they are (one tap of Up goes over a counter), and Down doesn't put you into one. What starts higher than 1.2 m is walked under. A double tap goes to that spot, or the
  nearest free one. Whoever is in something already (a thing was put where they stand) walks out of it freely. You still walk through people.
- **Straight up and down** (the owner, 29 Dec 2026: "i need simple camera vertically up or down"): the Up and Down buttons, held to keep
  going, and E and Q, from above and inside (`lift()`, `want.high`). It looks the same way all the while, and stops while the floor is
  still in the picture, or just over it. Inside, the double arrows look up and down.

- **All walls** (30 Dec 2026, the owner's ask): a switch on both 3D pictures, kept in the browser. Every wall whole from above too (`showWalls()` in `three/world.js`), and what a wall hides isn't found by a tap (`walled()`, `covered()`).

## 12. Rooms of any shape, and levels

The owner, 28 Dec 2026: "modify the builder to allow unusual floor plan shapes, and multiple levels (introduce
lifts and stairs, escalators)".

**The plan, format 2.** One list each of rooms, walls and things as before, and each says its `level`. Format 1 is gone:
migration 430 turned the saved plans over.

| Key | Holds |
|---|---|
| `levels` | `{ id, name, up, high }`: how far its floor is over the ground floor's, and how high its rooms are, in millimetres. Kept from the bottom up |
| `rooms`, `walls`, `items`, `looks` | Each with `level`; rooms and walls have an `id`. A thing's `z` is from its own level's floor |
| `spots` | Each point is `[x, y, level]` |

- **A wall is a line of two points with its own finish**, and stays apart from the room: one side of a room may hold several,
  side by side or one over another. So a part of a wall is a wall of its own and can name its own finish, as a room and a
  zone name a floor. A wall that lies on a side of a room goes with that side when its corners move, and so does what
  hangs on it (`shared/scene/rooms.js`).
- **Rounded and bowed walls** are short straight pieces, made once from a radius or a bow.
- **Doors, doorways, hatches and windows are things on a wall.** Where one is, the wall has a hole (`wallPieces()`, `floor.js`): the
  drawing and the walking read the same pieces.
- **An opening in a floor** is a thing too (`void`). It has a rail round it, and nobody walks over it.
- **Levels are kept by how high they are.** Changing their order stacks them again, a floor's thickness (300 mm) between
  them, with the ground floor's place staying at 0.

**Ways between levels** (`shared/scene/ways.js`) are things of kind `stairs`, `escalator` and `lift` with `joins`, the levels they
serve from the bottom up; `level` is the lowest. Placed once, each is on every level it serves and makes its own opening in
the floors it goes through. Its size on the floor is worked out from how far it climbs:

| | Usual size | Can't work, or worth a look |
|---|---|---|
| Stairs: straight, with a landing, L, U, spiral | 120 cm wide, steps 28 cm deep and about 17 cm high | Steps over 22 cm high or under 22 cm deep, narrower than 80 cm, more than 18 steps without a landing |
| Escalator: up, down, or a pair | 30 degrees, a 80 cm step, 2.2 m of flat at each end, half a metre a second | Climbs over 13 m, or doesn't fit in the room |
| Lift | A cabin of 110 by 140 cm, a door of 90 cm, a metre a second | A cabin under 90 by 110 cm, a level lower than its 2.3 m |

For each it says when nobody can step on or off, or when it comes out where there is no floor.

**People** walk on one level at a time, on a grid of its own. To somewhere on another level they take the way that gets them
there soonest (`route()`, `walk.js`), some of them the lift where they could climb. `rides.js` moves whoever is on one: on
stairs they keep right and behind who is ahead; on an escalator they stand; the lift comes when it is called, opens, lets
people out, then in, and goes. Where nothing joins two levels a person is simply there: an order's guest is never lost.

**The picture.** Each level is a room of its own (`buildRoom()`), and `world.js` puts them together: one level alone; all of them,
lifted apart so that each can be seen; or, walking inside, all where they really are, where stairs and escalators carry you and
a level's button takes you there. The page of a real screen on a level that isn't shown is hidden. A lift or an escalator moves
only while the picture is being drawn for another reason, so nothing is drawn when nobody moves.

**The designer** changes one level at a time, the one below drawn faint. It works on the things or on the rooms: a room starts
from a shape (rectangle, L, T, U, wedge, many sided, round) or is drawn corner by corner, and its corners are dragged, or a
side's length and angle typed. Rooms that share a corner move together.

**Decided without asking** (say so to change it): a new level starts as a copy of the rooms next to it, with nothing in them;
the picture opens on the level with the door; a plan's file from before (format 1) can't be opened any more.

## 13. Building in the 3D room

The owner, 28 Dec 2026: "can you make the designer look like the simulation, in addition to the simple plan." Built the same
day (no migration), as step 1 of `docs/SCENE_ASSETS.md`.

- **Plan, 3D or Both**, at the top of the designer, kept by each browser; 3D the first time. Plan is the sheet alone. 3D is the
  live restaurant's own picture over the page's middle, with its camera, walking inside and levels. Both is the sheet with the
  small 3D room beside it, as before. Rooms and walls are changed on the sheet, so **Rooms** brings it back.
- **What is picked is drawn apart** from the room, which is otherwise one joined shape a material (`loose` in `three/house.js`).
  Moving, turning, resizing or recolouring it builds that one thing at most; the room is built again when another is picked.
  Doors and windows are held a hand's width before their wall while dragged, and their hole follows when they are let go.
  Stairs, lifts and openings shape the floors, so only their outline moves until then.
- **Where a thing goes** is `moveTo()`'s, as on the sheet: the finger is followed on a flat plane as high as where the thing was
  taken, and one that hangs is followed along the wall that is seen under the finger.
- **The marks** (outline, handle, lines it sticks to, half metre squares, what is in the way in red) are an SVG over the canvas,
  drawn with each picture. The handle keeps 58 pixels from the thing's middle, so a small thing can be taken without it.
- **The staff** stand still where they would work, worked out once the hand rests. Nothing is drawn while nothing changes.

**Every way round** (the owner, 29 Dec 2026: "items i can rotate them in one axis only, i need all of them"). Besides the way it looks a
thing has `lean` (its top to its front, below 0 to its back) and `tip` (to its right as someone in front of it sees it), in degrees.

- Tipped first, then leant, then turned: a menu screen tipped by 90 is on end, and one leant by 15 looks down at the queue.
- It turns about its middle. What stands or lies keeps its lowest point where it was, what hangs from the ceiling its highest, and what
  is on a wall its middle and its back against the wall.
- `leanOf()` (`shared/scene/frame.js`) is the one place that says how it lies. The floor it covers, what is in people's way, what is on top of
  what, the real screens on it and the drawing all follow from it.
- In 3D a green handle over it leans it and an orange one beside it tips it, in steps of 5 degrees: the angle whose place in the picture is
  nearest the finger (`pulledTo()`, `hand.js`). The panel takes a typed angle.
- Doors, stairs, escalators, lifts and openings stand straight, as they shape the walls and floors round them.

## 14. Tiles, panels and paint

"Start tiles and panels", the owner, 28 Dec 2026: step 2 of `docs/SCENE_ASSETS.md`, no migration and no files.

- **A finish is a name or numbers.** The names saved plans use (`stone`, `cream`...) are drawn as before. Numbers are one of six
  sorts: tiles (six patterns), bricks, boards, slats, sheets, paint, with sizes in millimetres. `shared/scene/finishes.js` holds
  what each may be; `checkPlan()` refuses the rest.
- **One repeat is always whole tiles** (`repeatOf()`), about 1.5 m, so the size is true and the joints meet. A floor starts at its
  room's first corner, turned by `turn` degrees.
- **Part of a wall:** `band: { from, up, finish, trim }`, one a wall, by height from its level's floor. Along a wall, it is split
  in two. `foot` is its skirting. `layersOf()` gives the pieces, round doors and windows too.
- **The group's colours** are saved as `brand:primary` and the like, never as the number, so a new brand colours the restaurant.
  `GET /api/scene/venues/:id` sends them.
- **At most 16 different ones a plan**: each is three pictures on the graphics card.
- **Slats are painted, not built**: real ones shimmer from above.
- **Tapping a wall or floor in 3D** opens the same panel as Rooms does on the plan. Its shape is still changed on the plan.

## 15. The list with pictures, colours, and things from files

The owner, 28 Dec 2026, of the samples page's mock-up: "i like the look of this designer", then "Build the picture list".
Step 3 of `docs/SCENE_ASSETS.md`, no migration.

- **The list** is pictures, by group, with a search over each thing's name and other words for it (`findThings()`), and
  **Used here**. The pictures are drawn by the app's own code into one sheet of about 160 KB (`things/make/pictures.mjs`).
- **Colours by part:** a thing says which of its parts can change (`parts` in `things.js`); the plan keeps
  `options.look: { seat: 'brand:primary' }`. A part from a file is dyed: its picture's light and dark stay, in the new colour.
- **Things from files:** ten free models (chairs, stools, plants, a lamp), 53 to 215 KB each, cut down by `things/make/make.mjs` and
  listed with their licence in `things/register.json`. Only what the plan has is fetched, once a page. A box stands in until it is here.
- **One material a model and part**, joined like everything else, not one stack of pictures for all (`SCENE_ASSETS.md` 6.2): forty chairs are still one or two shapes to draw.
- **New in code:** a booth, a combi oven and a coffee machine, at any size.
- A lamp hangs from its level's ceiling. A thing from a file changes size by a fifth at most.

## 16. Tables with their seats, benches, lamps and the bar

Step 4 of `docs/SCENE_ASSETS.md` (28 Dec 2026, no migration, no new files to fetch).

- **A table comes with its seats** as one thing: `options: { seats: 4, chair: 'paddedChair' }`. Its size is the table's; how many fit follows
  from it, about 58 cm each. A long table fills its long sides, then its ends; a round one goes round; a window bar has them in front.
  Tables of 95 cm and higher take high stools. Seats have colours of their own (`options.look['chair-seat']`).
- **What it covers is both**, one rectangle: `footprintOf()`. A small thing stands on the table alone. The plan draws each seat.
- **Benches at any length** (a booth, one with its table, a corner, along a wall), a sofa, two chairs, a child's chair, tables low, high, shared
  and for outdoors, all in code.
- **Lamps**: shades on cables, a row, spots, ceiling lights, a wall and a table lamp, a string of bulbs. Each glows; the three strongest light the
  room, as before. They go along when their ceiling is raised or lowered.
- **The bar and coffee corner**: counter, back bar, taps, sink, wine, glasses, grinder, blender and the rest.
- A thing can be made of others (`t.put()` in `kinds.js`): a booth with its table is two booths and a table.

## 17. Real materials, ceilings, own pictures and the logo

Step 5 of `docs/SCENE_ASSETS.md` (29 Dec 2026, no migration).

- **Twelve surfaces from free pictures** (`STUFFS` in `shared/scene/stuffs.js`): oak, walnut, two marbles, two terrazzos, concrete, carpet, leather
  plain and quilted, linen, velvet. Made by `things/make/surfaces.mjs`, fetched only when a plan has one. Those that are dyed have their own
  colour taken out, so the colour picked shows as itself.
- **On floors and walls** `{ sort: 'stuff', of: 'terrazzo' }`; wood is cut into boards, slats or a herringbone from its picture
  (`{ sort: 'boards', of: 'oak' }`). **On things** a part is `{ of: 'leather', colour }`: `stuffsFor()` says which suit it. Things from files keep
  their own picture and take colours alone.
- **A group's own pictures**: a framed one (`picture`), a wall's finish that repeats or fills it, and its logo (`brand:logo`, whatever it is then).
  The plan keeps the address of a file in Media. The route refuses any other: a plan is drawn in everyone's browser.
- **Ceilings**: plaster, square panels, wood slats, or open with ducts, a room each, on top of its walls. Only who is inside sees them; an
  opening in the floor over it is left out.

## 18. The full kitchen

Step 6 of `docs/SCENE_ASSETS.md` (29 Dec 2026, no migration, no files to fetch).

- **50 more things, all drawn in code**, at ordinary makes' sizes and with no maker's badge: grills, ovens, boilers and what keeps food warm in
  `three/hot.js`; preparing, cold, stores and washing in `three/back.js`.
- **Groups**: Cooking and Keeping warm are two again, Fridges and stores has the racks, shelves and lockers, and the drinks machines are with the bar.
  Groups are only the list's: a plan names kinds, so nothing saved changes.
- **A pizza oven has `options.decks`**, 1 to 3 (the list offers 1 and 2), changed on the floor as a hob's burners are.
- **A teppan table takes seats** at its front, as a window bar does.
- **Cooks work at the new ones** (`COOKING` in `edit.js`, `WORK` in `people.js`), and small things stand on a counter fridge and a butcher's block (`COUNTERS`).

## 19. Doors, toilets, signs, safety, outdoors, and a style in one tap

Step 7, the last, of `docs/SCENE_ASSETS.md` (29 Dec 2026, no migration, no files to fetch), with two asks of the owner's on
section 18: "You can't walk into the cold room", "No cook stands at the teppan table, or at things that sit on a counter".

- **49 more things in code**: doors, shop front, awning and air (`three/doors.js`), toilets (`three/washroom.js`), signs, plants, dividers, safety and
  outdoors (`three/decor.js`). Three new groups: Toilets, Safety, Outdoor (where the picnic table, parasol and patio heater went).
- **Doors people walk through** are in `PASSES` (`floor.js`), and any of them may be the way in from the street (not a strip curtain). A shop front only cuts its wall.
- **Words on signs**: `options.words`, 24 letters at most, painted by `mats.words()` plain, in chalk or in neon.
- **A style** (`styles.js`): eight sets of a floor, walls, a band, a ceiling, the seats that come with tables, and colours by part. `dress()` puts one on some
  rooms; `guestRooms()` leaves kitchens and toilets out. It is an ordinary change to the plan: nothing of the style's name is kept. Its strong
  colour may be `brand:primary`, which then changes with the brand.
- **A cold room is five walls to people**: `solidsOf()` (`frame.js`) gives what of a thing is in the way, so there is a way in and things stand in it. From
  above its walls are cut at 1.1 m, as walls between rooms are; its upper walls and roof are `roofs`, seen only from inside. One under 1.4 by 1.1 m is a box.
- **Where a cook stands** is `cookAt()` (`people.js`): before a thing, behind a teppan table, in the middle of a cold room. A teppan table with no
  room behind it gets nobody. A cold room comes last in a cook's round and is never the only place in one, or they would wait in it.

## 20. A finish from a photo

29 Dec 2026, no migration. The owner's ask: "i would like to do wall tiles or panel based on photo i took".

- **Marked, then two results** (`designer/photo.jsx`): four corners round a measured piece, one size typed, then the photo itself or Pepper's match.
- **The photo itself** (`shared/scene/photo.js`, pure, run in the browser): `shapeOf()` tells how wide the piece is by its height from the way its sides run
  together, with an ordinary phone's lens when it was taken straight on; `flatten()` lays it flat; `evenLight()` takes out light that falls off to one side, by what
  opposite edges should have in common; then `met()` brings the edges of whole tiles together over 5%, or `faded()` lays a surface's end over its start (16% of it goes).
  It becomes an ordinary `picture` finish: 1024 points on its long side, in Media only once it is taken.
- **Pepper's match** (`POST /api/ai/scene/finish`, `services/sceneReadAi.js`): the model gets the flat piece, its size and its colours by letter. It says what it is, how many lie
  along and up, and which colour is which. `finishFrom()` (`shared/scene/match.js`) makes a finish of it: a size is what was measured divided by the count,
  taken as a size tiles are sold in when within 7%, and a colour is the photo's. Whatever is said, only what `isFinish()` lets through comes back, or null.
- A `picture` lies on floors too, from 2 cm wide, with a `shine` and a `relief` (what is light in it stands out a little).

## 21. A thing from pictures and a maker's PDF

29 Dec 2026, migration 437, from one photo; 30 Dec 2026, no migration, from several pictures and a PDF, with Pepper checking its own work. The owner's asks: "could pepper generate
assets based on images", then "extend pepper functionality to be able to generate 3d assets from pdfs or images the way you do it".

- **What it is** (`shared/scene/made.js`): a thing of kind `made`, whose `options.made` is data and never code: its size, up to 8 parts (a name, a material of
  `MADE_OF`, a colour) and up to 80 shapes in millimetres, x to the right, y up from its foot, z to the front. Ten kinds of shape: box, round, ball, turned (a lathe), cut
  (a flat board to an outline), pipe, and since 30 Dec frame (four bars round an opening), tray (open at the top, or to the front when turned), bent (a folded or curved sheet) and label (a few plain
  letters, lit if its part is). `mirror` adds the mirror image, `copies` and `step` a row, `rows` and `apart` rows of that. `isMade()` is what the plan, the routes and the group's list all check. A frame
  and a tray are drawn, measured and counted as their boards, so the limits (400 solids, 60,000 triangles) hold as before.
- **What goes in** (`designer/thingFrom.jsx`): photos and PDFs, opened in the browser by `drawingFile.js`; up to 6 pictures and pages are sent, a page with its own words as text.
- **Looking through** (`POST /api/ai/scene/thing/look`, `lookThrough()`): up to 12 pictures or pages; what is shown there, which pages show each, and the sizes that are written, never judged. The person
  picks one when there are several. A size typed wins over one read.
- **How it is built** (`POST /api/ai/scene/thing`, `buildThing()`): the model gets the pictures, what the thing is called, where it stands and the
  sizes, and answers in shapes. `madeFrom()` drops what can't be drawn, then stretches the rest to exactly the sizes known, foot at 0. Nothing the model says is used as it is.
- **It checks its own work** (`improve()` in `shared/scene/making.js`, driven by the page): the browser draws a sheet of four views (`sheetOf()` in `three/portrait.js`), three of them flat with
  numbered millimetre lines; the model holds it against the pictures and answers what is wrong and what changes, by shape number (`amended()`). Two rounds, fewer when nothing is worth putting right.
  Shown the newest beside the best one before, it says which is better, and what changes is changed on that one; one last question chooses between the last two. So the best is kept, not the last.
  A change made in the same answer as "done" is still held against the one before. The page shows the newest, and Stop keeps what is shown.
- **A change in words**: what it built, the sheet of it and the words go with the pictures, then one round of checking that is told what was asked for, so as not to undo it.
- **What it costs** (worked out on 30 Dec 2026 from the maker's prices of 4 and 20 dollars a million tokens in and out, 0.20 read from the cache; not measured): looking through a PDF 5 to 15 cents;
  building about 30; each look with what it changes about 15; the last choice about 7. One thing is some 45 to 80 US cents with up to four questions, a change in words 25 to 40. Before, one photo was one question of about 30.
- **The closest in the list** comes with every answer: a key, held to `sizes.js` and the thing's own parts, in the size and colours of the pictures.
- **Drawn** by `three/made.js` in the materials the other things use, at any size and in any lean; seen before it is kept in `makePortrait()` (`three/portrait.js`), the room's own light.
- **The group's own list** (`shared/scene/own.js`, table `scene_things`, `routes/sceneThings.js`): 100 at most, for every venue. A plan holds its own copy, so a list can change without
  changing a plan. Class `shared`: somebody limited to certain venues picks from it and doesn't change it; what they build goes on their plan alone.
- **Tried** on 30 Dec with two stand-ins for the model who saw only the instructions and made-up material, not on the real one. A coffee cart in three pictures with only its width known: right at the first go, the depth
  judged within 1% and the height 3% too low for that width. A spec sheet of a heated display with a curved front: right in place at the first go, its glass, red and light put right at the second. Of a page with three products all three
  were found with their sizes, and the packed size was left alone. What the two missed in the instructions was put in after.

## 22. A floor plan from a drawing

29 Dec 2026, migration 438. The owner's ask: "can pepper generate location design based drawings (images of plans or cad drawings)".

- **What goes in** (`designer/drawingFile.js`): a photo, a picture, a page of a PDF (`pdfjs-dist`, fetched only when one is opened) or an ASCII DXF
  (`shared/scene/dxf.js`: lines, bows, rounds, blocks in blocks, words, sizes; layers can be left out). A DWG is closed: it says to save a DXF or a PDF.
- **How large it is** comes from the person: a line on it and its length. A DXF knows by itself. A photo taken at a slant is laid flat by its four corners, and as that doesn't
  say how deep things are it asks for a second length the other way (`scaleOf()`).
- **Tracing**: the drawing lies under a level of the plan at its real size, multiplied over it, and can be moved, hidden and taken away. It is kept for each level in `scene_drawings`
  (`routes/sceneDrawings.js`), saved with the plan by Save changes, and read only by who sets up that venue's floor.
- **Pepper's draft** (`POST /api/ai/scene/plan`, `readDrawing()`): the model gets the drawing twice, once with numbered lines over it, and answers in points of the picture: rooms by
  their corners, what is in the walls, and things by the names of the designer's own list. It never gives millimetres but the width written on the drawing, which is
  only held against what the person measured.
- **Its numbers are put right** (`shared/scene/drawing.js`): `draftFrom()` drops what can't be, `onto()` makes nearly straight sides straight, makes the two faces of a wall
  one line, and lays every line on the ink nearest to it (inside faces for outer walls, the middle for a wall between two rooms), `planFrom()` builds the plan with the designer's own rules. What
  finds no place is said by name.
- **Again**: what it read, drawn in colour over the drawing, and the words of what should be different go with the same two pictures.
- **Tried** on a made-up restaurant of 14.2 by 9.6 m drawn as a DXF, read by two stand-ins who saw only the picture and the instructions: all six rooms and 22 things each,
  9 and 8 doors and windows. The first one's building came out 14.205 by 9.598 m.

## 23. A group's own 3D models

29 Dec 2026, migration 439. The owner's ask: "can i upload models to macaroonie?".

- **What is taken**: a GLB file of up to 100 MB (or a glTF that holds everything itself), as makers of furniture and equipment and most 3D programs give them. Shapes packed with
  Draco or meshopt are opened. Nothing the file points to elsewhere is fetched. What isn't taken says what to do instead.
- **Made small in the browser** (`designer/glb.js`, loaded only by that window): every piece in one space, pieces drawn alike joined, points that are the same made one, then
  meshoptimizer's simplifier brings it to 16,000 triangles or so (a chair of the list has 1000, a plant 5000). Pictures become 1024 points at most, 12 looks keep
  pictures of their own and the smaller ones take the colour theirs come to. A plant of 176,000 triangles came to 16,000, 530 KB as kept from 8.8 MB; a chair of 8,900 kept them all, 250 KB from 2.6 MB.
- **The right way up** is asked for, as a file only half says it: Turn it and Stand it up are quarter turns written into the model (`stood()`), so its front is a plan's front ever after.
- **Its size** is the file's when that is likely for a thing in a restaurant (2 cm to 8 m); otherwise it is typed. A size typed takes the others along until told not to.
- **What is kept** (`shared/scene/model.js`): our own bytes, a head in JSON and then points, directions and pictures, as the list's own things are files. `openModel()` reads them piece by
  piece and gives null for anything it doesn't know. The API (`keepModel()`) reads what was sent, draws its pictures again and writes it anew, 4 MB at most.
- **Where**: a row of `scene_models`, not Media, whose files open for whoever has the address. A model bought or fetched may often be used and not passed on, so whoever
  adds one says they have the right, and that is kept with it (`licence_by`).
- **On a plan** it is a thing of kind `model`: `options.model` is its id, its triangles and what it stands on. A plan and the list may name only one the group has; a
  plan has 30 different ones at most and shares the limit on detail with what was built from photos. A practice copy gets its own files with its own ids.

## 24. A food lift

30 Dec 2026, no migration. The owner's ask: "can you generate a food lift item for plans, user can specify how many floors it spans, also at what height are opening".

- **One thing on many levels** (kind `foodLift`, `shared/scene/ways.js`): `joins` names the levels it opens on, from one to every one, and it goes through those between them with a closed shaft.
  Its hole in each floor, its size and its height follow, as for a lift (12).
- **How high it opens** is a number a level: `options.sills`, in millimetres over that level's floor, 900 when nothing is said (`sillOf()`). 0 is for trolleys. The height of a level that isn't ticked is kept.
- **Its cabin** is `options.wide`, `deep` and `high`; the shaft is 200 mm wider and 150 mm deeper. When it changes, its back stays against the wall, where stairs and lifts keep their front.
- **Nobody rides it**: it is no way (`isWay()`), so it doesn't make a level one that people can get to. What is only about being on several levels asks `spans()`.
- **Said when it can't work**: an opening over the ceiling, one that starts over 1.4 m up, no floor or no room to stand in front of it on a level it opens on.
- **Drawn** as brushed steel in two colours of the person's choice, with a shelf and buttons, open with dishes in it at its lowest floor and shut on the others.

## 25. Several things at once, and groups

30 Dec 2026, no migration. The owner's ask: "i need multiselect and grouping option".

- **What is picked is a list of ids**, in the store designer's page and in both views. One picked has its own settings; two or more have what is done to all: move, turn, copy, remove, group.
- **Picking several**: the button Pick several (or Pick more on what is picked), then each tap adds one or takes it out; on the plan a drag draws a box, by finger or mouse, and two fingers move
  the sheet. Shift, Ctrl or Cmd does the same for one tap or one box. A box takes what has its middle in it, and leaves out doors, windows, stairs, lifts and openings unless there is nothing else in it.
- **A group** is a word its things share: `group` on an item, saved with the plan (`checkPlan()`: 40 letters at most). A tap on one picks them all, a second tap that one alone. A group put in a larger one becomes
  part of it: there are no groups in groups. One thing left on its own is in none. A copy of a whole group, or of a level, is a group of its own.
- **Moved together** (`moveAll()`): they keep their places to each other. The box round them sticks to walls and neighbours, and what hangs on a wall stays with the rest and doesn't look for a wall of its own.
  What stands on a counter that isn't with them sits as high as what is under it then.
- **Turned together** (`turnAll()`) about the middle of their middles, which a turn doesn't move, so that four quarters bring them back.
- **Copied together** (`copyAll()`): to the right, left, below or above, where least of it is outside or on other things.
- **In 3D** all of them are drawn apart from the room as one piece while they are picked (`loose` in `three/house.js`), so a drag of thirty things costs what a drag of one does.

## 26. Cold rooms: fridge or freezer, their doors, and one behind another

30 Dec 2026, no migration. The owner's asks: a temperature setting (fridge or freezer), the door shown on the plan, and "a scenario when cold room leads into walk in freezer".

- **One kind, `coldRoom`**, with options: `cold` ('freezer', else a fridge), `temp` in degrees (none: 3 for a fridge, -18 for a freezer; `COLD` in `shared/scene/cold.js`), `door` ('left' or 'right' as someone facing it sees it, else the middle). The list has a Cold room and a Walk in freezer.
- **How it is built is one rule**, `coldRoomOf()` in `frame.js`: its walls, and the gaps in them. People walk round those walls (`solidsOf()`), the 3D room and the plan draw them.
- **On the plan** its walls, its door open with the arc it swings, and what it is set to, also where its name doesn't fit. A freezer is a deeper blue.
- **In 3D** a freezer is bluer, with strips in its door, and the panel beside the door shows the temperature (walk inside to read it).
- **One that is reached through another**: a cold room stands against another with its door to it, and the other's wall is open there. `coldWays()` works that out from where they stand and keeps it in the other's options (`ways`), so that whatever draws or walks needs only the thing itself. `peopleOn()` calls it, so it runs at every change in the designer and when a drawing is read. Moved apart, the wall is whole again. The door must fit between the other's corners.
- **Add a walk in freezer**, on a cold room that is picked, puts one behind it, or beside it where that fits better (`addFreezer()`), and groups the two.
- **A door nobody can get to** is on the list of what is worth a look.

## 28. A neon sign from a picture

30 Dec 2026, no migration. The owner's ask: "i neon signs from images, can pepper do it, or should i ask you to do these kind of assets?", then "yes, build the neon sign from a picture".

- **No model is asked** (`shared/scene/neon.js`, `neonFrom()`): it is free, takes a moment and keeps the lines, the lettering and a brand's own logo as they are, which Pepper leaves out.
- **What a picture is** is told by its edge: on nothing (a logo cut out), on something dark (a photo of a sign that is on: what is brighter is tubes), or on something light (a drawing: what differs is). Specks go, and it is cut to
  what is left. A photo is first laid flat by its four corners, as for a finish (section 20).
- **Tubes**: a solid shape gets one along its edges, unless all of it is asked for; what is drawn in lines stays so. A lit tube is white in a photo, so its colour comes from the glow round it. Black becomes white.
- **Kept** as a thing of kind `neonPicture`, `options.image` its PNG in Media, `look.all` one colour for all of it, `off` when it is off. The picture chosen is never sent. A practice copy and the plan's own checks treat it as any other picture.
- **Drawn** by `three/signs.js` with `neon()` in `three/materials.js`: the tubes, their light on the wall as a picture blurred three times over, laid so that a pale wall is tinted and not washed out, and a lamp in the colour they come to.

## 29. The practice view, and its layout used at the live venue

30 Dec 2026, no migration. The owner's ask and what was decided are in `docs/PRACTICE_LOCATION.md` 8. What is the scene's:

- **What is different** is worked out by `comparePlans()` (`shared/scene/compare.js`): things by their id, so new, gone, moved, turned and changed ones are named, and the
  building in counts (rooms, walls, levels). The page, Pepper and the card say it in the same words (`compareLines()`).
- **Used at the live venue** by `useLayout()` (`api/src/services/sceneSvc.js`): the plan, then the places. A place this plan doesn't have loses its device; a copied
  device's real one is told by its id (`copiedId()`) and takes the place its copy has; what the copy doesn't say stays as it was.
- **Taken back** by `undoLayout()`, as long as the live plan wasn't saved again since.

## 30. Walls that lean, and the Arena's glass front

31 Dec 2026, no migration. The owner: "there is an external glass elevation over both floors, but plan doesn't show it".

- **A wall may lean**: `lean: [[dx, dy], [dx, dy]]` in millimetres, how far its top stands out from its foot at each end (5 m at most). `line` stays its foot, at the wall's own bottom,
  so an upper floor's piece starts where the one below it ends. People, sides of rooms and what stands against it read `line` alone.
- **It goes on leaning** when it is cut, moved, turned or follows a side of its room (`leanOn()`, `rooms.js`): to the same side of itself, each piece its own part of it. Two leaning walls aren't joined into one.
- **Drawn** by `leant()` (`three/room.js`), which moves the finished wall's points. Glass that leans is seen from outside too, with clearer panes and a rail about every 3 m, as a front is;
  while it is between you and the room it takes no taps. The first view takes in how far it stands out.
- **An upper floor from below** has a colour of its own if its room has `under`. A ceiling is as high as the walls that face into its room.
- **The Arena**: the front on both its sides from the street to the roof, first floor at 4.75 m, ceilings at 4.3 m downstairs, 2.6 m in the kitchen and about 4.95 m upstairs, and the guests' two toilets. What is a guess is in outstanding 821.

## 31. Balustrades, holes in floors and raised floors

2 Jan 2027, no migration. The owner: "I still don't see ability to show only one side's balustrade, also need an option to not show next level balustrade, and then standalone balustrade item allowing to put
them around manually. Also want an option to cut out holes in floors and have multilevel floors, i.e. raised slightly by a step or two."

- **Stairs say which side has one**: `options.handrail` is 'left', 'right' or 'none' as one goes up, nothing for both (`stairRails()`, `shared/scene/rails.js`). A spiral has one on its outside or none.
- **The hole above says so by itself**: `options.open`, the sides without one, on stairs, escalators and holes (`holeRails()`). The designer names the sides as they are on the plan (`planSides()`), whichever way the
  thing is turned. By itself there is none where people step off, against a wall, past the floor's edge, or where another hole goes on from it. So the Arena's stairs lost the pair that hung in the air beside their own.
- **Five designs** (`DESIGNS`, `sizes.js`; drawn by `three/rails.js`): posts and a hand rail (what stairs had), upright bars, rails along it, glass (what holes had) and a solid panel. The hand rail, the posts and the
  panel are parts with a colour or a surface of their own.
- **A balustrade by itself** is a thing (`balustrade`) as long and as high as it is typed. People go round it as round any thing.
- **A hole in the floor** is the kind `void` there was, found under Rooms too, with sides to choose, a round one (`options.round`), and several that touch as one: that makes any other shape.
- **A raised floor** is a thing (`platform`), not a level: its size is all it takes up, its height is its `z` (90 cm at most), a step is 19 cm at most, and its steps are inside its size on the sides in `options.stepsAt`.
  One step high is walked onto from every side. Two beside each other at one height are one floor. `options.floor` is a finish of its own, else the room's.
- **What stands on it keeps its own heights** and is lifted by what is under its middle, one step further for what stands on a counter: `onLevel()` gives each thing `raised`, in millimetres, and nothing of that is saved.
  What is drawn, tapped, sat at, hit by who walks inside and shown on a screen reads it. Walls, doors, what hangs and stairs are not lifted.
- **People** go up over a little floor and not at once (`raisedAt(..., true)`), and not at a side without steps: that edge is solid (`edgesUp()`, `solid.js`).
- **Worth a look** says when a thing stands half on one, and when nobody can get up.

## 32. What hands do

2 Jan 2027, no migration. The owner, with a film of a kitchen: "can we do something about animations?" A cook waved a slice in the air while the
baskets never moved, tools came and went in their hands, they turned on the spot with feet that slid, and legs came through aprons.

- **The thing is there first.** A fryer's baskets, a wok, the pan at the front of a hob, a board with its knife: they stand at the station before anyone comes and stay when they
  go. A move is told by the tool (`momentOf()`, `shared/scene/chores.js`), and the hand that holds it follows its grip. So a hand is never somewhere the tool isn't, and no tool floats.
- **Eleven things to do**, by what stands there (`stationOf()`): fry (lift the basket, shake it, hang it up), scoop fries into a box, toss a wok, stir a pan, turn what is on a grill, carve
  a kebab, chop, pack a box, wash up, wash hands and wipe down. Before something tall or a cold room they look at it. Each takes as long as its moves (`secsOf()`) and ends with every tool where it began.
- **Room on a worktop** is worked out from what stands on it: a board needs 44 cm along the front edge and 35 cm into it, and a tray 34 cm more beside it. With no room for a board they wipe the worktop.
- **What they carry** is a tray in both hands, put down beside the board and taken up again. It is in one place at a time.
- **At the till and the kiosk** a finger goes to the screen and taps different places on it. A guest pays with a card from their pocket on the card machine, and takes their own bag off the
  counter by its handle, clear of the edge. Waiting, they take a phone out and hold it to themselves.
- **Feet stay where they are** while somebody turns: the body turns first and a foot steps after it. A walk starts and ends with a step.
- **An apron** hangs from the hips by two bones of its own, a side each. A leg that comes forward pushes its side out, and it falls back a moment later (`hang()` in `people/folk.js`; `people.bin` is as it was).
- **Only what somebody works at** (`spots.cooks`) is drawn in parts that move; the rest is joined as before. On the Arena's ground floor that is 55 more draw calls (258 to 313), with no measurable change in the time a
  picture takes in software 3D. The store designer draws its people standing, with no tools.

## 33. Pieces of wall with a shape of their own

2 Jan 2027, no migration. The owner: "while the wall and doors render great, i do have a gap, in real life there is a bit of wall there, is there a possibility to introduce custom shape walls, similar to floors".

- **It is a thing on the plan (`wallPiece`), not a wall with more options.** A wall is a line: sides of rooms, doors, what hangs on it and who walks by all read that line, and a shape with no line would be an exception in each.
  Moving, turning, copying, grouping, removing, undoing, a practice copy and its comparison work on things already, so a piece has them all. What makes it a wall is how it is drawn and that it takes a wall's finish, band and foot.
- **Two ways to draw one** (`options.from`): from `above`, an outline as high as its z, for infills, thick corners and odd pillars; from its `front`, a shape on its face, as thick as it is deep, for sloping tops, triangles and slanted ends.
- **Its corners are shares of its own box** (`options.shape`, 0 to 1). So typing a width stretches it and a turn leaves it alone, without any code that changes things knowing of shapes. `pointsOf()` gives them in millimetres; 60 corners at most.
- **The gap beside a leaning wall** (`gapsOf()`, `closeGap()`): at an end of it, square to it, from straight up over its foot out to where it leans; where another leaning wall goes on over a door it stops there. Over the door, the flat piece
  between that wall's foot and the line of the walls beside it. And from an upright wall's end on to the leaning wall it stops before. Each is made of the nearest upright wall that isn't glass. A piece that is there has Fit its left or right end.
- **Drawn** by `three/piece.js` as one of the room's walls: cut low in a room, gone while the camera is behind it where it is against an outer wall, whole outside the rooms and while it is picked.
- **People** go round what stands on the floor and under what starts over their heads: one drawn from its front is taken in upright slices (`slicesOf()`).
- **No doors or windows** in one: nothing is cut out of it. The panel says so, and Worth a look does when a door is put on one.
- **Measured** on the Arena's ground floor in software 3D, with three pieces at its entrance: 263 draw calls before and 269 after (395 and 401 with All walls), 595 and 609 ms a picture with All walls, which is within what it varies by.
- **The Arena plan itself isn't changed**: the owner closes the gap with the tool.
