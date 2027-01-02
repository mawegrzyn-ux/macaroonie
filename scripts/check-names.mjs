#!/usr/bin/env node
// scripts/check-names.mjs: every name a file uses is declared or imported in
// it, or is one the browser or Node gives.
//
// The build doesn't say so: a function that moved to another file, still
// called where nobody imports it any more, builds and starts, and the page
// stops when it gets there. On 1 January 2027 that stopped every delivery
// from being booked in ("tempsOf is not defined"). The same goes for a tag
// (<Table>) nothing imports.
//
//   npm install in admin/ first (it reads the code with the parser that comes with Vite's React plugin)
//   node scripts/check-names.mjs            fails on a name nobody declares, and says where
//
// A name the browser or Node really gives, used for the first time, goes in
// GIVEN or NODE_ONLY below.

import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
let babel
try { babel = createRequire(path.join(ROOT, 'admin/package.json'))('@babel/core') } catch {
  console.error('The parser isn\'t here: run npm install in admin/ first.')
  process.exit(2)
}

// What isn't part of anything that runs: drawings of pages, and one-off changes made long ago.
const NOT_OURS = /^(docs|patches|research_notes)\//
// Runs in a browser, where Node's own names don't exist. (A make/ folder holds the scripts that made its files.)
const IN_BROWSER = file => /^(admin\/src|pos\/src|screen|shared)\//.test(file) && !/\/(make|test)\//.test(file)

const words = text => text.trim().split(/\s+/)
// The language's own, and what a browser gives (Node has many of them too).
const GIVEN = new Set(words(`
  undefined NaN Infinity globalThis Object Function Array String Number Boolean Symbol Math Date JSON RegExp Map Set WeakMap WeakSet
  Promise Proxy Reflect Intl Error TypeError SyntaxError URIError RangeError DataView
  Int8Array Uint8Array Uint8ClampedArray Int16Array Uint16Array Int32Array Uint32Array Float32Array Float64Array
  parseInt parseFloat isNaN isFinite encodeURIComponent decodeURIComponent encodeURI decodeURI escape unescape
  setTimeout clearTimeout setInterval clearInterval structuredClone console fetch atob btoa crypto performance
  URL URLSearchParams Headers Request Response FormData Blob File FileReader AbortController AbortSignal TextEncoder TextDecoder DecompressionStream
  Event EventTarget CustomEvent WebSocket Worker Notification SpeechSynthesisUtterance
  window document navigator location history localStorage sessionStorage indexedDB caches self CSS matchMedia getComputedStyle
  requestAnimationFrame cancelAnimationFrame createImageBitmap Image ImageData DOMPoint Node Element ResizeObserver IntersectionObserver
`))
const NODE_ONLY = new Set(words('process Buffer require module exports __dirname __filename global setImmediate clearImmediate'))

/** The names `code` uses and never declares: [[name, line]]. */
function undeclared(code, file) {
  const ast = babel.parseSync(code, {
    filename: file, configFile: false, babelrc: false, sourceType: 'unambiguous',
    parserOpts: { plugins: ['jsx'], allowReturnOutsideFunction: true },
  })
  const out = []
  babel.traverse(ast, {
    Program(program) {
      for (const [name, node] of Object.entries(program.scope.globals)) {
        if (GIVEN.has(name) || (NODE_ONLY.has(name) && !IN_BROWSER(file))) continue
        out.push([name, node.loc?.start.line])
      }
      program.stop()
    },
  })
  return out
}

// A check that finds nothing has to show that it would: a call and a tag nobody imports.
const sample = undeclared('import { kept } from "./a.js"\nexport const Page = () => <Lost>{kept(moved())}</Lost>', 'admin/src/sample.jsx').map(([n]) => n).sort().join()
if (sample !== 'Lost,moved') {
  console.error('The check itself doesn\'t work: it found "' + sample + '" in its sample, not Lost and moved.')
  process.exit(2)
}

const files = execFileSync('git', ['ls-files', '*.js', '*.jsx', '*.mjs', '*.cjs'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 })
  .split('\n').filter(f => f && !NOT_OURS.test(f))
const bad = []
for (const file of files) {
  try {
    for (const [name, line] of undeclared(readFileSync(path.join(ROOT, file), 'utf8'), file)) {
      bad.push(`${file}:${line} uses ${name}, ${NODE_ONLY.has(name) ? 'which a browser doesn\'t have' : 'which it neither declares nor imports'}`)
    }
  } catch (e) { bad.push(`${file} can't be read: ${e.message.split('\n')[0]}`) }
}
if (bad.length) {
  console.error(bad.join('\n'))
  console.error(`\n${bad.length} to put right. A page that gets there stops with "... is not defined".`)
  process.exit(1)
}
console.log(`Every name is declared, imported or given, in ${files.length} files.`)
