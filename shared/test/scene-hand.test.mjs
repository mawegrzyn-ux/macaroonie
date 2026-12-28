// The hand that builds in the 3D room (shared/scene/hand.js), against the camera and the plan's own directions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { axesOf, HOME } from '../scene/camera.js'
import { degrees, find, moveTo, turnTo } from '../scene/edit.js'
import { reachOf, stepSeen, turnedTo } from '../scene/hand.js'
import { frameOf } from '../scene/frame.js'
import { SAMPLE_PLAN } from '../scene/plans/sample.js'

test('an arrow moves a thing the way it points in the picture, from any side', () => {
  for (let k = 0; k < 24; k += 1) {
    const turn = k * Math.PI / 12 + 0.03
    const { right, forward } = axesOf(turn, HOME.tilt)
    for (const [side, on] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const step = stepSeen(turn, side, on)
      assert.equal(Math.abs(step[0]) + Math.abs(step[1]), 50, 'one side of the plan, one step')
      const seen = [0, 1].map(i => right[i] * side + forward[i] * on)
      const long = Math.hypot(...seen)
      const along = (step[0] * seen[0] + step[1] * seen[1]) / 50 / long
      assert.ok(along > 0.7, `turn ${k}: within 45 degrees of the arrow (${along})`)
    }
  }
  assert.deepEqual(stepSeen(0, 1, 0), [50, 0])
  assert.deepEqual(stepSeen(0, 0, 1), [0, -50])
})

test('the handle turns a thing to look where it is pulled', () => {
  const table = find(SAMPLE_PLAN, 'table-1')
  const mid = frameOf(table).mid.map(v => v * 1000)
  for (const to of [0, 45, 90, 165, 270]) {
    const { n } = frameOf({ ...table, faces: to })
    const deg = turnedTo(mid, [mid[0] + n[0] * 800, mid[1] + n[1] * 800], 30)
    assert.equal(deg, to)
    assert.equal(degrees(find(turnTo(SAMPLE_PLAN, 'table-1', deg), 'table-1')), to)
  }
  assert.equal(turnedTo([1000, 1000], [1000, 1000], 30), 30, 'on its middle it stays')
})

test('what it sticks to is as near on the screen from near and far', () => {
  assert.equal(reachOf(12, 100), 120)
  assert.equal(reachOf(12, 4000), 30)
  assert.equal(reachOf(12, 5), 250)
  const { plan } = moveTo(SAMPLE_PLAN, 'table-1', [1400, 5530], reachOf(12, 100))
  assert.notEqual(plan, SAMPLE_PLAN)
})
