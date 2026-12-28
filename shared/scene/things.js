// The things the store designer offers (docs/RESTAURANT_SCENE.md 9), each at
// its usual size: { key, kind, name, size: [along its front, front to back],
// z: [bottom, top], ... } in millimetres. How a kind looks is three/kinds.js
// (the office's); what a kind takes as a device is places.js.
//
//   on: 'wall'  hangs on a wall, its back to it
//   on: 'top'   stands on a counter or a bench: its height comes from it
//   solid: false  nobody walks round it
//   sort: '4'   one of several sorts of a kind, with `called` the name they share

const wall = { on: 'wall', solid: false }
const top = { on: 'top', solid: false }

export const GROUPS = [
  { name: 'Counter and tills', things: [
    { key: 'counter', kind: 'counter', name: 'Counter', size: [2400, 600], z: [0, 950] },
    { key: 'till', kind: 'till', name: 'Till', size: [500, 480], z: [950, 1380], ...top },
    { key: 'cabinet', kind: 'cabinet', name: 'Cabinet', size: [1200, 600], z: [0, 900] },
    { key: 'cash-machine', kind: 'cashMachine', name: 'Cash machine', size: [640, 520], z: [260, 1030] },
  ] },
  { name: 'Kiosks', things: [
    { key: 'kiosk', kind: 'kiosk', name: 'Kiosk', size: [450, 200], z: [0, 1750] },
    { key: 'kiosk-two', kind: 'kiosk', name: 'Two sided kiosk', size: [450, 250], z: [0, 1750], options: { sides: 2 } },
  ] },
  { name: 'Screens', things: [
    { key: 'menu-screens', kind: 'menuScreens', name: 'Menu screens', size: [3300, 80], z: [1900, 2520], options: { count: 3 }, ...wall },
    { key: 'order-screen', kind: 'statusScreen', name: 'Order number screen', size: [1000, 60], z: [1600, 2170], ...wall },
    { key: 'kitchen-screen', kind: 'screen', name: 'Kitchen screen', size: [700, 80], z: [1450, 1850], ...wall },
    { key: 'video-wall', kind: 'videoWall', name: 'Video wall', size: [1360, 70], z: [900, 2430], ...wall },
  ] },
  { name: 'Cooking', things: [
    { key: 'hob-2', kind: 'gasHob', called: 'Gas hob', sort: '2', name: 'Gas hob, 2 burners', size: [400, 770], z: [0, 900], options: { burners: 2 } },
    { key: 'hob-4', kind: 'gasHob', called: 'Gas hob', sort: '4', name: 'Gas hob, 4 burners', size: [600, 770], z: [0, 900], options: { burners: 4 } },
    { key: 'hob-6', kind: 'gasHob', called: 'Gas hob', sort: '6', name: 'Gas hob, 6 burners', size: [900, 770], z: [0, 900], options: { burners: 6 } },
    { key: 'wok-1', kind: 'wokCooker', called: 'Wok cooker', sort: '1', name: 'Wok cooker, 1 wok', size: [600, 750], z: [0, 850], options: { front: 1 } },
    { key: 'wok-2', kind: 'wokCooker', called: 'Wok cooker', sort: '2', name: 'Wok cooker, 2 woks', size: [1100, 750], z: [0, 850], options: { front: 2 } },
    { key: 'wok-3', kind: 'wokCooker', called: 'Wok cooker', sort: '3', name: 'Wok cooker, 3 woks', size: [1500, 750], z: [0, 850], options: { front: 3 } },
    { key: 'wok-2-1', kind: 'wokCooker', called: 'Wok cooker', sort: '2+1', name: 'Wok cooker, 2 + 1 small', size: [1100, 1000], z: [0, 850], options: { front: 2, back: 1 } },
    { key: 'wok-3-2', kind: 'wokCooker', called: 'Wok cooker', sort: '3+2', name: 'Wok cooker, 3 + 2 small', size: [1500, 1000], z: [0, 850], options: { front: 3, back: 2 } },
    { key: 'fryer', kind: 'fryer', name: 'Fryer', size: [1000, 840], z: [0, 900] },
    { key: 'rice-cooker', kind: 'riceCooker', name: 'Rice cooker, 20 litres', called: 'Rice cooker', size: [560, 480], z: [900, 1315], ...top },
    { key: 'microwave', kind: 'microwave', name: 'Microwave', size: [510, 430], z: [900, 1210], ...top },
    { key: 'hood', kind: 'hood', name: 'Extraction hood', size: [2200, 1200], z: [2000, 2560], solid: false },
  ] },
  { name: 'Keeping warm', things: [
    { key: 'hot-cupboard', kind: 'hotCupboard', name: 'Hot cupboard', size: [500, 500], z: [0, 900] },
    { key: 'fries', kind: 'fryBin', name: 'Fries station', size: [660, 760], z: [0, 880] },
    { key: 'heated-shelf', kind: 'heatedShelf', name: 'Heated shelf', size: [1500, 400], z: [900, 1500], ...top },
    { key: 'warming-drawers', kind: 'drawerWarmer', name: 'Warming drawers', size: [700, 700], z: [0, 1540] },
    { key: 'round-warmer', kind: 'roundWarmer', name: 'Round warmer', size: [460, 460], z: [900, 1160], ...top },
  ] },
  { name: 'Preparing', things: [
    { key: 'bench', kind: 'drawerBench', name: 'Bench', size: [1500, 760], z: [0, 900] },
    { key: 'sauce-table', kind: 'sauceTable', name: 'Sauce table', size: [2000, 800], z: [0, 900] },
    { key: 'double-shelf', kind: 'doubleShelf', name: 'Double shelf', size: [1500, 400], z: [1330, 1700], solid: false },
    { key: 'wall-shelf', kind: 'wallShelf', name: 'Wall shelf', size: [1200, 300], z: [1450, 1490], ...wall },
    { key: 'rack', kind: 'rack', name: 'Rack on wheels', size: [1360, 460], z: [0, 1800] },
  ] },
  { name: 'Fridges and drinks', things: [
    { key: 'fridge', kind: 'fridge', name: 'Fridge', size: [750, 800], z: [0, 2000] },
    { key: 'bottle-fridge', kind: 'bottleFridge', name: 'Bottle fridge', size: [600, 600], z: [0, 1900] },
    { key: 'drinks-machine', kind: 'drinksMachine', name: 'Drinks machine', size: [500, 550], z: [900, 1620], ...top },
    { key: 'drinks-tower', kind: 'drinksTower', name: 'Drinks tower', size: [230, 260], z: [900, 1420], ...top },
    { key: 'shake-machine', kind: 'shakeMachine', name: 'Milkshake machine', size: [420, 500], z: [900, 1660], ...top },
  ] },
  { name: 'Washing and bins', things: [
    { key: 'sink', kind: 'sinkTable', name: 'Sink', size: [1800, 700], z: [0, 900] },
    { key: 'hand-basin', kind: 'handBasin', name: 'Hand basin', size: [400, 400], z: [700, 1000], ...wall },
    { key: 'dishwasher', kind: 'dishwasher', name: 'Dishwasher', size: [660, 660], z: [40, 860] },
    { key: 'pedal-bin', kind: 'pedalBin', name: 'Bin', size: [400, 400], z: [0, 800] },
    { key: 'round-bin', kind: 'roundBin', name: 'Round bin', size: [420, 420], z: [0, 800] },
  ] },
  { name: 'Seating', things: [
    { key: 'table', kind: 'roundTable', name: 'Table', size: [700, 700], z: [0, 750] },
    { key: 'stool', kind: 'slatStool', name: 'Stool', size: [380, 380], z: [0, 460] },
    { key: 'long-bench', kind: 'windowBench', name: 'Long seat', size: [2000, 500], z: [0, 450] },
    { key: 'round-seat', kind: 'ringBench', name: 'Round seat', size: [2000, 2000], z: [0, 450] },
    { key: 'plant', kind: 'plant', name: 'Plant', size: [400, 400], z: [0, 1100] },
  ] },
  { name: 'Between levels', things: [
    { key: 'stairs', kind: 'stairs', name: 'Stairs', size: [1200, 4760], z: [0, 3300], options: { shape: 'straight' } },
    { key: 'escalator', kind: 'escalator', name: 'Escalator', size: [1360, 10100], z: [0, 3300], options: { runs: 'up' } },
    { key: 'escalators', kind: 'escalator', called: 'Escalators', name: 'Escalators, up and down', size: [2720, 10100], z: [0, 3300], options: { runs: 'pair' } },
    { key: 'lift', kind: 'lift', name: 'Lift', size: [1550, 1820], z: [0, 3300], options: {} },
    { key: 'void', kind: 'void', name: 'Opening in the floor', size: [2000, 2000], z: [0, 1100] },
  ] },
  { name: 'Doors and windows', things: [
    { key: 'sliding-doors', kind: 'slidingDoors', name: 'Sliding doors', size: [2000, 140], z: [0, 2300], ...wall },
    { key: 'door', kind: 'plainDoor', name: 'Door', size: [900, 50], z: [0, 2100], ...wall },
    { key: 'doorway', kind: 'doorway', name: 'Doorway', size: [1000, 100], z: [0, 2100], ...wall },
    { key: 'window', kind: 'window', name: 'Window', size: [1500, 100], z: [900, 2100], ...wall },
    { key: 'hatch', kind: 'hatch', name: 'Serving hatch', size: [1200, 100], z: [950, 1600], ...wall },
  ] },
  { name: 'Signs and columns', things: [
    { key: 'sign', kind: 'wallSign', name: 'Sign', size: [1000, 50], z: [2100, 2350], ...wall },
    { key: 'panel', kind: 'accentPanel', name: 'Coloured panel', size: [1200, 40], z: [0, 2600], ...wall },
    { key: 'column', kind: 'plainColumn', name: 'Column', size: [300, 300], z: [0, 3000] },
    { key: 'round-column', kind: 'roundColumn', name: 'Round column', size: [400, 400], z: [0, 3000] },
    { key: 'mat', kind: 'mat', name: 'Door mat', size: [1800, 1200], z: [0, 8], solid: false },
  ] },
]
/** The sorts of a kind to choose between, such as a hob's 2, 4 and 6 burners. */
export const sortsOf = kind => GROUPS.flatMap(g => g.things).filter(t => t.kind === kind && t.sort)
/** Which of them an item on a plan is: the one with its options. */
export const sortOf = item => sortsOf(item?.kind).find(t => ['burners', 'front', 'back'].every(k => (t.options[k] || 0) === (item.options?.[k] || 0)))
const BY_KIND = new Map(GROUPS.flatMap(g => g.things.map(t => [t.kind, { ...t, group: g.name }])).reverse())

/** The catalogue's thing for an item on a plan (undefined for a kind it doesn't offer). */
export const thingOf = item => BY_KIND.get(item?.kind)
/** 'wall', 'top' or null: a kitchen screen on an arm or a stand is as its plan says. */
export const standsOn = item => thingOf(item)?.on || null
