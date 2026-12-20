#!/usr/bin/env node
// scripts/testing/catalogue.mjs: the lister of the Tests list (docs/TESTING.md
// Part 2, appendix C2). Plain Node with no dependencies, like
// scripts/check-areas.mjs.
//
// It reads the code at a commit and lists every test and check the registry
// (scripts/testing/suites.json, C1) names: each node test's name and line,
// its area (through check-areas.mjs which, the map CI enforces), its CI part
// (Node's shard rule) and its tags; the Windows checks, the pipeline's steps,
// the simulator's checks, the tools run by hand, the office's test tools and
// the manual checks (C3: one row each, with their steps, what they prove and
// the areas whose changes make them due). It runs nothing: Node has no
// list-only mode, and loading an API test file runs its before(), which
// empties the database.
//
//   node scripts/testing/catalogue.mjs [json] [--rev <rev>]  the list as one JSON document
//   node scripts/testing/catalogue.mjs summary [--rev <rev>]  the counts, for a pull request's text
//   node scripts/testing/catalogue.mjs check                  fails when a test file is in no suite,
//                                                             a registry path (docs and checkFiles too)
//                                                             is gone, a workflow job or step the registry
//                                                             names is not in its file, a match text is
//                                                             gone, nothing is read where rows were
//                                                             expected, a row's name comes twice, or a
//                                                             manual check is incomplete (manualProblems)
//   node scripts/testing/catalogue.mjs pr <base>              one line for a pull request's job
//                                                             summary: the counts and what it adds
//   --registry <file>                                         list with this registry in place of the
//                                                             commit's own (a commit from before it)
//
// Without --rev it reads the checkout's files as they are on disk (tracked,
// and new ones git doesn't ignore); with --rev it reads that commit through git cat-file,
// with no checkout. --root <dir> lists another checkout (the tests' fixture
// trees). The platform's job (api/src/jobs/test-runs.js) runs `json` once per
// new commit in the server's checkout and writes test_cases.

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const REGISTRY = 'scripts/testing/suites.json'
const TEST_FILE = /\.test\.(mjs|js)$/
const IGNORE = /(^|\/)(node_modules|dist|build|\.expo)\//

// ── Reading the code at a commit ────────────────────────────

function git(root, args, opts = {}) {
  return execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['pipe', 'pipe', 'pipe'], ...opts })
}

/**
 * The tracked files and a reader for them: the checkout on disk, or a commit
 * through one `git cat-file --batch` (no checkout, no file per process).
 */
export function openTree(root, rev = null) {
  const commit = git(root, ['rev-parse', rev || 'HEAD']).trim()
  // On disk: the tracked files and the new ones git doesn't ignore, as they
  // are now (a test file not yet committed is listed, a deleted one is not).
  const names = [...new Set((rev
    ? git(root, ['ls-tree', '-r', '-z', '--name-only', commit]).split('\0')
    : git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']).split('\0').filter(f => f && fs.existsSync(path.join(root, f))))
    .filter(f => f && !IGNORE.test(f)))]
  const files = new Set(names)
  let read
  if (!rev) {
    read = f => { try { return fs.readFileSync(path.join(root, f), 'utf8') } catch { return null } }
  } else {
    const cache = new Map()
    read = f => {
      if (!files.has(f)) return null
      if (!cache.has(f)) catFiles(root, commit, [f], cache)
      return cache.get(f) ?? null
    }
    read.prefetch = list => catFiles(root, commit, list.filter(f => files.has(f) && !cache.has(f)), cache)
  }
  const date = git(root, ['show', '-s', '--format=%cI', commit]).trim()
  return { commit, short: commit.slice(0, 7), date, files, names, read, rev }
}

function catFiles(root, commit, list, cache) {
  if (!list.length) return cache
  const out = spawnSync('git', ['cat-file', '--batch'], {
    cwd: root, input: list.map(f => commit + ':' + f).join('\n') + '\n', maxBuffer: 512 * 1024 * 1024,
  })
  if (out.status !== 0) throw new Error('git cat-file failed: ' + String(out.stderr))
  const buf = out.stdout
  let at = 0
  for (const f of list) {
    const nl = buf.indexOf(10, at)
    const head = buf.subarray(at, nl).toString('utf8').split(' ')
    at = nl + 1
    if (head[1] === 'missing') { cache.set(f, null); continue }
    const size = Number(head[2])
    cache.set(f, buf.subarray(at, at + size).toString('utf8'))
    at += size + 1
  }
  return cache
}

// ── Globs (as check-areas.mjs reads them) ───────────────────

export function globRe(glob) {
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
const matching = (names, globs) => {
  const res = (globs || []).map(globRe)
  return names.filter(f => res.some(re => re.test(f))).sort()
}

// ── A small JavaScript scanner ──────────────────────────────
// Tokens with their lines: names, strings (their value), template literals
// (their parts and the source of each ${...}), numbers, punctuation and
// regex literals. Comments are dropped. Enough to find the top-level test(
// calls and read their names, never to run anything.

export function scan(src) {
  const toks = []
  let i = 0, line = 1
  const n = src.length
  const prevSig = () => toks[toks.length - 1]
  // A ) that closes an if, while, for or with head, and a } that closes a
  // block, end no value: a regex literal may follow them (if (s) /'/.test(s)).
  const parens = [], braces = []
  const regexCanStart = () => {
    const p = prevSig()
    if (!p) return true
    if (p.t === 'punct') return p.v === ')' ? !!p.head : p.v === '}' ? !!p.block : p.v !== ']'
    if (p.t === 'name') return KEYWORD_BEFORE_VALUE.test(p.v)
    return false
  }
  const startsBlock = () => {
    const p = prevSig()
    if (!p) return true
    if (p.t === 'punct') return [')', ';', '{', '}', '=>'].includes(p.v)
    return p.t === 'name' && /^(else|try|finally|do)$/.test(p.v)
  }
  /** The end of the regex literal that starts at `from` (its flags included). */
  const regexEnd = from => {
    let j = from + 1, inClass = false
    for (; j < n; j++) {
      if (src[j] === '\\') { j++; continue }
      if (src[j] === '\n') throw new Error('line ' + line + ': a regex literal that does not end')
      if (src[j] === '[') inClass = true
      else if (src[j] === ']') inClass = false
      else if (src[j] === '/' && !inClass) break
    }
    for (j++; /[a-z]/i.test(src[j] || ''); j++);
    return j
  }
  const readString = q => { // i at the opening quote
    let s = ''
    for (i++; i < n && src[i] !== q; i++) {
      if (src[i] === '\\') { s += unescape(src[i + 1], () => src.slice(i + 2, i + 6)); if (src[i + 1] === 'u') i += 4; if (src[i + 1] === '\n') line++; i++; continue }
      if (src[i] === '\n') throw new Error('line ' + line + ': a string that does not end')
      s += src[i]
    }
    i++
    return s
  }
  const readTemplate = () => { // i at the opening `
    const parts = [], exprs = []
    let s = ''
    i++
    while (i < n) {
      const c = src[i]
      if (c === '\\') { s += unescape(src[i + 1], () => src.slice(i + 2, i + 6)); if (src[i + 1] === 'u') i += 4; i += 2; continue }
      if (c === '`') { i++; parts.push(s); return { parts, exprs } }
      if (c === '$' && src[i + 1] === '{') {
        parts.push(s); s = ''
        const start = i + 2
        i = start
        let depth = 0, last = ''
        while (i < n) { // to the matching }, past strings, nested templates, comments and regex literals
          const d = src[i], e = src[i + 1]
          if (d === '\n') line++
          if (d === "'" || d === '"') { readString(d); last = d; continue }
          if (d === '`') { readTemplate(); last = d; continue }
          if (d === '/' && e === '/') { while (i < n && src[i] !== '\n') i++; continue }
          if (d === '/' && e === '*') {
            const j = src.indexOf('*/', i + 2), end = j < 0 ? n : j + 2
            for (let k = i; k < end; k++) if (src[k] === '\n') line++
            i = end; continue
          }
          if (d === '/' && (!last || '(,=:[!&|?{;+-*%<>~^'.includes(last)
            || (/[\w$]/.test(last) && KEYWORD_BEFORE_VALUE.test(/[\w$]+$/.exec(src.slice(start, i).trimEnd())?.[0] || '')))) {
            i = regexEnd(i); last = '/'; continue
          }
          if (d === '{') depth++
          if (d === '}') { if (depth === 0) break; depth-- }
          if (!/\s/.test(d)) last = d
          i++
        }
        exprs.push(src.slice(start, i).trim())
        i++
        continue
      }
      if (c === '\n') line++
      s += c; i++
    }
    throw new Error('a template literal that does not end')
  }
  while (i < n) {
    const c = src[i], d = src[i + 1]
    if (c === '\n') { line++; i++; continue }
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue }
    if (c === '#' && d === '!' && i === 0) { while (i < n && src[i] !== '\n') i++; continue }
    if (c === '/' && d === '/') { while (i < n && src[i] !== '\n') i++; continue }
    if (c === '/' && d === '*') {
      const j = src.indexOf('*/', i + 2), end = j < 0 ? n : j + 2
      for (let k = i; k < end; k++) if (src[k] === '\n') line++
      i = end; continue
    }
    const at = line, start = i
    if (c === "'" || c === '"') { const v = readString(c); toks.push({ t: 'str', v, line: at, start, end: i }); continue }
    if (c === '`') { const v = readTemplate(); toks.push({ t: 'tpl', v, line: at, start, end: i }); continue }
    if (c === '/' && regexCanStart()) {
      const j = regexEnd(i)
      toks.push({ t: 're', v: src.slice(i, j), line: at, start, end: j }); i = j; continue
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i + 1
      while (j < n && /[\w$]/.test(src[j])) j++
      toks.push({ t: 'name', v: src.slice(i, j), line: at, start, end: j }); i = j; continue
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(d))) {
      let j = i + 1
      while (j < n && /[\w.]/.test(src[j])) j++
      toks.push({ t: 'num', v: src.slice(i, j), line: at, start, end: j }); i = j; continue
    }
    if (c === '.' && d === '.' && src[i + 2] === '.') { toks.push({ t: 'punct', v: '...', line: at, start, end: i + 3 }); i += 3; continue }
    if (c === '=' && d === '>') { toks.push({ t: 'punct', v: '=>', line: at, start, end: i + 2 }); i += 2; continue }
    const tk = { t: 'punct', v: c, line: at, start, end: i + 1 }
    if (c === '(') {
      const p = prevSig(), q = toks[toks.length - 2]
      parens.push(p?.t === 'name' && (/^(if|while|for|with)$/.test(p.v) || (p.v === 'await' && q?.v === 'for')))
    } else if (c === ')') tk.head = parens.pop() || false
    else if (c === '{') braces.push(startsBlock())
    else if (c === '}') tk.block = braces.length ? braces.pop() : true
    toks.push(tk); i++
  }
  return toks
}

/** A name after which a / starts a regex literal, not a division. */
const KEYWORD_BEFORE_VALUE = /^(return|typeof|case|in|of|delete|void|throw|new|do|else|yield|await)$/

function unescape(c, next4) {
  switch (c) {
    case 'n': return '\n'
    case 't': return '\t'
    case 'r': return '\r'
    case 'b': return '\b'
    case 'f': return '\f'
    case 'v': return '\v'
    case '0': return '\0'
    case 'u': return String.fromCharCode(parseInt(next4(), 16))
    case '\n': return ''
    default: return c
  }
}

const OPEN = { '(': ')', '[': ']', '{': '}' }
const CLOSE = new Set([')', ']', '}'])

/** The index of the token that opens the bracket closed at `at`. */
function opener(toks, at) {
  let depth = 0
  for (let k = at; k >= 0; k--) {
    const tk = toks[k]
    if (tk.t !== 'punct') continue
    if (CLOSE.has(tk.v)) depth++
    else if (OPEN[tk.v]) { depth--; if (depth === 0) return k }
  }
  return 0
}

/** The index of the token that closes the bracket at `at`. */
function closer(toks, at) {
  let depth = 0
  for (let k = at; k < toks.length; k++) {
    const tk = toks[k]
    if (tk.t !== 'punct') continue
    if (OPEN[tk.v]) depth++
    else if (CLOSE.has(tk.v)) { depth--; if (depth === 0) return k }
  }
  return toks.length - 1
}

/** A call's arguments from its ( : [[from, to)], split at commas of depth 1. */
function args(toks, open) {
  const end = closer(toks, open)
  const out = []
  let from = open + 1, depth = 0
  for (let k = open + 1; k < end; k++) {
    const tk = toks[k]
    if (tk.t !== 'punct') continue
    if (OPEN[tk.v]) depth++
    else if (CLOSE.has(tk.v)) depth--
    else if (tk.v === ',' && depth === 0) { out.push([from, k]); from = k + 1 }
  }
  if (from < end) out.push([from, end])
  return { list: out, end }
}

/** A test's name from its first argument: a string, or a template or sum shown with ${...}. */
function nameOf(toks, [from, to], src) {
  const part = toks.slice(from, to)
  if (part.length === 1 && part[0].t === 'str') return { name: part[0].v, literal: true }
  if (part.length === 1 && part[0].t === 'tpl') {
    const { parts, exprs } = part[0].v
    if (!exprs.length) return { name: parts[0], literal: true }
    return { name: parts.map((p, k) => p + (k < exprs.length ? '${' + exprs[k] + '}' : '')).join(''), literal: false }
  }
  // 'a ' + what + ' b'
  const pieces = []
  let ok = true
  let expr = []
  const flush = () => { if (expr.length) { pieces.push('${' + src.slice(expr[0].start, expr[expr.length - 1].end) + '}'); expr = [] } }
  for (const tk of part) {
    if (tk.t === 'punct' && tk.v === '+') { flush(); continue }
    if (tk.t === 'str') { flush(); pieces.push(tk.v); continue }
    if (tk.t === 'tpl') { flush(); pieces.push(tk.v.parts.map((p, k) => p + (k < tk.v.exprs.length ? '${' + tk.v.exprs[k] + '}' : '')).join('')); continue }
    expr.push(tk)
  }
  flush()
  if (!pieces.length) ok = false
  return { name: ok ? pieces.join('') : src.slice(part[0]?.start ?? 0, part[part.length - 1]?.end ?? 0), literal: false }
}

/** The number of entries an array literal [from ... ] holds, with ...X spread from the file's own arrays; null when it can't be read. */
function arrayCount(toks, open, decls, seen = new Set()) {
  const { list } = args(toks, open)
  let count = 0
  for (const [a, b] of list) {
    if (a >= b) continue
    if (toks[a].t === 'punct' && toks[a].v === '...') {
      const tk = toks[a + 1]
      if (!tk || tk.t !== 'name') return null
      // ...NAME, ...NAME.map(...): as many as NAME holds
      const rest = toks.slice(a + 2, b)
      if (rest.length && !(rest[0].v === '.' && rest[1]?.v === 'map')) return null
      const m = identCount(toks, tk.v, decls, seen)
      if (m == null) return null
      count += m
      continue
    }
    count++
  }
  return count
}

function identCount(toks, name, decls, seen) {
  if (seen.has(name)) return null
  const at = decls.get(name)
  if (at == null) return null
  return arrayCount(toks, at, decls, new Set([...seen, name]))
}

/** The number of times a for (...) head runs its body, when it can be read. */
function loopCount(toks, open, decls) {
  const end = closer(toks, open)
  const head = toks.slice(open + 1, end)
  // for (const x of <expr>)
  let depth = 0
  for (let k = 0; k < head.length; k++) {
    const tk = head[k]
    if (tk.t === 'punct' && OPEN[tk.v]) depth++
    else if (tk.t === 'punct' && CLOSE.has(tk.v)) depth--
    else if (depth === 0 && tk.t === 'name' && tk.v === 'of') {
      const e = open + 1 + k + 1
      const first = toks[e]
      // [ ... ], NAME, and either with .map(...) after it, to the head's end
      const last = first?.t === 'punct' && first.v === '[' ? closer(toks, e) : first?.t === 'name' ? e : null
      if (last == null) return null
      const mapped = toks[last + 1]?.v === '.' && toks[last + 2]?.v === 'map' && toks[last + 3]?.v === '(' && closer(toks, last + 3) === end - 1
      if (last !== end - 1 && !mapped) return null
      return first.v === '[' ? arrayCount(toks, e, decls) : identCount(toks, first.v, decls, new Set())
    }
  }
  // for (let i = A; i < B; i++)
  const src = head.map(tk => tk.v).join(' ')
  const m = /^(?:let|var) (\w+) = (\d+) ; \1 (<=?) (\d+) ; (?:\1 \+ \+|\+ \+ \1)$/.exec(src)
  if (m) return Number(m[4]) - Number(m[2]) + (m[3] === '<=' ? 1 : 0)
  return null
}

const TEST_CALL = new Set(['test', 'it'])

/** How many times [...].forEach( or NAME.map( runs its callback, when it can be read; `open` is the call's (. */
function eachCount(toks, open, decls) {
  const recv = toks[open - 3]
  if (recv?.t === 'punct' && recv.v === ']') return arrayCount(toks, opener(toks, open - 3), decls)
  if (recv?.t === 'name' && toks[open - 4]?.v !== '.') return identCount(toks, recv.v, decls, new Set())
  return null
}

/** How many tests a row stands for: what it makes when it says (a loop's entries, a scenario's checks), else one. */
export const countOf = t => (t.made ?? 1)

/**
 * The tests a node test file holds: [{ name, line, loop?, made?, tags }],
 * plus whether it calls resetAndSeed( (it wipes its database) and the
 * functions it calls (for the registry's tags).
 */
export function readTests(src) {
  const toks = scan(src)
  // Top-level const NAME = [ ... ]: the arrays a loop may run over.
  const decls = new Map()
  let depth = 0
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k]
    if (tk.t === 'punct' && OPEN[tk.v]) depth++
    else if (tk.t === 'punct' && CLOSE.has(tk.v)) depth--
    else if (depth === 0 && tk.t === 'name' && /^(const|let|var)$/.test(tk.v) && toks[k + 1]?.t === 'name'
      && toks[k + 2]?.v === '=' && toks[k + 3]?.v === '[') decls.set(toks[k + 1].v, k + 3)
  }
  // Every function the file calls by name, test bodies included.
  const calls = new Set()
  toks.forEach((tk, k) => { if (tk.t === 'name' && toks[k + 1]?.v === '(' && toks[k - 1]?.v !== '.') calls.add(tk.v) })
  const tests = []
  // An open bracket and the loops whose body it is: for (...) { ... }, or the
  // callback of [...].forEach( / NAME.map(. A for with no braces is pending
  // until the statement after its head: a test call, or another loop
  // (for (a of A) for (b of B) test(...) runs A times B).
  const stack = [] // { v, loops: [{ count, line }] }
  let pendingLoop = null // { count, line, after, outer: [loops] }
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k]
    const forOpen = tk.t === 'name' && tk.v === 'for' ? (toks[k + 1]?.v === '(' ? k + 1 : toks[k + 1]?.v === 'await' && toks[k + 2]?.v === '(' ? k + 2 : null) : null
    if (forOpen != null) {
      const end = closer(toks, forOpen)
      const outer = pendingLoop && k === pendingLoop.after + 1 ? [pendingLoop, ...pendingLoop.outer] : []
      pendingLoop = { count: loopCount(toks, forOpen, decls), line: tk.line, after: end, outer }
    }
    if (tk.t === 'punct' && OPEN[tk.v]) {
      const loops = []
      if (pendingLoop && k === pendingLoop.after + 1 && tk.v === '{') loops.push(pendingLoop, ...pendingLoop.outer)
      if (tk.v === '(' && toks[k - 2]?.v === '.' && /^(forEach|map)$/.test(toks[k - 1]?.v || '')) loops.push({ count: eachCount(toks, k, decls), line: tk.line })
      stack.push({ v: tk.v, loops })
      continue
    }
    if (tk.t === 'punct' && CLOSE.has(tk.v)) { stack.pop(); continue }
    if (tk.t !== 'name' || !TEST_CALL.has(tk.v) || toks[k - 1]?.v === '.') continue
    let open = k + 1, mode = null
    if (toks[open]?.v === '.' && /^(skip|todo|only)$/.test(toks[open + 1]?.v || '') && toks[open + 2]?.v === '(') { mode = toks[open + 1].v; open += 2 }
    if (toks[open]?.v !== '(') continue
    const { list, end } = args(toks, open)
    if (!list.length) continue
    // { test(a) { ... } }: a method of that name, not a call
    if (toks[end + 1]?.v === '{') continue
    const { name } = nameOf(toks, list[0], src)
    const tags = []
    if (mode) tags.push(mode === 'only' ? 'only' : 'skipped')
    // { skip: ... } or { todo: ... } as options, or t.skip( in the body
    const opts = list.length > 2 ? toks.slice(list[1][0], list[1][1]) : []
    if (opts[0]?.v === '{' && opts.some(o => o.t === 'name' && (o.v === 'skip' || o.v === 'todo'))) tags.push('may skip')
    else if (toks.slice(open, end).some((o, j, all) => o.v === 'skip' && all[j - 1]?.v === '.' && all[j + 1]?.v === '(')) tags.push('may skip')
    const loops = stack.flatMap(s => s.loops)
    if (pendingLoop && k === pendingLoop.after + 1) loops.push(pendingLoop, ...pendingLoop.outer) // for (...) test(...) with no braces
    const entry = { name, line: tk.line, tags }
    if (loops.length) {
      entry.loop = true
      entry.made = loops.every(l => l.count != null) ? loops.reduce((m, l) => m * l.count, 1) : null
    } else if (stack.length) entry.nested = true
    tests.push(entry)
    k = end
  }
  return { tests, wipes: calls.has('resetAndSeed'), calls }
}

/**
 * The tests readTests() reads inside the describe() (or suite()) called on
 * `line`: a skipped describe's tests, which Node never reports one by one.
 * [] when no describe starts on that line.
 */
export function testsUnder(src, line) {
  const toks = scan(src)
  for (let k = 0; k < toks.length; k++) {
    const tk = toks[k]
    if (tk.line !== line || tk.t !== 'name' || !/^(describe|suite)$/.test(tk.v) || toks[k - 1]?.v === '.') continue
    let open = k + 1
    if (toks[open]?.v === '.' && /^(skip|todo|only)$/.test(toks[open + 1]?.v || '')) open += 2
    if (toks[open]?.v !== '(') continue
    const last = toks[closer(toks, open)].line
    return readTests(src).tests.filter(t => t.line >= line && t.line <= last)
  }
  return []
}

// ── The other kinds ─────────────────────────────────────────

const lineAt = (text, idx) => text.slice(0, idx).split('\n').length

/** Each line matching a pattern: [{ name, line }]; the name is the pattern's first group, else the last quoted string, else the line. */
function linesMatching(text, pattern, nameMode) {
  const re = new RegExp(pattern, 'g')
  const out = []
  text.split('\n').forEach((l, k) => {
    // A pattern with a group names a row per match (two jobs on one line);
    // without one, a line is one row.
    const all = [...l.matchAll(re)]
    if (!all.length) return
    for (const m of (m0 => (m0[1] !== undefined ? all : [m0]))(all[0])) {
      let name = m[1] ?? l.trim()
      if (nameMode === 'last-string') {
        const strs = [...l.matchAll(/'([^']*)'|"([^"]*)"/g)]
        if (strs.length) { const s = strs[strs.length - 1]; name = s[1] ?? s[2] }
      }
      out.push({ name, line: k + 1 })
    }
  })
  return out
}

/** A workflow file's jobs: { id: { line, text } } (two-space job keys under jobs:). */
export function workflowJobs(text) {
  const lines = text.split('\n')
  const jobs = {}
  let inJobs = false, cur = null
  lines.forEach((l, k) => {
    if (/^jobs:\s*$/.test(l)) { inJobs = true; return }
    if (inJobs && /^\S/.test(l)) { inJobs = false; cur = null }
    if (!inJobs) return
    const m = /^ {2}([\w-]+):\s*$/.exec(l)
    if (m) { cur = jobs[m[1]] = { line: k + 1, text: '', first: k + 1 }; return }
    if (cur) cur.text += l + '\n'
  })
  return jobs
}

/** Whether a workflow job has this step: a step's name, or its one-line run, is the text. */
export function stepIn(jobText, step) {
  return jobText.split('\n').some(l => {
    const m = /^\s*(?:-\s+)?(?:name|run):\s*(.*?)\s*$/.exec(l)
    return m && m[1].replace(/^(['"])(.*)\1$/, '$2') === step
  })
}

/**
 * The check arrays of the simulator ([['A1', 'Set-up'], ...]) by their
 * exported names, from the files a simulator suite names (checkFiles).
 */
function simChecks(read, files) {
  const out = {}
  for (const f of files) {
    const text = read(f)
    if (!text) continue
    for (const m of text.matchAll(/export const (\w*CHECKS) = \[([\s\S]*?)\n\]/g)) {
      out[m[1]] = [...m[2].matchAll(/\['([^']+)',\s*'([^']+)'\]/g)].map(x => [x[1], x[2]])
    }
  }
  return out
}

/** The arrays a scenario's report names (sim/lib/report.mjs): CHECKS always, RUN_CHECKS with a chain, LOAD_CHECKS with load. */
const checksFor = s => ['CHECKS', ...(s?.chain ? ['RUN_CHECKS'] : []), ...(s?.load ? ['LOAD_CHECKS'] : [])]

function scenarioOf(read, file, seen = new Set()) {
  const text = read(file)
  if (!text || seen.has(file)) return null
  let s
  try { s = JSON.parse(text) } catch { return null }
  if (s.extends) {
    const base = scenarioOf(read, path.posix.join(path.posix.dirname(file), s.extends.endsWith('.json') ? s.extends : s.extends + '.json'), new Set([...seen, file]))
    if (base) s = { ...base, ...s }
  }
  return s
}

/**
 * A scenario's named checks, as its report lists them (sim/lib/report.mjs):
 * every venue's (A1 to A11), then a chain's run checks (C1 to P1), then the
 * load checks when it has load.
 */
function scenarioChecks(s, checks) {
  return checksFor(s).flatMap(name => checks[name] || [])
}

// ── The list ────────────────────────────────────────────────

/**
 * A name a file uses twice (the hub's Windows checks say "the installer
 * finished" after each install) gets its place after the first: "(2)", "(3)".
 * A row is known by its suite, file and name (test_cases' key).
 */
export function numbered(rows) {
  // A place never takes a name the file has of its own: with tests "X", "X"
  // and "X (2)", the second "X" is "X (3)".
  const written = new Set(rows.map(r => r.name))
  const used = new Set()
  const seen = new Map()
  return rows.map(r => {
    if (!used.has(r.name)) { used.add(r.name); return r }
    let n = seen.get(r.name) || 1, name
    do { n++; name = `${r.name} (${n})` } while (used.has(name) || written.has(name))
    seen.set(r.name, n)
    used.add(name)
    return { ...r, name }
  })
}

/** Node's shard rule: the files sorted in code-unit order, file i to part (i mod total) + 1. */
export function partsOf(files, total = 4, alone = []) {
  const out = new Map()
  const sorted = files.filter(f => !alone.includes(f)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
  sorted.forEach((f, i) => out.set(f, String((i % total) + 1)))
  for (const f of alone) if (files.includes(f)) out.set(f, 'sweep')
  return out
}

// ── Manual checks (C3) ──────────────────────────────────────

export const MANUAL_STATUS = ['ready', 'parked', 'to-write', 'not-built']

/** What a manual check carries in the list besides a suite's own fields (test_list.suites). */
function manualFields(s) {
  return {
    status: s.status ?? null, file: s.file ?? null, tool: s.tool ?? null, proves: s.proves ?? null,
    steps: Array.isArray(s.steps) ? s.steps : [], areas: Array.isArray(s.areas) ? s.areas : [],
    paths: Array.isArray(s.paths) ? s.paths : [], notCounted: s.notCounted ?? null, evidence: s.evidence ?? null,
  }
}

/**
 * The paths a text names in backticks: each word with a slash that reads as
 * a path in the code (a file, a folder, or a glob). A span that starts
 * `cd <dir> &&` names its paths from that folder too.
 */
export function namedPaths(text) {
  const out = []
  for (const m of String(text ?? '').matchAll(/`([^`]+)`/g)) {
    const cd = /^\s*cd\s+([A-Za-z0-9_.\/-]+)\s*&&/.exec(m[1])
    for (let word of m[1].split(/\s+/)) {
      word = word.replace(/^["'$(]+/, '').replace(/["');,.:]+$/, '')
      if (!/^[A-Za-z0-9_.-]+(\/[A-Za-z0-9_.*-]*)+$/.test(word) || word.startsWith('-')) continue
      out.push({ path: word, base: cd ? cd[1].replace(/\/+$/, '') : null })
    }
  }
  return out
}

/** A path, folder or glob some file in the tree is, or is under. */
function inTree(tree, p) {
  const clean = p.replace(/\/+$/, '')
  if (clean.includes('*')) { const re = globRe(clean); return tree.names.some(f => re.test(f)) }
  return tree.files.has(clean) || tree.names.some(f => f.startsWith(clean + '/'))
}

/**
 * What is wrong with a manual check, in words (empty when nothing): its
 * status, what it proves, its steps (a check that is ready or parked has
 * them; one whose steps are still to be written, or that is not built, may
 * have none), the evidence it expects, the registry suite it runs, the areas
 * and paths whose changes make it due (or why none are counted), and every
 * path its words name in backticks.
 */
export function manualProblems(s, tree, registry, areas) {
  const out = []
  if (!MANUAL_STATUS.includes(s.status)) out.push(`its status must be one of ${MANUAL_STATUS.join(', ')}`)
  if (typeof s.proves !== 'string' || !s.proves.trim()) out.push('it says nothing of what it proves')
  if (typeof s.evidence !== 'string' || !s.evidence.trim()) out.push('it says nothing of the evidence it expects')
  if (!s.file) out.push('it names no file')
  const steps = s.steps ?? []
  if (!Array.isArray(steps) || steps.some(x => typeof x !== 'string' || !x.trim())) out.push('its steps must be a list of sentences')
  else if (!steps.length && (s.status === 'ready' || s.status === 'parked')) out.push(`it is ${s.status} but has no steps`)
  if (s.tool && !(registry.suites || []).some(x => x.id === s.tool && x.kind !== 'manual')) out.push(`it runs ${s.tool}, which is no suite of the registry`)
  const named = s.areas ?? []
  if (!Array.isArray(named)) out.push('its areas must be a list')
  else for (const a of named) if (!areas.has(a)) out.push(`it names the area ${a}, which is not in areas.json`)
  const globs = s.paths ?? []
  if (!Array.isArray(globs)) out.push('its paths must be a list')
  else {
    for (const g of globs) {
      const clean = String(g).replace(/\/+$/, '')
      // The count matches each path whole (globRe): a folder with no glob would match no file in it.
      if (!clean.includes('*') && !tree.files.has(clean) && tree.names.some(f => f.startsWith(clean + '/'))) out.push(`its path ${g} is a folder: write it as ${clean}/**`)
      else if (!inTree(tree, g)) out.push(`its path ${g} matches nothing in the code`)
    }
  }
  if (!(named.length || globs.length) && !(typeof s.notCounted === 'string' && s.notCounted.trim())) {
    out.push('it names no areas or paths, and no notCounted to say why its changes are not counted')
  }
  for (const text of [s.proves, s.evidence, ...(Array.isArray(steps) ? steps : [])]) {
    for (const { path: p, base } of namedPaths(text)) {
      if (!inTree(tree, p) && !(base && inTree(tree, base + '/' + p))) out.push(`its words name ${p}, which is not in the code`)
    }
  }
  return out
}

/** Each file's area, from check-areas.mjs which (the commit's own map when it has one). */
function areasOf(root, tree, files) {
  if (!files.length) return new Map()
  let dir = root, tmp = null
  if (tree.rev && tree.files.has('scripts/check-areas.mjs') && tree.files.has('areas.json')) {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'catalogue-areas-'))
    fs.mkdirSync(path.join(tmp, 'scripts'))
    fs.writeFileSync(path.join(tmp, 'scripts/check-areas.mjs'), tree.read('scripts/check-areas.mjs'))
    fs.writeFileSync(path.join(tmp, 'areas.json'), tree.read('areas.json'))
    dir = tmp
  }
  const out = new Map()
  try {
    if (!fs.existsSync(path.join(dir, 'scripts/check-areas.mjs'))) return out
    const text = execFileSync(process.execPath, ['scripts/check-areas.mjs', 'which', ...files], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
    for (const l of text.split('\n')) {
      const m = /^(.*): (.*)$/.exec(l)
      if (m) out.set(m[1], m[2] === 'none' ? null : m[2].split(', ')[0])
    }
  } catch { /* no areas: the list still stands */ } finally {
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true })
  }
  return out
}

/**
 * The whole list at a commit: { commit, short, date, groups, automated, suites, files, totals, unlisted }.
 * `root` is the checkout; `rev` a commit to read instead of the files on disk.
 */
export function listTests({ root = process.cwd(), rev = null, registry: given = null } = {}) {
  const tree = openTree(root, rev)
  const regText = given ?? tree.read(REGISTRY)
  if (!regText) throw new Error(REGISTRY + ' is not in ' + (rev || 'the checkout'))
  const registry = typeof regText === 'string' ? JSON.parse(regText) : regText
  const unlisted = []
  const files = []
  const suites = []
  const claimed = new Set()
  const tagRules = registry.tags || []
  const nodeFiles = []
  // The areas a manual check may name: the commit's own areas.json.
  let areaNames = null
  const knownAreas = () => {
    if (!areaNames) {
      try { areaNames = new Set(Object.keys(JSON.parse(tree.read('areas.json') || '{}').areas || {})) } catch { areaNames = new Set() }
    }
    return areaNames
  }

  for (const s of registry.suites) {
    const out = { id: s.id, name: s.name, group: s.group, kind: s.kind, command: s.command || null, needs: s.needs || [],
      wipes: s.wipes || null, writes: s.writes || null, who: s.who || null, runs: s.runs || null, docs: s.docs || null, about: s.about || null, files: 0, tests: 0 }
    suites.push(out)
    // A file wipes when its suite does: a node file only when it calls
    // resetAndSeed (extra.wipes), any other kind's files all (a browser
    // check's, Test data's actions).
    const add = (file, rows, extra = {}) => {
      files.push({ suite: s.id, file, area: null, part: null, wipes: extra.wipes ?? !!s.wipes, tags: extra.tags || [],
        tests: numbered(rows).map(r => ({ ...r, counts: countOf(r) })) })
      out.files++
    }
    const need = file => { if (!tree.files.has(file)) { unlisted.push(`${s.id}: the registry names ${file}, which is not in the code`); return false } return true }
    const job = runs => {
      if (!runs?.workflow) return null
      if (!need(runs.workflow)) return null
      const jobs = workflowJobs(tree.read(runs.workflow))
      if (runs.job && !jobs[runs.job]) { unlisted.push(`${s.id}: the registry names job ${runs.job}, which is not in ${runs.workflow}`); return null }
      return runs.job ? jobs[runs.job] : null
    }
    const theJob = job(s.runs)
    if (theJob && s.runs.step && !stepIn(theJob.text, s.runs.step)) {
      unlisted.push(`${s.id}: the registry names step "${s.runs.step}", which is not a step of job ${s.runs.job} in ${s.runs.workflow}`)
    }
    if (s.docs && !/^https?:/.test(s.docs)) need(s.docs)

    if (s.kind === 'node') {
      const list = matching(tree.names, s.globs)
      if (!list.length) unlisted.push(`${s.id}: no file matches ${s.globs.join(', ')}`)
      if (tree.read.prefetch) tree.read.prefetch(list)
      for (const f of list) {
        claimed.add(f)
        const text = tree.read(f) ?? ''
        let parsed
        try { parsed = readTests(text) } catch (err) {
          unlisted.push(`${f}: cannot be read (${err.message})`)
          parsed = { tests: linesMatching(text, '^test\\(', null).map(r => ({ ...r, tags: [] })), wipes: /resetAndSeed\(/.test(text), calls: new Set() }
        }
        const tags = tagRules.filter(r => r.calls.some(c => parsed.calls.has(c))).map(r => r.tag)
        const rows = parsed.tests.map(t => ({ name: t.name, line: t.line, kind: t.loop ? 'loop' : 'test', made: t.loop ? t.made : null, tags: t.tags }))
        add(f, rows, { wipes: !!s.wipes && parsed.wipes, tags })
        nodeFiles.push({ suite: s, file: f })
      }
    } else if (s.kind === 'count') {
      const list = s.globs ? matching(tree.names, s.globs) : (s.file && need(s.file) ? [s.file] : [])
      if (s.globs && !list.length) unlisted.push(`${s.id}: no file matches ${s.globs.join(', ')}`)
      if (tree.read.prefetch) tree.read.prefetch(list)
      for (const f of list) {
        const rows = linesMatching(tree.read(f) ?? '', s.pattern, s.nameFrom).map(r => ({ ...r, kind: s.rowKind || 'check' }))
        if (!rows.length) unlisted.push(`${s.id}: nothing in ${f} matches its pattern`)
        add(f, rows)
      }
    } else if (s.kind === 'steps') {
      if (theJob) {
        const rows = []
        for (const c of s.checks) {
          const at = theJob.text.indexOf(c.match)
          if (at < 0) { unlisted.push(`${s.id}: "${c.match}" is no longer in job ${s.runs.job} of ${s.runs.workflow}`); continue }
          rows.push({ name: c.name, line: theJob.line + lineAt(theJob.text, at), kind: 'check' })
        }
        add(s.runs.workflow, rows)
      }
    } else if (s.kind === 'simulator') {
      // A job may run one scenario more than once (two seeds): it is one file.
      const list = s.globs ? matching(tree.names, s.globs)
        : theJob ? [...new Set([...theJob.text.matchAll(/--scenario\s+(\S+\.json)/g)].map(m => m[1]))] : []
      const checkFiles = (s.checkFiles || []).filter(f => need(f))
      if (!s.checkFiles?.length) unlisted.push(`${s.id}: the registry names no checkFiles to read the simulator's checks from`)
      const checks = simChecks(tree.read, checkFiles)
      const missing = new Set()
      for (const f of list) {
        if (!need(f)) continue
        const sc = scenarioOf(tree.read, f)
        for (const name of checksFor(sc)) if (!checks[name]?.length) missing.add(name)
        if (!sc) unlisted.push(`${s.id}: ${f} cannot be read as a scenario`)
        const named = scenarioChecks(sc, checks)
        const rows = s.perScenario
          ? [{ name: sc?.name || path.posix.basename(f, '.json'), line: 1, kind: 'check', made: named.length }]
          : named.map(([id, what]) => ({ name: `${id} ${what}`, line: null, kind: 'check' }))
        add(f, rows)
      }
      for (const name of missing) unlisted.push(`${s.id}: no ${name} = [['id', 'what'], ...] is read from ${(s.checkFiles || []).join(', ') || 'the code'}`)
    } else if (s.kind === 'tool') {
      const list = s.files || [s.file]
      const present = list.filter(f => need(f))
      if (present.length) add(present[0], [{ name: s.item || s.name, line: null, kind: 'tool' }])
    } else if (s.kind === 'manual') {
      // One row per manual check, on its file (at its match when it has one).
      for (const p of manualProblems(s, tree, registry, knownAreas())) unlisted.push(`${s.id}: ${p}`)
      Object.assign(out, manualFields(s))
      if (need(s.file)) {
        let line = null
        if (s.match) {
          const text = tree.read(s.file) ?? ''
          const at = text.indexOf(s.match)
          if (at < 0) unlisted.push(`${s.id}: "${s.match}" is no longer in ${s.file}`)
          else line = lineAt(text, at)
        }
        add(s.file, [{ name: s.name, line, kind: 'manual' }])
      }
    } else if (s.kind === 'office') {
      const byFile = new Map()
      for (const it of s.items) {
        const f = it.file || s.file
        if (!need(f)) continue
        const text = tree.read(f) ?? ''
        const at = text.indexOf(it.match)
        if (at < 0) { unlisted.push(`${s.id}: "${it.match}" is no longer in ${f}`); continue }
        if (!byFile.has(f)) byFile.set(f, [])
        byFile.get(f).push({ name: it.name, line: lineAt(text, at), kind: 'action' })
      }
      for (const [f, rows] of byFile) add(f, rows)
    } else {
      unlisted.push(`${s.id}: a kind the lister doesn't know (${s.kind})`)
    }
  }

  // Every test file is in a suite.
  for (const f of tree.names) if (TEST_FILE.test(f) && !claimed.has(f)) unlisted.push(`${f}: a test file in no suite of ${REGISTRY}`)

  // A row is known by its suite, file and name (test_cases' key): the same
  // twice would be refused by the platform's job, so CI refuses it first.
  const keys = new Set()
  for (const f of files) {
    for (const t of f.tests) {
      const key = f.suite + '\0' + f.file + '\0' + t.name
      if (keys.has(key)) unlisted.push(`${f.suite}: ${f.file} lists "${t.name}" twice`)
      keys.add(key)
    }
  }

  // Areas, and the API parts by Node's rule.
  const areas = areasOf(root, tree, files.map(f => f.file).filter((f, i, a) => a.indexOf(f) === i))
  for (const f of files) f.area = areas.get(f.file) ?? null
  for (const s of registry.suites.filter(s => s.parts)) {
    const mine = files.filter(f => f.suite === s.id).map(f => f.file)
    const parts = partsOf(mine, s.parts.total, s.parts.alone || [])
    for (const f of files) if (f.suite === s.id) f.part = parts.get(f.file) ?? null
  }

  // Counts per suite: each row's counts (countOf).
  for (const s of suites) {
    const mine = files.filter(f => f.suite === s.id)
    s.files = mine.length
    s.tests = mine.reduce((n, f) => n + f.tests.reduce((m, t) => m + t.counts, 0), 0)
    s.rows = mine.reduce((n, f) => n + f.tests.length, 0)
  }
  const groups = (registry.groups || []).map(g => {
    const mine = suites.filter(s => s.group === g.id)
    return { id: g.id, name: g.name, counts: g.counts, suites: mine.length, files: mine.reduce((n, s) => n + s.files, 0), tests: mine.reduce((n, s) => n + s.tests, 0) }
  })
  const g = id => groups.find(x => x.id === id) || { suites: 0, files: 0, tests: 0 }
  const automated = (registry.automated || []).map(g)
  const totals = {
    automated: { tests: automated.reduce((n, x) => n + x.tests, 0), files: automated.reduce((n, x) => n + x.files, 0) },
    groups: Object.fromEntries(groups.map(x => [x.id, { suites: x.suites, files: x.files, tests: x.tests }])),
  }
  return { commit: tree.commit, short: tree.short, date: tree.date, groups, automated: registry.automated || [], suites, files, totals, unlisted }
}

// ── What people read ────────────────────────────────────────

const fmt = n => Number(n).toLocaleString('en-GB')

/** The counts as lines of text, for a pull request's description. */
export function summaryText(doc) {
  const t = doc.totals
  const grp = id => doc.groups.find(x => x.id === id)
  // "Unit tests" reads "unit tests" inside the line; "API tests" keeps its capitals.
  const inLine = name => (/^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name)
  const auto = doc.automated.map(id => `${grp(id) ? inLine(grp(id).name) : id} ${fmt(t.groups[id]?.tests || 0)}`).join(', ')
  const lines = [`Tests at ${doc.short}: ${fmt(t.automated.tests)} automated tests in ${fmt(t.automated.files)} files (${auto}).`]
  const others = doc.groups.filter(x => !doc.automated.includes(x.id)).map(x => {
    const unit = x.counts === 'suites' ? fmt(x.suites) : fmt(x.tests)
    return `${x.name} ${unit}`
  })
  if (others.length) lines.push(others.join('. ') + '.')
  lines.push('By suite: ' + doc.suites.filter(s => doc.automated.includes(s.group)).map(s => `${s.id} ${fmt(s.tests)}`).join(', ') + '.')
  if (doc.unlisted.length) lines.push(`Not listed: ${doc.unlisted.length} (node scripts/testing/catalogue.mjs check).`)
  return lines.join('\n')
}

/** One line for a pull request's job summary: the counts at its head and what it adds to its base. */
export function prLine(head, base) {
  const d = head.totals.automated.tests - base.totals.automated.tests
  const changed = head.suites.filter(s => head.automated.includes(s.group)).map(s => {
    const was = base.suites.find(b => b.id === s.id)?.tests || 0
    return s.tests !== was ? `${s.id} ${fmt(s.tests)}` : null
  }).filter(Boolean)
  const sign = d > 0 ? '+' + fmt(d) : d < 0 ? '-' + fmt(-d) : 'none'
  return `Tests ${fmt(head.totals.automated.tests)}, ${sign} in this pull request` + (changed.length ? ` (${changed.join(', ')})` : '') + '.'
}

// ── The command line ────────────────────────────────────────

function main(argv) {
  const opt = name => { const k = argv.indexOf(name); if (k < 0) return null; const v = argv[k + 1]; argv.splice(k, 2); return v }
  const root = path.resolve(opt('--root') || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'))
  const rev = opt('--rev')
  // --registry <file>: this registry, read from disk, in place of the commit's
  // own (to list a commit from before the registry existed).
  const regFile = opt('--registry')
  const registry = regFile ? fs.readFileSync(path.resolve(regFile), 'utf8') : null
  const [cmd = 'json', ...rest] = argv
  if (cmd === 'json') { process.stdout.write(JSON.stringify(listTests({ root, rev, registry })) + '\n'); return 0 }
  if (cmd === 'summary') { console.log(summaryText(listTests({ root, rev, registry }))); return 0 }
  if (cmd === 'check') {
    const doc = listTests({ root, rev, registry })
    console.log(`Tests at ${doc.short}: ${fmt(doc.totals.automated.tests)} automated in ${fmt(doc.totals.automated.files)} files. Not listed: ${doc.unlisted.length}`)
    doc.unlisted.forEach(u => console.log('  ' + u))
    return doc.unlisted.length ? 1 : 0
  }
  if (cmd === 'pr') {
    const base = rest[0]
    if (!base) { console.error('usage: catalogue.mjs pr <base>'); return 2 }
    const mergeBase = git(root, ['merge-base', base, 'HEAD']).trim()
    let was
    try { was = listTests({ root, rev: mergeBase }) } catch { was = null }
    const now = listTests({ root, rev, registry })
    console.log(was ? prLine(now, was) : `Tests ${fmt(now.totals.automated.tests)} (the base has no registry yet).`)
    return 0
  }
  console.error('usage: catalogue.mjs [json | summary | check | pr <base>] [--rev <rev>] [--root <dir>] [--registry <file>]')
  return 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) process.exitCode = main(process.argv.slice(2))
