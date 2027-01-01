#!/usr/bin/env node
// scripts/check-brand.mjs: what a guest sees starts from the group's Brand &
// theme, never from colours of our own (CLAUDE.md rule 33; how to do it is in
// .claude/skills/macaroonie-guest-design/SKILL.md).
//
// It counts the fixed colours in each file that may draw something for a guest
// and compares them with scripts/brand-baseline.json. A file's count may fall
// and never rise; a new file starts at none. So what was written before the
// check passes as it is, and nothing new is drawn in our colours.
//
//   node scripts/check-brand.mjs           fails when a count rose, and says what to do instead
//   node scripts/check-brand.mjs --list    every fixed colour there is, by file and line
//   node scripts/check-brand.mjs --lower   writes the lower counts into the baseline (never a higher one)
//
// Every file under DRAWS counts as a guest's until it is named under STAFF with
// why. That way round a new kind of screen is looked at from its first day.
//
// Counted: #rgb, #rrggbb (and with a transparency), rgb() and hsl() with
// numbers in them, and in the device apps Tailwind's named colours
// (bg-amber-500). Not counted: pure white and pure black (paper, a QR code,
// shadows), a colour in a comment, and one with `brand-ok: <why>` in a comment
// on its line or the line above (a colour that means something, such as red for
// an error). A colour by its CSS name (navy) is not seen.
//
// The second half of the check is shared/test/guest-brand.test.mjs: a new
// design made for two different brands must not look the same.

import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { noComments as noCodeComments } from './check-kit.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const BASELINE = 'scripts/brand-baseline.json'

/** Where something a guest sees may be drawn. */
const DRAWS = [
  /^pos\/src\/.*\.(js|jsx|css)$/,
  /^screen\/.*\.(js|css|html)$/,
  /^api\/src\/views\/.*\.eta$/,
  /^api\/src\/(routes|services)\/.*\.js$/,
  /^shared\/.*\.js$/,
  // The office's designers and builders: what a new design starts from, and the choices offered.
  /^admin\/src\/pages\/\w*Designer\.jsx$/,
  /^admin\/src\/components\/(emails|loyalty|screens|vouchers|website-builder|widget)\/.*\.jsx?$/,
]

/** Not a guest's, and why. A name ending in / is a folder. */
export const STAFF = {
  'pos/src/App.jsx': 'linking a device, by staff',
  'pos/src/main.jsx': 'starts the app',
  'pos/src/index.css': 'the till and kitchen screens',
  'pos/src/components/': 'the till and kitchen screens',
  'pos/src/kitchen/': 'kitchen screens',
  'pos/src/lib/': 'draws nothing',
  'pos/src/screens/': 'the till',
  'admin/src/pages/KitchenDesigner.jsx': 'kitchen screens',
  'admin/src/pages/NavDesigner.jsx': 'the office menu',
  'admin/src/pages/OrderFlowDesigner.jsx': 'the till\'s prompts',
  'admin/src/pages/PrintDesigner.jsx': 'receipts and tickets: black on white paper',
  'admin/src/pages/StoreDesigner.jsx': 'the floor plan, for the office',
  'admin/src/pages/TillLayoutDesigner.jsx': 'the till',
  'api/src/routes/mcpOauth.js': 'staff sign-in for the connector',
  'api/src/routes/officeLook.js': 'the office',
  'api/src/routes/platformSite.js': 'macaroonie.com: our own brand',
  'api/src/routes/posSetup.js': 'set-up of the till',
  'api/src/services/hubRelease.js': 'the hub\'s installer',
  'api/src/services/platformAlerts.js': 'emails to platform admins',
  'api/src/services/purchaseReturnsSvc.js': 'emails to suppliers',
  'api/src/services/purchasingSvc.js': 'emails to suppliers',
  'api/src/services/remoteInstall.js': 'remote help\'s installer',
  'api/src/services/testingRuns.js': 'the Testing page',
  'api/src/services/testingWeekly.js': 'emails to platform admins',
  'api/src/views/platform/': 'macaroonie.com: our own brand',
  'shared/diagram.js': 'Pepper\'s diagrams for staff',
  'shared/nav/': 'the office menu',
  'shared/pepperDecks.js': 'Pepper\'s slides for staff',
  'shared/pos/kitchen.js': 'kitchen screens',
  'shared/pos/kitchenColours.js': 'kitchen screens',
  'shared/pos/kitchenLook.js': 'kitchen screens',
  'shared/pos/ticketHtml.js': 'kitchen tickets: black on white paper',
  'shared/pos/tillLayout.js': 'the till',
  'shared/pos/tillTaps.js': 'the till',
  'shared/reports/': 'reports for staff',
  'shared/scene/': 'the live restaurant, for the office',
  'shared/techBoard.js': 'the Tech board',
  'shared/techHex.js': 'the Tech board',
  'shared/work/': 'How we work: station labels, for the office',
}

/** Where our own colours live: what stands in for what a group hasn't set, and the ready-made themes a group picks from. */
export const OURS = new Set(['api/src/services/themeColours.js', 'shared/brandLook.js', 'shared/colour.js', 'shared/themeKit.js'])

const isStaff = file => Object.keys(STAFF).some(k => (k.endsWith('/') ? file.startsWith(k) : file === k))
export const isGuests = file => DRAWS.some(r => r.test(file)) && !/(^|\/)test\/|\.test\./.test(file) && !OURS.has(file) && !isStaff(file)

/** The source with its comments blanked out, in place: a page's (<!-- -->) and the code's. */
const noComments = src => noCodeComments(src.replace(/<!--[\s\S]*?-->/g, m => m.replace(/[^\n]/g, ' ')))

const FAMILIES = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose'
const HEX = /(?<![&\w/])#([0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
const NUMBERS = /\b(?:rgb|hsl)a?\(\s*([\d.]+)(?:deg)?[\s,]+([\d.]+)%?[\s,]+([\d.]+)%?/gi
const CLASSES = new RegExp('(?<![\\w-])(?:bg|text|border|ring|fill|stroke|from|to|via|outline|divide|accent|shadow|decoration|caret|placeholder)-(?:' + FAMILIES + ')-\\d{2,3}(?!\\d)', 'g')
const PLAIN = /^(?:(?:fff|000)[0-9a-f]?|(?:ffffff|000000)(?:[0-9a-f]{2})?)$/i
// "Order #104" is a number; `solid #333` and '#333' are colours.
const COLOUR_BEFORE = /(?:[:'"`(,=]|\b(?:solid|dashed|dotted|double)|\d(?:px|%|em)?)\s*$/

/** The fixed colours in a file's source: [{ colour, line }]. */
export function fixedColours(source, file = '') {
  const lines = source.split('\n')
  const src = noComments(source)
  const lineOf = at => src.slice(0, at).split('\n').length
  const excused = line => [lines[line - 1], lines[line - 2]].some(l => /brand-ok:\s*\w/.test(l || ''))
  const out = []
  const add = (colour, at) => { const line = lineOf(at); if (!excused(line)) out.push({ colour, line }) }
  for (const m of src.matchAll(HEX)) {
    if (PLAIN.test(m[1])) continue
    if (/^\d{3,4}$/.test(m[1]) && !COLOUR_BEFORE.test(src.slice(Math.max(0, m.index - 12), m.index))) continue
    add(m[0], m.index)
  }
  for (const m of src.matchAll(NUMBERS)) {
    const n = m.slice(1).map(Number)
    const plain = /^rgb/i.test(m[0]) ? n.every(v => v === 0) || n.every(v => v === 255) : n[2] === 0 || n[2] === 100
    if (!plain) add(m[0] + ')', m.index)
  }
  if (file.startsWith('pos/')) for (const m of src.matchAll(CLASSES)) add(m[0], m.index)
  return out.sort((a, b) => a.line - b.line)
}

/** What rose: [{ file, was, now, found }]. files: { path: source }. */
export function rises(files, baseline) {
  return Object.entries(files).map(([file, src]) => {
    const found = fixedColours(src, file)
    return { file, was: baseline[file] || 0, now: found.length, found }
  }).filter(r => r.now > r.was)
}

/** The baseline with every fall written in, no rise, and no file that is gone. */
export function lowered(files, baseline) {
  return Object.fromEntries(Object.entries(files)
    .map(([file, src]) => [file, Math.min(baseline[file] || 0, fixedColours(src, file).length)]).filter(([, n]) => n))
}

function guestFiles() {
  const names = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'pos/src', 'screen', 'api/src', 'shared', 'admin/src'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 }).split('\n').filter(isGuests)
  return Object.fromEntries(names.filter(f => fs.existsSync(path.join(ROOT, f))).sort().map(f => [f, fs.readFileSync(path.join(ROOT, f), 'utf8')]))
}
const write = b => fs.writeFileSync(path.join(ROOT, BASELINE), '{\n' + Object.entries(b).map(([f, n]) => '  ' + JSON.stringify(f) + ': ' + n).join(',\n') + '\n}\n')
const total = b => Object.values(b).reduce((n, x) => n + x, 0)

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const files = guestFiles()
  const file = path.join(ROOT, BASELINE)
  if (process.argv.includes('--first')) {
    if (fs.existsSync(file)) { console.error('There is a baseline already: --lower writes the falls into it.'); process.exit(1) }
    const all = Object.fromEntries(Object.entries(files).map(([f, s]) => [f, fixedColours(s, f).length]).filter(([, n]) => n))
    write(all); console.log('Baseline written: ' + total(all) + ' fixed colours in ' + Object.keys(all).length + ' files.'); process.exit(0)
  }
  if (process.argv.includes('--list')) {
    for (const [f, s] of Object.entries(files)) for (const c of fixedColours(s, f)) console.log(f + ':' + c.line + '  ' + c.colour)
    process.exit(0)
  }
  const baseline = JSON.parse(fs.readFileSync(file, 'utf8'))
  const up = rises(files, baseline)
  const now = lowered(files, baseline)
  if (process.argv.includes('--lower')) write(now)
  console.log('Fixed colours where a guest may look: ' + total(now) + ' (baseline ' + total(baseline) + '), in ' + Object.keys(now).length + ' files.')
  if (up.length) {
    console.error('\nThis change adds colours of our own to what a guest sees. A guest screen takes the group\'s Brand & theme (CLAUDE.md rule 33):')
    for (const r of up) {
      console.error('\n  ' + r.file + ': ' + r.was + ' before, ' + r.now + ' now\n    ' + r.found.map(c => 'line ' + c.line + ' ' + c.colour).join(', '))
    }
    const gone = Object.keys(baseline).filter(f => !files[f])
    if (gone.length) console.error('\nThese are gone, so if one was only moved or renamed, move its line in ' + BASELINE + ' to the new name first:\n  ' + gone.join('\n  '))
    console.error('\nWhat to do, in this order:')
    console.error('  1. Take it from the brand: brandColours() in the API, kitFromBrand() or useBrandKit() elsewhere. How: .claude/skills/macaroonie-guest-design/SKILL.md')
    console.error('  2. A colour that means something (red for an error): say so on its line or the line above, brand-ok: an error is red on every brand')
    console.error('  3. Only staff see this file: add it to STAFF in scripts/check-brand.mjs, with why.')
    process.exit(1)
  }
  if (total(now) < total(baseline) && !process.argv.includes('--lower')) console.log('Fewer than before: node scripts/check-brand.mjs --lower keeps it that way.')
}
