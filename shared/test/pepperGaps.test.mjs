// The list of what Pepper can and can't do (shared/pepperGaps): its own shape.
// It checks the lines against themselves and the folder, and the rule that
// compares them with the app on a made-up one. api/test/pepper-gaps-cover.test.mjs
// runs that rule on the real routes, pages and tools.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import {
  GAP_AREAS, GAP_LINES, AREA_LABELS, STATES, countLines, areaCounts, lookAndChange, filterLines, gapProblems, stateOf, isGap, byWorth,
} from '../pepperGaps/index.js'
import { FILES } from '../pepperGaps/files.js'
import { SUMMARY, FIRST, STEPS, HOW, NOT_CHECKED, KEEPING, CHECKED } from '../pepperGaps/summary.js'
import { ACROSS, THEMES } from '../pepperGaps/across.js'
import { coverProblems, changes } from '../pepperGaps/cover.js'

const NOT_AREAS = new Set(['index.js', 'files.js', 'summary.js', 'across.js', 'cover.js'])

test('every area file in the folder is in files.js, under its own name', () => {
  const inFolder = fs.readdirSync(new URL('../pepperGaps/', import.meta.url)).filter(f => f.endsWith('.js') && !NOT_AREAS.has(f)).map(f => f.slice(0, -3)).sort()
  assert.deepEqual(FILES.map(([area]) => area).sort(), inFolder)
  for (const [area, mod] of FILES) {
    assert.equal(mod.area, area, area + '.js says it is ' + mod.area)
    assert.ok(AREA_LABELS[area], area + ' has no name')
  }
})

test('the lines hold what a line must', () => {
  assert.deepEqual(gapProblems(), [])
  assert.ok(GAP_LINES.length > 300, 'the list is whole: ' + GAP_LINES.length + ' lines')
})

test('the counts add up, for the whole list and for each area', () => {
  const all = countLines(GAP_LINES)
  assert.equal(all.yes + all.part + all.form + all.page + all.no + all.purpose, all.total)
  assert.equal(all.gaps, GAP_LINES.filter(isGap).length)
  const rows = areaCounts()
  assert.equal(rows.reduce((n, r) => n + r.total, 0), all.total)
  assert.equal(rows.reduce((n, r) => n + r.gaps, 0), all.gaps)
  for (const r of rows) assert.equal(r.total, GAP_AREAS.find(a => a.area === r.area).lines.length)
})

test('a line left out on purpose is no gap, whatever its state', () => {
  const line = { pepper: 'no', onPurpose: { why: 'x', where: 'y' } }
  assert.equal(stateOf(line), 'purpose')
  assert.equal(isGap(line), false)
  assert.equal(isGap({ pepper: 'part' }), true)
  assert.equal(isGap({ pepper: 'yes' }), false)
  assert.equal(countLines([line, { pepper: 'yes' }, { pepper: 'form' }]).gaps, 1)
})

test('looking and changing are counted apart, without what is left out on purpose or a guest does', () => {
  const lines = [
    { kind: 'see', pepper: 'yes' }, { kind: 'export', pepper: 'page' }, { kind: 'change', pepper: 'part' }, { kind: 'add', pepper: 'form' },
    { kind: 'setup', pepper: 'yes', onPurpose: { why: 'x', where: 'y' } }, { kind: 'see', pepper: 'yes', guest: true },
  ]
  assert.deepEqual(lookAndChange(lines), { look: { total: 2, reached: 1 }, change: { total: 2, reached: 1 } })
})

test('the filters narrow, and every state has its lines found', () => {
  for (const s of STATES) assert.equal(filterLines(GAP_LINES, { state: s }).length, GAP_LINES.filter(l => stateOf(l) === s).length)
  assert.equal(filterLines(GAP_LINES, { state: 'gaps' }).length, GAP_LINES.filter(isGap).length)
  const area = GAP_AREAS[0].area
  assert.ok(filterLines(GAP_LINES, { area }).every(l => l.area === area))
  const one = GAP_LINES.find(isGap)
  const word = one.what.split(/\s+/).find(w => w.length > 4).toLowerCase()
  assert.ok(filterLines(GAP_LINES, { text: word }).some(l => l.id === one.id))
  assert.equal(filterLines(GAP_LINES, { text: 'zzqq-no-such-word' }).length, 0)
  assert.ok(filterLines(GAP_LINES, { who: 'guests' }).every(l => l.guest))
  assert.ok(filterLines(GAP_LINES, { who: 'staff' }).every(l => !l.guest))
})

test('gaps sort by worth, then by the smallest to build', () => {
  const rows = [{ id: 'a.c', worth: 'low', size: 'small' }, { id: 'a.b', worth: 'high', size: 'large' }, { id: 'a.a', worth: 'high', size: 'small' }]
  assert.deepEqual(rows.sort(byWorth).map(r => r.id), ['a.a', 'a.b', 'a.c'])
})

test('the summary names lines that exist, and nothing is left to write', () => {
  const ids = new Set(GAP_LINES.map(l => l.id))
  const across = new Set(ACROSS.map(a => a.id))
  assert.match(CHECKED, /^\d{4}-\d{2}-\d{2}$/)
  for (const part of [SUMMARY, HOW, NOT_CHECKED, KEEPING]) assert.ok(part.length && part.every(p => typeof p === 'string' && p.trim() && !/to be written/i.test(p)))
  assert.ok(FIRST.length >= 8 && FIRST.length <= 12, 'about ten gaps to close first')
  for (const f of FIRST) {
    assert.ok(f.title && f.why, 'a first gap has a title and a why')
    for (const id of f.lines || []) assert.ok(ids.has(id), 'no line ' + id + ' (' + f.title + ')')
    for (const id of f.across || []) assert.ok(across.has(id), 'no gap across areas ' + id + ' (' + f.title + ')')
    assert.ok(f.lines?.length || f.across?.length, f.title + ' names what it closes')
  }
  assert.ok(STEPS.length >= 5)
  for (const s of STEPS) assert.ok(s.title && s.what)
})

test('the gaps across areas each have a theme, and a gap says what to build on', () => {
  const themes = new Set(THEMES.map(t => t.key))
  const seen = new Set()
  assert.ok(ACROSS.length >= 20)
  for (const a of ACROSS) {
    assert.ok(!seen.has(a.id), a.id + ' twice'); seen.add(a.id)
    assert.ok(themes.has(a.theme), a.id + ': theme ' + a.theme)
    assert.ok(a.title && a.detail && a.proof, a.id + ': title, detail and proof')
    if (a.onPurpose) assert.ok(a.onPurpose.why && a.onPurpose.where, a.id + ': on purpose needs why and where')
    else assert.ok(a.says && a.buildOn && (a.size || a.waits) && a.worth, a.id + ': a gap needs says, buildOn, size and worth')
  }
})

// A small app and a list that covers it, for the rule that compares the two.
const APP = { routes: ['GET /api/x', 'HEAD /api/x', 'OPTIONS /api/x', 'POST /api/x', 'DELETE /api/x/:id', 'POST /webhooks/x'], pages: ['/x'], tools: ['see_x', 'guest_x'], forms: ['x'] }
const LIST = [{
  area: 'x', toolNotes: [{ tool: 'see_x', kind: 'limit', note: 'x' }], skipped: [['POST /webhooks/x', 'Another company\'s own call.']],
  lines: [
    { id: 'x.see', page: '/x', tools: ['see_x'], routes: ['GET /api/x'] },
    { id: 'x.change', page: '/x', form: 'x', tools: [], routes: ['POST /api/x', 'DELETE /api/x/:id'] },
    { id: 'x.guest', page: null, tools: ['guest_x'], routes: [] },
  ],
}]
const without = (key, value) => ({ ...APP, [key]: APP[key].filter(v => v !== value) })
const withMore = (key, value) => ({ ...APP, [key]: [...APP[key], value] })

test('a list that covers the app has nothing to put right, and looking needs no line', () => {
  assert.deepEqual(coverProblems(APP, LIST), [])
  assert.deepEqual(coverProblems(withMore('routes', 'GET /api/new'), LIST), [])
  assert.deepEqual(['GET /a', 'HEAD /a', 'OPTIONS /a', 'POST /a', 'PUT /a', 'PATCH /a', 'DELETE /a'].filter(changes), ['POST /a', 'PUT /a', 'PATCH /a', 'DELETE /a'])
})

test('something new with no line is named: a route that changes something, a page, a tool, a form', () => {
  for (const [key, value] of [['routes', 'PUT /api/new'], ['routes', 'POST /webhooks/new'], ['pages', '/new'], ['tools', 'new_x'], ['forms', 'new']]) {
    const out = coverProblems(withMore(key, value), LIST)
    assert.equal(out.length, 1, key)
    assert.ok(out[0].includes(value) && /no line/.test(out[0]), out[0])
  }
})

test('something the list still names and the app has lost is named, with the line that names it', () => {
  for (const [key, value, at] of [['routes', 'GET /api/x', 'x.see'], ['routes', 'POST /webhooks/x', 'skipped in x.js'], ['tools', 'guest_x', 'x.guest'], ['forms', 'x', 'x.change']]) {
    const out = coverProblems(without(key, value), LIST)
    assert.equal(out.length, 1, value)
    assert.ok(out[0].startsWith(at + ' names ' + value), out[0])
  }
  assert.equal(coverProblems(without('pages', '/x'), LIST).length, 2, 'each line that names it')
  assert.deepEqual(coverProblems(without('tools', 'see_x'), LIST).map(p => p.split(' names ')[0]), ['x.see', 'toolNotes in x.js'])
})
