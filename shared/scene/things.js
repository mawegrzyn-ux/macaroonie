// The things the store designer offers (docs/RESTAURANT_SCENE.md 9), each at
// its usual size: { key, kind, name, size: [along its front, front to back],
// z: [bottom, top], ... } in millimetres. How a kind looks is three/kinds.js
// (the office's); what a kind takes as a device is places.js.
//
//   on: 'wall'  hangs on a wall, its back to it
//   on: 'top'   stands on a counter or a bench: its height comes from it
//   solid: false  nobody walks round it
//   on: 'ceiling'  hangs from its level's ceiling, on a cable, or right under it (flush: true)
//   seats       a table takes them (seats.js): 'round' it, 'round about' its sides, or at its 'front' alone
//   sort: '4'   one of several sorts of a kind, with `called` the name they share
//   options.words  what a sign says, where it has any
//   words       what else people call it, for the search (findThings())
//   parts       what can have a colour of its own: { key: [what it is called, 'wood' when woods suit it] },
//               kept in options.look as { key: colour }, a colour as a finish has one (finishes.js)
//   made        a group's own, of simple shapes: not in this list but in the group's (made.js)
//   model       a group's own 3D model, from a file it gave (model.js): in the group's list too
//   file: true  drawn from a file (the office's scene/things): FLEX is how far its size may go
//
// A kind is never taken away or given another shape: plans have it. One that is
// no longer offered goes from here and is still drawn.

import { NEON_KIND, neonOf } from './neon.js'
import { madeOf } from './made.js'
import { ownModelOf } from './model.js'

const wall = { on: 'wall', solid: false }
const top = { on: 'top', solid: false }
const rails = { rail: ['Hand rail', 'wood'], posts: ['Posts and bars'], panel: ['Glass or panel', 'wood'] } // of a balustrade
const seat = { parts: { seat: ['Seat'], frame: ['Frame'] } }
export const FLEX = 0.2 // a file's shape looks wrong when it is stretched further

export const GROUPS = [
  { name: 'Counter, tills and kiosks', short: 'Counter', things: [
    { key: 'counter', kind: 'counter', words: 'bar order desk front', name: 'Counter', size: [2400, 600], z: [0, 950], parts: { front: ['Front'], top: ['Top', 'wood'] } },
    { key: 'till', kind: 'till', words: 'cash register pos checkout', name: 'Till', size: [500, 480], z: [950, 1380], ...top },
    { key: 'cabinet', kind: 'cabinet', words: 'cupboard back counter storage', name: 'Cabinet', size: [1200, 600], z: [0, 900], parts: { front: ['Doors', 'wood'], top: ['Top', 'wood'] } },
    { key: 'cash-machine', kind: 'cashMachine', words: 'coins notes recycler payment', name: 'Cash machine', size: [640, 520], z: [260, 1030] },
    { key: 'ticket-printer', kind: 'ticketPrinter', name: 'Ticket printer', words: 'receipt order kitchen', size: [150, 200], z: [900, 1050], ...top },
    { key: 'kiosk', kind: 'kiosk', words: 'self order terminal', name: 'Kiosk', size: [450, 200], z: [0, 1750] },
    { key: 'kiosk-two', kind: 'kiosk', words: 'self order terminal double', name: 'Two sided kiosk', size: [450, 250], z: [0, 1750], options: { sides: 2 } },
  ] },
  { name: 'Screens', things: [
    { key: 'menu-screens', kind: 'menuScreens', words: 'menu board tv display', name: 'Menu screens', size: [3300, 80], z: [1900, 2520], options: { count: 3 }, ...wall },
    { key: 'order-screen', kind: 'statusScreen', words: 'ready number collection board tv', name: 'Order number screen', size: [1000, 60], z: [1600, 2170], ...wall },
    { key: 'kitchen-screen', kind: 'screen', words: 'kds display tv', name: 'Kitchen screen', size: [700, 80], z: [1450, 1850], ...wall },
    { key: 'video-wall', kind: 'videoWall', words: 'tv advert display', name: 'Video wall', size: [1360, 70], z: [900, 2430], ...wall },
  ] },
  { name: 'Cooking', things: [
    { key: 'hob-2', kind: 'gasHob', words: 'cooker range stove burner', called: 'Gas hob', sort: '2', name: 'Gas hob, 2 burners', size: [400, 770], z: [0, 900], options: { burners: 2 } },
    { key: 'hob-4', kind: 'gasHob', words: 'cooker range stove burner', called: 'Gas hob', sort: '4', name: 'Gas hob, 4 burners', size: [600, 770], z: [0, 900], options: { burners: 4 } },
    { key: 'hob-6', kind: 'gasHob', words: 'cooker range stove burner', called: 'Gas hob', sort: '6', name: 'Gas hob, 6 burners', size: [900, 770], z: [0, 900], options: { burners: 6 } },
    { key: 'wok-1', kind: 'wokCooker', words: 'cooker range stove burner', called: 'Wok cooker', sort: '1', name: 'Wok cooker, 1 wok', size: [600, 750], z: [0, 850], options: { front: 1 } },
    { key: 'wok-2', kind: 'wokCooker', words: 'cooker range stove burner', called: 'Wok cooker', sort: '2', name: 'Wok cooker, 2 woks', size: [1100, 750], z: [0, 850], options: { front: 2 } },
    { key: 'wok-3', kind: 'wokCooker', words: 'cooker range stove burner', called: 'Wok cooker', sort: '3', name: 'Wok cooker, 3 woks', size: [1500, 750], z: [0, 850], options: { front: 3 } },
    { key: 'wok-2-1', kind: 'wokCooker', words: 'cooker range stove burner', called: 'Wok cooker', sort: '2+1', name: 'Wok cooker, 2 + 1 small', size: [1100, 1000], z: [0, 850], options: { front: 2, back: 1 } },
    { key: 'wok-3-2', kind: 'wokCooker', words: 'cooker range stove burner', called: 'Wok cooker', sort: '3+2', name: 'Wok cooker, 3 + 2 small', size: [1500, 1000], z: [0, 850], options: { front: 3, back: 2 } },
    { key: 'combi-oven', kind: 'combiOven', name: 'Combi oven', words: 'steam bake roast', size: [860, 800], z: [0, 1780] },
    { key: 'fryer', kind: 'fryer', words: 'chips fries oil', name: 'Fryer', size: [1000, 840], z: [0, 900] },
    { key: 'rice-cooker', kind: 'riceCooker', words: 'steamer', name: 'Rice cooker, 20 litres', called: 'Rice cooker', size: [560, 480], z: [900, 1315], ...top },
    { key: 'microwave', kind: 'microwave', words: 'oven', name: 'Microwave', size: [510, 430], z: [900, 1210], ...top },
    { key: 'convection-oven', kind: 'convectionOven', name: 'Convection oven', words: 'bake counter top fan', size: [800, 700], z: [900, 1480], ...top },
    { key: 'griddle', kind: 'griddle', name: 'Griddle', words: 'flat top plancha burger grill plate', size: [800, 650], z: [900, 1150], ...top },
    { key: 'chargrill', kind: 'chargrill', name: 'Chargrill', words: 'bbq barbecue charcoal steak burger', size: [800, 800], z: [0, 900] },
    { key: 'contact-grill', kind: 'contactGrill', name: 'Contact grill', words: 'panini toastie sandwich press', size: [570, 430], z: [900, 1130], ...top },
    { key: 'salamander', kind: 'salamander', name: 'Salamander grill', words: 'top heat toaster', size: [600, 450], z: [900, 1350], ...top },
    { key: 'pizza-oven-1', kind: 'pizzaOven', called: 'Pizza oven', sort: '1', name: 'Pizza oven, 1 deck', words: 'bake stone', size: [1300, 1100], z: [0, 1300], options: { decks: 1 } },
    { key: 'pizza-oven-2', kind: 'pizzaOven', called: 'Pizza oven', sort: '2', name: 'Pizza oven, 2 decks', words: 'bake stone', size: [1300, 1100], z: [0, 1700], options: { decks: 2 } },
    { key: 'conveyor-oven', kind: 'conveyorOven', name: 'Conveyor pizza oven', words: 'belt bake tunnel', size: [1900, 1100], z: [0, 1250] },
    { key: 'dome-oven', kind: 'domeOven', name: 'Wood fired pizza oven', words: 'dome brick stone fire', size: [1700, 1700], z: [0, 2000], parts: { dome: ['Dome'] } },
    { key: 'kebab-grill', kind: 'kebabGrill', name: 'Kebab grill', words: 'doner shawarma gyros spit', size: [550, 650], z: [900, 1950], ...top },
    { key: 'rotisserie', kind: 'rotisserie', name: 'Rotisserie', words: 'chicken roast spit', size: [1000, 750], z: [0, 1700] },
    { key: 'noodle-boiler', kind: 'noodleBoiler', name: 'Noodle boiler', words: 'pasta cooker ramen', size: [700, 750], z: [0, 900] },
    { key: 'steamer', kind: 'steamerStack', name: 'Bamboo steamers', words: 'dim sum bao dumpling', size: [350, 350], z: [900, 1350], ...top },
    { key: 'teppan', kind: 'teppanTable', name: 'Teppan table', words: 'teppanyaki hibachi japanese hot plate', size: [2400, 1200], z: [0, 800], options: { seats: 4, chair: 'paddedChair' }, seats: 'front', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'induction-hob', kind: 'inductionHob', name: 'Induction hob', words: 'electric cooker counter top', size: [330, 420], z: [900, 1000], ...top },
    { key: 'charcoal-oven', kind: 'charcoalOven', name: 'Charcoal oven', words: 'smoker bbq barbecue', size: [900, 750], z: [0, 1700], parts: { front: ['Door'] } },
    { key: 'hood', kind: 'hood', words: 'canopy extractor fan', name: 'Extraction hood', size: [2200, 1200], z: [2000, 2560], solid: false },
  ] },
  { name: 'Keeping warm', short: 'Warm', things: [
    { key: 'hot-cupboard', kind: 'hotCupboard', words: 'warmer holding cabinet', name: 'Hot cupboard', size: [500, 500], z: [0, 900] },
    { key: 'fries', kind: 'fryBin', words: 'chips scoop bin', name: 'Fries station', size: [660, 760], z: [0, 880] },
    { key: 'heated-shelf', kind: 'heatedShelf', words: 'pass gantry warmer lamp', name: 'Heated shelf', size: [1500, 400], z: [900, 1500], ...top },
    { key: 'warming-drawers', kind: 'drawerWarmer', words: 'holding cabinet', name: 'Warming drawers', size: [700, 700], z: [0, 1540] },
    { key: 'round-warmer', kind: 'roundWarmer', words: 'soup kettle bain marie', name: 'Round warmer', size: [460, 460], z: [900, 1160], ...top },
    { key: 'bain-marie', kind: 'bainMarie', name: 'Bain-marie', words: 'hot food pans steam table buffet', size: [1200, 700], z: [0, 900] },
    { key: 'heat-lamps', kind: 'heatLamps', name: 'Heat lamps', words: 'pass light warm', size: [1200, 260], z: [1600, 3000], on: 'ceiling', solid: false, parts: { shade: ['Shades'] } },
  ] },
  { name: 'Preparing', short: 'Prep', things: [
    { key: 'bench', kind: 'drawerBench', words: 'worktop table prep drawers', name: 'Bench', size: [1500, 760], z: [0, 900] },
    { key: 'sauce-table', kind: 'sauceTable', words: 'prep fridge salad saladette topping', name: 'Sauce table', size: [2000, 800], z: [0, 900] },
    { key: 'double-shelf', kind: 'doubleShelf', words: 'rack pass', name: 'Double shelf', size: [1500, 400], z: [1330, 1700], solid: false },
    { key: 'wall-shelf', kind: 'wallShelf', words: 'rack', name: 'Wall shelf', size: [1200, 300], z: [1450, 1490], ...wall },
    { key: 'salad-counter', kind: 'saladCounter', name: 'Salad counter', words: 'chilled prep fridge saladette', size: [1400, 700], z: [0, 880] },
    { key: 'pizza-counter', kind: 'pizzaCounter', name: 'Pizza counter with toppings', words: 'chilled prep fridge', size: [2000, 800], z: [0, 1400], parts: { top: ['Top'] } },
    { key: 'dough-mixer', kind: 'doughMixer', name: 'Dough mixer', words: 'spiral bread pizza bakery', size: [500, 800], z: [0, 1050], parts: { body: ['Colour'] } },
    { key: 'stand-mixer', kind: 'standMixer', name: 'Stand mixer', words: 'planetary cake cream bakery whisk', size: [550, 600], z: [0, 1200], parts: { body: ['Colour'] } },
    { key: 'dough-roller', kind: 'doughRoller', name: 'Dough roller', words: 'sheeter pizza bakery', size: [600, 450], z: [900, 1650], ...top },
    { key: 'slicer', kind: 'slicer', name: 'Meat slicer', words: 'ham cheese deli', size: [550, 500], z: [900, 1350], ...top },
    { key: 'veg-cutter', kind: 'vegCutter', name: 'Vegetable cutter', words: 'food processor chopper', size: [350, 350], z: [900, 1500], ...top },
    { key: 'vacuum-packer', kind: 'vacuumPacker', name: 'Vacuum packer', words: 'sous vide seal bag', size: [450, 550], z: [900, 1320], ...top },
    { key: 'butcher-block', kind: 'butcherBlock', name: 'Butcher\'s block', words: 'chopping wood meat table', size: [600, 600], z: [0, 850] },
    { key: 'pot-rail', kind: 'potRail', name: 'Pans on a rail', words: 'pots knives hanging utensils', size: [1200, 200], z: [1350, 1900], ...wall },
  ] },
  { name: 'Fridges and stores', short: 'Fridges', things: [
    { key: 'fridge', kind: 'fridge', words: 'freezer refrigerator cold', name: 'Fridge', size: [750, 800], z: [0, 2000] },
    { key: 'double-fridge', kind: 'fridge', called: 'Fridge', name: 'Double door fridge', words: 'freezer refrigerator cold large', size: [1400, 800], z: [0, 2000] },
    { key: 'bottle-fridge', kind: 'bottleFridge', words: 'drinks cooler display chiller', name: 'Bottle fridge', size: [600, 600], z: [0, 1900] },
    { key: 'counter-fridge', kind: 'counterFridge', name: 'Fridge under a counter', words: 'bench undercounter freezer cold', size: [1400, 700], z: [0, 880], parts: { top: ['Top'] } },
    { key: 'chest-freezer', kind: 'chestFreezer', name: 'Chest freezer', words: 'frozen cold', size: [1250, 700], z: [0, 880] },
    { key: 'ice-cream', kind: 'iceCreamDisplay', name: 'Ice cream counter', words: 'gelato scoop display', size: [1300, 700], z: [0, 1250], parts: { front: ['Front'] } },
    { key: 'blast-chiller', kind: 'blastChiller', name: 'Blast chiller', words: 'freezer cool fast cold', size: [750, 750], z: [0, 1300] },
    { key: 'cold-room', kind: 'coldRoom', name: 'Cold room', words: 'walk in fridge freezer', size: [2400, 2400], z: [0, 2200] },
    { key: 'walk-in-freezer', kind: 'coldRoom', name: 'Walk in freezer', words: 'cold room frozen ice', size: [2400, 2000], z: [0, 2200], options: { cold: 'freezer' } },
    { key: 'ice-machine', kind: 'iceMachine', name: 'Ice machine', words: 'cubes maker', size: [500, 600], z: [0, 850] },
    { key: 'rack', kind: 'rack', words: 'trolley shelving racking storage', name: 'Rack on wheels', size: [1360, 460], z: [0, 1800] },
    { key: 'wire-shelving', kind: 'wireShelving', name: 'Wire shelves', words: 'racking storage tubs', size: [1200, 500], z: [0, 1800] },
    { key: 'store-shelves', kind: 'storeShelves', name: 'Dry store shelves', words: 'racking storage boxes tins', size: [1200, 500], z: [0, 1800] },
    { key: 'ingredient-bins', kind: 'ingredientBins', name: 'Flour and rice bins', words: 'sugar ingredient storage wheels', size: [720, 700], z: [0, 720] },
    { key: 'bread-crates', kind: 'breadCrates', name: 'Bread crates', words: 'bun delivery trays dolly', size: [700, 600], z: [0, 1180], parts: { all: ['Colour'] } },
    { key: 'gas-bottle', kind: 'gasBottle', name: 'Gas bottle', words: 'propane butane lpg cylinder', size: [340, 340], z: [0, 580], parts: { all: ['Colour'] } },
    { key: 'lockers', kind: 'lockers', name: 'Staff lockers', words: 'cupboard changing', size: [900, 450], z: [0, 1800], parts: { front: ['Doors'] } },
    { key: 'safe', kind: 'safe', name: 'Safe', words: 'cash money', size: [450, 450], z: [0, 600] },
  ] },
  { name: 'Drinks, bar and coffee', short: 'Drinks', things: [
    { key: 'drinks-machine', kind: 'drinksMachine', words: 'soda fountain post mix soft drinks', name: 'Drinks machine', size: [500, 550], z: [900, 1620], ...top },
    { key: 'shake-machine', kind: 'shakeMachine', words: 'ice cream soft serve milkshake', name: 'Milkshake machine', size: [420, 500], z: [900, 1660], ...top },
    { key: 'coffee-machine', kind: 'coffeeMachine', name: 'Coffee machine', words: 'espresso barista cafe latte', size: [740, 520], z: [900, 1450], parts: { body: ['Colour'] }, ...top },
    { key: 'coffee-grinder', kind: 'coffeeGrinder', name: 'Coffee grinder', words: 'beans espresso barista', size: [200, 380], z: [900, 1480], ...top },
    { key: 'bean-machine', kind: 'beanMachine', name: 'Bean to cup machine', words: 'coffee self service automatic', size: [320, 480], z: [900, 1600], ...top },
    { key: 'filter-coffee', kind: 'filterCoffee', name: 'Filter coffee machine', words: 'jug drip americano', size: [200, 400], z: [900, 1350], ...top },
    { key: 'cups', kind: 'cupStack', name: 'Cups and saucers', words: 'coffee crockery mugs', size: [400, 300], z: [900, 1080], ...top },
    { key: 'blender', kind: 'blender', name: 'Blender', words: 'smoothie juice', size: [200, 230], z: [900, 1350], ...top },
    { key: 'juicer', kind: 'juicer', name: 'Juicer', words: 'orange juice press squeezer', size: [400, 400], z: [900, 1600], ...top },
    { key: 'tea-sealer', kind: 'teaSealer', name: 'Cup sealer', words: 'bubble tea boba', size: [360, 420], z: [900, 1480], ...top },
    { key: 'bar-counter', kind: 'barCounter', name: 'Bar counter', words: 'pub drinks foot rail', size: [2400, 700], z: [0, 1100], parts: { front: ['Front', 'wood'], top: ['Top', 'wood'] } },
    { key: 'back-bar', kind: 'backBar', name: 'Back bar with bottles', words: 'spirits shelves pub drinks', size: [2400, 400], z: [0, 2200], parts: { frame: ['Frame', 'wood'] } },
    { key: 'beer-taps', kind: 'beerTaps', name: 'Beer taps', words: 'draught pump lager pub font', size: [420, 200], z: [1100, 1600], ...top },
    { key: 'drinks-tower', kind: 'drinksTower', words: 'beer tap draught pump', name: 'Drinks tower', size: [230, 260], z: [900, 1420], ...top },
    { key: 'bar-sink', kind: 'barSink', name: 'Bar sink', words: 'speed rail ice well cocktail', size: [1000, 550], z: [0, 850] },
    { key: 'wine-rack', kind: 'wineRack', name: 'Wine rack', words: 'bottles shelf', size: [1000, 300], z: [500, 2300], ...wall, parts: { frame: ['Frame', 'wood'] } },
    { key: 'wine-bottles', kind: 'wineBottles', name: 'Wine bottles', words: 'red white drinks', size: [300, 90], z: [900, 1230], ...top },
    { key: 'glass-rack', kind: 'glassRack', name: 'Hanging glasses', words: 'wine glass rack bar', size: [1200, 350], z: [2000, 3000], on: 'ceiling', solid: false },
  ] },
  { name: 'Washing and cleaning', short: 'Washing', things: [
    { key: 'sink', kind: 'sinkTable', words: 'wash basin tap', name: 'Sink', size: [1800, 700], z: [0, 900] },
    { key: 'hand-basin', kind: 'handBasin', words: 'wash sink', name: 'Hand basin', size: [400, 400], z: [700, 1000], ...wall },
    { key: 'dishwasher', kind: 'dishwasher', words: 'washing up', name: 'Dishwasher', size: [660, 660], z: [40, 860] },
    { key: 'hood-washer', kind: 'hoodWasher', name: 'Dishwasher with tables', words: 'pass through hood washing up', size: [2400, 750], z: [0, 1950] },
    { key: 'glasswasher', kind: 'glasswasher', name: 'Glasswasher', words: 'bar washing up', size: [460, 520], z: [0, 720] },
    { key: 'rinse-sink', kind: 'rinseSink', name: 'Sink with a spray', words: 'pre rinse tap hose washing up', size: [1200, 700], z: [0, 1600] },
    { key: 'mop-sink', kind: 'mopSink', name: 'Mop sink', words: 'cleaner bucket', size: [500, 600], z: [0, 620] },
    { key: 'mop-bucket', kind: 'mopBucket', name: 'Mop and bucket', words: 'cleaning wringer', size: [400, 600], z: [0, 1200], parts: { all: ['Colour'] } },
    { key: 'soap-towels', kind: 'soapTowels', name: 'Soap and towels', words: 'hand wash paper dispenser', size: [420, 130], z: [1150, 1500], ...wall },
    { key: 'pedal-bin', kind: 'pedalBin', words: 'rubbish trash waste', name: 'Bin', size: [400, 400], z: [0, 800] },
    { key: 'round-bin', kind: 'roundBin', words: 'rubbish trash waste', name: 'Round bin', size: [420, 420], z: [0, 800] },
    { key: 'waste-station', kind: 'wasteStation', name: 'Tray and waste station', words: 'bin recycling rubbish guests', size: [1000, 550], z: [0, 1250], parts: { front: ['Front', 'wood'], top: ['Top', 'wood'] } },
    { key: 'wheeled-bin', kind: 'wheeledBin', name: 'Large wheeled bin', words: 'rubbish wheelie trash waste outdoor', size: [580, 740], z: [0, 1070], parts: { all: ['Colour'] } },
  ] },
  { name: 'Tables', things: [
    { key: 'table', kind: 'roundTable', words: 'round', name: 'Round table', called: 'Table', size: [700, 700], z: [0, 750], options: { seats: 2, chair: 'paddedChair' }, seats: 'round', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'square-table', kind: 'diningTable', name: 'Square table', called: 'Table', words: 'small two four', size: [700, 700], z: [0, 750], options: { seats: 2, chair: 'paddedChair' }, seats: 'round about', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'long-table', kind: 'diningTable', name: 'Long table', called: 'Table', words: 'dining rectangle four six', size: [1200, 750], z: [0, 750], options: { seats: 4, chair: 'paddedChair' }, seats: 'round about', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'shared-table', kind: 'diningTable', name: 'Shared table', called: 'Table', words: 'communal big large group eight', size: [2400, 900], z: [0, 750], options: { seats: 8, chair: 'woodenChair' }, seats: 'round about', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'high-table', kind: 'highTable', name: 'High table', words: 'bar poseur standing', size: [700, 700], z: [0, 1070], options: { seats: 2, chair: 'highStool' }, seats: 'round', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'window-bar', kind: 'windowBar', name: 'Window bar', words: 'counter ledge shelf stools eat', size: [2000, 400], z: [0, 1050], options: { seats: 3, chair: 'roundStool' }, seats: 'front', parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'low-table', kind: 'lowTable', name: 'Low table', words: 'coffee lounge', size: [1200, 600], z: [0, 390], parts: { top: ['Top', 'wood'], base: ['Base'] } },
  ] },
  { name: 'Seating', things: [
    { key: 'padded-chair', kind: 'paddedChair', name: 'Padded chair', words: 'dining upholstered leather seat', size: [430, 580], z: [0, 970], file: true, ...seat },
    { key: 'wooden-chair', kind: 'woodenChair', name: 'Wooden chair', words: 'dining seat', size: [430, 540], z: [0, 960], file: true, parts: { all: ['Colour'] } },
    { key: 'plastic-chair', kind: 'plasticChair', name: 'Plastic chair', words: 'garden outdoor terrace patio seat', size: [640, 630], z: [0, 880], file: true, parts: { all: ['Colour'] } },
    { key: 'armchair', kind: 'armchair', name: 'Armchair', words: 'lounge sofa easy waiting seat', size: [820, 990], z: [0, 1020], file: true, parts: { seat: ['Cushions'], frame: ['Frame', 'wood'] } },
    { key: 'high-stool', kind: 'highStool', name: 'High stool', words: 'bar chair counter seat', size: [460, 470], z: [0, 1020], file: true, ...seat },
    { key: 'round-stool', kind: 'roundStool', name: 'Round high stool', words: 'bar chair counter seat', size: [350, 350], z: [0, 880], file: true, ...seat },
    { key: 'metal-chair', kind: 'metalChair', name: 'Metal chair', words: 'bistro industrial cafe seat', size: [450, 500], z: [0, 850], parts: { all: ['Colour'] } },
    { key: 'moulded-chair', kind: 'mouldedChair', name: 'Moulded chair', words: 'plastic shell cafe seat', size: [470, 520], z: [0, 800], parts: { seat: ['Seat'], frame: ['Legs', 'wood'] } },
    { key: 'booth', kind: 'booth', name: 'Booth', words: 'banquette sofa bench diner padded seat', size: [1300, 620], z: [0, 1150], parts: { seat: ['Seat'], frame: ['Frame', 'wood'] } },
    { key: 'booth-pair', kind: 'boothPair', name: 'Booth with its table', words: 'banquette sofa bench diner four', size: [1300, 1800], z: [0, 1150], parts: { seat: ['Seat'], frame: ['Frame', 'wood'], top: ['Table', 'wood'], base: ['Table leg'] } },
    { key: 'corner-booth', kind: 'cornerBooth', name: 'Corner booth', words: 'banquette sofa bench table', size: [1800, 1800], z: [0, 1150], parts: { seat: ['Seat'], frame: ['Frame', 'wood'], top: ['Table', 'wood'], base: ['Table leg'] } },
    { key: 'banquette', kind: 'banquette', name: 'Wall bench', words: 'banquette padded long sofa booth seat', size: [3000, 620], z: [0, 1050], parts: { seat: ['Seat'], frame: ['Frame', 'wood'] } },
    { key: 'sofa', kind: 'sofa', name: 'Sofa', words: 'couch settee lounge waiting', size: [1800, 820], z: [0, 750], parts: { seat: ['Cushions'], frame: ['Legs', 'wood'] } },
    { key: 'child-chair', kind: 'childChair', name: 'High chair for a child', words: 'baby toddler kid', size: [500, 500], z: [0, 900], parts: { all: ['Wood', 'wood'] } },
    { key: 'stool', kind: 'slatStool', words: 'seat', name: 'Stool', size: [380, 380], z: [0, 460], parts: { seat: ['Seat', 'wood'], frame: ['Legs', 'wood'] } },
    { key: 'long-bench', kind: 'windowBench', words: 'bench window seat', name: 'Long seat', size: [2000, 500], z: [0, 450], parts: { seat: ['Seat', 'wood'], base: ['Base', 'wood'] } },
    { key: 'round-seat', kind: 'ringBench', words: 'bench ring', name: 'Round seat', size: [2000, 2000], z: [0, 450], parts: { seat: ['Seat'], base: ['Base'] } },
  ] },
  { name: 'Lights and plants', short: 'Decor', things: [
    { key: 'globe-lamp', kind: 'globeLamp', name: 'Globe lamp', words: 'light pendant hanging ceiling glass', size: [430, 430], z: [1900, 3000], on: 'ceiling', solid: false, parts: { frame: ['Metal'] } },
    { key: 'cone-lamp', kind: 'shadeLamp', called: 'Lamp', sort: 'Cone', name: 'Cone lamp', words: 'light pendant hanging ceiling metal shade', size: [350, 350], z: [1900, 3000], options: { shade: 'cone' }, on: 'ceiling', solid: false, parts: { shade: ['Shade'] } },
    { key: 'dome-lamp', kind: 'shadeLamp', called: 'Lamp', sort: 'Dome', name: 'Dome lamp', words: 'light pendant hanging ceiling metal shade', size: [350, 350], z: [1900, 3000], options: { shade: 'dome' }, on: 'ceiling', solid: false, parts: { shade: ['Shade'] } },
    { key: 'bell-lamp', kind: 'shadeLamp', called: 'Lamp', sort: 'Bell', name: 'Bell lamp', words: 'light pendant hanging ceiling metal shade', size: [350, 350], z: [1900, 3000], options: { shade: 'bell' }, on: 'ceiling', solid: false, parts: { shade: ['Shade'] } },
    { key: 'lamp-row', kind: 'lampRow', name: 'Row of lamps', words: 'light pendant bar hanging ceiling counter', size: [1500, 220], z: [1900, 3000], on: 'ceiling', solid: false, parts: { shade: ['Shades'] } },
    { key: 'spot-track', kind: 'spotTrack', name: 'Spots on a track', words: 'light spotlight rail ceiling', size: [2000, 100], z: [2800, 3000], on: 'ceiling', flush: true, solid: false, parts: { all: ['Colour'] } },
    { key: 'ceiling-panel', kind: 'ceilingPanel', name: 'Ceiling light', words: 'panel led office kitchen lamp', size: [600, 600], z: [2960, 3000], on: 'ceiling', flush: true, solid: false },
    { key: 'tube-light', kind: 'tubeLight', name: 'Long light', words: 'tube strip fluorescent led kitchen lamp ceiling', size: [1500, 100], z: [2910, 3000], on: 'ceiling', flush: true, solid: false },
    { key: 'wall-lamp', kind: 'wallLamp', name: 'Wall lamp', words: 'light sconce', size: [220, 200], z: [1700, 2000], ...wall, parts: { shade: ['Shade'] } },
    { key: 'table-lamp', kind: 'tableLamp', name: 'Table lamp', words: 'light', size: [200, 200], z: [750, 1100], ...top, parts: { shade: ['Shade'], base: ['Base'] } },
    { key: 'festoon', kind: 'festoon', name: 'String of lights', words: 'festoon fairy bulbs outdoor garden terrace', size: [4000, 60], z: [2300, 2700], solid: false },
    { key: 'chandelier', kind: 'chandelier', name: 'Chandelier', words: 'lamp light candles', size: [900, 900], z: [2300, 3000], on: 'ceiling', solid: false, parts: { frame: ['Metal'] } },
    { key: 'light-strip', kind: 'lightStrip', name: 'Line of light', words: 'led strip under shelf counter lamp', size: [1500, 30], z: [1500, 1520], ...wall },
    { key: 'tall-plant', kind: 'tallPlant', name: 'Tall plant', words: 'pot tree leaves green', size: [590, 630], z: [0, 1340], file: true, parts: { pot: ['Pot'] } },
    { key: 'leafy-plant', kind: 'leafyPlant', name: 'Leafy plant', words: 'pot leaves green', size: [700, 660], z: [0, 840], file: true, parts: { pot: ['Pot'] } },
    { key: 'small-plant', kind: 'smallPlant', name: 'Small plant', words: 'pot succulent cactus table', size: [170, 180], z: [750, 1020], file: true, parts: { pot: ['Pot'] }, ...top },
    { key: 'plant', kind: 'plant', words: 'pot spiky agave', name: 'Spiky plant', size: [400, 400], z: [0, 1100], parts: { pot: ['Pot'] } },
    { key: 'hanging-plant', kind: 'hangingPlant', name: 'Hanging plant', words: 'flower basket ivy', size: [450, 450], z: [2100, 3000], on: 'ceiling', solid: false, parts: { pot: ['Pot'] } },
    { key: 'planter', kind: 'planter', name: 'Planter', words: 'plants box hedge flowers', size: [910, 410], z: [0, 900], parts: { pot: ['Box', 'wood'] } },
    { key: 'green-wall', kind: 'greenWall', name: 'Green wall', words: 'plants moss living leaves', size: [1200, 150], z: [400, 2400], ...wall },
  ] },
  { name: 'Stairs, lifts and floors', short: 'Floors', things: [
    { key: 'stairs', kind: 'stairs', words: 'steps staircase', name: 'Stairs', size: [1200, 4760], z: [0, 3300], options: { shape: 'straight' }, parts: { steps: ['Steps', 'wood'], sides: ['Sides', 'wood'], ...rails } },
    { key: 'escalator', kind: 'escalator', words: 'moving', name: 'Escalator', size: [1360, 10100], z: [0, 3300], options: { runs: 'up' }, parts: rails },
    { key: 'escalators', kind: 'escalator', words: 'moving', called: 'Escalators', name: 'Escalators, up and down', size: [2720, 10100], z: [0, 3300], options: { runs: 'pair' }, parts: rails },
    { key: 'lift', kind: 'lift', words: 'elevator', name: 'Lift', size: [1550, 1820], z: [0, 3300], options: {} },
    { key: 'food-lift', kind: 'foodLift', words: 'dumbwaiter dumb waiter service goods hoist elevator kitchen dishes', name: 'Food lift', size: [800, 750], z: [0, 2600], options: {}, parts: { shaft: ['Shaft'], doors: ['Doors'] } },
    { key: 'void', kind: 'void', words: 'opening cut out gap atrium well', name: 'Hole in the floor', size: [2000, 2000], z: [0, 1100], parts: rails },
    { key: 'balustrade', kind: 'balustrade', words: 'ballustrade banister railing handrail hand rail guard barrier fence glass', name: 'Balustrade', size: [1500, 60], z: [0, 1100], options: { design: 'glass' }, parts: rails },
    { key: 'platform', kind: 'platform', words: 'platform step up podium stage dais split level', name: 'Raised floor', size: [3000, 2400], z: [0, 150], solid: false, parts: { front: ['Front of the steps', 'wood'], strip: ['Strip on the edge'] } },
  ] },
  { name: 'Doors, windows and air', short: 'Doors', things: [
    { key: 'sliding-doors', kind: 'slidingDoors', words: 'entrance automatic', name: 'Sliding doors', size: [2000, 140], z: [0, 2300], ...wall },
    { key: 'door', kind: 'plainDoor', name: 'Door', size: [900, 50], z: [0, 2100], ...wall },
    { key: 'glass-door', kind: 'glassDoor', name: 'Glass door', words: 'entrance shop', size: [1000, 60], z: [0, 2200], ...wall, parts: { frame: ['Frame'] } },
    { key: 'glass-doors', kind: 'glassDoor', name: 'Two glass doors', words: 'entrance shop double', size: [1800, 60], z: [0, 2200], ...wall, parts: { frame: ['Frame'] } },
    { key: 'swing-door', kind: 'swingDoor', name: 'Kitchen door', words: 'swing round window porthole', size: [900, 50], z: [0, 2100], ...wall, parts: { all: ['Colour'] } },
    { key: 'strip-curtain', kind: 'stripCurtain', name: 'Strip curtain', words: 'plastic cold fridge door', size: [1000, 50], z: [0, 2100], ...wall },
    { key: 'shutter', kind: 'rollerShutter', name: 'Roller shutter', words: 'security door roll', size: [2000, 250], z: [0, 2400], ...wall, parts: { all: ['Colour'] } },
    { key: 'shop-front', kind: 'shopFront', name: 'Shop front', words: 'window glass wall street', size: [3000, 100], z: [0, 2600], ...wall, parts: { frame: ['Frame'] } },
    { key: 'doorway', kind: 'doorway', words: 'opening arch', name: 'Doorway', size: [1000, 100], z: [0, 2100], ...wall },
    { key: 'window', kind: 'window', words: 'glass', name: 'Window', size: [1500, 100], z: [900, 2100], ...wall },
    { key: 'hatch', kind: 'hatch', words: 'pass kitchen window', name: 'Serving hatch', size: [1200, 100], z: [950, 1600], ...wall },
    { key: 'radiator', kind: 'radiator', name: 'Radiator', words: 'heating heater', size: [1000, 100], z: [120, 720], ...wall, parts: { all: ['Colour'] } },
    { key: 'air-con', kind: 'airCon', name: 'Air conditioning', words: 'cooling cooler heater unit', size: [900, 220], z: [2250, 2550], ...wall },
    { key: 'air-duct', kind: 'airDuct', name: 'Air duct', words: 'ventilation pipe extraction ceiling', size: [2500, 350], z: [2500, 3000], on: 'ceiling', flush: true, solid: false },
  ] },
  { name: 'Signs, pictures and dividers', short: 'Signs', things: [
    { key: 'logo', kind: 'logo', name: 'Your logo', words: 'sign brand name', size: [1200, 60], z: [1500, 2100], options: { image: 'brand:logo' }, ...wall },
    { key: 'picture', kind: 'picture', name: 'Picture', words: 'photo poster art frame print wall', size: [800, 40], z: [1300, 1900], ...wall, parts: { frame: ['Frame', 'wood'] } },
    { key: 'mirror', kind: 'mirror', name: 'Mirror', words: 'glass wall', size: [800, 30], z: [900, 2000], ...wall, parts: { frame: ['Frame', 'wood'] } },
    { key: 'neon', kind: 'neonSign', name: 'Neon words', words: 'sign lit light name open', size: [1000, 50], z: [1700, 2100], options: { words: 'Eat here' }, ...wall, parts: { all: ['Colour'] } },
    { key: 'hanging-sign', kind: 'hangingSign', name: 'Hanging sign', words: 'name pub projecting', size: [60, 600], z: [1900, 2500], options: { words: 'Open' }, ...wall, parts: { all: ['Colour'] } },
    { key: 'menu-board', kind: 'menuBoard', name: 'Menu board, painted', words: 'chalk prices printed list', size: [1200, 40], z: [1400, 2200], ...wall, parts: { board: ['Board'], frame: ['Frame', 'wood'] } },
    { key: 'clock', kind: 'wallClock', name: 'Clock', words: 'time wall', size: [320, 50], z: [1900, 2220], ...wall, parts: { frame: ['Frame'] } },
    { key: 'sign', kind: 'wallSign', words: 'logo name', name: 'Sign', size: [1000, 50], z: [2100, 2350], parts: { all: ['Colour'] }, ...wall },
    { key: 'panel', kind: 'accentPanel', words: 'accent board', name: 'Coloured panel', size: [1200, 40], z: [0, 2600], parts: { all: ['Colour'] }, ...wall },
    { key: 'column', kind: 'plainColumn', words: 'pillar post', name: 'Column', size: [300, 300], z: [0, 3000], parts: { all: ['Colour'] } },
    { key: 'round-column', kind: 'roundColumn', words: 'pillar post', name: 'Round column', size: [400, 400], z: [0, 3000] },
    { key: 'wall-above', kind: 'wallPiece', called: 'Wall piece', name: 'Wall, shaped from above', words: 'infill wedge corner pillar odd custom shape fill gap', size: [800, 800], z: [0, 2600], options: { from: 'above', shape: [[0, 0], [1, 0], [0, 1]] } },
    { key: 'wall-front', kind: 'wallPiece', called: 'Wall piece', name: 'Wall, shaped from the front', words: 'infill wedge slope slanted triangle odd custom shape fill gap', size: [1500, 100], z: [0, 2600], options: { from: 'front', shape: [[0, 1], [1, 0.55], [1, 0], [0, 0]] } },
    { key: 'divider', kind: 'divider', name: 'Divider with glass', words: 'partition low wall screen', size: [1500, 150], z: [0, 1300], parts: { front: ['Front', 'wood'], top: ['Top', 'wood'] } },
    { key: 'slat-screen', kind: 'slatScreen', name: 'Slatted screen', words: 'partition room divider wood', size: [1200, 60], z: [0, 2200], parts: { all: ['Wood', 'wood'] } },
    { key: 'book-shelf', kind: 'bookShelf', name: 'Shelf with books', words: 'library jars bookcase', size: [1000, 250], z: [0, 2000], parts: { frame: ['Wood', 'wood'] } },
    { key: 'wood-stack', kind: 'woodStack', name: 'Stack of wood', words: 'logs fire', size: [800, 350], z: [0, 1000] },
    { key: 'rug', kind: 'rug', name: 'Rug', words: 'carpet', size: [2000, 1400], z: [0, 12], solid: false, parts: { all: ['Colour'] } },
    { key: 'mat', kind: 'mat', words: 'entrance rug', name: 'Door mat', size: [1800, 1200], z: [0, 8], solid: false },
  ] },
  { name: 'Toilets', things: [
    { key: 'toilet', kind: 'toilet', name: 'Toilet', words: 'wc loo lavatory', size: [370, 680], z: [0, 800] },
    { key: 'cubicle', kind: 'toiletCubicle', name: 'Toilet cubicle', words: 'wc loo stall door', size: [950, 1550], z: [0, 2050], parts: { all: ['Colour'] } },
    { key: 'toilet-rails', kind: 'toiletRails', name: 'Toilet with rails', words: 'accessible disabled wc wheelchair', size: [1500, 750], z: [0, 1200] },
    { key: 'urinal', kind: 'urinal', name: 'Urinal', words: 'wc men', size: [360, 320], z: [500, 1100], ...wall },
    { key: 'wash-basins', kind: 'washBasins', name: 'Basins with a mirror', words: 'sink washroom hands', size: [1400, 500], z: [0, 1950], parts: { top: ['Top', 'wood'], front: ['Front', 'wood'] } },
    { key: 'baby-table', kind: 'babyTable', name: 'Baby changing table', words: 'nappy child', size: [860, 550], z: [850, 1350], ...wall },
    { key: 'hand-dryer', kind: 'handDryer', name: 'Hand dryer', words: 'air hands', size: [300, 200], z: [1050, 1400], ...wall },
    { key: 'toilet-sign', kind: 'toiletSign', name: 'Toilet sign', words: 'wc door men women', size: [200, 10], z: [1500, 1700], ...wall, parts: { all: ['Colour'] } },
  ] },
  { name: 'Safety', things: [
    { key: 'extinguisher', kind: 'fireExtinguisher', name: 'Fire extinguisher', words: 'red', size: [190, 180], z: [500, 1060], ...wall },
    { key: 'fire-blanket', kind: 'fireBlanket', name: 'Fire blanket', words: 'kitchen red', size: [200, 60], z: [1300, 1620], ...wall },
    { key: 'alarm-button', kind: 'alarmButton', name: 'Fire alarm button', words: 'break glass call point', size: [100, 55], z: [1200, 1300], ...wall },
    { key: 'exit-sign', kind: 'exitSign', name: 'Exit sign', words: 'way out fire emergency green', size: [350, 50], z: [2200, 2380], ...wall },
    { key: 'first-aid', kind: 'firstAid', name: 'First aid box', words: 'plaster green cross', size: [350, 120], z: [1300, 1560], ...wall },
    { key: 'wet-floor', kind: 'wetFloor', name: 'Wet floor sign', words: 'slippery cleaning yellow', size: [300, 360], z: [0, 630] },
    { key: 'hand-notice', kind: 'handNotice', name: 'Wash your hands notice', words: 'sign hygiene', size: [210, 6], z: [1400, 1700], ...wall },
    { key: 'smoke-detector', kind: 'smokeDetector', name: 'Smoke detector', words: 'fire alarm ceiling', size: [120, 120], z: [2950, 3000], on: 'ceiling', flush: true, solid: false },
    { key: 'camera', kind: 'securityCamera', name: 'Security camera', words: 'cctv', size: [120, 250], z: [2300, 2450], ...wall },
  ] },
  { name: 'Outdoor', things: [
    { key: 'picnic-table', kind: 'picnicTable', name: 'Picnic table', words: 'outdoor garden terrace patio bench', size: [1800, 1500], z: [0, 750], parts: { all: ['Wood', 'wood'] } },
    { key: 'parasol', kind: 'parasol', name: 'Parasol', words: 'umbrella outdoor garden terrace patio shade', size: [2600, 2600], z: [0, 2500], solid: false, parts: { cloth: ['Cloth'] } },
    { key: 'patio-heater', kind: 'patioHeater', name: 'Patio heater', words: 'outdoor garden terrace warm gas', size: [500, 500], z: [0, 2200] },
    { key: 'awning', kind: 'awning', name: 'Awning', words: 'canopy shade striped', size: [2500, 900], z: [1900, 2500], ...wall, parts: { cloth: ['Cloth'] } },
    { key: 'park-bench', kind: 'parkBench', name: 'Bench with a back', words: 'garden street seat', size: [1500, 600], z: [0, 850], parts: { all: ['Wood', 'wood'] } },
    { key: 'barrier', kind: 'barrier', name: 'Terrace barrier', words: 'cafe screen fence cloth', size: [1500, 340], z: [0, 950], parts: { cloth: ['Cloth'] } },
    { key: 'pavement-sign', kind: 'pavementSign', name: 'Pavement sign', words: 'a board chalk street', size: [600, 700], z: [0, 1100], options: { words: 'Open' }, parts: { frame: ['Frame', 'wood'] } },
    { key: 'pot-tree', kind: 'potTree', name: 'Tree in a pot', words: 'bay laurel plant', size: [600, 600], z: [0, 1650], parts: { pot: ['Pot'] } },
    { key: 'bollard', kind: 'bollard', name: 'Post with a light', words: 'bollard lamp path', size: [180, 180], z: [0, 800], parts: { all: ['Colour'] } },
    { key: 'bike-rack', kind: 'bikeRack', name: 'Bike rack', words: 'bicycle cycle stand', size: [1800, 700], z: [0, 800] },
  ] },
]
/** The sorts of a kind to choose between, such as a hob's 2, 4 and 6 burners. */
export const sortsOf = kind => GROUPS.flatMap(g => g.things).filter(t => t.kind === kind && t.sort)
/** Which of them an item on a plan is: the one with its options. */
export const sortOf = item => sortsOf(item?.kind).find(t => ['burners', 'front', 'back', 'shade', 'decks'].every(k => (t.options[k] || 0) === (item.options?.[k] || 0)))
const BY_KIND = new Map(GROUPS.flatMap(g => g.things.map(t => [t.kind, { ...t, group: g.name }])).reverse())

/** The catalogue's thing for an item on a plan, or what one of the group's own is (undefined for a kind it doesn't offer). */
export const thingOf = item => (item?.kind === 'made' ? madeOf(item) : item?.kind === 'model' ? ownModelOf(item) : item?.kind === NEON_KIND ? neonOf() : BY_KIND.get(item?.kind))
/** From how high to how high one hangs from a ceiling at `top`: right under it as tall as it was, or down to where it hung. */
export const hangFrom = (thing, z, top) => (thing.flush ? [Math.max(0, top - (z[1] - z[0])), top] : [Math.max(0, Math.min(z[0], top - 600)), top])
/** 'wall', 'top', 'ceiling' or null: a kitchen screen on an arm or a stand is as its plan says. */
export const standsOn = item => thingOf(item)?.on || null

const plain = v => v.toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
const ALL = GROUPS.flatMap(g => g.things.map(t => ({ t, name: plain(t.name), text: plain([t.name, t.words, g.name].join(' ')) })))
// One or two letters only begin a word: 'in' isn't every sink and cabinet.
const answers = (text, w) => (w.length > 2 ? text : ' ' + text).includes(w.length > 2 ? w : ' ' + w)
/** Whether a name says every word typed. */
export const saysAll = (typed, name) => plain(typed).split(' ').filter(Boolean).every(w => answers(plain(name), w))
/** The things that answer to every word typed, wherever it is in theirs, those whose own name does first. */
export function findThings(typed) {
  const want = plain(typed).split(' ').filter(Boolean)
  if (!want.length) return []
  const fits = ALL.filter(a => want.every(w => answers(a.text, w)))
  return [...fits.filter(a => want.every(w => answers(a.name, w))), ...fits.filter(a => !want.every(w => answers(a.name, w)))].map(a => a.t)
}
