// The store designer's list of things: what is in it, its files and pictures, and
// what may be changed of one (shared/scene/things.js, edit.js; the office's scene/things).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { addThing, change, colourPart, emptyRoom, find, limitsOf, sizeTo } from '../scene/edit.js'
import { checkPlan } from '../scene/plan.js'
import { READY_PLANS } from '../scene/plans/index.js'
import { GROUPS, findThings, thingOf } from '../scene/things.js'

const HOME = new URL('../../admin/src/components/scene/things/', import.meta.url)
const register = JSON.parse(fs.readFileSync(new URL('register.json', HOME)))
const files = fs.readdirSync(new URL('files/', HOME))
const all = GROUPS.flatMap(g => g.things)
const room = () => emptyRoom({ wide: 8000, deep: 6000 })
const put = key => { const { plan, id } = addThing(room(), all.find(t => t.key === key), [4000, 3000]); return { plan, id, item: find(plan, id) } }

// Plans have these: one may stop being offered, and is then still drawn, but none is ever renamed.
const KINDS = 'foodLift counter till cabinet cashMachine kiosk menuScreens statusScreen screen videoWall gasHob wokCooker combiOven fryer riceCooker microwave hood hotCupboard fryBin heatedShelf drawerWarmer roundWarmer drawerBench sauceTable doubleShelf wallShelf rack fridge bottleFridge coffeeMachine drinksMachine drinksTower shakeMachine sinkTable handBasin dishwasher pedalBin roundBin paddedChair woodenChair plasticChair armchair highStool roundStool booth roundTable slatStool windowBench ringBench globeLamp shadeLamp lampRow spotTrack ceilingPanel tubeLight wallLamp tableLamp festoon coffeeGrinder beanMachine filterCoffee cupStack blender juicer teaSealer barCounter backBar beerTaps barSink wineRack wineBottles glassRack diningTable highTable windowBar lowTable picnicTable parasol patioHeater metalChair mouldedChair boothPair cornerBooth banquette sofa childChair tallPlant leafyPlant smallPlant plant stairs escalator lift void balustrade platform slidingDoors plainDoor doorway window hatch convectionOven griddle chargrill contactGrill salamander pizzaOven conveyorOven domeOven kebabGrill rotisserie noodleBoiler steamerStack teppanTable inductionHob charcoalOven bainMarie heatLamps saladCounter pizzaCounter doughMixer standMixer doughRoller slicer vegCutter vacuumPacker butcherBlock potRail counterFridge chestFreezer iceCreamDisplay blastChiller coldRoom iceMachine wireShelving storeShelves ingredientBins breadCrates gasBottle lockers safe hoodWasher glasswasher rinseSink mopSink mopBucket soapTowels wasteStation wheeledBin ticketPrinter chandelier lightStrip hangingPlant planter greenWall glassDoor swingDoor stripCurtain rollerShutter shopFront radiator airCon airDuct mirror neonSign hangingSign menuBoard wallClock divider slatScreen bookShelf woodStack rug wallPiece toilet toiletCubicle toiletRails urinal washBasins babyTable handDryer toiletSign fireExtinguisher fireBlanket alarmButton exitSign firstAid wetFloor handNotice smokeDetector securityCamera awning parkBench barrier pavementSign potTree bollard bikeRack wallSign logo picture accentPanel plainColumn roundColumn mat'.split(' ')

test('every kind there was is still there, each key is one thing\'s, and each can be put on a plan that saves', () => {
  const kinds = new Set(all.map(t => t.kind))
  assert.deepEqual(KINDS.filter(k => !kinds.has(k)), [])
  assert.equal(new Set(all.map(t => t.key)).size, all.length)
  for (const t of all.filter(x => !['stairs', 'escalator', 'lift'].includes(x.kind))) assert.equal(checkPlan(put(t.key).plan), null, t.key)
})

test('everything on the ready made plans has a drawing: an unknown kind is a plain block', () => {
  const dir = new URL('../three/', HOME)
  const drawn = fs.readdirSync(dir).filter(f => f.endsWith('.js')).map(f => fs.readFileSync(new URL(f, dir), 'utf8')).join('\n')
  for (const plan of READY_PLANS) for (const kind of new Set(plan.items.map(i => i.kind))) assert.ok(new RegExp(`^\\s+${kind}(\\(|:|,)|^KINDS\\.${kind} = |[{,] ${kind}\\b`, 'm').test(drawn) || register.some(e => e.kind === kind), `${plan.name}: ${kind}`)
})

test('each group has its colour on the plan', () => {
  const sheet = fs.readFileSync(new URL('../designer/PlanSheet.jsx', HOME), 'utf8')
  for (const g of GROUPS) assert.match(sheet, new RegExp(`['\\s]${g.name}'?: '#`), g.name)
})

test('each file is in the register as it is, free to use, and small enough', () => {
  assert.deepEqual(files.toSorted(), register.map(e => e.file).toSorted())
  for (const e of register) {
    const file = fs.readFileSync(new URL('files/' + e.file, HOME))
    assert.equal(createHash('sha256').update(file).digest('hex'), e.sha256, e.name)
    assert.equal(e.licence, 'CC0 1.0', e.name)
    assert.ok(e.address && e.licence_read && e.read_on, e.name)
    const [most, kb] = /Chair|Stool/i.test(e.name) ? [1600, 100] : /Plant/.test(e.name) ? [6000, 260] : [3000, 120]
    assert.ok(e.triangles <= most && e.bytes <= kb * 1024, `${e.name}: ${e.triangles} triangles, ${Math.round(e.bytes / 1024)} KB`)
  }
})

test('what is drawn from a file has one, at its own size and with the parts it offers', () => {
  for (const t of all.filter(x => x.file)) {
    const e = register.find(r => r.name === t.kind)
    assert.ok(e, t.key)
    for (const [mine, its] of [[t.size[0], 0], [t.z[1] - t.z[0], 1], [t.size[1], 2]].map(([v, k]) => [v, e.size_mm[k]])) assert.ok(Math.abs(mine - its) <= 15, `${t.key}: ${mine} and ${its}`)
    const file = fs.readFileSync(new URL('files/' + e.file, HOME))
    const head = JSON.parse(file.subarray(4, 4 + file.readUInt32LE(0)))
    for (const part of Object.keys(t.parts)) assert.ok(head.sets.some(s => s.part === part), t.key + ' ' + part)
  }
})

test('each thing has a picture (run things/make/pictures.mjs after adding one)', () => {
  assert.deepEqual(JSON.parse(fs.readFileSync(new URL('pictures.json', HOME))).keys, all.map(t => t.key))
})

test('a thing is found by its name or by what else people call it', () => {
  const keys = typed => findThings(typed).map(t => t.key)
  assert.ok(['padded-chair', 'wooden-chair', 'plastic-chair', 'armchair'].every((k, i) => keys('chair')[i] === k))
  assert.equal(keys('espresso')[0], 'coffee-machine')
  assert.ok(keys('Cooker').includes('hob-4') && keys('sofa').includes('booth'))
  assert.deepEqual(keys('high stool').slice(0, 2), ['high-stool', 'round-stool'])
  assert.deepEqual([keys('  '), keys('zzz')], [[], []])
  assert.ok(!keys('in').includes('sink'))
})

test('a part takes a colour, or the brand\'s, and goes back to how it comes; no other value is kept', () => {
  const { plan, id } = put('booth')
  const two = colourPart(colourPart(plan, id, 'seat', 'brand:primary'), id, 'frame', 0x5d3f2b)
  assert.deepEqual(find(two, id).options.look, { seat: 'brand:primary', frame: 0x5d3f2b })
  assert.equal(checkPlan(two), null)
  const back = colourPart(colourPart(two, id, 'seat', null), id, 'frame', null)
  assert.deepEqual(find(back, id), find(plan, id))
  for (const look of [{ seat: 'red' }, { seat: null }, 'red', ['x'], Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['p' + i, 1]))]) assert.match(checkPlan(change(plan, id, { options: { look } })), /colour/)
})

test('one from a file keeps near its size, any other goes as far as before', () => {
  const chair = put('padded-chair')
  assert.deepEqual(limitsOf(chair.item).wide, [344, 516])
  assert.deepEqual(find(sizeTo(chair.plan, chair.id, { wide: 5000, z: [0, 100] }), chair.id).size[0], 516)
  assert.equal(find(sizeTo(chair.plan, chair.id, { z: [0, 100] }), chair.id).z[1], 776)
  const booth = put('booth')
  assert.equal(find(sizeTo(booth.plan, booth.id, { wide: 5000 }), booth.id).size[0], 5000)
})

test('a lamp hangs from its own level\'s ceiling, and a small plant stands on a table', () => {
  const { plan, item } = put('globe-lamp')
  assert.equal(item.z[1], plan.levels[0].high)
  assert.equal(thingOf(item).on, 'ceiling')
  const low = { ...room(), levels: [{ ...room().levels[0], high: 2200 }] }
  const hung = addThing(low, all.find(t => t.key === 'globe-lamp'), [4000, 3000])
  assert.deepEqual(find(hung.plan, hung.id).z, [1600, 2200])
  const table = put('table')
  const pot = addThing(table.plan, all.find(t => t.key === 'small-plant'), [4000, 3000])
  assert.equal(checkPlan(pot.plan), null)
})
