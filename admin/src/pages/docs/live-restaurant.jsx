// src/pages/docs/live-restaurant.jsx
// The Docs page's "Live restaurant" section (the scene area,
// docs/RESTAURANT_SCENE.md). Docs.jsx gathers every file in this folder
// (except parts.jsx) and shows them by order, then id.
import { H2, H3, P, Mono, DataTable } from './parts.jsx'

export const id = 'live-restaurant'
export const label = 'Live restaurant'
export const order = 476

export function Section() {
  return (
    <section id="live-restaurant">
      <H2>Live restaurant</H2>
      <P>
        <Mono>/live-restaurant</Mono> draws a venue in 3D, seen from above, with its real
        menu boards and kitchen screens in it. It only watches, but for the devices switched on in a practice group. The design is <Mono>docs/RESTAURANT_SCENE.md</Mono>.
      </P>
      <H3>Tables (migration 412)</H3>
      <DataTable
        head={['Table', 'Holds']}
        rows={[
          ['scene_plans', 'One floor plan a venue (jsonb, passed by checkPlan()), who saved it and when. version is new at every save, so an open page fetches the plan again. No row: the made-up sample is drawn.'],
          ['scene_links', 'Which device is at a place on the plan: place (the thing\'s id, with :n for one of a row of menu screens) and device_id or screen_id. A device has one place. Goes with its plan, or with a deleted device. A device switched off or at another venue keeps its row, which no route returns until it is back.'],
          ['scene_crews', 'Migration 419: whether staff and customers run by themselves at a venue, how busy it is, when the next customer comes and whose beat it is (busy_until).'],
          ['scene_plan_versions', 'Migration 417: the last ten plans of a venue that a save or a removal took the place of, with who saved them and when.'],
          ['scene_things', 'Migration 437: things a group had built from photos, for the plans of all its venues: name, thing (jsonb, passed by isMade()), picture (a small WebP), who made it. No venue: class shared, so somebody limited to certain venues reads it and can\'t change it.'],
          ['scene_models', 'Migration 439: a group\'s own 3D models: file (bytea, 4 MB at most, as packModel() in shared/scene/model.js writes it, never the GLB that was picked), faces (its triangles), sha256, licence_by (who said the group may use it). A plan and scene_things hold its id. Class group: somebody limited to certain venues adds one for their own plan. A practice copy gets its own.'],
          ['scene_drawings', 'Migration 438: the drawing under a level of a venue\'s plan in the store designer: level, picture (a JPEG as a data address, 2.4 million letters at most), at_x and at_y (its left top), wide and deep, in millimetres on the plan. In the row and not in Media, whose files open for whoever has the address. A practice copy doesn\'t take it.'],
        ]}
      />
      <P>
        <Mono>shared/scene/places.js</Mono> says which places a plan has and what each takes
        (<Mono>placesOf()</Mono>), and which device is at each (<Mono>placeDevices()</Mono>: linked ones first, then
        by kind and order). A menu screen picked for a tapped place is sent by <Mono>hang()</Mono> with every other menu screen where it
        is seen now, so nobody else moves; <Mono>wallAt()</Mono> says where a wall&apos;s screens go in a row. A board is cut to its part of a
        wall by <Mono>partOf()</Mono> in <Mono>components/scene/live.jsx</Mono>, as the player does it. Plans that come with Macaroonie are in <Mono>shared/scene/plans/index.js</Mono>
        (<Mono>READY_PLANS</Mono>).
      </P>
      <H3>The plan&apos;s format and its levels (migration 430)</H3>
      <P>
        Format 2: <Mono>levels</Mono> are <Mono>{'{ id, name, up, high }'}</Mono> in millimetres from the bottom up, and every room, wall, thing and named view
        says its <Mono>level</Mono>. Points in <Mono>spots</Mono> are <Mono>[x, y, level]</Mono>. Migration 430 turned saved plans and the versions kept from before over;{' '}
        <Mono>checkPlan()</Mono> refuses format 1. <Mono>onLevel()</Mono> (<Mono>shared/scene/floor.js</Mono>) gives one level as it is drawn and walked on.
      </P>
      <DataTable
        head={['In shared/scene/', 'What it does']}
        rows={[
          ['levels.js, levelEdit.js', 'Looking levels up; adding, ordering, copying and removing them (the designer).'],
          ['shape.js, rooms.js', 'Shapes on the floor (cutOut() cuts holes in a floor); changing rooms and walls by their corners and sides, and what goes along. A wall may have lean, [[dx, dy], [dx, dy]]: how far its top stands out from its foot, in millimetres; leanOn() keeps it.'],
          ['piece.js, pieceEdit.js', 'Pieces of wall with a shape of their own: things of kind wallPiece. options.from is above or front, options.shape the corners as shares (0 to 1) of the thing\'s own box, options.finish, band and foot a wall\'s. pointsOf() gives the corners in millimetres, slicesOf() what is in people\'s way; movePoint(), addPoint(), roundPoint() and bowEdge() change the shape, gapsOf() and closeGap() close what a leaning wall leaves open, fitsOf() brings an end to one. Drawn by three/piece.js as one of the room\'s walls.'],
          ['floor.js', 'onLevel(), holesOf() (holes in a floor), wallPieces() (a wall less its doors and windows).'],
          ['ways.js', 'Stairs, escalators and lifts: items with joins (the levels they serve). shapeOf() works out their size, steps and line; settleWays() keeps them right after a change; trouble() says what can\'t work. A food lift (isHoist()) goes through levels in the same way, with an opening\'s height a level (options.sills, sillOf()), but is no way people take: isWay() is for people, spans() for what is on more than one level.'],
          ['walk.js, rides.js', 'A grid a level, and route() between levels; people on stairs, escalators and in lifts, and how those move (cast.ways).'],
          ['rails.js', 'Which sides of stairs (stairRails()) and of a hole in a floor (holeRails()) have a balustrade, and where it runs. options.handrail, open and design; three/rails.js draws the five designs, also for a balustrade by itself (kind balustrade).'],
          ['raised.js', 'Raised floors (kind platform): platformOf() its tiers, raisedAt() how much higher the floor is at a point, withRaised() the things of a level with how far each is lifted (raised, never saved). onLevel() gives them so.'],
          ['ground.js', 'What is under the feet of someone walking inside the picture: rooms, the doorsteps between them (doorstepsOf() in floor.js), stairs and escalators.'],
          ['solid.js', 'What stops them: solidsAt() lists a level\'s walls and things (walk.js grids the same ones for the people), makeSolid() answers the camera (go(): how far, along what is in the way; near(): the nearest free spot).'],
        ]}
      />
      <H3>Routes</H3>
      <DataTable
        head={['Route', 'Access', 'Gives']}
        rows={[
          ['GET /api/scene/venues/:venueId', 'pos_setup view', 'Tills, kiosks and kitchen screens with whether each is on; menu screens (with Screens view), each with wall: the name of the wall it is part of, or null; the kitchen\'s orders now and those finished in the last 3 minutes, as numbers and progress. Never a guest\'s name or a dish. Also plan_version (null: no plan) and the links; menu screens\' links with Screens view, and brand: the venue\'s brand colours and logo.'],
          ['GET /api/scene/venues/:venueId/plan', 'pos_setup view', 'The saved plan, its version, when and by whom. 404 with none.'],
          ['PUT /api/scene/venues/:venueId/plan', 'pos_setup manage', '{ plan, base }. base is the version it was made from (null: none was saved); 409 plan_changed when another is saved now, left out the last save wins. 422 in words when checkPlan() refuses it. Links with no fitting place on the new plan are removed; unlinked says how many.'],
          ['DELETE /api/scene/venues/:venueId/plan', 'pos_setup manage', 'Removes the plan and its links.'],
          ['GET /api/scene/venues/:venueId/plan/versions', 'pos_setup manage', 'The plans kept from before: { versions: [{ id, name, things, saved_at, saved_by }] }. /versions/:versionId gives one with its plan.'],
          ['PUT /api/scene/venues/:venueId/links', 'pos_setup manage', '{ links: [{ place, device_id | screen_id | null }] }. Only the places named change. Each device must be this venue\'s and of the kind the place takes. Menu screens\' places need Screens view.'],
          ['GET /api/scene/venues/:venueId/screens/:id', 'screens view', 'What that menu screen shows (screenConfig(), as the screen itself is told), with the order numbers when a board needs them.'],
          ['GET /api/scene/venues/:venueId/screen-choices', 'pos_setup view and screens manage', 'What a menu screen set up here can show: { boards, playlists, menus: [{ id, name, parts: [{ id, title }] }] }, the menus live at this venue.'],
          ['POST /api/scene/venues/:venueId/screens', 'pos_setup view and screens manage', '{ name, show, place? }: a row of screens with no secret, so no TV yet (addScreen()), linked to the place on the saved plan. show is one of { design_id }, { playlist_id }, { menu_id, section_id? } or { orders: true }; the last two make a board (shared/screenBoards.js), or use the same one made before. Answers { id, left_out }: the parts of the menu that did not fit. 409 place_taken.'],
          ['PUT /api/scene/venues/:venueId/screens/:id', 'pos_setup view and screens manage', '{ show }: what it shows, only while it has no TV (409 has_tv) and is in no wall (409 in_wall).'],
          ['POST /api/scene/venues/:venueId/kitchen-link', 'pos_setup view', 'A 12-hour link to the kitchen\'s live view that can never bump, with watch=1.'],
          ['POST /api/scene/venues/:venueId/seat/off', 'pos_setup manage, a practice group', '{ place }: the device there was switched off in the picture, so it counts as off at once and not after 5 minutes. Asking for a seat counts it as on.'],
          ['PUT /api/scene/venues/:venueId/crew', 'pos_setup manage, a practice group', '{ running, pace: quiet, steady or busy }: staff and customers that run by themselves. Answers what the venue read has under crew: { running, pace, tills, kiosks, stations, works, yours, asking, why }.'],
          ['POST /api/scene/venues/:venueId/crew/beat', 'pos_setup manage, a practice group', 'Their next step: { did }, the events made. The page asks every 3 seconds while they run.'],
          ['POST /api/ai/scene/finish', 'pos_setup manage and ai_assistant view, Pepper on', '{ on: floor or wall, wide, tall (mm), colours: [{ colour, share }], picture (base64, 3 MB) }: { look, what, differs, fits: good, near or poor }. look is a finish or null when none is like it. 10 a minute; nothing is saved (routes/sceneReadAi.js).'],
          ['POST /api/ai/scene/thing/look', 'pos_setup manage and ai_assistant view, Pepper on', '{ pictures: [{ picture (base64, 1.6 MB), page (of a PDF), words (its own text) }] (12 at most), what }: { found: [{ name, pictures (from 0), wide, deep, high (mm where they are written, else null), says }] }. 6 a minute; nothing is saved.'],
          ['POST /api/ai/scene/thing', 'pos_setup manage and ai_assistant view, Pepper on', '{ pictures (6 at most, as above), what, on: floor, top, wall or ceiling, wide, deep, high (mm, one of them at least), asked (changes asked for before), and one of again: { made, drawn, change } or check: { now: { made, drawn }, before (or null), last } }: { name, thing (null when a look changes nothing), closest, differs, better: now or before, done, wrong }. closest is a thing of the list with its size and colours, or null. 12 a minute; nothing is saved.'],
          ['POST /api/ai/scene/plan', 'pos_setup manage and ai_assistant view, Pepper on', '{ picture, grid (the same with numbered lines; base64, 3 MB each), width, height (points), mm (one point\'s millimetres), says, again: { draft, change, drawn } }: { draft, wide, missing }. draft is rooms, walls, doors and things in millimetres from the left top. 422 when it finds no room. 4 a minute.'],
          ['GET, PUT /api/scene/venues/:venueId/drawings', 'pos_setup manage', '{ drawings: [{ level, x, y, wide, deep, picture }] }, all of a venue\'s: those left out go, and one sent without its picture keeps the one it has (422 when it has none).'],
          ['GET /api/scene/things', 'pos_setup view', 'The group\'s own things: { things: [{ id, name, thing, picture }] }.'],
          ['POST, PATCH, DELETE /api/scene/things', 'pos_setup manage, every venue', '{ name, thing, picture } to add one (100 a group at most), { name } to rename. 403 for somebody limited to certain venues.'],
          ['GET /api/scene/models/:modelId', 'pos_setup view', 'The bytes of a 3D model of the group\'s (application/octet-stream), to keep: one never changes.'],
          ['POST /api/scene/models', 'pos_setup manage', 'multipart: licence (yes), file (16 MB at most): 201 { id, faces }. Read piece by piece, its pictures drawn again and the whole written anew; 422 for anything that can\'t be drawn. The same one again is the one there is. 100 a group: past that, those over a day old that no plan, plan from before or thing of the list has are deleted first.'],
          ['POST /api/scene/venues/:venueId/seat', 'pos_setup manage (view at a practice location)', '{ place, take }: { url, device_id, expires_at }, a 12-hour link that opens a till, kiosk or kitchen screen at that place on the saved plan. For practice device_id is the device that stands there, which it starts as; null and the app shows a code to link. 409 seat_taken while someone else has that device, unless take. At a live venue device_id is always null: it is a device of its own (below).'],
        ]}
      />
      <H3>The store designer</H3>
      <P>
        <Mono>/live-restaurant/designer</Mono> (<Mono>pages/StoreDesigner.jsx</Mono>, <Mono>components/scene/designer/</Mono>) changes the
        plan on the page and saves it through the same route. Every rule is in <Mono>shared/scene/edit.js</Mono>: adding to a free spot, moving
        and what a thing sticks to, turning, sizing, and <Mono>problemsOf()</Mono>. What can be added is <Mono>shared/scene/things.js</Mono>.
        A hob and a wok cooker come in sorts (<Mono>sortsOf()</Mono>, <Mono>sortTo()</Mono>): <Mono>options.burners</Mono> 2, 4 or 6, and <Mono>options.front</Mono> 1 to 3 woks
        with <Mono>options.back</Mono> 0 to 2 small burners behind. <Mono>checkPlan()</Mono> refuses any other number.
        Rooms and walls are changed by <Mono>rooms.js</Mono> and levels by <Mono>levelEdit.js</Mono> (their panels are <Mono>designer/rooms.jsx</Mono>).
        With <Mono>spots.auto</Mono> on a plan, <Mono>peopleOn()</Mono> works out the door, the queue, the collection point and the cooks after each change.
      </P>
      <P>
        It is built in from above (<Mono>PlanSheet.jsx</Mono>) and in 3D (<Mono>Room3d.jsx</Mono>), both through the same rules. What is
        picked (a list of ids) is drawn apart from its room as one piece (<Mono>setPlan(plan, apart)</Mono> and <Mono>try(items)</Mono> in <Mono>world.js</Mono>, <Mono>loose</Mono> in <Mono>house.js</Mono>),
        so a drag builds nothing again. <Mono>grab()</Mono>, <Mono>wallAt()</Mono> and <Mono>planeAt()</Mono> say what is under a finger;
        <Mono>shared/scene/hand.js</Mono> has the arithmetic of arrows and the turn handle. The marks over the picture are an SVG drawn with it.
      </P>
      <P>
        A cold room&apos;s walls and the gaps in them are <Mono>coldRoomOf()</Mono> (<Mono>shared/scene/frame.js</Mono>): people, the plan and the 3D room read them there. <Mono>coldWays()</Mono>
        (<Mono>shared/scene/cold.js</Mono>) opens one where another&apos;s door comes out in it, and keeps that in its <Mono>options.ways</Mono>. A thing whose drawing fails is drawn as a plain box (<Mono>three/room.js</Mono>).
      </P>
      <P>
        Several things at once are <Mono>shared/scene/several.js</Mono>: what a tap or a box picks, <Mono>moveAll()</Mono>, <Mono>turnAll()</Mono>, <Mono>copyAll()</Mono>,
        and groups. A group is the word <Mono>group</Mono> its items share, saved in the plan; <Mono>freshGroups()</Mono> gives copies groups of their own.
      </P>
      <P>
        A finish (a room&apos;s <Mono>floor</Mono>, a wall&apos;s <Mono>finish</Mono>) is a ready made name, or numbers: a sort (tiles, bricks, boards,
        slats, sheets, paint) with its sizes in millimetres and its colours. A wall may also have a <Mono>band</Mono> of another finish between two heights, and
        a <Mono>foot</Mono>. <Mono>shared/scene/finishes.js</Mono> has the sorts, the ideas and the checks <Mono>checkPlan()</Mono> makes, 16 different ones a plan at most.
        A colour is a number or a brand key such as <Mono>brand:primary</Mono>, looked up when it is drawn. <Mono>three/looks.js</Mono> paints one
        repeat of whole tiles; <Mono>designer/finishes.jsx</Mono> is the picker. No table and no migration: it is in the plan.
      </P>
      <P>
        The list of things is <Mono>designer/things.jsx</Mono>: pictures from one sheet (<Mono>scene/things/pictures.webp</Mono>), found by <Mono>findThings()</Mono> over each
        thing&apos;s name and <Mono>words</Mono>. A thing&apos;s <Mono>parts</Mono> can each have a colour, kept on the plan as <Mono>options.look</Mono> and checked by <Mono>checkPlan()</Mono>.
        Ten things come from files (<Mono>scene/things/files</Mono>, about 1 MB in all, free CC0 models from Poly Haven listed in <Mono>register.json</Mono>). <Mono>three/models.js</Mono> fetches only
        those on the open plan, once a page; a plain box stands in until then. Files and pictures are made by hand with the scripts in <Mono>scene/things/make</Mono>.
      </P>
      <P>
        A table keeps <Mono>options.seats</Mono> and <Mono>options.chair</Mono>; its size on the plan is the table&apos;s alone. <Mono>shared/scene/seats.js</Mono> says how many
        fit, where each stands and which kinds suit its height, and <Mono>footprintOf()</Mono> covers both, so nothing is put on the chairs and people walk round them.
        What hangs from a ceiling follows it (<Mono>hangFrom()</Mono>). Tables and seats are drawn by <Mono>three/furniture.js</Mono>, lamps by <Mono>lamps.js</Mono>, the bar by <Mono>bar.js</Mono>, ovens and grills by <Mono>hot.js</Mono>, the rest of the kitchen by <Mono>back.js</Mono>, doors by <Mono>doors.js</Mono>, toilets by <Mono>washroom.js</Mono>, signs, plants, safety and outdoor things by <Mono>decor.js</Mono>. A room&apos;s style is <Mono>dress()</Mono> in <Mono>shared/scene/styles.js</Mono>. What people walk into (a cold room) is walls to them: <Mono>solidsOf()</Mono> in <Mono>frame.js</Mono>. What cooks work at is <Mono>COOKING</Mono> in <Mono>shared/scene/edit.js</Mono>.
      </P>
      <P>
        A thing may have <Mono>lean</Mono> (its top to its front, below 0 to its back) and <Mono>tip</Mono> (to its right as someone in front of it sees it), in degrees from -180 to 180, changed with{' '}
        <Mono>leanTo()</Mono>. <Mono>leanOf()</Mono> in <Mono>frame.js</Mono> is the one place that says how it then lies: what it covers of the floor, how high it reaches, and where a point on it goes, its
        real screen with it. <Mono>standing()</Mono> in <Mono>three/room.js</Mono> is the same as a matrix. No migration: it is in the plan.
      </P>
      <P>
        <Mono>shared/scene/stuffs.js</Mono> lists the 12 surfaces that come from pictures (<Mono>scene/things/surfaces</Mono>, 22 to 236 KB each, free CC0 ones listed in{' '}
        <Mono>surfaces.json</Mono>): a finish of the sort <Mono>stuff</Mono>, the wood of boards, or what a part is made of. A group&apos;s own pictures are kept as the address of a
        file in Media, 24 a plan at most, the logo as <Mono>brand:logo</Mono>. <Mono>PUT .../plan</Mono> answers 422 for a picture that isn&apos;t in the tenant&apos;s Media and
        wasn&apos;t on a plan of that venue before. A room&apos;s <Mono>ceiling</Mono> is drawn only for who is inside.
      </P>
      <P>
        A finish from a photo (29 Dec 2026): <Mono>designer/photo.jsx</Mono> marks four corners; <Mono>shared/scene/photo.js</Mono> works out the piece&apos;s shape from how it is
        seen (<Mono>shapeOf()</Mono>), lays it flat (<Mono>flatten()</Mono>), evens its light and makes its edges meet (<Mono>repeating()</Mono>), all in the browser.
        It is uploaded to Media only when it is taken, as a finish of the sort <Mono>picture</Mono>, on floors too now, with a <Mono>shine</Mono> and a <Mono>relief</Mono> (light parts stand out).
        For a match the model gets the flat piece, its size and its colours by letter; it counts and names, and <Mono>finishFrom()</Mono> in <Mono>shared/scene/match.js</Mono> makes the
        numbers, so sizes come from the person and colours from the photo. The use is <Mono>store_designer</Mono>.
      </P>
      <P>
        A thing from pictures and a PDF (30 Dec 2026): <Mono>designer/thingFrom.jsx</Mono> opens the files with <Mono>openDrawing()</Mono>, sends the pages chosen as pictures with their own words, and offers the
        sizes read. After the first answer <Mono>improve()</Mono> in <Mono>shared/scene/making.js</Mono> goes round: <Mono>sheetOf()</Mono> (<Mono>three/portrait.js</Mono>) draws the thing from the front, its right side and above,
        with numbered millimetre lines, and at an angle; the model compares it with the pictures and answers only what changes, by shape number, which <Mono>amended()</Mono> in{' '}
        <Mono>shared/scene/made.js</Mono> does. Two rounds at most, then one more question that picks the better of the last two. The pictures are the same to the letter in each question, so the model
        reads them from its cache. A thing is data (<Mono>isMade()</Mono>): box, round, ball, turned, cut, pipe, frame, tray, bent and label, each in rows if wanted.
      </P>
      <P>
        A plan from a drawing (29 Dec 2026): <Mono>designer/drawing.jsx</Mono> opens the file (<Mono>drawingFile.js</Mono>; a PDF through <Mono>pdfjs-dist</Mono>, fetched only then and
        left out of the service worker&apos;s list; a DXF through <Mono>shared/scene/dxf.js</Mono>). The model gives rooms, doors and things in points of the picture;
        <Mono>shared/scene/drawing.js</Mono> makes millimetres of them (<Mono>draftFrom()</Mono>), lays the walls on the lines really drawn (<Mono>onto()</Mono>, in the browser) and
        makes a plan that <Mono>checkPlan()</Mono> passes (<Mono>planFrom()</Mono>), saying what found no place. <Mono>scaleOf()</Mono> turns the lengths typed into millimetres a point.
      </P>
      <P>
        A neon sign from a picture (30 Dec 2026) is a thing of kind <Mono>neonPicture</Mono> with <Mono>{'options: { image, off?, look: { all } }'}</Mono>, the image a PNG in Media. <Mono>designer/neonSign.jsx</Mono> lays a photo flat
        and <Mono>neonFrom()</Mono> in <Mono>shared/scene/neon.js</Mono> finds the tubes, all in the browser and without the model. <Mono>neon()</Mono> in <Mono>three/materials.js</Mono> makes the tubes and their light on the wall.
        <Mono>POST /api/scene/things</Mono> answers 422 for a sign whose picture isn&apos;t in the group&apos;s Media.
      </P>
      <P>
        A 3D model of the group&apos;s own (29 Dec 2026) is a thing of kind <Mono>model</Mono> with <Mono>{'options.model: { id, faces, on }'}</Mono>. <Mono>designer/glb.js</Mono> reads the
        GLB in the browser with three.js (Draco and meshopt too; nothing it points to elsewhere is fetched), joins what is drawn alike, makes it 16,000 triangles or so with
        meshoptimizer and its pictures 1024 points at most, and <Mono>packModel()</Mono> writes what is sent. <Mono>stood()</Mono> turns it by quarters. <Mono>three/models.js</Mono> draws it under the
        name <Mono>own:id</Mono>, fetched through the page (<Mono>useOwnModels()</Mono>), which is the one signed in. A plan is refused (422) with an id that isn&apos;t the group&apos;s.
      </P>
      <H3>Drawing</H3>
      <P>
        three.js, loaded with this page only. <Mono>shared/scene/frame.js</Mono> has the arithmetic, with no 3D library
        in it: where a plan&apos;s screens are, how far back the camera stands, and the CSS <Mono>matrix3d</Mono> that lays a
        page on a screen. <Mono>admin/src/components/scene/three/</Mono> builds the room from the plan and draws it.
        The real screens lie behind the canvas, which leaves a hole at each, so whatever is in front of one hides it.
      </P>
      <P>
        Each level is a room of its own (<Mono>buildRoom()</Mono>, <Mono>room.js</Mono>). <Mono>house.js</Mono> puts them together: one alone, all lifted apart, or all where they
        are for who walks inside; it moves the lifts&apos; cabins and says which screens are on a level that is seen. <Mono>climbing.js</Mono> draws stairs, escalators, lifts, food lifts, holes, balustrades, raised floors, doors and windows.
      </P>
      <P>
        It draws at most 30 times a second and only while something moves. A device that takes over 60 ms a frame loses
        the mirror in the floor and the glow, then sharpness, then the shade in corners, then shadows and steam (<Mono>LEVELS</Mono> in <Mono>world.js</Mono>).
      </P>
      <P>
        Surfaces are painted into canvases in the browser (<Mono>materials.js</Mono>), so only the people and the things from files have pictures to load. Steel, wood and
        stone are laid at their true size on every thing (<Mono>lay()</Mono> in <Mono>room.js</Mono>), whatever its shape.
      </P>
      <P>
        <Mono>light.js</Mono> has <Mono>lightWorker.js</Mono> work out how light bounces in the room (<Mono>shared/scene/bounce.js</Mono>) each time the plan, the levels shown or the screens that are on change, and gives every material that light and the room&apos;s own reflections; <Mono>shine.js</Mono> draws the mirror in the floor and the glow round lamps and screens. <Mono>lens.js</Mono> darkens where things meet, and <Mono>air.js</Mono> draws steam, flames, bubbles, dust and the glow of lamps in one go.
        Neither changes how see-through a spot is, so the real screens&apos; holes stay open.
      </P>
      <P>
        The people are 16 modelled figures in <Mono>admin/src/components/scene/people/</Mono>, about 4.4 MB, fetched by{' '}
        <Mono>folk()</Mono> when there is somebody to draw. <Mono>lookOf()</Mono> says which one a guest is, in which colours, and whether they have glasses, a beard, a coat or a backpack;{' '}
        <Mono>person.js</Mono> moves them. <Mono>shared/scene/chores.js</Mono> says what a cook does at each thing and where each tool is at every moment; <Mono>station.js</Mono> draws the
        tools, and a hand follows the tool it holds. They are made from MakeHuman&apos;s free (CC0) shapes with <Mono>people/make/make.py</Mono>, never by the build.
      </P>
      <H3>Devices switched on in the picture (migration 414)</H3>
      <P>
        In a practice group (<Mono>tenants.is_practice</Mono>, Docs, Team and platform) <Mono>Seat.jsx</Mono> opens the device&apos;s own app in a frame
        with <Mono>?seat=</Mono>, a signed token for one venue and place (<Mono>services/deviceSeats.js</Mono>). The app keeps
        what it stores under the place&apos;s name (<Mono>pos/src/lib/seat.js</Mono>), so several stand in one browser, and sends the token with
        its code. <Mono>pos_pairings.seat_venue_id</Mono> and <Mono>seat_place</Mono> hold where the code belongs: it links at that venue
        only, and the device takes its place (<Mono>standAt()</Mono>, <Mono>services/sceneSvc.js</Mono>). At a place that has a device
        (<Mono>deviceAt()</Mono>) the token names it, and the app gets that device&apos;s key with no code (<Mono>startSeat()</Mono>), once for
        each token. The group&apos;s mark is read again each time it is used.
      </P>
      <P>
        <strong>At a live venue (migration 429)</strong> what is opened is a real device of its own, beside the one that stands at the place:
        <Mono>pos_devices.scene_place</Mono> names the place, and there is one of each kind for a place. The token says it is for a live venue and never
        names a device, so the app always shows a code. <Mono>POST /api/pos/venues/:venueId/link</Mono> with such a code makes that device, or gives it its
        next key, whatever name is sent. It refuses any other device (422), as that would stop one in the restaurant. A new one has no card machine and no
        receipt printer. A code from a tablet clears <Mono>scene_place</Mono>: it stands in the restaurant from then on. The venue read has these devices
        under <Mono>picture</Mono>, not under <Mono>devices</Mono>, so they take no place on the plan. Store tech, the Tech board, Today and the
        installer app get <Mono>in_picture</Mono>: closed isn&apos;t a fault (<Mono>deviceState()</Mono>). Closing the day waits for one only while it
        says it holds unsent sales, it isn&apos;t told where the venue hub is, and a practice copy leaves it out.
      </P>
      <H3>The practice view, and its layout used at the live venue</H3>
      <P>
        <Mono>components/scene/Practice.jsx</Mono> on the page, <Mono>components/layout/PracticeSwitch.jsx</Mono> in the bar. The rule, the routes under{' '}
        <Mono>/api/practice-location</Mono> and what keeps the two apart are in Docs, Multitenancy, Practice copies of venues. Pepper&apos;s two tools are in{' '}
        <Mono>ai/tools/scene.js</Mono>.
      </P>
      <H3>Staff and customers that run by themselves</H3>
      <P>
        <Mono>services/practiceCrew.js</Mono>, in a practice group only. A beat does the kitchen&apos;s next taps (<Mono>kitchenTaps()</Mono>), takes
        the money for one kiosk order left to a till, and brings a customer when one is due (<Mono>services/liveOrders.js</Mono>, with the dishes picked
        as for test till sales). All of it goes through <Mono>takeEvents()</Mono> and the venue&apos;s sequencer, as from a device. A device seen
        lately (<Mono>deviceOnline()</Mono>) is a person&apos;s, and so are the stations its kitchen screen shows: the crew leaves them alone.
        Customers do come to a till a person has: they are in <Mono>scene_crews.asking</Mono> (migration 421) with what they want
        (<Mono>customerWish()</Mono>), and <Mono>shared/scene/asking.js</Mono> gives each order sent there since, in the order the server had
        them, to the first in line, and says what is missing or wasn&apos;t asked for.
      </P>
      <H3>Framing</H3>
      <P>
        The kitchen app may be framed by the platform&apos;s own addresses only for previews, for a
        device switched on in the picture (a valid <Mono>?seat=</Mono>) and for <Mono>?kitchen_live=...&amp;watch=1</Mono> (<Mono>framedPreview()</Mono> in <Mono>posSite.js</Mono>).
        With <Mono>watch=1</Mono>, <Mono>Live.jsx</Mono> shows one screen, ignores taps and never allows bumping, whatever the link says.
      </P>
    </section>
  )
}
