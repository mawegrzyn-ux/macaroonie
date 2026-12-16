#!/usr/bin/env node
// The area map's checks (docs/PARALLEL_WORK.md 4.1 to 4.3). No dependencies.
//
//   node scripts/check-areas.mjs              the map: files no area claims, or two claim
//   node scripts/check-areas.mjs imports      cross-area imports not in the baseline, and
//                                             what a closed folder may not import (fails)
//   node scripts/check-areas.mjs imports --write-baseline
//                                             write today's crossings to areas-baseline.json
//   node scripts/check-areas.mjs pr <base>    the areas and shared files a branch changes
//                                             since <base> (markdown, for a PR comment)
//   node scripts/check-areas.mjs which <file>...   the area of each file
//
// areas.json: { templates, shared, areas: { <name>: { paths, public, imports? } } }.
// "templates" are globs with {area} that every area has (its notes, its route
// file, ...). "shared" lists the files any change to which is named in the PR's
// title. A file's area is the one whose paths match it; a file under shared/
// that no area claims belongs to "shared". An import from one area into another
// is allowed into "core" and "shared", into the other area's "public" files, or
// when it is in areas-baseline.json. The baseline only shrinks.
// An area's "imports" key ({ root, builtins: { 'node:x': [globs] } }) makes its
// root folder closed (sim/, docs/SIMULATOR.md section 2): see closedProblems().
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const map = JSON.parse(fs.readFileSync(path.join(root, 'areas.json'), 'utf8'))
const BASELINE = path.join(root, 'areas-baseline.json')

// A glob to a regex: ** any folders, * any characters but /, {a,b} either.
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

const AREAS = Object.keys(map.areas)
const rules = AREAS.map(a => ({
  area: a,
  paths: [...(map.areas[a].paths || []), ...(map.templates || []).map(t => t.replaceAll('{area}', a))].map(globRe),
  pub: (map.areas[a].public || []).map(globRe),
}))
const sharedRes = (map.shared || []).map(globRe)

function areasOf(file) { return rules.filter(r => r.paths.some(re => re.test(file))).map(r => r.area) }
function areaOf(file) {
  const a = areasOf(file)
  if (a.length) return a[0]
  if (file.startsWith('shared/')) return 'shared'
  return null
}
const isPublic = (file, area) => rules.find(r => r.area === area)?.pub.some(re => re.test(file))
const isShared = file => sharedRes.some(re => re.test(file))

function gitFiles() {
  return execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
}
// The code the map covers: the apps' source, the shared rules, tests, the notes,
// the simulator and its design.
const CODE = /^(api|admin|pos|hub|screen|shared|android-app|office-app|docs\/claude|scripts|sim)\/|^docs\/SIMULATOR\.md$/
const IGNORE = /(^|\/)(node_modules|dist|build|\.expo)\//

function mapReport() {
  const unclaimed = [], twice = []
  for (const f of gitFiles()) {
    if (!CODE.test(f) || IGNORE.test(f)) continue
    const a = areasOf(f)
    if (a.length > 1) twice.push(`${f}: ${a.join(', ')}`)
    else if (!a.length && !f.startsWith('shared/') && !isShared(f)) unclaimed.push(f)
  }
  console.log(`Files no area claims: ${unclaimed.length}`)
  unclaimed.forEach(f => console.log('  ' + f))
  console.log(`Files two areas claim: ${twice.length}`)
  twice.forEach(f => console.log('  ' + f))
  return twice.length ? 1 : 0
}

// Relative imports (and the admin's @/ alias) in the apps' source.
const SRC = /^(api\/src|api\/scripts|admin\/src|pos\/src|hub\/src|shared)\/.*\.(js|jsx|mjs)$/
const IMPORT = /(?:\bimport\s*(?:[\w*{}\s,$]+\s*from\s*)?|\bexport\s*[\w*{}\s,$]*\s*from\s*|\bimport\s*\(\s*)['"]((?:\.{1,2}|@)\/[^'"]+)['"]/g
const EXTS = ['', '.js', '.jsx', '.mjs', '/index.js', '/index.jsx']
function resolveImport(from, spec, exists) {
  const base = spec.startsWith('@/') ? path.posix.join('admin/src', spec.slice(2)) : path.posix.join(path.posix.dirname(from), spec)
  for (const e of EXTS) if (exists.has(base + e)) return base + e
  return null
}
function crossings() {
  const files = gitFiles()
  const exists = new Set(files)
  const out = new Set()
  for (const f of files) {
    if (!SRC.test(f) || IGNORE.test(f)) continue
    const fa = areaOf(f)
    // core wires the areas together (app.js registers every area's routes): it may import any of them.
    if (!fa || fa === 'shared' || fa === 'core') continue
    const text = fs.readFileSync(path.join(root, f), 'utf8')
    for (const m of text.matchAll(IMPORT)) {
      const t = resolveImport(f, m[1], exists)
      if (!t) continue
      const ta = areaOf(t)
      if (!ta || ta === fa || ta === 'core' || ta === 'shared' || isPublic(t, ta)) continue
      out.add(`${f} -> ${t}`)
    }
  }
  return [...out].sort()
}
// Closed folders.
// An area with an "imports" key has a closed folder, its root (sim/: the
// simulator is a black box, docs/SIMULATOR.md section 2). A .js, .mjs or .cjs
// file there may import only: files under the root; the node: built-ins the key
// lists, each in the files its globs match; and shared/ files that are public
// for their area or that no area claims. Never an npm package, a core file or
// another area's private file, and the shared/ files it imports pull in only
// shared/ files and built-ins. The rule of sim/test/boundary.test.mjs, read the
// same way: comments left out, import(), require() and createRequire count, and
// so does any string path that climbs out of the root. No baseline: it fails.

// Source split into its string literals and its code, each string in the code
// as "S<n>", comments dropped, a regex literal skipped whole.
function jsTokens(src) {
  const strings = []
  const stack = [] // brace depth per open template ${
  let code = '', i = 0, depth = 0, last = ''
  const lit = s => { strings.push(s); code += `"S${strings.length - 1}"`; last = '"' }
  const regexCanStart = () => last === '' || '(,=:[!&|?{};+-*%<>~^'.includes(last) || /\b(return|typeof|case|in|of|delete|void|throw|new|do|else)$/.test(code.trimEnd())
  const template = () => { // from after ` or the } closing a ${: up to ` or ${
    let s = ''
    while (i < src.length) {
      const c = src[i]
      if (c === '\\') { s += src.slice(i, i + 2); i += 2; continue }
      if (c === '`') { i++; lit(s); return }
      if (c === '$' && src[i + 1] === '{') { i += 2; lit(s); code += '+('; last = '('; stack.push(depth); depth = 0; return }
      s += c; i++
    }
    throw new Error('a template literal that does not end')
  }
  while (i < src.length) {
    const c = src[i], d = src[i + 1]
    if (c === '/' && d === '/') { while (i < src.length && src[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') { const j = src.indexOf('*/', i + 2); i = j < 0 ? src.length : j + 2; code += ' '; continue }
    if (c === "'" || c === '"') {
      let s = ''
      for (i++; i < src.length && src[i] !== c; i++) {
        if (src[i] === '\\') { s += src.slice(i, i + 2); i++; continue }
        if (src[i] === '\n') throw new Error('a string that does not end')
        s += src[i]
      }
      i++; lit(s); continue
    }
    if (c === '`') { i++; template(); continue }
    if (c === '/' && regexCanStart()) {
      let j = i + 1, inClass = false
      for (; j < src.length; j++) {
        if (src[j] === '\\') { j++; continue }
        if (src[j] === '\n') throw new Error('a regex literal that does not end')
        if (src[j] === '[') inClass = true
        else if (src[j] === ']') inClass = false
        else if (src[j] === '/' && !inClass) break
      }
      for (j++; /[a-z]/i.test(src[j] || ''); j++);
      code += ' /re/ '; last = '/'; i = j; continue
    }
    if (c === '{') depth++
    if (c === '}') {
      if (depth === 0 && stack.length) { depth = stack.pop(); code += ')+'; i++; template(); continue }
      depth--
    }
    code += c
    if (!/\s/.test(c)) last = c
    i++
  }
  return { strings, code }
}
// The module names a file uses: [{ kind, spec }], spec null when worked out at run time.
function jsSpecifiers({ strings, code }) {
  const out = []
  for (const m of code.matchAll(/(?:^|[^\w$.])import\s*(?:[\w$*{}\s,]+?\s*from\s*)?"S(\d+)"/g)) out.push({ kind: 'import', spec: strings[m[1]] })
  for (const m of code.matchAll(/(?:^|[^\w$.])export\s*[\w$*{}\s,]+?\s*from\s*"S(\d+)"/g)) out.push({ kind: 'export', spec: strings[m[1]] })
  for (const m of code.matchAll(/(?:^|[^\w$.])(import|require)\s*\(\s*("S(\d+)"\s*\)|)/g)) out.push({ kind: m[1] + '()', spec: m[3] != null ? strings[m[3]] : null })
  return out
}
function closedProblems() {
  const files = gitFiles()
  const exists = new Set(files)
  const out = [], roots = []
  let read = 0
  for (const [area, a] of Object.entries(map.areas)) {
    if (!a.imports) continue
    const { root: dir, builtins = {} } = a.imports
    roots.push(dir)
    const allowed = new Map(Object.entries(builtins).map(([b, globs]) => [b, globs.map(globRe)]))
    const inside = t => (t + '/').startsWith(dir)
    // Why a file outside the root may not be imported (a path from the repo root), or null.
    const outside = t => {
      if (!t.startsWith('shared/')) return `only shared/ files may be imported from outside ${dir}`
      if (isShared(t)) return 'a core file'
      for (const o of areasOf(t)) {
        if (o === 'core') return 'claimed by core'
        if (o !== area && !isPublic(t, o)) return `claimed by ${o} and not public`
      }
      return null
    }
    const reached = new Set()
    for (const f of files) {
      if (!f.startsWith(dir) || IGNORE.test(f) || !/\.(m?js|cjs)$/.test(f)) continue
      read++
      let t
      try { t = jsTokens(fs.readFileSync(path.join(root, f), 'utf8')) } catch (err) { out.push(`${f}: cannot be read: ${err.message}`); continue }
      const to = spec => path.posix.normalize(path.posix.join(path.posix.dirname(f), spec))
      const specs = new Set()
      for (const { kind, spec } of jsSpecifiers(t)) {
        if (spec == null) { out.push(`${f}: ${kind} with a name worked out at run time`); continue }
        specs.add(spec)
        if (spec.startsWith('node:')) {
          const globs = allowed.get(spec)
          if (!globs) out.push(`${f}: ${spec} is not on the ${area} area's list`)
          else if (!globs.some(re => re.test(f))) out.push(`${f}: ${spec} only in ${builtins[spec].join(', ')}`)
          continue
        }
        if (!spec.startsWith('./') && !spec.startsWith('../')) { out.push(`${f}: ${spec} is a package name (no npm packages; built-ins with node:)`); continue }
        const target = to(spec)
        if (inside(target)) continue
        const why = outside(target)
        if (why) out.push(`${f}: ${spec}: ${why}`)
        else reached.add(target)
      }
      for (const s of t.strings) {
        if (specs.has(s) || !/^\.\.?\//.test(s)) continue
        const target = to(s)
        const why = inside(target) ? null : outside(target)
        if (why) out.push(`${f}: the path '${s}' leaves ${dir}: ${why}`)
      }
      if (/\bcreateRequire\b/.test(t.code)) out.push(`${f}: createRequire is never allowed`)
    }
    // The shared/ files it reaches, and theirs: only shared/ files and built-ins.
    const seen = new Set()
    const walk = rel => {
      if (seen.has(rel)) return
      seen.add(rel)
      if (!rel.startsWith('shared/')) { out.push(`${rel}: outside shared/, reached from ${dir}`); return }
      if (!exists.has(rel)) { out.push(`${rel}: does not exist (imported from ${dir})`); return }
      let t
      try { t = jsTokens(fs.readFileSync(path.join(root, rel), 'utf8')) } catch (err) { out.push(`${rel}: cannot be read: ${err.message}`); return }
      for (const { spec } of jsSpecifiers(t)) {
        if (spec == null) { out.push(`${rel}: an import worked out at run time (reached from ${dir})`); continue }
        if (spec.startsWith('node:')) continue
        if (!spec.startsWith('.')) { out.push(`${rel}: imports the package ${spec} (reached from ${dir})`); continue }
        walk(path.posix.normalize(path.posix.join(path.posix.dirname(rel), spec)))
      }
    }
    for (const r of [...reached].sort()) walk(r)
  }
  return { roots, read, problems: out }
}
function closedReport() {
  const { roots, read, problems } = closedProblems()
  if (!roots.length) return 0
  console.log(`Closed folders (${roots.join(', ')}): ${read} files read, ${problems.length} imports they may not make`)
  if (!problems.length) return 0
  problems.forEach(p => console.log('  ' + p))
  console.log('A closed folder (its area\'s "imports" key in areas.json) imports only its own files, the node: built-ins listed there (each in the files its globs match) and shared/ files that are public for their area or that no area claims: never an npm package, a core file or another area\'s private file. Call a public shared/ file, or make the file public for its area first (its own small pull request).')
  return 1
}
function importsReport(write) {
  const now = crossings()
  if (write) {
    fs.writeFileSync(BASELINE, JSON.stringify({ note: 'Cross-area imports allowed because they existed when the check started (docs/PARALLEL_WORK.md 4.2). Only ever remove lines.', imports: now }, null, 2) + '\n')
    console.log(`Wrote ${now.length} crossings to areas-baseline.json`)
    return 0
  }
  const base = new Set(fs.existsSync(BASELINE) ? JSON.parse(fs.readFileSync(BASELINE, 'utf8')).imports : [])
  const fresh = now.filter(c => !base.has(c))
  const gone = [...base].filter(c => !now.includes(c))
  console.log(`Cross-area imports: ${now.length} (${base.size} in the baseline)`)
  if (gone.length) console.log(`No longer there (remove them from areas-baseline.json): ${gone.length}\n` + gone.map(c => '  ' + c).join('\n'))
  if (fresh.length) {
    console.log(`New imports from one area into another's private files: ${fresh.length}`)
    for (const c of fresh) {
      const [a, b] = c.split(' -> ')
      console.log(`  ${c}   (${areaOf(a)} -> ${areaOf(b)})`)
    }
    console.log('Call the other area through a file it lists as public in areas.json, add the file to its "public" list if it is meant to be called, or move the code to shared/.')
  }
  const closed = closedReport()
  return fresh.length || closed ? 1 : 0
}

function prReport(base) {
  const changed = execFileSync('git', ['diff', '--name-only', '--diff-filter=d', `${base}...HEAD`], { cwd: root, encoding: 'utf8' }).split('\n').filter(Boolean)
  const by = new Map()
  const shared = []
  for (const f of changed) {
    const a = areaOf(f) || (isShared(f) ? 'shared' : f.startsWith('migrations/') ? 'migrations' : CODE.test(f) && !IGNORE.test(f) ? 'other' : 'docs')
    if (!by.has(a)) by.set(a, [])
    by.get(a).push(f)
    if (isShared(f) || a === 'shared' || f.startsWith('migrations/')) shared.push(f)
  }
  const areas = [...by.keys()].filter(a => !['shared', 'migrations', 'other', 'docs'].includes(a)).sort()
  const lines = ['### Areas this pull request touches', '']
  lines.push(areas.length ? areas.map(a => `**${a}** (${by.get(a).length})`).join(', ') : 'none')
  if (areas.length > 1) lines.push('', 'More than one area: say so in the title, or split it (a change to another area first, on its own).')
  if (shared.length) lines.push('', 'Shared files changed (name them in the title):', ...shared.map(f => `- \`${f}\``))
  if (by.has('other')) lines.push('', 'Files no area claims (add them to `areas.json`):', ...by.get('other').map(f => `- \`${f}\``))
  console.log(lines.join('\n'))
  return 0
}

const [cmd, ...args] = process.argv.slice(2)
let code = 0
if (!cmd) code = mapReport()
else if (cmd === 'imports') code = importsReport(args.includes('--write-baseline'))
else if (cmd === 'pr') code = prReport(args[0] || 'origin/main')
else if (cmd === 'which') for (const f of args) console.log(`${f}: ${areasOf(f).join(', ') || areaOf(f) || 'none'}`)
else { console.error('usage: check-areas.mjs [imports [--write-baseline] | pr <base> | which <file>...]'); code = 2 }
process.exit(code)
