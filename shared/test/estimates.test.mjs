// The estimate files (docs/claude/estimates/): the reader, and every file in
// the folder. It runs on a change to notes only too (the shared unit tests
// always do), which is when these files change most.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readEstimate, againstEstimate, foldTogether, estimateSummary } from '../testing/estimates.js'
import { readEstimates, earlierEstimates, areaSlugs } from '../../scripts/testing/estimates.mjs'

const AREAS = ['hs', 'local-info', 'purchasing', 'testing']
const file = (over = {}, title = '# Change the delivery day while approving', notes = 'A line of notes.') => {
  const v = { estimate: '40 to 60 min', estimated: '2026-12-28T16:20Z', started: '2026-12-28T16:25Z', built: '2026-12-28T17:10Z', model: 'a-model-1', effort: 'xhigh', ...over }
  return `---\n${Object.entries(v).filter(([, x]) => x !== null).map(([k, x]) => `${k}: ${x}`).join('\n')}\n---\n${title}\n\n${notes}\n`
}
const read = (over, name = '2026-12-28-purchasing-change-day.md') => readEstimate(name, file(over), AREAS)

test('a file gives its values, its area and how long the build took', () => {
  const e = read({ paused: '15 min', 'spec rounds': '1', 'review rounds': '2', findings: '21', roadmap: 'inventory.approve-change-day' })
  assert.deepEqual(e.problems, [])
  assert.equal(e.date, '2026-12-28')
  assert.equal(e.area, 'purchasing')
  assert.equal(e.title, 'Change the delivery day while approving')
  assert.equal(e.notes, 'A line of notes.')
  assert.deepEqual(e.estimate, { from: 40, to: 60 })
  assert.equal(e.startedAt, '2026-12-28T16:25:00.000Z')
  assert.equal(e.buildMin, 30)
  assert.deepEqual([e.specRounds, e.reviewRounds, e.findings, e.roadmap], [1, 2, 21, ['inventory.approve-change-day']])
})

test('an area of two words is found, and one that is no area is a problem', () => {
  assert.equal(read({}, '2026-12-28-local-info-merge.md').area, 'local-info')
  assert.match(read({}, '2026-12-28-nowhere-merge.md').problems.join(), /no area after the date/)
  assert.match(read({}, 'purchasing.md').problems.join(), /is named YYYY-MM-DD/)
})

test('work under way has no build time yet, and none made is no estimate', () => {
  const open = read({ built: '' })
  assert.deepEqual(open.problems, [])
  assert.equal(open.buildMin, null)
  assert.equal(againstEstimate(open), null)
  const none = read({ estimate: 'none', estimated: null })
  assert.deepEqual(none.problems, [])
  assert.equal(none.estimate, null)
  assert.equal(againstEstimate(none), null)
})

test('a build is under, within or over its estimate', () => {
  const by = built => againstEstimate(read({ built }))
  assert.deepEqual(['2026-12-28T16:50Z', '2026-12-28T17:05Z', '2026-12-28T17:25Z', '2026-12-28T17:26Z'].map(by), ['under', 'within', 'within', 'over'])
  assert.deepEqual(read({ estimate: '20 min' }).estimate, { from: 20, to: 20 })
})

test('a piece built in one go with another names its file, and has no times of its own', () => {
  const e = read({ 'built with': '2026-12-28-purchasing-other.md', started: null, built: null })
  assert.deepEqual(e.problems, [])
  assert.equal(e.builtWith, '2026-12-28-purchasing-other.md')
  assert.match(read({ 'built with': 'the other one' }).problems.join(), /built with: "the other one" should be the other piece's file name/)
})

test('what it cannot read is said in words, all of it at once', () => {
  const said = over => read(over).problems.join(' | ')
  assert.match(said({ estimate: 'an hour' }), /estimate: "an hour" should be/)
  assert.match(said({ estimate: '60 to 40 min' }), /estimate:/)
  assert.match(said({ started: '28 Dec' }), /started: "28 Dec" should be a UTC moment/)
  assert.match(said({ started: null, model: null }), /needs started \| needs model/)
  assert.match(said({ effort: 'huge' }), /effort: "huge"/)
  assert.match(said({ merged: '2026-12-28T17:40Z' }), /"merged: 2026-12-28T17:40Z" is not one of its lines/)
  assert.match(said({ built: '2026-12-28T16:00Z' }), /before it started/)
  assert.match(readEstimate('2026-12-28-hs-x.md', '# No values\n', AREAS).problems.join(), /between two lines of ---/)
  assert.match(readEstimate('2026-12-28-hs-x.md', file({}, 'No title'), AREAS).problems.join(), /title line/)
  assert.deepEqual(readEstimate('2026-12-28-hs-x.md', file().replace(/\n/g, '\r\n'), AREAS).problems, [])
})

test('every file in docs/claude/estimates/ can be read', () => {
  const bad = readEstimates().filter(e => e.problems.length).map(e => `${e.name}: ${e.problems.join('; ')}`)
  assert.deepEqual(bad, [], 'docs/claude/estimates/README.md says how a file is written')
})

// ── The Estimates tab's sums ──────────────────────────────────
const piece = (name, over = {}) => ({ name, day: '2026-12-28', area: 'purchasing', title: name, estimate: { from: 40, to: 60 }, buildMin: 25, builtWith: null, pr: null, toMergeMin: null, ...over })

test('a piece timed with another adds its estimate to that one', () => {
  const [one, ...rest] = foldTogether([piece('b', { builtWith: 'a', buildMin: null, estimate: { from: 10, to: 20 } }), piece('a', { buildMin: 60 })])
  assert.equal(rest.length, 0)
  assert.deepEqual([one.name, one.estimate, one.buildMin, one.with], ['a', { from: 50, to: 80 }, 60, ['b']])
  assert.equal(foldTogether([piece('a'), piece('b', { builtWith: 'a', estimate: null })])[0].estimate, null, 'half an estimate is none')
  assert.equal(foldTogether([piece('b', { builtWith: 'gone' })]).length, 1, 'the other piece is out of these rows')
})

test('the figures: under, within, over, the middle share, and one merge a pull request', () => {
  const s = estimateSummary([
    piece('a', { buildMin: 25, pr: 1, toMergeMin: 30 }),              // 50% of 50
    piece('b', { buildMin: 50, pr: 1, toMergeMin: 30 }),              // 100%
    piece('c', { buildMin: 75, pr: 2, toMergeMin: 90, area: 'hs', day: '2026-12-27' }),   // 150%, a Sunday
    piece('d', { estimate: null, buildMin: 5 }),
    piece('e', { buildMin: null })
  ])
  assert.deepEqual(s.all, { built: 4, estimated: 3, under: 1, within: 1, over: 1, share: 100, buildMin: 37.5, toMergeMin: 60 })
  assert.deepEqual(s.weeks.map(w => [w.week, w.built, w.share]), [['2026-12-28', 3, 75], ['2026-12-21', 1, 150]])
  assert.deepEqual(s.areas.map(a => [a.area, a.built]), [['purchasing', 3], ['hs', 1]])
  assert.deepEqual(estimateSummary([]).all, { built: 0, estimated: 0, under: 0, within: 0, over: 0, share: null, buildMin: null, toMergeMin: null })
})

test('the pieces before 28 Dec 2026 are whole: a title, a day, a known area and a build', () => {
  const all = earlierEstimates()
  assert.equal(all.length, 355)
  const areas = areaSlugs()
  for (const e of all) {
    assert.ok(e.title && /^2026-1[12]-\d\d$/.test(e.date) && areas.includes(e.area) && e.buildMin > 0, JSON.stringify(e))
    assert.ok(e.estimate === null || (e.estimate.from > 0 && e.estimate.to >= e.estimate.from), e.title)
  }
})
