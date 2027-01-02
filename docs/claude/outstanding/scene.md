# Outstanding: the live restaurant

What is not built, known limits and follow-ups in this area (`docs/claude/areas/scene.md`). A new item takes the next number after the highest in any file of this folder. Check the live code before calling anything pending. The steps of the full build are `docs/RESTAURANT_SCENE.md` section 7, not repeated here.

**776. The prototype's limits** *(25 Dec 2026)*
- A venue with more screens than the plan has places has the rest only in the list.
- Tills and kiosks show whether they are on, not their screens, but for those switched on in the picture (section 8).
- Table and online orders have no guest. The staff and cooks stand for nobody in particular.
- Orders are asked for every 3 seconds and boards every 30, with no socket. At most 12 menu screens are drawn. An office with several of these pages open behind one address counts towards the 200 requests a minute.
- The kitchen link lasts 12 hours; a page left open longer needs a reload.

**779. What step 1 left** *(25 Dec 2026)*
- No importer for the 3D app's plans: the owner's plan file is already in this format. Build it when a plan in the other one turns up.
- A place can't be kept empty on purpose: with none picked it shows the next device of its kind.
- Equipment has no links yet (a fridge to its temperature log, a fryer to its kitchen station): step 2.
- A plan opened from a file is saved last one wins (the designer asks first); the one before is under Saved before in the designer.
- A browser that opened a plan in the first version still holds it in `localStorage` (`maca_scene_plan_<venue id>`); nothing reads it.

**780. The 3D picture's limits** *(25 Dec 2026)*
- Not tried on a real tablet or phone: speed, pinch and drag there are for the owner to look at. The levels it steps down by are in `LEVELS` (`three/world.js`).
- The people are made in code (section 10): their hands have no separate fingers, faces don't move, and nobody sits down at a table. Cooks who meet in a narrow kitchen can brush through each other for a moment.
- A till or kiosk that is on shows plain buttons, not its own screen (step 2).
- Lamps, food and boxes on shelves are dressing: they stand for nothing at the venue.
- The room is built with a sun and at most 3 lamps, whatever the plan has.
- Every group is offered the Arena plan, not only the one whose restaurant it is.

**781. The store designer's second version** *(25 Dec 2026; the room itself and levels built 28 Dec, section 12)*
- Not built of it: zones (another floor in part of a room), the named views, and a drawing laid under the grid to trace.
- Where people stand is worked out by itself or left as the plan came; it can't be dragged.
- One thing is moved at a time: no picking several.
- A thing the list doesn't offer (the light ring, wall cupboards) can be moved, turned and copied, not added.
- Not tried on a real tablet. On the Arena, adding a till takes about a quarter of a second, and the 3D room is built again after each change.
- The heights of the Arena plan's things are mostly estimates (its floors, ceilings and glass front are measured since 31 Dec 2026), and its tables and kiosks stand where they were placed by eye. A venue that saved an earlier one (half, without its upper floor, or without its glass front and toilets) keeps it until Use the Arena plan is saved again; its links hold.

**782. What switching devices on left** *(25 Dec 2026)*
- What a copy into a practice group leaves out (`practiceCopy.js`): recipes and stock, promotions, loyalty and vouchers, the website and brand, uploaded fonts (a kiosk design with one shows another), receipt and ticket designs, printers. A menu removed in the real group stays in the practice one. Pictures are shown from the real group's files.
- ~~Menu screens can't be switched on~~: since 29 Dec 2026 one is set up in the picture with no device (809).
- A kitchen screen that wasn't copied has no stations picked when it is linked: set them in Store tech, Kitchen screens.
- The link to a device lasts 12 hours. One left on longer goes on working, but shows nothing if its page loads again: switch it off and on.
- A practice group's emails say they were sent (provider `practice` in the email log). Its report schedules, tasks and platform figures run as any group's (`sim.md` 223).
- Up to a whole floor of apps can run at once in one browser; how many a tablet takes was not measured.

**783. What staff and customers that run by themselves left** *(26 Dec 2026)*
- At a till someone has, only the dishes are checked, not the order type or how it was paid; an order sent in two goes is judged as it was when first seen; and there is no score over a shift.
- Customers line up at a till as soon as it is on, before anyone has signed in to it.
- Counter orders only: no tables, bookings, online orders or drivers, and nobody voids, refunds, complains, gives up waiting or closes the day.
- Cooks take 20 to 45 seconds at a prep station and 5 to 10 at the pass, whatever the dish; the design wants the dish's own prep time, at a chosen speed. The simulator's plan (`sim/lib/plan.mjs`) isn't used.
- They run only while a page with Manage on Store tech is open and in front, and stop after 12 hours with none.
- A kiosk's card payment is the hand-entered kind, as in test till sales: no card machine is asked.
- A till or kiosk that kept an older order number in this browser goes on from its own, so an order number the crew used that day can come again; check numbers never do.
- Which figure at a kitchen station stands for which job is still nobody in particular.

**791. What real devices opened at a live venue left** *(28 Dec 2026)*
- ~~Menu screens can't be opened there either~~: set up in the picture since 29 Dec 2026 (809).
- A device whose place is taken off the floor plan can't be opened from the picture any more. It stays in Store tech until someone takes it off.
- A kiosk of its own counts as a kiosk at the venue where the office asks whether it has one: the kiosk channel in the forecast and the kiosk column in Menu times.
- An unsent sale on one closed without the internet waits in that browser. Closing the day says so only if the device had said it was holding one.
- Another process of the API lets a device's old key in for up to 30 seconds after it is opened on another computer.

**792. What the better graphics and the real looking people left** *(28 Dec 2026)*
- Not tried on a real tablet or phone: seen only in a browser without a graphics card. How fast it is there, and at which level it settles, is to be looked at.
- 16 people: in a full queue two guests can have the same face, in other clothes colours.
- Nobody has a headscarf, and there are no children or wheelchair users. Glasses have no lenses to catch the light, coats are all of one cut, and nobody has both a coat and a backpack.
- Nobody sits down: the seats stay empty.
- They need a browser from about 2023 (`DecompressionStream` with `deflate-raw`, Safari 16.4). An older one shows the room with nobody in it.
- Faces blink, smile a little and move their lips while ordering; they show no mood.

**793. What rooms of any shape and levels left** *(28 Dec 2026)*
- Not tried on a real tablet or phone. All levels at once draws every one of them, so a large restaurant on several levels may be slow there; one level costs what it did.
- A curve is made once: to change it, take its corners out or Undo. A room can't be turned as a whole.
- Things already on a floor don't move when a corner passes over them: Worth a look says they are outside.
- Nobody walks under stairs: all of the floor they cover counts as taken, on both levels.
- An escalator's handrails don't run, a lift has one door, and nobody presses its button. People stand on an escalator and never walk on it.
- With all levels lifted apart, someone who takes the stairs is seen on the lower level until the top, then on the upper one.
- Walking inside, a lift doesn't carry you: a level's button does. Walls and the sky show where a level has no roof over it.
- Walls hide while you look at them from behind, inside too.
- A plan's file in the format before (format 1) can't be opened; one saved at a venue was turned over by the migration.

**794. What building in the 3D room left** *(28 Dec 2026)*
- Not tried on a real tablet or with a graphics card: how smooth a drag is there is for the owner to look at. Without a graphics card a picture of the Arena takes about 0.4 seconds, of which nothing is building the room.
- The shape of rooms and walls can't be changed in 3D, only on the plan (their finishes can: 798).
- A thing can't be dragged from the list into the room (tapped, it goes to the nearest free spot).
- Stairs, lifts and openings show only their outline while dragged.
- In the small picture (Both) a finger picks and turns the view; it moves things only with a mouse, as the page scrolls under it.
- The steps after it (the library) are `docs/SCENE_ASSETS.md` section 9.

**798. What tiles, panels and paint left** *(28 Dec 2026)*
- Not tried on a real tablet or with a graphics card, like 794. Slats and small tiles may shimmer there from far away.
- One band a wall, by height. A splashback behind the cookers needs the wall split first.
- Tiles start at a corner, never in the middle with equal cuts.
- A carpet or other zone of floor in a plan keeps its ready made look: the designer can't change zones.
- Zellige, penny round, patterned cement and chevron aren't there. Terrazzo, wallpaper, ceilings, worktops and seats are step 5 of `docs/SCENE_ASSETS.md`.
- A practice copy has the default brand colours until its own are set: a group's brand isn't copied with it.

**799. What the list with pictures left** *(28 Dec 2026)*
- Not timed on a real tablet. The limits in `docs/SCENE_ASSETS.md` 6.2 are still aims.
- Seats with a table: built since (800).
- Nobody sits on the chairs (792).
- There is no **Just used** group, and the list's pictures show a thing as it comes, not in the colours picked.
- Most appliances can't be coloured yet: a new `parts` line and a `t.look()` in its builder each.
- At 1015 pixels, with a plan saved before and changes made, Save goes to a second row (**Discard changes** takes its place).

**800. What tables, lamps and the bar left** *(28 Dec 2026)*
- Not tried on a real tablet. With 21 tables and 84 seats, putting one more down takes about 0.3 seconds of work before the picture is drawn, on a computer without a graphics card.
- What a table covers is one rectangle, its corners too: a person walks round the corner of a round table with chairs, not between them.
- Seats are spread evenly: none can be left out on one side, as for a table against a wall (type fewer seats, or use a wall bench and a table alone).
- Only the three strongest lamps light the room; the others glow.
- Nobody sits, and nobody works at the bar or the coffee machine.
- Not built from the plan's lists: an outdoor bistro set and a sofa from files.

**801. What real materials, ceilings and own pictures left** *(29 Dec 2026)*
- Not tried on a real tablet. All twelve surfaces are 1.4 MB, fetched one by one as a plan uses them.
- Things from files (padded chair, armchair, high stools) take colours, not materials.
- A lamp hangs from its level's height. Where the walls are lower than that, as in the sample plan, a ceiling on top of them hides a light that is right under the level's.
- A picture on a wall starts at the wall's foot and its first corner: it can't be moved along it, and doors and windows cut it.
- If pictures are ever kept on another host than the page's (`STORAGE_DRIVER=s3`), that host must allow the office to read them (CORS), or they stay blank in 3D.
- Pictures without words of what they show: the 3D room has none for a screen reader anyway.
- Fabrics have no sheen, and marble joints aren't drawn on tops.

**808. What the full kitchen left** *(29 Dec 2026)*
- Not tried on a real tablet.
- Three cooks at most, at the first 24 things to work at.
- Extraction hoods don't follow the thing under them.

**810. What styles, doors and signs left** *(29 Dec 2026)*
- Not tried on a real tablet.
- Doors are drawn shut and people walk through them; only a cold room's and a toilet cubicle's stand open. Nobody uses the toilets.
- A wall has one finish for both its sides, so a style on a room also shows on the other side of a wall it shares.
- An awning hangs on the inside of a wall: the street isn't drawn.
- A mirror is a pale pane, it reflects nothing. A clock always says ten past ten.
- A painted menu board has lines where the dishes would be, never the real menu: menu screens do that.

**809. What menu screens set up in the picture left** *(29 Dec 2026)*
- The picture draws the board as the office does, not the player app itself: nothing is seen of the player's own code screen, its settings or what it does offline.
- A board made ready from a menu is plain: the group's brand colours, pictures, allergens and dish options aren't on it. It is changed in the board designer.
- Its blocks point at the parts the menu had then: a part added to the menu later isn't on it until it is made again.
- A board made ready stays with the group's boards when its screen is taken away, one made at a practice copy too.
- With no saved floor plan it takes the first free place, not the one tapped.
- At a live venue it counts as a menu screen that isn't linked on Menu screens and in Store tech until a TV is.
- Not tried on a real tablet.

**813. What hanging the venue's own menu screens left** *(29 Dec 2026)*
- A wall with more than one row is hung screen by screen: a row of menu screens in the picture has one row.
- A practice copy made before 29 Dec 2026 gets its menu screens when it is brought up to date. One set up there by hand stays, and keeps its place unless the real venue has one linked there.
- At a practice copy a board that names a menu only the real venue has shows the copy's in the picture and on a TV, not in the board designer. A till layout or kiosk design that names one was not looked at: by the code it still names the real venue's, which isn't there.
- A picture block, video and font on a board come from the group's own files; a practice group shows another font for an uploaded one (782).
- A turned screen (Rotation) hangs unturned, as before.
- Not tried on a real tablet.

**814. Things that lean and lie: what they don't do** *(29 Dec 2026)*
- What stands on a thing doesn't lean with it: lean a counter and its till stays where it was. Nothing new can be put on one that is at a slant.
- Doors, windows, stairs, escalators, lifts and openings can't lean. A door inside a wall has no use for it; a sloping floor would be a thing of its own.
- What is in people's way is all the floor it covers, also where someone could walk under a slanted side.
- The handles go in steps of 5 degrees; a finer angle is typed. The plan from above has no handles to lean or tip, the panel beside it does.
- With Up and Down the row of buttons takes two lines in the designer's 3D room below about 1400 px wide.
- Not tried on a real tablet.

**815. A finish from a photo: what it doesn't do** *(29 Dec 2026)*
- Pepper's match was only tried with a stand-in model: try it with real photos of plain tiles, brick, boards, slats and sheets, and see how often the count is right.
- Light that falls off to a side is evened; a shadow, a lamp's glare or a flash in the middle stays. A warm lamp's colour stays too: Light only makes it brighter.
- Raised panels are flat: relief takes what is light as high, which suits tiles and their joints alone.
- A photo in a phone's own format (HEIC) opens only where the browser reads it, as Safari does; else it asks for a JPG or PNG.
- Each piece taken from a photo adds a picture to Media, also when it is changed again after.
- Not tried on a real tablet, nor with a tablet's camera.

**816. A thing from pictures: what it doesn't do** *(29 Dec 2026, brought up to date 30 Dec)*
- Only tried with stand-ins for the model: try real photos and real makers' PDFs, and see how often the first answer is good enough, how many rounds it takes, how long and what it costs (the Pepper usage page, use `store_designer`).
- A picture is never on the thing: a sign's picture, a menu holder's sheet comes out as a plain board. A few plain letters can be on it since 30 Dec.
- A table built so has no seats, and nothing built so stands on another thing by itself: its height above the floor is typed.
- Soft and irregular things come out plain. A service that makes a model from a photo (about 20 dollars a month) was not tried.
- Not tried on a real tablet, nor with a tablet's camera.

**817. No test opens and closes the 3D picture** *(29 Dec 2026)*
- The fault of 29 Dec (the page stopped on leaving 3D with marble on a wall) passed every check: nothing in CI runs `admin/src/components/scene/three/`. A small one could make `makeMaterials()` with a stand-in renderer, ask for every look and dispose of it; a real one needs a browser in CI.

**818. A plan from a drawing: what it doesn't do** *(29 Dec 2026)*
- Pepper's reading was only tried with stand-ins on one made-up drawing: try real ones (an architect's PDF, a kitchen supplier's plan, a photo of a printout, a sketch) and see how many rooms and things are right at the first go, how long it takes and what it costs.
- Stairs, lifts, escalators and what hangs over a room (ceiling plans, ducts) are not read. One floor at a time: a drawing with two floors is marked twice.
- A round wall comes out as short straight sides, as many as Pepper gives it.
- A PDF's written scale (1:50) isn't used, though a PDF knows how large its paper is: the length is typed. A PDF with a password isn't opened.
- A DXF's words are drawn in one plain letter, its hatching and pictures are left out, and a binary DXF is refused.
- A practice copy doesn't take the drawing: the plan it takes is the same, and an architect's sheet has no use there.
- The drawing moves and doesn't turn: one that lies askew is laid straight by its four corners when it is added.
- Not tried on a real tablet, nor with a tablet's camera.

**819. A group's own 3D models: what they don't do** *(29 Dec 2026)*
- GLB only (and a glTF that holds everything itself). OBJ, FBX, STEP, SketchUp and Revit files are refused with a word on how to save a GLB; pictures packed as KTX2 too.
- No parts to colour, no light to switch on, nothing that moves: a door in a file with movement stands as the file has it.
- A table has no seats and a chair no guest: only the list's own do.
- One that is on the list can't be turned or made another size there: its size changes on the plan, and one that faces the wrong way is added again.
- Models nothing uses are deleted only when the group has 100.
- Tried with three free models (a chair, a plant, a lantern), the same chair packed in two ways and lying down in centimetres, and one made up with 600,000 triangles. Not tried: a maker's own file of a piece of kitchen equipment, nor a real tablet, where a large file may take long or run out of memory.

**820. A food lift: what it doesn't do** *(30 Dec 2026)*
- It stands still: its cabin is at its lowest floor, and no order goes in it. Staff who cook on one floor and serve on another still walk.
- It opens on one side, the same on every floor: one that is loaded from the front and emptied at the back can't be drawn.
- Its opening is as wide and as high on every floor; only where it starts differs.
- Not read off a drawing, and Pepper doesn't place one.
- Two side by side are two food lifts (Copy), each with a shaft of its own.
- Not tried on a real tablet.

**821. The Arena's upper floor: what is a guess** *(30 Dec 2026)*
- The seats along the railings and the floor's colours were measured off photos. The far end past the drinks counter and the back wall (toilets' doors, the bench there, the counter) are in no photo.
- In the toilets the cubicles and doors are off the drawing; where the basins, mirrors and hand dryers are, and all their colours, are guesses. The railings are glass here.
- The staff side upstairs isn't in it, and won't be until the owner says it may be in public code: behind the black wall beside the toilets there is nothing.
- The passage behind the counter is off the drawing alone: how it is finished, its doors, the steps' height and the exit sign are guesses. The door to the dry store isn't drawn.
- The low cabinet under the stairs is where it stands, and the designer says that it and the stairs are on top of each other: it doesn't know what fits under a flight.
- Two tables and a stool by the glass moved 25 cm towards it: they stood under the stairs, which were only drawn before.

**822. A thing from a PDF, checked by Pepper itself: limits** *(30 Dec 2026)*
- An equipment list is built one thing at a time, and the files are added again for each.
- A PDF page is looked at whole, 1568 points on its long side: very small print on a large sheet may not be read. Zooming into a part of a page isn't there.
- Pepper sees the thing from its front, right side, above and at an angle: what is wrong at its back or left only shows in the pictures, not on the sheet.
- The rounds run in the page: closing the window or losing the connection ends them, and what was built is gone unless it was added.

**823. Balustrades, holes and raised floors: what isn't there** *(2 Jan 2027)*
- A raised floor and a hole are rectangles (a hole also round): other shapes are made of several. A raised floor can't be round, and two at different heights have no steps between them but their own.
- No ramp: a raised floor is got onto by steps only, and nothing says that a wheelchair can't.
- Stairs, lifts and doors start at the room's own floor, also where they stand on a raised one. What is a little over it (a door's sill, a skirting) is hidden behind it.
- One choice a side for the whole side: a gap in the middle of one is made with none there and two balustrades by hand.
- The designer's 3D room draws the rooms again while a hole or a raised floor is moved, so it follows the hand a moment later.
- Pepper puts none of these on a plan it reads off a drawing.
- Not tried on a real tablet.

**824. Several things at once: what can't be done yet** *(30 Dec 2026)*
- No lining up (left sides, middles) and no even spacing, no colour or size for all of them at once.
- No groups in groups, and a group has no name.
- What is picked together is on one level, but for a group that holds things of two.
- A box is drawn on the plan only, not in the 3D room, and there is no round handle to turn several: buttons turn them.
- Not tried on a real tablet: fingers were tried in the browser alone.

**835. Cold rooms: what isn't there** *(30 Dec 2026)*
- The temperature is what someone typed: it isn't read from the food safety checks or a sensor, and no staff member logs it.
- One door each, always open, hinged on the left as you face it. Two whose fronts face each other don't open into one another.
- A freezer that is added takes the side where it stands better, not always the one meant: move the two as a group.
- The room behind a door of the building (Cold room door in a plan's own walls) has no temperature: only the thing Cold room has.

**837. A neon sign from a picture: limits** *(30 Dec 2026)*
- Tried on three made-up pictures only: try real photos of signs and real logos, above all photos with lamps, reflections or a bright wall in them.
- Tubes are flat: from close by at the side they have no thickness. No wires, no board behind them, nothing that flickers.
- It hangs on a wall; for one in a window or from the ceiling its height is typed. The light of only three lamps falls on the room at once, though every sign shows its glow.
- A photo of a sign that is off isn't told apart from a drawing: mark it closely, or use the logo.
**836. Light that bounces: what isn't there** *(30 Dec 2026)*
- Not tried on a real tablet or with a graphics card: only measured with software drawing. If tablets drop to the second step of `LEVELS` at once, the mirror and the glow are what to make cheaper.
- What is picked in the designer throws no light of its own back and takes none away until it is let go of. People don't either.
- A little light gets through the corner of a closed room (about a fiftieth of what is outside): points on both sides of a wall light its faces. A cold room without a lamp isn't quite black.
- The glow of a lamp also falls over a real screen that hangs in front of it.
- The pictures in the list of things (`things/make`) and of a thing being built (`three/portrait.js`) are drawn with the old even light.

**842. The practice view: what isn't there** *(30 Dec 2026)*
- A real tablet can't be linked to a practice copy from the office any more: Store tech is always the live venue's. One linked before goes on working there. A training venue takes real tablets.
- A device added in practice has no way over to the live venue: only its place goes, and a real device is linked to it by hand.
- What goes over to the live venue is the floor plan. Boards, till layouts and settings changed in practice don't; most of those are the group's and are the same in both.
- What is different is told by things' ids: a plan started again from a file or a drawing reads as everything gone and everything new.
- The live restaurant's page doesn't say that the live layout has been changed since practice was last updated, only the date it was.

**844. Walls that lean: what isn't there** *(31 Dec 2026)*
- The store designer has no control for a wall's lean, nor for the colour of an upper floor from below (`under`). A plan that has them keeps them when its walls are moved, cut or turned.
- The plan (from above) shows a leaning wall's foot only, not how far its top stands out.
- What hangs on a leaning wall hangs straight, at its foot. Doors and windows in one go up with it but were tried only in the Arena's front.
- A plan made by Pepper from a drawing has straight walls.

**930. What people do with their hands: what isn't there** *(2 Jan 2027)*
- A cook's work isn't the order's: what they chop, fry or pack is always the same, whatever the kitchen is making. That waits for How we work's steps (`docs/PROCESS_FLOWS.md`).
- Nothing goes from one station to the next but a tray, and what is on it isn't what was made. The bags on the counter come by themselves.
- Ovens, fridges, warmers and cold rooms are looked at, not opened. A sink has no depth, so a plate goes through its rim.
- A pan's handle touches the apron as the cook comes up to a hob, and at the end of a long step an apron can reach the counter's edge.
- On a worktop with too little room for a board they wipe it; the store designer doesn't say so.
- Staff who walk about in the store designer's 3D room stand still and have no tools.
- Measured in software 3D only, not on a real tablet.

**935. Pieces of wall with a shape of their own: what isn't there** *(2 Jan 2027)*
- No doors or windows in one, and nothing hangs on one: a picture or a menu screen looks for a plain wall. An opening can be drawn as part of its shape from the front.
- It doesn't go along when a side of its room is pushed or a corner moved, as a wall does. It does when the whole room is moved.
- A gap is closed as the walls are then: after the leaning wall is moved, its piece is moved or fitted by hand.
- Tiles begin again at a piece: their joints don't go on from the wall beside it, but rows do line up by height.
- A balustrade round a hole doesn't know that it stands against one, and a raised floor doesn't lift one.
- Its shape from the front is changed in the panel only, not on the 3D picture.
- Pepper names one when it compares a practice layout, and puts none on a plan it reads off a drawing.
- A leaning wall still has no control for its lean (844).
- Which gap the owner meant isn't confirmed: read as the one beside the entrance, where the glass front leans away from the door. Not tried on a real tablet.
