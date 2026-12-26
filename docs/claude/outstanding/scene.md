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
- A plan is made as a file elsewhere; the page can't draw or change one.
- A place can't be kept empty on purpose: with none picked it shows the next device of its kind.
- Equipment has no links yet (a fridge to its temperature log, a fryer to its kitchen station): step 2.
- Saving a plan is last one wins: two people saving at once keep the later one. The one before can't be brought back.
- A browser that opened a plan in the first version still holds it in `localStorage` (`maca_scene_plan_<venue id>`); nothing reads it.

**780. The 3D picture's limits** *(25 Dec 2026)*
- Not tried on a real tablet or phone: speed, pinch and drag there are for the owner to look at. The levels it steps down by are in `LEVELS` (`three/world.js`).
- The people are plain figures made in code. Ready-made models with their own movements would look better, and need a licence and files to load.
- Cooks on the same round can stand in one another.
- A till or kiosk that is on shows plain buttons, not its own screen (step 2).
- Lamps, food and boxes on shelves are dressing: they stand for nothing at the venue.
- The room is built with a sun and at most 3 lamps, whatever the plan has.
- Every group is offered the Arena plan, not only the one whose restaurant it is.

**781. Waiting on the owner: the store designer** *(25 Dec 2026)*
- Scoped (`docs/RESTAURANT_SCENE.md` section 9), not built.
- Until the designer is there, a kiosk or its second side is added in the plan's file (`options.sides`).
- The Arena plan's heights are mostly estimates, and its tables and kiosks stand where they were placed by eye. A venue that saved the first, half plan keeps it until Use the Arena plan is saved again; its links hold.

**782. What switching devices on left** *(25 Dec 2026)*
- What a copy into a practice group leaves out (`practiceCopy.js`): recipes and stock, promotions, loyalty and vouchers, the website and brand, uploaded fonts (a kiosk design with one shows another), receipt and ticket designs, printers, menu screens. A menu removed in the real group stays in the practice one. Pictures are shown from the real group's files.
- Menu screens can't be switched on: the player (`screen/`) has a store of its own (section 8, d).
- A kitchen screen that wasn't copied has no stations picked when it is linked: set them in Store tech, Kitchen screens.
- The link to a device lasts 12 hours. One left on longer goes on working, but shows nothing if its page loads again: switch it off and on.
- A practice group's emails say they were sent (provider `practice` in the email log). Its report schedules, tasks and platform figures run as any group's (`sim.md` 223).
- Up to a whole floor of apps can run at once in one browser; how many a tablet takes was not measured.
