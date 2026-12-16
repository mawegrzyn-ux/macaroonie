// The simulator's boundary (docs/SIMULATOR.md section 2): sim/ reaches
// Macaroonie only through the doors real clients use, and imports nothing from
// the app but shared/ files that areas.json marks public for their area or that
// no area claims. It reads every sim/**/*.mjs and fails on a bare npm name, a
// built-in the file may not use, a path that climbs out of sim/ to anything but
// such a shared/ file (in an import, import(), require() or any string), and
// createRequire. Since P0, node scripts/check-areas.mjs imports (run by CI)
// checks the same rule from the sim area's "imports" key in areas.json; the
// test below keeps that key and this file's lists the same.

import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const SIM = path.resolve(here, '..')
const ROOT = path.resolve(SIM, '..')

const BUILTINS_ANYWHERE = new Set(['node:test', 'node:assert', 'node:assert/strict', 'node:crypto', 'node:path', 'node:url', 'node:util', 'node:timers/promises'])
const BUILTINS_FS = new Set(['node:fs', 'node:fs/promises'])
const FS_FILES = new Set(['lib/report.mjs', 'lib/scenario.mjs'])
// A built-in for one file only, the tests included (S4, 9.5 story 5: the runner's event-loop lag).
const BUILTINS_ONE = { 'node:perf_hooks': ['lib/load.mjs'] }
// The shared/ files sim/ imports directly (each pulls in only shared/ files, checked below).
const SHARED_USED = ['shared/kiosk.js', 'shared/localInfo.js', 'shared/menuSave.js', 'shared/orderPricing.js', 'shared/pos/ids.js', 'shared/pos/numbers.js', 'shared/pos/pricing.js']
const FORBIDDEN = ['child_process', 'net', 'http', 'https', 'http2', 'worker_threads', 'vm', 'cluster', 'dgram', 'module']

// ── Reading a file: string literals and code, comments left out ──

/**
 * Splits JS source into its string literals (with template literals' static
 * parts) and its code with each string replaced by "S<n>". Comments are
 * dropped; a regex literal is kept as code and skipped over whole.
 */
export function tokens(src) {
  const strings = []
  let code = ''
  let i = 0
  const stack = [] // brace depth per open template ${
  let depth = 0
  let last = '' // last significant code character, to tell a regex from a division
  const regexCanStart = () => last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || /\b(return|typeof|case|in|of|delete|void|throw|new|do|else)$/.test(code.trimEnd())
  const readTemplate = () => {
    // From just after a backtick or a closing } of ${...}: up to ` or ${.
    let s = ''
    while (i < src.length) {
      const c = src[i]
      if (c === '\\') { s += src.slice(i, i + 2); i += 2; continue }
      if (c === '`') { i++; strings.push(s); code += `"S${strings.length - 1}"`; last = '"'; return }
      if (c === '$' && src[i + 1] === '{') { i += 2; strings.push(s); code += `"S${strings.length - 1}"+(`; stack.push(depth); depth = 0; last = '('; return }
      s += c; i++
    }
    throw new Error('A template literal that does not end')
  }
  while (i < src.length) {
    const c = src[i], d = src[i + 1]
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? src.length : j + 2; code += ' '; continue }
    if (c === '\'' || c === '"') {
      let s = ''
      i++
      while (i < src.length && src[i] !== c) {
        if (src[i] === '\\') { s += src.slice(i, i + 2); i += 2; continue }
        if (src[i] === '\n') throw new Error('A string that does not end')
        s += src[i++]
      }
      i++
      strings.push(s)
      code += `"S${strings.length - 1}"`
      last = '"'
      continue
    }
    if (c === '`') { i++; readTemplate(); continue }
    if (c === '/' && regexCanStart()) {
      let j = i + 1, inClass = false
      while (j < src.length) {
        if (src[j] === '\\') { j += 2; continue }
        if (src[j] === '[') inClass = true
        else if (src[j] === ']') inClass = false
        else if (src[j] === '/' && !inClass) break
        else if (src[j] === '\n') throw new Error('A regex literal that does not end')
        j++
      }
      j++
      while (/[a-z]/i.test(src[j] || '')) j++
      code += ' /re/ '
      last = '/'
      i = j
      continue
    }
    if (c === '{') depth++
    if (c === '}') {
      if (depth === 0 && stack.length) { depth = stack.pop(); code += ')+'; i++; readTemplate(); continue }
      depth--
    }
    code += c
    if (!/\s/.test(c)) last = c
    i++
  }
  return { strings, code }
}

/** The module specifiers a file names, from its code: [{ kind, spec }]; spec null when not a literal. */
export function specifiers({ strings, code }) {
  const out = []
  const lit = n => strings[Number(n)]
  for (const m of code.matchAll(/(?:^|[^\w$.])import\s*(?:[\w$*{}\s,]+?\s*from\s*)?"S(\d+)"/g)) out.push({ kind: 'import', spec: lit(m[1]) })
  for (const m of code.matchAll(/(?:^|[^\w$.])export\s*[\w$*{}\s,]+?\s*from\s*"S(\d+)"/g)) out.push({ kind: 'export', spec: lit(m[1]) })
  for (const m of code.matchAll(/(?:^|[^\w$.])(import|require)\s*\(\s*("S(\d+)"\s*\)|)/g)) {
    out.push({ kind: m[1] + '()', spec: m[3] != null ? lit(m[3]) : null })
  }
  return out
}

// ── areas.json, read as data ──

function globRe(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') { re += glob[i + 2] === '/' ? '(?:.*/)?' : '.*'; i += glob[i + 2] === '/' ? 2 : 1 }
    else if (c === '*') re += '[^/]*'
    else if (c === '{') { const j = glob.indexOf('}', i); re += '(?:' + glob.slice(i + 1, j).split(',').map(s => s.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|') + ')'; i = j }
    else re += c.replace(/[.+?^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp('^' + re + '$')
}

/** Why sim/ may not import a repo file (a path from the repo root), or null. */
export function sharedRule(map) {
  const areas = Object.entries(map.areas || {}).map(([name, a]) => ({
    name,
    paths: [...(a.paths || []), ...(map.templates || []).map(t => t.replaceAll('{area}', name))].map(globRe),
    pub: (a.public || []).map(globRe),
  }))
  const core = (map.shared || []).map(globRe)
  return rel => {
    if (!rel.startsWith('shared/')) return 'only shared/ files may be imported from outside sim/'
    if (core.some(r => r.test(rel))) return 'a core file'
    for (const a of areas.filter(x => x.paths.some(r => r.test(rel)))) {
      if (a.name === 'core') return 'claimed by core'
      if (a.name !== 'sim' && !a.pub.some(r => r.test(rel))) return `claimed by ${a.name} and not public`
    }
    return null
  }
}

// ── The rule for one file ──

/**
 * The boundary problems in one sim file. file is its path inside sim/
 * ('lib/plan.mjs'); allowShared is sharedRule()'s function.
 */
export function problemsOf(file, src, allowShared) {
  const out = []
  let t
  try { t = tokens(src) } catch (err) { return [file + ': cannot be read: ' + err.message] }
  const abs = path.join(SIM, file)
  const climbs = spec => {
    const target = path.resolve(path.dirname(abs), spec)
    if (target === SIM || target.startsWith(SIM + path.sep)) return null
    const rel = path.relative(ROOT, target).split(path.sep).join('/')
    return allowShared(rel)
  }
  for (const { kind, spec } of specifiers(t)) {
    if (spec == null) { out.push(`${file}: ${kind} with a name worked out at run time`); continue }
    if (spec.startsWith('node:')) {
      const name = spec.slice(5).split('/')[0]
      if (FORBIDDEN.includes(name)) out.push(`${file}: ${spec} is never allowed`)
      else if (BUILTINS_FS.has(spec)) { if (!FS_FILES.has(file) && !file.startsWith('test/')) out.push(`${file}: ${spec} only in lib/report.mjs, lib/scenario.mjs and the tests`) }
      else if (BUILTINS_ONE[spec]) { if (!BUILTINS_ONE[spec].includes(file)) out.push(`${file}: ${spec} only in ${BUILTINS_ONE[spec].join(', ')}`) }
      else if (!BUILTINS_ANYWHERE.has(spec)) out.push(`${file}: ${spec} is not on the allowed list`)
      continue
    }
    if (!spec.startsWith('./') && !spec.startsWith('../')) { out.push(`${file}: ${spec} is a bare package name (no npm dependencies; built-ins with node:)`); continue }
    const why = climbs(spec)
    if (why) out.push(`${file}: ${spec}: ${why}`)
  }
  for (const s of t.strings) {
    if (!/^\.\.?\//.test(s)) continue
    const why = climbs(s)
    if (why) out.push(`${file}: the path '${s}' leaves sim/: ${why}`)
  }
  if (/\bcreateRequire\b/.test(t.code)) out.push(`${file}: createRequire is never allowed`)
  return out
}

function simFiles(dir = SIM, base = '') {
  const out = []
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name === 'node_modules' || e.name.startsWith('.')) continue
    const rel = base ? base + '/' + e.name : e.name
    if (e.isDirectory()) out.push(...simFiles(path.join(dir, e.name), rel))
    else if (/\.(m?js|cjs)$/.test(e.name)) out.push(rel)
  }
  return out
}

const map = JSON.parse(fs.readFileSync(path.join(ROOT, 'areas.json'), 'utf8'))
const allowShared = sharedRule(map)

// ── The gate ──

test('every sim file keeps to the boundary', () => {
  const files = simFiles()
  assert.ok(files.includes('run.mjs') && files.includes('lib/http.mjs') && files.includes('test/boundary.test.mjs'))
  const problems = files.flatMap(f => problemsOf(f, fs.readFileSync(path.join(SIM, f), 'utf8'), allowShared))
  assert.deepEqual(problems, [])
})

test('the shared files sim/ uses pull in only shared/ files and no npm package', () => {
  const start = new Set()
  for (const f of simFiles()) {
    const abs = path.join(SIM, f)
    for (const { spec } of specifiers(tokens(fs.readFileSync(abs, 'utf8')))) {
      if (!spec || !spec.startsWith('.')) continue
      const target = path.resolve(path.dirname(abs), spec)
      if (!target.startsWith(SIM + path.sep)) start.add(target)
    }
  }
  assert.ok(start.size > 0 && start.size <= 8, 'sim/ imports a handful of shared files: ' + start.size)
  // The seven (docs/SIMULATOR.md 9.12): S3a's kiosk brought shared/kiosk.js.
  // A new one is a decision for the design, not a line here alone.
  assert.deepEqual([...start].map(a => path.relative(ROOT, a).split(path.sep).join('/')).sort(), SHARED_USED)
  const seen = new Set()
  const problems = []
  const walk = abs => {
    if (seen.has(abs)) return
    seen.add(abs)
    const rel = path.relative(ROOT, abs).split(path.sep).join('/')
    if (!rel.startsWith('shared/')) { problems.push(rel + ' is outside shared/'); return }
    if (!fs.existsSync(abs)) { problems.push(rel + ' does not exist'); return }
    for (const { spec } of specifiers(tokens(fs.readFileSync(abs, 'utf8')))) {
      if (spec == null) { problems.push(rel + ': an import worked out at run time'); continue }
      if (spec.startsWith('node:')) continue
      if (!spec.startsWith('.')) { problems.push(rel + ' imports the package ' + spec); continue }
      walk(path.resolve(path.dirname(abs), spec))
    }
  }
  for (const s of start) walk(s)
  assert.deepEqual(problems, [])
})

test('the sim area is claimed in areas.json and exports nothing', () => {
  const sim = map.areas.sim
  assert.ok(sim, 'areas.json has the sim area')
  assert.ok(sim.paths.includes('sim/**'))
  assert.deepEqual(sim.public || [], [])
})

test('areas.json gives check-areas.mjs the same rule for sim/', () => {
  const rule = map.areas.sim.imports
  assert.ok(rule, 'the sim area has an imports key')
  assert.equal(rule.root, 'sim/')
  const want = {}
  for (const b of BUILTINS_ANYWHERE) want[b] = ['sim/**']
  for (const b of BUILTINS_FS) want[b] = [...[...FS_FILES].map(f => 'sim/' + f), 'sim/test/**']
  for (const [b, files] of Object.entries(BUILTINS_ONE)) want[b] = files.map(f => 'sim/' + f)
  assert.deepEqual(rule.builtins, want, 'the built-ins and their files in areas.json match this test\'s lists')
  for (const b of Object.keys(rule.builtins)) assert.ok(!FORBIDDEN.includes(b.slice(5).split('/')[0]), b + ' is never allowed')
})

// ── The scanner's own tests, on made-up files ──

const UP = '..' + '/'
const fakeMap = {
  templates: [],
  shared: ['shared/coreish.js'],
  areas: {
    core: { paths: ['shared/auth.js'], public: ['shared/auth.js'] },
    till: { paths: ['shared/pos/**'], public: ['shared/pos/ids.js'] },
  },
}
const fakeRule = sharedRule(fakeMap)
const q = s => '\'' + s + '\''

test('self-test: the shared rule', () => {
  assert.equal(fakeRule('shared/pos/ids.js'), null, 'public for its area')
  assert.equal(fakeRule('shared/orderPricing.js'), null, 'claimed by no area')
  assert.match(fakeRule('shared/pos/checks.js'), /claimed by till and not public/)
  assert.match(fakeRule('shared/auth.js'), /core/)
  assert.match(fakeRule('shared/coreish.js'), /core file/)
  assert.match(fakeRule('api/src/server.js'), /only shared/)
})

test('self-test: what is refused', () => {
  const bad = {
    'a bare package': 'import lodash from ' + q('lodash'),
    'a built-in without node:': 'import fs from ' + q('fs'),
    'fs outside its files': 'import fs from ' + q('node:fs'),
    'child_process': 'import { spawn } from ' + q('node:child_process'),
    'http': 'import http from ' + q('node:http'),
    'a built-in not on the list': 'import os from ' + q('node:os'),
    'the API': 'import { app } from ' + q(UP + UP + 'api/src/app.js'),
    'a re-export from pos': 'export { x } from ' + q(UP + UP + 'pos/src/x.js'),
    'a dynamic import': 'const m = await import(' + q(UP + UP + 'admin/src/x.js') + ')',
    'a dynamic import by name': 'const m = await import(name)',
    'require': 'const m = require(' + q(UP + UP + 'api/x.js') + ')',
    'a path in a string': 'const p = ' + q(UP + UP + 'api/src/server.js'),
    'a path in a template': 'const p = `' + UP + UP + 'api/${x}.js`',
    'a shared file claimed and not public': 'import { a } from ' + q(UP + UP + 'shared/pos/checks.js'),
    'createRequire': 'const r = createRequire(import.meta.url)',
    'perf_hooks outside load.mjs': 'import { monitorEventLoopDelay } from ' + q('node:perf_hooks'),
  }
  for (const [what, src] of Object.entries(bad)) {
    assert.ok(problemsOf('lib/x.mjs', src, fakeRule).length > 0, what + ' was not refused')
  }
})

test('self-test: what is allowed', () => {
  const good = [
    'import { ulid } from ' + q(UP + UP + 'shared/pos/ids.js'),
    'import { vatIncluded } from ' + q(UP + UP + 'shared/orderPricing.js'),
    'import { a } from ' + q('./random.mjs'),
    'import * as all from ' + q(UP + 'lib/plan.mjs'),
    'import ' + q('./side-effect.mjs'),
    'import { createHash } from ' + q('node:crypto'),
    'import { setTimeout as sleep } from ' + q('node:timers/promises'),
    '// a comment naming ' + q(UP + UP + 'api/x.js') + ' is not code',
    '/* nor ' + q(UP + UP + 'api/x.js') + ' here */',
    'const re = /[\'"]/g; const s = ' + q('it\\\'s fine'),
    'const t = `a ${`b ${c}`} d`; const n = a / b / c',
    'const imported = 1; const x = obj.import(' + q('y') + ')',
  ]
  for (const src of good) assert.deepEqual(problemsOf('lib/x.mjs', src, fakeRule), [], src)
  assert.deepEqual(problemsOf('lib/report.mjs', 'import fs from ' + q('node:fs'), fakeRule), [])
  assert.deepEqual(problemsOf('test/a.test.mjs', 'import fs from ' + q('node:fs/promises'), fakeRule), [])
})

test('self-test: node:perf_hooks in lib/load.mjs only, not even in a test', () => {
  const src = 'import { monitorEventLoopDelay } from ' + q('node:perf_hooks')
  assert.deepEqual(problemsOf('lib/load.mjs', src, fakeRule), [])
  assert.match(problemsOf('lib/http.mjs', src, fakeRule)[0], /node:perf_hooks only in lib\/load\.mjs/)
  assert.match(problemsOf('test/load.test.mjs', src, fakeRule)[0], /node:perf_hooks only in lib\/load\.mjs/)
})

test('self-test: tokens keep strings and drop comments', () => {
  const t = tokens('const a = \'x\' // \'y\'\nconst b = "z" /* `w` */ + `t${1}u`')
  assert.deepEqual(t.strings, ['x', 'z', 't', 'u'])
  assert.ok(!t.code.includes('y') && !t.code.includes('w'))
})
