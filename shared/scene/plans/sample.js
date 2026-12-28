// A made-up restaurant for the scene (docs/RESTAURANT_SCENE.md): a counter
// with two tills under three menu screens, a kitchen with a fryer line and a
// pass, two kiosks and a few seats. Nobody's real floor. Millimetres: x to
// the right, y down the sheet, z up.

import { oneLevel } from '../levels.js'

export const SAMPLE_PLAN = oneLevel({
  name: 'Sample restaurant',
  accent: 0xb8452f,
  high: 3200,
  view: [0, 0, 9600, 8200],
  rooms: [
    { id: 'hall', floor: 'stone', outline: [[0, 0], [5900, 0], [5900, 8200], [0, 8200]], zones: [{ floor: 'wood', outline: [[0, 4300], [2700, 4300], [2700, 8200], [0, 8200]] }] },
    { id: 'kitchen', floor: 'kitchen', outline: [[5900, 0], [9600, 0], [9600, 8200], [5900, 8200]] },
  ],
  walls: [
    { id: 'north', line: [[0, 0], [5900, 0]], z: [0, 3000], finish: 'cream' },
    { id: 'kitchen-north', line: [[5900, 0], [9600, 0]], z: [0, 2600], finish: 'tile' },
    { id: 'kitchen-east', line: [[9600, 0], [9600, 8200]], z: [0, 2600], finish: 'tile' },
  ],
  items: [
    { id: 'menu-screens', kind: 'menuScreens', name: 'Menu screens', at: [1500, 20, 5700, 100], z: [1900, 2700], faces: 'south', solid: false, options: { count: 3 } },
    { id: 'bottle-fridge', kind: 'bottleFridge', name: 'Bottle fridge', at: [600, 60, 1300, 700], z: [0, 1900], faces: 'south' },
    { id: 'drinks-machine', kind: 'drinksMachine', name: 'Drinks machine', at: [1500, 150, 2000, 700], z: [900, 1620], faces: 'south', solid: false },
    { id: 'back-counter', kind: 'cabinet', name: 'Back counter', at: [1400, 60, 5700, 700], z: [0, 900], faces: 'south' },
    { id: 'counter', kind: 'counter', name: 'Order counter', outline: [[1700, 1900], [5900, 1900], [5900, 4700], [5300, 4700], [5300, 2500], [1700, 2500]], z: [0, 950] },
    { id: 'till-1', kind: 'till', name: 'Till 1', spot: [2600, 2200], size: [800, 540], z: [950, 1380], faces: 'north', solid: false },
    { id: 'till-2', kind: 'till', name: 'Till 2', spot: [4200, 2200], size: [800, 540], z: [950, 1380], faces: 'north', solid: false },
    { id: 'kiosk-1', kind: 'kiosk', name: 'Kiosk 1', spot: [500, 1900], size: [450, 200], z: [0, 1750], faces: 'south' },
    { id: 'kiosk-2', kind: 'kiosk', name: 'Kiosk 2', spot: [500, 3000], size: [450, 250], z: [0, 1750], faces: 'east', options: { sides: 2 } },
    { id: 'order-status', kind: 'statusScreen', name: 'Order status', at: [5860, 5100, 5900, 6100], z: [1500, 2060], faces: 'west', solid: false },
    { id: 'pass', kind: 'drawerBench', name: 'Pass', at: [5950, 2600, 6750, 4700], z: [0, 900], faces: 'east' },
    { id: 'heated-shelf', kind: 'heatedShelf', name: 'Heated shelf', at: [5950, 2700, 6350, 4600], z: [900, 1500], faces: 'east', solid: false },
    { id: 'sauce-table', kind: 'sauceTable', name: 'Sauce table', at: [5950, 4760, 6750, 7000], z: [0, 900], faces: 'east' },
    { id: 'fridge', kind: 'fridge', name: 'Fridge', at: [8800, 300, 9560, 1100], z: [0, 2000], faces: 'west' },
    { id: 'prep-bench', kind: 'drawerBench', name: 'Prep bench', at: [8800, 1150, 9560, 2700], z: [0, 900], faces: 'west' },
    { id: 'fryer-1', kind: 'fryer', name: 'Fryer 1', at: [8720, 2760, 9560, 3760], z: [0, 900], faces: 'west' },
    { id: 'fryer-2', kind: 'fryer', name: 'Fryer 2', at: [8720, 3780, 9560, 4780], z: [0, 900], faces: 'west' },
    { id: 'hood', kind: 'hood', name: 'Extraction', at: [8300, 2660, 9560, 4880], z: [2000, 2560], faces: 'west', solid: false },
    { id: 'fry-bin', kind: 'fryBin', name: 'Fries station', at: [8800, 4840, 9560, 5500], z: [0, 880], faces: 'west' },
    { id: 'finish-bench', kind: 'drawerBench', name: 'Bench', at: [8800, 5560, 9560, 7000], z: [0, 900], faces: 'west' },
    { id: 'sink', kind: 'sinkTable', name: 'Sink', at: [6100, 60, 8300, 700], z: [0, 900], faces: 'south' },
    { id: 'kitchen-screen-1', kind: 'screen', name: 'Kitchen screen, fries', at: [9480, 5700, 9560, 6700], z: [1350, 1930], faces: 'west', solid: false },
    { id: 'pass-screen', kind: 'screen', name: 'Kitchen screen, pass', at: [6040, 3300, 6120, 4000], z: [1560, 1960], faces: 'east', solid: false },
    { id: 'bin', kind: 'pedalBin', name: 'Bin', at: [6000, 7300, 6400, 7700], z: [0, 800], faces: 'east' },
    { id: 'bench', kind: 'windowBench', name: 'Bench', outline: [[300, 5000], [800, 5000], [800, 7700], [300, 7700]], z: [0, 450] },
    { id: 'table-1', kind: 'roundTable', name: 'Table 1', spot: [1350, 5500], size: [700, 700], z: [0, 750] },
    { id: 'table-2', kind: 'roundTable', name: 'Table 2', spot: [1350, 7000], size: [700, 700], z: [0, 750] },
    { id: 'stool-1', kind: 'slatStool', name: 'Stool', spot: [2050, 5500], size: [380, 380], z: [0, 460] },
    { id: 'stool-2', kind: 'slatStool', name: 'Stool', spot: [2050, 7000], size: [380, 380], z: [0, 460] },
    { id: 'plant-1', kind: 'plant', name: 'Plant', spot: [350, 4600], size: [400, 400], z: [0, 1000] },
    { id: 'plant-2', kind: 'plant', name: 'Plant', spot: [5550, 7800], size: [440, 440], z: [0, 1150] },
  ],
  looks: [{ name: 'Counter', at: [3800, 1400] }, { name: 'Kitchen', at: [7900, 4200] }],
  spots: {
    door: [3600, 8000], collect: [4950, 4200], collectLook: [1, 0], tillStaff: 2,
    wait: [[4300, 5400], [3500, 5900], [4500, 6500], [3300, 7000], [5000, 7300], [3900, 4600]],
    cooks: [['fryer-1', 'fryer-2', 'sauce-table'], ['pass', 'fry-bin', 'sauce-table'], ['prep-bench', 'fryer-2', 'pass']],
  },
})
