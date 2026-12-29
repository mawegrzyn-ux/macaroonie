# The asset library for the store designer

The owner, 28 Dec 2026: "plan a large asset library for the restaurant builder. plan do not start work on it. workout
samples, where to get it. Also, plan for wall panels, tiles, etc." And the same day: "can you make the designer look like
the simulation, in addition to the simple plan."

**A plan, its questions answered (section 10). Step 1, building in 3D, is built (28 Dec 2026, `docs/RESTAURANT_SCENE.md` 13); nothing else is.** It goes with `docs/RESTAURANT_SCENE.md` (the plan's format is its section 4, the
designer its section 9). The samples were made outside the app and are on a page for the owner, not in the repository.

## 1. In short

- **About 200 things in 12 groups** (47 today) and **12 kinds of finish** for floors, walls, ceilings, worktops and seats.
- **Three ways to make them, each for what it does best.** Kitchen, counters and booths in code, as today: any size, and
  nothing to license. Loose, soft or grown things (chairs, plants, lamps, crockery) from free models. Tiles and panels
  painted from numbers: size, joint, pattern, colour.
- **Free sources first**: Poly Haven and ambientCG. Both are CC0, both say commercial use and passing the files on are
  allowed, and neither asks for credit. Nothing needs to be bought to start.
- **Real makers' models are out** unless the maker says yes in writing (section 5.3).
- **The designer gets a 3D view to build in**, drawn exactly as the live restaurant, beside the flat plan (section 2).
- About 9 to 13 hours of agent time in 7 steps, each useful alone (section 9). No new running service.

## 2. Designing in 3D, beside the plan

**Today** the designer has the floor from above to work on, and a small 3D picture beside it that can be turned and
tapped, but not worked in (`designer/Room3d.jsx`). It already draws with the live restaurant's own `three/world.js`, so
the look is there: the size, the light, the people and the building are what is missing.

**Built on 28 Dec 2026** as `docs/RESTAURANT_SCENE.md` 13 says; where the two differ, that one is right. A switch at the top, **Plan | 3D | Both**. The simple plan stays as it is.

| In 3D | How |
|---|---|
| Looks like the live restaurant | The same world, light, shade and quality levels, over the whole middle of the page. Staff stand at their places, still; **Hide people** takes them out |
| Add | Pick a thing from the pictures on the left; it appears in the middle of the view and is dragged into place |
| Move | Drag it on the floor. A 50 cm grid shows round it, and it sticks to walls, neighbours and the 5 cm grid by the same rule as on the plan (`moveTo()` in `shared/scene/edit.js`) |
| Turn, copy, remove | Buttons over the thing, and a round handle to turn it by 15 degrees |
| Hangs on a wall, stands on a counter | Dragged along the wall or the top, as `standsOn()` says |
| Change its look | Size, colours and material on the right (section 6) |
| Paint a wall or floor | Tap the wall or floor itself, then pick a finish (section 4) |
| Look round | Everything the live page has: turn, tilt, closer, walk inside, full screen |
| What is wrong | The thing is ringed in the late colour with its words, as on the plan |

**Both** puts the two side by side on a wide screen; under about 1100 px it is one or the other. In 3D the plan stays as a
small map in the corner, tapped to go to a place.

**What makes it hard, and the answer.** The 3D room is built again after each change, about a quarter of a second on the
Arena (outstanding 781). Dragging can't wait for that. So the picked thing is taken out of the joined room once and drawn
alone while it moves, and the room is joined again when it is let go: one rebuild and one Undo step a drag. A finger drag
on a thing moves the thing; on the floor it moves the view; the page scrolls beside the picture, not over it.

It needs nothing from the library, so it can be built first. It changes the same files as the session on several floors
(`claude/scene-levels`), so it waits until that one is merged.

## 3. What is in the library

Usual sizes in millimetres, width x depth x height. They are everyday trade sizes for the designer to start from, each
checked against two or three makers' published sizes when it is built; every thing can be resized. **Have**: offered
today. **Code**: built in code. **File**: a free model. A thing in several sizes or colours is one thing.

### Counters, tills and kiosks (quick service)
| Thing | Size | Made |
|---|---|---|
| Counter | 2400 x 600 x 950 | Have |
| Till | 500 x 480 x 430 | Have |
| Cabinet | 1200 x 600 x 900 | Have |
| Cash machine | 640 x 520 x 770 | Have |
| Kiosk | 450 x 200 x 1750 | Have |
| Two sided kiosk | 450 x 250 x 1750 | Have |
| Counter end with a lift-up flap | 800 x 600 x 950 | Code |
| Low counter for wheelchairs | 1200 x 600 x 750 | Code |
| Curved counter corner | 900 x 900 x 950 | Code |
| Glass food display, cold | 1200 x 700 x 1300 | Code |
| Glass food display, warm | 900 x 700 x 1300 | Code |
| Cake cabinet, upright | 700 x 700 x 1900 | Code |
| Collection shelf for delivery bags | 1200 x 400 x 1800 | Code |
| Number stand and tray stack | 450 x 350 x 300 | Code |
| Queue post and belt | 320 x 320 x 1000 | Code |
| Kiosk on a wall | 450 x 120 x 900 | Code |

### Screens
| Thing | Size | Made |
|---|---|---|
| Menu screens | 3300 x 80 x 620 | Have |
| Order number screen | 1000 x 60 x 570 | Have |
| Kitchen screen | 700 x 80 x 400 | Have |
| Video wall | 1360 x 70 x 1530 | Have |
| Menu board, printed | 1200 x 40 x 800 | Code |
| Pavement sign | 600 x 700 x 1100 | Code |
| Ticket printer | 150 x 200 x 150 | Code |

### Cooking
| Thing | Size | Made |
|---|---|---|
| Gas hob, 2, 4 or 6 burners | 900 x 770 x 900 | Have |
| Wok cooker, 1 to 3 woks | 1100 x 750 x 850 | Have |
| Fryer | 1000 x 840 x 900 | Have |
| Rice cooker | 560 x 480 x 415 | Have |
| Microwave | 510 x 430 x 310 | Have |
| Extraction hood | 2200 x 1200 x 560 | Have |
| Combi oven, 6 or 10 racks on a stand | 860 x 800 x 1780 | Code |
| Convection oven, counter top | 800 x 750 x 600 | Code |
| Range with oven | 900 x 800 x 900 | Code |
| Flat griddle | 800 x 700 x 300 | Code |
| Chargrill | 800 x 800 x 900 | Code |
| Contact grill (panini) | 570 x 430 x 220 | Code |
| Salamander grill | 600 x 450 x 450 | Code |
| Pizza deck oven, 1 or 2 decks | 1300 x 1100 x 1700 | Code |
| Conveyor pizza oven | 1900 x 1100 x 1250 | Code |
| Wood fired pizza oven, domed | 1700 x 1700 x 2000 | Code |
| Kebab grill, upright | 550 x 650 x 1050 | Code |
| Rotisserie | 1000 x 750 x 1700 | Code |
| Noodle boiler | 700 x 750 x 900 | Code |
| Bamboo steamer stack | 350 x 350 x 450 | Code |
| Teppan table with seats | 2400 x 1500 x 800 | Code |
| Induction hob, counter top | 330 x 420 x 100 | Code |
| Smoker or charcoal oven | 900 x 750 x 1700 | Code |

### Keeping warm and preparing
| Thing | Size | Made |
|---|---|---|
| Hot cupboard | 500 x 500 x 900 | Have |
| Fries station | 660 x 760 x 880 | Have |
| Heated shelf | 1500 x 400 x 600 | Have |
| Warming drawers | 700 x 700 x 1540 | Have |
| Round warmer | 460 x 460 x 260 | Have |
| Bench | 1500 x 760 x 900 | Have |
| Sauce table | 2000 x 800 x 900 | Have |
| Double shelf | 1500 x 400 x 370 | Have |
| Wall shelf | 1200 x 300 x 40 | Have |
| Rack on wheels | 1360 x 460 x 1800 | Have |
| Bain-marie | 1200 x 700 x 900 | Code |
| Heat lamps over a pass | 1200 x 300 x 600 | Code |
| Pizza prep counter with toppings | 2000 x 800 x 1450 | Code |
| Salad prep counter, chilled | 1400 x 700 x 850 | Code |
| Dough mixer, spiral | 500 x 800 x 1050 | Code |
| Planetary mixer | 550 x 600 x 1200 | Code |
| Dough roller | 600 x 450 x 750 | Code |
| Meat slicer | 550 x 500 x 450 | Code |
| Vegetable cutter | 350 x 350 x 600 | Code |
| Vacuum packer | 450 x 550 x 420 | Code |
| Butcher's block | 600 x 600 x 850 | Code |
| Pots, pans and knives on a rail | 1200 x 250 x 500 | Code |

### Cold and storage
| Thing | Size | Made |
|---|---|---|
| Fridge | 750 x 800 x 2000 | Have |
| Bottle fridge | 600 x 600 x 1900 | Have |
| Double door fridge or freezer | 1400 x 800 x 2000 | Code |
| Under-counter fridge, 2 or 3 doors | 1400 x 700 x 850 | Code |
| Chest freezer | 1250 x 700 x 850 | Code |
| Ice cream display | 1300 x 700 x 1250 | Code |
| Blast chiller | 750 x 750 x 1300 | Code |
| Walk-in cold room, panels and door | 2400 x 2400 x 2200 | Code |
| Ice machine | 500 x 600 x 800 | Code |
| Wire shelving, four shelves | 1200 x 500 x 1800 | Code |
| Dry store shelves with boxes | 1200 x 500 x 1800 | Code |
| Flour and rice bins | 400 x 700 x 700 | Code |
| Bread crates on a dolly | 700 x 600 x 1200 | File |
| Gas bottle | 340 x 340 x 550 | File |
| Staff lockers | 900 x 450 x 1800 | Code |
| Safe | 450 x 450 x 600 | Code |

### Washing, cleaning and toilets
| Thing | Size | Made |
|---|---|---|
| Sink | 1800 x 700 x 900 | Have |
| Hand basin | 400 x 400 x 300 | Have |
| Dishwasher | 660 x 660 x 820 | Have |
| Bin | 400 x 400 x 800 | Have |
| Round bin | 420 x 420 x 800 | Have |
| Pass-through dishwasher with tables | 2400 x 750 x 1500 | Code |
| Pre-rinse sink with spray arm | 1200 x 700 x 1600 | Code |
| Glasswasher | 460 x 520 x 700 | Code |
| Mop sink | 500 x 600 x 600 | Code |
| Mop bucket and wringer | 400 x 600 x 900 | Code |
| Waste station for guests, two or three holes | 1000 x 550 x 1250 | Code |
| Large wheeled bin | 580 x 740 x 1070 | Code |
| Soap and towel holder | 300 x 130 x 400 | Code |
| Toilet | 370 x 680 x 800 | Code |
| Urinal | 360 x 320 x 600 | Code |
| Wash basins in a row, with mirror | 1400 x 500 x 1900 | Code |
| Toilet cubicle walls and door | 900 x 1500 x 2000 | Code |
| Accessible toilet set with rails | 1500 x 2200 x 1200 | Code |
| Baby changing table | 860 x 550 x 500 | Code |
| Hand dryer | 300 x 200 x 350 | Code |

### Bar and coffee
| Thing | Size | Made |
|---|---|---|
| Drinks machine | 500 x 550 x 720 | Have |
| Drinks tower | 230 x 260 x 520 | Have |
| Milkshake machine | 420 x 500 x 760 | Have |
| Coffee machine, 1 to 3 groups | 740 x 520 x 530 | Code |
| Coffee grinder | 200 x 380 x 600 | Code |
| Bean to cup machine | 320 x 480 x 750 | Code |
| Filter coffee machine | 200 x 400 x 450 | Code |
| Bar counter with foot rail | 2400 x 700 x 1100 | Code |
| Back bar with bottles | 2400 x 400 x 2200 | Code |
| Beer taps | 400 x 200 x 500 | Code |
| Bar sink and speed rail | 1000 x 550 x 850 | Code |
| Wine rack, on a wall | 1000 x 300 x 1800 | Code |
| Wine bottles | 300 x 80 x 330 | File |
| Glass rack, hanging | 1200 x 350 x 400 | Code |
| Blender | 200 x 230 x 450 | Code |
| Juice press | 400 x 400 x 750 | Code |
| Bubble tea sealer and shaker | 450 x 450 x 600 | Code |
| Cups, saucers and jugs | 400 x 300 x 200 | File |

### Seating
| Thing | Size | Made |
|---|---|---|
| Round table | 700 x 700 x 750 | Have |
| Stool | 380 x 380 x 460 | Have |
| Long seat | 2000 x 500 x 450 | Have |
| Round seat | 2000 x 2000 x 450 | Have |
| Square and long tables, for 2 to 8 | 1200 x 750 x 750 | Code |
| High table | 700 x 700 x 1070 | Code |
| Shared long table | 2400 x 900 x 750 | Code |
| Window bar | 2000 x 400 x 1050 | Code |
| Booth, one side | 1300 x 620 x 1150 | Code |
| Booth, two sides with its table | 1300 x 1800 x 1150 | Code |
| Corner booth | 1800 x 1800 x 1150 | Code |
| Banquette along a wall, any length | 3000 x 620 x 1050 | Code |
| Wooden chair | 430 x 480 x 850 | File |
| Upholstered chair | 430 x 580 x 970 | File |
| Metal chair | 450 x 500 x 850 | Code |
| Moulded plastic chair | 470 x 520 x 800 | Code |
| High stool, with and without a back | 460 x 470 x 1020 | File |
| Armchair | 820 x 800 x 850 | File |
| Sofa | 1800 x 820 x 710 | File |
| Low table | 1200 x 600 x 390 | File |
| High chair for a child | 500 x 500 x 750 | Code |
| Outdoor table and chairs | 780 x 1830 x 860 | File |
| Picnic table | 2240 x 1800 x 750 | File |
| Parasol with its base | 3000 x 3000 x 2600 | Code |
| Patio heater | 500 x 500 x 2200 | Code |

### Lighting
| Thing | Size | Made |
|---|---|---|
| Globe pendant | 430 x 430 x 950 | File |
| Metal shade pendant | 550 x 550 x 1350 | File |
| Cone, dome and bell pendants | 350 x 350 x 900 | Code |
| Row of pendants on a bar | 1500 x 200 x 900 | Code |
| Track with spots | 2000 x 100 x 200 | Code |
| Ceiling panel, 600 by 600 | 600 x 600 x 40 | Code |
| Long tube light | 1500 x 100 x 90 | Code |
| Wall light | 270 x 140 x 430 | File |
| Festoon lights | 4000 x 50 x 300 | Code |
| Lit line under a shelf or counter | 2000 x 20 x 15 | Code |
| Table lamp | 180 x 180 x 350 | Code |
| Chandelier | 900 x 900 x 800 | File |

### Signs, decor and plants
| Thing | Size | Made |
|---|---|---|
| Sign | 1000 x 50 x 250 | Have |
| Coloured panel | 1200 x 40 x 2600 | Have |
| Plant | 400 x 400 x 1100 | Have |
| The group's logo on a wall, flat or lit | 1200 x 60 x 500 | Code |
| Neon words | 1000 x 50 x 400 | Code |
| Hanging sign | 600 x 60 x 600 | Code |
| Framed picture | 600 x 30 x 800 | Code |
| Mirror | 800 x 30 x 1200 | Code |
| Wall clock | 320 x 50 x 320 | File |
| Tall plant | 590 x 640 x 1350 | File |
| Small plant on a table | 170 x 190 x 270 | File |
| Hanging plant | 400 x 400 x 700 | Code |
| Planter box | 910 x 410 x 430 | File |
| Green wall | 1200 x 150 x 2000 | Code |
| Half-height divider, wood, glass or plants | 1500 x 150 x 1200 | Code |
| Slatted screen | 1200 x 60 x 2200 | Code |
| Rug | 2000 x 1400 x 10 | Code |
| Wood stack | 800 x 350 x 1000 | Code |
| Shelf with books and jars | 1000 x 250 x 2000 | File |

### Doors, windows and the building
| Thing | Size | Made |
|---|---|---|
| Sliding doors | 2000 x 140 x 2300 | Have |
| Door | 900 x 50 x 2100 | Have |
| Column | 300 x 300 x 3000 | Have |
| Door mat | 1800 x 1200 x 8 | Have |
| Glass door, one or two | 1000 x 60 x 2200 | Code |
| Kitchen swing door with a round window | 900 x 50 x 2100 | Code |
| Window | 1200 x 120 x 1200 | Code |
| Shop front, glass from floor to top | 3000 x 100 x 2600 | Code |
| Serving hatch | 1200 x 150 x 1000 | Code |
| Roller shutter | 2000 x 250 x 2400 | Code |
| Strip curtain | 900 x 50 x 2100 | Code |
| Awning | 3000 x 1200 x 600 | Code |
| Radiator | 1000 x 100 x 600 | Code |
| Air conditioning unit, wall or ceiling | 900 x 220 x 300 | Code |
| Air duct, round or square | 2000 x 350 x 350 | Code |

Looks of stairs, lifts and escalators (wood, steel, stone; glass or steel rails) are offered to the session that builds
them, and aren't counted here.

### Safety
| Thing | Size | Made |
|---|---|---|
| Fire extinguisher | 170 x 170 x 560 | File |
| Fire blanket | 180 x 60 x 300 | Code |
| Fire alarm button | 90 x 60 x 90 | Code |
| Exit sign, lit | 350 x 50 x 180 | Code |
| First aid box | 350 x 120 x 260 | Code |
| Wet floor sign | 300 x 360 x 630 | File |
| Hand washing notice | 210 x 5 x 300 | Code |
| Smoke detector | 110 x 110 x 50 | Code |
| Security camera | 120 x 250 x 120 | Code |

### Counts

| Group | Have | Code | File | All |
|---|---|---|---|---|
| Counters, tills and kiosks | 6 | 10 |  | 16 |
| Screens | 4 | 3 |  | 7 |
| Cooking | 6 | 17 |  | 23 |
| Keeping warm and preparing | 10 | 12 |  | 22 |
| Cold and storage | 2 | 12 | 2 | 16 |
| Washing, cleaning and toilets | 5 | 15 |  | 20 |
| Bar and coffee | 3 | 13 | 2 | 18 |
| Seating | 4 | 13 | 8 | 25 |
| Lighting |  | 8 | 4 | 12 |
| Signs, decor and plants | 3 | 11 | 5 | 19 |
| Doors, windows and the building | 4 | 11 |  | 15 |
| Safety |  | 7 | 2 | 9 |
| **All** | **47** | **132** | **23** | **202** |

Which kind of restaurant needs what: **quick service** is covered by the first four groups, booths and the guests' waste
station; **a cafe** by Bar and coffee, the glass displays and soft seats; **casual dining** by booths, the bar, pendants
and dividers; **pizza** by the deck, conveyor and domed ovens, the mixer and the prep counter; **Asian kitchens** by the
woks, noodle boiler, steamers, rice cooker and teppan table. When a plan is started the kind of restaurant is asked, and
its things come first in the list.

## 4. Tiles, wall panels and other finishes

The kinds painted from numbers are built (28 Dec 2026; `docs/RESTAURANT_SCENE.md` 14). Different from below: a wall has one
`band` by height and is split for a part of its length, not up to 6 parts; a plan has at most 16 finishes of its own; tiles start
at a corner only. Not built: zellige, penny round, patterned cement, chevron, dark block, corner guards (outstanding 798).

### 4.1 The finishes

| Kind | Choices | Usual sizes (mm) | Made |
|---|---|---|---|
| **Wall tiles** | Metro, square, tall stacked, hexagon, penny round, zellige | 150 x 75, 200 x 100, 100 x 100, 150 x 150, 50 x 200, hexagon 60 | From numbers. Zellige from a picture |
| **Floor tiles** | Square, plank, hexagon, checkerboard, quarry, anti-slip kitchen, patterned cement | 300, 600 and 600 x 1200, plank 200 x 1200, quarry 150, cement 200 | From numbers. Patterns from a drawing in code |
| **Floors without joints** | Terrazzo, polished concrete, resin, vinyl, carpet tile | Repeat of 1 to 2 m | From a picture, colour changed |
| **Wood floors** | Plank, herringbone, chevron, parquet | Plank 180 wide, herringbone 90 x 600 | Laid from numbers with a wood picture |
| **Timber on walls** | Slats, tongue and groove, wide boards, ply sheet | Slat 27 with 13 between, board 95, sheet 1220 x 2440 | From numbers with a wood picture |
| **Wall cladding** | Stainless steel sheet, white hygienic plastic, tiled look sheet, both with joint strips | Sheet 1220 x 2440, strip 30 | From numbers |
| **Brick and stone** | Red, white painted, dark; block; stone | Brick 215 x 65, joint 10 | From numbers; worn ones from a picture |
| **Plaster and paint** | Any colour, plain or limewash | None | In code, as today |
| **Wallpaper and pictures** | The group's own picture or pattern from Media, repeated or one large one | Repeat typed in cm | The group's file |
| **Trims** | Skirting, dado rail, tile edge strip, cove, corner guards | Skirting 100, rail 70, guard 50 x 50 x 1200 | In code |
| **Ceilings** | None (as today), plaster, grid of panels, open with ducts, slats, baffles, clouds | Panel 600 x 600, baffle 40 x 200 | In code |
| **Worktops and seats** | Marble, granite, wood block, laminate, steel; leather, fabric, vinyl, plain, buttoned or fluted | Top 40 thick | In code with a picture |

Ceilings are seen only from inside (walking or flying); from above they are left out, as a wall is from behind.

### 4.2 Painted from numbers

The samples show why this is the way for tiles. One painter takes: the tile's width and height, the joint, the bond
(brick, stacked, a third, herringbone, checkerboard), the tile's and joint's colour, how much one differs from the next,
how shiny it is and how rounded the edge. It makes the colour, the relief and the shine, as `tiles()` in
`three/materials.js` does today with fixed tables.

- Every real tile size, in every colour, with no file, no download and no licence.
- The group's colour is exact, which a photographed tile's never is.
- `FLOORS` and `WALLS` become lists of such numbers. The names in saved plans (`stone`, `tile`, `green`, `brick`...) stay
  as ready made entries, so a saved plan looks the same.

Pictures (ambientCG, Poly Haven) are for what numbers draw badly: wood, terrazzo, leather, fabric, worn brick.

### 4.3 True size, joints and colour

- A finish knows how many metres its picture covers (`across`), and that is always a whole number of tiles, so the size
  is right on every face and the joints meet at the repeat. `lay()` in `room.js` does this already.
- Tiles start at a corner by default, or in the middle of the wall with equal cuts at both ends, as a tiler would.
- A floor is laid straight, at 45 degrees or at the room's own angle: a `turn` on the finish.
- A 2 mm joint is thinner than a point of the picture from above. It fades into the tile's colour, which is right; from
  inside it is sharp.
- **Slats and other fine rows shimmer from above when they are real shapes** (seen in the samples at normal sharpness).
  They are painted flat with relief, and are real shapes only on small screens and dividers.
- A picture is stored with its own colour taken out where it will be recoloured (leather, fabric, painted wood), or a green
  seat comes out brown. The booth in the samples was done this way.

### 4.4 How one is chosen

Tap a floor, a wall or a thing, then pick. In the list each finish is a real swatch, with its size in words ("Metro tile,
15 x 7.5 cm").

| Where | What is offered |
|---|---|
| A room | Its floor, all its walls at once, its ceiling, its trims |
| One wall | Its own finish in place of the room's |
| **Part of a wall** | Up to a height (tiles to 120 cm, paint above, a rail between), or from here to there along it (a splashback behind the cookers). Up to 6 parts a wall |
| A zone of floor | As today, with any finish and a trim where two meet |
| A thing | The parts it says can change: top, front, frame, seat |

**The group's colours.** Beside the plain colours the picker shows the brand's own from Brand & theme. Picking one saves
"the main brand colour", not the number, so a rebrand recolours the restaurant too. Fixed colours stay fixed.

## 5. Where to get it

Licence pages were opened and read on 28 Dec 2026 unless it says otherwise. This is a reading of the terms, not legal
advice: before money is spent, or a file from outside the CC0 list is used, somebody should confirm it.

### 5.1 Free

| Source | Licence and what it says | In a product, sent to a browser | Credit | What it has for us |
|---|---|---|---|---|
| [Poly Haven](https://polyhaven.com/license) | CC0. "You can redistribute them, share them around, include them when sharing your own work, or even in a product you sell" | Yes | None | 522 models, 878 surfaces (its lists, 28 Dec). Very good and realistic. Chairs, stools, sofas, lamps, plants, crates, extinguisher. Hardly any commercial kitchen. Detailed: must be shrunk 4 to 30 times |
| [ambientCG](https://docs.ambientcg.com/license/) | CC0. "You can include the raw files in your project, for example a video game" | Yes | None | Surfaces: 222 hits for tiles, 146 bricks, 80 planks, 28 terrazzo, 50 leather, 107 fabric, 218 metal |
| [Kenney](https://kenney.nl/support) | CC0. "You're free to use them, even in commercial projects" | Yes | None | Furniture kit (140), food kit (200). Simple toy look: doesn't fit beside our people |
| KayKit restaurant pack, Quaternius | CC0 by what searches show; **their own pages couldn't be opened** | Likely | None | Toy look too |
| Made in code, as today | Ours | Yes | None | Exact sizes, any colour, tiny. Slow for soft or grown things |

[CC0](https://creativecommons.org/publicdomain/zero/1.0/) gives up the author's copyright only: "In no way are the patent
or trademark rights of any person affected". So each model is looked over for badges, labels and a real product's shape.
The Poly Haven lists are free to read by anyone, with a name in each request ([its terms](https://github.com/Poly-Haven/Public-API/blob/master/ToS.md));
we would take the files once and serve our own copies.

### 5.2 Paid

| Source | What decides it | For us |
|---|---|---|
| [CGTrader](https://www.cgtrader.com/pages/terms-and-conditions) (Royalty Free) | 21A.2 allows use "as part of a creative tool's bundled end-user asset library". 21A.3 asks for "all commercially reasonable measures to prevent the end user from gaining access": a format of our own or encryption | **Yes, with work.** The best paid choice. Never in a public repository. Each model shows its own licence: only Royalty Free. Prices are each seller's; the page we tried didn't open |
| [Fab](https://www.fab.com/eula) (Epic) | Summary: may "commercially distribute your Projects with the Fab assets incorporated"; may not "redistribute the asset for free on a standalone basis or allow others to do the same". **The full terms, which bind, didn't open** | Unclear for a designer. Ask first |
| [TurboSquid](https://www.turbosquid.com/help/en/articles/9937423-royalty-free-license-faq) | Models must be "in proprietary format" and the software must have "no functionality for end users to import any open 3D file format or export any 3D model"; virtual worlds: "Generally, no" | **No** |
| Synty | Page refused to open. A search result of its terms says assets may be used in a tool for making content only if you are **not** the tool's developer | Likely no. Its look (flat, chunky) isn't ours either |
| Sketchfab, Unity Asset Store, Envato, Textures.com | Not opened, or empty when opened | Not judged |
| A 3D artist | A contract that hands over all rights, source files included | **Yes, the cleanest paid way.** Adverts seen in a search ask about $50 to $100 a simple thing. Weak evidence: get three quotes on one brief |

### 5.3 Real makers' models (ovens, coffee machines, tiles)

Not without a written yes. [BIMobject](https://business.bimobject.com/terms-of-service-eula), the largest library of
makers' files, allows downloads "solely for your own personal use (and not for any commercial purposes or to make a
profit)", beside allowances for building projects and study. SketchUp's 3D Warehouse, NBS Source and the catering CAD
libraries couldn't be opened.

A product's shape is protected too, whoever drew the model: in the UK
[automatically, for 10 years from first sale or 15 from its creation](https://www.gov.uk/unregistered-designs), whichever
ends first, and [up to 25 years when registered](https://www.gov.uk/register-a-design). So our own things are **ordinary
ones of their kind, never a copy of one model, with no badge**.

If a real one is wanted (a partner's oven, say), ask the maker's marketing team in writing for: use of the model and
name in commercial software; changing and simplifying it; sending it to browsers; every country; no end date, or what
happens at the end; who checks how it looks. Makers often like being seen, so it may be worth asking later.

### 5.4 Made by AI

| Tool | Terms | Cost |
|---|---|---|
| [Tripo](https://www.tripo3d.ai/pricing) | [Its terms](https://www.tripo3d.ai/terms) 5.2.2: rights in paid output "belong to you or the person who lawfully holds the relevant intellectual property rights"; paid models are private, and not used for training. Free ones are public, and marked non-commercial on the price page | $20 a month: 3,000 credits, about 200 models, $0.16 each by its own count |
| Meshy | Pages refused to open. Search results say paid output is yours and free output is CC BY | About $20 a month, second hand |
| [TRELLIS](https://github.com/microsoft/TRELLIS) (Microsoft) | MIT for the models and most code; two parts have other terms | Free; needs a graphics card with 16 GB |
| [Hunyuan3D](https://github.com/Tencent-Hunyuan/Hunyuan3D-2/blob/main/LICENSE) (Tencent) | Its licence "does not apply in the European Union, United Kingdom and South Korea" | **No** |

Not tried: an account is needed. Worth one month's trial for odd things no free source has, never from a photo of a real
product. What they make is usually heavy and untidy, and needs the same shrinking.

### 5.5 Which for what

1. **Code** for the kitchen, counters, booths, tables, doors and toilets: more than four in five of the new things. No free source has a
   commercial kitchen, and these must fit any size.
2. **Poly Haven** for chairs, soft seats, lamps, plants and small dressing.
3. **Numbers** for tiles and panels, **ambientCG and Poly Haven** pictures for wood, terrazzo, leather and fabric.
4. **An artist or CGTrader** only for gaps that show after step 6.

## 6. How it works

Built as `docs/RESTAURANT_SCENE.md` 15 says (28 Dec 2026). Different from below: the files are a small format of our own, not GLB
(no decoder to load); each model has a material of its own; the pictures are one sheet; **Just used** isn't built.

### 6.1 Files

| | |
|---|---|
| Models | GLB with meshopt compression, pictures inside as WebP, 512 px at most. three.js reads both with the loader and decoder it ships (no new dependency) |
| Surfaces | WebP: colour at 1024, relief and shine at 512; colour at 512 for things |
| Made | Offline by a script, as `people/make/` is, never by the build: join, simplify to the budget, set true size, front along +z, foot at 0, shrink pictures, write the register's figures |
| Kept | `admin/src/components/scene/things/files/`, imported by address, so each has its fingerprint in its name and a browser keeps it for good. Not in the service worker's list (`globPatterns` takes neither kind) |
| Fetched | Only what the open plan uses, a few at a time. Until one is here its plain box is drawn; if it can't be fetched the box stays, and the page works |

Bought files can't go in the repository while it is public. They would need the repository private first, and a
wrapped format, as CGTrader asks.

### 6.2 Budgets

| For | Most |
|---|---|
| A chair or stool (there are many) | 1,000 triangles, 70 KB |
| A usual thing | 3,000 triangles, 120 KB |
| One large showpiece or plant | 6,000 triangles, 260 KB, and 4 different ones a plan |
| A surface | 180 KB |
| All files one restaurant fetches, the people's 3.3 MB apart | 5 MB, about 35 different models and 10 surfaces |
| Everything drawn at once, 8 people included | 400,000 triangles (about 120,000 today) |
| Pictures on the graphics card, the people's 60 MB apart | 96 MB: about 36 different model looks |

Measured on the samples: the same chair at 22,013, 2,500 and 1,000 triangles can't be told apart at the size it is seen.
**For modern devices** (the owner's word). Taken here as a tablet, phone or laptop about three years old or newer: 30
frames a second at full quality. An older one isn't aimed for, but still opens the page: it steps down through the
quality levels as today. **The last three rows are aims, not measurements**: step 3 times them on a real modern tablet and
sets the real figures.

**How it stays fast.** Today everything of one material is joined into one shape, about thirty to draw. Files would break
that if each brought its own material. So all models share one: their pictures are layers of one stack, as the people's
are, and each point says which layer is its own. A thing used many times (chairs) is drawn as copies of one shape. A
device that is slow gets shapes a third the size first, then loses decor marked as such, then shadows.

### 6.3 In the designer

- The list on the left is pictures, not words: made by a script from the things themselves, one small WebP each, about
  1 MB for all and fetched as they scroll into view.
- **Search** by name and by other words for it ("cooker" finds hob and range; "sofa" finds booth and banquette), in one
  list in `shared/scene/things.js`. Groups under it, with **Used here** and **Just used** first.
- A thing says what can change: its sizes with least and most, its sorts (a coffee machine's 1, 2 or 3 groups), and its
  parts to colour (seat, frame, top). A model from a file changes size within 20% each way; more would look stretched.
- **Seats come with a table**: a table says how many and of which chair, as one thing on the plan. A restaurant of 80 seats
  stays far under the 400 things a plan may hold.
- **Styles** (built, `shared/scene/styles.js`): one tap dresses the whole room, such as "Diner", "Coffee house", "Fast food" or "Trattoria". A
  style is only a set of finishes and swaps, and Undo takes it back.

### 6.4 What a plan stores

```js
{ id: 'table-3', kind: 'roundTable', spot: [3300, 6300], size: [800, 800], z: [0, 750],
  options: { seats: 4, chair: 'chair-upholstered', look: { top: 'oak', base: 'brand:main' } } }

walls: [{ line: [...], finish: 'cream', parts: [
  { up: [0, 1200], finish: { sort: 'tile', size: [150, 75], joint: 2, bond: 'brick', colour: 'brand:main', grout: 0xd8d2c4 } },
  { up: [1200, 1240], trim: 'oak' } ] }]
```

Names and numbers only: never a file's address, never a file. `checkPlan()` checks each new field (sizes from 10 to
3,000 mm, at most 24 different finishes and 6 parts a wall), as a wrong value stops the page for everyone at the venue.

**When something in the library changes**

- A better drawing of the same thing at the same size: every plan has it, nothing to do.
- Another shape or size: a new name. The old one goes on being drawn in plans that have it, and is no longer offered.
- A thing is never deleted, and a test holds the list of names so none can go. An unknown name is drawn as a plain box, as
  today, never an error.
- If a licence is ever lost, the name stays and its drawing is swapped for one of ours.

### 6.5 A group's own files

- **Pictures: yes**, in step 5. A logo, a framed picture, a wallpaper, from Media, where uploads are already checked.
- **3D models: not yet.** A stranger's model is a file to be read safely, may be huge, comes in any scale and facing, and
  we'd be serving something whose rights nobody checked. Look again when a real group asks. A model added by a platform
  admin through the usual script covers a one-off.

### 6.6 The licence register

`things/register.json`, one entry a file: name, source and its address, author, licence and the page it was read on with
the date, the original's and our file's fingerprint, triangles, size, what we changed, and for a bought one who holds the
receipt (never the receipt or a price). A test among the shared ones, which CI runs already, fails when:

- a file has no entry, or an entry no file, or the fingerprint isn't the file's;
- the licence isn't on the allowed list (CC0 1.0, made by us; a bought one only once 6.1 holds);
- a file is over its budget, or a name in the list of names has gone.

Help lists where the free files come from. No licence asks for it; it is good manners and costs a line.

### 6.7 Adding a thing

In code: a builder in `kinds.js` or a file beside it, its line in `things.js`, its words for the search, a picture made by
the script, a look on both ready made plans. From a file: read the licence, a line in the script's list (source, budget,
size, front), run it, look at it for badges, writing and scale, commit the file, its picture and its entry together. The
samples show why the look matters: the free extinguisher stands on a base with Korean words, and a lamp lost its cable
when it was made too small.

## 7. The samples

Fifteen, on the owner's page beside what the app draws today, all in the app's own light with its own drawing code (as in
pull request 780). Sizes are after shrinking; "before" is the download at its smallest pictures (1K).

| | Sample | Source | Licence | Triangles | File, before to after |
|---|---|---|---|---|---|
| 1 | Upholstered chair | Poly Haven, `dining_chair_02` | CC0, no credit asked | 22,013 to 1,000 | 899 KB to 66 KB |
| 2 | High stool | Poly Haven, `metal_stool_03` | CC0, no credit asked | 6,576 to 1,500 | 2,236 KB to 105 KB |
| 3 | Booth, any colour | Code; ambientCG `Leather035A` and Poly Haven `oak_veneer_01` surfaces | Ours; CC0, no credit asked | 876 | 112 and 69 KB for the surfaces |
| 4 | Combi oven on a stand | Code | Ours | 1,120 | None |
| 5 | Coffee machine, 2 groups | Code | Ours | 4,252 (cups included) | None |
| 6 | Globe pendant | Poly Haven, `modern_ceiling_lamp_01` | CC0, no credit asked | 5,602 to 2,758 | 426 KB to 67 KB |
| 7 | Tall plant | Poly Haven, `potted_plant_01` | CC0, no credit asked | 176,226 to 5,722 | 6,177 KB to 254 KB |
| 8 | Fire extinguisher | Poly Haven, `korean_fire_extinguisher_01` | CC0, no credit asked | 9,913 to 1,494 | 1,580 KB to 174 KB |
| 9 | Metro tile, 150 x 75, white and a brand green | Numbers | Ours | A flat wall | None |
| 10 | Tall stacked tile, 50 x 200 | Numbers | Ours | A flat wall | None |
| 11 | Slatted oak panel, 27 and 13 | Numbers, with Poly Haven `oak_veneer_01` | Ours; CC0, no credit asked | Drawn as real slats here; flat with relief in the app | 1,945 KB to 125 KB |
| 12 | Stainless cladding, 1200 sheets | Numbers, with ambientCG `Metal009` | Ours; CC0, no credit asked | A flat wall and its strips | 1,873 KB to 50 KB |
| 13 | Terrazzo floor | ambientCG, `Terrazzo013` | CC0, no credit asked | A flat floor | 2,119 KB to 130 KB |
| 14 | Hexagon floor, 60 | ambientCG, `Tiles071` | CC0, no credit asked | A flat floor | 3,088 KB to 139 KB |
| 15 | Old red brick | ambientCG, `Bricks104` | CC0, no credit asked | A flat wall | 1,595 KB to 106 KB |

The models are pictured as shrunk. The surfaces are pictured from the 1K download, and "after" is what 6.1 makes of them.

What they showed:

- Code and free models sit well together under one light. The free ones are a clear step up for chairs, plants and lamps.
- A finish changes a room more than furniture does, and costs least. Hence the order in section 9.
- Shrinking is safe down to about 1,000 triangles for a chair; plants need 5,000.
- Every free model must be looked at by a person.

## 8. Costs

| | |
|---|---|
| To start | Nothing to buy |
| Running | No new service. A visitor fetches up to 5 MB once for a restaurant, then their browser keeps it |
| Repository | About 10 MB more in all, at the counts above |
| If wanted: AI trial | $20 for one month |
| If wanted: ten showpieces by an artist | About $500 to $1,000 on the adverts seen; quotes first |

## 9. Steps

Agent time with checks, by what the last scene steps took (`docs/claude/estimates.md`). Each is a pull request; add about
30 minutes each for CI and the merge.

| Step | What ships | Agent time |
|---|---|---|
| 1. Design in 3D (built 28 Dec 2026) | Section 2: Plan, 3D or Both; add, drag, turn and copy in the 3D room, with people. After several floors is merged | 60 to 90 min |
| 2. Tiles, panels and paint (built 28 Dec 2026) | 4.1's kinds that come from numbers, for a room's floor, a wall and part of a wall; brand colours; trims. No files at all | 75 to 120 min |
| 3. The library itself (built 28 Dec 2026) | The list with pictures and search, looks to choose, the loader, the script, the register and its test, and the first 10 files: chairs, stools, plants, lamps. Timed on a modern tablet | 75 to 120 min |
| 4. Seating, lighting and coffee (built 28 Dec 2026) | Booths, banquettes, tables with their seats, pendants, the coffee bar | 75 to 120 min |
| 5. Finishes from pictures (built 29 Dec 2026) | Wood, terrazzo, leather, fabric; worktops and seats; ceilings; a group's own pictures and logo | 60 to 90 min |
| 6. The full kitchen (built 29 Dec 2026) | The rest of Cooking, Preparing, Cold and Washing, in code | 90 to 120 min |
| 7. The rest, and styles (built 29 Dec 2026) | Doors and windows, toilets, bar, signs, safety, outdoor; one-tap styles | 90 to 120 min |

Steps 1 and 2 stand alone and need no decision about files. Doors and windows that cut a hole in a wall need the
designer's second version (outstanding 781).

## 10. Decided by the owner (28 Dec 2026)

| | Question | Answer |
|---|---|---|
| 1 | What first? | Designing in 3D ("Yes to 3D first"), then tiles and panels. Built on the several floors branch, on the owner's "Start on that branch" |
| 2 | The look | Realistic, as the samples |
| 3 | Buy anything now? | No. Free files and code first, then see what is missing after step 6 |
| 4 | Real makers' equipment? | No. Ordinary ones with no badge, until a maker agrees in writing |
| 5 | Groups' own 3D models? | Not yet. Their own pictures and logo, yes |
| 6 | Which tablet sets the limits? | "Plan for modern devices": section 6.2 |

## 11. What couldn't be checked

- Refused or empty from here: Synty, Meshy, KayKit, Sketchfab, SketchUp's 3D Warehouse, TurboSquid's licence page (its
  questions page opened), Fab's full terms, a CGTrader price. Not tried again: they turned an automatic visit away.
- Not on the allowed hosts, so not opened: Quaternius, NBS Source, the catering CAD libraries, Unity, Envato, Textures.com,
  Hyper3D, Stability.
- No AI tool was tried, and nothing was timed on a real tablet.
- Sizes in section 3 are usual trade sizes, not yet checked against makers' sheets.
