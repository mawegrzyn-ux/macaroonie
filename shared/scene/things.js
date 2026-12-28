// The things the store designer offers (docs/RESTAURANT_SCENE.md 9), each at
// its usual size: { key, kind, name, size: [along its front, front to back],
// z: [bottom, top], ... } in millimetres. How a kind looks is three/kinds.js
// (the office's); what a kind takes as a device is places.js.
//
//   on: 'wall'  hangs on a wall, its back to it
//   on: 'top'   stands on a counter or a bench: its height comes from it
//   solid: false  nobody walks round it
//   on: 'ceiling'  hangs from its level's ceiling
//   sort: '4'   one of several sorts of a kind, with `called` the name they share
//   words       what else people call it, for the search (findThings())
//   parts       what can have a colour of its own: { key: [what it is called, 'wood' when woods suit it] },
//               kept in options.look as { key: colour }, a colour as a finish has one (finishes.js)
//   file: true  drawn from a file (the office's scene/things): FLEX is how far its size may go
//
// A kind is never taken away or given another shape: plans have it. One that is
// no longer offered goes from here and is still drawn.
const wall = { on: 'wall', solid: false }
const top = { on: 'top', solid: false }
const seat = { parts: { seat: ['Seat'], frame: ['Frame'] } }
export const FLEX = 0.2 // a file's shape looks wrong when it is stretched further

export const GROUPS = [
  { name: 'Counter, tills and kiosks', short: 'Counter', things: [
    { key: 'counter', kind: 'counter', words: 'bar order desk front', name: 'Counter', size: [2400, 600], z: [0, 950], parts: { front: ['Front'], top: ['Top', 'wood'] } },
    { key: 'till', kind: 'till', words: 'cash register pos checkout', name: 'Till', size: [500, 480], z: [950, 1380], ...top },
    { key: 'cabinet', kind: 'cabinet', words: 'cupboard back counter storage', name: 'Cabinet', size: [1200, 600], z: [0, 900], parts: { front: ['Doors', 'wood'], top: ['Top', 'wood'] } },
    { key: 'cash-machine', kind: 'cashMachine', words: 'coins notes recycler payment', name: 'Cash machine', size: [640, 520], z: [260, 1030] },
    { key: 'kiosk', kind: 'kiosk', words: 'self order terminal', name: 'Kiosk', size: [450, 200], z: [0, 1750] },
    { key: 'kiosk-two', kind: 'kiosk', words: 'self order terminal double', name: 'Two sided kiosk', size: [450, 250], z: [0, 1750], options: { sides: 2 } },
  ] },
  { name: 'Screens', things: [
    { key: 'menu-screens', kind: 'menuScreens', words: 'menu board tv display', name: 'Menu screens', size: [3300, 80], z: [1900, 2520], options: { count: 3 }, ...wall },
    { key: 'order-screen', kind: 'statusScreen', words: 'ready number collection board tv', name: 'Order number screen', size: [1000, 60], z: [1600, 2170], ...wall },
    { key: 'kitchen-screen', kind: 'screen', words: 'kds display tv', name: 'Kitchen screen', size: [700, 80], z: [1450, 1850], ...wall },
    { key: 'video-wall', kind: 'videoWall', words: 'tv advert display', name: 'Video wall', size: [1360, 70], z: [900, 2430], ...wall },
  ] },
  { name: 'Cooking and keeping warm', short: 'Cooking', things: [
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
    { key: 'hood', kind: 'hood', words: 'canopy extractor fan', name: 'Extraction hood', size: [2200, 1200], z: [2000, 2560], solid: false },
    { key: 'hot-cupboard', kind: 'hotCupboard', words: 'warmer holding cabinet', name: 'Hot cupboard', size: [500, 500], z: [0, 900] },
    { key: 'fries', kind: 'fryBin', words: 'chips scoop bin', name: 'Fries station', size: [660, 760], z: [0, 880] },
    { key: 'heated-shelf', kind: 'heatedShelf', words: 'pass gantry warmer lamp', name: 'Heated shelf', size: [1500, 400], z: [900, 1500], ...top },
    { key: 'warming-drawers', kind: 'drawerWarmer', words: 'holding cabinet', name: 'Warming drawers', size: [700, 700], z: [0, 1540] },
    { key: 'round-warmer', kind: 'roundWarmer', words: 'soup kettle bain marie', name: 'Round warmer', size: [460, 460], z: [900, 1160], ...top },
  ] },
  { name: 'Preparing', short: 'Prep', things: [
    { key: 'bench', kind: 'drawerBench', words: 'worktop table prep drawers', name: 'Bench', size: [1500, 760], z: [0, 900] },
    { key: 'sauce-table', kind: 'sauceTable', words: 'prep fridge salad saladette topping', name: 'Sauce table', size: [2000, 800], z: [0, 900] },
    { key: 'double-shelf', kind: 'doubleShelf', words: 'rack pass', name: 'Double shelf', size: [1500, 400], z: [1330, 1700], solid: false },
    { key: 'wall-shelf', kind: 'wallShelf', words: 'rack', name: 'Wall shelf', size: [1200, 300], z: [1450, 1490], ...wall },
    { key: 'rack', kind: 'rack', words: 'trolley shelving racking storage', name: 'Rack on wheels', size: [1360, 460], z: [0, 1800] },
  ] },
  { name: 'Fridges and drinks', short: 'Drinks', things: [
    { key: 'fridge', kind: 'fridge', words: 'freezer refrigerator cold', name: 'Fridge', size: [750, 800], z: [0, 2000] },
    { key: 'bottle-fridge', kind: 'bottleFridge', words: 'drinks cooler display chiller', name: 'Bottle fridge', size: [600, 600], z: [0, 1900] },
    { key: 'coffee-machine', kind: 'coffeeMachine', name: 'Coffee machine', words: 'espresso barista cafe latte', size: [740, 520], z: [900, 1450], parts: { body: ['Colour'] }, ...top },
    { key: 'drinks-machine', kind: 'drinksMachine', words: 'soda fountain post mix soft drinks', name: 'Drinks machine', size: [500, 550], z: [900, 1620], ...top },
    { key: 'drinks-tower', kind: 'drinksTower', words: 'beer tap draught pump', name: 'Drinks tower', size: [230, 260], z: [900, 1420], ...top },
    { key: 'shake-machine', kind: 'shakeMachine', words: 'ice cream soft serve milkshake', name: 'Milkshake machine', size: [420, 500], z: [900, 1660], ...top },
  ] },
  { name: 'Washing and bins', short: 'Washing', things: [
    { key: 'sink', kind: 'sinkTable', words: 'wash basin tap', name: 'Sink', size: [1800, 700], z: [0, 900] },
    { key: 'hand-basin', kind: 'handBasin', words: 'wash sink', name: 'Hand basin', size: [400, 400], z: [700, 1000], ...wall },
    { key: 'dishwasher', kind: 'dishwasher', words: 'glasswasher', name: 'Dishwasher', size: [660, 660], z: [40, 860] },
    { key: 'pedal-bin', kind: 'pedalBin', words: 'rubbish trash waste', name: 'Bin', size: [400, 400], z: [0, 800] },
    { key: 'round-bin', kind: 'roundBin', words: 'rubbish trash waste', name: 'Round bin', size: [420, 420], z: [0, 800] },
  ] },
  { name: 'Seating', things: [
    { key: 'padded-chair', kind: 'paddedChair', name: 'Padded chair', words: 'dining upholstered leather seat', size: [430, 580], z: [0, 970], file: true, ...seat },
    { key: 'wooden-chair', kind: 'woodenChair', name: 'Wooden chair', words: 'dining seat', size: [430, 540], z: [0, 960], file: true, parts: { all: ['Colour'] } },
    { key: 'plastic-chair', kind: 'plasticChair', name: 'Plastic chair', words: 'garden outdoor terrace patio seat', size: [640, 630], z: [0, 880], file: true, parts: { all: ['Colour'] } },
    { key: 'armchair', kind: 'armchair', name: 'Armchair', words: 'lounge sofa easy waiting seat', size: [820, 990], z: [0, 1020], file: true, parts: { seat: ['Cushions'], frame: ['Frame', 'wood'] } },
    { key: 'high-stool', kind: 'highStool', name: 'High stool', words: 'bar chair counter seat', size: [460, 470], z: [0, 1020], file: true, ...seat },
    { key: 'round-stool', kind: 'roundStool', name: 'Round high stool', words: 'bar chair counter seat', size: [350, 350], z: [0, 880], file: true, ...seat },
    { key: 'booth', kind: 'booth', name: 'Booth', words: 'banquette sofa bench diner padded seat', size: [1300, 620], z: [0, 1150], parts: { seat: ['Seat'], frame: ['Frame', 'wood'] } },
    { key: 'table', kind: 'roundTable', words: 'round', name: 'Table', size: [700, 700], z: [0, 750], parts: { top: ['Top', 'wood'], base: ['Base'] } },
    { key: 'stool', kind: 'slatStool', words: 'seat', name: 'Stool', size: [380, 380], z: [0, 460], parts: { seat: ['Seat', 'wood'], frame: ['Legs', 'wood'] } },
    { key: 'long-bench', kind: 'windowBench', words: 'bench window seat', name: 'Long seat', size: [2000, 500], z: [0, 450], parts: { seat: ['Seat', 'wood'], base: ['Base', 'wood'] } },
    { key: 'round-seat', kind: 'ringBench', words: 'bench ring', name: 'Round seat', size: [2000, 2000], z: [0, 450], parts: { seat: ['Seat'], base: ['Base'] } },
  ] },
  { name: 'Lights and plants', short: 'Decor', things: [
    { key: 'globe-lamp', kind: 'globeLamp', name: 'Globe lamp', words: 'light pendant hanging ceiling glass', size: [430, 430], z: [1900, 3000], on: 'ceiling', solid: false, parts: { frame: ['Metal'] } },
    { key: 'tall-plant', kind: 'tallPlant', name: 'Tall plant', words: 'pot tree leaves green', size: [590, 630], z: [0, 1340], file: true, parts: { pot: ['Pot'] } },
    { key: 'leafy-plant', kind: 'leafyPlant', name: 'Leafy plant', words: 'pot leaves green', size: [700, 660], z: [0, 840], file: true, parts: { pot: ['Pot'] } },
    { key: 'small-plant', kind: 'smallPlant', name: 'Small plant', words: 'pot succulent cactus table', size: [170, 180], z: [750, 1020], file: true, parts: { pot: ['Pot'] }, ...top },
    { key: 'plant', kind: 'plant', words: 'pot spiky agave', name: 'Spiky plant', size: [400, 400], z: [0, 1100], parts: { pot: ['Pot'] } },
  ] },
  { name: 'Between levels', short: 'Levels', things: [
    { key: 'stairs', kind: 'stairs', words: 'steps staircase', name: 'Stairs', size: [1200, 4760], z: [0, 3300], options: { shape: 'straight' } },
    { key: 'escalator', kind: 'escalator', words: 'moving', name: 'Escalator', size: [1360, 10100], z: [0, 3300], options: { runs: 'up' } },
    { key: 'escalators', kind: 'escalator', words: 'moving', called: 'Escalators', name: 'Escalators, up and down', size: [2720, 10100], z: [0, 3300], options: { runs: 'pair' } },
    { key: 'lift', kind: 'lift', words: 'elevator', name: 'Lift', size: [1550, 1820], z: [0, 3300], options: {} },
    { key: 'void', kind: 'void', words: 'hole atrium', name: 'Opening in the floor', size: [2000, 2000], z: [0, 1100] },
  ] },
  { name: 'Doors and windows', short: 'Doors', things: [
    { key: 'sliding-doors', kind: 'slidingDoors', words: 'entrance automatic', name: 'Sliding doors', size: [2000, 140], z: [0, 2300], ...wall },
    { key: 'door', kind: 'plainDoor', name: 'Door', size: [900, 50], z: [0, 2100], ...wall },
    { key: 'doorway', kind: 'doorway', words: 'opening arch', name: 'Doorway', size: [1000, 100], z: [0, 2100], ...wall },
    { key: 'window', kind: 'window', words: 'glass', name: 'Window', size: [1500, 100], z: [900, 2100], ...wall },
    { key: 'hatch', kind: 'hatch', words: 'pass kitchen window', name: 'Serving hatch', size: [1200, 100], z: [950, 1600], ...wall },
  ] },
  { name: 'Signs and columns', short: 'Signs', things: [
    { key: 'sign', kind: 'wallSign', words: 'logo name', name: 'Sign', size: [1000, 50], z: [2100, 2350], parts: { all: ['Colour'] }, ...wall },
    { key: 'panel', kind: 'accentPanel', words: 'accent board', name: 'Coloured panel', size: [1200, 40], z: [0, 2600], parts: { all: ['Colour'] }, ...wall },
    { key: 'column', kind: 'plainColumn', words: 'pillar post', name: 'Column', size: [300, 300], z: [0, 3000], parts: { all: ['Colour'] } },
    { key: 'round-column', kind: 'roundColumn', words: 'pillar post', name: 'Round column', size: [400, 400], z: [0, 3000] },
    { key: 'mat', kind: 'mat', words: 'entrance rug', name: 'Door mat', size: [1800, 1200], z: [0, 8], solid: false },
  ] },
]
/** The sorts of a kind to choose between, such as a hob's 2, 4 and 6 burners. */
export const sortsOf = kind => GROUPS.flatMap(g => g.things).filter(t => t.kind === kind && t.sort)
/** Which of them an item on a plan is: the one with its options. */
export const sortOf = item => sortsOf(item?.kind).find(t => ['burners', 'front', 'back'].every(k => (t.options[k] || 0) === (item.options?.[k] || 0)))
const BY_KIND = new Map(GROUPS.flatMap(g => g.things.map(t => [t.kind, { ...t, group: g.name }])).reverse())

/** The catalogue's thing for an item on a plan (undefined for a kind it doesn't offer). */
export const thingOf = item => BY_KIND.get(item?.kind)
/** 'wall', 'top', 'ceiling' or null: a kitchen screen on an arm or a stand is as its plan says. */
export const standsOn = item => thingOf(item)?.on || null

const plain = v => v.toLowerCase().replace(/[^a-z0-9 ]/g, ' ')
const ALL = GROUPS.flatMap(g => g.things.map(t => ({ t, name: plain(t.name), text: plain([t.name, t.words, g.name].join(' ')) })))
/** The things that answer to every word typed, wherever it is in theirs, those whose own name does first. */
export function findThings(typed) {
  const want = plain(typed).split(' ').filter(Boolean)
  if (!want.length) return []
  // One or two letters only begin a word: 'in' isn't every sink and cabinet.
  const answers = (text, w) => (w.length > 2 ? text : ' ' + text).includes(w.length > 2 ? w : ' ' + w)
  const fits = ALL.filter(a => want.every(w => answers(a.text, w)))
  return [...fits.filter(a => want.every(w => answers(a.name, w))), ...fits.filter(a => !want.every(w => answers(a.name, w)))].map(a => a.t)
}
