// A group's own 3D model as it is kept and drawn (docs/RESTAURANT_SCENE.md 23):
// what packModel() writes openModel() reads, anything damaged or too much is refused, and
// a plan holds its id, its size and what it stands on.
import test from 'node:test'
import assert from 'node:assert/strict'
import { MAX_FACES, MAX_LOOKS, PLAN_MODELS, isOwnModel, modelsOn, openModel, ownModelThing, packModel } from '../scene/model.js'
import { ownThing } from '../scene/own.js'
import { checkPlan } from '../scene/plan.js'
import { addThing, emptyRoom } from '../scene/edit.js'
import { PLAN_DETAIL } from '../scene/made.js'
import { thingOf } from '../scene/things.js'

const picture = Uint8Array.from({ length: 21 }, (_, i) => i)
const corners = { at: Uint16Array.of(0, 0, 0, 65535, 0, 0, 0, 65535, 0, 0, 0, 65535), normal: Int8Array.of(0, 0, 127, 0, 0, 127, 1, -1), index: Uint16Array.of(0, 1, 2, 0, 2, 3) }
const model = {
  size: [0.5, 0.9, 0.55],
  looks: [{ colour: picture, rough: picture.slice(0, 9), roughness: 0.4, metalness: 0, metal: true, cut: true }, { lit: 0xff8800, clear: 0.5, both: true }],
  sets: [{ look: 0, ...corners, uv: [0, 0, 2, 1], where: Uint16Array.of(0, 0, 65535, 0, 0, 65535, 9, 9), paint: 0xffffff }, { look: 1, ...corners, dye: Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12) }],
}
const id = '0a0b0c0d-1111-4222-8333-444455556666'

test('what is packed is read back as it was', () => {
  const { faces, ...read } = openModel(packModel(model))
  assert.equal(faces, 4)
  assert.deepEqual(read, model)
  // Part of a larger piece of memory, as a file that was received is.
  const held = new Uint8Array(3000); const bytes = packModel(model); held.set(bytes, 7)
  assert.deepEqual(openModel(held.subarray(7, 7 + bytes.length)).sets, model.sets)
})

test('nothing damaged, too much or made up is read', () => {
  const bytes = packModel(model)
  assert.equal(openModel(bytes.slice(0, bytes.length - 20)), null, 'its end is missing')
  assert.equal(openModel(new Uint8Array(4)), null)
  assert.equal(openModel('glTF'), null)
  assert.equal(openModel(new TextEncoder().encode('glTF is another kind of file')), null)
  const wrong = [
    ['a corner that isn\'t there', { sets: [{ ...model.sets[0], index: Uint16Array.of(0, 1, 9) }] }],
    ['a look that isn\'t there', { sets: [{ ...model.sets[0], look: 2 }] }],
    ['no size', { size: [0, 1, 1] }], ['a size that is no number', { size: [1, 'x', 1] }],
    ['nothing to draw', { sets: [] }], ['no looks', { looks: [] }],
    ['too many looks', { looks: Array.from({ length: MAX_LOOKS + 1 }, () => ({})) }],
    ['a colour that is words', { sets: [{ ...model.sets[1], dye: undefined, paint: 'url(x)' }] }],
    ['too many triangles', { sets: [{ ...model.sets[0], index: new Uint16Array((MAX_FACES + 1) * 3) }] }],
    ['too many together', { sets: [0, 1].map(() => ({ ...model.sets[0], index: new Uint16Array(MAX_FACES * 2) })) }],
    ['a picture that spreads wrongly', { sets: [{ ...model.sets[0], uv: [0, 0, 1e9, 1] }] }],
  ]
  for (const [what, change] of wrong) assert.equal(openModel(packModel({ ...model, ...change })), null, what)
  // What a head says beside what is known is not kept.
  assert.deepEqual(Object.keys(openModel(packModel({ ...model, looks: [{ ...model.looks[0], script: 'x' }, {}] })).looks[0]).sort(), Object.keys(model.looks[0]).sort())
})

test('a plan has it by its id, at its size, where it stands', () => {
  const thing = ownModelThing('Lounge chair', { id, faces: 9000 }, [500, 900, 550])
  assert.ok(isOwnModel(thing.options.model))
  let plan = emptyRoom({ wide: 9000, deep: 7000 })
  const added = addThing(plan, thing, [4000, 3000])
  plan = added.plan
  assert.equal(checkPlan(plan), null)
  const it = plan.items.find(i => i.id === added.id)
  assert.deepEqual([it.size, it.z, it.options.model], [[500, 550], [0, 900], { id, faces: 9000 }])
  assert.deepEqual(thingOf(it).options.model, { id, faces: 9000 })
  assert.deepEqual(modelsOn([...plan.items, it, { kind: 'chair' }]), [id])
  assert.deepEqual(ownModelThing('Vase', { id, faces: 90 }, [100, 300, 100], 'top').z, [900, 1200], 'on a counter')
  for (const bad of [{ id: 'x', faces: 9 }, { id, faces: 0 }, { id, faces: MAX_FACES + 1 }, { id }, { id, faces: 9, url: 'https://example.com' }, { id, faces: 9, on: 'roof' }, null, 'x']) {
    assert.equal(isOwnModel(bad), false)
    assert.ok(checkPlan({ ...plan, items: plan.items.map(i => (i.id === it.id ? { ...i, options: { model: bad } } : i)) }), JSON.stringify(bad))
  }
})

test('a plan has so many different ones, and so much detail', () => {
  const { plan, id: first } = addThing(emptyRoom({ wide: 30000, deep: 20000 }), ownModelThing('Stool', { id, faces: 100 }, [400, 400, 400]), [9000, 9000])
  const one = plan.items.find(i => i.id === first)
  const stands = (n, idOf, faces) => ({ ...plan, items: Array.from({ length: n }, (_, i) => ({ ...one, id: 'm' + i, name: 'No ' + i, at: [1000 + (i % 40) * 500, 1000 + Math.floor(i / 40) * 500], options: { model: { id: idOf(i), faces } } })) })
  const other = i => id.slice(0, -4) + String(1000 + i)
  assert.equal(checkPlan(stands(PLAN_MODELS, other, 100)), null)
  assert.match(String(checkPlan(stands(PLAN_MODELS + 1, other, 100))), /3D models/)
  assert.equal(checkPlan(stands(PLAN_MODELS * 3, () => id, 100)), null, 'the same one many times is one')
  const enough = Math.floor(PLAN_DETAIL / 16000)
  assert.equal(checkPlan(stands(enough, () => id, 16000)), null)
  assert.match(String(checkPlan(stands(enough + 1, () => id, 16000))), /too much detail/)
})

test('one of the list is put on a plan as it is', () => {
  const { key, name, ...thing } = ownModelThing('Vase', { id, faces: 90 }, [100, 300, 100], 'top')
  const t = ownThing({ id: 'row', name: 'Vase', thing })
  assert.deepEqual([t.name, t.kind, t.options.model.on], ['Vase', 'model', 'top'])
})
