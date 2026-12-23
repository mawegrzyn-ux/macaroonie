#!/usr/bin/env node
// scripts/check-kit.mjs: the office draws its controls with one kit
// (admin/src/components/kit, docs/OFFICE_UI.md section 7).
//
// It counts the hand-drawn controls in each office file and compares them
// with scripts/kit-baseline.json. A file's count may fall and never rise; a
// new file starts at none. So pages written before the kit pass as they are,
// and nothing new is drawn by hand while they are moved over.
//
//   node scripts/check-kit.mjs           fails when a count rose, and says what to use instead
//   node scripts/check-kit.mjs --lower   writes the lower counts into the baseline (never a higher one)
//
// Not counted: a control that takes the kit's classes (inputCls, btnCls), and
// one with `kit-ok: <why>` in a comment on its line or the line above (a row
// that is one big tap target, a designer's handle). The phone app, the
// installer, the guides, the website canvas and the demo are not the office's,
// and the menu's rail and the bar above the page draw their own keys: there is
// one of each.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = 'scripts/kit-baseline.json'

const OFFICE = /^admin\/src\/(pages|components)\/.*\.jsx$/
const NOT_OFFICE = /^admin\/src\/(components\/(kit|mobile|installer|website-builder\/canvas)\/|components\/layout\/(Rail|WhereBar)\.jsx|pages\/(mobile|installer|help|docs)\/|components\/(MobileSuggestModal|MobileViewToggle)|components\/bookings\/phone\.jsx)/
export const isOffice = file => OFFICE.test(file) && !NOT_OFFICE.test(file)

/** What each kind is, and what to use instead. */
export const KINDS = {
  button: 'a <button> drawn by hand: use Btn, IconBtn, Segmented, Tabs, Switch or ConfirmDelete',
  field: 'a box or list drawn by hand: use Field with inputCls, Pick, NumberBox or DateButton',
  window: 'a window drawn by hand (fixed inset-0): use Modal or Drawer',
  part: 'a part the kit already has: import it from @/components/kit',
  title: 'a page title drawn by hand (<h1>): use PageHeader',
}
const PARTS = 'Btn|Button|IconBtn|Modal|Drawer|Field|FormRow|Card|SectionCard|Section|Toggle|Switch|Segmented|Tabs|PageHeader|ConfirmDelete|DateButton|ErrorNote|StatusChip|EmptyState'
// Boxes with no line of their own to draw.
const PLAIN_INPUT = /type=(\{)?["'](hidden|file|checkbox|radio|range|color|date)["']/

/** The opening tag that starts at `at`, up to its own closing > (past any {...} and quotes). */
function tagAt(src, at) {
  let depth = 0, quote = null
  for (let i = at; i < src.length; i++) {
    const c = src[i]
    if (quote) { if (c === quote) quote = null; continue }
    if (c === '"' || c === '`' || (c === "'" && depth)) quote = c
    else if (c === '{') depth++
    else if (c === '}') depth--
    else if (c === '>' && depth === 0 && src[i - 1] !== '=') return src.slice(at, i + 1)
  }
  return src.slice(at, at + 400)
}

/** The source with its comments blanked out, in place: a tag named in one isn't drawn. */
export function noComments(src) {
  const blank = m => m.replace(/[^\n]/g, ' ')
  return src.replace(/(?<![\w*])\/\*[\s\S]*?\*\//g, blank)          // not the /* of accept="image/*"
    .replace(/(^|[\s;{(,])\/\/[^\n]*/gm, (m, before) => before + blank(m.slice(before.length)))
}

// A part made again: a component of its own under one of the kit's names, that
// draws and doesn't draw it with the kit. A list called Tabs isn't one.
function madeAgain(src, at) {
  const rest = src.slice(at)
  const end = rest.slice(1).search(/^(?:export |function |const |\/\/)/m)
  const body = end < 0 ? rest : rest.slice(0, end + 1)
  const fn = /^(?:export )?(?:default )?(?:function\b|const \w+ = (?:forwardRef\(|memo\()?(?:function\b|\(|\w+ =>))/.test(body)
  return fn && /<[a-z]/.test(body) && !new RegExp('<(?:Kit\\w*|Chip|' + PARTS + ')\\b').test(body)
}

/** The hand-drawn controls in a file's source: [{ kind, line }]. */
export function handDrawn(source) {
  const lines = source.split('\n')
  const src = noComments(source)
  const lineOf = at => src.slice(0, at).split('\n').length
  const excused = line => /kit-ok:/.test(lines[line - 1] || '') || /kit-ok:/.test(lines[line - 2] || '')
  const out = []
  const add = (kind, at) => { const line = lineOf(at); if (!excused(line)) out.push({ kind, line }) }
  for (const m of src.matchAll(/<(button|input|select|textarea|h1)\b/g)) {
    const tag = tagAt(src, m.index)
    if (/\b(inputCls|btnCls)\b/.test(tag)) continue
    if (m[1] === 'button') add('button', m.index)
    else if (m[1] === 'h1') add('title', m.index)
    else if (!(m[1] === 'input' && PLAIN_INPUT.test(tag))) add('field', m.index)
  }
  // Over the whole page, in either order: a class text with both words, no prefix on either.
  for (const m of src.matchAll(/(?<![\w:-])(?:fixed(?: [^'"`\n]*?)? inset-0|inset-0(?: [^'"`\n]*?)? fixed)(?![\w-])/g)) add('window', m.index)
  for (const m of src.matchAll(new RegExp('^(?:export )?(?:default )?(?:function|const) (?:' + PARTS + ')\\b', 'gm'))) if (madeAgain(src, m.index)) add('part', m.index)
  return out.sort((a, b) => a.line - b.line)
}

export function countsOf(found) {
  const c = {}
  for (const f of found) c[f.kind] = (c[f.kind] || 0) + 1
  return c
}

/** What rose: [{ file, kind, was, now, lines }]. files: { path: source }. */
export function rises(files, baseline) {
  const out = []
  for (const [file, src] of Object.entries(files)) {
    const found = handDrawn(src)
    for (const [kind, now] of Object.entries(countsOf(found))) {
      const was = baseline[file]?.[kind] || 0
      if (now > was) out.push({ file, kind, was, now, lines: found.filter(f => f.kind === kind).map(f => f.line) })
    }
  }
  return out
}

/** The baseline with every fall written in, no rise, and no file that is gone. */
export function lowered(files, baseline) {
  const out = {}
  for (const [file, src] of Object.entries(files)) {
    const now = countsOf(handDrawn(src)), was = baseline[file]
    if (!was) continue
    const row = Object.fromEntries(Object.keys(KINDS).map(k => [k, Math.min(was[k] || 0, now[k] || 0)]).filter(([, n]) => n))
    if (Object.keys(row).length) out[file] = row
  }
  return out
}

function officeFiles() {
  const names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'admin/src'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(isOffice)
  return Object.fromEntries(names.filter(f => fs.existsSync(path.join(ROOT, f))).sort().map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]))
}
const write = b => fs.writeFileSync(path.join(ROOT, BASELINE), '{\n' + Object.entries(b).map(([f, c]) => '  ' + JSON.stringify(f) + ': ' + JSON.stringify(c)).join(',\n') + '\n}\n')
const total = b => Object.values(b).reduce((n, c) => n + Object.values(c).reduce((a, x) => a + x, 0), 0)

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = officeFiles()
  const file = path.join(ROOT, BASELINE)
  if (process.argv.includes('--first')) {
    if (fs.existsSync(file)) { console.error('There is a baseline already: --lower writes the falls into it.'); process.exit(1) }
    const all = Object.fromEntries(Object.entries(files).map(([f, s]) => [f, countsOf(handDrawn(s))]).filter(([, c]) => Object.keys(c).length))
    write(all); console.log('Baseline written: ' + total(all) + ' hand-drawn controls in ' + Object.keys(all).length + ' files.'); process.exit(0)
  }
  const baseline = JSON.parse(fs.readFileSync(file, 'utf8'))
  const up = rises(files, baseline)
  if (process.argv.includes('--lower')) write(lowered(files, baseline))
  const now = lowered(files, baseline)
  console.log('Hand-drawn controls in the office: ' + total(now) + ' (baseline ' + total(baseline) + '), in ' + Object.keys(now).length + ' files.')
  if (up.length) {
    console.error('\nThis change adds controls drawn by hand. The office has one kit, admin/src/components/kit (docs/OFFICE_UI.md section 7):')
    for (const r of up) {
      console.error('\n  ' + r.file + ': ' + r.was + ' before, ' + r.now + ' now (lines ' + r.lines.join(', ') + ')\n    ' + KINDS[r.kind])
    }
    const gone = Object.keys(baseline).filter(f => !files[f])
    if (gone.length) console.error('\nThese are gone, so if one was only moved or renamed, move its line in ' + BASELINE + ' to the new name first:\n  ' + gone.join('\n  '))
    console.error('\nIf the kit has nothing for it, add the part to the kit, or say why on the line above: {/* kit-ok: a row that is one tap target */}')
    process.exit(1)
  }
  if (total(now) < total(baseline) && !process.argv.includes('--lower')) console.log('Fewer than before: node scripts/check-kit.mjs --lower keeps it that way.')
}
