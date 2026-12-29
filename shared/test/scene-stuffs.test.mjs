// What comes from pictures: surfaces, ceilings and a group's own pictures (shared/scene/stuffs.js, finishes.js; the office's scene/things).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { addThing, change, colourPart, emptyRoom, find } from '../scene/edit.js'
import { CEILINGS, IDEAS, SORTS, finishName, isFinish, isPart, repeatOf } from '../scene/finishes.js'
import { checkPlan } from '../scene/plan.js'
import { changeRoom, changeWall } from '../scene/rooms.js'
import { LAID, LOGO, MAX_PICTURES, STUFFS, WOODS, isPicture, picturesOn, stuffsFor } from '../scene/stuffs.js'
import { GROUPS } from '../scene/things.js'

const HOME = new URL('../../admin/src/components/scene/things/', import.meta.url)
const register = JSON.parse(fs.readFileSync(new URL('surfaces.json', HOME)))
const thing = key => GROUPS.flatMap(g => g.things).find(t => t.key === key)
const room = () => emptyRoom({ wide: 8000, deep: 6000 })
const floor = f => changeRoom(room(), room().rooms[0].id, { floor: f })
const wall = f => { const p = room(); return changeWall(p, p.walls[0].id, { finish: f }) }
const URL1 = '/uploads/0b9d4c1e-8f7a-4f0e-9d53-2a6b1c3d4e5f/images/one.webp'

test('each surface has its files, in the register as they are, free to use and small enough', () => {
  assert.deepEqual(register.map(e => e.name).toSorted(), Object.keys(STUFFS).toSorted())
  assert.equal(fs.readdirSync(new URL('surfaces/', HOME)).length, register.length * 3)
  for (const e of register) {
    let bytes = 0
    for (const [k, hash] of Object.entries(e.files)) {
      const file = fs.readFileSync(new URL(`surfaces/${e.name}-${k}.webp`, HOME))
      assert.equal(createHash('sha256').update(file).digest('hex'), hash, e.name + ' ' + k)
      bytes += file.length
    }
    assert.equal(bytes, e.bytes)
    assert.ok(bytes <= 240 * 1024, `${e.name}: ${Math.round(bytes / 1024)} KB`)
    assert.equal(e.licence, 'CC0 1.0')
    assert.ok(e.address && e.licence_read && e.read_on)
  }
})

test('floors and walls may be of a surface, wood is laid as boards, and each has its true size', () => {
  for (const on of ['floor', 'wall']) for (const of of LAID[on]) {
    assert.ok(isFinish({ sort: 'stuff', of }), of)
    assert.deepEqual(repeatOf({ sort: 'stuff', of }), { wide: STUFFS[of].across[0], tall: STUFFS[of].across[1] })
  }
  assert.equal(checkPlan(floor({ sort: 'stuff', of: 'carpet', colour: 'brand:primary' })), null)
  for (const of of WOODS) assert.ok(isFinish({ sort: 'boards', wide: 180, of }) === false && isFinish({ sort: 'boards', wide: 180, of, colour: 0xb98a56 }), 'wood keeps the colour it has without its picture')
  for (const i of IDEAS) { assert.ok(isFinish(i.look), i.name); assert.ok(SORTS[i.look.sort].on.includes(i.on), i.name); assert.ok(finishName(i.look)) }
  for (const f of [{ sort: 'stuff', of: 'gold' }, { sort: 'stuff' }, { sort: 'stuff', of: 'oak' }, { sort: 'stuff', of: 'marble', colour: 0xff0000 }, { sort: 'stuff', of: 'toString' }, { sort: 'paint', colour: 1, of: 'oak' }, { sort: 'boards', wide: 180, colour: 1, of: 'marble' }]) assert.ok(!isFinish(f), JSON.stringify(f))
})

test('a part may be of a surface that suits it, with a colour where it takes one', () => {
  for (const v of [{ of: 'leather' }, { of: 'velvet', colour: 'brand:accent' }, { of: 'marble' }, 0x112233, 'brand:primary']) assert.ok(isPart(v), JSON.stringify(v))
  for (const v of [{ of: 'marble', colour: 1 }, { of: 'x' }, {}, [], null, 'leather', { of: 'leather', url: 'x' }]) assert.ok(!isPart(v), JSON.stringify(v))
  assert.ok(stuffsFor('seat').includes('leather') && !stuffsFor('seat').includes('marble'))
  assert.ok(stuffsFor('top', 'wood').includes('marble') && stuffsFor('frame', 'wood').includes('oak'))
  assert.deepEqual([stuffsFor('seat', undefined, true), stuffsFor('base')], [[], []])
  const { plan, id } = addThing(room(), thing('booth'), [4000, 3000])
  const done = colourPart(plan, id, 'seat', { of: 'quilted', colour: 0x7a1f2b })
  assert.equal(checkPlan(done), null)
  assert.deepEqual(find(done, id).options.look, { seat: { of: 'quilted', colour: 0x7a1f2b } })
})

test('ceilings: each kind is kept, anything else refused', () => {
  const p = room()
  for (const look of Object.keys(CEILINGS)) assert.equal(checkPlan(changeRoom(p, p.rooms[0].id, { ceiling: { look } })), null)
  assert.equal(checkPlan(changeRoom(p, p.rooms[0].id, { ceiling: { look: 'plaster', colour: 'brand:surface' } })), null)
  for (const ceiling of ['plaster', { look: 'glass' }, { look: 'plaster', colour: 'red' }, {}]) assert.match(checkPlan(changeRoom(p, p.rooms[0].id, { ceiling })), /ceiling/)
})

test('own pictures: a file or the logo, found wherever they are, and not too many', () => {
  for (const v of [URL1, 'https://cdn.example.com/a/b%20c.png', LOGO]) assert.ok(isPicture(v), v)
  for (const v of ['javascript:alert(1)', 'data:image/png;base64,AA', 'http://example.com/a.png', '//example.com/a.png', '/api/me', '/uploads/../secret', 'https://a.b/x"onerror=', 'https://a.b/ x', '', null, 7]) assert.ok(!isPicture(v), String(v))
  const put = (p, url) => { const { plan, id } = addThing(p, thing('picture'), [4000, 100]); return change(plan, id, { options: { image: url } }) }
  const one = put(wall({ sort: 'picture', image: URL1, wide: 2000 }), URL1)
  assert.equal(checkPlan(one), null)
  assert.deepEqual(picturesOn(one), [URL1])
  assert.equal(checkPlan(wall({ sort: 'picture', image: null, wide: 2000 })), null, 'not picked yet')
  assert.deepEqual(picturesOn(addThing(room(), thing('logo'), [4000, 100]).plan), [LOGO])
  assert.match(checkPlan(put(room(), 'javascript:alert(1)')), /picture/)
  assert.match(checkPlan(wall({ sort: 'picture', image: 'http://example.com/a.png', wide: 2000 })), /can't be drawn/)
  const banded = (p => changeWall(p, p.walls[1].id, { band: { from: 0, up: 1000, finish: { sort: 'picture', image: '/uploads/x/two.png', wide: 500 } } }))(one)
  assert.deepEqual(picturesOn(banded), [URL1, '/uploads/x/two.png'])
  const floor = image => ({ sort: 'picture', image, wide: 400 })
  const laid = { ...room(), rooms: room().rooms.map(r => ({ ...r, floor: floor('/uploads/x/floor.png'), zones: [{ floor: floor('/uploads/x/mat.png') }, { floor: 'wood' }] })) }
  assert.deepEqual(picturesOn(laid), ['/uploads/x/floor.png', '/uploads/x/mat.png'], 'a floor\'s pictures are checked to be the group\'s own too')
  let many = room()
  for (let i = 0; i <= MAX_PICTURES; i += 1) many = put(many, `/uploads/x/${i}.png`)
  assert.match(checkPlan(many), /over 24 different pictures/)
})
